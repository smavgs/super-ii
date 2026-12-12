import type { APIRoute } from 'astro';
import { motorSetup,motorFailure } from '@/lib/sii-motor';
export const GET:APIRoute=async({locals,url})=>{
 try{return Response.json(await motorSetup(locals,url.searchParams.get('model_id')??'',url.searchParams.get('harness')??'claude-code',url.searchParams.get('platform')??'macos-arm64'),{headers:{'cache-control':'public, max-age=60','x-content-type-options':'nosniff'}});}catch(error){return motorFailure(error);}
};
