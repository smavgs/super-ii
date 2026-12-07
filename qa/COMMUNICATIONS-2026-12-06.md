# Communications reliability verification

Status: release candidate; production migration, deployment and delivery evidence are recorded separately after release.

## Verified locally

- The full PostgreSQL 17 suite passed, including applying all 57 migrations twice. Schema validation found 151 application tables and one view. All existing transactional suites passed alongside the new communications suite.
- Communications regressions exercise real API handlers and restricted database contexts with mocked Clerk and Resend: recipient isolation, follows/likes/reactions/watchers, preferences, verified primary email, revoked access before send, durable signup confirmation, immutable provider retries, claim decisions and resubmissions, the official Svix signature vector, webhook tampering/replay/out-of-order events, suppression and reserved sending capacity.
- Sigma tests verify future/due schedules, explicit approval, cancellation after leasing, and server continuation without the editor browser. Aliens tests include 90 behavioral/isolation assertions and verified recipients with one-click opt-out. Contact tests cover all nine topics, atomic rollback and branded receipts.
- Astro checked 676 files: zero errors, zero warnings, 15 existing hints. Production validation and build passed. The release secret scan checked 3,496 files without finding private local values. `git diff --check` passed.
- Chrome rendered the actual bell/preferences components against a disposable database. Saving preferences returned 200 and survived reload; reading a test notification updated unread state without clearing a pending action. English, Russian and Simplified Chinese controls were inspected. At 390 px the Russian bell panel remained inside the viewport without horizontal overflow.
- The Chinese email preview used the real loaded Sii logo and yellow/navy frame, with `lang="zh-CN"` and no horizontal overflow. This was a browser HTML preview, not certification of every email client. The test frame was not the production header.

No customer messages, historical contact retries, public campaign, subscriber activation or production content were created by these local checks. Mocked provider acceptance is not evidence of delivered email.

## Release dependencies and limits

Apply additive migrations 0054–0057 before the Worker; retain existing credentials, configure the signed Resend webhook and verify both cron schedules. Record an owner-controlled delivery and its provider event independently. Shared sending limits are application safeguards, not a universal inbox-delivery or hosting-cost guarantee. Real payment purchases/refunds, customer conversations, physical mobile devices and WeChat were not exercised.

The build's expired ComfyUI registry review was refreshed using the pinned CLI's help contracts only; see `COMFY-REGISTRY-2026-12-06.md`. No model or ComfyUI installation/execution was certified by that refresh.

## Release dependency correction — December 7

GitHub's existing OSV gate reported newly published filelock advisories before running the main verification job. All five affected locks and their manifests now require filelock 4.3.3; the notebook image does not include that package. All six lock consistency checks pass. OSV reports zero uncompensated advisories across 238 package/version pairs; the existing documented Accelerate exception remains unchanged. No audit rule was weakened. Runtime, SDK and recipe compatibility are checked by the fresh CI run before merge.
