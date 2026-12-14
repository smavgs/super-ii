from __future__ import annotations

from dataclasses import asdict
from pathlib import Path
from typing import Any, BinaryIO
from uuid import UUID, uuid4

from . import motor_package
from .database import RepositoryDatabase, RevisionFile
from .inspectors import inspect_safetensors
from .inspectors.gguf import inspect_gguf
from .scanners import (
    ScanResult,
    enforce_format_policy,
    scan_clamav,
    scan_gitleaks,
    scan_gitleaks_document,
    scan_motor_member,
)
from .settings import Settings
from .storage import ObjectStore, StagedObject, StoredObject, normalize_repository_path
from .transfers import request_transfer_sync


class UploadRejected(RuntimeError):
    def __init__(self, results: list[ScanResult]) -> None:
        self.results = results
        super().__init__("upload failed a security or format gate")


class UploadHeld(RuntimeError):
    def __init__(self, results: list[ScanResult]) -> None:
        self.results = results
        super().__init__("upload remains quarantined because a required scanner errored")


REQUIRED_FILE_INSPECTORS = ("clamav", "format_policy", "gitleaks")


def _safetensors_scan(path: Path, repository_path: str) -> ScanResult:
    if Path(repository_path).suffix.lower() != ".safetensors":
        return ScanResult(
            scanner="safetensors",
            status="skipped",
            tool_version="0.8.0",
            result={"reason": "not_safetensors"},
        )
    try:
        result = inspect_safetensors(path, require_filename_suffix=False)
        return ScanResult("safetensors", "passed", "0.8.0", result)
    except (OSError, ValueError, TypeError) as error:
        return ScanResult(
            "safetensors",
            "failed",
            "0.8.0",
            {"reason": "invalid_safetensors", "error": str(error)[:500]},
        )


def _gguf_scan(path: Path, repository_path: str) -> ScanResult:
    if Path(repository_path).suffix.lower() != ".gguf":
        return ScanResult(
            scanner="gguf",
            status="skipped",
            tool_version="superii-1",
            result={"reason": "not_gguf"},
        )
    try:
        result = inspect_gguf(path, require_filename_suffix=False)
        return ScanResult("gguf", "passed", "superii-1", result)
    except (OSError, ValueError, TypeError) as error:
        return ScanResult(
            "gguf",
            "failed",
            "superii-1",
            {"reason": "invalid_gguf", "error": str(error)[:500]},
        )


def _scan_staged(staged: StagedObject, settings: Settings) -> list[ScanResult]:
    safetensors = _safetensors_scan(staged.absolute_path, staged.path)
    gguf = _gguf_scan(staged.absolute_path, staged.path)
    if safetensors.passed:
        gitleaks = scan_gitleaks_document(
            safetensors.result,
            settings,
            mode="safetensors-structure-and-metadata",
        )
    elif gguf.passed:
        gitleaks = scan_gitleaks_document(
            gguf.result,
            settings,
            mode="gguf-structure-and-metadata",
        )
    elif Path(staged.path).suffix.lower() in {".safetensors", ".gguf"}:
        gitleaks = ScanResult(
            scanner="gitleaks",
            status="skipped",
            tool_version=None,
            result={"reason": "invalid_model_container_rejected_before_secret_scan"},
        )
    else:
        gitleaks = scan_gitleaks(staged.absolute_path, settings)
    return [
        enforce_format_policy(staged.path),
        scan_clamav(staged.absolute_path, settings),
        gitleaks,
        safetensors,
        gguf,
    ]


def _record_results(
    database: RepositoryDatabase,
    file_id: UUID,
    results: list[ScanResult],
) -> None:
    for result in results:
        database.record_inspection(
            file_id,
            result.scanner,
            result.status,
            result.tool_version,
            result.result,
        )


