#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Local text chat for the six listed Mistral 7B Instruct v0.3 GGUFs.

Run with Python 3.9+ and a current llama-server. Only reviewed original model
bytes are accepted. No chat logs, tools, remote inference or auto-install.
"""
import argparse
import contextlib
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time

# Each audited GGUF has BOS 1, EOS 2, [INST] 3, [/INST] 4.
MODELS = {
    "ef280ef4b83572e7caa559ad9c50738cfc53c0ef5d1ed02ede78cbb54e8332a9": (4372816096, "Finetune"),
    "b14339ec70307cbfd9b4f7765a6ba0e195ebe8c8e2f09375b5e48db09419d292": (4372816416, "Heretic"),
    "be121783c7c43ba2fc2a3d3240cc75e63419ce950114666da7123b912b29d688": (4372816608, "0xA50C1A1-Heretic"),
    "931f347f14727e6d3dbaa23574bb5f55db3960fa313b884a489992388b45267b": (4372815552, "ThoxMesh-Open"),
    "17cb3a8ead73680e065d51618428ec41e0f63a305adec37ab8b05d987c9d05ff": (4372815712, "Liberated"),
    "a53f0632d9ffe2a329b0a979626b226b7b0c959219d1ab03d295820cfedd9d15": (4372816576, "Abliterated"),
}
CONTEXT = 4096


def identify(path):
    if path.suffix.lower() != ".gguf" or not path.is_file():
        raise ValueError("Choose the restored .gguf file. Unfold a .siic first.")
    if path.stat().st_size not in {row[0] for row in MODELS.values()}:
        raise ValueError("The file size does not match this Mistral collection.")
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(8 * 1024 * 1024), b""):
            digest.update(block)
    item = MODELS.get(digest.hexdigest())
    if not item:
        raise ValueError("Unknown model checksum. Check the download and try again.")
    return item[1]


def runner():
    candidates = [shutil.which("llama-server"),
                  "/Applications/Ollama.app/Contents/Resources/llama-server"]
    for path in candidates:
        if path and Path(path).is_file() and os.access(path, os.X_OK):
            return str(Path(path).resolve())
    raise ValueError("Install llama.cpp with llama-server, then try again.")


@contextlib.contextmanager
def local_server(model, executable, tmp):
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    key = secrets.token_hex(32)
    env = {"HOME": tmp, "TMPDIR": tmp, "PATH": "/usr/bin:/bin",
           "HF_HUB_OFFLINE": "1", "LLAMA_API_KEY": key}
    args = [executable, "--model", str(model), "--offline", "--no-webui",
            "--host", "127.0.0.1", "--port", str(port), "--parallel", "1",
            "--gpu-layers", "0", "--no-warmup", "--threads", str(min(5, os.cpu_count() or 1)),
            "--ctx-size", str(CONTEXT)]
    help_text = subprocess.run([executable, "--help"], cwd=tmp, env=env, timeout=20,
                               capture_output=True, check=True)
    if b"--load-mode" in help_text.stdout + help_text.stderr:
        args.extend(["--load-mode", "none"])
    proc = subprocess.Popen(args, env=env, cwd=tmp, stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def call(route, data=None):
        if proc.poll() is not None:
            raise RuntimeError("llama-server stopped. Check its version and available RAM.")
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=240 if data else 3)
        try:
            body = json.dumps(data).encode() if data else None
            c.request("POST" if data else "GET", route, body,
                      {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
            reply = c.getresponse()
            if reply.status != 200:
                raise OSError("Local server status " + str(reply.status))
            return json.loads(reply.read(1024 * 1024))
        finally:
            c.close()

    try:
        end = time.monotonic() + 300
        while time.monotonic() < end:
            try:
                if call("/health").get("status") == "ok":
                    break
            except (OSError, http.client.HTTPException):
                pass
            time.sleep(0.4)
        else:
            raise RuntimeError("The local model took too long to load.")
        yield call
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=12)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def chat(call):
    def tokenize(text):
        return call("/tokenize", {"content": text, "parse_special": False,
                                  "add_special": False})["tokens"]

    history = [1]
    print("Ready. Use /new for a fresh chat or /quit to stop.")
    while True:
        question = input("You  ").strip()
        if question == "/quit":
            break
        if question == "/new":
            history = [1]
            print("Fresh chat.")
            continue
        if not question:
            continue
        if len(question) > 16000:
            print("Please shorten that message.")
            continue
        prompt = [*history, 3, *tokenize(question), 4]
        if len(prompt) + 256 >= CONTEXT:
            print("Context full. Type /new or send a shorter message.")
            continue
        result = call("/completion", {"prompt": prompt, "temperature": 0,
                      "n_predict": 256, "cache_prompt": False, "stream": False,
                      "stop": ["[INST]", "[/INST]"]})
        answer = "".join(c for c in result["content"] if c.isprintable() or c == "\n")
        if answer.strip():
            print("Mistral  " + answer.strip())
            history = [*prompt, *tokenize(answer), 2]
        else:
            print("Empty answer. Use /new to start another chat.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    path = parser.parse_args().model.expanduser().resolve()
    print("Checking your local GGUF…", flush=True)
    label = identify(path)
    print("Verified · " + label + " · Loading on CPU. Answers can be wrong.", flush=True)
    with tempfile.TemporaryDirectory(prefix="mistral-chat-") as tmp:
        with local_server(path, runner(), tmp) as call:
            chat(call)


def interrupt(*_):
    raise KeyboardInterrupt


if __name__ == "__main__":
    os.umask(0o077)
    signal.signal(signal.SIGTERM, interrupt)
    if hasattr(signal, "SIGHUP"):
        signal.signal(signal.SIGHUP, interrupt)
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        print("Closed.")
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError,
            KeyError, http.client.HTTPException) as exc:
        sys.exit("Chat stopped. " + str(exc))
