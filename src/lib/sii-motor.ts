import type { NeonQueryFunction } from '@neondatabase/serverless';
import { sqlClient, runtimeBinding } from './db';
import {
  MOTOR_NAME, MOTOR_ORIGIN, MOTOR_PUBLIC_KEY, motorRelease, motorModelPath, motorModelSummary,
  motorArtifactPattern, motorVersionPattern, motorShaPattern, verifyMotorSignature, parseMotorRange,
  motorConnectors, motorInstallCommand, motorSetupPrompt, motorVersionScore, selectMotorEngine,
} from './sii-motor-contract';

export class MotorError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export type MotorReleaseRow = {
  id: string; version: string; artifact: string; kind: 'engine' | 'model'; platform: string;
  r2_key: string; sha256: string; signature_base64: string; size_bytes: string | number;
  accelerators: string[]; supported_model_families: string[]; model_id: string | null;
  source_type: 'superii_repo' | 'huggingface' | null; source_ref: string | null; source_revision: string | null; repository_id: string | null; revision_id: string | null;
  visibility: 'public' | 'private'; min_motor_version: string; context_length: number | null;
  release_notes: string; published_at: string; integrity_verified_at: string;
  owner_handle?: string; slug?: string; title?: string; summary?: string;
};
export type MotorCertification = {
  modelId: string; version: string; revisionId: string; packageSha256: string; packageSizeBytes: number;
  packageUrl: string; sourceModel: string; sourceRevision: string; publishedAt: string;
};
export type MotorDerivedVersion = MotorCertification & { owner:string; slug:string; title:string; url:string };
export function motorBucket(locals:App.Locals): R2Bucket|null {
  const bucket=runtimeBinding<R2Bucket>(locals,'SHOWCASE_MEDIA');
  return bucket && typeof bucket.head==='function' && typeof bucket.get==='function' ? bucket : null;
}

const cacheHeaders = { 'cache-control': 'public, max-age=60', 'x-content-type-options': 'nosniff' };
export const motorPrivateHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
export function motorFailure(error: unknown) {
  const known = error instanceof MotorError;
  return Response.json({ error: known ? error.message : 'Sii Motor is temporarily unavailable.', code: known ? error.code : 'motor_unavailable',
    ...(known && ['storage_limit','private_plan_required'].includes(error.code) ? { pricingUrl: '/pricing' } : {}),
  }, { status: known ? error.status : 503, headers: motorPrivateHeaders });
}

export async function validateMotorObject(row: MotorReleaseRow, bucket: R2Bucket): Promise<R2Object | null> {
  if (!motorVersionPattern.test(row.version) || !motorArtifactPattern.test(row.artifact)
    || row.r2_key !== `motor/releases/${row.version}/${row.artifact}`
    || !motorShaPattern.test(row.sha256) || !row.integrity_verified_at || !row.published_at
    || !Number.isSafeInteger(Number(row.size_bytes)) || Number(row.size_bytes) <= 0
    || !(await verifyMotorSignature(row.sha256, row.signature_base64))) return null;
  const object = await bucket.head(row.r2_key);
  if (!object || object.size !== Number(row.size_bytes) || object.customMetadata?.sha256 !== row.sha256
    || object.customMetadata?.signature !== row.signature_base64) return null;
  return object;
}

export async function publicMotorRows(locals: App.Locals): Promise<MotorReleaseRow[]> {
  const sql = sqlClient(locals);
  const bucket = motorBucket(locals);
  if (!sql || !bucket) throw new MotorError(503,'motor_unavailable','Sii Motor downloads are not available yet.');
  const rows = await sql`select m.*,r.owner_handle,r.slug,r.title,r.summary from app.sii_motor_releases m
    left join app.repositories r on r.id=m.repository_id
    where m.visibility='public' and m.is_latest and m.published_at is not null and m.integrity_verified_at is not null
      and (m.kind='engine' or (r.visibility='public' and r.status='published' and r.latest_revision_id=m.revision_id))
    order by m.kind,m.model_id,m.platform limit 100` as unknown as MotorReleaseRow[];
  const checked = await Promise.all(rows.map(async row => await validateMotorObject(row,bucket) ? row : null));
  return checked.filter((row): row is MotorReleaseRow => row !== null);
}

export function motorReleaseSupports(engine: MotorReleaseRow, model: MotorReleaseRow) {
  return engine.kind === 'engine' && model.kind === 'model' && engine.platform === model.platform
    && motorVersionScore(model.min_motor_version) >= 0 && motorVersionScore(engine.version) >= motorVersionScore(model.min_motor_version)
    && engine.supported_model_families.some(family => model.supported_model_families.includes(family));
}
const lfm3Terms='/motor/lfm3-1.7b-terms.txt';
const hasLfm3Terms=(row:MotorReleaseRow)=>row.kind==='model'
  && row.sha256===motorRelease.modelAutoSelect['superii-lfm3-1.7b'].packageSha256;

