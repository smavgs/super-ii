# Sii Motor website integration verification

The original December 11–12 checks used isolated tests. The December 13 section records the separate public release.

## Public release check on December 13

The production deployment of `19223e8` from PR #206 followed successful main checks and migration 0058. Row security is enabled on all three new tables. Profile and repository counts were unchanged across the migration.

- Both supplied archives passed full SHA-256 and pinned Ed25519 verification. The signed engine passed a complete private storage readback. A separate public download from the [release manifest](https://superii.site/motor/manifest.json) matched all 606,481 bytes by digest and passed Ed25519 verification. HEAD returned the expected metadata. Valid and out-of-bounds ranges returned 206 and 416 respectively.
- The served shell installer matched the reviewed file and passed shell syntax validation. Models, Skills, the Skills catalog, runtime and connector registries, discovery text, benchmark feed and the homepage responded successfully. A browser search for Sii Motor opened its official skill. The Models dialog fit a 390-pixel viewport.
- Public MCP listed the three read tools and excluded the conversion tool. Model discovery returned an empty list. Setup correctly declined the unpublished model. The unavailable model URL returned 404. Unauthenticated conversion and history requests returned 401.
- In an isolated M1 Pro run with the supplied package, loopback health, authorization, model discovery, synchronous and streaming chat, Responses and Messages passed. This run used a 4,096-token context. It does not independently reproduce the publisher's benchmarks or establish harness compatibility.
- A separate offline installation test used real signed archive bytes and the supplied manifest in a temporary home with `--no-service`. The first run exposed a case-sensitive OpenSSL provider check. After accepting the exact Ed25519 algorithm name regardless of case, both signatures, local code signing, all four installed model digests and Claude wrapper syntax passed. The test removed the temporary installation without starting a service or launching a harness. Live dry runs for Claude Code, Cline and Osaurus correctly stopped at the unpublished model check.

## Automated checks

| Check | Evidence |
| --- | --- |
| Astro typecheck | 701 files; zero errors and warnings; 19 existing hints after the December 12 dependency follow-up |
| Full build | Validation, Astro server/client build, built-security checks and release-file scan passed |
| Migration validation | 58 migrations; 154 tables and one view; additive migration is exercised twice in PostgreSQL tests |
| PostgreSQL integration | Full PostgreSQL 17 suite passed on December 11, including migration reruns, restricted-role Motor flows and existing product suites |
| Motor contracts | Published manifest and benchmark schemas, compatible engine/model selection, signature rejection, shared official setup prompt and OpenAPI path patterns |
| Installer | Shell/Python syntax; three no-write hero previews; pinned-key and missing-signature refusal; archive traversal/link/special-file rejection; unrelated-listener refusal |
| Public repository boundary | Changed files are text; no local user paths, private signing keys, private tunnel URLs or real credential patterns found |

The database checks exercise real restricted PostgreSQL roles and signed request contexts. Their storage and converter responses are explicit isolated fixtures, not release archives or production conversions. They cover authentication, public/private plan gates, paid Team seats, concurrent reservations, idempotency, upstream failure, certified-source reuse, exact-source derived versions, HEAD/Range, wrong object metadata, HMAC authentication, completion ownership, withdrawn revisions and replayed events. Public downloads must also reject private or unpublished repositories and revisions, including requests from their signed-in owners. Public and Work MCP handlers are included.

## Dependency follow-up — December 12

The initial GitHub run stopped at existing dependency gates: Serde 1.0.229 was yanked, and the existing SVG dependency chain included the affected CSS parser. The lockfiles now use Serde/serde_core/serde_derive 1.0.230 and css-what 8.1.0. No framework downgrade or audit suppression is used. See the [CSS parser security release](https://github.com/fb55/css-what/releases/tag/v8.1.0).

`npm audit --omit=dev` reports zero vulnerabilities. The full website build and typecheck pass after the update. The added SVG regression checks exercise actual selector-to-style application, escaped names, rejection of rule delimiters and deeply nested parsing/serialization. Rust's locked tests pass all 21 cases with the updated Serde release, and Clippy passes with warnings denied. GitHub checks remain separate from these local results.

The next CI audit exposed the unpatched upstream `orjson` dependency in Gradio and LangSmith. The three affected locks now use `meteorjson[orjson]==3.13.0` with upstream `orjson` excluded, following the [maintainer's migration guidance](https://github.com/trailofbits/meteorjson#migrating-from-orjson). No unrelated package versions changed. All six lock consistency checks pass; OSV scanned 239 package/version pairs with zero uncompensated advisories and no new exceptions. The existing documented Accelerate exception remains unchanged.

Fresh frozen Gradio and generated-project environments pass `tools/check_json_dependency.py`: original distribution absent, dependency imports bound to the replacement, distinct-key regression, NumPy and multilingual serialization, real ASGI configuration response and LangChain invocation. The local generated-project smoke environment excludes Torch and FAISS installation; the GitHub CPU recipe job exercises the full model fixtures separately. The full website validation and build pass again after the lock changes. This compatibility fork is temporary; its stated support window ends May 31, 2027, as recorded in `docs/operations/DEPENDENCY-OVERRIDES.md`.

## Browser checks

The actual website components were inspected at 320px and 390px mobile widths and a 1280px desktop width in English, Russian and Simplified Chinese. The bounded dialogs, tabs, benchmark bars, anonymous conversion state and close/focus behavior fit without horizontal page overflow. This is browser viewport testing, not a physical iPhone test.

A separate localhost-only metadata fixture exercised enabled controls without publishing or serving model archives. Switching harnesses changed the visible model-bound command. Play opened the Code tab with Claude Code, Cline, Osaurus, Codex and Cursor. Selecting Cline immediately expanded the complete prompt, including the preview command, pinned signature checks and subsequent installation step. At 390 × 844, the expanded launcher stayed within the viewport (left 12, right 378, top 108, bottom 736). The Copy confirmation appeared, but the automation clipboard bridge did not independently expose its copied text. No external coding tool was launched, and no installation command was executed.

## Release boundaries still open

- Require full storage readback and independent native publication review before activating any model.
- Resolve the native `.bin` publication gate with a narrowly scoped verified package inspector and approved provenance, license, notice and tokenizer evidence. Ordinary `.bin` model uploads remain rejected.
- Configure and test the external converter against the documented submission and authenticated callback contract. No service URL or secret is committed.
- Verify public installation and actual harness behavior on Apple Silicon. Claude uses an isolated wrapper. The other supplied profiles currently require explicit configuration.
- Add authenticated acquisition for private packages before claiming private local installation. The current installer consumes the public catalog.
- Background update notifications and automatic installation inside the opaque engine are outside the website implementation. The catalog exposes metadata for a compatible client to consume.

See [the release and conversion contract](../docs/architecture/sii-motor.md). Public engine distribution alone does not establish general availability of model setup or conversion.

## LFM3 publication on December 13

The second rollout supersedes the initial empty model catalog. The production publication service approved ten files under @smavgs and recorded all thirty required file inspections. The final tokenizer pack passed encode, decode, Unicode and special token checks for that revision. The publisher confirmed licensed redistribution and the use of the original Liquid AI weights. The source record identifies the immutable input by SHA-256. The historical build commit was not recorded.

The Apple Silicon installer verified the exact signed release in an isolated installation and delivered the license and change notice. The public release feed listed one certified model. Live installer previews passed for Claude Code, Cline and Osaurus. No external conversion service has been connected.
