import type { APIRoute } from 'astro';
import { motorCallback } from '@/lib/sii-motor-conversions';
import { motorFailure } from '@/lib/sii-motor';
export const POST:APIRoute=async({locals,request})=>{try{return await motorCallback(locals,request);}catch(e){return motorFailure(e);}};
