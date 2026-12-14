import type {APIRoute} from 'astro';
import {rows,files,client,torrentDownload} from './sii-torrent';
import {runtimeBinding} from './db';
import {ask,deliver,fingerprint,permission,privateHeaders,problem,randomSecret,requireLogin} from './transfer-access';
import {memberMetainfo,memberMagnet} from './transfer-meta';
import {sameOrigin} from './auth';

export const releaseFile:APIRoute=async({request,locals})=>{
 const url=new URL(request.url);
 const path=url.pathname;
 const torrent=rows.find(r=>r.torrent===path);
 const row=torrent??rows.find(r=>'/'+r.key===path);
 const standalone=path==='/'+client.r2_key;
 if(!torrent&&!files.has(path))return problem(404,'Unknown file');
 const bucket=runtimeBinding<R2Bucket>(locals,'SHOWCASE_MEDIA');
 try{
  // Public integrity records carry checksums, never model payloads.
  if(!row&&!standalone)return await torrentDownload(request,bucket,path)??problem(404,'Missing proof');
  const id=row?.id??'unfold';
  const scope=row?'seed:'+row.file:'unfold';
  if(torrent&&request.headers.has('x-sii-device'))return problem(403,'Use the website for BitTorrent.');
  const owner=await permission(locals,request,scope);
  if(!owner)return requireLogin(request,id,torrent?'torrent':'file');
  if(torrent){
   if((request.method==='POST'||url.searchParams.has('magnet'))&&(!sameOrigin(request)||!url.searchParams.has('magnet')||request.method!=='POST'||url.searchParams.has('grant')))return problem(403,'Use the Magnet button.');
   let grant=url.searchParams.get('grant');
   if(request.method==='HEAD')return new Response(null,{headers:{...privateHeaders,'content-type':'application/x-bittorrent','content-length':String(memberMetainfo(torrent,'0'.repeat(64)).length)}});
   if(!grant){
    grant=randomSecret();
    const result=await ask(locals,{action:'issue',owner,scope,hash:await fingerprint(grant)});
    if(result.status!==200)return problem(result.status,'Please wait before requesting another torrent.');
   }
   if(url.searchParams.has('magnet')){
    return Response.json({magnet:memberMagnet(torrent,grant)},{headers:privateHeaders});
   }
   const data=memberMetainfo(torrent,grant);
   return new Response(data,{headers:{...privateHeaders,'content-disposition':'attachment; filename="'+torrent.file+'.torrent"','content-type':'application/x-bittorrent','content-length':String(data.length)}});
  }
  const result=await torrentDownload(request,bucket,path);
  if(!result)return problem(404,'Unknown file');
  return await deliver(locals,owner,result);
 }catch{return problem(503,'Downloads are temporarily unavailable. Please try again.')}
};
