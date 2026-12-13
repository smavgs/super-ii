import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { motorManifest, motorSetup, motorFailure } from './sii-motor';
import { motorModelId, publicMotorBenchmarks } from './sii-motor-contract';
import { submitMotorConversion } from './sii-motor-conversions';

const readOnly = {readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:false} as const;
const result = (value:unknown,isError=false) => ({isError,content:[{type:'text' as const,text:JSON.stringify(value)}]});
async function guarded(action:()=>Promise<unknown>) {
  try {return result(await action());}catch(error){const response=motorFailure(error);return result({status:response.status,...await response.json() as object},true);}
}
export function registerMotorPublicTools(server:McpServer,locals:App.Locals) {
  server.registerTool('list_sii_motor_models',{
    title:'List certified Sii Motor models',description:'Published models with available signed packages and compatible local engines. No unreleased packages or private models.',
    inputSchema:z.object({}),annotations:readOnly,
  },async()=>guarded(async()=>{const manifest=await motorManifest(locals);return {models:manifest.catalog,manifestUrl:'https://superii.site/motor/manifest.json'};}));
  server.registerTool('get_verified_benchmarks',{
    title:'Get Sii Motor benchmark evidence',description:'Publisher-supplied measurements with exact hardware and workloads; not independently reproduced by the website or universal performance guarantees.',
    inputSchema:z.object({model_id:z.string().max(96).optional(),hardware_id:z.string().max(96).optional()}),annotations:readOnly,
  },async({model_id,hardware_id})=>{const feed=publicMotorBenchmarks(model_id,hardware_id);return result(feed??{error:'No matching benchmark evidence.'},!feed);});
  server.registerTool('get_sii_motor_setup',{
    title:'Preview a local Sii Motor setup',description:'Return the signed release, complete setup prompt and dry-run-first command. Reading this tool installs nothing and sends no prompts to a local runtime.',
    inputSchema:z.object({model_id:z.string().max(96).default(motorModelId),harness:z.string().max(32).default('claude-code'),platform:z.string().max(32).default('macos-arm64')}),annotations:readOnly,
  },async({model_id,harness,platform})=>guarded(()=>motorSetup(locals,model_id,harness,platform)));
}
export function registerMotorWorkTools(server:McpServer,locals:App.Locals,request:Request) {
  server.registerTool('request_sii_model_conversion',{
    title:'Request a Sii Motor conversion',description:'Requires an unbound repository:create Work token. Uses the current organization, existing plan and an atomic storage reservation. Public already-certified sources return their existing package; unavailable converters return 503. Does not approve publication.',
    inputSchema:z.object({source_type:z.enum(['superii_repo','huggingface']),source_ref:z.string().max(193),visibility:z.enum(['public','private']).default('public'),idempotency_key:z.string().min(16).max(200)}),
    annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:true},
  },async({source_type,source_ref,visibility,idempotency_key})=>guarded(async()=>{
    const reply=await submitMotorConversion(locals,request,{sourceType:source_type,sourceRef:source_ref,visibility},idempotency_key);
    return {httpStatus:reply.status,...reply.body};
  }));
}
