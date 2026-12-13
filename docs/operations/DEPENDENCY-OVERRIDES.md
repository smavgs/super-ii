# Temporary archive dependency patch

The 2026-09-08 update to [GHSA-vwc7-r8mq-g2x9](https://github.com/advisories/GHSA-vwc7-r8mq-g2x9)
includes the installed `adm-zip` 0.6.0. ONNX Runtime Node brings this dependency
through Transformers.js; its installer extracts selected native-library files.

No patched npm release was available on 2026-09-09. The root npm override pins
the exact commit `7d90dea2bfd35bc4761d6c8cf822f26b59aeef77` from
[upstream pull request 575](https://github.com/cthackers/adm-zip/pull/575).
That commit declares version 0.6.1, but it is an **unreleased upstream patch**,
not an official npm release. The npm lock records its archive integrity.

The patch checks existing path components with `lstat` and rejects symlinks.
`tools/check-archive-dependency.mjs` exercises actual file and directory links
outside a temporary extraction root through sync, entry and async extraction.
It checks that the outside file is unchanged and normal extraction still works.
These checks cover pre-existing destination links, not concurrent filesystem
mutation. They run with website validation; npm audit remains unchanged.

Replace this temporary pin with a tested official release when the upstream fix
is published, retaining the extraction regression check.

## Temporary Python JSON replacement — December 12, 2026

The runtime Spaces extra, Gradio container and generated Gradio/LangChain projects
pin `meteorjson[orjson]==3.13.0`. Gradio and LangSmith still import `orjson`;
the maintained fork's compatibility extra redirects those imports. Each affected
root manifest excludes upstream `orjson` from uv resolution, so it is absent from
the frozen environment rather than only hidden by an import hook. The editable
SDK recipe CI environment explicitly uninstalls it after dependency resolution.

There is no patched upstream release for the reported parsing and serialization
issues; downgrading or adding an audit exception would not resolve them. See the
[security disclosure and migration guidance](https://blog.trailofbits.com/2026/12/10/unpatched-critical-vulnerabilities-in-orjson/)
and the [compatibility extra](https://github.com/trailofbits/meteorjson#migrating-from-orjson).

`tools/check_json_dependency.py` runs in fresh Gradio and recipe interpreters. It
checks that the original distribution is absent and that dependency imports use
the replacement, preserves distinct JSON keys across requests, exercises NumPy
serialization, and serves a real Gradio configuration through its ASGI app.
Recipe CI also exercises LangChain with tracing disabled. All six Python locks
continue through the normal OSV audit without new exemptions.

This is a temporary migration: the fork's stated maintenance window ends
**May 31, 2027**. Before then, move to tested downstream releases that no longer
need upstream `orjson`, or a supported replacement, and remove the compatibility
extra and exclusion together. Keep the regression checks for the final serializer.
