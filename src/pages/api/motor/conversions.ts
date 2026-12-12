import type { APIRoute } from 'astro';
import { motorConversionsGet,motorConversionsPost } from '@/lib/sii-motor-conversions';
import { motorFailure } from '@/lib/sii-motor';
export const GET:APIRoute=async({locals,request})=>{try{return await motorConversionsGet(locals,request);}catch(e){return motorFailure(e);}};
export const POST:APIRoute=async({locals,request})=>{try{return await motorConversionsPost(locals,request);}catch(e){return motorFailure(e);}};
