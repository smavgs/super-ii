/** Svix HMAC contract, verified over the exact bounded UTF-8 request body. */
export async function verifyMailWebhook(raw:string,headers:Headers,secret:string,now=Math.floor(Date.now()/1000)) {
 const id=headers.get('svix-id')??'',timestamp=headers.get('svix-timestamp')??'',signature=headers.get('svix-signature')??'';
 if(!/^[a-zA-Z0-9_-]{1,150}$/.test(id)||!/^\d{10,12}$/.test(timestamp)||Math.abs(now-Number(timestamp))>300||signature.length>2048||!secret.startsWith('whsec_'))return false;
 try{
  const decode=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey('raw',decode(secret.slice(6)),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const data=new TextEncoder().encode(`${id}.${timestamp}.${raw}`);
  for(const item of signature.split(' ')){
   if(!item.startsWith('v1,'))continue;
   if(await crypto.subtle.verify('HMAC',key,decode(item.slice(3)),data))return true;
  }
 }catch{return false;}
 return false;
}

export async function boundedMailWebhookBody(request:Request){
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return null;
 const declared=request.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>65536))return null;
 const reader=request.body?.getReader();if(!reader)return null;
 const chunks:Uint8Array[]=[];let size=0;
 while(true){const r=await reader.read();if(r.done)break;size+=r.value.byteLength;if(size>65536){await reader.cancel();return null;}chunks.push(r.value);}
 const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return null;}
}
