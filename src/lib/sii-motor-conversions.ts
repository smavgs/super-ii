import type { NeonQueryFunction } from '@neondatabase/serverless';
import { z } from 'zod';
import { authorizeAgentToken, jsonSha256, validIdempotencyKey, recordAgentReceipt, type AgentActor } from './agent-auth';
import { ensureAuthenticatedProfile, sameOrigin } from './auth';
import { sqlClient, runtimeValue, publishingServiceSqlClient } from './db';
import { readBoundedJsonObject } from './bounded-json';
import { boundedMailWebhookBody } from './mail-webhook';
import { hfJson } from './hf-catalogue';
import { sha256Hex } from './scoped-auth';
import { MotorError, motorPrivateHeaders, publicMotorRows, motorReleaseSupports, validateMotorObject, motorBucket, type MotorReleaseRow } from './sii-motor';
import { motorSourcePattern } from './sii-motor-contract';
import { consumeRateLimit } from './rate-limit';

export const motorConversionInput = z.object({
  sourceType:z.enum(['superii_repo','huggingface']),sourceRef:z.string().regex(motorSourcePattern),
  visibility:z.enum(['public','private']).default('public'),organizationId:z.string().uuid().optional(),
}).strict();
type MotorActor = {profileId:string;organizationId:string|null;agent:boolean;connection?:AgentActor};
function hasSession(locals:App.Locals) {
  try {const auth=locals.auth?.();return Boolean(auth && 'userId' in auth && auth.userId);}catch{return false;}
}
export async function authorizeMotor(locals:App.Locals,request:Request,write:boolean):Promise<{sql:NeonQueryFunction<false,false>;actor:MotorActor}> {
  // Authentication is checked before availability, so anonymous calls are always 401.
  if(!request.headers.has('authorization')&&!hasSession(locals)) throw new MotorError(401,'authentication_required','Sign in to convert a model.');
  const sql=sqlClient(locals);if(!sql)throw new MotorError(503,'database_unavailable','Your model workspace is temporarily unavailable.');
  if(request.headers.has('authorization')) {
    const auth=await authorizeAgentToken(request,sql,write?'repository:create':'repository:read');
    if(!auth.ok)throw new MotorError(auth.status,'authorization_failed',auth.error);
    if(auth.actor.boundRepositoryId)throw new MotorError(403,'scope_required','Creating a derived repository requires an unbound repository:create connection.');
    return {sql,actor:{profileId:auth.actor.profileId,organizationId:auth.actor.organizationId,agent:true,connection:auth.actor}};
  }
  const profile=await ensureAuthenticatedProfile(locals,sql);
  if(!profile)throw new MotorError(401,'authentication_required','Sign in to convert a model.');
  if(write&&!sameOrigin(request))throw new MotorError(403,'invalid_origin','Request origin does not match Super ii.');
  return {sql,actor:{profileId:profile.profileId,organizationId:null,agent:false}};
}
export function converterConfiguration(locals:App.Locals) {
  const raw=runtimeValue(locals,'SUPERII_CONVERTER_URL'),secret=runtimeValue(locals,'SUPERII_CONVERTER_SECRET');
  if(!raw||!secret||secret.length<32)return null;
  try {
    const url=new URL(raw);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)return null;
    return {url:new URL('internal/v1/convert',`${url.href.replace(/\/$/,'')}/`).href,secret,
      accessId:runtimeValue(locals,'CF_ACCESS_CLIENT_ID'),accessSecret:runtimeValue(locals,'CF_ACCESS_CLIENT_SECRET')};
  }catch{return null;}
}
function jobDocument(row:Record<string,unknown>) {
  return {id:row.id,status:row.status,sourceType:row.source_type,sourceRef:row.source_ref,sourceRevision:row.source_revision,
    visibility:row.visibility,estimatedBytes:Number(row.estimated_bytes),createdAt:row.created_at,updatedAt:row.updated_at,
    errorCode:row.error_code??null,repositoryId:row.derived_repo_id??null,
    url:row.derived_owner&&row.derived_slug?`/models/${encodeURIComponent(String(row.derived_owner))}/${encodeURIComponent(String(row.derived_slug))}`:null};
}
function databaseFailure(error:unknown):never {
  const message=error instanceof Error?error.message:'';
  const mapping:[string,number,string,string][]=[
    ['motor_private_plan_required',403,'private_plan_required','Private conversions need an eligible paid plan.'],
    ['motor_storage_limit',402,'storage_limit','The source and reserved conversion exceed your current storage allowance.'],
    ['motor_owner_required',403,'owner_required','Choose a model and workspace you can manage.'],
    ['motor_idempotency_conflict',409,'idempotency_conflict','This request key was already used for a different conversion.'],
    ['motor_rate_limit',429,'rate_limit','Your daily conversion limit has been reached.'],
  ];
  const match=mapping.find(([needle])=>message.includes(needle));
  if(match)throw new MotorError(match[1],match[2],match[3]);
  throw error;
}

