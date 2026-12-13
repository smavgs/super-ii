import {sha256} from '@noble/hashes/sha2.js';
import {rows,shaHex} from './sii-torrent';

export function possibleReleases(size:number){
 return rows.filter(row=>row.original===size||row.size===size);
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
 const row=candidates.find(r=>r.sha===digest||r.target===digest);
 return row?{row,packed:row.sha===digest}:null;
}
