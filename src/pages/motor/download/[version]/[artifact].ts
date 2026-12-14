import type { APIRoute } from 'astro';
import { motorDownload,motorFailure } from '@/lib/sii-motor';
import {permission,deliver,requireLogin,problem} from '@/lib/transfer-access';
import {motorFile} from '@/lib/transfer-intent';

const download:APIRoute=async({locals,request,params})=>{
 const id=params.version+'/'+params.artifact;
 if(!motorFile.test(id))return problem(404,'Unknown release.');
 try{
  const owner=await permission(locals,request,'motor');
  if(!owner)return requireLogin(request,id);
  const response=await motorDownload(locals,request,params.version??'',params.artifact??'');
  return await deliver(locals,owner,response);
 }catch(error){return motorFailure(error);}
};
export const GET=download;
export const HEAD=download;