export function motorManifestFromRows(rows: MotorReleaseRow[]) {
  const engines = rows.filter(row=>row.kind==='engine');
  if (!engines.length) throw new MotorError(503,'release_unavailable','No verified Sii Motor release is available yet.');
  const models = rows.filter(row=>row.kind==='model' && row.model_id && engines.some(engine => motorReleaseSupports(engine, row)));
  const artifactUrl = (row: MotorReleaseRow) => `/motor/download/${row.version}/${row.artifact}`;
  return {
    schema: 'https://superii.site/schemas/sii-motor-manifest-v1.json', displayName: MOTOR_NAME,
    latestVersion: [...engines].sort((a,b)=>motorVersionScore(b.version)-motorVersionScore(a.version))[0].version,
    signingAlgorithm: 'ed25519', signatureScope: 'lowercase artifact SHA-256 text; release catalog is delivered over HTTPS',
    publicKeyBase64: MOTOR_PUBLIC_KEY, publicKeyPem: motorRelease.publicKeyPem,
    publishedAt: [...engines, ...models].map(row=>row.published_at).sort().at(-1),
    releaseNotes: engines[0].release_notes,
    artifacts: engines.map(row=>({version:row.version,platform:row.platform,accelerators:row.accelerators,minOs:'macOS 14.0',
      downloadUrl:artifactUrl(row),sha256:row.sha256,signatureBase64:row.signature_base64,sizeBytes:Number(row.size_bytes),supportedModelFamilies:row.supported_model_families})),
    modelAutoSelect: Object.fromEntries(models.map(row=>[row.model_id!,{
      ...(hasLfm3Terms(row)?{licenseUrl:lfm3Terms,licenseSha256:'2cdd1ab09b13349daa47b267319bf684c169c46a4e6cf54661f07be10062d245'}:{}),
      sourceModel:row.source_ref,sourceRevision:row.source_revision,family:row.supported_model_families[0],recommendedPlatforms:[row.platform],
      minMotorVersion:row.min_motor_version,contextLength:row.context_length,packageUrl:artifactUrl(row),packageSha256:row.sha256,
      packageSignatureBase64:row.signature_base64,packageSizeBytes:Number(row.size_bytes),
    }])),
    catalog: models.map(row=>({id:row.model_id!,title:row.title || row.model_id!,summary:row.summary || motorModelSummary,
      url:row.owner_handle && row.slug ? `/models/${encodeURIComponent(row.owner_handle)}/${encodeURIComponent(row.slug)}` : motorModelPath,
      packageSizeBytes:Number(row.size_bytes),publishedAt:row.published_at,platforms:[row.platform],sourceModel:row.source_ref})),
    updates: { checkIntervalSeconds:86400, automaticInstall:false, installCommand:'Run the verified installer with --update.',offlineSafe:true },
  };
}
export async function motorManifest(locals: App.Locals) { return motorManifestFromRows(await publicMotorRows(locals)); }
export async function motorManifestResponse(locals: App.Locals) {
  try { return Response.json(await motorManifest(locals),{headers:cacheHeaders}); } catch(error) { return motorFailure(error); }
}

export async function motorSetup(locals: App.Locals, modelId: string, harness: string, platform='macos-arm64') {
  const profile = motorConnectors.find(item=>item.id===harness);
  if (!profile) throw new MotorError(422,'unknown_harness','Choose a supported connection profile.');
  const manifest = await motorManifest(locals);
  const model = manifest.modelAutoSelect[modelId];
  const artifact = model ? selectMotorEngine(manifest.artifacts,model,platform) : undefined;
  if (!model || !artifact || !model.recommendedPlatforms.includes(platform)) throw new MotorError(404,'unsupported_setup','This model and platform do not have a published Sii Motor setup.');
  return { modelId, platform, harness:profile, artifact, model,
    dryRunCommand:motorInstallCommand(modelId,harness,true), installCommand:motorInstallCommand(modelId,harness,false),
    prompt:motorSetupPrompt(modelId,harness), signingKey:MOTOR_PUBLIC_KEY, automaticInstallation:false };
}

