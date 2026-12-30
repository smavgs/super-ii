#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Local Gemma 4 E4B community GGUF text chat on Apple Silicon.

Use Python 3.9+ and a Gemma 4 compatible llama-server. Set GEMMA4_SERVER to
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
    "143bd8fb408735770fa61c0c9b7a99f5ce5ddb210650b27a7a861b03cee713a9": (5335286272, "Heretic"),
    "035fe80037e969387c23d8bbff2abca8bba6cbb574d8b38ad9e39b0dcf2b0872": (5302269600, "SCA Heresy"),
    "e55e3e24cee5823f545905631d6c581b0155d25dbbb0202f2c85215189bcec83": (5302272704, "ARA Heresy"),
    "848c4364b0cc0655d001ae9e3d2f7092ddfb79908bc61aa4421cc2a192a75870": (5331576576, "Arabic Max"),
    "69c1ec59532205928f63f087926ba9c10cedb25bf3adbae1ca09d222b3b5c579": (5335293120, "Fable Distill"),
    "0200809d6a34a9e205f0c5bf31729916f4ae8f62e175c83f8575fb0f2b53af22": (5335285472, "DuoNeural"),
    "1c6be38ff753bdeb361ff589119482b6c66018afa64df347013e78ee05b14d23": (5335290016, "SRE"),
    "a9ba84d1f4dd1a3a6882c61b375d507bce50d88da95258ef0a8864d0d64d906f": (5302272704, "SOMPOA Heresy"),
    "d793116ec11cacac0228e7c907a40e9765969d76dd45708f0f638df008718f87": (5335286272, "Huihui"),
    "9879cf68bb10f0f06670c7e85d6c6749e63b8c477d04bcf1376f13882214ff3b": (5335291040, "Coder"),
}


def verify(path):
    if path.suffix.lower() != ".gguf" or not path.is_file():
        raise ValueError("Choose a restored Gemma 4 E4B GGUF.")
    size = path.stat().st_size
    if not any(size == entry[0] for entry in MODELS.values()):
        raise ValueError("Unexpected size. Choose a restored Gemma 4 E4B GGUF.")
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(8 * 1024 * 1024), b""):
            digest.update(block)
    entry = MODELS.get(digest.hexdigest())
    if not entry or entry[0] != size:
        raise ValueError("Checksum mismatch. Verify the restored file before chatting.")
    return entry[1]


SETUP = "Use a Gemma 4 compatible llama-server. Set GEMMA4_SERVER to its full path."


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
    sock = str(Path(tmp) / "gemma4.sock")
    env = {"HOME": tmp, "TMPDIR": tmp, "PATH": "/usr/bin:/bin",
           "HF_HUB_OFFLINE": "1", "LANG": "en_US.UTF-8"}
    args = [executable, "-m", str(model), "--alias", "gemma4", "--host", sock,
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
                "messages": messages, "model": "gemma4", "max_tokens": 512,
                "temperature": 0, "seed": 71, "top_k": 1, "stream": False,
                "chat_template_kwargs": {"enable_thinking": False}})
        except ValueError as exc:
            print(exc)
            continue
        text = result["choices"][0]["message"].get("content") or ""
        answer = "".join(c for c in text if c.isprintable() or c == "\n").strip()
        if answer:
            print("Gemma  " + answer)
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
    server = os.environ.get("GEMMA4_SERVER") or shutil.which("llama-server")
    if not server or not Path(server).is_absolute() or not os.access(server, os.X_OK):
        raise ValueError(SETUP)
    print("Verified Gemma 4 E4B · " + edition + ". Loading locally…", flush=True)
    with tempfile.TemporaryDirectory(prefix="gemma4-", dir="/tmp") as tmp:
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
