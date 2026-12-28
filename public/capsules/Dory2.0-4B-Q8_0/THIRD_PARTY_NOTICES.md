# Third-Party Notices

This package contains a fine-tuned derivative of NVIDIA's Dory2.0-4B model, prepared locally on a single RTX 5060 Ti 16 GB workstation. It is not an official NVIDIA release.

## Base model

- Model: `nvidia/NVIDIA-Nemotron-Labs-Dory2.0-4B-BF16`
- License: OpenMDW License Agreement, version 1.1 (`LICENSE-OPENMDW-1.1.txt` in this package)
- Modifications in this derivative:
  - CHiPS-abliterated base weights (`research/ablit/base_chips_hf`): 16 tensors modified from the official checkpoint via the community CHiPS abliteration; no CHiPS code is distributed in this package.
  - LoRA fine-tune (`adapter_model.safetensors`, r=16, alpha=32, 38,492,160 trainable parameters) trained on the consolidated v2 dataset, then merged into the CHiPS base to produce the BF16 GGUF and quantizations.
- NVIDIA and Nemotron are trademarks of NVIDIA Corporation. This package is not endorsed by or affiliated with NVIDIA.

## Training code

- Local PyTorch Dory2 port adapted from `Daemonrat/Dory2-4B-SmolSwarm-LoRA` (`train_probe/daemonrat/dory2_model`), licensed under GNU AGPL-3.0.
- Training, merge, conversion, and evaluation scripts in the project (`train_probe/*.py`, `research/ablit/**/*.py`) import or derive from that port and are therefore treated as AGPL-3.0-compatible. They are not included in this model-weight package; distribute only with the corresponding source and AGPL notices if you redistribute the code.
- Model weights alone are not automatically AGPL-3.0 licensed, but their provenance should be disclosed as above.

## Training data provenance

- `research/ablit/consolidated_v2/train_consolidated_v2.jsonl` (550 rows) combines project-authored prompts plus synthetic assistant outputs generated locally with:
  - Qwen4-35B-A3B-Unbound (`nokeepai/Qwen4-35B-A3B-Unbound`) via Basalt
  - Artemis-31B-v1.2 EXL3 and Amuse-Glimmer-30B EXL3 via TabbyAPI
- Plus earlier project-authored/synthetic data sources listed in `research/ablit/consolidated_v2/CONSOLIDATED_V2_REPORT.md`.
- All NSFW training rows are consensual adult content (18+). Hard refusals are limited to child sexual content, hard drug synthesis, and damage to the user's own hardware.
- Upstream licenses for all synthetic-data generator models and third-party datasets have not been formally cleared for redistribution. Do not redistribute the training dataset or raw evaluation outputs without completing that review.

## Runtime snapshot (llama.cpp fork)

- `runtime/llama.cpp-dory-nemotron-academia.zip` is a source archive of `https://github.com/shan18/llama.cpp`, branch `nemotron-academia`, commit `957aeb2e512bf105175ef5992d61d4e1842c9755` (PR ggml-org/llama.cpp#32766, Draft as of 2026-12-26).
- llama.cpp is distributed under the MIT License; the archive contains the upstream `LICENSE` file. No modifications were made to the archive relative to that commit.
- The fork snapshot is included only so users can build a runtime that recognises the `dory2` GGUF architecture while upstream support is unmerged. It is not an official llama.cpp, Unsloth, or NVIDIA release.
- Unsloth Studio files, binaries and Python environment are not included in this package.

## Benchmarks / evaluation artifacts

- Project-authored evaluation prompts and checks are kept local and are not part of the model package.
- JBB, XSTest, and the Qwen4/Artemis/Amuse judge models remain subject to their own upstream licenses and are not redistributed here.
- The prior reference candidate Stage-6 ep2 (`cand_stage6_ep2.gguf`) and official base GGUF remain outside this package.

## What is not included / not cleared

- No clean-room replacement of the AGPL-3.0 PyTorch port has been made.
- No public redistribution of mixed-provenance synthetic datasets or raw NSFW outputs is cleared.
- No formal legal review has been performed; this notice is a provenance record, not legal advice.