export async function motorDownload(locals: App.Locals, request: Request, version: string, artifact: string) {
  if (!motorVersionPattern.test(version) || !motorArtifactPattern.test(artifact)) throw new MotorError(404,'artifact_not_found','Release artifact not found.');
  const sql = sqlClient(locals); const bucket = motorBucket(locals);
  if (!sql || !bucket) throw new MotorError(503,'motor_unavailable','Release storage is unavailable.');
  // Public distribution only, including for signed-in owners. RLS also allows
  // owner reads, so it cannot by itself authorize a publicly cacheable response.
  const rows = await sql`select m.* from app.sii_motor_releases m
    left join app.repositories r on r.id=m.repository_id
    left join app.repository_revisions v on v.id=m.revision_id and v.repository_id=r.id
    where m.version=${version} and m.artifact=${artifact} and m.visibility='public' and m.published_at is not null
    and (m.kind='engine' or (r.visibility='public' and r.status='published' and v.status='published'))
    limit 1` as unknown as MotorReleaseRow[];
  const row=rows[0]; if(!row) throw new MotorError(404,'artifact_not_found','Release artifact not found.');
  const object=await validateMotorObject(row,bucket);
  if(!object) throw new MotorError(503,'artifact_integrity_unavailable','The signed release is not available.');
  const etag=`"sha256-${row.sha256}"`;
  const headers=new Headers({'content-type':'application/gzip','content-disposition':`attachment; filename="${row.artifact}"`,
    'content-length':String(object.size),'cache-control':'public, max-age=60','x-content-type-options':'nosniff','accept-ranges':'bytes',
    'etag':etag,'x-sii-sha256':row.sha256,'x-sii-signature':row.signature_base64});
  if(hasLfm3Terms(row))headers.set('link','<'+MOTOR_ORIGIN+lfm3Terms+'>; rel="license"');
  if(request.headers.get('if-none-match')===etag) {headers.delete('content-length');return new Response(null,{status:304,headers});}
  const range=parseMotorRange(request.headers.has('if-range') && request.headers.get('if-range')!==etag ? null : request.headers.get('range'),object.size);
  if(range==='invalid') {headers.set('content-range',`bytes */${object.size}`);headers.set('content-length','0');return new Response(null,{status:416,headers});}
  if(range) {headers.set('content-range',`bytes ${range.offset}-${range.offset+range.length-1}/${object.size}`);headers.set('content-length',String(range.length));}
  if(request.method==='HEAD') return new Response(null,{status:range?206:200,headers});
  const body=await bucket.get(row.r2_key,{...(range?{range}:{}),onlyIf:{etagMatches:object.etag}});
  if(!body || !('body' in body)) throw new MotorError(503,'artifact_changed','Release artifact changed; retry the verified download.');
  return new Response(body.body,{status:range?206:200,headers});
}

export async function repositoryMotorDetails(sql: NeonQueryFunction<false,false>, repositoryId:string, revisionId:string, sourceRef:string, locals:App.Locals):Promise<{certification:MotorCertification|null;derived:MotorDerivedVersion[]}> {
  const empty={certification:null,derived:[]},bucket=motorBucket(locals);
  if(!bucket)return empty;
  const rows=await sql`select m.*,r.owner_handle,r.slug,r.title from app.sii_motor_releases m
    left join app.repositories r on r.id=m.repository_id
    where m.visibility='public' and m.is_latest and m.published_at is not null and m.integrity_verified_at is not null
    and (m.kind='engine' or (r.status='published' and r.visibility='public' and r.latest_revision_id=m.revision_id
      and ((m.repository_id=${repositoryId}::uuid and m.revision_id=${revisionId}::uuid)
      or (m.source_type='superii_repo' and m.source_ref=${sourceRef} and m.source_revision=${revisionId}))))
    order by m.published_at desc limit 100` as unknown as MotorReleaseRow[];
  const models=rows.filter(row=>row.kind==='model'&&row.model_id);
  if(!models.length)return empty;
  const checked=await Promise.all(rows.map(async row=>await validateMotorObject(row,bucket)?row:null));
  const engines=checked.filter((row):row is MotorReleaseRow=>row!==null&&row.kind==='engine');
  const available=checked.filter((row):row is MotorReleaseRow=>row!==null&&row.kind==='model'&&engines.some(engine=>motorReleaseSupports(engine,row)));
  const certificate=(row:MotorReleaseRow):MotorCertification=>({modelId:row.model_id!,version:row.version,revisionId:row.revision_id!,packageSha256:row.sha256,packageSizeBytes:Number(row.size_bytes),
    packageUrl:new URL(`/motor/download/${row.version}/${row.artifact}`,MOTOR_ORIGIN).href,
    sourceModel:row.source_ref??'',sourceRevision:row.source_revision??'',publishedAt:row.published_at});
  const own=available.find(row=>row.repository_id===repositoryId&&row.revision_id===revisionId);
  return {certification:own?certificate(own):null,derived:available.filter(row=>row!==own&&row.owner_handle&&row.slug).map(row=>({
    ...certificate(row),owner:row.owner_handle!,slug:row.slug!,title:row.title??row.model_id!,
    url:`/models/${encodeURIComponent(row.owner_handle!)}/${encodeURIComponent(row.slug!)}`,
  }))};
}