def rescan_revision_files(
    *,
    revision_id: UUID,
    files: list[RevisionFile],
    workspace: Path,
    settings: Settings,
    database: RepositoryDatabase,
) -> list[dict[str, Any]]:
    """Attach fresh, revision-scoped evidence to copied content-addressed files.

    New commits may reuse immutable CAS bytes, but they must never reuse a parent
    revision's security evidence. Only files missing a latest versioned pass are
    scanned, so an exact retry does not repeatedly scan multi-gigabyte weights.
    """

    missing = database.revision_files_missing_inspections(
        revision_id,
        REQUIRED_FILE_INSPECTORS,
    )
    if not missing:
        return []

    database.set_revision_status(revision_id, "scanning")
    evidence: list[dict[str, Any]] = []
    for file in files:
        if file.id not in missing:
            continue
        relative = Path(*normalize_repository_path(file.path).split("/"))
        absolute_path = (workspace / relative).resolve()
        if not absolute_path.is_relative_to(workspace) or not absolute_path.is_file():
            database.set_revision_status(revision_id, "quarantined")
            raise RuntimeError("revision file is unavailable for security inspection")
        if absolute_path.stat().st_size != file.size_bytes:
            database.set_revision_status(revision_id, "quarantined")
            raise RuntimeError("revision file size changed before security inspection")

        staged = StagedObject(
            upload_id=uuid4(),
            path=file.path,
            size_bytes=file.size_bytes,
            mime_type=file.mime_type,
            sha256=file.sha256,
            storage_key=file.storage_key,
            absolute_path=absolute_path,
        )
        try:
            results = _scan_staged(staged, settings)
        except Exception:
            database.set_revision_status(revision_id, "quarantined")
            raise
        _record_results(database, file.id, results)
        evidence.append(
            {
                "file_id": str(file.id),
                "path": file.path,
                "inspections": [asdict(result) for result in results],
            }
        )
        if any(result.status == "failed" for result in results):
            database.mark_file_rejected(file.id, "failed")
            database.set_revision_status(revision_id, "rejected")
            raise UploadRejected(results)
        if any(result.status == "error" for result in results):
            database.mark_file_scan_error(file.id)
            database.set_revision_status(revision_id, "quarantined")
            raise UploadHeld(results)

    database.set_revision_status(revision_id, "quarantined")
    return evidence


def process_upload(
    *,
    source: BinaryIO,
    repository_path: str,
    mime_type: str | None,
    repository_id: UUID,
    revision_id: UUID,
    created_by: str,
    settings: Settings,
    database: RepositoryDatabase,
    store: ObjectStore,
) -> dict[str, Any]:
    staged = store.stage(source, repository_path, mime_type)
    return _ingest_staged(staged, repository_id, revision_id, created_by, settings, database, store)


def import_motor_package(
    *,
    archive: Path,
    repository_id: UUID,
    revision_id: UUID,
    created_by: str,
    settings: Settings,
    database: RepositoryDatabase,
    store: ObjectStore,
) -> list[dict[str, Any]]:
    """Offline operator only. No upload request can select this format."""
    receipts = []
    with motor_package.verified_package(archive) as root:
        existing = {file.path: file for file in database.list_revision_files(revision_id)}
        for name, identity in motor_package.MEMBERS.items():
            if name in existing:
                file = existing[name]
                if (
                    file.repository_id != repository_id
                    or (file.size_bytes, file.sha256) != identity
                ):
                    raise ValueError("different content already exists at the release path")
                continue
            with (root / name).open("rb") as source:
                mime = "application/json" if name.endswith(".json") else "application/octet-stream"
                staged = store.stage(source, name, mime)
            if (staged.size_bytes, staged.sha256) != identity:
                store.reject(staged)
                raise ValueError("Motor member changed during quarantine")
            receipts.append(
                _ingest_staged(
                    staged,
                    repository_id,
                    revision_id,
                    created_by,
                    settings,
                    database,
                    store,
                    verified_motor=True,
                )
            )
    return receipts


