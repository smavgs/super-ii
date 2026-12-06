import {contactMailSqlClient} from './db';
import {sendSigmaMail, SigmaMailError} from './sigma-email';

export type MailPayload = {from:string;to:string;subject:string;html:string;text:string;replyTo:string;unsubscribe?:string};
export class MailDeferred extends Error {
 constructor(public reason:'budget'|'deferred'|'rejected'|'suppressed'|'recipient_unavailable'|'permission_changed') {super(reason);}
}

/** Freeze once, reserve shared capacity, then send with the same provider key. */
export async function sendGovernedMail(locals:App.Locals,key:string,apiKey:string,payload:MailPayload,optional=false,allowed?:()=>Promise<boolean>) {
 const sql=contactMailSqlClient(locals);if(!sql)throw new MailDeferred('deferred');
 let prepared:{payload?:MailPayload;lease?:string;provider_id?:string;error?:string}={};
 // At most one pacing retry keeps the shared cron below Workers Free's
 // 50 subrequest ceiling, even when every family has pending work.
 for(let attempt=0;attempt<2;attempt++){
  const rows=await sql`select app.communication_prepare_mail(${key},${JSON.stringify(payload)}::jsonb,${optional}) as prepared`;
  prepared=rows[0].prepared;
  if(prepared.error!=='paced')break;
  await new Promise(resolve=>setTimeout(resolve,650));
 }
 if(prepared.provider_id)return prepared.provider_id;
 if(prepared.error)throw new MailDeferred(prepared.error==='suppressed'?'suppressed':prepared.error==='rejected'?'rejected':prepared.error==='permission_changed'?'permission_changed':'budget');
 if(!prepared.payload||!prepared.lease)throw new MailDeferred('deferred');
 try{
  if(allowed&&!await allowed())throw new MailDeferred('permission_changed');
  const id=await sendSigmaMail({key:apiKey,from:prepared.payload.from},{...prepared.payload,key},fetch,10_000);
  await sql`select app.communication_mail_result(${key},${prepared.lease}::uuid,${id},null)`;
  return id;
 }catch(error){
  const reason=error instanceof MailDeferred?error.reason:error instanceof SigmaMailError&&error.definitive?'rejected':'deferred';
  await sql`select app.communication_mail_result(${key},${prepared.lease}::uuid,null,${reason})`;
  throw new MailDeferred(reason);
 }
}
