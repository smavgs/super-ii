import type {APIRoute} from 'astro';
import {runtimeBinding} from '@/lib/db';
import {sameOrigin} from '@/lib/auth';
import {readBoundedJsonObject} from '@/lib/bounded-json';
import {editions,shaHex} from '@/lib/sii-torrent';

// One small private object per member. No uploaded packages, file names or peer addresses.
const ids=new Set(editions.map(r=>r.id));
const reply=(value:object,status=200)=>Response.json(value,{status,headers:{'cache-control':'private, no-store','vary':'Cookie'}});
const unavailable=()=>reply({error:'shelf unavailable'},503);
const handle:APIRoute=async({locals,request})=>{
 const edit=request.method==='POST';
 if(edit&&!sameOrigin(request))return reply({error:'invalid origin'},403);
 try{
  const session=typeof locals.auth==='function'?locals.auth():null;
  const owner=session&&'userId' in session?session.userId:null;
  if(!owner)return reply({error:'sign in'},401);
  const store=runtimeBinding<R2Bucket>(locals,'SHOWCASE_MEDIA');
  if(!store)return unavailable();
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('superii/shelf/v1/'+owner));
  const key='private/sii-shelf/v1/'+shaHex(new Uint8Array(digest));
  let editId='', save=false;
  if(edit){
    const parsed=await readBoundedJsonObject(request,512);
    if(!parsed.ok)return reply({error:parsed.error},parsed.status);
    const {id,saved}=parsed.value;
    if(typeof id!=='string'||!ids.has(id)||typeof saved!=='boolean')return reply({error:'invalid selection'},400);
    editId=id;save=saved;
  }
  for(let attempt=0;attempt<3;attempt++){
    const existing=await store.get(key);
    const data=existing?await existing.json<unknown>():[];
    if(!Array.isArray(data))return unavailable();
    const selected=new Set<string>(data.filter(v=>ids.has(v)));
    if(!edit||selected.has(editId)===save)return reply({ids:[...selected]});
    if(save)selected.add(editId);else selected.delete(editId);
    const result=await store.put(key,JSON.stringify([...selected]),{
      onlyIf:existing?{etagMatches:existing.etag}:{etagDoesNotMatch:'*'},
      httpMetadata:{cacheControl:'private, no-store',contentType:'application/json'}
    });
    if(result)return reply({ids:[...selected]});
  }
  return reply({error:'refresh shelf'},409);
 }catch{return unavailable()}
};
export const GET=handle;
export const POST=handle;
