# Catalogue discovery — first feedback batch

The existing Models, Datasets and Apps pages now share one database search, sort and pagination path. The search form, expandable Filters panel, card styling and canonical local detail pages remain in place.

- Search matches words across titles, descriptions, source identifiers and metadata. Query text remains parameterized; literal `%` does not act as a wildcard.
- Reviewed and external listings are ordered together before a 24-result page is selected. The reviewed-only REST/MCP/A2A contract remains reviewed-only. The old 100-candidate truncation no longer hides later matches.
- New controls: file format, description/license availability, creation date, size sorting and optional inclusion of unknown hardware/memory requirements. API schemas and OpenAPI describe the same additions.
- External format/library evidence can suggest CPU, Apple silicon or llama.cpp runtime candidates. This is explicitly labelled as untested. File size is never converted into a memory requirement. Missing values remain unknown, and explicit incompatibility is still excluded.
- Source creation/update dates are separate from import and check dates. Unknown dates and sizes sort last. Existing listings without source metadata remain unknown; this release does not invent or backfill their facts.
- Cards show readable sizes and expandable source facts. Existing Hugging Face “Use locally” includes format-specific guidance and a copy button for the immutable download command. New interface text is translated into Russian and Simplified Chinese.
- Existing provider attribution, gated-source rules, download routes, private access and signed database roles remain unchanged.

## Validation

- `npm run check`: 0 errors, 0 warnings (existing informational hints remain).
- `npm run db:check`: no catalogue migration added. The latest communications migrations are included from main.
- `npm run db:test`: complete PostgreSQL 17 suite passed, including the new signed-role discovery flow.
- Discovery fixture: 105 public reviewed models, three active external models, a private model, hidden-owner/removed listings, and dataset/app entries. Checks cover all pages without overlaps, counts, sorting, metadata filters, keyword matching, unknown requirements and access exclusion.
- `npm run build`: full validation and production build passed; built security checks and secret scan passed. This Intel host's Node 24.14.1 required its existing experimental Wasm exception-reference flag for the upstream runtime compilation check; no dependency or runtime asset was changed.
- Browser preview: Chrome desktop and 390 × 844 CSS-pixel phone viewport; public catalogue totals were 268 models, 101 datasets and 100 apps. No horizontal overflow in the tested model and dataset views.
- Verified multiword search, GGUF filtering, global size ordering, page 1 → 2 without duplicate cards, retained filter URLs, and the results anchor. An 8 GiB memory filter excluded unknown estimates unless explicitly included.
- Hugging Face dataset and app cards opened their internal Super ii detail pages. The dataset download-command button copied its exact pinned revision; the Russian success message was verified. New filter controls and source guidance rendered in English, Russian and Simplified Chinese. This was a responsive browser check, not a physical iPhone test.
- Fixed an existing streaming-localization bug found in this review: code elements with `data-no-translate` matched two exclusion handlers but only one end-tag callback survived. One combined selector now restores translation after the snippet. A real workerd regression check covers Russian/Chinese text, overlapping/nested exclusions, void elements and unchanged code/script payloads.
- Ollama listings containing only supporting files no longer advertise those bytes as the model size or satisfy a small-model size filter. The signed-role fixture covers both supporting-only and complete model entries.
- Production release and live checks follow after the final CI gates.

## Existing release prerequisite refreshed

The ComfyUI documentation review had expired on December 5. Rechecked the [official model-directory guide](https://docs.comfy.org/basic-concepts/models) and pinned Comfy CLI v1.5.3 [command definitions](https://github.com/Comfy-Org/comfy-cli/blob/v1.5.3/comfy_cli/cmdline.py) and [model download implementation](https://github.com/Comfy-Org/comfy-cli/blob/v1.5.3/comfy_cli/command/models/models.py). The latest main branch independently refreshed this same review; its record is retained unchanged. No model execution or runtime upgrade is claimed.

The final RustSec gate reported newly published [RUSTSEC-2026-0649](https://github.com/RustSec/advisory-db/blob/main/crates/serde_json/RUSTSEC-2026-0649.md) and [RUSTSEC-2026-0650](https://github.com/RustSec/advisory-db/blob/main/crates/serde_json/RUSTSEC-2026-0650.md) in the existing `serde_json` 1.0.154 dependency. The exact pin and Cargo lock now use the advised patched version 1.0.157; no other Cargo dependency changed. Rust build, tests, lint and the security gate must pass before release.
