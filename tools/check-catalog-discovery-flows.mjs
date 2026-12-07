import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { queryDatabase } from './lib/connection-test-db.mjs';

const root = process.cwd();
const bundle = join(root, 'node_modules', `.discovery-flows-${process.pid}.mjs`);
await build({stdin:{resolveDir:root,contents:`export {searchDiscovery} from './src/lib/catalog-discovery'; export {searchCatalog} from './src/lib/catalog';`},
  outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',plugins:[{name:'isolated-db',setup(b){
    b.onResolve({filter:/^(?:@\/lib\/db|\.\/db)$/},()=>({path:join(root,'tools/lib/connection-test-db.mjs')}));
  }}]});
const {searchDiscovery,searchCatalog} = await import(pathToFileURL(bundle));
const owner = q => queryDatabase(q,null,true);
const apply = sql => {
  const result = spawnSync('docker',['exec','-i',process.env.SUPERII_TEST_PG_CONTAINER,'psql','-X','-q','-v','ON_ERROR_STOP=1','-U','postgres','-d','superii_test'],{input:sql,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
};
const search = async (filters={}, origin='all', limit=24, offset=0, kind='model') => {
  const result = await searchDiscovery({__testActor:{actorKind:'public'}},kind,filters,origin,limit,offset);
  assert.equal(result.state,'ok','Public discovery query must execute under the restricted web role');
  return result;
};
try {
  apply(`
    insert into app.profiles(clerk_user_id,handle,display_name,is_public)
      values ('catalog-discovery-test','catalog-discovery-test','Discovery fixture',true),
      ('catalog-discovery-hidden','catalog-discovery-hidden','Hidden',false);
    insert into app.external_identities(profile_id,provider,provider_subject,provider_username)
      select id,'huggingface',clerk_user_id,'discovery' from app.profiles where clerk_user_id in ('catalog-discovery-test','catalog-discovery-hidden');
    do $$ declare actor uuid; created record; n integer; begin
      select id into actor from app.profiles where clerk_user_id='catalog-discovery-test';
      for n in 1..106 loop
        select * into created from app.create_repository_with_revision(actor,null,'model','discovery-native-'||n,
          'Discovery fixture '||n,'Tiny text generation weights','mit','text-generation','llama.cpp','text','# Test','{}');
        insert into app.repository_files(repository_id,revision_id,path,size_bytes,mime_type,sha256,storage_key,storage_state,scan_status,created_by)
          values(created.repository_id,created.revision_id,'README.md',6,'text/markdown',
            encode(public.digest(convert_to('# Test','UTF8'),'sha256'),'hex'),'objects/discovery/'||n,'available','clean',actor::text);
        update app.repository_revisions set status='published',published_at=now(),file_count=1,total_size_bytes=1000+n,
          manifest_sha256=repeat('c',64),commit_sha=encode(public.digest(n::text,'sha256'),'hex'),manifest='[{"path":"README.md"}]'
          where id=created.revision_id;
        update app.repositories set status='published',published_at=now(),latest_revision_id=created.revision_id,visibility=case when n=106 then 'private'::repository_visibility else 'public'::repository_visibility end,
          total_size_bytes=1000+n,created_at='2026-01-01',updated_at='2026-02-01' where id=created.repository_id;
        insert into app.repository_compatibility(repository_id,revision_id,tensor_format,minimum_ram_bytes,cpu_compatible,confidence)
          values(created.repository_id,created.revision_id,'gguf',8192,n<>105,'derived');
      end loop;
    end $$;
    insert into app.external_catalog_items(owner_profile_id,external_identity_id,kind,provider,provider_repo_id,provider_namespace,provider_slug,
      source_url,source_revision,title,summary,license,file_count,total_size_bytes,source_metadata)
    select p.id,(select id from app.external_identities where profile_id=p.id),'model','huggingface','discovery/'||name,'discovery',name,'https://huggingface.co/discovery/'||name,repeat('a',40),
      title,summary,license,files,bytes,metadata::jsonb from app.profiles p cross join (values
      ('tiny','Tiny coder','Fast text generation','mit',1,256,'{"format":"gguf","source_created_at":"2026-03-01T00:00:00Z","source_updated_at":"2026-04-01T00:00:00Z","tags":["coding"]}'),
      ('unknown','Unknown weights','Small text encoder',null,0,0,'{}'),
      ('mlx','Apple model','Text generation','apache-2.0',1,2048,'{"library":"mlx","tags":["safetensors"],"source_updated_at":"not-a-date"}'),
      ('removed','Removed model','Removed','mit',1,64,'{}')
      ) v(name,title,summary,license,files,bytes,metadata) where p.clerk_user_id='catalog-discovery-test';
    update app.external_catalog_items set status='removed' where provider_repo_id='discovery/removed';
    insert into app.external_catalog_items(owner_profile_id,external_identity_id,kind,provider,provider_repo_id,provider_namespace,provider_slug,
      source_url,source_revision,title,summary,file_count,total_size_bytes,source_metadata)
      select p.id,(select id from app.external_identities where profile_id=p.id),'model','huggingface','discovery/hidden','discovery','hidden','https://huggingface.co/discovery/hidden',repeat('b',40),
      'Hidden model','Private owner',1,1,'{}' from app.profiles p where clerk_user_id='catalog-discovery-hidden';
    insert into app.external_catalog_items(owner_profile_id,is_curated,kind,provider,provider_repo_id,provider_namespace,provider_slug,
      source_url,source_revision,title,summary,license,file_count,total_size_bytes,source_metadata)
      select id,true,kind::repository_kind,'huggingface','discovery/'||kind,'discovery',kind,
        'https://huggingface.co/'||case when kind='dataset' then 'datasets/' else 'spaces/' end||'discovery/'||kind,
        repeat('c',40),'Discovery '||kind,'Robot language tools','mit',1,512,'{"tags":["format:parquet"],"task":"robotics"}'
      from app.profiles cross join (values('dataset'),('space')) v(kind) where clerk_user_id='catalog-discovery-test';
  `);
  const all = await search();
  assert.equal(all.total,108); // 105 reviewed + 3 active external, no private/removed/hidden-owner leakage.
  assert.equal(all.items.length,24);
  const seen = new Set();
  for(let offset=0;offset<108;offset+=24) for(const entry of (await search({},'all',24,offset)).items) {
    const id = entry.origin==='superii' ? entry.item.repository_id : entry.item.id;
    assert(!seen.has(id),'Pages must not overlap'); seen.add(id);
  }
  assert.equal(seen.size,108,'Pagination must include reviewed results beyond the old 100-candidate ceiling');
  assert.equal((await search({},'all',24,200)).total,108,'Empty pages preserve the total');
  assert.equal((await search({query:'coder coding'})).total,1,'Keywords can match across fields');
  assert.equal((await search({query:'%'})).total,0,'LIKE wildcards are literal input');
  assert.equal((await search({query:"' OR true --"})).total,0,'Query text is parameterized');
  assert.equal((await search({format:'safetensors'},'external')).total,1,'Source tags supply format evidence');
  assert.equal((await search({format:'parquet',query:'robot tools'},'external',24,0,'dataset')).total,1);
  assert.equal((await search({task:'robotics',cardDetails:'documented'},'external',24,0,'space')).total,1);
  assert.equal((await search({cardDetails:'incomplete'},'external')).total,1);
  assert.equal((await search({cardDetails:'documented'},'external')).total,2);
  assert.equal((await search({hardware:'apple-silicon'},'external')).total,2);
  assert.equal((await search({hardware:'nvidia'},'external')).total,0,'Storage format alone does not prove a CUDA implementation');
  assert.equal((await search({maxRamBytes:16384},'external')).total,0,'Download bytes are not RAM requirements');
  const unknown = await search({maxRamBytes:16384,includeUnknown:true},'external');
  assert.equal(unknown.total,3); assert(unknown.items.every(entry=>entry.item.requirements_unknown));
  assert.equal((await search({hardware:'cpu',includeUnknown:true})).total,107,'Explicit false is not treated as unknown');
  assert.equal((await search({updatedAfter:'2026-03-01'},'external')).total,1,'Import time does not satisfy a source update filter');
  assert.equal((await search({createdAfter:'2026-02-01'},'external')).total,1);
  const small = await search({sort:'size-asc'});
  assert.equal(small.items[0].origin,'external'); assert.equal(small.items[0].item.provider_repo_id,'discovery/tiny');
  assert.equal((await search({sort:'size-desc'},'external')).items.at(-1).item.provider_repo_id,'discovery/unknown','Unknown size sorts last in both directions');
  assert.equal((await search({sort:'created'})).items[0].item.provider_repo_id,'discovery/tiny');
  const api = await searchCatalog({__testActor:{actorKind:'public'}},'model',{sort:'size-asc'},10,100);
  assert.equal(api.state,'ok'); assert.equal(api.items.length,5); assert(api.items.every(item=>item.creator_handle==='catalog-discovery-test'));
  apply(`insert into app.external_catalog_items(owner_profile_id,kind,provider,provider_repo_id,provider_namespace,provider_slug,source_url,title,file_count,total_size_bytes,source_metadata)
    select id,'model','ollama','library/discovery-'||name,'library','discovery-'||name,'https://ollama.com/library/discovery-'||name,'Discovery Ollama '||name,1,bytes,
      jsonb_build_object('manifest',jsonb_build_object('layers',jsonb_build_array(jsonb_build_object('mediaType','application/vnd.ollama.image.'||layer))))
    from app.profiles cross join (values('license',16,'license'),('weights',4096,'model')) v(name,bytes,layer) where clerk_user_id='catalog-discovery-test';`);
  const ollamaSmall = await search({query:'Discovery Ollama',sort:'size-asc'});
  assert.equal(ollamaSmall.total,2);
  assert.equal(ollamaSmall.items[0].item.provider_slug,'discovery-weights','License-only listings sort as unknown, not tiny model downloads');
  assert.equal((await search({query:'Discovery Ollama',maxSizeBytes:1024})).total,0,'Missing model size cannot satisfy the download size filter');
  console.log('OK: discovery under signed public RLS; 108 mixed listings, complete pagination, literal/multiword search, format evidence, unknown memory, source dates and stable global ordering.');
} finally {
  await owner("delete from app.repositories where owner_handle='catalog-discovery-test' returning id");
  await owner("delete from app.profiles where clerk_user_id in ('catalog-discovery-test','catalog-discovery-hidden') returning id");
  await rm(bundle,{force:true});
}
