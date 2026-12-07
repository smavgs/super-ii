import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(require.resolve('wrangler/package.json'))('miniflare');
const middleware = await readFile(new URL('../src/middleware.ts', import.meta.url), 'utf8');
// Exercise the actual streaming handlers in workerd, without bootstrapping
// Clerk, a database or the application's unrelated route handlers.
const textHandler = middleware.slice(middleware.indexOf('function textHandler('), middleware.indexOf('function pageRequest('));
const exclusions = middleware.slice(middleware.indexOf('  let excludedDepth = 0;'), middleware.indexOf("  rewriter = rewriter\n    .on('meta[name=\"description\"]"));
assert(textHandler.includes('translateTextChunk') && exclusions.includes('onEndTag'), 'Translation handlers must be included in the Worker test');
const html = '<body><p>Models</p><code data-no-translate>Models</code><p>Copy download command</p><pre data-no-translate><code data-no-translate>KEEP_COMMAND</code></pre><script data-no-translate>KEEP_SCRIPT</script><input data-no-translate><p>Source &amp; technical details</p></body>';
const { outputFiles } = await build({stdin:{resolveDir:process.cwd(),loader:'ts',contents:`
import {translateTextChunk} from './src/lib/i18n';
${textHandler}
export default {fetch(request){
  const locale=new URL(request.url).pathname.slice(1);
  let rewriter=new HTMLRewriter();
  ${exclusions}
  return rewriter.on('body',textHandler(locale,()=>excludedDepth>0)).transform(new Response(${JSON.stringify(html)}));
}};`},bundle:true,write:false,platform:'browser',format:'esm'});
const runtime = new Miniflare(convertV4MiniflareOptions({modules:true,script:outputFiles[0].text,compatibilityDate:'2026-08-27'}));
try {
  for (const [locale, title, copy, details] of [
    ['ru','Модели','Скопировать команду скачивания','Источник и технические сведения'],
    ['zh-CN','模型','复制下载命令','来源和技术信息'],
  ]) {
    const result = await (await runtime.dispatchFetch(`http://localhost/${locale}`)).text();
    for (const value of [title,copy,details]) assert(result.includes(`<p>${value}</p>`), `Translation must resume after excluded code: ${locale} ${value}`);
    assert(result.includes('<code data-no-translate>Models</code>'));
    assert(result.includes('<code data-no-translate>KEEP_COMMAND</code>'));
    assert(result.includes('<script data-no-translate>KEEP_SCRIPT</script>'));
  }
  console.log('OK: Worker translation resumes after overlapping, nested and void exclusions; commands and scripts remain untouched.');
} finally { await runtime.dispose(); }
