import type { CatalogFilters, PublicRepository, RepositoryKind } from './catalog';
import type { LinkedWorkItem } from './linked-work';
import { sqlClient } from './db';

export type DiscoveryEntry =
  | { origin: 'superii'; item: PublicRepository }
  | { origin: 'external'; item: LinkedWorkItem };
export type DiscoveryResult = {
  state: 'ok' | 'unconfigured' | 'error';
  items: DiscoveryEntry[];
  total: number;
};

const text = (value: string | undefined, max = 120) => value?.trim().slice(0, max) || '';
const bytes = (value: number | undefined) => Number.isSafeInteger(value) && value! >= 0 ? value! : null;
const date = (value: string | undefined) => value && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value) ? value : '';

/** All sources are filtered and ordered before pagination. No upstream requests. */
export async function searchDiscovery(
  locals: App.Locals, kind: RepositoryKind, filters: CatalogFilters,
  origin: 'all' | 'superii' | 'external' = 'all', limit = 24, offset = 0,
): Promise<DiscoveryResult> {
  const sql = sqlClient(locals);
  if (!sql) return { state: 'unconfigured', items: [], total: 0 };
  const size = Number.isSafeInteger(limit) ? Math.min(Math.max(limit, 1), 50) : 24;
  const start = Number.isSafeInteger(offset) ? Math.min(Math.max(offset, 0), 10000) : 0;
  const query = text(filters.query, 300);
  const sort = ['relevance','trending','downloads','likes','updated','created','size-asc','size-desc'].includes(filters.sort ?? '')
    ? filters.sort! : query ? 'relevance' : 'trending';
  try {
    const rows = await sql.query(discoveryQuery, [kind, origin, query, text(filters.task), text(filters.library),
      text(filters.license), text(filters.modality), text(filters.author), bytes(filters.maxSizeBytes),
      date(filters.updatedAfter), text(filters.hardware), text(filters.operatingSystem), bytes(filters.maxRamBytes),
      bytes(filters.maxVramBytes), sort, size, start, text(filters.format), text(filters.cardDetails),
      filters.includeUnknown === true, date(filters.createdAfter)]);
    const result = rows[0] as { items: DiscoveryEntry[]; total: string };
    return { state: 'ok', items: result.items, total: Number(result.total) };
  } catch {
    return { state: 'error', items: [], total: 0 };
  }
}