async function resolveSource(sql:NeonQueryFunction<false,false>,actor:MotorActor,input:z.infer<typeof motorConversionInput>) {
  if(input.sourceType==='superii_repo') {
    const rows=await sql`select r.id,r.owner_organization_id,r.visibility,v.id as revision_id,v.total_size_bytes
      from app.repositories r join app.repository_revisions v on v.repository_id=r.id and v.id=r.latest_revision_id
      where r.kind='model' and r.owner_handle||'/'||r.slug=${input.sourceRef} and app.can_access_repository(r.id,true)
        and v.status='published' limit 1`;
    const row=rows[0];if(!row)throw new MotorError(403,'source_unavailable','Choose an owned model with a reviewed published revision.');
    if(input.organizationId && row.owner_organization_id!==input.organizationId)throw new MotorError(403,'owner_required','Choose the source model’s workspace.');
    if(row.visibility==='private'&&input.visibility!=='private')throw new MotorError(403,'private_source','Keep a private source private during conversion.');
    if(actor.agent && row.owner_organization_id!==actor.organizationId)throw new MotorError(403,'owner_required','The source must belong to this connection’s organization.');
    return {repositoryId:String(row.id),revision:String(row.revision_id),organizationId:row.owner_organization_id?String(row.owner_organization_id):null,bytes:Number(row.total_size_bytes)};
  }
  // Only public metadata from a fixed provider origin; never forward user tokens.
  const data=await hfJson(await fetch(`https://huggingface.co/api/models/${input.sourceRef.split('/').map(encodeURIComponent).join('/')}?blobs=true`,{
    headers:{accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(10000),
  })) as Record<string,unknown>;
  if(data.private!==false||data.gated||data.disabled||typeof data.id!=='string'||data.id.toLowerCase()!==input.sourceRef.toLowerCase()
    ||typeof data.sha!=='string'||!/^[a-f0-9]{40,64}$/.test(data.sha))throw new MotorError(403,'source_unavailable','This conversion path requires a public, ungated Hugging Face model.');
  const files=Array.isArray(data.siblings)?data.siblings:[];
  let bytes=0;
  for(const file of files) {
    if(!file||typeof file!=='object')continue;
    const f=file as {size?:unknown;lfs?:{size?:unknown};rfilename?:unknown};
    const size=Number(f.lfs?.size??f.size);
    if(!Number.isSafeInteger(size)||size<0)throw new MotorError(422,'size_unknown','Source size is unknown. Import the reviewed files into your repository first.');
    bytes+=size;
  }
  return {repositoryId:null,revision:data.sha,organizationId:actor.organizationId??input.organizationId??null,bytes};
}

export async function submitMotorConversion(locals:App.Locals,request:Request,payload:unknown,idempotencyKey:string) {
  const {sql,actor}=await authorizeMotor(locals,request,true);
  const parsed=motorConversionInput.safeParse(payload);if(!parsed.success)throw new MotorError(422,'invalid_request','Choose a model source, owner/model identifier and visibility.');
  const input=parsed.data;
  if(!validIdempotencyKey(idempotencyKey))throw new MotorError(422,'invalid_idempotency_key','Provide a stable Idempotency-Key for this conversion.');
  if(actor.agent&&input.organizationId&&input.organizationId!==actor.organizationId)throw new MotorError(403,'owner_required','This connection cannot change its organization.');
  const requestSha=await jsonSha256(input);
  async function receipt(body:Record<string,unknown>) {
    if(!actor.connection)return body;
    const saved=await recordAgentReceipt(sql,actor.connection,{idempotencyKey,action:'motor.convert',targetType:'sii_motor_conversion',
      targetId:typeof body.id==='string'?body.id:null,targetRef:input.sourceRef,requestedScopes:['repository:create'],
      requestSha256:requestSha,status:'succeeded',reviewBoundary:body.alreadyCertified?'not-applicable':'human-review-required',
      detail:{status:body.status,alreadyCertified:body.alreadyCertified===true}});
    return {...body,receiptId:saved.id};
  }
  const previous=await sql`select j.*,r.owner_handle as derived_owner,r.slug as derived_slug from app.sii_motor_conversions j
    left join app.repositories r on r.id=j.derived_repo_id where j.user_id=${actor.profileId}::uuid and j.idempotency_key=${idempotencyKey} limit 1`;
  if(previous[0]) {
    if(previous[0].request_sha256!==requestSha)throw new MotorError(409,'idempotency_conflict','This request key was used for a different conversion.');
    return {status:previous[0].status==='failed'?503:200,body:{...jobDocument(previous[0]),code:previous[0].error_code??undefined,replayed:true}};
  }
  if(input.sourceType==='huggingface'&&input.visibility==='public') {
    const releases=await publicMotorRows(locals);
    const certified=releases.find(row=>row.kind==='model'&&row.source_type==='huggingface'&&row.source_ref===input.sourceRef&&releases.some(engine=>motorReleaseSupports(engine,row)));
    if(certified) return {status:200,body:await receipt({status:'ready',alreadyCertified:true,modelId:certified.model_id,
      sourceRevision:certified.source_revision,url:`/models/${certified.owner_handle}/${certified.slug}`})};
  }
  const upstream=converterConfiguration(locals);
  if(!upstream)throw new MotorError(503,'converter_unavailable','Model conversion is not connected yet. Published Sii Motor models remain available when listed.');
  const limit=await consumeRateLimit(locals,request,sql,'motor.conversion',20,86400);
  if(limit!=='allowed')throw new MotorError(limit==='limited'?429:503,'conversion_limit','Conversion requests are temporarily limited.');
  const source=await resolveSource(sql,actor,input);
  if(!Number.isSafeInteger(source.bytes)||source.bytes<=0||source.bytes>4*1024**4)throw new MotorError(422,'size_unknown','A verified source size is required.');
  // Reserve a conservative source-sized output plus packaging allowance. The converter
  // may not publish a larger output; it must fail or obtain a new reservation.
  const estimatedBytes=source.bytes+256*1024**2;
  let reserved:Record<string,unknown>;
  try {
    const rows=await sql`select app.sii_motor_reserve(${input.sourceType},${input.sourceRef},${source.revision},${source.repositoryId}::uuid,
      ${source.organizationId}::uuid,${input.visibility},${estimatedBytes}::bigint,${idempotencyKey},${requestSha}) as job`;
    reserved=rows[0].job as Record<string,unknown>;
  }catch(error){databaseFailure(error);}
  if(reserved.replayed)return {status:200,body:{...jobDocument(reserved),replayed:true}};
  let accepted=false;
  try {
    const headers=new Headers({'content-type':'application/json','authorization':`Bearer ${upstream.secret}`,'idempotency-key':String(reserved.id)});
    if(upstream.accessId&&upstream.accessSecret){headers.set('CF-Access-Client-Id',upstream.accessId);headers.set('CF-Access-Client-Secret',upstream.accessSecret);}
    const response=await fetch(upstream.url,{method:'POST',headers,redirect:'manual',signal:AbortSignal.timeout(10000),body:JSON.stringify({
      jobId:reserved.id,userId:actor.profileId,organizationId:source.organizationId,sourceType:input.sourceType,
      sourceRef:input.sourceRef,sourceRevision:source.revision,sourceRepositoryId:source.repositoryId,
      visibility:input.visibility,maxOutputBytes:estimatedBytes,
      callbackPath:'/api/motor/callback',
    })});
    if(response.ok) {
      const result=await readBoundedJsonObject(response,16384);
      accepted=result.ok&&result.value.accepted===true&&result.value.jobId===reserved.id;
    }else await response.body?.cancel();
  }catch{accepted=false;}
  const final=await sql`select app.sii_motor_dispatched(${String(reserved.id)}::uuid,${accepted}) as job`;
  if(!accepted)throw new MotorError(503,'converter_unavailable','The converter did not accept this request. No queued conversion is being claimed.');
  return {status:202,body:await receipt(jobDocument(final[0].job as Record<string,unknown>))};
}

export async function motorConversionsGet(locals:App.Locals,request:Request) {
  const {sql,actor}=await authorizeMotor(locals,request,false);
  const requested=new URL(request.url).searchParams.get('organization');
  if(requested&&!/^[a-f0-9-]{36}$/i.test(requested))throw new MotorError(422,'invalid_organization','Choose a valid workspace.');
  const organization=actor.organizationId??requested;
  const [jobs,quota,repositories]=await Promise.all([
    sql`select j.*,r.owner_handle as derived_owner,r.slug as derived_slug from app.sii_motor_conversions j
      left join app.repositories r on r.id=j.derived_repo_id where j.user_id=${actor.profileId}::uuid
      or (${organization}::uuid is not null and j.organization_id=${organization}::uuid)
      order by j.created_at desc limit 50`,
    sql`select app.sii_motor_storage(${organization}::uuid) as storage`,
    sql`select id,owner_handle,slug,title,owner_organization_id,visibility from app.repositories where kind='model' and app.can_access_repository(id,true)
      and (${actor.organizationId}::uuid is null or owner_organization_id=${actor.organizationId}::uuid) order by updated_at desc limit 100`,
  ]);
  return Response.json({jobs:jobs.map(jobDocument),storage:quota[0].storage,repositories,converterAvailable:Boolean(converterConfiguration(locals))},{headers:motorPrivateHeaders});
}
export async function motorConversionsPost(locals:App.Locals,request:Request) {
  // Reject anonymous requests before reading a potentially large request body.
  if(!request.headers.has('authorization')&&!hasSession(locals))throw new MotorError(401,'authentication_required','Sign in to convert a model.');
  const body=await readBoundedJsonObject(request,8192);
  if(!body.ok)throw new MotorError(body.status,'invalid_request',body.error);
  const result=await submitMotorConversion(locals,request,body.value,request.headers.get('idempotency-key')??crypto.randomUUID());
  return Response.json(result.body,{status:result.status,headers:motorPrivateHeaders});
}

export async function verifyMotorCallback(raw:string,headers:Headers,secret:string,now=Math.floor(Date.now()/1000)) {
  const timestamp=headers.get('x-sii-timestamp')??'',signature=headers.get('x-sii-signature')??'';
  if(secret.length<32||!/^\d{10,12}$/.test(timestamp)||Math.abs(now-Number(timestamp))>300||!/^[a-f0-9]{64}$/.test(signature))return false;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g)!,v=>parseInt(v,16)),new TextEncoder().encode(`${timestamp}.${raw}`));
}
export async function motorCallback(locals:App.Locals,request:Request) {
  if(!request.headers.has('x-sii-signature'))throw new MotorError(401,'authentication_required','A signed converter callback is required.');
  const secret=runtimeValue(locals,'SUPERII_CONVERTER_SECRET');
  if(!secret||secret.length<32)throw new MotorError(503,'converter_unavailable','Converter callbacks are not configured.');
  const raw=await boundedMailWebhookBody(request);
  if(!raw||!(await verifyMotorCallback(raw,request.headers,secret)))throw new MotorError(401,'invalid_signature','Invalid converter callback.');
  let value:unknown;try {value=JSON.parse(raw);}catch{throw new MotorError(422,'invalid_callback','Invalid converter receipt.');}
  const parsed=z.object({eventId:z.string().uuid(),jobId:z.string().uuid(),status:z.enum(['converting','ready','failed','unsupported']),
    releaseId:z.string().uuid().optional(),errorCode:z.enum(['unsupported_model','conversion_failed','quality_gate_failed','storage_limit','source_unavailable']).optional()}).strict().safeParse(value);
  if(!parsed.success)throw new MotorError(422,'invalid_callback','Invalid converter receipt.');
  const sql=publishingServiceSqlClient(locals);if(!sql)throw new MotorError(503,'publishing_unavailable','Publication verification is unavailable.');
  const data=parsed.data;
  if(data.status==='ready') {
    // Service function below enforces owner, exact source revision, visibility and
    // independent publication. Public download availability is separately checked.
    if(!data.releaseId)throw new MotorError(422,'missing_release','A published signed release is required.');
    const releases=await sql`select app.sii_motor_receipt_release(${data.releaseId}::uuid) as release`;
    const release=releases[0]?.release as MotorReleaseRow|null;
    const bucket=motorBucket(locals);
    if(!release||!bucket||!(await validateMotorObject(release,bucket)))throw new MotorError(503,'release_unavailable','The completed package has not passed publication and integrity checks.');
  }
  const rows=await sql`select app.sii_motor_callback(${data.eventId}::uuid,${await sha256Hex(raw)},${data.jobId}::uuid,
    ${data.status},${data.releaseId??null}::uuid,${data.errorCode??null}) as result`;
  return Response.json(rows[0].result,{headers:motorPrivateHeaders});
}
