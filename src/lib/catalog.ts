import type { NeonQueryFunction } from '@neondatabase/serverless';
import { searchDiscovery } from './catalog-discovery';

export type RepositoryKind = 'model' | 'dataset' | 'space';

export type CatalogFilters = {
  query?: string;
  task?: string;
  library?: string;
  license?: string;
  modality?: string;
  author?: string;
  maxSizeBytes?: number;
  updatedAfter?: string;
  hardware?: 'apple-silicon' | 'nvidia' | 'amd' | 'cpu' | 'browser' | 'llama-cpp';
  operatingSystem?: 'macos' | 'linux' | 'windows' | 'browser';
  maxRamBytes?: number;
  maxVramBytes?: number;
  format?: string;
  cardDetails?: 'documented' | 'incomplete';
  includeUnknown?: boolean;
  createdAfter?: string;
  sort?: 'relevance' | 'trending' | 'downloads' | 'likes' | 'updated' | 'created' | 'size-asc' | 'size-desc';
};

export type PublicRepository = {
  repository_id: string;
  revision_id: string;
  commit_sha: string | null;
  kind: RepositoryKind;
  owner_handle: string;
  creator_handle: string | null;
  creator_display_name: string | null;
  creator_avatar_url: string | null;
  owner_organization_handle: string | null;
  owner_organization_name: string | null;
  owner_organization_logo_url: string | null;
  slug: string;
  title: string;
  summary: string;
  license: string | null;
  task: string | null;
  library: string | null;
  modality: string | null;
  total_size_bytes: string;
  updated_at: string;
  created_at: string;
  discovery_format?: string | null;
  source_created_at?: string | null;
  source_updated_at?: string | null;
  requirements_unknown?: boolean;
  rank: number;
  downloads_count: number;
  likes_count: number;
  trend_score: number;
  architecture: string | null;
  quantization: string | null;
  tensor_format: string | null;
  minimum_ram_bytes: string | null;
  minimum_vram_bytes: string | null;
  compatibility_confidence: string | null;
  cpu_compatible: boolean | null;
  cuda_compatible: boolean | null;
  rocm_compatible: boolean | null;
  metal_compatible: boolean | null;
  mlx_compatible: boolean | null;
  llama_cpp_compatible: boolean | null;
  browser_compatible: boolean | null;
  tokenizer_available: boolean;
};

export type CatalogResult = {
  state: 'ok' | 'unconfigured' | 'error';
  items: PublicRepository[];
};

export async function searchCatalog(
  locals: App.Locals, kind: RepositoryKind, filters: CatalogFilters, limit = 24, offset = 0,
): Promise<CatalogResult> {
  const result = await searchDiscovery(locals, kind, filters, 'superii', limit, offset);
  return { state: result.state, items: result.items.flatMap(entry => entry.origin === 'superii' ? [entry.item] : []) };
}

export function repositoryPath(item: PublicRepository): string {
  const prefix = item.kind === 'model' ? 'models' : item.kind === 'dataset' ? 'datasets' : 'spaces';
  return `/${prefix}/${encodeURIComponent(item.owner_handle)}/${encodeURIComponent(item.slug)}`;
}

export function catalogDatabase(sql: NeonQueryFunction<false, false> | null) {
  return sql;
}
