import server from '@astrojs/cloudflare/entrypoints/server';
import {maintainAliens} from './lib/aliens/mail';
import {prepareEarlyRequest, type EarlyGuardEnv} from './lib/early-request-guard';
import {pruneExperience} from './lib/experience-maintenance';
import {deliverContactMail} from './lib/contact-email';
export default {
 async fetch(request: Request, env: EarlyGuardEnv, ctx: ExecutionContext) {
  const prepared = await prepareEarlyRequest(request, env);
  if (prepared instanceof Response) return prepared;
  return server.fetch(prepared, env, ctx);
 },
 async scheduled(_controller:ScheduledController,_env:unknown,ctx:ExecutionContext) {
  ctx.waitUntil(maintainAliens({} as App.Locals));
  ctx.waitUntil(pruneExperience());
  ctx.waitUntil(deliverContactMail({} as App.Locals, null, 10).catch(() => console.warn('contact_delivery_worker_deferred')));
 },
};
