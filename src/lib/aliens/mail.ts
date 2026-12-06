import {sqlClient,runtimeValue,contactMailSqlClient} from '../db';
import {sigmaMailConfig} from '../sigma-email';
import {sendGovernedMail,MailDeferred} from '../mail-transport';
import {verifiedMemberEmail} from '../communications';
import {brandedEmail,escapeEmailHtml as esc} from '../email-brand';
export function alienMailConfig(locals:App.Locals) {
 const existing=sigmaMailConfig(locals);if(!existing)return null;
 const from=runtimeValue(locals,'ALIENS_EMAIL_FROM')??existing.from.replace(/^[^<]+</,'Super ii <');
 return /[\r\n]/.test(from)?null:{...existing,from};
}
async function key(secret:string) {return crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
export async function alienEmailToken(secret:string,id:string,nonce:string) {
 const bytes=await crypto.subtle.sign('HMAC',await key(secret),new TextEncoder().encode(`aliens-email-v1\n${id}\n${nonce}`));
 return `${id}.${nonce}.${Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')}`;
}
export async function verifyAlienEmailToken(secret:string,token:string) {
 const m=token.match(/^([a-f0-9-]{36})\.([a-f0-9-]{36})\.([a-f0-9]{64})$/);if(!m)return null;
 return await crypto.subtle.verify('HMAC',await key(secret),Uint8Array.from(m[3].match(/../g)!,b=>parseInt(b,16)),new TextEncoder().encode(`aliens-email-v1\n${m[1]}\n${m[2]}`))?{id:m[1],nonce:m[2]}:null;
}
export async function maintainAliens(locals:App.Locals) {
 const sql=sqlClient(locals);if(!sql)return;
 const rows=await sql`select app.alien_maintenance() as deliveries`;
 const config=alienMailConfig(locals),worker=contactMailSqlClient(locals);if(!config||!worker)return;
 const deliveries=rows[0]?.deliveries as Array<{id:string;profile_id:string;email:string;token:string}>??[];
 for(const d of deliveries.slice(0,3)){
  const token=await alienEmailToken(config.secret,d.profile_id,d.token);
  const unsubscribe=`${config.origin}/aliens-list/email?token=${encodeURIComponent(token)}`;
  const inbox=`${config.origin}/aliens-list/mine`;
  try{
   const identities=await worker`select app.communication_member_identity(${d.profile_id}::uuid) as identity`;const identity=identities[0].identity;
   const recipient=identity?await verifiedMemberEmail(locals,identity.clerk_user_id):null;if(!recipient)throw new MailDeferred('recipient_unavailable');
   const locale: 'en'|'ru'|'zh-CN'=identity.locale;
   const c=locale==='ru'?{title:'Обновления Aliens List',body:'В вашем аккаунте Super ii есть непрочитанные обновления.',open:'Открыть Aliens List',off:'Отключить письма Aliens List'}:locale==='zh-CN'?{title:'您的 Aliens List 更新',body:'您的 Super ii 账户有未读更新。',open:'打开 Aliens List',off:'关闭 Aliens List 邮件提醒'}:{title:'Your Aliens List updates',body:'There are unread Aliens List updates in your Super ii account.',open:'Open Aliens List',off:'Turn off Aliens List email alerts'};
   const provider=await sendGovernedMail(locals,`aliens-digest-${d.id}`,config.key,{from:config.from,to:recipient,replyTo:runtimeValue(locals,'CONTACT_EMAIL_REPLY_TO')??'hello@superii.site',unsubscribe:`${config.origin}/api/aliens-list/email?token=${encodeURIComponent(token)}`,subject:c.title,
    text:`${c.body}\n${c.open}: ${inbox}\n\n${c.off}: ${unsubscribe}`,
    html:brandedEmail('Aliens List 👾',`<h1>${esc(c.title)}</h1><p>${esc(c.body)}</p><p><a href="${esc(inbox)}">${esc(c.open)}</a></p>`,`<a href="${esc(unsubscribe)}">${esc(c.off)}</a>`,locale)},true,async()=>{
     const allowed=await worker`select app.communication_alien_allowed(${d.id}::uuid,${d.token}::uuid) as ok`;
     return allowed[0].ok===true;
    });
   await worker`select app.communication_alien_result(${d.id}::uuid,${provider},null)`;
  }catch(error){const reason=error instanceof MailDeferred?error.reason:'deferred';await worker`select app.communication_alien_result(${d.id}::uuid,null,${reason})`;console.warn('Aliens List digest delivery deferred');}
 }
}
