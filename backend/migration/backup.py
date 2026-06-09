"""Database backup utilities for safe import."""
from __future__ import annotations

import shutil
import sqlite3
import time
from datetime import datetime
from pathlib import Path


class LockAcquisitionTimeoutError(Exception):
    """Raised when the source database lock cannot be acquired within the
    configured timeout while preparing a connection-based backup."""


def create_backup(db_path: Path, backups_dir: Path, label: str = "pre_import") -> Path:
    """Copy the SQLite DB to backups dir. Returns the backup path."""
    backups_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_path = backups_dir / f"backup_{label}_{ts}.sqlite3"
    shutil.copy2(db_path, backup_path)
    return backup_path


def list_import_backups(backups_dir: Path) -> list[dict]:
    if not backups_dir.exists():
        return []
    files = sorted(backups_dir.glob("backup_pre_import_*.sqlite3"), reverse=True)
    return [
        {"filename": f.name, "path": str(f), "size_mb": round(f.stat().st_size / 1_048_576, 2),
         "created": datetime.fromtimestamp(f.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S")}
        for f in files[:20]
    ]


def restore_backup(backup_path: Path, db_path: Path) -> None:
    """Restore a backup to the DB path (emergency rollback)."""
    if not backup_path.exists():
        raise FileNotFoundError(f"Sauvegarde introuvable: {backup_path}")
    shutil.copy2(backup_path, db_path)


def connection_backup(
    src_path: Path,
    dest_path: Path,
    lock_timeout_s: float = 10.0,
) -> None:
    """Produce a consistent point-in-time SQLite snapshot using the
    `sqlite3.Connection.backup` binding.

    Unlike the file-copy based :func:`create_backup`, this variant is safe
    while WAL is active and while writers hold the database — it acquires a
    proper read snapshot via ``BEGIN IMMEDIATE`` on the source connection and
    streams pages into ``dest_path`` using ``Connection.backup`` with
    ``pages=1024`` and ``sleep=0.250``.

    Parameters
    ----------
    src_path:
        Path to the source SQLite database file. Must exist.
    dest_path:
        Path where the backup will be written. Parent directories are created
        if missing. Any existing file at this path is overwritten.
    lock_timeout_s:
        Maximum number of seconds to wait while acquiring the read snapshot
        lock on the source database. Defaults to 10.0 s per Requirement 5.1.

    Raises
    ------
    FileNotFoundError
        If ``src_path`` does not exist.
    LockAcquisitionTimeoutError
        If the source database lock cannot be acquired within
        ``lock_timeout_s`` seconds.
    sqlite3.DatabaseError
        For any other SQLite-level failure during the backup.
    """
    src_path = Path(src_path)
    dest_path = Path(dest_path)

    if not src_path.exists():
        raise FileNotFoundError(f"Base source introuvable: {src_path}")

    dest_path.parent.mkdir(parents=True, exist_ok=True)
    if dest_path.exists():
        dest_path.unlink()

    # Open the source connection.
    # ``isolation_level=None`` puts pysqlite in autocommit mode so we control
    # transactions explicitly via ``BEGIN IMMEDIATE``. The ``timeout`` here is
    # the per-statement busy timeout used by the pysqlite driver while the
    # underlying SQLite engine waits for a lock.
    src_conn = sqlite3.connect(
        str(src_path),
        timeout=lock_timeout_s,
        isolation_level=None,
    )
    try:
        # Acquire a read snapshot. ``BEGIN IMMEDIATE`` reserves the database
        # for this connection so the page set we hand to ``Connection.backup``
        # is internally consistent with WAL/SHM. We bound the wait ourselves
        # by retrying within the lock-acquisition deadline so we can raise a
        # dedicated error on timeout.
        deadline = time.monotonic() + max(0.0, lock_timeout_s)
        while True:
            try:
                src_conn.execute("BEGIN IMMEDIATE")
                break
            except sqlite3.OperationalError as exc:
                # ``database is locked`` and ``database is busy`` are the
                # expected lock-contention messages on SQLite.
                msg = str(exc).lower()
                if "lock" not in msg and "busy" not in msg:
                    raise
                if time.monotonic() >= deadline:
                    raise LockAcquisitionTimeoutError(
                        f"Impossible d'acquérir le verrou de la base source "
                        f"dans le délai imparti ({lock_timeout_s:.1f} s): {exc}"
                    ) from exc
                time.sleep(0.05)

        dest_conn = sqlite3.connect(str(dest_path))
        try:
            # Stream the snapshot in 1024-page chunks, sleeping 250 ms between
            # batches so concurrent writers can make progress on the source.
            src_conn.backup(dest_conn, pages=1024, sleep=0.250)
        finally:
            dest_conn.close()

        # Release the read snapshot. The backup API does not write to the
        # source, so we end the transaction with a no-op COMMIT.
        try:
            src_conn.execute("COMMIT")
        except sqlite3.OperationalError:
            # No active transaction — already released.
            pass
    finally:
        src_conn.close()
