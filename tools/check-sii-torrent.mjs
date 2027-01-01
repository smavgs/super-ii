import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,readdir,lstat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {inspectCapsuleFile} from '../public/capsules/LFM3-1.7B/inspect_capsule_browser.mjs';

const output=await build({
 stdin:{contents:"export * from './src/lib/sii-torrent';export * from './src/lib/torrent-copy';export * from './src/lib/sii-swarm';export * from './src/lib/check-torrent-file';export * from './src/lib/torrent-commands';export * from './src/pages/api/torrent/shelf';",resolveDir:process.cwd()},
 bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'fixture',setup(b){
  b.onResolve({filter:/^@\/lib\/(db|auth)$/},args=>({path:args.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:"export const runtimeBinding=locals=>locals.bucket;export const sameOrigin=r=>r.headers.get('origin')===new URL(r.url).origin"}));
 }}]
});
const {rows,editions,transferLabel,files,client,previousClient,legacyClient,upstream,finetune,mistralBase,mistral,qwen35,qwen35Bases,deepseek,deepseekBases,ornith,ornithBases,gptoss,gptossBases,minicpm,miniBases,gemma4,gemma4Bases,communityBases,communityQ4,communityGroup,communityDetails,inkling,inklingBase,mb,transferRatio,savingsPercent,formattedDuration,dory,doryBases,doryGroup,variant,licenseOf,possibleReleases,localChatCommand,baseOf,firstBytes,originalFirstBytes,rawHash,compactAddress,announceResponse,byteRange,torrentDownload,verifyLocalFile,previewRelease,GET,POST}=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'));
const read=p=>readFile(p,'utf8');
const digest=(data,kind='sha256')=>createHash(kind).update(data).digest('hex');
const metainfo=JSON.parse(await read('src/data/sii-torrent/metainfo.json'));
const catalog=JSON.parse(await read('public/capsules/LFM3-1.7B/catalog.json'));
const qwen=JSON.parse(await read('public/capsules/Qwen4-35B-A3B/catalog.json'));
const m7=JSON.parse(await read('public/capsules/Mistral-7B-Instruct-v0.3/catalog.json'));
const proofs=JSON.parse(await read('src/data/sii-torrent/verification.json'));
const permitted=new Set(['clients/mistral-chat.py','capsules/Mistral-7B-Instruct-v0.3/LICENSE.txt','capsules/Mistral-7B-Instruct-v0.3/catalog.json','capsules/Qwen4-35B-A3B/catalog.json','capsules/Qwen4-35B-A3B/LICENSE.txt','keys/superii_ed25519.pk','clients/sii-unfold-NOTICE.txt','capsules/LFM3-1.7B/catalog.json','capsules/LFM3-1.7B/LICENSE.txt','capsules/LFM3-1.7B/inspect_capsule_browser.mjs','torrents/benchmark.json','install-unfold.sh']);
assert.equal(catalog.signer_pubkey_ed25519,(await read('public/keys/superii_ed25519.pk')).trim());
assert.equal(catalog.signer_pubkey_ed25519,'95947ce1dd2ce1c5305a7dcc06bf47cc014b844a1b8e721c0bc5ed3c0097ef55');
assert.equal(client.version,'0.5.2');
assert.equal(client.r2_key,'clients/sii-unfold/v0.5.2/sii-unfold-macos-arm64');
assert.equal(client.sha256,'32ac42dabd3a7ddb29d475407a2a0d1298faba6f078fcd328860fc6ba1644dd7');
assert.ok((await read('public/install-unfold.sh')).includes('acquire '+client.r2_key+' '));
assert.equal(previousClient.version,'0.5.1');
assert.equal(previousClient.sha256,'6be955b30c6e10c175275eff7c7aef1e76d7ceb0735a334ec41dce66357a803f');
assert.equal(legacyClient.sha256,'4d9ece0453cbf321ff52dad0c0121ae43b4c89b059d991d9c67073d322cd1232');
assert.ok((await read('public/install-unfold.sh')).includes('expected='+client.sha256));
assert.equal(digest(await readFile('public/capsules/LFM3-1.7B/LICENSE.txt')),'4d28ca14dedc0b3d0fcc2b3339f0e79931faa33874f3d24f522183a8fc70068c');
for(const ref of [catalog.client_installer,catalog.browser_inspector]){
 const data=await readFile('public/'+ref.r2_key);assert.equal(data.length,ref.size_bytes);assert.equal(digest(data),ref.sha256);
}
assert.equal(new Set(rows.map(r=>r.infohash)).size,86);
assert.equal(m7.capsules.length,6);
assert.equal(m7.signer_pubkey_ed25519,catalog.signer_pubkey_ed25519);
assert.equal(m7.client_binaries[0].sha256,client.sha256);
assert.equal(m7.base_sponge_direct.hosted_on_r2,false);
assert.equal(mistralBase.size,4372815872);
assert.equal(mistralBase.target,'1234d1ae4fca93ba3c2179c48164b9132f5c309e804696ea427cf1d82ee0ed2a');
assert.equal(m7.base_sponge_direct.shards[0].direct_url,mistralBase.url);
assert.equal(m7.chat_helper.path,'/clients/mistral-chat.py');
const helper=await read('public'+m7.chat_helper.path);
assert.equal(digest(helper),m7.chat_helper.sha256);
assert.deepEqual(m7.upstream_models,[]);
assert.equal(new Set(editions.map(r=>r.id)).size,editions.length);
assert.equal(finetune.kind,'siic');
assert.equal(finetune.size,88654785);
assert.equal(finetune.sha,'b2bd002b490c6c6ab91ee7e3e75defb1392aab023b2af2626069dd40920a291f');
assert.equal(finetune.target,'ef280ef4b83572e7caa559ad9c50738cfc53c0ef5d1ed02ede78cbb54e8332a9');
assert.equal(licenseOf(finetune).name,'By permission');
const fine=m7.capsules.find(c=>c.id===finetune.id);
assert.equal(fine.license,null);
assert.match(fine.attribution,/Norah2030.*mradermacher.*Super ii/);
assert.equal(fine.distribution,'By permission for Super ii and BitTorrent');
assert.ok(Buffer.from(metainfo[finetune.file],'base64').includes(Buffer.from(fine.attribution)));
assert.deepEqual(possibleReleases(finetune.original).map(r=>r.id),[finetune.id]);
assert.deepEqual(possibleReleases(finetune.size).map(r=>r.id),[finetune.id]);
for(const lang of ['en','ru','zh-CN']){
 assert.equal(transferLabel(lang,upstream.kind),transferLabel(lang,mistralBase.kind));
 assert.equal(transferLabel(lang,'siis'),transferLabel(lang,mistralBase.kind));
 assert.notEqual(transferLabel(lang,finetune.kind),transferLabel(lang,mistralBase.kind));
}
assert.equal(transferLabel('en',mistralBase.kind),'Get base');
assert.equal(transferLabel('en',finetune.kind),'Download');
assert.ok(possibleReleases(mistralBase.size).some(e=>e.id===mistralBase.id));
assert.equal(mistralBase.url,'https://huggingface.co/'+mistralBase.repo+'/resolve/'+mistralBase.revision+'/'+mistralBase.file);
assert.match(mistralBase.revision,/^[0-9a-f]{40}$/);
const notice=await read('public/capsules/Mistral-7B-Instruct-v0.3/LICENSE.txt');
assert.ok(notice.includes('Apache License'));
assert.ok(notice.includes(fine.fine_tune_url)&&notice.includes(finetune.target));
assert.ok(notice.includes('Distributed by permission on Super ii and BitTorrent.'));
assert.equal(m7.capsules.filter(c=>c.license==='Apache-2.0').length,5);
assert.equal(rows.filter(mistral).reduce((sum,r)=>sum+r.size,0),828315382);
for(const r of rows.filter(mistral)){
 const c=m7.capsules.find(c=>c.id===r.id);
 assert.equal(baseOf(r).target,mistralBase.target);
 assert.equal(c.required_sponge_sha256,mistralBase.target);
 assert.equal(firstBytes(r),c.first_use_bytes);
 assert.equal(r.original,c.original_size_bytes);
 assert.equal(r.output,c.target_filename);
 assert.ok(notice.includes(r.repo));
}
for(const r of rows.filter(mistral)){
 assert.ok(helper.includes(r.target));
 const command=localChatCommand(r.output,m7.chat_helper.sha256);
 assert.ok(command.includes(m7.chat_helper.sha256)&&command.includes('./'+r.output));
 assert.ok(command.indexOf('shasum -a 256 -c -')<command.indexOf('python3 -I'));
}
for(const bad of ['../escape.gguf','$(uname).gguf','foo".gguf','file;id.gguf'])assert.throws(()=>localChatCommand(bad,m7.chat_helper.sha256));
assert.throws(()=>localChatCommand(finetune.output,'not-a-hash'));
const inklingDir='capsules/Inkling-2-Mini';
for(const file of ['catalog.json','NOTICE.txt','LICENSE.txt'])permitted.add(inklingDir+'/'+file);
permitted.add('clients/inkling-chat.py');
const inklingCatalog=JSON.parse(await read('public/'+inklingDir+'/catalog.json'));
const inklingHelper=await read('public/clients/inkling-chat.py');
assert.equal(inklingCatalog.capsules.length,1);
const [ic]=inklingCatalog.capsules;
const [ir]=rows.filter(inkling);
assert.equal(rows.filter(inkling).length,1);
assert.equal(ir.id,'Inkling-2-Mini-Deloop-Q8_0');
assert.equal(ir.size,71766);
assert.equal(mb(ir.size),'71.77 KB');
assert.equal(savingsPercent(ir),'99.99974');
assert.equal(transferRatio(ir),'387650');
assert.equal(formattedDuration(ir.size,1000),'<0.01s');
assert.equal(ir.sha,'74ce7c7060ea1eba80b5b7b9846c3e9849a34e967b8cab97e5232ed134f326b2');
assert.equal(ir.proofSha,'110a1396a5eefa33590c878fc81731f8e400d5ccccdbd61c7eaf6875dba50cab');
assert.equal(ir.target,'09ab00b6cced0813966105789414fe108450ad9aa7bee156bf44523beb3cae2e');
assert.equal(ir.infohash,'6a94257be115556dd0a2e7da49e59cfcc4418a37');
assert.equal(inklingBase.target,'d57542f8aea5d7639beba5fc4ae7f584754916f63ac5d5a69328c27f652f45da');
assert.equal(inklingBase.url,'https://huggingface.co/ggml-org/Inkling-2-Mini-GGUF/resolve/0bdc580634ceac4c4d921f452777bf44228de9af/Inkling-2-Mini-Q8_0.gguf');
assert.equal(inklingCatalog.base_sponge_direct.hosted_on_r2,false);
assert.equal(ic.sponge_sources[0].url,inklingBase.url);
assert.equal(baseOf(ir),inklingBase);
assert.equal(firstBytes(ir),ic.first_use_bytes);
assert.equal(ic.siit_sha256,ir.proofSha);
assert.equal(ic.infohash,ir.infohash);
assert.equal(inklingCatalog.signer_pubkey_ed25519,catalog.signer_pubkey_ed25519);
assert.equal(inklingCatalog.client_binaries[0].sha256,client.sha256);
assert.equal(inklingCatalog.chat_helper.path,'/clients/inkling-chat.py');
assert.equal(inklingCatalog.chat_helper.sha256,digest(inklingHelper));
assert.ok(inklingHelper.includes(ir.target)&&inklingHelper.includes(String(ir.original)));
const inklingCommand=localChatCommand(ir.output,digest(inklingHelper),'inkling');
assert.ok(inklingCommand.includes(inklingCatalog.chat_helper.path)&&inklingCommand.includes('./'+ir.output));
assert.ok(!inklingCommand.includes('--loops'));
const terms=await read('public/'+inklingDir+'/LICENSE.txt');
assert.equal(digest(terms),'79edf7ef7605cb26d558277a7cb363e4c11f13b85c810cd418bfc117ca2dcb89');
for(const entry of [ir,inklingBase]){
 assert.equal(licenseOf(entry).name,'Apache-2.0');
 assert.equal(licenseOf(entry).href,'/'+inklingDir+'/LICENSE.txt');
 assert.ok(terms.includes(entry.repo)&&terms.includes(entry.revision));
 assert.equal(variant(entry),'Q8_0');
 assert.ok(possibleReleases(ir.original).includes(entry));
}
const communityItems=[];
const q35Helper=await read('public/clients/qwen35-chat.py');
permitted.add('clients/qwen35-chat.py');
assert.equal(qwen35Bases.length,2);
assert.equal(rows.filter(qwen35).length,8);
assert.equal(rows.filter(qwen35).reduce((sum,r)=>sum+r.size,0),451523942);
const q35Pins={
  "Qwen3.5-4B-MTP-Q4_K_M-prithivMLmods": [
    5,
    "71c4ae76c0154a1cd746c3cda0a10228536446c888fc3647dfd6998fa8cb2862",
    "5cd0b76659c4768d4a8fbf9a7619d336684adee891bd8b95bf5b3a625c5e8a26"
  ],
  "Qwen3.5-4B-Q4_K_M-lmstudio-community": [
    3,
    "25082a7dd3776cc3c741c6347d3bd04523f05796607b3fbc32fa3a25dfa1418c",
    "0fa1fcd8424e5125cba71e0726329b90a4ee04d4cf0fa0920ed96a28298c0536"
  ]
};
const q35Targets={
  "Qwen3.5-4B-SOMPOA-Heresy-v2-Q4_K_M": "e0949e3bb57f790a992b05294c234fa6fc32c74ac139dd5c63e745b4f251ee93",
  "Qwen3.5-4B-Heretic-v2-Q4_K_M": "58b9819a5b3ae9959a8bbf3824dd615959d2237a7244271dd4b7e1305529ea44",
  "Qwen3.5-4B-ARA-Heresy-v2-Q4_K_M": "3c6f29f05f53dc73a31ed69bd35ddac6b5f78e29727371ed54c84b904255f9c7",
  "Qwen3.5-4B-YouTube-Summariser-Q4_K_M": "d187890585c6f965a4f9caf9a24d901b7e04b020c1f683055600be4a5db2dfe8",
  "Qwen3.5-4B-AgentMercury-Q4_K_M": "fda07e90d80421b232e61d67b9c0ab8685147f375acb5ec9590ce1cda66263b1",
  "Qwen3.5-4B-Unloop-Q4_K_M": "36f669b5a9da9ae8eda2c7f4722e1ce1840b6899acc01722e3ed4353284d5979",
  "Qwen3.5-4B-Agentic-Coding-Q4_K_M": "c377cdb30233aa1cae3c68bcb8a4c3956a448974b102f0cfe084e8e7f3694a6d",
  "Qwen3.5-4B-Memory-v2-Q4_K_M": "58d2b7939b43069cc2c610107a2f802f6c869ac30707bd183fc36dd670784e66"
};
const gemmaHelper=await read('public/clients/gemma4-chat.py');
permitted.add('clients/gemma4-chat.py');
assert.equal(gemma4Bases.length,1);
assert.equal(rows.filter(gemma4).length,10);
assert.equal(rows.filter(gemma4).reduce((sum,r)=>sum+r.size,0),1073102951);
assert.equal(rows.filter(gemma4).filter(r=>communityDetails(r).task==='Modified refusal behavior').length,6);
const gemmaPins={
  "Gemma-4-E4B-Q4_K_M-mradermacher": [
    10,
    "e5555564868766605415f0e1401feac79c9327333c051521934c90aea67df897",
    "5a975c897b9bc51bf4eed8d5315ce36202b417e6f0ab8fab263df0b1fe0a2dce"
  ]
};
const gemmaTargets={
  "Gemma-4-E4B-Heretic-Q4_K_M": "143bd8fb408735770fa61c0c9b7a99f5ce5ddb210650b27a7a861b03cee713a9",
  "Gemma-4-E4B-SCA-Q4_K_M": "035fe80037e969387c23d8bbff2abca8bba6cbb574d8b38ad9e39b0dcf2b0872",
  "Gemma-4-E4B-ARA-Q4_K_M": "e55e3e24cee5823f545905631d6c581b0155d25dbbb0202f2c85215189bcec83",
  "Gemma-4-E4B-Arabic-Max-Q4_K_M": "848c4364b0cc0655d001ae9e3d2f7092ddfb79908bc61aa4421cc2a192a75870",
  "Gemma-4-E4B-Fable-Distill-Q4_K_M": "69c1ec59532205928f63f087926ba9c10cedb25bf3adbae1ca09d222b3b5c579",
  "Gemma-4-E4B-DuoNeural-Q4_K_M": "0200809d6a34a9e205f0c5bf31729916f4ae8f62e175c83f8575fb0f2b53af22",
  "Gemma-4-E4B-SRE-Q4_K_M": "1c6be38ff753bdeb361ff589119482b6c66018afa64df347013e78ee05b14d23",
  "Gemma-4-E4B-SOMPOA-Q4_K_M": "a9ba84d1f4dd1a3a6882c61b375d507bce50d88da95258ef0a8864d0d64d906f",
  "Gemma-4-E4B-Huihui-Q4_K_M": "d793116ec11cacac0228e7c907a40e9765969d76dd45708f0f638df008718f87",
  "Gemma-4-E4B-Coder-Q4_K_M": "9879cf68bb10f0f06670c7e85d6c6749e63b8c477d04bcf1376f13882214ff3b"
};
const miniHelper=await read('public/clients/minicpm5-chat.py');
permitted.add('clients/minicpm5-chat.py');
assert.equal(miniBases.length,1);
assert.equal(rows.filter(minicpm).length,10);
assert.equal(rows.filter(minicpm).reduce((sum,r)=>sum+r.size,0),1126967965);
assert.equal(miniBases[0].url,'https://huggingface.co/openbmb/MiniCPM5-2B-GGUF/resolve/8ad02b786ab81e33d465e1c80562640c55ab2877/MiniCPM5-2B-Q4_K_M.gguf');
assert.equal(miniBases[0].size,1561318368);
assert.ok(![...files].some(([key,value])=>key.endsWith('.gguf')||value.hash===miniBases[0].target));
const miniPins={
  "MiniCPM5-2B-Q4_K_M-openbmb": [
    10,
    "ec2d5801640099e97d8d7e8003ad4d81f336e757811f03a26173dddf386602fd",
    "84b1a63efd6a160be037098a0b39f26814731577580b4a14d08e319a874542ed"
  ]
};
// Pin all ten public (edition ID, GGUF checksum) pairs independently of catalog order.
const communitySources=JSON.parse(await read('src/data/sii-torrent/sources.json'));
const miniPairs=Object.entries(communitySources).filter(([id])=>id.startsWith('MiniCPM5-2B-'))
 .map(([id,pin])=>[id,pin.target]).sort();
