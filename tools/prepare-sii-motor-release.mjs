#!/usr/bin/env node
// Reads only the two explicitly supplied opaque archives. Never opens an engine
// source tree, unpacks a binary, reads signing secrets, or uploads by itself.
import {createReadStream} from 'node:fs';
import {readFile,stat,writeFile} from 'node:fs/promises';
import {createHash,createPublicKey,verify} from 'node:crypto';
import {basename,resolve} from 'node:path';

const args=process.argv.slice(2),options={};
for(let i=0;i<args.length;i+=2){if(!['--engine','--model','--output'].includes(args[i])||!args[i+1])throw new Error('Use --engine archive --model archive --output receipt.json');options[args[i].slice(2)]=args[i+1];}
if(!options.engine||!options.model||!options.output)throw new Error('Both authorized archives and a receipt output are required.');
if([options.engine,options.model].some(path=>resolve(path)===resolve(options.output)))throw new Error('Receipt cannot replace an archive.');
const manifest=JSON.parse(await readFile(new URL('../src/content/sii-motor/release.json',import.meta.url),'utf8'));
const key=createPublicKey({key:Buffer.from(manifest.publicKeyBase64,'base64'),format:'der',type:'spki'});
const engine=manifest.artifacts[0],model=manifest.modelAutoSelect['superii-lfm3-1.7b'];
const artifacts=[{kind:'engine',path:options.engine,version:engine.version,url:engine.downloadUrl,sha256:engine.sha256,signature:engine.signatureBase64,sizeBytes:engine.sizeBytes},
  {kind:'model',path:options.model,version:model.packageUrl.split('/')[3],url:model.packageUrl,sha256:model.packageSha256,signature:model.packageSignatureBase64,sizeBytes:model.packageSizeBytes}];
const receipt=[];
for(const artifact of artifacts){
  const name=artifact.url.split('/').at(-1);
  if(basename(artifact.path)!==name)throw new Error(`Expected the authorized ${artifact.kind} archive filename.`);
  const before=await stat(artifact.path);
  if(!before.isFile()||before.size!==artifact.sizeBytes)throw new Error(`Incorrect ${artifact.kind} archive size.`);
  const hash=createHash('sha256');for await(const chunk of createReadStream(artifact.path))hash.update(chunk);
  const sha=hash.digest('hex'),after=await stat(artifact.path);
  if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||sha!==artifact.sha256)throw new Error(`Hash mismatch or modified ${artifact.kind} archive.`);
  if(!verify(null,Buffer.from(sha),key,Buffer.from(artifact.signature,'base64')))throw new Error(`Invalid ${artifact.kind} signature.`);
  receipt.push({kind:artifact.kind,version:artifact.version,artifact:name,r2Key:`motor/releases/${artifact.version}/${name}`,sizeBytes:artifact.sizeBytes,sha256:sha,signatureBase64:artifact.signature,customMetadata:{sha256:sha,signature:artifact.signature}});
}
await writeFile(options.output,JSON.stringify({verifiedAt:new Date().toISOString(),verification:'Complete local bytes and pinned Ed25519 signature over lowercase SHA-256 text; R2 upload and readback not performed.',artifacts:receipt},null,2)+'\n',{flag:'wx',mode:0o600});
console.log('Verified both complete archives. Wrote a public-safe receipt. No upload or publication was performed.');
