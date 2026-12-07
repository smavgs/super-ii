import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { optionalBytes } from '../src/lib/explore-presentation.ts';
import { catalogBytes, linkedFacts, sourceDate } from '../src/lib/catalog-presentation.ts';
import { parseCatalogRestSearchParams } from '../src/lib/catalog-search.ts';

const external = {kind:'model',provider:'huggingface',file_count:0,total_size_bytes:'0',source_metadata:{tags:['safetensors']}};
assert.equal(linkedFacts(external).candidate,false,'Safetensors alone is not runtime evidence');
assert.equal(linkedFacts(external).size,'','Unknown source size is not a zero-byte download');
assert.equal(linkedFacts({...external,source_metadata:{format:'gguf, safetensors'}}).candidate,true);
assert.equal(linkedFacts({...external,kind:'dataset',source_metadata:{tags:['format:parquet']}}).format,'parquet');
assert.equal(linkedFacts({...external,source_metadata:{tags:'gguf'}}).format,null,'Malformed tags do not become evidence');
const ollamaFiles = {...external,provider:'ollama',file_count:1,total_size_bytes:'1024'};
assert.equal(linkedFacts({...ollamaFiles,source_metadata:{manifest:{layers:[{mediaType:'application/vnd.ollama.image.license'}]}}}).size,'','License-only files are not a model download size');
assert.equal(linkedFacts({...ollamaFiles,source_metadata:{manifest:{layers:[{mediaType:'application/vnd.ollama.image.model'}]}}}).size,'1.0 KiB');
assert.equal(sourceDate('2026-02-30'),null);
assert.equal(sourceDate('bad-date'),null);
assert.equal(sourceDate('2026-12-06T10:30:00Z'),'2026-12-06');
assert.equal(catalogBytes(1024 ** 3),'1.0 GiB');
assert.equal(catalogBytes(null),'');
const params = new URLSearchParams('kind=model&sort=size-asc&format=gguf&include_unknown=1&card_details=documented&created_after=2026-01-01');
const parsed = parseCatalogRestSearchParams(params);
assert.equal(parsed.success,true);
assert.equal(parsed.data.filters.includeUnknown,true);
params.set('include_unknown','true'); assert.equal(parseCatalogRestSearchParams(params).success,false);
params.set('include_unknown','0');params.set('created_after','2026-02-30');assert.equal(parseCatalogRestSearchParams(params).success,false);

// Empty GET fields must never become a zero-byte storage or memory constraint.
for (const value of [null, '', '  ', 'bad', '-1', 'Infinity', '1e100']) assert.equal(optionalBytes(value), undefined);
assert.equal(optionalBytes('0'), 0);
assert.equal(optionalBytes('1.25', 1024 ** 3), 1_342_177_280);
assert.equal(optionalBytes('8', 1024 ** 3), 8_589_934_592);
assert.equal(optionalBytes('1024'), 1024);
assert.equal(optionalBytes('0.1'), undefined);

// Browsers enforce HTML patterns with the v flag, unlike legacy JavaScript regexes.
const page = await readFile(new URL('../src/pages/collections/index.astro', import.meta.url), 'utf8');
const pattern = page.match(/<input name="slug"[^>]*pattern="([^"]+)"/)?.[1];
assert(pattern);
const address = new RegExp(`^(?:${pattern})$`, 'v');
for (const value of ['local-ai', 'my_collection.1', 'a']) assert(address.test(value));
for (const value of ['', '../private', '-start', 'end-', 'UPPER', 'two words']) assert(!address.test(value));
console.log('Explore checks passed: empty numeric filters, bounded byte values and browser address constraints.');
