import type { APIRoute } from "astro";
import { z } from "zod";
import { readBoundedJsonObject } from "@/lib/bounded-json";
import { sigmaJson, sigmaWriter } from "@/lib/sigma-http";
import { sigmaMailConfig } from "@/lib/sigma-email";
import { sigmaAccess } from "@/lib/sigma";
import { deliverScheduledSigma } from "@/lib/communications";
const schema=z.discriminatedUnion('action',[
 z.object({action:z.literal('prepare'),id:z.uuid(),stories:z.array(z.uuid()).min(1).max(15)}).strict(),
 z.object({action:z.literal('send'),id:z.uuid(),confirmation:z.uuid()}).strict(),
 z.object({action:z.literal('schedule'),id:z.uuid(),confirmation:z.uuid(),at:z.iso.datetime({offset:true})}).strict(),
 z.object({action:z.literal('cancel'),id:z.uuid(),confirmation:z.uuid()}).strict(),
]);
export const POST:APIRoute=async({locals,request})=>{
 try{
  const auth=await sigmaWriter(locals,request,120);if(auth.error)return auth.error;
  const body=await readBoundedJsonObject(request,4000);if(!body.ok)return sigmaJson({error:'invalid'},body.status);
  const parsed=schema.safeParse(body.value);if(!parsed.success)return sigmaJson({error:'invalid'},400);
  const d=parsed.data;
  if(d.action==='prepare'){
   const rows=await auth.sql`select app.sigma_prepare_edition(${d.id}::uuid,${d.stories}::uuid[]) as edition`;
   return sigmaJson(rows[0].edition);
  }
  if(d.id!==d.confirmation||!(await sigmaAccess(auth.sql)).admin)return sigmaJson({error:'not_allowed'},403);
  if(!sigmaMailConfig(locals))return sigmaJson({error:'unavailable'},503);
  await auth.sql`select app.sigma_authorize_edition(${d.id}::uuid,${d.action==='schedule'?d.at:null}::timestamptz,${d.action==='cancel'})`;
  // Sending is durable. Closing this browser cannot stop subsequent batches.
  const processed=d.action==='send'?await deliverScheduledSigma(locals,d.id).catch(()=>0):0;
  const editions=await auth.sql`select app.sigma_editions_list() as edition`;
  return sigmaJson({ok:true,processed,edition:editions.find(row=>row.edition.id===d.id)?.edition});
 }catch{return sigmaJson({error:'unavailable'},503);}
};
