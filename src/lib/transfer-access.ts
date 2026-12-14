import {waitUntil} from 'cloudflare:workers';
import {runtimeBinding} from './db';
import {shaHex} from './sii-torrent';
import type {Operation} from './transfer-ledger';
import {receive} from './transfer-intent';
export const privateHeaders={'cache-control':'private, no-store','referrer-policy':'no-referrer','vary':'Cookie, Authorization'};
export const problem=(status:number,message:string)=>new Response(message,{status,headers:{...privateHeaders,'content-type':'text/plain; charset=utf-8',...(status===429?{'retry-after':'120'}:{})}});
export const randomSecret=()=>shaHex(crypto.getRandomValues(new Uint8Array(32)));
export async function fingerprint(value:string){
 return shaHex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('sii-transfer/v1/'+value))));
}
export async function member(locals:App.Locals){
 const session=typeof locals.auth==='function'?locals.auth():null;
 return session&&'userId' in session&&session.userId?fingerprint('user/'+session.userId):'';
}
export async function ask(locals:App.Locals,op:Operation){
 const ns=runtimeBinding<DurableObjectNamespace>(locals,'SII_SWARM');
 if(!ns)throw Error('Transfer service unavailable');
 const stub=ns.get(ns.idFromName('member-transfers-v1'));
 const res=await stub.fetch('https://ledger/internal/transfer',{method:'POST',body:JSON.stringify(op)});
 const result=await res.json<{owner?:string;pending?:boolean}>();
 return {status:res.status,...result};
}
export async function permission(locals:App.Locals,request:Request,scope:string){
 const url=new URL(request.url);
 const claim=url.searchParams.get('grant');
 const device=request.headers.get('x-sii-device');
 if(url.searchParams.has('grant')&&(device||!claim||url.searchParams.getAll('grant').length!==1))return '';
 if(device||claim){
  const secret=device||claim||'';
  if(!/^[a-f0-9]{64}$/.test(secret)||(!device&&!scope.startsWith('seed:')))return '';
  const bound=device&&scope.startsWith('seed:')?'unfold':scope;
  if(device&&scope.startsWith('seed:')&&!scope.endsWith('.siis'))return '';
  const result=await ask(locals,{action:'read',scope:bound,hash:await fingerprint(secret)});
  return result.owner??'';
 }
 // A third-party page must never spend a signed-in member's download allowance.
 if(request.headers.get('sec-fetch-site')==='cross-site')return '';
 return member(locals);
}
export function requireLogin(request:Request,id:string,mode='file'){
 if(request.method==='GET'&&request.headers.get('sec-fetch-mode')==='navigate'&&!new URL(request.url).searchParams.has('grant'))
  return new Response(null,{status:302,headers:{...privateHeaders,location:receive(id,mode)}});
 return problem(401,'Sign in to Super ii to download. For installers, start device approval first.');
}
export async function deliver(locals:App.Locals,owner:string,response:Response){
 const headers=new Headers(response.headers);
 for(const [key,value] of Object.entries(privateHeaders))headers.set(key,value);
 if(!response.ok||!response.body)return new Response(response.body,{status:response.status,headers});
 const size=Number(headers.get('content-length'));
 const id=crypto.randomUUID();
 const quota=await ask(locals,{action:'reserve',owner,size,id});
 if(quota.status!==200){
  await response.body.cancel();
  return problem(quota.status,'Transfer limit reached. Wait for a download to finish or try again later. Daily allowance resets at 00:00 UTC.');
 }
 // FixedLengthStream keeps byte ranges resumable without buffering weights in the Worker.
 const pipe=new FixedLengthStream(size);
 const done=response.body.pipeTo(pipe.writable).catch(()=>{}).then(()=>ask(locals,{action:'done',id})).catch(()=>{});
 waitUntil(done);
 return new Response(pipe.readable,{status:response.status,headers});
}
