#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Local text chat for the Inkling 2 Mini Deloop Q8_0 GGUF.

Use Python 3.9+ with an Inkling 2 compatible llama-server on Apple Silicon.
Set INKLING_SERVER to its absolute path if needed. No downloads or chat logs.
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

TARGET = "09ab00b6cced0813966105789414fe108450ad9aa7bee156bf44523beb3cae2e"
SIZE = 27820099264


def verify(path):
    if path.suffix.lower() != ".gguf" or not path.is_file() or path.stat().st_size != SIZE:
        raise ValueError("Choose the restored Inkling 2 Mini Deloop Q8_0 GGUF.")
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(8 * 1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != TARGET:
        raise ValueError("Checksum mismatch. Check that you selected the restored Deloop edition.")


SETUP = "Use an Inkling 2 compatible llama-server. Set INKLING_SERVER to its full path."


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
    sock = str(Path(tmp) / "inkling.sock")
    env = {"HOME": tmp, "TMPDIR": tmp, "PATH": "/usr/bin:/bin",
           "HF_HUB_OFFLINE": "1", "LANG": "en_US.UTF-8"}
    args = [executable, "-m", str(model), "--alias", "inkling", "--host", sock,
            "--offline", "--no-ui", "--jinja", "--no-warmup", "--reasoning", "auto",
            "--reasoning-budget", "24", "--no-reasoning-preserve", "--no-context-shift",
            "-ngl", "0", "-fit", "off", "--no-repack", "--load-mode", "mmap", "--lazy-mode", "on",
            "-c", "1024", "-np", "1", "-t", "6", "-b", "256", "-ub", "256", "-fa", "on"]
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
                "messages": messages, "model": "inkling", "max_tokens": 192,
                "temperature": 0, "seed": 71, "top_k": 1, "stream": False,
                "chat_template_kwargs": {"reasoning_effort": "none"}})
        except ValueError as exc:
            print(exc)
            continue
        text = result["choices"][0]["message"].get("content") or ""
        answer = "".join(c for c in text if c.isprintable() or c == "\n").strip()
        if answer:
            print("Inkling  " + answer)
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
    verify(path)
    server = os.environ.get("INKLING_SERVER") or shutil.which("llama-server")
    if not server or not Path(server).is_absolute() or not os.access(server, os.X_OK):
        raise ValueError(SETUP)
    print("Verified Inkling 2 Mini Deloop. Loading locally on CPU. This can take several minutes.", flush=True)
    with tempfile.TemporaryDirectory(prefix="inkling-", dir="/tmp") as tmp:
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
