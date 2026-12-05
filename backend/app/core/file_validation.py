"""Magic-byte validation for uploaded project attachments."""

import re
import zipfile
from typing import BinaryIO, NoReturn

from app.core.errors import AppError
from app.extraction.inspect import looks_like_pdf

_DANGEROUS_PREFIXES = (
    b"MZ",
    b"\x7fELF",
    b"\xfe\xed\xfa\xce",
    b"\xce\xfa\xed\xfe",
    b"\xfe\xed\xfa\xcf",
    b"\xcf\xfa\xed\xfe",
    b"\xca\xfe\xba\xbe",
    b"#!",
)

_ACTIVE_WEB_PREFIXES = (b"<html", b"<!doctype html", b"<script", b"<svg")
_ZIP_MAGICS = (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")
_OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_MOV_ATOMS = (b"ftyp", b"moov", b"mdat", b"wide", b"free", b"skip")


def _reject() -> NoReturn:
    raise AppError(422, "file_type_not_allowed", "file content does not match its extension")


def _is_text(head: bytes) -> bool:
    if b"\x00" in head:
        return False
    max_trim = 3 if len(head) == 4096 else 0
    for encoding in ("utf-8", "cp949"):
        for trim in range(max_trim + 1):
            sample = head[: len(head) - trim] if trim else head
            try:
                sample.decode(encoding)
                return True
            except UnicodeDecodeError:
                continue
    return False


def validate_attachment_bytes(ext: str, head: bytes) -> None:
    if not head:
        raise AppError(422, "file_type_not_allowed", "empty files are not allowed")

    if head.startswith(_DANGEROUS_PREFIXES):
        _reject()

    stripped = head.lstrip(b"\xef\xbb\xbf \t\r\n").lower()
    if stripped.startswith(_ACTIVE_WEB_PREFIXES):
        _reject()

    if ext == ".pdf":
        ok = looks_like_pdf(head)
    elif ext == ".png":
        ok = head.startswith(b"\x89PNG\r\n\x1a\n")
    elif ext in {".jpg", ".jpeg"}:
        ok = head.startswith(b"\xff\xd8\xff")
    elif ext == ".gif":
        ok = head.startswith((b"GIF87a", b"GIF89a"))
    elif ext == ".webp":
        ok = len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    elif ext in {".zip", ".docx", ".xlsx", ".pptx", ".hwpx", ".apk", ".ipa"}:
        ok = head.startswith(_ZIP_MAGICS)
    elif ext == ".fig":
        ok = head.startswith(_ZIP_MAGICS) or head.startswith(b"fig-kiwi")
    elif ext == ".doc":
        ok = head.startswith(_OLE_MAGIC) or head.lstrip().startswith(b"{\\rtf")
    elif ext in {".xls", ".ppt"}:
        ok = head.startswith(_OLE_MAGIC)
    elif ext == ".hwp":
        ok = head.startswith((_OLE_MAGIC, b"HWP Document File"))
    elif ext == ".mp4":
        ok = len(head) >= 12 and head[4:8] == b"ftyp"
    elif ext == ".mov":
        ok = len(head) >= 12 and head[4:8] in _MOV_ATOMS
    elif ext == ".mp3":
        ok = head.startswith(b"ID3") or (len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0)
    elif ext == ".wav":
        ok = len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WAVE"
    elif ext == ".psd":
        ok = head.startswith(b"8BPS")
    elif ext == ".ai":
        ok = looks_like_pdf(head) or head.lstrip().startswith(b"%!PS-Adobe")
    elif ext == ".txt":
        ok = _is_text(head)
    else:
        ok = False

    if not ok:
        _reject()


def validate_app_package(ext: str, stream: BinaryIO) -> None:
    """Inspect archive entries without extracting or executing app packages."""
    if ext not in {".apk", ".ipa"}:
        return
    try:
        with zipfile.ZipFile(stream) as archive:
            names = archive.namelist()
            if ext == ".apk":
                valid = "AndroidManifest.xml" in names
            else:
                valid = any(re.fullmatch(r"Payload/[^/]+\.app/Info\.plist", name) for name in names)
    except (OSError, zipfile.BadZipFile, zipfile.LargeZipFile):
        _reject()
    if not valid:
        _reject()
