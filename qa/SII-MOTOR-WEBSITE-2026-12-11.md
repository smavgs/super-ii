# Sii Motor website integration verification

Scope: website integration and isolated tests. No production migration, artifact upload, converter activation, native model publication or engine installation has been performed.

## Automated checks

| Check | Evidence |
| --- | --- |
| Astro typecheck | 700 files; zero errors and warnings; 19 existing hints |
| Full build | Validation, Astro server/client build, built-security checks and release-file scan passed |
| Migration validation | 58 migrations; 154 tables and one view; additive migration is exercised twice in PostgreSQL tests |
| PostgreSQL integration | Full PostgreSQL 17 suite passed on December 11, including migration reruns, restricted-role Motor flows and existing product suites |
| Motor contracts | Published manifest and benchmark schemas, compatible engine/model selection, signature rejection, shared official setup prompt and OpenAPI path patterns |
| Installer | Shell/Python syntax; three no-write hero previews; pinned-key and missing-signature refusal; archive traversal/link/special-file rejection; unrelated-listener refusal |
| Public repository boundary | Changed files are text; no local user paths, private signing keys, private tunnel URLs or real credential patterns found |

The database checks exercise real restricted PostgreSQL roles and signed request contexts. Their storage and converter responses are explicit isolated fixtures, not release archives or production conversions. They cover authentication, public/private plan gates, paid Team seats, concurrent reservations, idempotency, upstream failure, certified-source reuse, exact-source derived versions, HEAD/Range, wrong object metadata, HMAC authentication, completion ownership, withdrawn revisions and replayed events. Public downloads must also reject private or unpublished repositories and revisions, including requests from their signed-in owners. Public and Work MCP handlers are included.

## Browser checks

The actual website components were inspected at 320px and 390px mobile widths and a 1280px desktop width in English, Russian and Simplified Chinese. The bounded dialogs, tabs, benchmark bars, anonymous conversion state and close/focus behavior fit without horizontal page overflow. This is browser viewport testing, not a physical iPhone test.

A separate localhost-only metadata fixture exercised enabled controls without publishing or serving model archives. Switching harnesses changed the visible model-bound command. Play opened the Code tab with Claude Code, Cline, Osaurus, Codex and Cursor. Selecting Cline immediately expanded the complete prompt, including the preview command, pinned signature checks and subsequent installation step. At 390 × 844, the expanded launcher stayed within the viewport (left 12, right 378, top 108, bottom 736). The Copy confirmation appeared, but the automation clipboard bridge did not independently expose its copied text. No external coding tool was launched, and no installation command was executed.

## Release boundaries still open

- Receive the explicitly permitted signed engine/model archives and verify every byte, both signatures and R2 readback before activating rows. Verification of the supplied hash/signature pairs alone does not verify the archive bytes.
- Resolve the native `.bin` publication gate with a narrowly scoped verified package inspector and approved provenance, license, notice and tokenizer evidence. Ordinary `.bin` model uploads remain rejected.
- Configure and test the external converter against the documented submission and authenticated callback contract. No service URL or secret is committed.
- Verify installation and real inference/harness behavior on Apple Silicon. Claude uses an isolated wrapper; the other supplied profiles currently require explicit configuration.
- Add authenticated acquisition for private packages before claiming private local installation. The current installer consumes the public catalog.
- Background update notifications and automatic installation inside the opaque engine are outside the website implementation. The catalog exposes metadata for a compatible client to consume.

See [the release and conversion contract](../docs/architecture/sii-motor.md). The website feature must not be labeled production or GA from these tests alone.