assert.equal(miniPairs.length,10);
assert.equal(digest(JSON.stringify(miniPairs)),'dd404d794de1934c6f6f751961ecfb22c5d4bf2d0ea69fef5673a4f707be3e36');
const miniTargets=Object.fromEntries(miniPairs);
const q4Helper=await read('public/clients/communityq4-chat.py');
permitted.add('clients/communityq4-chat.py');
assert.equal(communityBases.length,4);
const sharedQ4=rows.filter(communityQ4);
assert.equal(sharedQ4.length,14);
assert.equal(sharedQ4.reduce((sum,r)=>sum+r.size,0),1707478397);
assert.equal(sharedQ4.reduce((sum,r)=>sum+r.proofSize,0),47270);
assert.equal(new Set(communityBases.map(b=>b.target)).size,4);
for(const base of communityBases){
 assert.ok(![...files].some(([path,value])=>path.endsWith('.gguf')||value.hash===base.target));
 assert.ok(base.url.startsWith('https://huggingface.co/'));
 assert.equal(licenseOf(base).name,base.id.startsWith('Llama-')?'Llama 3.2 Community License':base.id.startsWith('Phi-')?'MIT':'Apache-2.0');
}
const q4Pins={
  "Phi-3.5-Mini-Instruct-Q4_K_M-QuantFactory": [
    4,
    "3ef532675b6684b28e0a1a0dca8b3bf4132673bf2294b7d87b41b1d64bb03bca",
    "e774736f4a40194a1e7bf9a62d6f7723649688c756598a3053260fe8541d27dd"
  ],
  "Llama-3.2-1B-Instruct-Q4_K_M-second-state": [
    4,
    "26bac8efd811cb41a80db4393dbe5c8360abd54b98954ec766aa4ba7dacc0bc5",
    "9e0e10b0934da632e2ac2272078566c58e2da01325a88659ad8da7384b8775d2"
  ],
  "SmolLM3-3B-Q4_K_M-mradermacher": [
    3,
    "a9cd572c1ea1eac5f3441ee90c536f02e646a8bb743f40f2f850d8ae954f48c2",
    "aa0c0bfd93278339a49cf07b0959e9d8091c17ccc286677c8c11165d411112ec"
  ],
  "Granite-3.3-2B-Instruct-Q4_K_M-mradermacher": [
    3,
    "036d39caab1cac79934ef8c1b03f67b8756a960d9205ee5571d395007986ff28",
    "f93aaede34f1846282e956b61fef2acfecadbbc8a639c0994568e7e32cdaa39d"
  ]
};
const q4Pairs=sharedQ4.map(r=>[r.id,communitySources[r.id].target]).sort();
assert.equal(digest(JSON.stringify(q4Pairs)),'d0b5544d95bd48f5b5e41846e7eeeb8b3291c26b53e5fe7058e05a54cd5c1039');
const q4Targets=Object.fromEntries(q4Pairs);
const ornithHelper=await read('public/clients/ornith-chat.py');
permitted.add('clients/ornith-chat.py');
assert.equal(ornithBases.length,1);
assert.equal(rows.filter(ornith).length,6);
assert.equal(rows.filter(ornith).reduce((sum,r)=>sum+r.size,0),749537257);
assert.equal(rows.filter(ornith).reduce((sum,r)=>sum+r.proofSize,0),20526);
assert.equal(ornithBases[0].url,'https://huggingface.co/protoLabsAI/Ornith-1.5-9B-MTP-GGUF/resolve/5957ee5dcb88e9a9f4cd9a23c649320d20a574cd/Ornith-1.5-9B-MTP-Q4_K_M.gguf');
assert.equal(ornithBases[0].size,5780090432);
assert.equal(licenseOf(ornithBases[0]).name,'MIT');
assert.ok(![...files].some(([key,value])=>key.endsWith('.gguf')||value.hash===ornithBases[0].target));
const ornithPins={
  "Ornith-1.5-9B-Q4_K_M-protoLabsAI": [
    6,
    "f92b36b167d67867c6304cad7d16405ba873aebe877d86e811757d713fd8a997",
    "9649c4ee055ba62f99367aa73a9a9ec34a4c7cf22e5ccdf5fee05d4923c288a6"
  ]
};
const ornithPairs=Object.entries(communitySources).filter(([id])=>id.startsWith('Ornith-1.5-9B-'))
 .map(([id,pin])=>[id,pin.target]).sort();
