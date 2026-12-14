# Sii Motor website integration

Sii Motor is an external local runtime. The website distributes signed opaque releases, exposes supplied benchmark evidence and delegates model conversion to an external authenticated service. Engine source, conversion source, private signing keys and internal endpoints do not belong in this repository.

The shared compact dialog appears beside Create & upload and Bring my work on Models, in Workspace, and on certified model pages. It follows the existing Skills window and Play launcher. English, Russian and Simplified Chinese share the same behavior. Claude Code, Cline and Osaurus are featured; eight additional profiles remain available. The local runtime candidate is exposed only for the exact published revision with a validated signed release. Naming a file `weights.bin` cannot certify it.

An available native conversion is also exposed on its original model page and in `use-manifest-v1.json` `derivedVersions`. The source revision, derived published revision, signed package and compatible engine must all match. Updating the source or withdrawing the engine hides the old setup action. An ordinary lineage relationship cannot confer Motor certification.

## Signed package review

The operator uses `pipeline.import_motor_package` on a quarantined native revision. The public upload and transfer endpoints still reject arbitrary binary model files. The offline operator authenticates one pinned archive with Ed25519, checks compressed size and digest and reads only four regular files. Duplicate names, links, extra entries and altered bytes fail review. Scans use the original files. The secret scan of the signed descriptor substitutes only the independently matched tokenizer checksum, which otherwise looks like a credential. The installer places the change notice and license beside the model and rejects altered terms.

The runtime checks the ten-file native checkout, its license, change notice, checksums and source record. The independent publication policy binds the four file identities to revision-specific scan records, a completed model inspection, the applicable verified tokenizer and a confirmed publisher declaration. The reviewed source is identified by the original weight file SHA-256. The historical build commit is unknown. A comparison snapshot must never be presented as that build commit.

Apply migration 0059 and register the tested policy digest with the existing publication operator before enabling the new policy. The operator needs a local ClamAV database that can scan the full release. An unavailable scanner, exceeded limit or partial read holds the file. The separate private conversion service is required for new conversions. This installer consumes only the public catalog.

## Release trust and publication

The public key is pinned in the public installer. The supplied Ed25519 signatures cover the **lowercase hexadecimal SHA-256 text**, without a newline. The supplied catalog is not itself signed; metadata comes over HTTPS. No signed-catalog or automatic-install claim is made. An update requires running the verified installer with `--update`. The manifest includes publication dates, release notes and model summaries for compatible clients to check.

1. Apply migration `0058_sii_motor.sql` using the existing migration operator.
2. Receive only the authorized opaque archives. Independently hash every byte, compare exact sizes and verify both signatures against the pinned key. Do not unpack or inspect engine source. `tools/prepare-sii-motor-release.mjs` produces a reviewable receipt without uploading anything.
3. Publish the approved model through the existing repository review path, under `smavgs/lfm3-1.7b-sii-motor`. The reviewed revision must contain `package.json`, `weights.bin`, `aux.bin`, `tokenizer.json`, `PROVENANCE.json`, `NOTICE`, `SHA256SUMS`, and `VERIFICATION.md`, plus its model card. Record the actual immutable source identifier, redistribution license and supplied verification evidence. Do not invent provenance from an upstream name.
4. Upload to the existing private `SHOWCASE_MEDIA` bucket at `motor/releases/<version>/<artifact>`. Set custom metadata `sha256` and `signature` to the verified values. Use a multipart-capable R2/S3 uploader for large models. Confirm object size and metadata; perform a readback hash before activation. Do not make the bucket public.
5. Insert the release rows using the verified receipt and the exact native repository/revision IDs. Models require `source_type`, `source_ref`, `source_revision`, family, visibility and ownership. Set `integrity_verified_at`, `published_at` and `is_latest` only after upload and native publication checks. Earlier versions can remain available by their immutable URL; update latest selection per platform/model. The routes refuse missing, unsigned, stale-size or mismatched-metadata objects.
6. Check manifest, GET/HEAD, byte-range resume, installer, model page, setup and MCP against the deployed release. The final archive transfer and inference/harness test must run on a compatible Apple Silicon Mac before promoting to production or GA.

