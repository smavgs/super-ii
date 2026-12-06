import {contactMailSqlClient,runtimeValue} from './db';
import {brandedEmail,escapeEmailHtml as esc} from './email-brand';
import {sigmaConfirmation,sigmaDigest,sigmaMailConfig,sigmaToken,type SigmaEditionStory} from './sigma-email';
import type {SigmaLocale} from './sigma-input';
import {sendGovernedMail,MailDeferred,type MailPayload} from './mail-transport';

type Job={id:string;lease:string;kind:string;category:string;profile_id:string|null;clerk_user_id:string|null;reference_id:string;nonce:string;recipient:string|null;locale:SigmaLocale;href:string|null;event_type:string};
const copy={
 en:{work:'Your work has an update',social:'New community activity',billing:'Your payment or plan has an update',security:'Your agent access has changed',review:'A request needs team review',inquiry:'You have a new product inquiry',receipt:'Your product inquiry was saved',message:'You have a new private message',claim:'Your company claim has an update',editorial:'Your Sigma story has an update',open:'Open Super ii',body:'Open your private workspace to see the update and any next action.',preferences:'Notification preferences',footer:'This email concerns your Super ii activity. Your private message content is kept in your account.'},
 ru:{work:'Обновление вашей работы',social:'Новая активность сообщества',billing:'Обновление платежа или плана',security:'Доступ вашего агента изменён',review:'Запрос ожидает проверки команды',inquiry:'Новый запрос о продукте',receipt:'Ваш запрос о продукте сохранён',message:'Новое личное сообщение',claim:'Обновление заявки компании',editorial:'Обновление вашей статьи Sigma',open:'Открыть Super ii',body:'Откройте личное рабочее пространство, чтобы посмотреть обновление и дальнейшие действия.',preferences:'Настройки уведомлений',footer:'Это письмо относится к вашей активности в Super ii. Содержимое личных сообщений остаётся в вашем аккаунте.'},
 'zh-CN':{work:'您的工作有更新',social:'新的社区动态',billing:'您的付款或套餐有更新',security:'您的智能体访问权限已更改',review:'有请求需要团队审核',inquiry:'您收到了一条产品咨询',receipt:'您的产品咨询已保存',message:'您收到了一条私信',claim:'您的公司认领申请有更新',editorial:'您的 Sigma 文章有更新',open:'打开 Super ii',body:'请打开您的私人工作区，查看更新和需要执行的操作。',preferences:'通知设置',footer:'此邮件与您在 Super ii 的活动有关。私信内容仅保留在您的账户内。'},
};
function privateHref(href:string|null,origin:string){return href?.startsWith('/')&&!href.startsWith('//')&&!/[\r\n\\]/.test(href)?origin+href:origin+'/account#activity';}
export function communicationEmail(job:Job,to:string,from:string,replyTo:string,origin:string):MailPayload{
 const locale=job.locale in copy?job.locale:'en',c=copy[locale];
 const topic=job.kind==='review'?c.review:job.category==='social'?c.social:job.event_type==='product.inquiry'?c.inquiry:job.event_type==='product.inquiry_sent'?c.receipt:job.event_type==='aliens.message'?c.message:job.event_type?.startsWith('company.claim.')?c.claim:job.event_type?.startsWith('sigma.')?c.editorial:job.category==='billing'?c.billing:job.category==='security'?c.security:c.work;
 const href=privateHref(job.href,origin),prefs=origin+'/account#communications';
 return {from,to,replyTo,subject:`Super ii · ${topic}`,text:`${topic}\n\n${c.body}\n${href}\n\n${c.preferences}: ${prefs}\n${c.footer}`,html:brandedEmail(topic,`<h1>${esc(topic)}</h1><p>${esc(c.body)}</p><p><a href="${esc(href)}">${esc(c.open)}</a></p>`,`<a href="${esc(prefs)}">${esc(c.preferences)}</a><p>${esc(c.footer)}</p>`,locale)};
}

