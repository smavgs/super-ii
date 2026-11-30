#!/usr/bin/env python3
"""Check all shipped manifests against their audited locks, without installing ML."""
from pathlib import Path
import shutil
import subprocess
import tempfile

from audit_python_locks import LOCKS, ROOT

for lock in LOCKS:
    directory = (ROOT / lock).parent
    if (directory / "pyproject.toml").is_file():
        subprocess.run(["uv", "lock", "--check", "--directory", str(directory)], check=True)
    else:
        # The downloadable project template is intentionally named project.toml.
        with tempfile.TemporaryDirectory(prefix="superii-lock-check-") as temporary:
            target = Path(temporary)
            shutil.copyfile(directory / "project.toml", target / "pyproject.toml")
            shutil.copyfile(directory / "uv.lock", target / "uv.lock")
            subprocess.run(["uv", "lock", "--check", "--directory", str(target)], check=True)
print(f"OK: all {len(LOCKS)} Python locks match their shipped manifests")
