#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Local GPT-OSS 20B community GGUF text chat on Apple Silicon.

Use Python 3.9+ and a GPT-OSS compatible llama-server. Set GPTOSS_SERVER to
its absolute path if needed. The helper executes no model tools or downloads.
"""
import argparse
import contextlib
import hashlib
import http.client
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time

# Use the full GGUF digest. The filename alone cannot identify a variant.
MODELS = {
    "cb76813d88da8481b76073efd9a3a382545079152f076bdb3dced981338847f0": (12109566112, "Eddy"),
    "cc37e9c16ae23c21480df593c3f9b1bf52a6ed032b634a8620b7d0dc5daf6b26": (12109566080, "GLM 4.6 Distill"),
    "646e85a132eeb91cd4cc35c8258677e26af29546e7b52628ee2696ea189e9013": (12109567296, "Heretic ARA v3"),
    "832728171e872ed50b0f697239477f7393f1c08b49d284f3def49cc13c123f85": (12109565824, "RSI"),
    "2e2800f848d1da09af087e3450429f6782e17ebab5095e4e3317b1dd14237cce": (12109567232, "Heretic ARA"),
    "0eb853e8eb8795779f748ad203f578ee3f29064455ae78427790b89276a1d1fd": (12109567264, "Heretic v3"),
    "0456678675c3ef6ed11b3ef7b1cd5f56c3aa4e0183be9187b7603bc5cf4cb04f": (12109566816, "Coding Distill"),
    "b66294e02e19ebfb191fa323c0ae0cea33968a4a97a3e860fd4aebd83f2bbf28": (12109567232, "Heretic B"),
    "c64eae8c3aa64793585e5450005b596ff50117ad3e9e932174e33873a29435d2": (12109567328, "Heretic Heretic"),
    "7bd806ea4af4a165d15bd336ca26d8ebb48005b43a3a2e87b1eb992e58d2416e": (12109565920, "Roleplay SFT"),
}


def verify(path):
    if path.suffix.lower() != ".gguf" or not path.is_file():
        raise ValueError("Choose a restored GPT-OSS 20B GGUF.")
    size = path.stat().st_size
    if not any(size == entry[0] for entry in MODELS.values()):
        raise ValueError("Unexpected size. Choose a restored GPT-OSS 20B GGUF.")
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(8 * 1024 * 1024), b""):
            digest.update(block)
    entry = MODELS.get(digest.hexdigest())
    if not entry or entry[0] != size:
        raise ValueError("Checksum mismatch. Verify the restored file before chatting.")
    return entry[1]


SETUP = "Use a GPT-OSS compatible llama-server. Set GPTOSS_SERVER to its full path."


class LocalConnection(http.client.HTTPConnection):
    def __init__(self, path, timeout):
        super().__init__("localhost", timeout=timeout)
        self.path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.path)


@contextlib.contextmanager
def local_server(model, executable, tmp):
    # Private Unix socket. No listening TCP port, public UI or external tools.
    sock = str(Path(tmp) / "gptoss.sock")
    env = {"HOME": tmp, "TMPDIR": tmp, "PATH": "/usr/bin:/bin",
           "HF_HUB_OFFLINE": "1", "LANG": "en_US.UTF-8"}
    args = [executable, "-m", str(model), "--alias", "gptoss", "--host", sock,
            "--offline", "--no-ui", "--jinja", "--no-warmup", "--reasoning", "auto", "--reasoning-format", "deepseek",
            "--no-context-shift", "-ngl", "999", "-c", "4096", "-np", "1", "-t", "5",
            "-b", "256", "-ub", "256", "-fa", "on"]
    proc = subprocess.Popen(args, env=env, cwd=tmp, stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def call(route, data=None):
        if proc.poll() is not None:
            raise RuntimeError("Failed to run the model. " + SETUP + " Check available memory.")
        c = LocalConnection(sock, 1800 if data else 5)
        try:
            body = json.dumps(data).encode() if data else None
            c.request("POST" if data else "GET", route, body, {"Content-Type": "application/json"})
            reply = c.getresponse()
            if reply.status in (400, 413) and data:
                raise ValueError("Message or context too long. Type /new or shorten your message.")
            if reply.status != 200:
                raise OSError("Local server status " + str(reply.status))
            return json.loads(reply.read(1024 * 1024))
        finally:
            c.close()

    try:
        end = time.monotonic() + 1500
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
    history = []
    print("Ready. Use /new for a fresh chat or /quit to stop.")
    while True:
        question = input("You  ").strip()
        if question == "/quit":
            break
        if question == "/new":
            history.clear()
            print("Fresh chat.")
            continue
        if not question:
            continue
        if len(question) > 16000:
            print("Please shorten that message.")
            continue
        messages = history + [{"role": "user", "content": question}]
        try:
            result = call("/v1/chat/completions", {
                "messages": messages, "model": "gptoss", "max_tokens": 1152,
                "temperature": 0, "seed": 71, "top_k": 1, "stream": False,
                "chat_template_kwargs": {"reasoning_effort": "low"}})
        except ValueError as exc:
            print(exc)
            continue
        text = result["choices"][0]["message"].get("content") or ""
        answer = "".join(c for c in text if c.isprintable() or c == "\n").strip()
        if answer:
            print("GPT-OSS  " + answer)
            if result["choices"][0].get("finish_reason") == "length":
                print("Output limit reached. Try a shorter request.")
            history = messages + [{"role": "assistant", "content": answer}]
        else:
            print("Empty answer. Use /new to start another chat.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    args = parser.parse_args()
    path = args.model.expanduser().resolve()
    print("Checking your local GGUF…", flush=True)
    edition = verify(path)
    server = os.environ.get("GPTOSS_SERVER") or shutil.which("llama-server")
    if not server or not Path(server).is_absolute() or not os.access(server, os.X_OK):
        raise ValueError(SETUP)
    print("Verified GPT-OSS 20B · " + edition + ". Loading locally…", flush=True)
    with tempfile.TemporaryDirectory(prefix="gptoss-", dir="/tmp") as tmp:
        with local_server(path, server, tmp) as call:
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
