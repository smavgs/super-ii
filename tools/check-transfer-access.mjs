import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
const require=createRequire(import.meta.url);
const {Miniflare,convertV4MiniflareOptions}=createRequire(require.resolve('wrangler/package.json'))('miniflare');
const {rows,client,previousClient,legacyClient}=JSON.parse(await readFile('src/data/sii-torrent/release.json','utf8'));
const row=rows.find(r=>r.id.startsWith('Qwen4-')), origin='https://superii.site';
// Only this isolated Worker fixture supplies a synthetic Clerk actor and R2 ranges.
const {outputFiles}=await build({
 stdin:{resolveDir:process.cwd(),contents:`
 import {releaseFile} from './src/lib/transfer-route';
 import {POST} from './src/pages/api/torrent/device';
 import {GET as motor} from './src/pages/motor/download/[version]/[artifact]';
 import {rows,files,mistralBase,finetune} from './src/lib/sii-torrent';
 import {ledger,initLedger,HOUR} from './src/lib/transfer-ledger';
 import {matchedReleases} from './src/lib/transfer-catalog';
 import {transferIntent,receive} from './src/lib/transfer-intent';
 export {SiiSwarm} from './src/lib/sii-swarm';
 export class Trial {
  constructor(state){this.sql=state.storage.sql; initLedger(this.sql)}
  async fetch(){
   const call=(op,at=0)=>ledger(this.sql,op,at).status;
   const reserve=(id,size=1,owner='trial')=>({action:'reserve',id,owner,size});
   const runs=Array.from({length:7},(_,i)=>call(reserve('r'+i)));
   call({action:'done',id:'r2'});
   runs.push(call(reserve('r7')));
   runs.push(call(reserve('a',8*1024**3,'limited')),call(reserve('b',1,'limited')));
   runs.push(call(reserve('c',1,'limited'),24*HOUR));
   const read={action:'read',scope:'unfold',hash:'sample'};
   call({...read,action:'start',network:'local',code:'code'});
   runs.push(call(read),call({action:'allow',owner:'test',code:'code'},600001));
   const grant={...read,scope:'seed:test',hash:'file'};
   call({...grant,action:'issue',owner:'test'});
   runs.push(call(grant),call(grant,4*HOUR));
   return Response.json(runs);
  }
 }
 export default { async fetch(request,env){
  const path=new URL(request.url).pathname;
  const locals={...env,auth:()=>({userId:request.headers.get('x-fixture-user')}),
   SHOWCASE_MEDIA:{async get(key,{range}){
    if(!range||range.length>32)throw Error('Use a small range');
    const file=files.get('/'+key);
    return {size:file.bytes,customMetadata:{sha256:file.hash},body:new Response(new Uint8Array(range.length)).body};
   }}};
  if(path==='/trial')return env.TRIAL.get(env.TRIAL.idFromName('ledger')).fetch(request);
  if(path==='/filters')return Response.json([
    matchedReleases({query:'Phi-3.5-Mini-Instruct',license:'MIT'},'capsules','all').length,
    matchedReleases({query:'Meta Llama 3.2 1B'},'capsules','all').length,
    matchedReleases({query:'Granite',author:'IBM'},'capsules','all').length,
    matchedReleases({query:'SmolLM3',author:'Hugging Face'},'capsules','all').length,
    matchedReleases({query:'Llama-3.2-1B-Instruct',author:'distil-labs'},'capsules','all').length,
    matchedReleases({query:'Granite-3.3-2B-Instruct'},'sponges','all').length,
    matchedReleases({query:'Turkish'},'','all').length,matchedReleases({},'capsules','all').length,
    matchedReleases({},'sponges','all').length,matchedReleases({format:'MLX'},'','all').length,
    matchedReleases({},'','external').length,matchedReleases({maxSizeBytes:4000000},'','all').length,
    matchedReleases({query:'Qwen4', license:'Apache-2.0'},'','all').length,
    matchedReleases({query:'Qwen4', license:'LFM'},'','all').length,
    matchedReleases({query:'Mistral 7B v0.3'},'','all').length,
    matchedReleases({query:'Mistral',license:'Apache-2.0'},'','all').length,
    matchedReleases({query:'Mistral'},'capsules','all').length,
    matchedReleases({query:'Mistral'},'sponges','all').length,
    matchedReleases({query:'NVIDIA Nemotron Dory2.0'},'capsules','all').length,
    matchedReleases({query:'Dory2.0 Q4_K_M'},'capsules','all').length,
    matchedReleases({query:'Dory2.0 Q8_0'},'capsules','all').length,
    matchedReleases({query:'Dory2.0'},'sponges','all').length,
    matchedReleases({query:'Inkling 2 Mini Deloop',author:'ilintar',license:'Apache-2.0'},'capsules','all').length,
    matchedReleases({query:'Inkling Q8_0',author:'ggml-org'},'sponges','all').length,
    matchedReleases({query:'Qwen3.5 4B',license:'Apache-2.0'},'capsules','all').length,
    matchedReleases({query:'Qwen3.5-4B'},'sponges','all').length,
    matchedReleases({query:'Qwen3.5',author:'MuXodious'},'capsules','all').length,
    matchedReleases({query:'Qwen3.5 4B',maxSizeBytes:10000000},'capsules','all').length,
    matchedReleases({query:'Gemma 4 E4B',license:'Apache-2.0'},'capsules','all').length,
    matchedReleases({query:'Gemma-4-E4B'},'sponges','all').length,
    matchedReleases({query:'Gemma4',author:'MuXodious'},'capsules','all').length,
    matchedReleases({query:'Gemma 4 E4B',maxSizeBytes:200000000},'capsules','all').length,
    matchedReleases({query:'Google DeepMind Arabic Max'},'capsules','all').length,
    matchedReleases({query:'DeepSeek VL2 Tiny',format:'MLX',modality:'image'},'capsules','all').length,
    matchedReleases({query:'DeepSeek-VL2-Tiny',author:'gaoqie',license:'Apache'},'capsules','all').length,
    matchedReleases({query:'DeepSeekVL2',author:'mlx-community'},'sponges','all').length,
    matchedReleases({query:'DeepSeek',format:'GGUF'},'capsules','all').length,
    matchedReleases({query:'GPT-OSS 20B',license:'Apache-2.0'},'capsules','all').length,
    matchedReleases({query:'gpt-oss-20b',author:'ggml-org'},'sponges','all').length,
    matchedReleases({query:'OpenAI GPT OSS MXFP4',maxSizeBytes:6000000},'capsules','all').length,
    matchedReleases({query:'GPT-OSS GLM 4.6'},'capsules','all').length,
    matchedReleases({query:'MiniCPM5-2B',license:'Apache-2.0'},'capsules','all').length,
    matchedReleases({query:'OpenBMB MiniCPM5 2B',author:'openbmb'},'sponges','all').length,
    matchedReleases({query:'MiniCPM5',author:'saidutta69'},'capsules','all').length,
    matchedReleases({query:'MiniCPM5 SRIQ v1.5'},'capsules','all').length,
    matchedReleases({query:'Ornith-1.5-9B'},'capsules','all').length,
    matchedReleases({query:'Ornith 1.5 9B',license:'MIT'},'capsules','all').length,
    matchedReleases({query:'Ornith 1.5',license:'Apache-2.0',author:'junafinity'},'capsules','all').length,
    matchedReleases({query:'Ornith',author:'protoLabsAI'},'sponges','all').length,
    matchedReleases({query:'Ornith',maxSizeBytes:50000000},'capsules','all').length,
    matchedReleases({query:'Thinking Machines',maxSizeBytes:71765},'capsules','all').length,
    !!transferIntent(receive(mistralBase.id,'save')),!!transferIntent(receive(finetune.id,'save')),
    transferIntent(receive(finetune.id,'magnet'))?.kind,transferIntent(receive(finetune.id))?.kind,
    transferIntent(receive(mistralBase.id,'magnet')),transferIntent(receive(mistralBase.id)),
    matchedReleases({query:'Norah2030'},'capsules','all').map(r=>r.id),
    matchedReleases({author:'Norah2030',license:'Apache-2.0'},'capsules','all').length,
    !!transferIntent(receive(rows[0].id)),transferIntent(receive(rows[0].id)+'&next=elsewhere'),
    transferIntent('/receive?item=../bad'),transferIntent(receive('U-1234567890','file'))]);
  if(path==='/device')return POST({request,locals});
  if(path==='/motor')return motor({request,locals,params:{version:'0.1.0',artifact:'sii-motor-macos-arm64.tar.gz'}});
  if(path==='/api/torrent/status')return env.SII_SWARM.get(env.SII_SWARM.idFromName('health')).fetch(request);
  if(request.headers.has('x-navigation')){
   request=new Request(request);
   request.headers.set('sec-fetch-mode','navigate');
  }
  return releaseFile({request,locals});
 }};`},
 bundle:true,write:false,platform:'browser',format:'esm',external:['cloudflare:workers'],
 plugins:[{name:'transfer-fixture',setup(b){
  b.onResolve({filter:/^\.\/db$/},a=>({path:a.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const runtimeBinding=(l,k)=>l[k],setSqlActorContext=()=>{},sqlClient=()=>null;'}));
 }}]
});
const runtime=new Miniflare(convertV4MiniflareOptions({
 modules:true,script:outputFiles[0].text,compatibilityDate:'2026-08-27',compatibilityFlags:['nodejs_compat'],
 durableObjects:{SII_SWARM:{className:'SiiSwarm',useSQLite:true},TRIAL:{className:'Trial',useSQLite:true}},r2Buckets:['SHOWCASE_MEDIA']
}));
const user={'x-fixture-user':'account-a'},range={range:'bytes=13-28'};
const get=(path,headers={},method='GET')=>runtime.dispatchFetch(origin+path,{headers,method,redirect:'manual'});
const post=(path,body,headers={})=>runtime.dispatchFetch(origin+path,{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json',...headers}});
try{
 assert.deepEqual(await (await get('/trial')).json(),[200,200,200,200,200,200,429,200,200,429,200,202,401,200,401]);
 assert.deepEqual(await (await get('/filters')).json(),[4,4,3,3,1,1,2,83,19,3,0,2,2,0,7,6,6,1,10,6,4,2,1,1,8,2,2,1,10,1,3,9,1,1,1,1,0,10,1,2,1,10,1,1,1,6,5,1,1,1,0,true,true,'torrent','model',null,null,['Mistral-7B-Instruct-v0.3-Finetune-Q4_K_M'],0,true,null,null,null]);
 const missing=await (await get('/api/torrent/status')).json();
 assert.equal(missing.hosted.entries[row.infohash],false);
 for(const path of [...rows.flatMap(r=>['/'+r.key,r.torrent]),'/'+client.r2_key,'/'+previousClient.r2_key,'/'+legacyClient.r2_key,'/motor']){
  for(const method of ['GET','HEAD'])assert.equal((await get(path,range,method)).status,401,path);
 }
 assert.equal((await get('/'+row.key,{...user,...range,'sec-fetch-site':'cross-site'})).status,401);
 const nav=await get('/'+row.key,{'x-navigation':'1'});
 assert.equal(nav.status,302);assert.equal(nav.headers.get('location'),'/receive?item='+row.id);
 const checkRange=async(path,headers)=>{
  const response=await get(path,{...headers,...range});
  assert.equal(response.status,206);
  assert.match(response.headers.get('cache-control'),/private, no-store/);
  assert.equal(response.headers.get('content-length'),'16');
  assert.equal((await response.arrayBuffer()).byteLength,16);
 };
 await checkRange('/'+row.proofKey,{});
 await checkRange('/'+row.key,user);
 for(const m of rows.filter(r=>r.id.startsWith('Mistral-')||r.id.startsWith('Dory2.0-')||r.id.startsWith('Inkling-2-Mini-')||r.id.startsWith('Qwen3.5-4B-')||r.id.startsWith('Ornith-1.5-9B-')||r.id.startsWith('MiniCPM5-2B-')||r.id.startsWith('DeepSeek-VL2-Tiny-')||r.id.startsWith('GPT-OSS-20B-')||r.id.startsWith('Gemma-4-E4B-'))){
  const member={'x-fixture-user':'member-'+m.id,origin};
  await checkRange('/'+m.proofKey,{});
  await checkRange('/'+m.key,member);
  const issued=await post(m.torrent+'?magnet=1',{},member);
  assert.equal(issued.status,200);
  const link=new URL((await issued.json()).magnet);
  assert.equal(link.searchParams.get('xt'),'urn:btih:'+m.infohash);
  const source=new URL(link.searchParams.get('ws')),descriptor=new URL(link.searchParams.get('xs'));
  assert.equal(source.pathname,'/'+m.key);
  assert.equal(descriptor.pathname,m.torrent);
  assert.equal(source.search,descriptor.search);
  assert.ok(Buffer.from(await (await get(descriptor.pathname+descriptor.search)).arrayBuffer()).includes(source.href));
  await checkRange(source.pathname+source.search,{});
  assert.equal((await get('/'+row.key+source.search,range)).status,401);
 }
 assert.equal((await post(row.torrent+'?magnet=1',{},user)).status,403);
 const response=await post(row.torrent+'?magnet=1',{},{...user,origin});
 assert.equal(response.status,200);
 const magnet=new URL((await response.json()).magnet);
 assert.equal(magnet.searchParams.get('xt'),'urn:btih:'+row.infohash);
 const seed=new URL(magnet.searchParams.get('ws')),xs=new URL(magnet.searchParams.get('xs'));
 assert.equal(seed.origin,origin);assert.equal(seed.pathname,'/'+row.key);
 assert.equal(xs.pathname,row.torrent);assert.equal(xs.search,seed.search);
 const metadata=await get(xs.pathname+xs.search);
 assert.equal(metadata.status,200);
 const bytes=Buffer.from(await metadata.arrayBuffer());
 assert.ok(bytes.includes(seed.href));
 await checkRange(seed.pathname+seed.search,{});
 assert.equal((await get('/'+rows[1].key+seed.search,range)).status,401);
 const start={action:'start',scope:'unfold'};
 assert.equal((await post('/device',start,{origin})).status,403);
 const pending=await post('/device',start);
 assert.equal(pending.status,200);
 const {secret,code}=await pending.json();
 const approval={action:'approve',code},device={'x-sii-device':secret};
 const poll=(scope='unfold')=>post('/device',{action:'poll',scope},device);
 assert.equal((await poll()).status,202);
 assert.equal((await post('/device',approval,{origin})).status,401);
 assert.equal((await post('/device',approval,user)).status,403);
 assert.equal((await post('/device',approval,{origin,...user})).status,200);
 assert.equal((await post('/device',approval,{origin,...user})).status,401);
 assert.equal((await poll()).status,200);
 assert.equal((await poll('motor')).status,401);
 assert.equal((await get('/'+row.key,{...range,...device})).status,401);
 assert.equal((await get('/motor',device)).status,401);
 await checkRange('/'+client.r2_key,device);
 await checkRange('/'+previousClient.r2_key,device);
 await checkRange('/'+legacyClient.r2_key,device);
 await checkRange('/'+rows.find(r=>r.kind==='siis').key,device);
 console.log('Sii transfers passed in workerd: real SQLite limits, expiry, device approval, scoped seeds, authenticated ranges and catalogue filters.');
}finally{await runtime.dispose()}
