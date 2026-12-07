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
- Browser and release verification: pending completion below.

## Existing release prerequisite refreshed

The ComfyUI documentation review had expired on December 5. Rechecked the [official model-directory guide](https://docs.comfy.org/basic-concepts/models) and pinned Comfy CLI v1.5.3 [command definitions](https://github.com/Comfy-Org/comfy-cli/blob/v1.5.3/comfy_cli/cmdline.py) and [model download implementation](https://github.com/Comfy-Org/comfy-cli/blob/v1.5.3/comfy_cli/command/models/models.py). The latest main branch independently refreshed this same review; its record is retained unchanged. No model execution or runtime upgrade is claimed.
