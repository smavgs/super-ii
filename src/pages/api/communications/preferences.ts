import type {APIRoute} from 'astro';
import {z} from 'zod';
import {ensureAuthenticatedProfile,sameOrigin} from '@/lib/auth';
import {sqlClient} from '@/lib/db';
import {readBoundedJsonObject} from '@/lib/bounded-json';
const headers={'cache-control':'private, no-store'};
const schema=z.object({work_email:z.boolean(),social_email:z.boolean(),social_bell:z.boolean(),locale:z.enum(['en','ru','zh-CN'])}).strict();
export const POST:APIRoute=async({locals,request})=>{
 if(!sameOrigin(request))return Response.json({error:'Invalid origin.'},{status:403,headers});
 try{
  const sql=sqlClient(locals);if(!sql)return Response.json({error:'Try again shortly.'},{status:503,headers});
  if(!await ensureAuthenticatedProfile(locals,sql))return Response.json({error:'Sign in to change preferences.'},{status:401,headers});
  const body=await readBoundedJsonObject(request,1024);if(!body.ok)return Response.json({error:'Check your preferences.'},{status:body.status,headers});
  const parsed=schema.safeParse(body.value);if(!parsed.success)return Response.json({error:'Check your preferences.'},{status:400,headers});
  const d=parsed.data;const rows=await sql`select app.communication_preferences_save(${d.work_email},${d.social_email},${d.social_bell},${d.locale}) as preferences`;
  return Response.json({ok:true,preferences:rows[0].preferences},{headers});
 }catch{return Response.json({error:'Preferences could not be saved. Try again.'},{status:503,headers});}
};
