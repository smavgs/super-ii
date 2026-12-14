"""Offline verification for a reviewed, opaque Sii Motor distribution.

The public HTTP upload path never supplies a verified archive. The operator imports
only the four release members, after checking the full archive and every member.
No decompressed content is executed or interpreted as Python serialization.
"""

from __future__ import annotations

import base64
import hashlib
import json
import tarfile
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from cryptography.hazmat.primitives.serialization import load_der_public_key

SOURCE = "LiquidAI/LFM3-1.7B"
SOURCE_WEIGHTS = "135922caef64e81e52af88ede8b7c3ddaa9d6da220a9737fb3065275dbfb4330"
SOURCE_URL = "https://huggingface.co/" + SOURCE
PUBLIC_KEY = "MCowBQYDK2VwAyEAE7DCZv82lYES93PHG3scjYJEMOcfbrUlO21FduPflkQ="
ARCHIVE_SHA256 = "e8c92bcdbef10dfb1f02e131ab249bde64b1f1b640ca2cd5c7fe4c817ceb6aab"
ARCHIVE_BYTES = 1070247986
SIGNATURE = (
    "47niya+3vrKmpPbqoUZWIdyrA4khgwAW4/PtBBZgAoMmOTGftSHUaiZheaTzpQEo//IoXX8hMALGW3RKpTRBCg=="
)
LICENSE_SHA256 = "4d28ca14dedc0b3d0fcc2b3339f0e79931faa33874f3d24f522183a8fc70068c"
MEMBERS = {
    "package.json": (558, "daacce502bc7aaa625e9674da4b63f89f33786553e550742cd9994849b87c96a"),
    "weights.bin": (974028800, "ed8673ca16ad49404f1013adb6acc9f6f2f91a45eab932b22284004b9f8710b8"),
    "aux.bin": (194625536, "eb8865e99f6abc2a2e0c8473fb709a8a3e14d9fd224d0feb8477bdeb15351ea2"),
    "tokenizer.json": (
        17908635,
        "7e226e34bface23ccf6e495d157bf77186c1c30a7659880e1a8994db528c3701",
    ),
}
DOCUMENTS = {"LICENSE", "NOTICE", "PROVENANCE.json", "README.md", "SHA256SUMS", "VERIFICATION.md"}
FORMAT_VERSION = "sii-motor-signed-v1/" + ARCHIVE_SHA256


def verify_signature() -> None:
    key = load_der_public_key(base64.b64decode(PUBLIC_KEY, validate=True))
    if not isinstance(key, Ed25519PublicKey):
        raise ValueError("expected an Ed25519 release key")
    try:
        key.verify(base64.b64decode(SIGNATURE, validate=True), ARCHIVE_SHA256.encode("ascii"))
    except InvalidSignature as error:
        raise ValueError("invalid Sii Motor archive signature") from error


def file_identity(path: Path) -> tuple[int, str]:
    if path.is_symlink() or not path.is_file():
        raise ValueError("expected a regular release file")
    with path.open("rb") as stream:
        return path.stat().st_size, hashlib.file_digest(stream, "sha256").hexdigest()


def checked_descriptor(path: Path) -> dict[str, Any]:
    raw = path.read_bytes()
    if (len(raw), hashlib.sha256(raw).hexdigest()) != MEMBERS["package.json"]:
        raise ValueError("unrecognized Sii Motor descriptor")
    data = json.loads(raw)
    expected = {n: digest for n, (_, digest) in MEMBERS.items() if n != "package.json"}
    if (
        not isinstance(data, dict)
        or data.get("schema") != "superii-motor-package-v1"
        or data.get("model_id") != "superii-lfm3-1.7b"
        or data.get("source_model") != SOURCE
        or data.get("sha256") != expected
    ):
        raise ValueError("release member checksums or source do not match")
    return data


@contextmanager
def verified_package(archive: Path) -> Iterator[Path]:
    """Authenticate the complete compressed bytes before opening the tar stream."""
    verify_signature()
    if archive.is_symlink() or not archive.is_file() or archive.stat().st_size != ARCHIVE_BYTES:
        raise ValueError("unexpected Sii Motor archive size or type")
    with tempfile.TemporaryDirectory(prefix="motor-review-") as folder:
        root = Path(folder)
        with archive.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != ARCHIVE_SHA256:
                raise ValueError("Sii Motor archive digest mismatch")
            stream.seek(0)
            seen: set[str] = set()
            with tarfile.open(fileobj=stream, mode="r|gz") as tar:
                for item in tar:
                    name = item.name
                    if (
                        name not in MEMBERS
                        or name in seen
                        or item.type not in {tarfile.REGTYPE, tarfile.AREGTYPE}
                        or item.sparse is not None
                        or item.size != MEMBERS[name][0]
                    ):
                        raise ValueError("unexpected Sii Motor archive member")
                    source = tar.extractfile(item)
                    if source is None:
                        raise ValueError("missing Sii Motor archive member")
                    digest = hashlib.sha256()
                    with source, (root / name).open("xb") as output:
                        while block := source.read(1024 * 1024):
                            digest.update(block)
                            output.write(block)
                        if (output.tell(), digest.hexdigest()) != MEMBERS[name]:
                            raise ValueError("Sii Motor member digest mismatch")
                    seen.add(name)
            if seen != set(MEMBERS):
                raise ValueError("incomplete Sii Motor archive")
        checked_descriptor(root / "package.json")
        yield root


def inspect_revision(root: Path) -> dict[str, Any]:
    """Bind the signed members and public documentation to one immutable checkout."""
    verify_signature()
    if {item.name for item in root.iterdir()} != set(MEMBERS) | DOCUMENTS:
        raise ValueError("unexpected Motor repository contents")
    for name, identity in MEMBERS.items():
        if file_identity(root / name) != identity:
            raise ValueError("Motor file mismatch")
    checked_descriptor(root / "package.json")
    documents: dict[str, str] = {}
    for name in DOCUMENTS:
        path = root / name
        if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= 100_000:
            raise ValueError("Motor release document missing or invalid")
        documents[name] = path.read_text(encoding="utf-8")
    if file_identity(root / "LICENSE")[1] != LICENSE_SHA256:
        raise ValueError("upstream license mismatch")
    if not all(text in documents["NOTICE"] for text in (SOURCE, "weights.bin", "aux.bin")):
        raise ValueError("missing source or attribution")
    checksums = [
        f"{file_identity(root / name)[1]}  {name}" for name in sorted(DOCUMENTS - {"SHA256SUMS"})
    ] + [f"{digest}  {name}" for name, (_, digest) in MEMBERS.items()]
    if sorted(documents["SHA256SUMS"].splitlines()) != sorted(checksums):
        raise ValueError("release checksum index mismatch")
    provenance = json.loads(documents["PROVENANCE.json"])
    if (
        not isinstance(provenance, dict)
        or provenance.get("source") != SOURCE
        or provenance.get("sourceWeightsSha256") != SOURCE_WEIGHTS
        or provenance.get("license") != "lfm1.0"
        or provenance.get("archive", {}).get("sha256") != ARCHIVE_SHA256
        or provenance.get("archive", {}).get("signatureBase64") != SIGNATURE
    ):
        raise ValueError("Motor source or release evidence mismatch")
    return {
        "model_type": "lfm3",
        "tasks": ["text-generation"],
        "offline": True,
        "trust_remote_code": False,
        "sii_motor": {
            "archive_sha256": ARCHIVE_SHA256,
            "source": SOURCE,
            "source_weights_sha256": SOURCE_WEIGHTS,
            "member_count": len(MEMBERS),
        },
    }