// Only public, published repositories and active listings owned by public profiles
// enter this query. The existing signed web database context and RLS still apply.
// Unknown source dates stay NULL; importing a listing is not a model release.
const discoveryQuery = String.raw`
with native as (
  select repository.id as repository_id, repository.latest_revision_id as revision_id,
    latest_revision.commit_sha, repository.kind, repository.owner_handle, repository.slug,
    repository.title, repository.summary, repository.license, repository.task, repository.library,
    repository.modality, repository.total_size_bytes::text, repository.created_at, repository.updated_at,
    creator.handle as creator_handle, creator.display_name as creator_display_name,
    creator.avatar_url as creator_avatar_url, owner_organization.handle as owner_organization_handle,
    coalesce(owner_organization.full_name, owner_organization.name) as owner_organization_name,
    owner_organization.logo_url as owner_organization_logo_url,
    (select count(*) from app.repository_downloads d where d.repository_id=repository.id)::integer as downloads_count,
    (select count(*) from app.likes l where l.repository_id=repository.id)::integer as likes_count,
    (10 * (select count(*) from app.repository_downloads d where d.repository_id=repository.id and d.created_at>=now()-interval '7 days')
      + 5 * (select count(*) from app.likes l where l.repository_id=repository.id and l.created_at>=now()-interval '7 days')
      + (select count(*) from app.activity_events a where a.repository_id=repository.id and a.occurred_at>=now()-interval '7 days'))::integer as trend_score,
    compatibility.architecture, compatibility.quantization, compatibility.tensor_format,
    compatibility.minimum_ram_bytes::text, compatibility.minimum_vram_bytes::text,
    compatibility.confidence as compatibility_confidence, compatibility.cpu_compatible,
    compatibility.cuda_compatible, compatibility.rocm_compatible, compatibility.metal_compatible,
    compatibility.mlx_compatible, compatibility.llama_cpp_compatible, compatibility.browser_compatible,
    (coalesce((select analysis.status='passed' and analysis.result->>'verified'='true'
      and coalesce(analysis.result->>'applicable','true')='true'
      from app.repository_revision_analyses analysis where analysis.revision_id=repository.latest_revision_id
      and analysis.analysis_type='tokenizer' limit 1),false)
      or (not exists(select 1 from app.repository_revision_analyses analysis
        where analysis.revision_id=repository.latest_revision_id and analysis.analysis_type='tokenizer')
        and exists(select 1 from app.repository_files file where file.revision_id=repository.latest_revision_id
          and (lower(file.path) like '%.gguf'
            or lower(file.path) ~ '(^|/)(tokenizer\.json|tokenizer\.model|spiece\.model|sentencepiece\.bpe\.model|vocab\.txt|vocab\.json)$')))) as tokenizer_available
  from app.repositories repository
  join app.repository_revisions latest_revision on latest_revision.id=repository.latest_revision_id
  left join app.profiles creator on creator.id=repository.owner_profile_id and creator.is_public
  left join app.organizations owner_organization on owner_organization.id=repository.owner_organization_id and owner_organization.is_public
  left join app.repository_compatibility compatibility on compatibility.revision_id=repository.latest_revision_id
  where $2 in ('all','superii') and repository.kind=$1::repository_kind
    and repository.visibility='public' and repository.status='published'
), external as (
  select item.id,item.is_curated,item.kind,item.provider,item.provider_repo_id,item.provider_namespace,
    item.provider_slug,item.source_url,item.source_revision,item.title,item.summary,item.license,
    item.file_count,item.total_size_bytes::text,item.provider_downloads::text,item.provider_likes::text,
    item.source_metadata,item.created_at,item.updated_at,
    coalesce(profile.handle,organization.handle) as owner_handle,
    coalesce(profile.display_name,organization.full_name,organization.name) as owner_display_name,
    coalesce(profile.avatar_url,organization.logo_url) as owner_avatar_url,
    case when item.owner_profile_id is not null then 'person' else 'organization' end as owner_type
  from app.external_catalog_items item
  left join app.profiles profile on profile.id=item.owner_profile_id and profile.is_public
  left join app.organizations organization on organization.id=item.owner_organization_id and organization.is_public
  where $2 in ('all','external') and item.kind=$1::repository_kind and item.status='active'
    and ((item.owner_profile_id is not null and profile.id is not null)
      or (item.owner_organization_id is not null and organization.id is not null))
), combined as (
  select repository_id as id,'superii'::text as origin,to_jsonb(n) as item,
    title,summary,owner_handle||'/'||slug as identifier,task,library,license,modality,owner_handle as author,
    tensor_format as format, ''::text as tags, total_size_bytes::bigint as size_bytes,
    to_char(created_at at time zone 'UTC','YYYY-MM-DD') as created,
    to_char(updated_at at time zone 'UTC','YYYY-MM-DD') as updated,
    downloads_count::bigint as downloads,likes_count::bigint as likes,trend_score::bigint as trend,
    cpu_compatible as cpu,cuda_compatible as cuda,rocm_compatible as rocm,
    (metal_compatible or mlx_compatible) as apple,llama_cpp_compatible as llama,browser_compatible as browser,
    (metal_compatible or mlx_compatible or cpu_compatible) as macos,
    (cpu_compatible or cuda_compatible or rocm_compatible) as linux,
    (cpu_compatible or cuda_compatible) as windows,
    minimum_ram_bytes::bigint as ram,minimum_vram_bytes::bigint as vram
  from native n
  union all
  select id,'external',to_jsonb(e),title,summary,provider_repo_id,
    source_metadata->>'task',coalesce(nullif(source_metadata->>'library',''),source_metadata->>'sdk'),license,
    concat_ws(' ',source_metadata->>'modality',source_metadata->'tags'),concat_ws(' ',provider_namespace,owner_handle),
    coalesce(nullif(btrim(source_metadata->>'format'),''),
      (select string_agg(distinct lower(replace(tag,'format:','')),', ')
        from jsonb_array_elements_text(case when jsonb_typeof(source_metadata->'tags')='array' then source_metadata->'tags' else '[]'::jsonb end) tag
        where lower(replace(tag,'format:','')) in ('gguf','safetensors','onnx','parquet','csv','jsonl','arrow','hdf5'))),
    concat_ws(' ',source_metadata->'tags',source_metadata->'capabilities',source_metadata->>'quantization'),
    case when file_count>0 and (provider='huggingface' or (provider='ollama'
      and source_metadata->'manifest'->'layers' @> '[{"mediaType":"application/vnd.ollama.image.model"}]'::jsonb))
      then total_size_bytes::bigint end,
    case when source_metadata->>'source_created_at' ~ '^\d{4}-\d{2}-\d{2}T' then left(source_metadata->>'source_created_at',10) end,
    case when source_metadata->>'source_updated_at' ~ '^\d{4}-\d{2}-\d{2}T' then left(source_metadata->>'source_updated_at',10) end,
    provider_downloads::bigint,provider_likes::bigint,null::bigint,
    null::boolean,null::boolean,null::boolean,null::boolean,null::boolean,null::boolean,
    null::boolean,null::boolean,null::boolean,null::bigint,null::bigint
  from external e
), evidence as (
  select *,
    -- Format indicates a runtime candidate, never a tested architecture or RAM guarantee.
    case when origin='external' and $1='model' and lower(format) ~ '(^|, *)gguf(,|$)' then true else cpu end as cpu_match,
    case when origin='external' and $1='model' and (lower(format) ~ '(^|, *)gguf(,|$)' or lower(library) in ('mlx','mlx-lm','mlx-vlm')) then true else apple end as apple_match,
    case when origin='external' and $1='model' and lower(format) ~ '(^|, *)gguf(,|$)' then true else llama end as llama_match,
    case when origin='external' and $1='model' and (lower(format) ~ '(^|, *)gguf(,|$)' or lower(library) in ('mlx','mlx-lm','mlx-vlm')) then true else macos end as macos_match,
    case when origin='external' and $1='model' and lower(format) ~ '(^|, *)gguf(,|$)' then true else linux end as linux_match,
    case when origin='external' and $1='model' and lower(format) ~ '(^|, *)gguf(,|$)' then true else windows end as windows_match,
    lower(concat_ws(' ',title,summary,identifier,task,library,license,modality,format,tags)) as searchable,
    (nullif(btrim(summary),'') is not null and nullif(btrim(license),'') is not null) as documented
  from combined
), matched as (
  select *,
    case $11 when 'cpu' then cpu_match when 'apple-silicon' then apple_match when 'llama-cpp' then llama_match
      when 'nvidia' then cuda when 'amd' then rocm when 'browser' then browser end as hardware_match,
    case $12 when 'macos' then macos_match when 'linux' then linux_match when 'windows' then windows_match
      when 'browser' then browser end as os_match,
    case when $3='' then 0 else ts_rank_cd(to_tsvector('simple',searchable),websearch_to_tsquery('simple',$3))
      + case when lower(identifier)=lower($3) then 2 when strpos(lower(title),lower($3))>0 then 1 else 0 end end as rank
  from evidence
  where ($3='' or to_tsvector('simple',searchable) @@ websearch_to_tsquery('simple',$3)
    or not exists(select 1 from regexp_split_to_table(lower($3),'\s+') term where strpos(searchable,term)=0))
    and ($4='' or strpos(lower(coalesce(task,'')),lower($4))>0)
    and ($5='' or strpos(lower(coalesce(library,'')),lower($5))>0)
    and ($6='' or strpos(lower(coalesce(license,'')),lower($6))>0)
    and ($7='' or strpos(lower(coalesce(modality,'')),lower($7))>0)
    and ($8='' or strpos(lower(author),lower($8))>0)
    and ($9::bigint is null or size_bytes <= $9)
    and ($10='' or updated >= $10)
    and ($18='' or strpos(lower(coalesce(format,'')),lower($18))>0)
    and ($19='' or ($19='documented' and documented) or ($19='incomplete' and not documented))
    and ($21='' or created >= $21)
), filtered as (
  select *, (($11<>'' and hardware_match is null) or ($12<>'' and os_match is null)
    or ($13::bigint is not null and ram is null) or ($14::bigint is not null and vram is null)) as requirements_unknown
  from matched
  where ($11='' or hardware_match or ($20::boolean and hardware_match is null))
    and ($12='' or os_match or ($20::boolean and os_match is null))
    and ($13::bigint is null or ram <= $13 or ($20::boolean and ram is null))
    and ($14::bigint is null or vram <= $14 or ($20::boolean and vram is null))
), paged as (
  select origin, item || jsonb_build_object('rank',rank,'discovery_format',format,
    'source_created_at',created,'source_updated_at',updated,'requirements_unknown',requirements_unknown) as item
  from filtered
  order by
    case when $15='relevance' then rank end desc nulls last,
    case when $15='trending' then trend end desc nulls last,
    case when $15='downloads' then downloads end desc nulls last,
    case when $15='likes' then likes end desc nulls last,
    case when $15='created' then created end desc nulls last,
    case when $15='size-asc' then size_bytes end asc nulls last,
    case when $15='size-desc' then size_bytes end desc nulls last,
    updated desc nulls last, origin, id
  limit $16 offset $17
)
select coalesce((select jsonb_agg(p) from paged p),'[]'::jsonb) as items,
  (select count(*)::text from filtered) as total
`;
