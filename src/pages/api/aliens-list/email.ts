import type {APIRoute} from 'astro';
import {sqlClient} from '@/lib/db';
import {alienMailConfig,verifyAlienEmailToken} from '@/lib/aliens/mail';
const headers={'cache-control':'no-store','referrer-policy':'no-referrer'};
export const POST:APIRoute=async({locals,request,url})=>{
 try{
  if(request.headers.has('origin')||request.headers.has('sec-fetch-site')||request.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded'||[...url.searchParams.keys()].length!==1)return new Response(null,{status:403,headers});
  if(Number(request.headers.get('content-length')??0)>200)return new Response(null,{status:413,headers});
  const reader=request.body?.getReader();if(!reader)return new Response(null,{status:400,headers});
  let raw='',size=0;const decoder=new TextDecoder();
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>200){await reader.cancel();return new Response(null,{status:413,headers});}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
  if(new URLSearchParams(raw).get('List-Unsubscribe')!=='One-Click')return new Response(null,{status:400,headers});
  const sql=sqlClient(locals),config=alienMailConfig(locals);if(!sql||!config)return new Response(null,{status:503,headers});
  const token=await verifyAlienEmailToken(config.secret,url.searchParams.get('token')??'');if(!token)return new Response(null,{status:400,headers});
  await sql`select app.alien_unsubscribe(${token.id}::uuid,${token.nonce}::uuid)`;
  return new Response(null,{status:204,headers});
 }catch{return new Response(null,{status:503,headers});}
};
