import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createHmac,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {rm} from 'node:fs/promises';
import {queryDatabase as db,sqlClient as testSql} from './lib/connection-test-db.mjs';

const root=process.cwd(),bundle=join(root,'node_modules',`.motor-flows-${process.pid}.mjs`);
await build({stdin:{resolveDir:root,contents:`export * from './src/lib/sii-motor';export * from './src/lib/sii-motor-contract';export * from './src/lib/sii-motor-conversions';export * from './src/lib/sii-motor-mcp';`},outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',plugins:[{name:'isolated-db',setup(b){b.onResolve({filter:/^(?:@\/lib\/db|\.\/db)$/},()=>({path:join(root,'tools/lib/connection-test-db.mjs')}));}}]});
const m=await import(pathToFileURL(bundle));
const owner=q=>db(q,null,true),actor=user=>({actorKind:'clerk',clerkUserId:user});
const free='motor-fixture-free',pro='motor-fixture-pro',other='motor-fixture-other';
const originalFetch=globalThis.fetch;
let badMetadata=false,reads=0;
const declared=m.declaredMotorArtifacts();
const bucket={
  async head(key){const a=declared.find(a=>key.endsWith(a.artifact));return a?{size:a.sizeBytes,etag:'fixture-etag',customMetadata:{sha256:badMetadata?'0'.repeat(64):a.sha256,signature:a.signatureBase64}}:null;},
  async get(key,options){reads++;const a=declared.find(a=>key.endsWith(a.artifact));return a?{body:new Blob([new Uint8Array(options.range?.length??a.sizeBytes)]).stream()}:null;},
};
const locals=(user,configured=false)=>({__testActor:user?actor(user):{actorKind:'public'},__testBindings:{SHOWCASE_MEDIA:bucket},__testEnv:configured?{SUPERII_CONVERTER_URL:'https://converter.example.test',SUPERII_CONVERTER_SECRET:'isolated-converter-secret-0123456789abcdef'}:{},auth:()=>({userId:user??null}),currentUser:async()=>user?{id:user,username:user,firstName:'Motor',lastName:'Fixture',emailAddresses:[],imageUrl:null}:null});
const request=()=>new Request('https://superii.site/api/motor/conversions',{method:'POST',headers:{origin:'https://superii.site','content-type':'application/json'},body:'{}'});
const source={sourceType:'huggingface',sourceRef:'fixture/public-model',visibility:'public'};
const reserve=(user,bytes,key=randomUUID(),visibility='public')=>db(`select app.sii_motor_reserve('huggingface','fixture/public-model','${'a'.repeat(40)}',null,null,'${visibility}',${bytes},'${key}','${'b'.repeat(64)}') as job`,actor(user));
try {
  for(const a of declared){assert(await m.verifyMotorSignature(a.sha256,a.signatureBase64),'Supplied artifact signature must verify against the pinned key');assert.equal(await m.verifyMotorSignature('0'.repeat(64),a.signatureBase64),false);}
  assert.deepEqual(m.parseMotorRange('bytes=-10',100),{offset:90,length:10});assert.equal(m.parseMotorRange('bytes=100-',100),'invalid');assert.equal(m.parseMotorRange('bytes=0-2,5-9',100),'invalid');
  assert.throws(()=>m.motorInstallCommand('x;rm','claude-code'));
  assert.equal(m.publicMotorBenchmarks('unknown'),null);
  await owner(`insert into app.profiles(clerk_user_id,handle,display_name,is_public) values ('${free}','${free}','Motor free',true),('${pro}','${pro}','Motor Pro',true),('${other}','${other}','Motor other',true) returning id`);
  await owner(`insert into app.subscriptions(clerk_user_id,plan_id,status,current_period_end) values('${pro}','pro','active',now()+interval '1 day') returning id`);
  await assert.rejects(()=>db('select app.sii_motor_storage() as storage'),/motor_auth_required/);
  assert.equal((await db('select app.sii_motor_storage() as storage',actor(free)))[0].storage.limitBytes,5*1024**3);
  assert.equal((await db('select app.sii_motor_storage() as storage',actor(pro)))[0].storage.limitBytes,25*1024**3);
  await assert.rejects(()=>reserve(free,1024,randomUUID(),'private'),/motor_private_plan_required/);
  const first=(await reserve(free,4*1024**3))[0].job;
  await assert.rejects(()=>reserve(free,2*1024**3),/motor_storage_limit/);
  assert.equal((await db('select id from app.sii_motor_conversions',actor(other))).length,0,'RLS hides another user’s conversions');
  await assert.rejects(()=>db(`update app.sii_motor_conversions set status='ready' where id='${first.id}' returning id`,actor(free)),/permission denied/);
  await db(`select app.sii_motor_dispatched('${first.id}',false)`,actor(free));
  assert.equal((await db('select app.sii_motor_storage() as storage',actor(free)))[0].storage.reservedBytes,0);
  const stable=randomUUID();const a=(await reserve(pro,6*1024**3,stable,'private'))[0].job,b=(await reserve(pro,6*1024**3,stable,'private'))[0].job;
  assert.equal(a.id,b.id);assert.equal(b.replayed,true);
  await db(`select app.sii_motor_dispatched('${a.id}',false)`,actor(pro));
  // Overlapping reservations cannot both spend the last 3 GiB of a Free plan.
  const races=await Promise.allSettled([reserve(other,3*1024**3),reserve(other,3*1024**3)]);
  assert.equal(races.filter(r=>r.status==='fulfilled').length,1);
  await assert.rejects(()=>m.submitMotorConversion(locals(null),request(),source,randomUUID()),e=>e.status===401);
  const before=(await owner('select count(*)::int n from app.sii_motor_conversions'))[0].n;
  await assert.rejects(()=>m.submitMotorConversion(locals(free),request(),source,randomUUID()),e=>e.status===503&&e.code==='converter_unavailable');
  assert.equal((await owner('select count(*)::int n from app.sii_motor_conversions'))[0].n,before,'Unavailable service creates no fake queued job');
  let accepted=false,dispatches=0;
  globalThis.fetch=async(url,options)=>{
    if(String(url).startsWith('https://huggingface.co/api/models/'))return Response.json({id:'fixture/public-model',private:false,gated:false,sha:'a'.repeat(40),siblings:[{rfilename:'model.safetensors',size:1024**3}]});
    assert.equal(String(url),'https://converter.example.test/internal/v1/convert');dispatches++;assert.equal(options.redirect,'manual');
    const input=JSON.parse(options.body);assert.equal(input.maxOutputBytes,1.25*1024**3);return accepted?Response.json({accepted:true,jobId:input.jobId}):new Response(null,{status:503});
  };
  await assert.rejects(()=>m.submitMotorConversion(locals(free,true),request(),source,randomUUID()),e=>e.status===503);
  assert.equal((await db('select app.sii_motor_storage() as storage',actor(free)))[0].storage.reservedBytes,0,'Rejected upstream frees the reservation');
  accepted=true;const key=randomUUID();const queued=await m.submitMotorConversion(locals(free,true),request(),source,key);assert.equal(queued.status,202);assert.equal(queued.body.status,'queued');
  const calls=dispatches;const replay=await m.submitMotorConversion(locals(free,true),request(),source,key);assert.equal(replay.body.id,queued.body.id);assert.equal(dispatches,calls,'Retry dispatches once');
  // A real published native revision backs the signed model fixture. The storage
  // mock models immutable object metadata; these bytes are never release archives.
  const profile=(await owner(`select id from app.profiles where clerk_user_id='${pro}'`))[0].id;
  const org=(await owner(`insert into app.organizations(handle,name,full_name,organization_type) values('motor-fixture-team','Motor team','Motor team','company') returning id`))[0].id;
  await owner(`insert into app.organization_members(organization_id,profile_id,role) values('${org}','${profile}','owner') returning profile_id`);
  await owner(`insert into app.subscriptions(organization_id,plan_id,status,provider_subscription_id,current_period_end) values('${org}','team','active','motor-fixture-paid-seats',now()+interval '1 day') returning id`);
  await owner(`insert into app.payment_orders(profile_id,organization_id,plan_id,seat_count,provider_payment_id,price_amount_cents,status) values('${profile}','${org}','team',2,'motor-fixture-paid-seats',4000,'finished') returning id`);
  assert.equal((await db(`select app.sii_motor_storage('${org}') as storage`,actor(pro)))[0].storage.limitBytes,100*1024**3,'Team allowance uses paid seats');
  await owner(`insert into app.organization_members(organization_id,profile_id,role) select '${org}',id,'member' from app.profiles where clerk_user_id in('${free}','${other}') returning profile_id`);
  assert.equal((await db(`select app.sii_motor_storage('${org}') as storage`,actor(pro)))[0].storage.limitBytes,100*1024**3,'Unpaid member additions do not increase storage');
  await assert.rejects(()=>db(`select app.sii_motor_storage('${org}') as storage`,actor(other)),/motor_owner_required/);
  const repo=(await owner(`select * from app.create_repository_with_revision('${profile}',null,'model','motor-derived-fixture','Motor package','Published fixture','mit','text-generation','sii-motor','text','# Fixture','{}')`))[0];
  await owner(`update app.repository_revisions set status='published',published_at=now(),manifest_sha256=repeat('c',64),commit_sha=repeat('d',64) where id='${repo.revision_id}' returning id`);
  await owner(`update app.repositories set status='published',published_at=now(),latest_revision_id='${repo.revision_id}' where id='${repo.repository_id}' returning id`);
  for(const artifact of declared)await owner(`insert into app.sii_motor_releases(version,artifact,kind,platform,r2_key,sha256,signature_base64,size_bytes,supported_model_families,model_id,source_type,source_ref,source_revision,repository_id,revision_id,integrity_verified_at,published_at,is_latest) values('0.1.0','${artifact.artifact}','${artifact.kind}','macos-arm64','motor/releases/0.1.0/${artifact.artifact}','${artifact.sha256}','${artifact.signatureBase64}',${artifact.sizeBytes},array['lfm3'],${artifact.kind==='model'?`'superii-lfm3-1.7b','huggingface','LiquidAI/LFM3-1.7B','${'e'.repeat(40)}','${repo.repository_id}','${repo.revision_id}'`:'null,null,null,null,null,null'},now(),now(),true) returning id`);
  const manifest=await m.motorManifest(locals(null));assert.equal(manifest.catalog.length,1);assert.equal(manifest.artifacts.length,1);assert.equal(manifest.updates.automaticInstall,false);
  const publicLocals=locals(null),certificate=()=>m.repositoryMotorDetails(testSql(publicLocals),repo.repository_id,repo.revision_id,`${pro}/motor-derived-fixture`,publicLocals);
  assert.equal((await certificate()).certification.modelId,m.motorModelId);
  await owner(`update app.sii_motor_releases set is_latest=false where kind='engine' returning id`);
  assert.equal((await certificate()).certification,null,'A model cannot launch without an available compatible engine');
  await owner(`update app.sii_motor_releases set is_latest=true where kind='engine' returning id`);
  const sourceRepo=(await owner(`select * from app.create_repository_with_revision('${profile}',null,'model','motor-source-fixture','Motor source','Published source fixture','mit','text-generation','mlx','text','# Fixture','{}')`))[0];
  await owner(`update app.repository_revisions set status='published',published_at=now(),manifest_sha256=repeat('c',64),commit_sha=repeat('d',64) where id='${sourceRepo.revision_id}' returning id`);
  await owner(`update app.repositories set status='published',published_at=now(),latest_revision_id='${sourceRepo.revision_id}' where id='${sourceRepo.repository_id}' returning id`);
  await owner(`update app.sii_motor_releases set source_type='superii_repo',source_ref='${pro}/motor-source-fixture',source_revision='${sourceRepo.revision_id}' where kind='model' and repository_id='${repo.repository_id}' returning id`);
  const sourceDetails=()=>m.repositoryMotorDetails(testSql(publicLocals),sourceRepo.repository_id,sourceRepo.revision_id,`${pro}/motor-source-fixture`,publicLocals);
  assert.equal((await sourceDetails()).derived[0].modelId,m.motorModelId);
  await owner(`update app.sii_motor_releases set source_revision='old' where kind='model' and repository_id='${repo.repository_id}' returning id`);
  assert.equal((await sourceDetails()).derived.length,0,'A new source revision cannot inherit an old conversion');
  await owner(`update app.sii_motor_releases set source_type='huggingface',source_ref='LiquidAI/LFM3-1.7B',source_revision='${'e'.repeat(40)}' where kind='model' and repository_id='${repo.repository_id}' returning id`);
  const dedup=await m.submitMotorConversion(locals(free),request(),{...source,sourceRef:'LiquidAI/LFM3-1.7B'},randomUUID());assert.equal(dedup.body.alreadyCertified,true);assert.equal(dedup.status,200);
  const modelArtifact=declared.find(item=>item.kind==='model'),modelPath=`https://superii.site/motor/download/0.1.0/${modelArtifact.artifact}`;
  const modelHead=user=>m.motorDownload(locals(user),new Request(modelPath,{method:'HEAD'}),'0.1.0',modelArtifact.artifact);
  assert.equal((await modelHead(null)).status,200);
  await owner(`update app.repositories set visibility='private' where id='${repo.repository_id}' returning id`);
  for(const user of [null,pro])await assert.rejects(()=>modelHead(user),e=>e.status===404,'A private repository cannot use public distribution, even for its owner');
  await owner(`update app.repositories set visibility='public',status='draft' where id='${repo.repository_id}' returning id`);
  for(const user of [null,pro])await assert.rejects(()=>modelHead(user),e=>e.status===404,'An unpublished repository cannot use public distribution');
  await owner(`update app.repositories set status='published' where id='${repo.repository_id}' returning id`);
  const draftRevision=(await owner(`insert into app.repository_revisions(repository_id,sequence,created_by) values('${repo.repository_id}',2,'${pro}') returning id`))[0].id;
  await owner(`update app.sii_motor_releases set revision_id='${draftRevision}' where kind='model' and repository_id='${repo.repository_id}' returning id`);
  for(const user of [null,pro])await assert.rejects(()=>modelHead(user),e=>e.status===404,'An unpublished revision cannot use public distribution');
  await owner(`update app.sii_motor_releases set revision_id='${repo.revision_id}' where kind='model' and repository_id='${repo.repository_id}' returning id`);
  assert.equal((await modelHead(null)).status,200);
  const artifact=declared[0],path=`https://superii.site/motor/download/0.1.0/${artifact.artifact}`;
  const head=await m.motorDownload(locals(null),new Request(path,{method:'HEAD'}),'0.1.0',artifact.artifact);assert.equal(head.status,200);assert.equal(head.headers.get('x-sii-sha256'),artifact.sha256);assert.equal(reads,0);
  const partial=await m.motorDownload(locals(null),new Request(path,{headers:{range:'bytes=10-19'}}),'0.1.0',artifact.artifact);assert.equal(partial.status,206);assert.equal((await partial.arrayBuffer()).byteLength,10);assert.equal(partial.headers.get('content-range'),`bytes 10-19/${artifact.sizeBytes}`);
  assert.equal((await m.motorDownload(locals(null),new Request(path,{headers:{range:'bytes=999999999-'}}),'0.1.0',artifact.artifact)).status,416);
  await assert.rejects(()=>m.motorDownload(locals(null),new Request(path),'9.0.0','missing.tar.gz'),e=>e.status===404);
  badMetadata=true;await assert.rejects(()=>m.motorDownload(locals(null),new Request(path),'0.1.0',artifact.artifact),e=>e.status===503);badMetadata=false;
  const raw=JSON.stringify({eventId:randomUUID(),jobId:queued.body.id,status:'converting'}),secret='isolated-converter-secret-0123456789abcdef',timestamp=String(Math.floor(Date.now()/1000));
  const headers=new Headers({'x-sii-timestamp':timestamp,'x-sii-signature':createHmac('sha256',secret).update(`${timestamp}.${raw}`).digest('hex')});assert(await m.verifyMotorCallback(raw,headers,secret));assert.equal(await m.verifyMotorCallback(raw+' ',headers,secret),false);assert.equal(await m.verifyMotorCallback(raw,headers,secret,Number(timestamp)+301),false);
  const releaseId=(await owner(`select id from app.sii_motor_releases where kind='model' and repository_id='${repo.repository_id}'`))[0].id;
  const completed=(await db(`select app.sii_motor_reserve('huggingface','LiquidAI/LFM3-1.7B','${'e'.repeat(40)}',null,null,'public',${2*1024**3},'${randomUUID()}','${'f'.repeat(64)}') as job`,actor(pro)))[0].job;
  const event={eventId:randomUUID(),jobId:completed.id,status:'ready',releaseId};
  async function callback(value){
    const body=JSON.stringify(value),now=String(Math.floor(Date.now()/1000));
    return m.motorCallback(locals(null,true),new Request('https://superii.site/api/motor/callback',{method:'POST',headers:{'content-type':'application/json','x-sii-timestamp':now,'x-sii-signature':createHmac('sha256',secret).update(`${now}.${body}`).digest('hex')},body}));
  }
  await assert.rejects(()=>db(`select app.sii_motor_callback('${event.eventId}','${'a'.repeat(64)}','${completed.id}','ready','${releaseId}',null)`,actor(pro)),/permission denied/);
  await assert.rejects(()=>callback({...event,eventId:randomUUID(),jobId:queued.body.id}),/motor_unverified_result/,'An authentic callback cannot attach another owner or source result');
  badMetadata=true;await assert.rejects(()=>callback(event),e=>e.status===503);badMetadata=false;
  await owner(`update app.repositories set latest_revision_id=null where id='${repo.repository_id}' returning id`);
  await assert.rejects(()=>callback(event),/motor_unverified_result/,'A withdrawn revision cannot complete a conversion');
  await owner(`update app.repositories set latest_revision_id='${repo.revision_id}' where id='${repo.repository_id}' returning id`);
  assert.equal((await (await callback(event)).json()).accepted,true);
  const finished=(await db(`select status,derived_repo_id,receipt_json from app.sii_motor_conversions where id='${completed.id}'`,actor(pro)))[0];
  assert.equal(finished.status,'ready');assert.equal(finished.derived_repo_id,repo.repository_id);assert.equal(finished.receipt_json.releaseId,releaseId);
  assert.equal((await (await callback(event)).json()).replayed,true);
  await assert.rejects(()=>callback({...event,status:'failed',errorCode:'conversion_failed'}),/motor_callback_conflict/,'A replayed event cannot change its result');
  const tools=new Map(),server={registerTool:(name,config,handler)=>tools.set(name,{config,handler})};m.registerMotorPublicTools(server,locals(null));m.registerMotorWorkTools(server,locals(null),request());assert.equal(tools.size,4);
  for(const [name,input] of [['list_sii_motor_models',{}],['get_verified_benchmarks',{}],['get_sii_motor_setup',{model_id:m.motorModelId,harness:'cline',platform:'macos-arm64'}]])assert.equal((await tools.get(name).handler(input)).isError,false,name);
  assert.equal((await tools.get('request_sii_model_conversion').handler({source_type:'huggingface',source_ref:'fixture/public-model',visibility:'public',idempotency_key:randomUUID()})).isError,true);
  console.log('OK: Sii Motor signatures, ranges, authenticated conversion, RLS, Free/Pro/paid-Team quotas, concurrent reservations, upstream rejection, deduplication, authenticated completion/replay and four MCP handlers.');
} finally {
  globalThis.fetch=originalFetch;
  await owner(`delete from app.sii_motor_callbacks where job_id in (select id from app.sii_motor_conversions where user_id in(select id from app.profiles where clerk_user_id like 'motor-fixture-%')) returning event_id`).catch(()=>{});
  await owner(`delete from app.sii_motor_conversions where user_id in(select id from app.profiles where clerk_user_id like 'motor-fixture-%') returning id`).catch(()=>{});
  await owner(`delete from app.sii_motor_releases where repository_id in(select id from app.repositories where slug='motor-derived-fixture') or kind='engine' returning id`).catch(()=>{});
  await owner(`delete from app.repositories where slug in('motor-derived-fixture','motor-source-fixture') returning id`).catch(()=>{});
  await owner(`delete from app.subscriptions where clerk_user_id like 'motor-fixture-%' returning id`).catch(()=>{});
  await owner(`delete from app.subscriptions where organization_id in(select id from app.organizations where handle='motor-fixture-team') returning id`).catch(()=>{});
  await owner(`delete from app.payment_orders where provider_payment_id='motor-fixture-paid-seats' returning id`).catch(()=>{});
  await owner(`delete from app.organization_members where organization_id in(select id from app.organizations where handle='motor-fixture-team') returning profile_id`).catch(()=>{});
  await owner(`delete from app.organizations where handle='motor-fixture-team' returning id`).catch(()=>{});
  await owner(`delete from app.profiles where clerk_user_id like 'motor-fixture-%' returning id`).catch(()=>{});
  await rm(bundle,{force:true});
}
