import runtimes from '../data/browser-runtime.json' with { type: 'json' };

type WasmBackend = {
  wasmPaths?: string | { wasm?: string | URL; mjs?: string | URL };
  wasmBinary?: ArrayBufferLike | Uint8Array;
};

const pending = new WeakMap<WasmBackend, Promise<void>>();

// Keep Transformers' browser-specific choice (including its older Safari
// fallback), but fetch only our own packaged copy of that exact ORT binary.
export function configureLocalBrowserWasm(backend: WasmBackend): Promise<void> {
  const existing = pending.get(backend);
  if (existing) return existing;
  const setup = loadLocalBrowserWasm(backend).catch((error) => {
    pending.delete(backend); // A failed connection can be retried.
    throw error;
  });
  pending.set(backend, setup);
  return setup;
}

async function loadLocalBrowserWasm(backend: WasmBackend): Promise<void> {
  const paths = backend.wasmPaths;
  const original = typeof paths === 'object' ? String(paths.wasm ?? '') : '';
  const name = original.split('/').pop() as keyof typeof runtimes;
  if (!Object.hasOwn(runtimes, name)) {
    throw new Error('The browser runtime does not match the reviewed local assets.');
  }
  const runtime = runtimes[name];
  const bytes = new Uint8Array(runtime.size);
  let offset = 0;
  for (const part of runtime.parts) {
    const response = await fetch(`/runtime-assets/wasm/${part.name}`, { redirect: 'error' });
    if (!response.ok) throw new Error('The local browser runtime could not be downloaded.');
    const data = new Uint8Array(await response.arrayBuffer());
    if (data.length !== part.size || offset + data.length > bytes.length) {
      throw new Error('The local browser runtime download was incomplete.');
    }
    bytes.set(data, offset);
    offset += data.length;
  }
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (offset !== runtime.size || hash !== runtime.sha256) {
    throw new Error('The local browser runtime failed its integrity check.');
  }
  // Set both only after verification. Keep the matching local Emscripten factory;
  // never fall back to the upstream CDN if an asset is missing or corrupt.
  backend.wasmPaths = { mjs: new URL(`/runtime-assets/wasm/${runtime.mjs}`, location.href).href };
  backend.wasmBinary = bytes;
}
