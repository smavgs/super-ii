import type {APIRoute} from 'astro';
import {z} from 'zod';
import {contactMailSqlClient,runtimeValue} from '@/lib/db';
import {boundedMailWebhookBody,verifyMailWebhook} from '@/lib/mail-webhook';
const schema=z.object({type:z.enum(['email.sent','email.delivered','email.bounced','email.complained','email.delivery_delayed','email.failed','email.suppressed']),created_at:z.iso.datetime({offset:true}),data:z.object({email_id:z.uuid()})});
export const POST:APIRoute=async({locals,request})=>{
 const headers={'cache-control':'no-store'};
 const secret=runtimeValue(locals,'RESEND_WEBHOOK_SECRET'),sql=contactMailSqlClient(locals);
 if(!secret||!sql)return new Response('Unavailable',{status:503,headers});
 try{
  const raw=await boundedMailWebhookBody(request);
  if(raw===null)return new Response('Invalid body',{status:400,headers});
  if(!await verifyMailWebhook(raw,request.headers,secret))return new Response('Invalid signature',{status:400,headers});
  const event=schema.safeParse(JSON.parse(raw));
  if(!event.success)return new Response('Unsupported event',{status:400,headers});
  const d=event.data;
  await sql`select app.communication_record_event(${request.headers.get('svix-id')},${d.data.email_id},${d.type},${d.created_at}::timestamptz)`;
  await sql`select app.communication_reconcile_events()`;
  return new Response(null,{status:204,headers});
 }catch{return new Response('Could not record event',{status:503,headers});}
};
