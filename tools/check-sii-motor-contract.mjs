import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const root=process.cwd(),temporary=await mkdtemp(join(tmpdir(),'sii-motor-contract-'));
try {
  const outfile=join(temporary,'motor.mjs');
  await build({stdin:{resolveDir:root,contents:"export * from './src/lib/sii-motor'; export * from './src/lib/sii-motor-contract'; export * from './src/lib/sii-motor-openapi';"},
    outfile,bundle:true,platform:'node',format:'esm',logLevel:'silent',plugins:[{name:'no-cloud-environment',setup(builder){
      builder.onResolve({filter:/^cloudflare:workers$/},()=>({path:'empty',namespace:'test-env'}));
      builder.onLoad({filter:/.*/,namespace:'test-env'},()=>({contents:'export const env = {};'}));
    }}]});
  const m=await import(pathToFileURL(outfile));
  const parameters=m.motorApiPaths['/motor/download/{version}/{artifact}'].parameters;
  assert(new RegExp(parameters[0].schema.pattern).test('0.1.0'));
  assert(new RegExp(parameters[1].schema.pattern).test('sii-motor-0.1.0-macos-arm64.tar.gz'));
  const artifacts=m.declaredMotorArtifacts();
  const rows=artifacts.map(a=>({
    version:a.version,artifact:a.artifact,kind:a.kind,platform:a.platform,r2_key:`motor/releases/${a.version}/${a.artifact}`,
    sha256:a.sha256,signature_base64:a.signatureBase64,size_bytes:a.sizeBytes,accelerators:['metal','cpu'],supported_model_families:['lfm3'],
    model_id:a.kind==='model'?m.motorModelId:null,source_ref:a.kind==='model'?'LiquidAI/LFM3-1.7B':null,source_revision:'a'.repeat(40),
    visibility:'public',min_motor_version:'0.1.0',context_length:65536,release_notes:'Metadata-only test fixture.',
    published_at:'2026-12-07T00:00:00Z',integrity_verified_at:'2026-12-07T00:00:00Z',owner_handle:'fixture',slug:'motor-model',title:'Fixture',summary:'Not a published release.',
  }));
  const ajv=new Ajv2020({allErrors:true}); addFormats(ajv);
  const check=async(name,value)=>{const schema=JSON.parse(await readFile(join(root,'public/schemas',name),'utf8'));const validate=ajv.compile(schema);assert(validate(value),JSON.stringify(validate.errors));return validate;};
  const manifest=m.motorManifestFromRows(rows);
  const validateManifest=await check('sii-motor-manifest-v1.json',manifest);
  const bad=structuredClone(manifest);bad.artifacts[0].downloadUrl='https://untrusted.example/file.tar.gz';assert.equal(validateManifest(bad),false);
  bad.artifacts[0]=manifest.artifacts[0];bad.updates.automaticInstall=true;assert.equal(validateManifest(bad),false);
  const validateBenchmarks=await check('verified-benchmark-feed-v1.json',m.publicMotorBenchmarks());
  assert.equal(validateBenchmarks({...m.publicMotorBenchmarks(),verification:{...m.publicMotorBenchmarks().verification,independentlyReproducedByWebsite:true}}),false);
  const model=manifest.modelAutoSelect[m.motorModelId],engine=manifest.artifacts[0];
  const standalone=m.motorManifestFromRows(rows.filter(r=>r.kind==='engine'));
  assert(validateManifest(standalone),JSON.stringify(validateManifest.errors));
  assert.deepEqual(standalone.catalog,[]);
  assert.deepEqual(standalone.modelAutoSelect,{});
  assert.equal(m.standaloneMotorEngine(standalone.artifacts)?.downloadUrl,engine.downloadUrl);
  for(const change of [{version:'invalid'},{signatureBase64:''},{sha256:''},{platform:'other'},
    {downloadUrl:'https://example.org/engine.tar.gz'},{downloadUrl:'/motor/download/0.1.0/../engine.tar.gz'}])
    assert.equal(m.standaloneMotorEngine([{...engine,...change}]),undefined);
  assert.equal(m.selectMotorEngine([{...engine,version:'0.0.9'},engine,{...engine,version:'0.2.0'}],model).version,'0.2.0');
  assert.equal(m.selectMotorEngine([{...engine,version:'0.0.9'}],model),undefined);
  assert.equal(m.selectMotorEngine([{...engine,supportedModelFamilies:['unrelated']}],model),undefined);
  assert.equal(m.selectMotorEngine([engine],model,'linux-x64'),undefined);
  assert.equal(m.motorManifestFromRows([rows[0],{...rows[1],min_motor_version:'1.0.0'}]).catalog.length,0);
  assert.throws(()=>m.motorManifestFromRows([rows[1]]),e=>e.status===503);
  for(const a of artifacts){assert(await m.verifyMotorSignature(a.sha256,a.signatureBase64));assert.equal(await m.verifyMotorSignature('0'.repeat(64),a.signatureBase64),false);}
  const skills=JSON.parse(await readFile(join(root,'src/content/skills-additions.json'),'utf8'));
  const entries=skills.skills;
  const skill=entries.find(s=>s.slug==='set-up-sii-motor-local-ai');
  assert(skill,'Official setup skill exists');
  assert.equal(skill.prompt,m.motorSetupPrompt(m.motorModelId,'claude-code'),'The official skill must use the same complete setup prompt');
  console.log('OK: Sii Motor manifest and benchmark schemas, compatible release selection, pinned signatures and shared setup prompt.');
} finally {await rm(temporary,{recursive:true,force:true});}
