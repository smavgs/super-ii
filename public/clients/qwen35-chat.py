#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Local Qwen3.5 4B community GGUF text chat on Apple Silicon.

Use Python 3.9+ and a Qwen3.5 compatible llama-server. Set QWEN35_SERVER to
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
    "d187890585c6f965a4f9caf9a24d901b7e04b020c1f683055600be4a5db2dfe8": (2708804416, "YouTube Summariser"),
    "e0949e3bb57f790a992b05294c234fa6fc32c74ac139dd5c63e745b4f251ee93": (2707514784, "SOMPOA Heresy v2"),
    "58b9819a5b3ae9959a8bbf3824dd615959d2237a7244271dd4b7e1305529ea44": (2707514784, "Heretic v2"),
    "fda07e90d80421b232e61d67b9c0ab8685147f375acb5ec9590ce1cda66263b1": (2783447040, "AgentMercury"),
    "3c6f29f05f53dc73a31ed69bd35ddac6b5f78e29727371ed54c84b904255f9c7": (2707514752, "ARA Heresy v2"),
    "36f669b5a9da9ae8eda2c7f4722e1ce1840b6899acc01722e3ed4353284d5979": (2783446560, "Unloop"),
    "c377cdb30233aa1cae3c68bcb8a4c3956a448974b102f0cfe084e8e7f3694a6d": (2783447840, "Agentic Coding"),
    "58d2b7939b43069cc2c610107a2f802f6c869ac30707bd183fc36dd670784e66": (2708803904, "Memory V2"),
}


def verify(path):
    if path.suffix.lower() != ".gguf" or not path.is_file():
        raise ValueError("Choose a restored Qwen3.5 4B GGUF.")
    size = path.stat().st_size
    if not any(size == entry[0] for entry in MODELS.values()):
        raise ValueError("Unexpected size. Choose a restored Qwen3.5 4B GGUF.")
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(8 * 1024 * 1024), b""):
            digest.update(block)
    entry = MODELS.get(digest.hexdigest())
    if not entry or entry[0] != size:
        raise ValueError("Checksum mismatch. Verify the restored file before chatting.")
    return entry[1]


SETUP = "Use a Qwen3.5 compatible llama-server. Set QWEN35_SERVER to its full path."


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
    sock = str(Path(tmp) / "qwen35.sock")
    env = {"HOME": tmp, "TMPDIR": tmp, "PATH": "/usr/bin:/bin",
           "HF_HUB_OFFLINE": "1", "LANG": "en_US.UTF-8"}
    args = [executable, "-m", str(model), "--alias", "qwen35", "--host", sock,
            "--offline", "--no-ui", "--jinja", "--no-warmup", "--reasoning", "off",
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
                "messages": messages, "model": "qwen35", "max_tokens": 512,
                "temperature": 0, "seed": 71, "top_k": 1, "stream": False,
                "chat_template_kwargs": {"enable_thinking": False}})
        except ValueError as exc:
            print(exc)
            continue
        text = result["choices"][0]["message"].get("content") or ""
        answer = "".join(c for c in text if c.isprintable() or c == "\n").strip()
        if answer:
            print("Qwen  " + answer)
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
    server = os.environ.get("QWEN35_SERVER") or shutil.which("llama-server")
    if not server or not Path(server).is_absolute() or not os.access(server, os.X_OK):
        raise ValueError(SETUP)
    print("Verified Qwen3.5 4B · " + edition + ". Loading locally…", flush=True)
    with tempfile.TemporaryDirectory(prefix="qwen35-", dir="/tmp") as tmp:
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
