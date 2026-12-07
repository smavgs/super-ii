// Restricted PostgreSQL + real application routes. All provider calls are local mocks.
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {resolve,join} from 'node:path';
import {rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {queryDatabase as db} from './lib/connection-test-db.mjs';
const root=resolve(import.meta.dirname,'..'),bundle=join(root,'node_modules',`.communications-test-${process.pid}.mjs`);
const definitions={mail:'src/lib/communications.ts',transport:'src/lib/mail-transport.ts',signature:'src/lib/mail-webhook.ts',webhook:'src/pages/api/communications/resend.ts',preferences:'src/pages/api/communications/preferences.ts',review:'src/pages/api/communications/review.ts',subscribe:'src/pages/api/sigma/subscribe.ts',bell:'src/pages/api/notifications/index.ts',origin:'src/lib/form-origin.ts',alien:'src/lib/aliens/mail.ts',unsubscribe:'src/pages/api/aliens-list/email.ts'};
await build({stdin:{resolveDir:root,contents:Object.entries(definitions).map(([k,p])=>`export * as ${k} from ${JSON.stringify(resolve(root,p))};`).join('\n')},outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent',plugins:[{name:'isolated-db',setup(b){b.onResolve({filter:/^(?:@\/lib\/db|\.\.?\/db)$/},()=>({path:join(root,'tools/lib/connection-test-db.mjs')}));}}]});
const r=await import(pathToFileURL(bundle).href),run=randomUUID().slice(0,8),names=['sender','recipient','watcher','admin'].map(x=>`comms-${x}-${run}`),actors={};
const q=v=>"'"+String(v).replaceAll("'","''")+"'",owner=s=>db(s,null,true),worker={actorKind:'contact-mailer'},work=s=>db(s,worker);
const origin='https://communications.example.test',env={RESEND_API_KEY:'isolated-only',CLERK_SECRET_KEY:'isolated-only',CONTACT_EMAIL_FROM:'Super ii <news@example.test>',CONTACT_EMAIL_TO:'team@example.test',CONTACT_EMAIL_REPLY_TO:'hello@example.test',SIGMA_EMAIL_FROM:'Super ii Sigma <sigma@example.test>',SIGMA_PUBLIC_ORIGIN:origin,SIGMA_TOKEN_SECRET:'isolated-token-secret-with-32-characters',RESEND_WEBHOOK_SECRET:'whsec_'+Buffer.from('local-webhook-test-key').toString('base64')};
const locals=name=>({__testActor:actors[name]??{actorKind:'public'},__testEnv:env,auth:()=>({userId:name??null}),currentUser:async()=>name?{id:name,username:name,firstName:'Fixture',lastName:'',imageUrl:null,emailAddresses:[],primaryEmailAddressId:null}:null});
async function post(route,name,body,path,source=origin){const url=new URL(path??`/api/communications/${route}`,origin);return r[route].POST({locals:locals(name),url,request:new Request(url,{method:'POST',headers:{origin:source,'content-type':'application/json'},body:JSON.stringify(body)})});}
const prefs=(name,patch={})=>post('preferences',name,{work_email:true,social_email:false,social_bell:true,locale:'ru',...patch});
async function bell(name){const url=new URL('/api/notifications?filter=all',origin);return (await r.bell.GET({locals:locals(name),url,request:new Request(url)})).json();}
async function makeNotice(profile,key,href='/account#activity',type='workroom.review',resource=null,id=null){return owner(`select app.enqueue_member_notification(${q(profile)},${q(run+key)},${q(type)},'Fixture update','PRIVATE BODY NEVER EMAILED',${q(href)},${resource?q(resource):'null'},${id?q(id):'null'},true)`);}
async function readyJob(profile,href){const jobs=await owner(`update app.communication_deliveries set available_at=now()-interval '1 minute' where profile_id=${q(profile)} and href=${q(href)} and state='queued' returning id`);assert.equal(jobs.length,1);return jobs[0].id;}
let mode='ok',beforeClerk=null,verified=true,addressSuffix='';const sent=[],accepted=new Map(),original=globalThis.fetch,ids=[];
globalThis.fetch=async(url,init)=>{
 if(String(url).startsWith('https://api.clerk.com/v1/users/')){
  const id=decodeURIComponent(String(url).split('/').at(-1));assert(names.includes(id));
  if(beforeClerk){const effect=beforeClerk;beforeClerk=null;await effect();}
  return Response.json({id,primary_email_address_id:'verified',email_addresses:[{id:'other',email_address:'wrong@example.test',verification:{status:'unverified'}},{id:'verified',email_address:id+addressSuffix+'@example.test',verification:{status:verified?'verified':'unverified'}}]});
 }
 assert.equal(url,'https://api.resend.com/emails','No external traffic from tests');
 const key=init.headers['Idempotency-Key'],body=JSON.parse(init.body);sent.push({key,body});
 if(accepted.has(key))assert.deepEqual(body,accepted.get(key).body,'provider retries must keep the exact payload');else accepted.set(key,{body,id:randomUUID()});
 if(mode==='timeout')throw new Error('accepted but response lost');
 if(mode==='reject')return Response.json({error:'rejected'},{status:422});
 return Response.json({id:accepted.get(key).id});
};
try{
 // This dedicated suite starts a fresh provider ledger inside the disposable
 // container; earlier suites have already asserted their own mail outcomes.
 await owner('delete from app.mail_dispatches returning effect_key');
 for(const name of names){const [{id}]=await db(`select app.ensure_profile(${q(name)},${q(name)},'Communications fixture',null) id`,{actorKind:'clerk',clerkUserId:name});actors[name]={actorKind:'clerk',clerkUserId:name,profileId:id,isAdmin:name===names[3]};ids.push(id);}
 const [sender,recipient,watcher,admin]=names,[a,b,c]=ids;
 // Preferences cannot select another recipient or be forged across origins.
 assert.equal((await prefs(null)).status,401);assert.equal((await post('preferences',recipient,{},undefined,'https://evil.example')).status,403);
 assert.equal((await prefs(recipient,{profile_id:a})).status,400);assert.equal((await prefs(recipient)).status,200);
 await assert.rejects(()=>db('select * from app.communication_deliveries',actors[recipient]));
 await assert.rejects(()=>db('select app.communication_claim(1,null)',actors[recipient]));
 await assert.rejects(()=>db('select app.communication_dashboard()',actors[recipient]));
 await assert.rejects(()=>db(`select * from app.sigma_claim_deliveries(${q(randomUUID())})`,actors[admin]));
 // A social event produces a bell notice, never an unsolicited email. Toggling
 // the underlying follow cannot inflate notifications during the same day.
 const follow=`insert into app.follows(follower_profile_id,followed_profile_id) values(${q(a)},${q(b)}) returning followed_profile_id`;
 await owner(follow);await owner(`delete from app.follows where follower_profile_id=${q(a)} returning followed_profile_id`);await owner(follow);
 assert.equal((await bell(recipient)).items.filter(x=>x.event_type==='profile.followed').length,1);
 assert.equal((await owner(`select count(*)::int n from app.communication_deliveries where profile_id=${q(b)} and category='social'`))[0].n,0);
 await prefs(recipient,{social_email:true,social_bell:false});
 await owner(`insert into app.profile_likes(liker_profile_id,liked_profile_id) values(${q(a)},${q(b)}) returning liked_profile_id`);
 assert(!(await bell(recipient)).items.some(x=>['profile.liked','profile.followed'].includes(x.event_type)));
 const social=await readyJob(b,'/people/'+sender);await r.mail.deliverCommunicationMail(locals(null),social);
 assert.equal(sent.at(-1).body.to[0],recipient+'@example.test');assert(sent.at(-1).body.html.includes('lang="ru"'));assert(!JSON.stringify(sent.at(-1)).includes('PRIVATE BODY'));
 await prefs(recipient,{social_bell:true});assert((await bell(recipient)).items.some(x=>x.event_type==='profile.liked'));
 // Repository reactions and watchers, including non-owner watcher recipients.
 const repo=randomUUID(),discussion=randomUUID();
 await owner(`insert into app.repositories(id,kind,owner_handle,owner_profile_id,slug,title,summary,status,published_at) values(${q(repo)},'model',${q(recipient)},${q(b)},'communications-test','Fixture model','Test only','published',now()) returning id`);
 await owner(`insert into app.repository_watchers(profile_id,repository_id,level) values(${q(c)},${q(repo)},'discussions') returning profile_id`);
 await owner(`insert into app.likes(profile_id,repository_id) values(${q(a)},${q(repo)}) returning profile_id`);
 await owner(`insert into app.discussions(id,repository_id,author_profile_id,title,body) values(${q(discussion)},${q(repo)},${q(b)},'Fixture discussion','Private fixture body') returning id`);
 await owner(`insert into app.reactions(profile_id,target_type,target_id,reaction) values(${q(a)},'discussion',${q(discussion)},'like') returning id`);
 assert((await bell(recipient)).items.some(x=>x.event_type==='repository.liked'));assert((await bell(recipient)).items.some(x=>x.event_type==='discussion.reaction'));assert((await bell(watcher)).items.some(x=>x.href?.includes(discussion)));
 // Recheck both preferences and private-resource access AFTER looking up the
 // verified identity, immediately before provider submission.
 const privateHref='/account#private-'+run;await makeNotice(b,'revoked',privateHref);const revoked=await readyJob(b,privateHref);
 beforeClerk=()=>prefs(recipient,{work_email:false});const count=sent.length;await r.mail.deliverCommunicationMail(locals(null),revoked);assert.equal(sent.length,count);assert.equal((await owner(`select state from app.communication_deliveries where id=${q(revoked)}`))[0].state,'skipped');await prefs(recipient);
 const privateRepo='/models/'+recipient+'/communications-test';await makeNotice(c,'private-repo',privateRepo,'workroom.review','repository',repo);const hidden=await readyJob(c,privateRepo);
 beforeClerk=()=>owner(`update app.repositories set visibility='private' where id=${q(repo)} returning id`);await r.mail.deliverCommunicationMail(locals(null),hidden);assert.equal(sent.length,count);
 // Unverified email never becomes a provider destination.
 const unverifiedHref='/account#unverified-'+run;await makeNotice(b,'unverified',unverifiedHref);const unverified=await readyJob(b,unverifiedHref);verified=false;await r.mail.deliverCommunicationMail(locals(null),unverified);verified=true;assert.equal(sent.length,count);
 // A changed primary email must not replay a frozen body to the old address.
 const changedHref='/account#changed-'+run;await makeNotice(b,'changed',changedHref);const changed=await readyJob(b,changedHref);mode='timeout';await r.mail.deliverCommunicationMail(locals(null),changed);const ambiguous=sent.at(-1);
 await owner(`update app.communication_deliveries set available_at=now()-interval '1 minute' where id=${q(changed)} returning id`);addressSuffix='-changed';mode='ok';await r.mail.deliverCommunicationMail(locals(null),changed);addressSuffix='';assert.equal(sent.filter(x=>x.key===ambiguous.key).length,1);
 // Confirmation failure is recoverable and a duplicate request cannot fabricate
 // a successful send or issue another token/job.
 const email=`confirm-${run}@example.test`,subscribeBody={email,locale:'zh-CN',consent:true};mode='timeout';
 assert.equal((await post('subscribe',null,subscribeBody,'/api/sigma/subscribe')).status,200);const first=sent.at(-1);assert(first.body.html.includes('lang="zh-CN"'));
 assert.equal((await post('subscribe',null,subscribeBody,'/api/sigma/subscribe')).status,200);assert.equal(sent.filter(x=>x.key===first.key).length,1);
 const [{id:confirmation}]=await owner(`update app.communication_deliveries set available_at=now()-interval '1 minute' where recipient=${q(email)} returning id`);mode='ok';await r.mail.deliverCommunicationMail(locals(null),confirmation);assert.equal(sent.filter(x=>x.key===first.key).length,2);assert.equal((await owner(`select status from app.sigma_subscribers where email=${q(email)}`))[0].status,'pending');
 // New company authority claims reach the operator; decisions retain product scope.
 const company=randomUUID(),product=randomUUID(),claim=randomUUID();
 await owner(`insert into app.robot_reference_records(id,record_type,document) values(${q(company)},'company','{"name":"Fixture"}'),(${q(product)},'product','{"name":"Fixture product"}') returning id`);
 await owner(`insert into app.robot_claim_requests(id,reference_company_id,reference_product_id,requester_id,request_kind) values(${q(claim)},${q(company)},${q(product)},${q(b)},'claim') returning id`);
 assert((await db('select app.communication_dashboard() d',actors[admin]))[0].d.reviews.some(x=>x.reference_id===claim&&x.href.endsWith('?product='+product)));
 await work(`select app.communication_admin_alerts(array[${q(admin)}])`);assert((await bell(admin)).items.some(x=>x.event_type==='review.company-claim'));
 await owner(`update app.robot_claim_requests set status='declined' where id=${q(claim)} returning id`);assert((await bell(recipient)).items.some(x=>x.event_type==='company.claim.declined'&&x.href.endsWith('?product='+product)));
 assert(!(await db('select app.communication_dashboard() d',actors[admin]))[0].d.reviews.some(x=>x.reference_id===claim));
 await owner(`update app.robot_claim_requests set status='pending' where id=${q(claim)} returning id`);
 await owner(`update app.robot_claim_requests set status='declined' where id=${q(claim)} returning id`);
 assert.equal((await bell(recipient)).items.filter(x=>x.event_type==='company.claim.declined').length,2,'a new decision after resubmission produces a fresh alert');
 // Exact Svix documentation vector + forged, old/future, changed-body denial.
 const vector='{"event_type":"ping","data":{"success":true}}',vh=new Headers({'svix-id':'msg_loFOjxBNrRLzqYUf','svix-timestamp':'1731705121','svix-signature':'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0='});
 assert(await r.signature.verifyMailWebhook(vector,vh,'whsec_plJ3nmyCDGBKInavdOK15jsl',1731705121));assert(!await r.signature.verifyMailWebhook(vector+' ',vh,'whsec_plJ3nmyCDGBKInavdOK15jsl',1731705121));assert(!await r.signature.verifyMailWebhook(vector,vh,'whsec_plJ3nmyCDGBKInavdOK15jsl',1731705422));assert(!await r.signature.verifyMailWebhook(vector,vh,'whsec_plJ3nmyCDGBKInavdOK15jsl',1731704820));
 const provider=accepted.get(first.key).id,now=Math.floor(Date.now()/1000);
 async function webhook(type,id=randomUUID(),date=new Date().toISOString(),tamper=false){const raw=JSON.stringify({type,created_at:date,data:{email_id:provider}}),signature=createHmac('sha256',Buffer.from(env.RESEND_WEBHOOK_SECRET.slice(6),'base64')).update(`${id}.${now}.${raw}`).digest('base64');return r.webhook.POST({locals:locals(null),request:new Request(origin+'/api/communications/resend',{method:'POST',headers:{'content-type':'application/json','svix-id':id,'svix-timestamp':String(now),'svix-signature':'v1,'+signature},body:raw+(tamper?' ':'')})});}
 const eventId=randomUUID();assert.equal((await webhook('email.bounced',eventId)).status,204);assert.equal((await webhook('email.bounced',eventId)).status,204);assert.equal((await webhook('email.delivered',randomUUID(),new Date(Date.now()-1000).toISOString())).status,204);assert.equal((await webhook('email.sent',randomUUID(),new Date().toISOString(),true)).status,400);
 const [{terminal_event,delivered_at}]=await owner(`select terminal_event,delivered_at from app.mail_dispatches where provider_id=${q(provider)}`);assert.equal(terminal_event,'email.bounced');assert(delivered_at);assert.equal((await owner(`select count(*)::int n from app.mail_events where event_id=${q(eventId)}`))[0].n,1);
 await work(`select app.communication_maintenance(array[${q(admin)}])`);
 assert((await db('select app.communication_dashboard() d',actors[admin]))[0].d.delivery_issues>0);
 assert((await bell(admin)).items.some(x=>x.event_type==='communications.health'&&x.needs_action));
 const payload={from:env.SIGMA_EMAIL_FROM,to:email,replyTo:env.CONTACT_EMAIL_REPLY_TO,subject:'Fixture',text:'Fixture',html:'<p>Fixture</p>'};
 await assert.rejects(()=>r.transport.sendGovernedMail(locals(null),'suppressed-'+run,env.RESEND_API_KEY,payload),e=>e.reason==='suppressed');
 const oversized=new Request(origin,{method:'POST',headers:{'content-type':'application/json'},body:'x'.repeat(65537)});assert.equal(await r.signature.boundedMailWebhookBody(oversized),null);
 // Shared capacity reserves important mail even when optional mail is full.
 // Fixtures are labelled and removed; production budgets are never relaxed.
 await owner(`insert into app.mail_dispatches(effect_key,payload,optional,recipient,state) select ${q('budget-'+run+'-')}||g,'{}',true,'budget@example.test','accepted' from generate_series(1,60) g returning effect_key`);
 await owner(`update app.mail_dispatches set last_attempt_at=now()-interval '1 second' where effect_key like ${q('budget-'+run+'-%')} returning effect_key`);
 const optional=await work(`select app.communication_prepare_mail(${q('optional-'+run)},${q(JSON.stringify({...payload,to:'safe@example.test'}))}::jsonb,true) p`);assert.equal(optional[0].p.error,'budget');
 const important=await work(`select app.communication_prepare_mail(${q('important-'+run)},${q(JSON.stringify({...payload,to:'safe@example.test'}))}::jsonb,false) p`);assert(important[0].p.lease);
 const duplicate=await work(`select app.communication_prepare_mail(${q('important-'+run)},${q(JSON.stringify({...payload,to:'safe@example.test'}))}::jsonb,false) p`);assert.equal(duplicate[0].p.error,'budget');
 console.log('OK: communications privacy, follow/like/reaction/watch coverage, preferences, verified recipients, revoked access, immutable retries, durable confirmation, scoped review alerts, signed webhook replay/out-of-order handling, suppression and shared reserved capacity.');
}finally{
 globalThis.fetch=original;
 await owner(`delete from app.mail_dispatches where recipient like ${q('%'+run+'%@example.test')} or effect_key like ${q('%'+run+'%')} returning effect_key`);
 await owner(`delete from app.sigma_subscribers where email like ${q('%'+run+'%@example.test')} returning id`);
 // The container is ephemeral; keep event fixtures available to other release
 // assertions instead of cascading deletes through unrelated review histories.
 await rm(bundle,{force:true});
}
