import type { NeonQueryFunction } from '@neondatabase/serverless';
import type { CatalogFilters, RepositoryKind } from './catalog';
import { searchDiscovery } from './catalog-discovery';

export type LinkedWorkItem = {
  id: string;
  is_curated: boolean;
  kind: RepositoryKind;
  provider: 'huggingface' | 'google-drive' | 'ollama';
  provider_repo_id: string;
  provider_namespace: string;
  provider_slug: string;
  source_url: string;
  source_revision: string | null;
  title: string;
  summary: string;
  license: string | null;
  file_count: number;
  total_size_bytes: string;
  provider_downloads: string | null;
  provider_likes: string | null;
  source_metadata: Record<string, unknown>;
  owner_handle: string;
  owner_display_name: string;
  owner_avatar_url: string | null;
  owner_type: 'person' | 'organization';
  updated_at: string;
  created_at?: string;
  discovery_format?: string | null;
  source_created_at?: string | null;
  source_updated_at?: string | null;
  requirements_unknown?: boolean;
};

export type LinkedWorkResult = {
  state: 'ok' | 'unconfigured' | 'error';
  items: LinkedWorkItem[];
};

export async function searchLinkedWork(
  locals: App.Locals, kind: RepositoryKind, filters: CatalogFilters, limit = 24, offset = 0,
): Promise<LinkedWorkResult> {
  const result = await searchDiscovery(locals, kind, filters, 'external', limit, offset);
  return { state: result.state, items: result.items.flatMap(entry => entry.origin === 'external' ? [entry.item] : []) };
}

export async function listOwnerLinkedWork(
  sql: NeonQueryFunction<false, false>,
  ownerType: 'person' | 'organization',
  ownerId: string,
  limit = 100,
  options: { provider?: 'ollama' | 'curated' | 'other'; query?: string; offset?: number; kind?: string } = {},
): Promise<LinkedWorkItem[]> {
  const rows = await sql.query(
    `select item.id, item.is_curated, item.kind, item.provider, item.provider_repo_id,
            item.provider_namespace, item.provider_slug, item.source_url,
            item.source_revision, item.title, item.summary, item.license,
            item.file_count, item.total_size_bytes, item.provider_downloads,
            item.provider_likes, item.source_metadata,
            coalesce(profile.handle, organization.handle) as owner_handle,
            coalesce(profile.display_name, organization.full_name, organization.name) as owner_display_name,
            coalesce(profile.avatar_url, organization.logo_url) as owner_avatar_url,
            case when item.owner_profile_id is not null then 'person' else 'organization' end as owner_type,
            item.updated_at
     from app.external_catalog_items item
     left join app.profiles profile on profile.id = item.owner_profile_id
     left join app.organizations organization on organization.id = item.owner_organization_id
     where item.status = 'active'
       and (($1 = 'person' and item.owner_profile_id = $2::uuid)
         or ($1 = 'organization' and item.owner_organization_id = $2::uuid))
       and ($4 = '' or ($4 = 'ollama' and item.provider = 'ollama') or ($4 = 'curated' and (item.provider = 'ollama' or item.is_curated)) or ($4 = 'other' and item.provider <> 'ollama' and not item.is_curated))
       and ($7 = '' or item.kind::text = $7)
       and ($5 = '' or strpos(lower(concat_ws(' ', item.title,item.summary,item.provider_slug)),lower($5)) > 0)
     order by item.updated_at desc,
       case when item.is_curated and item.source_metadata->>'source_rank' ~ '^[0-9]{1,6}$' then (item.source_metadata->>'source_rank')::integer end, item.title, item.id limit $3 offset $6`,
    [ownerType, ownerId, Math.min(Math.max(limit, 1), 100), options.provider ?? '',
      (options.query ?? '').trim().slice(0,200), Number.isSafeInteger(options.offset) ? Math.min(Math.max(options.offset!,0),10000) : 0, ['model','dataset','space'].includes(options.kind ?? '') ? options.kind : ''],
  );
  return rows as LinkedWorkItem[];
}

export function linkedWorkKindPath(kind: RepositoryKind): string {
  return kind === 'model' ? '/models' : kind === 'dataset' ? '/datasets' : '/spaces';
}
