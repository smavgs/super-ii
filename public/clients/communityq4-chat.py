#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Local Phi, Llama, Granite and SmolLM3 GGUF text chat on Apple Silicon.

Use Python 3.9+ and a compatible llama-server. Set COMMUNITYQ4_SERVER to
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
    "2fae549217939b01b15817da0abde8ba1f9f5c5c7d70c365c997583dc9836aaf": (2393232704, "Phi 3.5 Mini · Borea JP"),
    "8868a6bbadaed45a4d1f141ff0d4e33d3b6679fe6d6ababe7f80fd8b18d7ac97": (2393232768, "Phi 3.5 Mini · Borea Coding"),
    "264820c45b90f37c0c50f15086c2674968b0e4966a61bb44722495cd864b6a1e": (2393232704, "Phi 3.5 Mini · Phi ITA"),
    "bc093a4f25bca6d00c15e7dca0a2480830363cab2889bc1e18316e7ffd30b6a3": (2393232768, "Phi 3.5 Mini · Borea Common"),
    "51cf3b881d389eb57548099bb55e993d6afd8f98efb068b332637a858394f99a": (807695008, "Llama 3.2 1B · Distil PII"),
    "9bbd35938c7f908138587dceeec877fb59e53c176ebc80941eb0f6c82b19b0b3": (807691776, "Llama 3.2 1B · Kyara"),
    "a58ce8280224431299af413ff8aba671a8f91eec73d6b093617dfbe54d7923b1": (807694784, "Llama 3.2 1B · Vikhr"),
    "6a13da69b498c560965ad15b5eede6dffacd5eb985759070a5b35575ed6a801c": (807692320, "Llama 3.2 1B · Tool Calling V2"),
    "b9b9f7677219bb9fd817ddb155bca6b55ea1ee3d02a41603d614be3106971db8": (1915306560, "SmolLM3 3B · CySent"),
    "fc18c77a8583eaa9405a971caea1282aa7e5abf69b01fa7a4166689d44f0c74f": (1915306592, "SmolLM3 3B · ReqLint"),
    "9f0917deeaf31163f3fd3d9a6d100c833b85a49c8c9ab3a2ee2e8cccbc478961": (1915306624, "SmolLM3 3B · Pirate SmolLM"),
    "de2cf986967ca0b8a842c176e941ed7b6cd781bf3c6542856df01a3eb6cdffe7": (1545300192, "Granite 3.3 2B · Critical Thinking"),
    "3963c17a9b69b383973671c5c4b8bab70593bfd6e35791b536667e63001696f3": (1545300224, "Granite 3.3 2B · Ethics"),
    "2367acc0f292b923b50f4ab89f7fa787b8aa230e680a5bea8be8c52c733fdfaf": (1545300352, "Granite 3.3 2B · Literary Writer v0.1"),
}


def verify(path):
    if path.suffix.lower() != ".gguf" or not path.is_file():
        raise ValueError("Choose a restored community Q4_K_M GGUF.")
    size = path.stat().st_size
    if not any(size == entry[0] for entry in MODELS.values()):
        raise ValueError("Unexpected size. Choose a restored community Q4_K_M GGUF.")
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(8 * 1024 * 1024), b""):
            digest.update(block)
    entry = MODELS.get(digest.hexdigest())
    if not entry or entry[0] != size:
        raise ValueError("Checksum mismatch. Verify the restored file before chatting.")
    return entry[1]


SETUP = "Use a compatible llama-server. Set COMMUNITYQ4_SERVER to its full path."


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
    sock = str(Path(tmp) / "communityq4.sock")
    env = {"HOME": tmp, "TMPDIR": tmp, "PATH": "/usr/bin:/bin",
           "HF_HUB_OFFLINE": "1", "LANG": "en_US.UTF-8"}
    args = [executable, "-m", str(model), "--alias", "communityq4", "--host", sock,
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


def chat(call, edition):
    writer = edition.endswith(" · Literary Writer v0.1")
    if writer:
        print("Creative writing only. Check arithmetic separately.")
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
                "messages": messages, "model": "communityq4", "max_tokens": 1280,
                "temperature": 0.95 if writer else 0, "seed": 71,
                "top_p": 0.96 if writer else 1, "top_k": 40 if writer else 1, "stream": False,
                "chat_template_kwargs": {"enable_thinking": False}})
        except ValueError as exc:
            print(exc)
            continue
        text = result["choices"][0]["message"].get("content") or ""
        answer = "".join(c for c in text if c.isprintable() or c == "\n").strip()
        if answer:
            print("Sii  " + answer)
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
    server = os.environ.get("COMMUNITYQ4_SERVER") or shutil.which("llama-server")
    if not server or not Path(server).is_absolute() or not os.access(server, os.X_OK):
        raise ValueError(SETUP)
    print("Verified " + edition + ". Loading locally…", flush=True)
    with tempfile.TemporaryDirectory(prefix="communityq4-", dir="/tmp") as tmp:
        with local_server(path, server, tmp) as call:
            chat(call, edition)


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
