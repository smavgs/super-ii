from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .settings import Settings


@dataclass(frozen=True, slots=True)
class ScanResult:
    scanner: str
    status: str
    tool_version: str | None
    result: dict[str, Any]

    @property
    def passed(self) -> bool:
        return self.status == "passed"


def scanner_readiness(settings: Settings) -> dict[str, bool]:
    """Verify required scanner commands, including a live clamd ping."""

    clamav = shutil.which(settings.clamav_command)
    clamav_ready = False
    if clamav is not None:
        arguments = [clamav, "--ping=1:1"]
        if settings.clamav_config_file is not None:
            arguments.append(f"--config-file={settings.clamav_config_file}")
        try:
            process = subprocess.run(
                arguments,
                check=False,
                capture_output=True,
                text=True,
                timeout=5,
            )
            clamav_ready = process.returncode == 0
        except (OSError, subprocess.SubprocessError):
            clamav_ready = False
    return {
        "clamav": clamav_ready,
        "gitleaks": _version(settings.gitleaks_command) is not None,
    }


def _version(command: str, arguments: tuple[str, ...] = ()) -> str | None:
    executable = shutil.which(command)
    if executable is None:
        return None
    try:
        process = subprocess.run(
            [executable, *arguments, "--version"],
            check=False,
            capture_output=True,
            text=True,
            timeout=15,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if process.returncode != 0:
        return None
    line = (process.stdout or process.stderr).strip().splitlines()
    return line[0][:200] if line else None


def scan_clamav(path: Path, settings: Settings) -> ScanResult:
    executable = shutil.which(settings.clamav_command)
    version_arguments = (
        (f"--config-file={settings.clamav_config_file}",)
        if settings.clamav_config_file is not None
        else ()
    )
    version = _version(settings.clamav_command, version_arguments)
    if executable is None:
        return ScanResult(
            scanner="clamav",
            status="error",
            tool_version=None,
            result={"reason": "scanner_unavailable"},
        )
    try:
        arguments = [executable, "--no-summary"]
        if settings.clamav_config_file is not None:
            arguments.append(f"--config-file={settings.clamav_config_file}")
            if Path(executable).name == "clamdscan":
                # A TCP clamd must receive bytes from the client. Sending a host path
                # would otherwise ask the isolated daemon to read outside its container.
                arguments.append("--stream")
        if Path(executable).name == "clamdscan" and settings.clamav_config_file is None:
            arguments.append("--fdpass")
        arguments.append(str(path))
        process = subprocess.run(
            arguments,
            check=False,
            capture_output=True,
            text=True,
            timeout=settings.command_timeout_seconds,
        )
    except subprocess.TimeoutExpired:
        return ScanResult("clamav", "error", version, {"reason": "timeout"})
    except OSError:
        return ScanResult("clamav", "error", version, {"reason": "execution_error"})

    if process.returncode == 0:
        return ScanResult("clamav", "passed", version, {"clean": True})
    if process.returncode == 1:
        return ScanResult(
            "clamav",
            "failed",
            version,
            {"clean": False, "reason": "malware_detected"},
        )
    return ScanResult(
        "clamav",
        "error",
        version,
        {"reason": "scanner_error", "exit_code": process.returncode},
    )


def scan_gitleaks(path: Path, settings: Settings) -> ScanResult:
    executable = shutil.which(settings.gitleaks_command)
    version = _version(settings.gitleaks_command)
    if executable is None:
        return ScanResult(
            scanner="gitleaks",
            status="error",
            tool_version=None,
            result={"reason": "scanner_unavailable"},
        )

    with tempfile.TemporaryDirectory(prefix="superii-gitleaks-") as report_directory:
        report_path = Path(report_directory) / "report.json"
        try:
            process = subprocess.run(
                [
                    executable,
                    "dir",
                    "--no-banner",
                    "--redact=100",
                    "--report-format=json",
                    f"--report-path={report_path}",
                    str(path),
                ],
                check=False,
                capture_output=True,
                text=True,
                timeout=settings.command_timeout_seconds,
            )
        except subprocess.TimeoutExpired:
            return ScanResult("gitleaks", "error", version, {"reason": "timeout"})
        except OSError:
            return ScanResult("gitleaks", "error", version, {"reason": "execution_error"})

        findings: list[dict[str, Any]] = []
        if report_path.exists():
            try:
                parsed = json.loads(report_path.read_text(encoding="utf-8"))
                if isinstance(parsed, list):
                    findings = parsed
            except (json.JSONDecodeError, OSError):
                return ScanResult(
                    "gitleaks",
                    "error",
                    version,
                    {"reason": "invalid_scanner_report"},
                )

        if process.returncode == 0 and not findings:
            return ScanResult("gitleaks", "passed", version, {"findings": 0})
        if process.returncode == 1 or findings:
            return ScanResult(
                "gitleaks",
                "failed",
                version,
                {"findings": len(findings), "reason": "secret_detected"},
            )
        return ScanResult(
            "gitleaks",
            "error",
            version,
            {"reason": "scanner_error", "exit_code": process.returncode},
        )


def scan_gitleaks_document(
    document: dict[str, Any],
    settings: Settings,
    *,
    mode: str,
) -> ScanResult:
    """Scan bounded structured metadata instead of opaque numeric tensor bytes."""

    encoded = json.dumps(
        document,
        ensure_ascii=True,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    with tempfile.TemporaryDirectory(prefix="superii-gitleaks-document-") as directory:
        source = Path(directory) / "structured-metadata.json"
        source.write_bytes(encoded)
        result = scan_gitleaks(source, settings)
    return ScanResult(
        scanner=result.scanner,
        status=result.status,
        tool_version=result.tool_version,
        result={
            **result.result,
            "mode": mode,
            "scanned_bytes": len(encoded),
        },
    )


UNSAFE_SERIALIZATION_SUFFIXES = {
    ".bin",
    ".ckpt",
    ".joblib",
    ".pickle",
    ".pkl",
    ".pt",
    ".pth",
}


def enforce_format_policy(repository_path: str) -> ScanResult:
    suffix = Path(repository_path).suffix.lower()
    if suffix in UNSAFE_SERIALIZATION_SUFFIXES:
        return ScanResult(
            scanner="format_policy",
            status="failed",
            tool_version="superii-1",
            result={
                "reason": "unsafe_executable_serialization",
                "suffix": suffix,
                "accepted_model_format": "safetensors",
            },
        )
    return ScanResult(
        scanner="format_policy",
        status="passed",
        tool_version="superii-1",
        result={"suffix": suffix or None},
    )


def scan_motor_member(path: Path, name: str, settings: Settings) -> list[ScanResult]:
    """Only used by the offline import of the independently authenticated package."""
    from . import motor_package as motor

    if name not in motor.MEMBERS or motor.file_identity(path) != motor.MEMBERS[name]:
        raise ValueError("unrecognized release member")
    evidence = {
        "archive_sha256": motor.ARCHIVE_SHA256,
        "path": name,
        "sha256": motor.MEMBERS[name][1],
    }
    policy = ScanResult("format_policy", "passed", motor.FORMAT_VERSION, evidence)
    if name == "package.json":
        descriptor = motor.checked_descriptor(path)
        # The exact tokenizer checksum is misclassified as a key. Replace only this
        # verified value. All keys, other values and the original bytes remain intact.
        descriptor["sha256"]["tokenizer.json"] = "verified-digest"
        leaks = scan_gitleaks_document(
            descriptor, settings, mode="signed-motor-descriptor-verified-tokenizer-digest"
        )
    else:
        leaks = scan_gitleaks(path, settings)
    return [policy, _scan_signed_payload(path, settings), leaks]


def _scan_signed_payload(path: Path, settings: Settings) -> ScanResult:
    """Do not accept a skipped large file or a partial malware scan."""
    executable = shutil.which("clamscan")
    version = _version("clamscan")
    if not executable or not version:
        return ScanResult("clamav", "error", version, {"reason": "scanner_unavailable"})
    try:
        with path.open("rb") as stream:
            process = subprocess.run(
                [
                    executable,
                    "--max-filesize=1200M",
                    "--max-scansize=1500M",
                    "--alert-exceeds-max=yes",
                    "-",
                ],
                stdin=stream,
                capture_output=True,
                timeout=max(720, settings.command_timeout_seconds),
                check=False,
                env={**os.environ, "LC_ALL": "C"},
            )
            complete = stream.tell() == path.stat().st_size
    except (OSError, subprocess.SubprocessError):
        return ScanResult("clamav", "error", version, {"reason": "scan_incomplete"})
    if process.returncode == 1:
        return ScanResult("clamav", "failed", version, {"reason": "malware_or_limit_detected"})
    if (
        process.returncode
        or not complete
        or not re.search(rb"Known viruses:\s+[1-9]", process.stdout)
        or b"stdin: OK" not in process.stdout
        or b"Infected files: 0" not in process.stdout
        or not re.search(rb"Scanned files:\s+[1-9]", process.stdout)
        or process.stderr.strip()
    ):
        return ScanResult("clamav", "error", version, {"reason": "scan_incomplete"})
    return ScanResult(
        "clamav", "passed", version, {"clean": True, "stream_bytes": path.stat().st_size}
    )
