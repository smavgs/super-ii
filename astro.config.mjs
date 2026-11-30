// @ts-check
import cloudflare from '@astrojs/cloudflare';
import clerk from '@clerk/astro';
import { defineConfig } from 'astro/config';
import { createHash } from 'node:crypto';
import browserRuntimes from './src/data/browser-runtime.json' with { type: 'json' };

export default defineConfig({
  site: 'https://superii.site',
  output: 'server',
  trailingSlash: 'never',
  session: false,
  adapter: cloudflare({
    imageService: { build: 'compile', runtime: 'passthrough' },
    prerenderEnvironment: 'workerd',
  }),
  integrations: [clerk({ enableEnvSchema: false })],
  security: {
    // Equivalent form-origin enforcement runs first in src/middleware.ts so
    // signed RFC 8058 unsubscribe callbacks can reach their bounded handler.
    checkOrigin: false,
  },
  vite: {
    plugins: [{
      name: 'superii-local-browser-runtime',
      // ORT's embedded fallback contains new URL(...wasm, import.meta.url),
      // so Vite emits a redundant, oversized binary even though browser-ai
      // supplies verified wasmBinary and a matching factory. Keep the bounded
      // public assets; remove only byte-identical automatic fallback copies.
      generateBundle(_options, bundle) {
        const reviewed = new Set(Object.values(browserRuntimes).map((runtime) => runtime.sha256));
        for (const [name, asset] of Object.entries(bundle)) {
          if (asset.type !== 'asset' || !/ort-wasm[^/]*\.wasm$/.test(name)) continue;
          const hash = createHash('sha256').update(asset.source).digest('hex');
          if (!reviewed.has(hash)) throw new Error(`Unreviewed browser runtime emitted: ${name}`);
          delete bundle[name];
        }
      },
    }],
    build: {
      cssMinify: 'lightningcss',
    },
  },
});
