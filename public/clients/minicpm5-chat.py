#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Local MiniCPM5 2B community GGUF text chat on Apple Silicon.

Use Python 3.9+ and a MiniCPM5 compatible llama-server. Set MINICPM5_SERVER to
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
# Each entry specifies file size, display name and whether to enable thinking.
MODELS = {
    "603f7552fbb401ccb525838baf649bb9ff4e42fe0b238d27e880c6ab9d696786": (1561316736, "Jafra Z v2", True),
    "61d9c8ab8007dbbde0eb004089d1411fb6ec7167031f9d6fcc5b521fe8ebe49a": (1561314592, "CellSentry Formula Review v2", False),
    "5c3c047fd02ebf38124046e10283b9b17a1d717c58c0774121e4dc7fa95cc031": (1561317440, "Agentic Coding", False),
    "92bd69f4bdb58880cab33b546cb6d4f3ec77c9865cccfc0d6cfe0e19582e661e": (1561314496, "GrugSpeech Native", True),
    "5d765de8f1a6da94dc30dd1e2a23b7789914e0b0c030b81b90887b677ea73711": (1561315040, "Exeter Hugo", False),
    "920022e5216cd5977e1a029b5369c343454c804c03590cb13fefc0ba41f2ed9e": (1561321312, "Compras PT-BR", False),
    "353bc2f45ce9143ae502e54e16ca702d83b8e179edccf6f97269fcfd1be97216": (1561318304, "Distilled Reasoning", True),
    "08f2b28606a76587fe93c2171cdd78bd9618746baf8a5e7bf34d727d5386631e": (1561314688, "Systema v6", False),
    "f6622f42b8607a8232ec8040d37e1114d795f4ae3a6532756b3928a0d1715932": (1561316160, "Supertool", False),
    "e020c8c7552e4c823bbcd30946a198b27f3bc2bf687a5632a53413e357fe284b": (1561318272, "SRIQ v1.5", True),
}


def verify(path):
    if path.suffix.lower() != ".gguf" or not path.is_file():
        raise ValueError("Choose a restored MiniCPM5 2B GGUF.")
    size = path.stat().st_size
    if not any(size == entry[0] for entry in MODELS.values()):
        raise ValueError("Unexpected size. Choose a restored MiniCPM5 2B GGUF.")
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(8 * 1024 * 1024), b""):
            digest.update(block)
    entry = MODELS.get(digest.hexdigest())
    if not entry or entry[0] != size:
        raise ValueError("Checksum mismatch. Verify the restored file before chatting.")
    return entry[1], entry[2]


SETUP = "Use a MiniCPM5 compatible llama-server. Set MINICPM5_SERVER to its full path."


class LocalConnection(http.client.HTTPConnection):
    def __init__(self, path, timeout):
        super().__init__("localhost", timeout=timeout)
        self.path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.path)


@contextlib.contextmanager
def local_server(model, executable, tmp, thinking):
    # Private Unix socket. No listening TCP port, public UI or external tools.
    sock = str(Path(tmp) / "minicpm5.sock")
    env = {"HOME": tmp, "TMPDIR": tmp, "PATH": "/usr/bin:/bin",
           "HF_HUB_OFFLINE": "1", "LANG": "en_US.UTF-8"}
    args = [executable, "-m", str(model), "--alias", "minicpm5", "--host", sock,
            "--offline", "--no-ui", "--jinja", "--no-warmup", "--reasoning", "on" if thinking else "off",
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


def chat(call, thinking):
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
            # Some templates can spend the entire budget on reasoning.
            # Retry once in direct mode only if there is no visible reply.
            for use_thinking in ((True, False) if thinking else (False,)):
                result = call("/v1/chat/completions", {
                    "messages": messages, "model": "minicpm5",
                    "max_tokens": 1152 if use_thinking else 512,
                    "temperature": 0, "seed": 71, "top_k": 1, "stream": False,
                    "chat_template_kwargs": {"enable_thinking": use_thinking}})
                text = result["choices"][0]["message"].get("content") or ""
                answer = "".join(c for c in text if c.isprintable() or c == "\n").strip()
                if answer:
                    break
        except ValueError as exc:
            print(exc)
            continue
        if answer:
            print("MiniCPM5  " + answer)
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
    edition, thinking = verify(path)
    server = os.environ.get("MINICPM5_SERVER") or shutil.which("llama-server")
    if not server or not Path(server).is_absolute() or not os.access(server, os.X_OK):
        raise ValueError(SETUP)
    print("Verified MiniCPM5 2B · " + edition + ". Loading locally…", flush=True)
    with tempfile.TemporaryDirectory(prefix="minicpm5-", dir="/tmp") as tmp:
        with local_server(path, server, tmp, thinking) as call:
            chat(call, thinking)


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
