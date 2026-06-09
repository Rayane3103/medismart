"""Unit tests for ``backend.legacy_sql_import.registry``.

Covers the public contract of task 7.3: ``acquire`` is mutually exclusive
across the in-memory map, ``release`` is idempotent, ``is_active`` reports
slot ownership, and the OS-level lock file is created next to the dump
directory and cleaned up on release.
"""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Iterator

import pytest

from backend.legacy_sql_import import registry as reg
from backend.legacy_sql_import.registry import (
    ACTIVE_IMPORTS,
    ImportAlreadyRunningError,
    ImportSession,
    acquire,
    is_active,
    release,
)


@pytest.fixture(autouse=True)
def _isolate_registry(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Point the registry at a per-test ``data/imports`` directory.

    The lock-file directory is monkey-patched to ``tmp_path/data/imports``
    so concurrent test runs (and the developer's real ``data/imports``) are
    never touched. Any leftover in-memory entry from a previous test is
    forcibly cleared before yielding.
    """
    monkeypatch.setattr(reg, "_LOCK_DIR", tmp_path / "data" / "imports")
    # Defensive cleanup in case a previous test crashed mid-acquire.
    ACTIVE_IMPORTS.clear()
    if reg._lock_handle is not None:  # pragma: no cover - defensive
        try:
            reg._release_os_lock(reg._lock_handle, reg._lock_path)  # type: ignore[arg-type]
        except Exception:
            pass
        reg._lock_handle = None
        reg._lock_path = None
    yield
    # Post-test cleanup: release whatever the test left behind.
    for sid in list(ACTIVE_IMPORTS.keys()):
        release(sid)


def test_acquire_returns_session_with_unset_event() -> None:
    """``acquire`` returns a fresh ``ImportSession`` ready for the worker."""
    session = acquire("abc123")

    assert isinstance(session, ImportSession)
    assert session.session_id == "abc123"
    assert isinstance(session.cancel_event, threading.Event)
    assert not session.cancel_event.is_set()
    assert session.progress_state is None
    assert session.job_id is None
    assert is_active("abc123")


def test_acquire_rejects_concurrent_session() -> None:
    """A second ``acquire`` while a slot is held raises 409-mapped error."""
    acquire("first")

    with pytest.raises(ImportAlreadyRunningError):
        acquire("second")

    # The original slot is untouched after a failed acquire.
    assert is_active("first")
    assert not is_active("second")


def test_acquire_rejects_empty_session_id() -> None:
    """Empty ``session_id`` is a programming error, not a 409."""
    with pytest.raises(ValueError):
        acquire("")


def test_release_is_idempotent_for_unknown_session() -> None:
    """``release`` on a never-acquired id is a silent no-op."""
    # Should not raise even though nothing was acquired.
    release("never-existed")
    assert not is_active("never-existed")


def test_release_clears_in_memory_slot_and_lock_file() -> None:
    """``release`` frees both the in-memory map and the OS-level lock file."""
    acquire("abc123")
    lock_dir = reg._LOCK_DIR
    lock_path = lock_dir / ".import.lock"
    # The lock file was created on acquire.
    assert lock_path.exists()

    release("abc123")

    assert not is_active("abc123")
    # After release the registry is free for a fresh acquire.
    second = acquire("def456")
    assert second.session_id == "def456"


def test_release_for_wrong_session_id_does_not_clear_active_slot() -> None:
    """Releasing an unrelated id leaves the held slot intact (no leaks)."""
    acquire("real")

    release("not-the-real-one")

    # The real slot is still held; a concurrent acquire still fails.
    assert is_active("real")
    with pytest.raises(ImportAlreadyRunningError):
        acquire("other")


def test_is_active_returns_false_for_empty_string() -> None:
    """Empty ``session_id`` is never reported as active even if a slot exists."""
    acquire("real")
    assert is_active("real")
    assert not is_active("")
