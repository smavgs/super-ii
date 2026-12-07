import type { LinkedWorkItem } from './linked-work';

export function catalogBytes(value: string | number | null | undefined): string {
  if (value == null || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) return '';
  const bytes = Number(value);
  if (bytes < 1024) return `${bytes} B`;
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 4);
  return `${(bytes / 1024 ** unit).toFixed(1)} ${['B','KiB','MiB','GiB','TiB'][unit]}`;
}

export function sourceDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(T|$)/.test(value)) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === value.slice(0,10)
    ? value.slice(0,10) : null;
}

export function linkedFacts(item: Pick<LinkedWorkItem, 'kind' | 'source_metadata' | 'file_count' | 'provider' | 'total_size_bytes'>) {
  const metadata = item.source_metadata;
  const tags = Array.isArray(metadata.tags) ? metadata.tags.filter((tag): tag is string => typeof tag === 'string').map(tag => tag.toLowerCase()) : [];
  const format = typeof metadata.format === 'string' && metadata.format.trim() ? metadata.format.trim().toLowerCase()
    : ['gguf','safetensors','onnx','parquet','csv','jsonl','arrow','hdf5']
      .filter(value => tags.includes(value) || tags.includes(`format:${value}`)).join(', ') || null;
  const library = typeof metadata.library === 'string' ? metadata.library.toLowerCase() : '';
  const mlx = ['mlx','mlx-lm','mlx-vlm'].includes(library);
  const manifest = metadata.manifest as { layers?: { mediaType?: string }[] } | undefined;
  // The Ollama download list can contain only license/template files. Those
  // bytes are not a model size; require a supported full weight layer.
  const hasModelSize = item.provider === 'huggingface' || item.provider === 'ollama'
    && Array.isArray(manifest?.layers)
    && manifest.layers.some(layer => layer?.mediaType === 'application/vnd.ollama.image.model');
  const guidance = item.kind === 'model' ? mlx
    ? 'Use an MLX runtime on Apple silicon. Keep the weights, configuration and tokenizer together; check the model architecture and memory requirements.'
    : format?.split(/,\s*/).includes('gguf')
      ? 'Use a GGUF runtime such as llama.cpp or LM Studio. Check architecture support, memory and any companion files before downloading.'
      : format?.split(/,\s*/).includes('safetensors')
        ? 'Safetensors stores weights; it does not identify a compatible runtime. Follow the publisher’s library and keep configuration and tokenizer files with the weights.'
        : 'Check the publisher’s runtime, supported architecture and required files. A file format alone does not confirm that this model will run on your computer.'
    : item.kind === 'dataset'
      ? 'Choose the files or splits you need. Keep the dataset schema and license; check whether images, audio or video are stored in separate files.'
      : 'Follow the publisher’s runtime and dependency instructions. Downloading source files does not install or launch the app.';
  return {
    format,
    size: hasModelSize && item.file_count > 0 ? catalogBytes(item.total_size_bytes) : '',
    created: sourceDate(metadata.source_created_at),
    updated: sourceDate(metadata.source_updated_at),
    checked: sourceDate(metadata.checked_at),
    candidate: item.kind === 'model' && (mlx || format?.split(/,\s*/).includes('gguf')),
    guidance,
  };
}
