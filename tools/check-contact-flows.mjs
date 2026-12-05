// Real PostgreSQL integration; mail is captured locally, never sent externally.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { resolve, join } from 'node:path';
import { rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { queryDatabase as db } from './lib/connection-test-db.mjs';
const root=resolve(import.meta.dirname,'..'), bundle=join(root,'node_modules',`.contact-flow-${process.pid}.mjs`);
await build({stdin:{resolveDir:root,contents:`export * as route from './src/pages/api/contact.ts'; export * as mail from './src/lib/contact-email.ts';`},outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent',plugins:[{name:'isolated-db',setup(b){b.onResolve({filter:/^(?:@\/lib\/db|\.\/db)$/},()=>({path:join(root,'tools/lib/connection-test-db.mjs')}));}}]});
const {route,mail}=await import(pathToFileURL(bundle).href);
const run=randomUUID().slice(0,8), original=globalThis.fetch, sent=[], accepted=new Map();
const env={RESEND_API_KEY:'local-test-only',CONTACT_EMAIL_FROM:'Super ii <contact@example.test>',CONTACT_EMAIL_TO:'team@example.test',CONTACT_EMAIL_REPLY_TO:'hello@example.test'};
const q=v=>"'"+String(v).replaceAll("'","''")+"'", owner=sql=>db(sql,null,true);
const locals=(configured=false,actor={actorKind:'public'})=>({__testActor:actor,__testEnv:configured?env:{}});
const payload=(interest='founding-team')=>({name:'Contact <test>',email:`${run}-${randomUUID().slice(0,8)}@example.test`,interest,message:'A labelled isolated test. <script>alert(1)</script> https://untrusted.example',request_id:randomUUID()});
async function submit(p,l=locals(),headers={}){return route.POST({locals:l,request:new Request('https://superii.example.test/api/contact',{method:'POST',headers:{origin:'https://superii.example.test','content-type':'application/json','cf-connecting-ip':p.request_id,...headers},body:JSON.stringify(p)})});}
function ddl(sql){const c=process.env.SUPERII_TEST_PG_CONTAINER;assert.match(c??'',/^superii-postgres-test-[0-9]+$/);execFileSync('docker',['exec',c,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','superii_test','-c',sql],{stdio:'pipe'});}
let timeoutOnce=false, reject=false;
globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.resend.com/emails');const body=JSON.parse(options.body),key=options.headers['Idempotency-Key'];sent.push({body,key});if(reject)return new Response('{}',{status:422});if(accepted.has(key))assert.deepEqual(body,accepted.get(key).body);else accepted.set(key,{body,id:randomUUID()});if(timeoutOnce){timeoutOnce=false;throw new Error('ambiguous provider timeout');}return Response.json({id:accepted.get(key).id});};
try{
  // Every visible topic, including both founding choices, persists as an anonymous visitor.
  for(const topic of Object.keys(mail.contactTopics)){
    const p=payload(topic),response=await submit(p);assert.equal(response.status,201,topic);assert.equal((await response.json()).id,p.request_id);
    assert.equal((await owner(`select count(*)::int as n from app.contact_deliveries where submission_id=${q(p.request_id)}`))[0].n,2);
  }
  const p=payload(), actor={actorKind:'clerk',clerkUserId:`contact-member-${run}`};
  const responses=await Promise.all([submit(p,locals(false,actor)),submit(p,locals(false,actor))]);
  assert(responses.every(r=>r.status===201));
  assert.equal((await owner(`select count(*)::int as n from app.contact_submissions where id=${q(p.request_id)}`))[0].n,1);
  assert.equal((await owner(`select count(*)::int as n from app.waitlist where email=${q(p.email)}`))[0].n,1);
  assert.equal((await submit({...p,message:'Different request body'})).status,409);
  // No public/member access to the delivery payloads or worker operations.
  for(const a of [null,actor]){
    await assert.rejects(db('select * from app.contact_deliveries',a));
    await assert.rejects(db('select app.claim_contact_deliveries(null,2)',a));
    await assert.rejects(db(`select app.prepare_contact_delivery(${q(randomUUID())},${q(randomUUID())},'{}')`,a));
  }
  // A failing waitlist step rolls back the message AND delivery records.
  const failing=payload();
  ddl(`alter table app.waitlist add constraint contact_test_reject check(email<>${q(failing.email)})`);
  try{assert.equal((await submit(failing)).status,500);assert.equal((await owner(`select count(*)::int as n from app.contact_submissions where id=${q(failing.request_id)}`))[0].n,0);}
  finally{ddl('alter table app.waitlist drop constraint contact_test_reject');}
  assert.equal((await submit(failing)).status,201);
  // Existing interest can be contacted again: upsert runs inside the definer transaction.
  const repeated={...p,request_id:randomUUID()};assert.equal((await submit(repeated)).status,201);
  assert.equal((await submit({...p,request_id:randomUUID()})).status,429);
  // Safe receipts do not amplify submitted links/text. Team gets the escaped message.
  await mail.deliverContactMail(locals(true),p.request_id);
  const pair=sent.slice(-2), receipt=pair.find(x=>x.body.to[0]===p.email),team=pair.find(x=>x.body.to[0]===env.CONTACT_EMAIL_TO);
  assert(receipt&&team);assert.equal(receipt.body.reply_to,env.CONTACT_EMAIL_REPLY_TO);assert.equal(team.body.reply_to,p.email);
  assert(receipt.body.html.includes('/brand/super-ii-logo.png'));assert(!receipt.body.html.includes('untrusted.example'));assert(!receipt.body.text.includes('untrusted.example'));
  assert(team.body.html.includes('&lt;script&gt;'));assert(!team.body.html.includes('<script>'));
  const before=sent.length;await mail.deliverContactMail(locals(true),p.request_id);assert.equal(sent.length,before);
  // Successful provider acceptance + lost response: exact payload and key are retained.
  const uncertain=payload('feedback');timeoutOnce=true;
  assert.equal((await submit(uncertain,locals(true))).status,201);
  const first=sent.find(x=>x.body.subject.includes(uncertain.request_id.slice(0,8)));
  await owner(`update app.contact_deliveries set available_at=now()-interval '1 minute' where submission_id=${q(uncertain.request_id)} returning id`);
  const altered=locals(true);altered.__testEnv={...env,CONTACT_EMAIL_FROM:'New name <contact@example.test>'};
  await mail.deliverContactMail(altered,uncertain.request_id);
  assert.deepEqual(sent.filter(x=>x.key===first.key).map(x=>x.body),[first.body,first.body]);
  assert.equal((await owner(`select count(*)::int as n from app.contact_deliveries where submission_id=${q(uncertain.request_id)} and state='sent'`))[0].n,2);
  // Definitive rejection stops; ambiguous old leases stop before idempotency expires.
  const rejected=payload('privacy');reject=true;assert.equal((await submit(rejected,locals(true))).status,201);reject=false;
  assert.equal((await owner(`select count(*)::int as n from app.contact_deliveries where submission_id=${q(rejected.request_id)} and state='failed'`))[0].n,2);
  const expired=payload();await submit(expired);await owner(`update app.contact_deliveries set first_attempt_at=now()-interval '24 hours',attempts=1 where submission_id=${q(expired.request_id)} returning id`);
  const beforeExpired=sent.length;await mail.deliverContactMail(locals(true),expired.request_id);assert.equal(sent.length,beforeExpired);
  // Honeypot, hostile origin, invalid/non-object/oversized payloads remain bounded.
  assert.equal((await submit({...payload(),website:'bot.example'})).status,202);
  assert.equal((await submit(payload(),locals(),{origin:'https://other.example'})).status,403);
  assert.equal((await submit({...payload(),message:'x'.repeat(4001)})).status,422);
  assert.equal((await submit({...payload(),message:'x'.repeat(21000)})).status,413);
  const nullResponse=await route.POST({locals:locals(),request:new Request('https://superii.example.test/api/contact',{method:'POST',headers:{origin:'https://superii.example.test','content-type':'application/json'},body:'null'})});assert.equal(nullResponse.status,400);
  // The guarded enterprise gateway's legacy contract also atomically queues mail.
  const legacy=payload('enterprise');await db(`select app.submit_contact(${q(legacy.name)},${q(legacy.email)},'enterprise',${q(legacy.message)},repeat('a',64),'test')`);
  assert.equal((await owner(`select count(*)::int as n from app.contact_deliveries d join app.contact_submissions c on c.id=d.submission_id where c.email=${q(legacy.email)}`))[0].n,2);
  // Concurrent workers lease each job once; stale acknowledgements cannot win.
  const leased=payload();await submit(leased);
  const worker={actorKind:'contact-mailer'};
  const claims=await Promise.all([db(`select app.claim_contact_deliveries(${q(leased.request_id)},2) as jobs`,worker),db(`select app.claim_contact_deliveries(${q(leased.request_id)},2) as jobs`,worker)]);
  const jobs=claims.flatMap(rows=>rows[0].jobs);assert.equal(jobs.length,2);assert.equal(new Set(jobs.map(j=>j.id)).size,2);
  assert.equal((await db(`select app.finish_contact_delivery(${q(jobs[0].id)},${q(randomUUID())},${q(randomUUID())},null) as finished`,worker))[0].finished,false);
  // A rolling daily reservation cap cannot be bypassed by concurrent requests.
  await owner(`insert into app.contact_submissions(name,email,interest,message,network_hash) select 'Budget test',${q(run+'-budget-')}||g||'@example.test','feedback','Isolated budget fixture',repeat('b',64) from generate_series(1,40) g returning id`);
  await owner(`insert into app.contact_deliveries(submission_id,kind,state,attempts,first_attempt_at) select c.id,k.kind,'sent',1,now() from app.contact_submissions c cross join (values ('team'),('receipt')) k(kind) where c.email like ${q(run+'-budget-%')} returning id`);
  const limited=payload();await submit(limited);const beforeCap=sent.length;await mail.deliverContactMail(locals(true),limited.request_id);assert.equal(sent.length,beforeCap);
  assert.equal((await owner(`select count(*)::int as n from app.contact_deliveries where submission_id=${q(limited.request_id)} and state='queued' and attempts=0`))[0].n,2);
  console.log('OK: nine contact topics, atomic rollback, retry deduplication, rate limits, private mail jobs, branded receipts, frozen provider retries and legacy quote compatibility.');
}finally{globalThis.fetch=original;await owner(`delete from app.contact_submissions where email like ${q(run+'-%@example.test')} returning id`);await owner(`delete from app.waitlist where email like ${q(run+'-%@example.test')} returning id`);await rm(bundle,{force:true});}