def _ingest_staged(
    staged: StagedObject,
    repository_id: UUID,
    revision_id: UUID,
    created_by: str,
    settings: Settings,
    database: RepositoryDatabase,
    store: ObjectStore,
    *,
    verified_motor: bool = False,
) -> dict[str, Any]:
    try:
        file_id = database.register_staged_file(
            repository_id,
            revision_id,
            staged,
            created_by,
        )
    except Exception:
        store.reject(staged)
        raise

    database.set_revision_status(revision_id, "scanning")
    results = (
        scan_motor_member(staged.absolute_path, staged.path, settings)
        if verified_motor
        else _scan_staged(staged, settings)
    )
    _record_results(database, file_id, results)

    if any(result.status == "failed" for result in results):
        database.mark_file_rejected(file_id, "failed")
        database.set_revision_status(revision_id, "rejected")
        store.reject(staged)
        raise UploadRejected(results)
    if any(result.status == "error" for result in results):
        database.mark_file_scan_error(file_id)
        database.set_revision_status(revision_id, "quarantined")
        raise UploadHeld(results)

    stored = store.promote(staged)
    database.mark_file_available(file_id, stored)
    database.set_revision_status(revision_id, "quarantined")
    return {
        "file_id": str(file_id),
        "repository_id": str(repository_id),
        "revision_id": str(revision_id),
        "path": staged.path,
        "size_bytes": staged.size_bytes,
        "mime_type": staged.mime_type,
        "sha256": staged.sha256,
        "storage_state": "available",
        "scan_status": "clean",
        "inspections": [asdict(result) for result in results],
    }


