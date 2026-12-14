from __future__ import annotations

import base64
import hashlib
import io
import json
import tarfile
from pathlib import Path

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from superii_runtime import motor_package as motor
from superii_runtime import scanners
from superii_runtime.settings import Settings


def test_signed_release_matches_site_manifest():
    metadata = Path(__file__).parents[2] / "src/content/sii-motor/release.json"
    manifest = json.loads(metadata.read_bytes())
    release = manifest["modelAutoSelect"]["superii-lfm3-1.7b"]
    assert manifest["publicKeyBase64"] == motor.PUBLIC_KEY
    assert release["packageSignatureBase64"] == motor.SIGNATURE
    assert release["packageSha256"] == motor.ARCHIVE_SHA256
    assert release["packageSizeBytes"] == motor.ARCHIVE_BYTES
    assert release["sourceModel"] == motor.SOURCE
    motor.verify_signature()


def sign_fixture(path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # No test has access to the deployment signing key.
    key = Ed25519PrivateKey.generate()
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    monkeypatch.setattr(motor, "ARCHIVE_BYTES", path.stat().st_size)
    monkeypatch.setattr(motor, "ARCHIVE_SHA256", digest)
    monkeypatch.setattr(
        motor,
        "PUBLIC_KEY",
        base64.b64encode(
            key.public_key().public_bytes(
                serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
            )
        ).decode(),
    )
    monkeypatch.setattr(motor, "SIGNATURE", base64.b64encode(key.sign(digest.encode())).decode())


def fixture(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, change: str = "") -> Path:
    content = {"aux.bin": b"aux", "weights.bin": b"test data", "tokenizer.json": b"{}"}
    metadata = {
        "model_id": "superii-lfm3-1.7b",
        "schema": "superii-motor-package-v1",
        "source_model": motor.SOURCE,
        "sha256": {name: hashlib.sha256(data).hexdigest() for name, data in content.items()},
    }
    if change == "descriptor":
        metadata["sha256"]["aux.bin"] = "0" * 64
    content["package.json"] = json.dumps(metadata).encode()
    monkeypatch.setattr(
        motor,
        "MEMBERS",
        {
            name: (len(payload), hashlib.sha256(payload).hexdigest())
            for name, payload in content.items()
        },
    )
    archive = tmp_path / "model.tar.gz"
    if change == "missing":
        del content["aux.bin"]
    if change == "extra":
        content["other.bin"] = b"other"
    if change == "changed":
        content["aux.bin"] = b"bad"
    if change == "traversal":
        content["../outside"] = b"bad"
    items = list(content.items())
    if change == "duplicate":
        items.append(items[0])
    with tarfile.open(archive, "w:gz") as tar:
        for name, payload in items:
            entry = tarfile.TarInfo(name)
            entry.size = len(payload)
            if name == "aux.bin" and change == "link":
                entry.type = tarfile.SYMTYPE
                entry.linkname = "weights.bin"
            tar.addfile(entry, io.BytesIO(payload))
    sign_fixture(archive, monkeypatch)
    return archive


@pytest.mark.parametrize(
    "change",
    [
        "extra",
        "changed",
        "descriptor",
        "missing",
        "duplicate",
        "traversal",
        "link",
        "bad-signature",
        "tampered",
        "truncated",
    ],
)
def test_bad_archive_never_reaches_import(tmp_path, monkeypatch, change):
    archive = fixture(tmp_path, monkeypatch, change)
    if change == "tampered":
        archive.write_bytes(b"!" + archive.read_bytes()[1:])
    if change == "truncated":
        archive.write_bytes(archive.read_bytes()[:-1])
    if change == "bad-signature":
        monkeypatch.setattr(motor, "SIGNATURE", base64.b64encode(b"x" * 64).decode())
    with pytest.raises(ValueError), motor.verified_package(archive):
        pytest.fail("invalid signed archive reached the import stage")


def test_complete_release_and_controlled_descriptor_scan(tmp_path, monkeypatch):
    archive = fixture(tmp_path, monkeypatch)
    captured = {}

    def scan(doc, settings, *, mode):
        captured.update(doc)
        return scanners.ScanResult("gitleaks", "failed", "fixture", {"findings": 1})

    monkeypatch.setattr(scanners, "scan_gitleaks_document", scan)
    monkeypatch.setattr(
        scanners,
        "_scan_signed_payload",
        lambda *_: scanners.ScanResult(
            "clamav", "error", "fixture", {"reason": "scanner_unavailable"}
        ),
    )
    with motor.verified_package(archive) as root:
        descriptor = root / "package.json"
        data = json.loads(descriptor.read_bytes())
        results = scanners.scan_motor_member(descriptor, descriptor.name, Settings())
        assert [result.status for result in results] == ["passed", "error", "failed"]
        assert json.loads(descriptor.read_bytes()) == data
        data["sha256"]["tokenizer.json"] = "verified-digest"
        assert data == captured
        descriptor.write_bytes(b"{}")
        with pytest.raises(ValueError):
            scanners.scan_motor_member(descriptor, descriptor.name, Settings())
    assert not root.exists()


def test_ordinary_bin_upload_is_still_blocked():
    for name in ("weights.bin", "aux.bin", "file.BIN", "pickle.pkl", "malware.pt"):
        assert scanners.enforce_format_policy(name).status == "failed"