export async function verifiedMemberEmail(locals:App.Locals,userId:string):Promise<string|null>{
 // Fetch current identity instead of keeping a stale member email directory.
 if(typeof locals.currentUser==='function'){
  const current=await locals.currentUser();
  if(current?.id===userId){
   const primary=current.emailAddresses.find(e=>e.id===current.primaryEmailAddressId);
   return primary?.verification?.status==='verified'?primary.emailAddress:null;
  }
 }
 const key=runtimeValue(locals,'CLERK_SECRET_KEY');if(!key)throw new MailDeferred('deferred');
 const response=await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(userId)}`,{headers:{authorization:`Bearer ${key}`},signal:AbortSignal.timeout(10_000)});
 if(response.status===404)return null;
 if(!response.ok)throw new MailDeferred('deferred');
 const user=await response.json() as {id:string;primary_email_address_id:string;email_addresses:Array<{id:string;email_address:string;verification?:{status:string}}>};
 if(user.id!==userId)throw new MailDeferred('deferred');
 const primary=user.email_addresses.find(e=>e.id===user.primary_email_address_id);
 return primary?.verification?.status==='verified'?primary.email_address:null;
}

export async function deliverCommunicationMail(locals:App.Locals,id:string|null=null,limit=10){
 const sql=contactMailSqlClient(locals),config=sigmaMailConfig(locals);if(!sql||!config)return;
 const from=runtimeValue(locals,'CONTACT_EMAIL_FROM')??config.from;
 const replyTo=runtimeValue(locals,'CONTACT_EMAIL_REPLY_TO')??'hello@superii.site';
 const rows=await sql`select app.communication_claim(${limit}::integer,${id}::uuid) as jobs`;
 for(const job of (rows[0].jobs??[]) as Job[]){
  try{
   let payload:MailPayload;
   if(job.kind==='confirmation'){
    if(!job.recipient)throw new MailDeferred('recipient_unavailable');
    const token=await sigmaToken(config.secret,'confirm',job.reference_id,job.nonce);
    const href=`${config.origin}/sigma/confirm?${new URLSearchParams({token,language:job.locale})}`;
    payload={...sigmaConfirmation(job.locale,href),to:job.recipient,from:config.from,replyTo};
   }else{
    const to=job.kind==='review'?runtimeValue(locals,'CONTACT_EMAIL_TO'):job.clerk_user_id?await verifiedMemberEmail(locals,job.clerk_user_id):null;
    if(!to)throw new MailDeferred('recipient_unavailable');
    payload=communicationEmail(job,to,from,replyTo,config.origin);
   }
   const provider=await sendGovernedMail(locals,`communications/${job.id}`,config.key,payload,job.category==='social',async()=>{
    const allowed=await sql`select app.communication_allowed(${job.id}::uuid,${job.lease}::uuid) as ok`;
    return allowed[0].ok===true;
   });
   await sql`select app.communication_finish(${job.id}::uuid,${job.lease}::uuid,${provider},null)`;
  }catch(error){
   const reason=error instanceof MailDeferred?error.reason:'deferred';
   await sql`select app.communication_finish(${job.id}::uuid,${job.lease}::uuid,null,${reason})`;
   console.warn('communications_delivery_deferred',{id:job.id,reason});
  }
 }
}

type SigmaJob={id:string;lease:string;email:string;locale:SigmaLocale;subscriber_id:string;token_version:string;stories:SigmaEditionStory[];created_at:string};
export async function deliverScheduledSigma(locals:App.Locals,edition:string|null=null){
 const sql=contactMailSqlClient(locals),config=sigmaMailConfig(locals);if(!sql||!config)return 0;
 const rows=await sql`select app.communication_sigma_claim(${edition}::uuid) as jobs`;
 const jobs=(rows[0].jobs??[]) as SigmaJob[];
 for(const row of jobs){
  try{
   const token=await sigmaToken(config.secret,'manage',row.subscriber_id,row.token_version);
   const manage=`${config.origin}/sigma/subscription?${new URLSearchParams({token,language:row.locale})}`;
   const provider=await sendGovernedMail(locals,`sigma-edition/${row.id}`,config.key,{...sigmaDigest(row.locale,row.stories,config.origin,manage,row.created_at),from:config.from,to:row.email,replyTo:runtimeValue(locals,'CONTACT_EMAIL_REPLY_TO')??'hello@superii.site',unsubscribe:`${config.origin}/api/sigma/subscription?token=${token}`},true,async()=>{
    const allowed=await sql`select app.communication_sigma_allowed(${row.id}::uuid,${row.lease}::uuid) as ok`;
    return allowed[0].ok===true;
   });
   await sql`select app.communication_sigma_finish(${row.id}::uuid,${row.lease}::uuid,${provider},null)`;
  }catch(error){const reason=error instanceof MailDeferred?error.reason:'deferred';await sql`select app.communication_sigma_finish(${row.id}::uuid,${row.lease}::uuid,null,${reason})`;}
 }
 return jobs.length;
}

export async function maintainCommunications(locals:App.Locals){
 const sql=contactMailSqlClient(locals);if(!sql)return;
 const admins=(runtimeValue(locals,'SUPERII_ADMIN_USER_IDS')??'').split(',').map(s=>s.trim()).filter(Boolean);
 await sql`select app.communication_maintenance(${admins}::text[])`;
 await deliverCommunicationMail(locals,null,2);
 await deliverScheduledSigma(locals);
}
