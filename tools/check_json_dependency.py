#!/usr/bin/env python3
"""Exercise the temporary JSON replacement in a fresh Gradio/recipe interpreter."""
import importlib.metadata
import json
import os
import sys

os.environ["GRADIO_ANALYTICS_ENABLED"] = "False"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
os.environ["LANGSMITH_TRACING"] = "false"

# The compatibility hook must work even when a dependency imports orjson first.
import orjson
import meteorjson
import numpy as np
import gradio as gr
from fastapi import FastAPI
from fastapi.testclient import TestClient

try:
    importlib.metadata.distribution("orjson")
except importlib.metadata.PackageNotFoundError:
    pass
else:
    raise AssertionError("The vulnerable upstream orjson distribution is still installed")
assert orjson.dumps is meteorjson.dumps
assert orjson.loads is meteorjson.loads

# Public key-collision regression: distinct keys must stay distinct across requests.
# https://blog.trailofbits.com/2026/12/10/unpatched-critical-vulnerabilities-in-orjson/
claims = {"admin": False, "group:tkim2bobgfja6gmln7n": True}
for _ in range(20):
    assert orjson.loads(json.dumps(claims)) == claims
    assert orjson.loads(b'{"admin":false}') == {"admin": False}
    assert orjson.loads(b'{"group:tkim2bobgfja6gmln7n":true}') == {
        "group:tkim2bobgfja6gmln7n": True
    }

# Cover the NumPy and unicode payloads used by model-facing Gradio apps.
values = np.array([1e-300, -1e300, 0.0, 1.5], dtype=np.float64)
payload = {"label": "Sii Motor ⚙️ / Привет / 你好", "values": values}
encoded = orjson.dumps(payload, option=orjson.OPT_SERIALIZE_NUMPY)
assert json.loads(encoded) == {"label": payload["label"], "values": values.tolist()}
try:
    orjson.loads(b'{"broken":')
except orjson.JSONDecodeError:
    pass
else:
    raise AssertionError("Invalid JSON was accepted")

demo = gr.Interface(str, "text", "text", title=payload["label"], analytics_enabled=False)
app = gr.mount_gradio_app(FastAPI(), demo, path="/demo")
with TestClient(app) as client:
    response = client.get("/demo/config")
    assert response.status_code == 200, response.text
    assert response.json()["title"] == payload["label"]
    assert response.json()["components"]

if "--langchain" in sys.argv:
    from langchain_core.runnables import RunnableLambda
    import langsmith.client

    # Pinned LangSmith wraps the dependency in its internal compatibility module.
    assert langsmith.client._orjson.dumps is meteorjson.dumps
    assert json.loads(langsmith.client._orjson.dumps(claims)) == claims
    assert RunnableLambda(lambda item: {"echo": item}).invoke(claims) == {"echo": claims}

print("OK: upstream orjson absent; replacement imports, JSON regression and app config passed")