def process_completed_transfer(
    *,
    record: dict[str, Any],
    settings: Settings,
    database: RepositoryDatabase,
) -> dict[str, Any]:
    """Scan one completed Rust transfer and atomically publish it into immutable CAS."""

    upload_id = UUID(str(record.get("id")))
    repository_id = UUID(str(record.get("repository_id")))
    revision_id = UUID(str(record.get("revision_id")))
    repository_path = normalize_repository_path(str(record.get("path", "")))
    actual_sha256 = str(record.get("actual_sha256") or "")
    expected_sha256 = str(record.get("expected_sha256") or "")
    length = int(record.get("length", -1))
    status = str(record.get("status", ""))
    if length < 1 or actual_sha256 != expected_sha256 or len(actual_sha256) != 64:
        raise RuntimeError("transfer checksum contract is incomplete")

    upload = database.get_resumable_upload(upload_id)
    if upload is None:
        raise RuntimeError("transfer database record was not found")
    if (
        upload["repository_id"] != repository_id
        or upload["revision_id"] != revision_id
        or upload["path"] != repository_path
        or int(upload["expected_size_bytes"]) != length
        or upload["expected_sha256"] != actual_sha256
    ):
        raise RuntimeError("transfer service and database metadata disagree")
    if upload["state"] == "ready":
        return dict(upload["receipt"])

    storage_key = record.get("storage_key")
    if status == "rejected":
        file_id = upload.get("repository_file_id")
        if file_id is None:
            raise RuntimeError("rejected transfer is not bound to a repository file")
        receipt = {
            "protocol": "tus-1.0.0",
            "transfer_id": str(upload_id),
            "file_id": str(file_id),
            "sha256": actual_sha256,
            "size_bytes": length,
            "recovered_after_rejection": True,
        }
        database.reject_resumable_upload(
            upload_id,
            file_id,
            "security_or_format_gate_failed",
            receipt,
        )
        raise UploadRejected([])
    if status == "available":
        if not isinstance(storage_key, str) or not storage_key.startswith("objects/sha256/"):
            raise RuntimeError("available transfer omitted its immutable storage key")
        file_id = upload.get("repository_file_id")
        if file_id is None:
            raise RuntimeError("available transfer is not bound to a repository file")
        target = (settings.storage_root / storage_key).resolve()
        if not target.is_relative_to(settings.storage_root) or not target.is_file():
            raise RuntimeError("promoted transfer object is missing")
        stored = StoredObject(actual_sha256, storage_key, target)
        receipt = {
            "protocol": "tus-1.0.0",
            "transfer_id": str(upload_id),
            "file_id": str(file_id),
            "sha256": actual_sha256,
            "size_bytes": length,
            "storage_key": storage_key,
            "integrity": "sha256_verified",
            "recovered_after_promotion": True,
        }
        database.complete_resumable_upload(upload_id, file_id, stored, length, receipt)
        return receipt
    if status != "uploaded":
        raise RuntimeError("transfer bytes are not ready for quarantine scanning")

    payload = (settings.storage_root / "transfers" / str(upload_id) / "payload").resolve()
    expected_parent = (settings.storage_root / "transfers" / str(upload_id)).resolve()
    if payload.parent != expected_parent or not payload.is_file() or payload.is_symlink():
        raise RuntimeError("transfer quarantine payload is missing or unsafe")
    if payload.stat().st_size != length:
        raise RuntimeError("transfer quarantine size does not match its receipt")

    staged = StagedObject(
        upload_id=upload_id,
        path=repository_path,
        size_bytes=length,
        mime_type=str(record.get("mime_type") or "application/octet-stream")[:255],
        sha256=actual_sha256,
        storage_key=f"quarantine/transfers/{upload_id}/payload",
        absolute_path=payload,
    )
    _upload, file_id = database.prepare_resumable_scan(upload_id, staged)
    results = _scan_staged(staged, settings)
    _record_results(database, file_id, results)
    receipt = {
        "protocol": "tus-1.0.0",
        "transfer_id": str(upload_id),
        "file_id": str(file_id),
        "sha256": actual_sha256,
        "size_bytes": length,
        "inspections": [asdict(result) for result in results],
    }

    if any(result.status == "failed" for result in results):
        rejected = request_transfer_sync(
            settings,
            "POST",
            f"/v1/transfers/{upload_id}/reject",
        )
        if rejected.status_code >= 300:
            raise RuntimeError("failed transfer could not be removed from quarantine")
        database.reject_resumable_upload(
            upload_id,
            file_id,
            "security_or_format_gate_failed",
            receipt,
        )
        raise UploadRejected(results)
    if any(result.status == "error" for result in results):
        database.hold_resumable_upload(
            upload_id,
            file_id,
            "required_scanner_error",
            receipt,
        )
        raise UploadHeld(results)

    promoted = request_transfer_sync(
        settings,
        "POST",
        f"/v1/transfers/{upload_id}/promote",
    )
    if promoted.status_code >= 300:
        raise RuntimeError("clean transfer could not be promoted into immutable storage")
    promotion = promoted.json()
    promoted_key = promotion.get("storage_key")
    if (
        promotion.get("status") != "available"
        or promotion.get("actual_sha256") != actual_sha256
        or not isinstance(promoted_key, str)
        or not promoted_key.startswith("objects/sha256/")
    ):
        raise RuntimeError("transfer promotion receipt is invalid")
    target = (settings.storage_root / promoted_key).resolve()
    if not target.is_relative_to(settings.storage_root) or not target.is_file():
        raise RuntimeError("promoted content-addressed object is missing")
    receipt.update(
        {
            "storage_key": promoted_key,
            "integrity": "sha256_verified",
        }
    )
    stored = StoredObject(actual_sha256, promoted_key, target)
    database.complete_resumable_upload(upload_id, file_id, stored, length, receipt)
    return {
        "file_id": str(file_id),
        "repository_id": str(repository_id),
        "revision_id": str(revision_id),
        "path": repository_path,
        "size_bytes": length,
        "mime_type": staged.mime_type,
        "sha256": actual_sha256,
        "storage_state": "available",
        "scan_status": "clean",
        "receipt": receipt,
    }