assert.equal(ornithPairs.length,6);
assert.equal(digest(JSON.stringify(ornithPairs)),'33104166a45761c582861d79336d0094253a52ee7ad8afbea9ebfb58fd128839');
const ornithTargets=Object.fromEntries(ornithPairs);
const gptossHelper=await read('public/clients/gptoss-chat.py');
permitted.add('clients/gptoss-chat.py');
assert.equal(gptossBases.length,1);
assert.equal(rows.filter(gptoss).length,10);
assert.equal(rows.filter(gptoss).reduce((sum,r)=>sum+r.size,0),687407443);
assert.equal(gptossBases[0].url,'https://huggingface.co/ggml-org/gpt-oss-20b-GGUF/resolve/41e8a94d15d62070b36cf4553a0250717ecf46b8/gpt-oss-20b-MXFP4.gguf');
assert.equal(gptossBases[0].size,12109566624);
assert.ok(![...files].some(([key,value])=>key.endsWith('.gguf')||value.hash===gptossBases[0].target));
const gptossPins={
  "GPT-OSS-20B-MXFP4-ggml-org": [
    10,
    "27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901",
    "50e53174d2c20537d861a40959b04b02edb2f506303398ae9d675b0575c498c4"
  ]
};
// Pin all ten public (edition ID, GGUF checksum) pairs independently of catalog order.
const gptossPairs=Object.entries(communitySources).filter(([id])=>id.startsWith('GPT-OSS-20B-'))
 .map(([id,pin])=>[id,pin.target]).sort();
