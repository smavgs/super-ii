#!/usr/bin/env python3
"""Exercise each shipped entry point in its own environment, without starting a server."""
import importlib
import io
import os
from pathlib import Path
import runpy
import sys
from unittest.mock import patch

os.environ["GRADIO_ANALYTICS_ENABLED"] = "False"
os.environ["HF_HUB_OFFLINE"] = "1"
root = Path(__file__).resolve().parents[1]
target = sys.argv[1]
entry = root / {
    "runtime": "runtime/src/superii_runtime/__init__.py",
    "space": "runtime/space-image/launch_gradio.py",
    "recipe": "src/data/recipes/gradio-ui.py",
}[target]
modules = ("PIL.ImageMath", "PIL._imagingmath")

for name in modules:
    with patch.dict(sys.modules, {name: object()}):
        try:
            runpy.run_path(str(entry))
        except RuntimeError as error:
            assert str(error) == "Pillow image math loaded before startup"
        else:
            raise AssertionError(f"{target} accepted a preloaded {name}")

if target == "runtime":
    importlib.import_module("superii_runtime.api")
elif target == "space":
    # Stop before any workspace code could run.
    with patch.object(Path, "is_file", return_value=False):
        try:
            runpy.run_path(str(entry))
        except SystemExit as error:
            assert str(error) == "Super ii Gradio contract requires /workspace/app.py"
        else:
            raise AssertionError("Missing workspace app was accepted")
    importlib.import_module("gradio")
else:
    ui = runpy.run_path(str(entry))
    assert ui["make_ui"](object()).get_config_file()["components"]

from PIL import Image

buf = io.BytesIO()
with Image.new("RGB", (2, 2), (1, 2, 3)) as original:
    original.save(buf, format="PNG")
with Image.open(buf) as decoded:
    assert decoded.getpixel((1, 1)) == (1, 2, 3)
for name in modules:
    assert name in sys.modules and sys.modules[name] is None
    try:
        importlib.import_module(name)
    except ModuleNotFoundError as error:
        assert error.name == name
    else:
        raise AssertionError(f"{target} could import {name}")
print(f"OK: {target} rejects preloaded image math, blocks both imports and reads PNG")
