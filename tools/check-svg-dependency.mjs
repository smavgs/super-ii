import assert from 'node:assert/strict';
import { parse, stringify } from 'css-what';
import { optimize } from 'svgo';

// The patched ESM parser must still work through SVGO's existing selector stack.
const result = optimize('<svg xmlns="http://www.w3.org/2000/svg"><style>.accent{fill:#f00}g>.accent:nth-child(2){stroke:#0f0}</style><g><path class="accent" d="M0 0h1v1z"/><path class="accent" d="M2 2h1v1z"/></g></svg>', {
  plugins: [{ name: 'inlineStyles', params: { onlyMatchedOnce: false } }, 'convertStyleToAttrs'],
});
const paths = [...result.data.matchAll(/<path\b([^>]*)/g)].map(match => match[1]);
assert.equal(paths.length, 2);
assert.match(paths[0], /fill="#f00"/);
assert.doesNotMatch(paths[0], /stroke=/);
assert.match(paths[1], /fill="#f00"/);
assert.match(paths[1], /stroke="#0f0"/);

assert.throws(() => parse('.scope }body{fill:red}x'));
assert.equal(stringify(parse('.icon\\{\\}')), '.icon\\{\\}');
const nested = ':not('.repeat(4000) + 'a' + ')'.repeat(4000);
try {
  assert.equal(stringify(parse(nested)), nested);
} catch (error) {
  // A deliberate input-depth limit is acceptable; exhausting the JS stack is not.
  assert.ok(error instanceof Error && !(error instanceof RangeError));
  assert.match(error.message, /depth|nest|limit/i);
}
console.log('OK: patched CSS parsing rejects rule injection and stack exhaustion; SVG selector styling is preserved.');