assert.equal(gptossPairs.length,10);
assert.equal(digest(JSON.stringify(gptossPairs)),'38036aec349291403017f5a72c70169593d74cde22b1c7474b46ad47ca7a34a1');
const gptossTargets=Object.fromEntries(gptossPairs);
for(const [family,bases,matches,pins,targets,helper] of [
 ['communityq4',communityBases,communityQ4,q4Pins,q4Targets,q4Helper],
 ['ornith',ornithBases,ornith,ornithPins,ornithTargets,ornithHelper],
 ['gptoss',gptossBases,gptoss,gptossPins,gptossTargets,gptossHelper],
 ['minicpm5',miniBases,minicpm,miniPins,miniTargets,miniHelper],
 ['qwen35',qwen35Bases,qwen35,q35Pins,q35Targets,q35Helper],
 ['gemma4',gemma4Bases,gemma4,gemmaPins,gemmaTargets,gemmaHelper]
]){
 for(const base of bases){
  const dir=communityGroup(base).slice(1);
  const [count,hash,termsHash]=pins[base.id];
  for(const name of ['LICENSE.txt','catalog.json','NOTICE.txt'])permitted.add(dir+'/'+name);
  const group=JSON.parse(await read('public/'+dir+'/catalog.json'));
  const terms=await read('public/'+dir+'/LICENSE.txt');
  assert.equal(digest(terms),termsHash);
  assert.equal(group.signer_pubkey_ed25519,catalog.signer_pubkey_ed25519);
  assert.equal(group.client_binaries[0].sha256,client.sha256);
  assert.equal(group.chat_helper.path,'/clients/'+family+'-chat.py');
  assert.equal(group.chat_helper.sha256,digest(helper));
  assert.equal(group.capsules.length,count);
  assert.equal(group.base_sponge_direct.hosted_on_r2,false);
  assert.equal(group.base_sponge_direct.shards[0].direct_url,base.url);
  assert.equal(base.target,hash);
  assert.equal(base.url,'https://huggingface.co/'+base.repo+'/resolve/'+base.revision+'/'+base.file);
  assert.ok(possibleReleases(base.size).some(x=>x.id===base.id));
  for(const c of group.capsules){
   const r=rows.find(row=>row.id===c.id);
   assert.ok(matches(r)&&terms.includes(r.repo)&&terms.includes(r.revision));
   assert.equal(variant(r),c.quant);
   assert.equal(c.quant,gptoss(r)?'MXFP4':'Q4_K_M');
   assert.equal(targets[r.id],r.target);
   assert.equal(communityDetails(r).publisher,c.publisher);
   assert.equal(communityDetails(r).task,c.task);
   assert.equal(c.chat_checks.template,'Embedded chat template');
   assert.equal(communityDetails(r).upstream_model,c.upstream_model);
   assert.equal(c.chat_checks.matched_text_replies,3);
   assert.ok(terms.includes(c.upstream_model));
   if(c.edition==='Memory V2')assert.ok(terms.includes('ZeroZoneX'));
   const sourceFile=(r.id==='MiniCPM5-2B-Jafra-Z-v2-Q4_K_M'?'gguf/':'')+r.output;
   assert.equal(c.source_file,sourceFile);
   assert.equal(c.upstream_url,'https://huggingface.co/'+r.repo+'/resolve/'+r.revision+'/'+sourceFile);
   if(communityQ4(r)||minicpm(r)||gptoss(r)){
    assert.deepEqual(c.sponge_sources.map(s=>s.url),[base.url]);
    assert.equal(firstBytes(r),r.size+base.size);
   }
   assert.equal(licenseOf(r).href,'/'+dir+'/LICENSE.txt');
   const expectedLicense=r.id.startsWith('Phi-')?'MIT':
    r.id.startsWith('Llama-3.2-1B-Instruct-Distil-PII-')?'Llama 3.2 + Distil Labs terms':
    r.id.startsWith('Llama-3.2-1B-Instruct-Tool-Calling-')?'Llama 3.2 and Apache-2.0 fine-tune':
    r.id.startsWith('Llama-')?'Llama 3.2 Community License':
    ornith(r)&&r.id!=='Ornith-1.5-9B-Junafinity-Uncensored-Q4_K_M'?'MIT':'Apache-2.0';
   assert.equal(licenseOf(r).name,expectedLicense);
   assert.equal(c.license,expectedLicense);
   assert.equal(baseOf(r).target,hash);
   assert.equal(c.required_sponge_sha256,hash);
   assert.equal(c.sponge_sources[0].url,base.url);
   assert.equal(c.first_use_bytes,firstBytes(r));
   assert.equal(r.infohash,c.infohash);
   assert.ok(Buffer.from(metainfo[r.file],'base64').includes(Buffer.from(terms)));
   assert.equal(c.target_filename,r.output);
   assert.ok(helper.includes(r.target)&&helper.includes(String(r.original)));
   assert.ok(possibleReleases(r.original).some(x=>x.id===r.id));
   const cmd=localChatCommand(r.output,group.chat_helper.sha256,family);
   assert.ok(cmd.includes(group.chat_helper.path)&&cmd.includes('./'+r.output)&&!cmd.includes('--loops'));
   assert.ok(cmd.includes(group.chat_helper.sha256)&&cmd.indexOf('shasum -a 256 -c -')<cmd.indexOf('python3 -I'));
   communityItems.push(c);
  }
 }
}
assert.equal(new Set(communityItems.map(c=>c.target_sha256)).size,58);
const mlxGroup=communityGroup(deepseekBases[0]).slice(1);
const mlxChat=await read('public/clients/deepseek-chat.py');
const mlxCatalog=JSON.parse(await read('public/'+mlxGroup+'/catalog.json'));
const mlxTerms=await read('public/'+mlxGroup+'/LICENSE.txt');
const mlxBase=deepseekBases[0];
const mlxRows=rows.filter(deepseek);
assert.equal(mlxGroup,'capsules/DeepSeek-VL2-Tiny-MLX-4bit');
assert.equal(deepseekBases.length,1);
assert.equal(mlxRows.length,1);
assert.equal(mlxRows.reduce((sum,v)=>sum+v.size,0),201779118);
assert.equal(mlxBase.size,2099712075);
assert.equal(mlxBase.target,'b7afb62609eae2cfa0d1b79cbf9e72c2c80fd376ba783e730d24d89e47ce5a35');
assert.equal(mlxBase.url,'https://huggingface.co/mlx-community/deepseek-vl2-tiny-4bit/resolve/4772de7c997d0b115d14593051621bcf0fdcce84/model.safetensors');
assert.equal(mlxCatalog.base_sponge_direct.hosted_on_r2,false);
assert.deepEqual(mlxCatalog.base_sponge_direct.shards.map(s=>s.direct_url),[mlxBase.url]);
assert.equal(mlxCatalog.signer_pubkey_ed25519,catalog.signer_pubkey_ed25519);
assert.equal(mlxCatalog.client_binaries[0].sha256,client.sha256);
assert.ok(![...files].some(([key,v])=>key.endsWith('.safetensors')||v.hash===mlxBase.target));
assert.equal(digest(mlxTerms),'66861539952f0952910ae8c60242720295454c186202e08719b997517cff0b91');
assert.ok(mlxTerms.includes('Attachment A')&&mlxTerms.includes('DEEPSEEK LICENSE AGREEMENT'));
assert.equal(mlxCatalog.chat_helper.sha256,digest(mlxChat));
assert.equal(mlxCatalog.chat_helper.path,'/clients/deepseek-chat.py');
assert.equal(digest(JSON.stringify(mlxRows.map(r=>[r.id,r.target]).sort())),'fc5d155ef507218ad0e6bb9c596870e90140cfc79fdfcc45193b51792a14a986');
permitted.add('clients/deepseek-chat.py');
for(const f of ['LICENSE.txt','NOTICE.txt','catalog.json'])permitted.add(mlxGroup+'/'+f);
for(const c of mlxCatalog.capsules){
 const r=mlxRows.find(r=>r.id===c.id);
 assert.ok(r&&c.target_sha256===r.target&&r.target!==mlxBase.target);
 assert.equal(baseOf(r).target,mlxBase.target);
 assert.equal(c.required_sponge_sha256,mlxBase.target);
 assert.deepEqual(c.sponge_sources.map(s=>s.url),[mlxBase.url]);
 assert.equal(variant(r),'MLX 4-bit');
 assert.equal(communityDetails(r).publisher,c.publisher);
 assert.equal(licenseOf(r).href,'/'+mlxGroup+'/LICENSE.txt');
 assert.equal(licenseOf(r).name,c.license);
 assert.equal(c.first_use_bytes,firstBytes(r));
 assert.equal(c.source_file,'model.safetensors.index.json');
 assert.equal(c.source_revision,r.revision);
 assert.equal(c.upstream_url,'https://huggingface.co/'+r.repo+'/tree/'+r.revision);
 assert.ok(mlxTerms.includes(c.upstream_url)&&mlxTerms.includes(r.target));
 assert.equal(c.source_files.length,2);
 assert.deepEqual(c.source_files,communitySources[r.id].shards);
 assert.ok(c.source_files.every(s=>s.url===c.upstream_url.replace('/tree/','/resolve/')+'/'+s.filename));
 assert.equal(c.target_filename,r.output);
 assert.equal(c.chat_checks.image_color_checks,2);
 assert.ok(c.chat_checks.first_token_scores_match&&c.chat_checks.text_smoke_test);
 assert.ok(possibleReleases(r.original).some(x=>x.id===r.id));
 assert.ok(mlxChat.includes(r.target)&&mlxChat.includes(r.output));
 assert.ok(Buffer.from(metainfo[r.file],'base64').includes(Buffer.from(mlxTerms)));
 const cmd=localChatCommand(r.output,mlxCatalog.chat_helper.sha256,'deepseek');
 assert.ok(cmd.includes('./'+r.output)&&cmd.includes(mlxCatalog.chat_helper.sha256));
 assert.ok(cmd.indexOf('shasum -a 256 -c -')>=0&&cmd.indexOf('uv run')>cmd.indexOf('shasum -a 256 -c -'));
}
for(const file of ['../oops.safetensors','DeepSeek-VL2-Tiny-$(id)-MLX-4bit.safetensors','file.gguf']){
 assert.throws(()=>localChatCommand(file,mlxCatalog.chat_helper.sha256,'deepseek'));
}

