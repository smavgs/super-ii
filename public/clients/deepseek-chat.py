#!/usr/bin/env python3
"""Super ii • local DeepSeek VL2 Tiny MLX 4-bit chat for verified restored weights.

Dependencies: Python 3.12, mlx-vlm 0.8.6, MLX 0.33.0 and Transformers 5.27.1.
Only pinned configuration files come from MLX Community. Inference is local.
The DeepSeek Model License and the release notices apply to the model.
"""

import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

os.umask(0o077)
os.environ.update(
    HF_HUB_OFFLINE="1",
    TRANSFORMERS_OFFLINE="1",
    HF_HUB_DISABLE_TELEMETRY="1",
    TOKENIZERS_PARALLELISM="false",
    HF_HUB_DISABLE_UPDATE_CHECK="1",
)
SIZE = 2099712075
BASE = "https://huggingface.co/mlx-community/deepseek-vl2-tiny-4bit/resolve/4772de7c997d0b115d14593051621bcf0fdcce84/"
WEIGHTS = {
    "fe0f3b8880b513acbcd024470e2e494fb2df32373b900a91c99e73b6c4de04a3": "DeepSeek-VL2-Tiny-Fire-MLX-4bit.safetensors"
}
CONFIG = {
    "chat_template.json": [257, "f07f45587e2648c3773a27368586a766721b2f10e1715b42e575e5b03aac30e1"],
    "config.json": [3068, "d16d501d0bf40c76b403bebe171b79cf454163714cd1486fedc6365e8348d033"],
    "processor_config.json": [1226, "c4f6e766667a3a5b0558b4f6419464026733f3c3ed3726d5e343a2e9d5deb06a"],
    "special_tokens_map.json": [801, "ab4bd57ce17d62e39e0a39e739de1e407484f090f0b2c7e391312bca7a5b061a"],
    "tokenizer.json": [9978818, "80f3e86a97a123fe028dcbd958d2ea7f07565009557c0f68e3625e7c80e204e5"],
    "tokenizer_config.json": [
        165294,
        "c4b64e4b40ad26e086d025c5f8fe99ab9dca62408b00d848f910a0f34afe0cc6",
    ],
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(p):
    with p.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()


def config_path(name, cache):
    size, expected = CONFIG[name]
    path = cache / expected
    if not path.exists():
        print("Fetching verified MLX configuration", name, flush=True)
        data = subprocess.check_output(
            [
                "/usr/bin/curl",
                "-q",
                "--proto",
                "=https",
                "--proto-redir",
                "=https",
                "-fsSL",
                "--retry",
                "2",
                "--max-time",
                "180",
                "--max-filesize",
                "16000000",
                BASE + name,
            ]
        )
        require(
            len(data) == size and hashlib.sha256(data).hexdigest() == expected,
            "Unexpected configuration file from Hugging Face.",
        )
        with tempfile.NamedTemporaryFile(dir=cache, delete=False) as tmp:
            tmp.write(data)
        os.replace(tmp.name, path)
    require(
        path.is_file() and not path.is_symlink() and path.stat().st_size == size,
        "Missing or invalid file in the Super ii configuration cache.",
    )
    data = path.read_bytes()
    require(hashlib.sha256(data).hexdigest() == expected, "Configuration checksum failed.")
    return data


def prepare(weights, folder):
    cache = Path.home() / "Library" / "Caches" / "superii" / "deepseek-vl2-tiny"
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    require(not cache.is_symlink(), "Invalid cache directory.")
    for name in CONFIG:
        data = config_path(name, cache)
        # Use the installed MLX-VLM implementation only.
        if name in ("config.json", "tokenizer_config.json"):
            config = json.loads(data)
            for key in ("language_config", "vision_config", "projector_config", None):
                block = config.get(key, {}) if key else config
                for field in ("auto_map", "_name_or_path", "name_or_path"):
                    block.pop(field, None)
            data = json.dumps(config, ensure_ascii=False).encode()
        (folder / name).write_bytes(data)
    (folder / "model.safetensors").symlink_to(weights.resolve())


def clean(s):
    return "".join(c for c in s if c.isprintable() or c == "\n")[:1200]


def answer(model, processor, img, prompt, max_len):
    from mlx_vlm.models.cache import KVCache
    import mlx.core as mx

    require(len(prompt) < 1200 and "<image>" not in prompt, "Use a shorter prompt without image tags.")
    cache = [KVCache() for _ in model.layers]
    msg = "<|User|>: " + ("<image>\n" if img is not None else "") + prompt + "\n\n<|Assistant|>:"
    inputs = processor(text=msg, images=[img] if img is not None else [], inference_mode=True)
    ids = inputs["input_ids"]
    require(ids.shape[1] < 3600, "Try a shorter prompt or a smaller image.")
    if img is not None:
        out = model(
            ids,
            pixel_values=inputs["images"],
            images_seq_mask=inputs["images_seq_mask"],
            images_spatial_crop=inputs["images_spatial_crop"],
            cache=cache,
        )
    else:
        out = model(ids, cache=cache)
    tokens = []
    for _ in range(max_len):
        val = out.logits[0, -1, :].astype(mx.float32)
        require(bool(mx.all(mx.isfinite(val)).item()), "Non-finite output")
        nxt = int(mx.argmax(val).item())
        if nxt in [processor.eos_id, processor.tokenizer.eos_token_id]:
            break
        tokens.append(nxt)
        out = model(mx.array([[nxt]], dtype=ids.dtype), cache=cache)
    return clean(processor.tokenizer.decode(tokens, skip_special_tokens=True)).strip()


def main():
    require(
        len(sys.argv) in (2, 3) and (len(sys.argv) == 2 or sys.argv[2] == "--check"),
        "Usage: deepseek-chat.py restored.safetensors [--check]",
    )
    weights = Path(sys.argv[1])
    require(
        not weights.is_symlink() and weights.is_file() and weights.stat().st_size == SIZE,
        "Select the restored DeepSeek VL2 Tiny MLX weights.",
    )
    require(
        WEIGHTS.get(digest(weights)) == weights.name,
        "The filename or SHA-256 does not match a supported 4-bit edition.",
    )
    from PIL import Image, ImageOps
    from mlx_vlm.utils import load_model
    from mlx_vlm.models.deepseek_vl_v2 import DeepseekVLV2Processor

    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        prepare(weights, folder)
        proc = DeepseekVLV2Processor.from_pretrained(
            str(folder), local_files_only=True, trust_remote_code=False
        )
        model = load_model(folder, trust_remote_code=False)
        model.eval()
        if len(sys.argv) == 3:
            for name, color in [("red", (236, 20, 20)), ("blue", (13, 25, 232))]:
                result = answer(
                    model,
                    proc,
                    Image.new("RGB", (384, 384), color),
                    "What is the dominant color? Answer with one color word.",
                    10,
                )
                print("Image test", name, result)
                require(name in result.lower().split(".")[0].split(), "Image test failed.")
            text = answer(model, proc, None, "What is 1 + 1? Reply with the digit.", 14)
            print("Text test", text)
            require("2" in text, "Text test failed.")
            return
        print("Ready. Each question starts fresh. Use /image to open a local image or /quit to exit.")
        while True:
            prompt = input("You  ").strip()
            if not prompt or prompt == "/quit":
                break
            image = None
            if prompt == "/image":
                path = Path(input("Image path  ").strip().strip(chr(34)).strip(chr(39))).expanduser()
                if path.is_symlink() or not path.is_file() or path.stat().st_size > 30000000:
                    print("Choose a local image under 30 MB.")
                    continue
                try:
                    with Image.open(path, formats=["PNG", "JPEG", "WEBP"]) as src:
                        if src.width * src.height > 30000000:
                            print("Choose an image under 30 megapixels.")
                            continue
                        image = ImageOps.exif_transpose(src).convert("RGB")
                    image.thumbnail((1152, 1152))
                except (OSError, Image.DecompressionBombError):
                    print("Choose a valid PNG, JPEG or WebP image.")
                    continue
                prompt = input("Question  ").strip() or "Describe the image."
            if len(prompt) >= 1200 or "<image>" in prompt:
                print("Use a shorter prompt without image tags.")
                continue
            print("Model  " + answer(model, proc, image, prompt, 160))


if __name__ == "__main__":
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        print()
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        sys.exit(str(exc))
