import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import runtimes from '../src/data/browser-runtime.json' with { type: 'json' };
import { configureLocalBrowserWasm } from '../src/lib/browser-wasm.ts';

const assets = new URL('../public/runtime-assets/wasm/', import.meta.url);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
globalThis.location = { href: 'https://superii.test/use' };
let requests = 0;
globalThis.fetch = async (url, options) => {
  assert.equal(options.redirect, 'error');
  assert.match(url, /^\/runtime-assets\/wasm\/[a-f0-9]{64}-\d+\.wasm$/);
  requests++;
  return new Response(await readFile(new URL(url.split('/').pop(), assets)));
};
const localFetch = globalThis.fetch;
const expected = new Set();
for (const [name, entry] of Object.entries(runtimes)) {
  for (const part of entry.parts) expected.add(part.name);
  expected.add(entry.mjs);
  const source = await readFile(new URL(`../node_modules/onnxruntime-web/dist/${name}`, import.meta.url));
  const factory = await readFile(new URL(entry.mjs, assets));
  assert.equal(`${hash(factory)}.mjs`, entry.mjs);
  assert.deepEqual(factory, await readFile(new URL(`../node_modules/onnxruntime-web/dist/${name.replace('.wasm', '.mjs')}`, import.meta.url)));
  const backend = { wasmPaths: { wasm: `https://cdn.invalid/${name}` } };
  const before = requests;
  await Promise.all([configureLocalBrowserWasm(backend), configureLocalBrowserWasm(backend)]);
  assert.equal(requests - before, entry.parts.length, 'concurrent setup shares one download');
  assert.deepEqual(Buffer.from(backend.wasmBinary), source, 'packaged bytes equal the pinned upstream binary');
  assert.equal(hash(backend.wasmBinary), entry.sha256);
  assert.equal(backend.wasmPaths.mjs, `https://superii.test/runtime-assets/wasm/${entry.mjs}`);
  await WebAssembly.compile(backend.wasmBinary);
}
assert.deepEqual(new Set(await readdir(assets)), expected, 'no stale or unlisted assets');
for (const name of expected) assert.ok((await readFile(new URL(name, assets))).length <= 25 * 1024 * 1024);
const name = Object.keys(runtimes)[0];
for (const failure of ['missing', 'short', 'corrupt']) {
  const backend = { wasmPaths: { wasm: `https://cdn.invalid/${name}` } };
  globalThis.fetch = async (url, options) => {
    if (failure === 'missing') return new Response('', { status: 404 });
    const bytes = new Uint8Array(await (await localFetch(url, options)).arrayBuffer());
    if (failure === 'short') return new Response(bytes.subarray(1));
    bytes[0] ^= 1;
    return new Response(bytes);
  };
  await assert.rejects(configureLocalBrowserWasm(backend));
  assert.equal(backend.wasmBinary, undefined, 'bad downloads are never installed');
  globalThis.fetch = localFetch;
  await configureLocalBrowserWasm(backend); // Retry succeeds after connection recovery.
}
await assert.rejects(configureLocalBrowserWasm({ wasmPaths: { wasm: 'https://cdn.invalid/unknown.wasm' } }));
console.log('OK: all browser runtimes reconstruct and compile; size, integrity, local-only loading, concurrency and retry checks passed');