const labResults=JSON.parse(await read('src/data/sii-torrent/deepseek-sources.json'));
assert.equal(labResults.length,2);
for(const preview of labResults){
 assert.ok(!editions.some(x=>x.id===preview.id));
 assert.ok(![...files.keys()].some(key=>key.includes(preview.id)));
 assert.ok(!communitySources[preview.id]&&!metainfo[preview.id+'.siic']);
 assert.ok(preview.url.startsWith('https://huggingface.co/'+preview.repo+'/tree/'));
}
const doryItems=[];
const doryHelper=await read('public/clients/dory-chat.py');
permitted.add('clients/dory-chat.py');
assert.equal(doryBases.length,2);
assert.equal(rows.filter(dory).length,10);
assert.equal(rows.filter(dory).reduce((sum,r)=>sum+r.size,0),2020035905);
const doryPins = {
 Q4_K_M:[6,'33983d7eaee7fb9617af05f98b6cad81e636153d6cb4bd12c90c115f014ddd99','812de5cc4c2b29c0e64832798d441fcf9a8d402e53a09a0666cb51580ed46581'],
 Q8_0:[4,'135dc9612a8ec0cc9ec32bf7e58b54133abe8c25775ba9402f7ad0b822e6b385','cbc361e2da7d8de7862c611f1880a7c2cceedea2eb7a5af071a982a30c34de2d']
};
for(const base of doryBases){
 const dir=doryGroup(base).slice(1);
 const [count,hash,termsHash]=doryPins[variant(base)];
 for(const name of ['LICENSE.txt','catalog.json','NOTICE.txt','LICENSE-OPENMDW-1.1.txt','THIRD_PARTY_NOTICES.md'])permitted.add(dir+'/'+name);
 const group=JSON.parse(await read('public/'+dir+'/catalog.json'));
 const terms=await read('public/'+dir+'/LICENSE.txt');
 assert.equal(digest(terms),termsHash);
 assert.equal(group.signer_pubkey_ed25519,catalog.signer_pubkey_ed25519);
 assert.equal(group.client_binaries[0].sha256,client.sha256);
 assert.equal(group.chat_helper.path,'/clients/dory-chat.py');
 assert.equal(group.chat_helper.sha256,digest(doryHelper));
 assert.equal(group.capsules.length,count);
 assert.equal(group.base_sponge_direct.hosted_on_r2,false);
 assert.equal(group.base_sponge_direct.shards[0].direct_url,base.url);
 assert.equal(base.target,hash);
 assert.equal(base.url,'https://huggingface.co/'+base.repo+'/resolve/'+base.revision+'/'+base.file);
 assert.ok(possibleReleases(base.size).some(x=>x.id===base.id));
 for(const c of group.capsules){
  const r=rows.find(row=>row.id===c.id);
  assert.ok(dory(r)&&terms.includes(r.repo)&&terms.includes(r.revision));
  assert.equal(variant(r),c.quant);
  assert.equal(licenseOf(r).href,'/'+dir+'/LICENSE.txt');
  assert.equal(licenseOf(r).name,'OpenMDW-1.1');
  assert.equal(baseOf(r).target,hash);
  assert.equal(c.required_sponge_sha256,hash);
  assert.equal(c.sponge_sources[0].url,base.url);
  assert.equal(c.first_use_bytes,firstBytes(r));
  assert.equal(r.infohash,c.infohash);
  assert.ok(Buffer.from(metainfo[r.file],'base64').includes(Buffer.from(terms)));
  assert.equal(c.target_filename,r.output);
  assert.ok(doryHelper.includes(r.target)&&doryHelper.includes(String(r.original)));
  assert.ok(possibleReleases(r.original).some(x=>x.id===r.id));
  const cmd=localChatCommand(r.output,group.chat_helper.sha256,'dory');
  assert.ok(cmd.includes(group.chat_helper.path)&&cmd.includes('./'+r.output)&&cmd.includes('--loops 2'));
  assert.ok(cmd.includes(group.chat_helper.sha256)&&cmd.indexOf('shasum -a 256 -c -')<cmd.indexOf('python3 -I'));
  doryItems.push(c);
 }
}
assert.equal(new Set(doryItems.map(c=>c.target_sha256)).size,10);
assert.equal(qwen.capsules.length,1);
assert.equal(qwen.sponges.length,0);
assert.equal(qwen.signer_pubkey_ed25519,catalog.signer_pubkey_ed25519);
assert.equal(qwen.client_binaries[0].sha256,client.sha256);
assert.equal(qwen.base_sponge_direct.hosted_on_r2,false);
assert.deepEqual(upstream.shards,qwen.base_sponge_direct.shards);
assert.equal(upstream.size,35184587040);
assert.equal(upstream.revision,'93903a4ac761af2b3f55e5f42e42a5264031f542');
const capsule=rows.find(r=>r.base===upstream.target);
assert.equal(capsule.sha,'b61a4a638145912ad7db29b7f8ab0be6e3d695b79617fd1756f9154ecded2fd0');
assert.equal(capsule.size,40551932);
assert.equal(firstBytes(capsule),35225138972);
assert.equal(qwen.capsules[0].companion_files[0].sha256,upstream.shards[1].sha256);
assert.equal(qwen.capsules[0].first_use_bytes,firstBytes(capsule));
for(const part of upstream.shards){
 assert.equal(part.direct_url,'https://huggingface.co/'+upstream.repo+'/resolve/'+upstream.revision+'/UD-Q4_K_M/'+part.filename);
 assert.ok(!files.has('/'+part.filename));
}
assert.ok((await read('public/capsules/Qwen4-35B-A3B/LICENSE.txt')).includes('Copyright 2026 Alibaba Cloud'));
assert.equal(files.size,2*rows.length+3);
for(const r of rows){
 if(deepseek(r))assert.match(r.file,/^DeepSeek-VL2-Tiny-[\w-]+-MLX-4bit\.siic$/);
 else if(communityQ4(r))assert.match(r.file,/^(?:Phi-3\.5-Mini-Instruct|Llama-3\.2-1B-Instruct|SmolLM3-3B|Granite-3\.3-2B-Instruct)-(?:[\w-]+|Literary-Writer-v0\.1)-Q4_K_M\.siic$/);
 else if(ornith(r))assert.match(r.file,/^Ornith-1\.5-9B-[\w-]+-Q4_K_M\.siic$/);
 else if(gptoss(r))assert.match(r.file,/^GPT-OSS-20B-(?:[\w-]+|GLM-4\.6-Distill)-MXFP4\.siic$/);
 else if(minicpm(r))assert.match(r.file,/^MiniCPM5-2B-(?:[\w-]+|SRIQ-v1\.5)-Q4_K_M\.siic$/);
 else assert.match(r.file,/^(?:LFM3-1\.7B|Qwen4-35B-A3B|Mistral-7B-Instruct-v0\.3|Dory2\.0-4B|Inkling-2-Mini|Qwen3\.5-4B|Gemma-4-E4B)-[\w-]+\.sii[cs]$/);
 assert.ok(r.key.endsWith('/'+r.file));
 const item=[...catalog.capsules,...catalog.sponges,...qwen.capsules,...m7.capsules,...doryItems,...mlxCatalog.capsules,...communityItems,ic].find(entry=>entry.id===r.id);
 assert.ok(item.ed25519_signed&&item.bit_exact_verified);
 assert.equal(item[r.kind+'_sha256'],r.sha);assert.equal(item.target_sha256,r.target);
 assert.ok(proofs.some(p=>p.id===r.id&&p.matches&&p.target_sha256===r.target));
 assert.equal(r.kind==='siic',Boolean(baseOf(r)));
 assert.equal(previewRelease(r.size,r.prefixSha).id,r.id);
 assert.equal(item.model_page,'https://superii.site/models/releases/sii/'+r.id);
 assert.equal(item.unfold_command,'sii-open "'+r.file+'"');
 for(const mirror of item.sponge_sources)if(mirror.provider==='huggingface')assert.ok(mirror.url.includes('/resolve/'+baseOf(r).revision+'/'));
 const magnet=new URL(r.magnet);
 assert.equal(magnet.protocol,'magnet:');
 assert.equal(magnet.searchParams.get('xt'),'urn:btih:'+r.infohash);
 assert.equal(magnet.searchParams.get('tr'),'https://superii.site/api/torrent/announce');
 assert.equal(magnet.searchParams.get('ws'),'https://superii.site/'+r.key);
 assert.equal(magnet.searchParams.get('xs'),'https://superii.site'+r.torrent);
 const torrent=Buffer.from(metainfo[r.file],'base64');
 assert.ok(torrent.includes(Buffer.from('https://superii.site/'+r.key)));
 const begin=torrent.indexOf('4:infod')+6;
 const end=torrent.lastIndexOf('7:license');
 assert.ok(begin>6&&end>begin);
 assert.equal(digest(torrent.subarray(begin,end),'sha1'),r.infohash);
 assert.equal(rawHash('?info_hash='+r.infohash.replace(/../g,s=>'%'+s)+'&port=6881'),r.infohash);
}
assert.equal(firstBytes(rows[0]),1052414547);
assert.equal(originalFirstBytes(rows[0]),1126952603);
assert.equal(originalFirstBytes(rows.find(r=>r.id.includes('Turkish-DPO'))),undefined);
assert.equal(rows.filter(originalFirstBytes).length,5);
assert.equal(rawHash('?info_hash=a&info_hash=b'),'');
assert.equal(compactAddress('127.0.0.1',8080),'');
assert.equal(compactAddress('192.0.2.55',6881),'c00002371ae1');
assert.equal(compactAddress('2001:db8::1',6881).length,36);
assert.equal(await announceResponse({seeds:0,peers:0},[]).text(),'d8:completei0e10:incompletei0e8:intervali600e5:peers0:6:peers6:0:e');
assert.equal((await inspectCapsuleFile(new Blob(['fake']))).verified,false);
assert.equal(await verifyLocalFile(new Blob(['bad']),()=>assert.fail(),()=>true),null);
assert.deepEqual(byteRange('bytes=-3',100),{offset:97,length:3});
assert.deepEqual(byteRange('bytes=2-10000',100),{offset:2,length:98});
for(const bad of ['bytes=100-','bytes=-0','bytes=2-1','bytes=0-3,5-9','bytes=-'])assert.equal(byteRange(bad,100),false);
const origin='https://superii.site';
const key='/'+rows[0].key;
const head={size:rows[0].size,customMetadata:{sha256:rows[0].sha}};
const store={head:async()=>head,get:async(_,o)=>{assert.deepEqual(o.range,{offset:2,length:3});return {...head,body:new Uint8Array(3)}}};
assert.equal(await torrentDownload(new Request(origin),store,'/private/sii-shelf/v1/foo'),null);
assert.equal((await torrentDownload(new Request(origin+key,{method:'HEAD'}),store,key)).headers.get('content-length'),String(head.size));
const range=await torrentDownload(new Request(origin+key,{headers:{range:'bytes=2-4'}}),store,key);
assert.equal(range.status,206);assert.equal(range.headers.get('content-range'),'bytes 2-4/'+head.size);
assert.equal((await torrentDownload(new Request(origin+key,{method:'HEAD'}),{head:async()=>({...head,customMetadata:{}})},key)).status,503);
const data=new Map();
const bucket={get:async k=>data.has(k)?{etag:'test',json:async()=>JSON.parse(data.get(k))}:null,
 put:async(k,v,o)=>{assert.ok(k.startsWith('private/sii-shelf/v1/'));assert.ok(o.onlyIf);data.set(k,v);return {}}};
