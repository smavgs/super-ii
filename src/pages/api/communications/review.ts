import type {APIRoute} from 'astro';
import {z} from 'zod';
import {ensureAuthenticatedProfile,sameOrigin} from '@/lib/auth';
import {isPlatformAdmin} from '@/lib/creator';
import {sqlClient} from '@/lib/db';
import {readBoundedJsonObject} from '@/lib/bounded-json';
const headers={'cache-control':'private, no-store'};
const schema=z.object({id:z.uuid(),action:z.enum(['approved','rejected','dismissed','actioned']),note:z.string().max(2000)}).strict();
export const POST:APIRoute=async({locals,request})=>{
 if(!sameOrigin(request))return Response.json({error:'Invalid origin.'},{status:403,headers});
 try{
  const sql=sqlClient(locals);if(!sql)return Response.json({error:'Try again shortly.'},{status:503,headers});
  const profile=await ensureAuthenticatedProfile(locals,sql);if(!profile)return Response.json({error:'Sign in to review.'},{status:401,headers});
  if(!isPlatformAdmin(locals,profile.clerkUserId))return Response.json({error:'Not found.'},{status:404,headers});
  const body=await readBoundedJsonObject(request,4096);if(!body.ok)return Response.json({error:'Invalid review.'},{status:body.status,headers});
  const parsed=schema.safeParse(body.value);if(!parsed.success)return Response.json({error:'Check the review details.'},{status:400,headers});
  const d=parsed.data;const rows=await sql`select app.communication_review_decision(${d.id}::uuid,${d.action},${d.note}) as ok`;
  return Response.json({ok:rows[0].ok},{status:rows[0].ok?200:409,headers});
 }catch{return Response.json({error:'The review could not be saved.'},{status:409,headers});}
};
