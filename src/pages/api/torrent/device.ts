import type {APIRoute} from 'astro';
import {readBoundedJsonObject} from '@/lib/bounded-json';
import {sameOrigin} from '@/lib/auth';
import {ask,member,randomSecret,privateHeaders,problem,fingerprint} from '@/lib/transfer-access';
import {deviceCode,receive} from '@/lib/transfer-intent';

export const POST:APIRoute=async({locals,request})=>{
 const body=await readBoundedJsonObject(request,512);
 if(!body.ok)return problem(body.status,'Invalid request.');
 const {action,scope,code}=body.value;
 const reply=(data:object,status=200)=>Response.json(data,{headers:privateHeaders,status});
 try{
  if(action==='approve'){
   if(!sameOrigin(request)||typeof code!=='string'||!deviceCode.test(code))return problem(403,'Invalid request');
   const owner=await member(locals);
   if(!owner)return problem(401,'Sign in to continue.');
   const result=await ask(locals,{action:'allow',owner,code});
   return reply({approved:result.status===200},result.status);
  }
  if((scope!=='unfold'&&scope!=='motor')||request.headers.has('origin')||request.headers.has('sec-fetch-site'))return problem(403,'Installer only');
  if(action==='start'){
   const secret=randomSecret();
   const label=(scope==='motor'?'M-':'U-')+randomSecret().slice(0,10).toUpperCase();
   const result=await ask(locals,{action:'start',scope,code:label,hash:await fingerprint(secret),network:await fingerprint(request.headers.get('cf-connecting-ip')??'local')});
   if(result.status!==200)return problem(result.status,'Try again later.');
   return reply({secret,code:label,url:'https://superii.site'+receive(label,'device'),expiresIn:600});
  }
  const secret=request.headers.get('x-sii-device');
  if(action!=='poll'||!secret||!/^[a-f0-9]{64}$/.test(secret))return problem(400,'Invalid request.');
  const result=await ask(locals,{action:'read',hash:await fingerprint(secret),scope});
  return reply({approved:result.status===200},result.status);
 }catch{return problem(503,'Device approval unavailable.')}
};
