#!/usr/bin/env node
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'node_modules/onnxruntime-web/dist');
const target = resolve(root, 'public/runtime-assets/wasm');
const manifest = {};
const chunkSize = 16 * 1024 * 1024;
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });

const entries = await readdir(source, { withFileTypes: true });
const wasmFiles = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.wasm'));
if (!wasmFiles.length) {
  throw new Error('No local ONNX Runtime WASM files were found.');
}
for (const file of wasmFiles.sort((a, b) => a.name.localeCompare(b.name))) {
  const bytes = await readFile(resolve(source, file.name));
  const sha256 = digest(bytes);
  const parts = [];
  // Every deployed asset stays below Cloudflare's 25 MiB ceiling. The browser
  // reconstructs the original binary through ORT's supported wasmBinary API.
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const part = bytes.subarray(offset, offset + chunkSize);
    const name = `${sha256}-${parts.length}.wasm`;
    await writeFile(resolve(target, name), part);
    parts.push({ name, size: part.length });
  }
  const factory = await readFile(resolve(source, file.name.replace(/\.wasm$/, '.mjs')));
  const mjs = `${digest(factory)}.mjs`;
  await writeFile(resolve(target, mjs), factory);
  manifest[file.name] = { size: bytes.length, sha256, parts, mjs };
}
await writeFile(resolve(root, 'src/data/browser-runtime.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`OK: packaged ${wasmFiles.length} local browser inference runtimes in bounded, content-addressed assets`);
