#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Local text chat for the ten listed Dory2.0 4B community GGUFs.

Use Python 3.9+ with a Dory2-enabled llama-server on Apple Silicon.
Set DORY_SERVER to its absolute path if needed. No downloads or chat logs.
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

MODELS = {
    "426bb9d68722ff47a41f8bd6eb5b216675602cdf690f66ea14c844f505e65cef": (2693942304, "CHiPS Abliterated · Q4_K_M"),
    "db5385bfb08b0341a4fa6017387dad723045fb3a8e636f030cbdcf5315d14462": (2693928128, "Abliterated · Q4_K_M"),
    "eee9e05aa4b8e5add5a4ee05f8e5e2ec187a44b960c6d1cafacdde5b8d67178f": (2693927968, "OBLITERATED · Q4_K_M"),
    "eb1b3f8b6dcaf1c434280d177363a8c842caac39432bc113685d412b7842f90a": (2693928320, "JA Agent v2 · Q4_K_M"),
    "a57664b015516e21d54a7987da0cc073488c523aec80712c54f43af87af0c4a3": (2693942304, "Chuuni v2 · Q4_K_M"),
    "11f0f67bccc75f71bf7546102c98190d27e5b1fae9e2ed1f07c15bd7e510ea6a": (2693942400, "EEU Abliterated · Q4_K_M"),
    "9743b320cee5d576b8d672ee21b611e2a9271b2996a395a8dbfea0ef2a072358": (4386262048, "CHiPS Abliterated · Q8_0"),
    "24310ec44f3585bc79a2bccd576d98ab4f96fd9fe7219d7ad5bfdd3bc994df42": (4386247872, "Abliterated · Q8_0"),
    "2c4c01cc1bf575bbd14ef4ae2dbf099d4975fc40aaca604cd310b81078b625f7": (4386261856, "Chuuni v2 · Q8_0"),
    "b67665408e92265a1a7a5a71cfa2e7d0521480fe9d185659c47741aa0fdf973f": (4386247712, "OBLITERATED · Q8_0"),
}
CONTEXT = 4096


def identify(path):
    if path.suffix.lower() != ".gguf" or not path.is_file():
        raise ValueError("Choose the restored .gguf file. Unfold a .siic first.")
    if path.stat().st_size not in {row[0] for row in MODELS.values()}:
        raise ValueError("The file size does not match this Dory collection.")
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(8 * 1024 * 1024), b""):
            digest.update(block)
    item = MODELS.get(digest.hexdigest())
    if not item:
        raise ValueError("Unknown model checksum. Check the download and try again.")
    return item[1]


SETUP = "Use a Dory2-enabled llama-server. Set DORY_SERVER to its full path."


class LocalConnection(http.client.HTTPConnection):
    def __init__(self, path, timeout):
        super().__init__("localhost", timeout=timeout)
        self.path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.path)


@contextlib.contextmanager
def local_server(model, executable, loops, tmp):
    # Private Unix socket. No listening TCP port, public UI or external tools.
    sock = str(Path(tmp) / "dory.sock")
    env = {"HOME": tmp, "TMPDIR": tmp, "PATH": "/usr/bin:/bin",
           "HF_HUB_OFFLINE": "1", "LANG": "en_US.UTF-8"}
    args = [executable, "-m", str(model), "--alias", "dory", "--host", sock,
            "--offline", "--no-ui", "--jinja", "--no-warmup", "--reasoning", "off",
            "--no-context-shift", "-ngl", "999", "-c", str(CONTEXT), "-np", "1",
            "-t", "5", "-b", "256", "-ub", "256", "-fa", "on", "--override-kv",
            f"dory2.num_loops=int:{loops},dory2.recurrent_kv_cache_mode=str:per_loop"]
    proc = subprocess.Popen(args, env=env, cwd=tmp, stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def call(route, data=None):
        if proc.poll() is not None:
            raise RuntimeError("Failed to run the model. " + SETUP + " Check available memory.")
        c = LocalConnection(sock, 240 if data else 3)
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
                "messages": messages, "model": "dory", "max_tokens": 256,
                "temperature": 0, "seed": 71, "top_k": 1, "stream": False,
                "chat_template_kwargs": {"enable_thinking": False}})
        except ValueError as exc:
            print(exc)
            continue
        text = result["choices"][0]["message"].get("content") or ""
        answer = "".join(c for c in text if c.isprintable() or c == "\n").strip()
        if answer:
            print("Dory  " + answer)
            history = messages + [{"role": "assistant", "content": answer}]
        else:
            print("Empty answer. Use /new to start another chat.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("--loops", choices=range(1, 5), default=2, type=int)
    args = parser.parse_args()
    path = args.model.expanduser().resolve()
    print("Checking your local GGUF…", flush=True)
    label = identify(path)
    server = os.environ.get("DORY_SERVER") or shutil.which("llama-server")
    if not server or not Path(server).is_absolute() or not os.access(server, os.X_OK):
        raise ValueError(SETUP)
    print(f"Verified · {label} · {args.loops} loop(s). Answers can be wrong.", flush=True)
    with tempfile.TemporaryDirectory(prefix="dory-", dir="/tmp") as tmp:
        with local_server(path, server, args.loops, tmp) as call:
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
