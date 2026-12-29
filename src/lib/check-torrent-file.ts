import {sha256} from '@noble/hashes/sha2.js';
import {rows,shaHex,upstream,qwen,mistralBase,doryBases} from './sii-torrent';

export function possibleReleases(size:number){
 return [...rows,mistralBase,...doryBases].filter(row=>row.size===size||('original' in row&&(qwen(row)
   ?upstream.shards.some(s=>s.size_bytes===size)
   :row.original===size)));
}
export function previewRelease(size:number,prefixSha:string){
 return rows.find(row=>row.size===size&&row.prefixSha===prefixSha);
}
// Only fixed, reviewed catalog values ever supply names, instructions or URLs.
// Digest locally in bounded slices. A matching prefix never authorizes a file.
export async function verifyLocalFile(file:Blob,report:(percent:number)=>void,active:()=>boolean){
 const candidates=possibleReleases(file.size);
 if(!candidates.length)return null;
 const size=4*1024*1024,hash=sha256.create();
 for(let offset=0;offset<file.size;offset+=size){
  const block=await file.slice(offset,offset+size).arrayBuffer();
  if(!active()){hash.destroy();return null}
  hash.update(new Uint8Array(block));
  report(100*Math.min(offset+size,file.size)/file.size);
 }
 const digest=shaHex(hash.digest());
 for(const row of candidates){
  if('sha' in row&&row.sha===digest&&file.size===row.size)return {row,packed:true,part:''};
  if(!qwen(row)&&row.target===digest)return {row,packed:false,part:''};
  if(qwen(row)){
   if(row.target===digest)return {row,packed:false,part:'Kujirachan · GGUF 1/2'};
   const index=upstream.shards.findIndex(s=>s.sha256===digest);
   if(index>=0)return {row,packed:false,part:index===0?'Unsloth · GGUF 1/2':'Unsloth + Kujirachan · GGUF 2/2'};
  }
 }
 return null;
}
