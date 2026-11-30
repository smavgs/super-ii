# Dependency maintenance — 2026-11-30

This branch integrates Dependabot PRs #148, #178, #182 and #191–#195, preserving their original commits. The intent is to ship the updates together with the compatibility fixes their individual checks exposed.

## Runtime registry review

The twelve reviews that expired on November 29 were rechecked against the sources below on November 30. Their next review is February 28, 2027 (90 days). The validator still fails on expired evidence. ComfyUI and KTransformers retain their separate, unexpired review dates. A documentation review does not establish model quality, throughput or GPU execution.

| Integration | Evidence reviewed | Result |
| --- | --- | --- |
| llama.cpp | [Project](https://github.com/ggml-org/llama.cpp), [CLI source](https://github.com/ggml-org/llama.cpp/tree/master/tools/cli), [server contract](https://github.com/ggml-org/llama.cpp/tree/master/tools/server) | `llama-cli` and `llama-server` remain supported binaries despite the new unified CLI. Local `llama-cli --help` probe passed. |
| Ollama | [GGUF import](https://docs.ollama.com/import) | Modelfile, create and run path retained. Local `ollama create --help` confirms `-f`. |
| MLX LM | [Project](https://github.com/ml-explore/mlx-lm), [server source](https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/server.py) | Local model paths and generation/server flags remain documented. |
| Transformers | [Installation and offline use](https://huggingface.co/docs/transformers/installation) | Local paths and `local_files_only` remain supported. |
| Diffusers | [Installation and offline cache](https://huggingface.co/docs/diffusers/installation) | Local files and offline cache remain supported; no diffusion execution claim added. |
| Transformers.js | [Pipeline](https://huggingface.co/docs/transformers.js/pipelines), [custom usage](https://huggingface.co/docs/transformers.js/en/custom_usage), installed 4.3.2 and ONNX Runtime source | Browser packaging and execution verified below. Documentation's version banner is not used as proof of the installed version. |
| LM Studio | [Import](https://lmstudio.ai/docs/cli/local-models/import), [server start](https://lmstudio.ai/docs/cli/serve/server-start), [API](https://lmstudio.ai/docs/developer/rest/quickstart) | Explicit `--copy` retained; loopback server contract unchanged. |
| Jan | [Model management](https://docs.jan.ai/desktop/manage-models), [local API](https://docs.jan.ai/desktop/api-server) | GGUF import and port 1337 retained. Removed Intel macOS from the advertised platform list because Jan 0.8.5 no longer loads local models there. |
| Docker Model Runner | [Package](https://docs.docker.com/reference/cli/docker/model/package/), [run](https://docs.docker.com/reference/cli/docker/model/run/) | Local packaging, no implicit push. Local package help confirms the flags. |
| vLLM | [Online serving](https://docs.vllm.ai/en/latest/serving/online_serving/), [CLI](https://docs.vllm.ai/en/latest/cli/serve/) | Serve and loopback API contract reviewed. GPU model execution remains unverified. |
| SGLang | [Launch and API](https://docs.sglang.io/docs/basic_usage/openai_api_completions) | launch_server and OpenAI API contract reviewed. GPU model execution remains unverified. |
| Super ii Runtime | Repository control-plane, publication and persistent llama.cpp tests | 143 runtime tests passed with the regenerated dependency lock. Model and host availability still determine execution. |

## Browser inference packaging

The new asyncify runtime is 26,861,777 bytes and JSEP is 28,352,885 bytes; Cloudflare permits at most 25 MiB per asset. The build now packages each original binary as content-addressed parts of at most 16 MiB, along with its matching unmodified Emscripten factory. The browser reassembles the selected runtime, checks its full SHA-256, then uses ONNX Runtime's supported `wasmBinary` setting. Transformers' browser-specific choice, including its plain-WASM fallback, is preserved. Missing or corrupt downloads fail before installation and can be retried. There is no CDN fallback.

Vite's redundant automatically emitted WASM copies are removed only when their bytes match the reviewed manifest. The complete binaries remain available through the verified parts. Asset generation happens before release validation. Source assets are checked for size, exact upstream equality, integrity, successful compilation, concurrent setup and failure/retry behavior.

A local Chromium smoke fixture used an ONNX Identity graph with input `[2, 3]`. WASM/asyncify, WebGPU/asyncify and plain WASM each returned `[2, 3]`. The network capture contained only local fixture, factory and binary-part requests. This is a real backend execution check, not validation of every supported model or a Safari-device test.

## Reproducibility and security

- Regenerated runtime and SDK locks; SDK now tests against httpx 0.29.0.
- All six checked-in Python locks pass manifest freshness checks before OSV auditing. CI sync/run uses `--locked` to prevent silent resolution after the audit.
- Website CI skips only ONNX's optional native GPU installer download through the upstream `ONNXRUNTIME_NODE_INSTALL=skip` setting. Other install scripts and browser inference remain enabled.
- OSV scanned 239 package/version pairs across all six Python locks: no new/uncompensated advisories. The previously documented Accelerate 1.14.0 advisory and compensating controls remain; this is not a claim of zero residual risk.
- npm audit reports zero vulnerabilities.
- Local SDK: 45 passed, five optional recipe tests skipped. Runtime: 143 passed. Ruff checks passed for both. Rust formatting, tests and Clippy passed.
- GitHub's CPU recipe, RustSec, CodeQL, secret scanning, DCO and full build remain mandatory merge gates.

These results describe this maintenance branch. Merge, deployment and production verification must be recorded separately; a successful source test is not deployment proof.
