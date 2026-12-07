import server from '@astrojs/cloudflare/entrypoints/server';
import {maintainAliens} from './lib/aliens/mail';
import {prepareEarlyRequest, type EarlyGuardEnv} from './lib/early-request-guard';
import {pruneExperience} from './lib/experience-maintenance';
import {deliverContactMail} from './lib/contact-email';
import {maintainCommunications} from './lib/communications';
export default {
 async fetch(request: Request, env: EarlyGuardEnv, ctx: ExecutionContext) {
  const prepared = await prepareEarlyRequest(request, env);
  if (prepared instanceof Response) return prepared;
  return server.fetch(prepared, env, ctx);
 },
 async scheduled(controller:ScheduledController,_env:unknown,ctx:ExecutionContext) {
  if(controller.cron==='17 * * * *') {
   ctx.waitUntil(maintainAliens({} as App.Locals));
   ctx.waitUntil(pruneExperience());
  } else {
   ctx.waitUntil((async()=>{
    await deliverContactMail({} as App.Locals,null,2).catch(()=>console.warn('contact_delivery_worker_deferred'));
    await maintainCommunications({} as App.Locals);
   })().catch(()=>console.warn('communications_worker_deferred')));
  }
 },
};
