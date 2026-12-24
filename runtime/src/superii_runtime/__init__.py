"""Super ii's self-hosted, offline-first runtime service."""

import sys

# CVE-2026-137940. None prevents normal imports of the optional image math modules.
for _module in ("PIL.ImageMath", "PIL._imagingmath"):
    if sys.modules.get(_module) is not None:
        raise RuntimeError("Pillow image math loaded before startup")
    sys.modules[_module] = None

__version__ = "0.1.0"