The installer requires Python 3.9 or later and an OpenSSL build with Ed25519 support. It verifies both archives before installation, refuses redirects and unsafe tar members, stages packages, applies a local ad-hoc code signature and preserves prior files. It checks the listener PID against its own LaunchAgent before replacing a running service, and checks the new owned listener, health endpoint and model ID before reporting readiness. It never kills an unrelated process. Claude Code receives a separate launcher; the other profiles currently receive explicit settings rather than a claim of automatic configuration. Inference binds to loopback. No browser action executes a local shell command.

## Conversion boundary

Configure existing Worker secrets, without committing their values:

```sh
wrangler secret put SUPERII_CONVERTER_URL
wrangler secret put SUPERII_CONVERTER_SECRET
wrangler secret put CF_ACCESS_CLIENT_ID
wrangler secret put CF_ACCESS_CLIENT_SECRET
```

The CF Access pair is optional. The converter secret must contain at least 32 characters. The URL must be HTTPS, contain no credentials/query/fragment, and remain private. The gateway calls `/internal/v1/convert` with a bearer credential, optional CF Access headers and a ten-second timeout; redirects are refused.

Submission requires Clerk plus matching Origin, or the existing unbound `repository:create` Work permission. Reading uses `repository:read`. The application does not have a `repos:write` scope. Organization-bound agents cannot cross organizations. A stable idempotency key prevents duplicate dispatch. Accepted jobs get `202`; only an upstream JSON response with `accepted: true` and the matching `jobId` establishes a queue. Missing configuration, unreachable service or rejection returns `503`; failed dispatch frees its reservation. A timeout is ambiguous, so the service must honor the supplied job ID as its own idempotency key and reject callbacks for failed jobs.

The source request includes immutable source revision, source repository ID where applicable, owner, visibility and `maxOutputBytes`. Source URLs are never accepted from the caller. Public HF metadata is read from a fixed origin; private or gated sources must use the reviewed owned-repository path. Conversion does not grant a redistribution license. Native publication review remains authoritative.

Storage uses existing plan records: Free 5 GiB public, Pro 25 GiB, Team 50 GiB per paid seat. Adding unpaid members does not increase the quota. Pending work reserves bytes atomically and expires after 24 hours. The estimate is the verified source size plus a packaging allowance; the converter must not exceed it. Other hosted uploads count toward the final allowance, which is rechecked before Ready. Existing subscriptions do not encode a custom Enterprise byte limit; until the existing billing contract represents one, this path uses the conservative Team allowance rather than unlimited storage.

## Completion callback

`POST /api/motor/callback` accepts a bounded JSON body:

```json
{"eventId":"UUID","jobId":"UUID","status":"ready","releaseId":"UUID"}
```

Allowed statuses are `converting`, `ready`, `failed`, `unsupported`. Failed results can include one of the documented safe `errorCode` values in the route schema. Send `X-Sii-Timestamp` as epoch seconds and `X-Sii-Signature` as hexadecimal HMAC-SHA256 of `timestamp + "." + exactBody`, using the converter secret. The clock window is five minutes. An event ID is bound to its body hash and job; replay cannot change its contents. This internet-reachable route is authenticated and never discoverable as a public mutation tool.

Ready requires an independently published signed model release, valid R2 metadata, exact source identity/revision, matching native repository ownership/visibility and storage allowance. The callback cannot publish a repository, approve scans, supply arbitrary URLs or change owners. It records a receipt and lineage using the existing publication service context. A ready callback is not a substitute for the repository publishing pipeline.

## Discovery and evidence

- `/motor/manifest.json`: only currently available signed releases and compatible certified models; cache 60 seconds.
- `/api/benchmarks/sii-motor`: full supplied results, optionally filtered by model and hardware. The 182.5 tok/s Claude Code sample, 2.38× cold wall-time comparison and Osaurus decode means are different workloads and metrics.
- Public MCP: `list_sii_motor_models`, `get_verified_benchmarks`, `get_sii_motor_setup`.
- Work MCP: `request_sii_model_conversion`, with the existing permission, quota and receipt boundaries.

Tests cover real PostgreSQL role isolation and reservations, paid Team seats, signatures, download semantics, exact-source derived versions, authenticated completion and replay, MCP handlers and installer previews. Production status also requires uploaded release bytes, reviewed native publication, service configuration and real Mac/harness checks. The release catalog is a feed for compatible clients; it does not implement background notifications or silent engine updates inside the opaque runtime. Keep those distinctions in `SYSTEM-STATE.md`.
