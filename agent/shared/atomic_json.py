"""
Atomic JSON file helpers.

Write via temp file + os.replace so a crash never leaves a half-written
(or concatenated) JSON file. Loads recover the first valid object when a
file is corrupted, backing up the bad bytes as *.broken.
"""

from __future__ import annotations

import json
import os
import threading
import time
from pathlib import Path
from typing import Any, Optional

_LOCKS: dict[str, threading.Lock] = {}
_LOCKS_GUARD = threading.Lock()


def _file_lock(path: Path) -> threading.Lock:
    key = str(path.resolve()) if path.exists() or path.parent.exists() else str(path)
    with _LOCKS_GUARD:
        lock = _LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _LOCKS[key] = lock
        return lock


def atomic_write_json(path: Path, data: Any, *, indent: int = 2) -> None:
    """Serialize `data` to `path` atomically (temp + os.replace) under a lock."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(data, ensure_ascii=False, indent=indent) + "\n"
    lock = _file_lock(path)
    with lock:
        tmp = path.with_suffix(path.suffix + f".tmp.{os.getpid()}.{time.time_ns()}")
        try:
            tmp.write_text(payload, encoding="utf-8")
            os.replace(tmp, path)
        finally:
            if tmp.exists():
                try:
                    tmp.unlink()
                except OSError:
                    pass


def _recover_first_object(raw: str) -> Optional[Any]:
    """Parse the first complete JSON value from possibly concatenated text."""
    decoder = json.JSONDecoder()
    text = raw.lstrip()
    if not text:
        return None
    try:
        obj, _end = decoder.raw_decode(text)
        return obj
    except json.JSONDecodeError:
        # Scan for the first '{' or '[' and try again from there
        for i, ch in enumerate(text):
            if ch in "{[":
                try:
                    obj, _end = decoder.raw_decode(text[i:])
                    return obj
                except json.JSONDecodeError:
                    continue
    return None


def load_json_file(
    path: Path,
    *,
    default: Any = None,
    recover: bool = True,
) -> Any:
    """
    Load JSON from `path`.

    On corruption (Extra data / truncated): recover the first valid object,
    rename the bad file to *.broken, rewrite a clean file, and return the
    recovered object. Never raises JSONDecodeError when recover=True.
    """
    path = Path(path)
    if not path.exists():
        return default

    lock = _file_lock(path)
    with lock:
        try:
            raw = path.read_text(encoding="utf-8")
        except OSError:
            return default

        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            if not recover:
                raise

        recovered = _recover_first_object(raw)
        broken = path.with_suffix(path.suffix + ".broken")
        try:
            # Keep a single .broken backup (overwrite older)
            if broken.exists():
                broken.unlink()
            os.replace(path, broken)
        except OSError:
            try:
                broken.write_text(raw, encoding="utf-8")
            except OSError:
                pass

        if recovered is not None:
            try:
                payload = json.dumps(recovered, ensure_ascii=False, indent=2) + "\n"
                tmp = path.with_suffix(path.suffix + f".tmp.{os.getpid()}.{time.time_ns()}")
                tmp.write_text(payload, encoding="utf-8")
                os.replace(tmp, path)
            except OSError:
                pass
            return recovered

        return default