const session=(user,id,site=origin)=>({locals:{auth:()=>({userId:user}),bucket},request:new Request(origin+'/api/torrent/shelf',{method:id?'POST':'GET',headers:{origin:site,'content-type':'application/json'},body:id?JSON.stringify({id,saved:true}):undefined})});
assert.equal((await GET(session(null))).status,401);
assert.equal((await POST(session('a',rows[0].id,'https://example.org'))).status,403);
assert.equal((await POST(session('a','unlisted'))).status,400);
assert.equal((await POST(session('a',rows[0].id))).status,200);
assert.deepEqual((await (await GET(session('a'))).json()).ids,[rows[0].id]);
assert.equal((await POST(session('a',finetune.id))).status,200);
assert.deepEqual((await (await GET(session('a'))).json()).ids,[rows[0].id,finetune.id]);
assert.deepEqual((await (await GET(session('b'))).json()).ids,[]);

// This check runs before the site build, and again on the public output.
const forbidden=/(?:^|\/)(?:private_keys|si press|sii-press|sii-motor-engine|sii-unfold-macos-[^/]+|sii-press-server[^/]*)(?:\/|$)|\.(?:sk|siic|siis|siit|siid|siip|safetensors|gguf|dSYM)$/i;
if(process.argv.includes('--index')){
 const paths=execFileSync('git',['ls-files','-z'],{maxBuffer:16*1024*1024}).toString().split('\0');
 for(const path of paths)assert.ok(!forbidden.test(path),'private file in index');
}
const base=process.argv.includes('--built')?'dist/client/':'public/';
for(const path of await readdir(base,{recursive:true})){
 assert.ok(!forbidden.test(path),'unexpected private file in web content');
 if(!/^(?:keys|clients|torrents|capsules|sponges)\/|^install-unfold\.sh$/.test(path))continue;
 const stat=await lstat(base+path);
 if(stat.isDirectory())continue;
 assert.ok(!stat.isSymbolicLink()&&stat.isFile()&&permitted.has(path),'unexpected release file');
 const bytes=await readFile(base+path);
 assert.ok(bytes.length<100000);
 assert.doesNotMatch(bytes.toString('latin1'),/-----BEGIN [A-Z ]*PRIVATE KEY-----|\/Users\/|private_keys\/|sii-press-server/);
}
console.log('Sii Torrent release boundary, signed catalog pins, magnets, peer encoding, ranges and shelf isolation passed.');
