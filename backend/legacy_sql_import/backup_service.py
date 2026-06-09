"""Verified SQLite backups for the legacy SQL import wizard."""

from __future__ import annotations

import shutil
import sqlite3
from datetime import datetime
from pathlib import Path

__all__ = ["BackupService"]


class BackupService:
    """Create, verify, restore, and prune pre-import SQLite snapshots."""

    BACKUP_DIR = Path("data") / "backups"
    PREFIX = "pre_import_"
    RETAIN = 20

    def __init__(self, backup_dir: Path | None = None) -> None:
        self.backup_dir = Path(backup_dir) if backup_dir is not None else self.BACKUP_DIR

    def create(self, db_path: Path, lock_timeout_s: float = 10.0) -> Path:
        """Create a verified point-in-time backup using ``Connection.backup``."""

        source_path = Path(db_path).resolve()
        if not source_path.is_file():
            raise FileNotFoundError(f"Base de donnees introuvable: {source_path}")

        self.backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        target = (self.backup_dir / f"{self.PREFIX}{stamp}.sqlite3").resolve()
        suffix = 1
        while target.exists():
            target = (self.backup_dir / f"{self.PREFIX}{stamp}_{suffix}.sqlite3").resolve()
            suffix += 1

        src = sqlite3.connect(str(source_path), timeout=lock_timeout_s)
        try:
            dest = sqlite3.connect(str(target))
            try:
                src.backup(dest, pages=1024, sleep=0.250)
            finally:
                dest.close()
        finally:
            src.close()

        self.verify(target)
        self.prune()
        return target

    def verify(self, backup_path: Path) -> None:
        """Raise when ``backup_path`` is empty, unreadable, or corrupt."""

        path = Path(backup_path)
        if not path.is_file() or path.stat().st_size <= 0:
            raise ValueError(f"Sauvegarde invalide: {path}")
        conn = sqlite3.connect(str(path))
        try:
            result = conn.execute("PRAGMA integrity_check").fetchone()
            if not result or result[0] != "ok":
                raise sqlite3.DatabaseError(f"Sauvegarde corrompue: {result[0] if result else 'aucun resultat'}")
        finally:
            conn.close()

    def restore(self, backup_path: Path, db_path: Path) -> None:
        """Replace ``db_path`` with ``backup_path`` and verify the result."""

        source = Path(backup_path).resolve()
        target = Path(db_path).resolve()
        self.verify(source)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)
        self.verify(target)

    def prune(self, retain: int | None = None) -> None:
        """Retain the newest ``pre_import_*.sqlite3`` files only."""

        keep = self.RETAIN if retain is None else int(retain)
        if keep < 1:
            keep = 1
        files = sorted(
            self.backup_dir.glob(f"{self.PREFIX}*.sqlite3"),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        for path in files[keep:]:
            try:
                path.unlink()
            except OSError:
                pass
