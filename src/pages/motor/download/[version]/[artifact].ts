import type { APIRoute } from 'astro';
import { motorDownload,motorFailure } from '@/lib/sii-motor';
const download:APIRoute=async({locals,request,params})=>{
 try{return await motorDownload(locals,request,params.version??'',params.artifact??'');}catch(error){return motorFailure(error);}
};
export const GET=download;
export const HEAD=download;
