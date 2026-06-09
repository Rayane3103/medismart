"""Selective legacy SQL import package public entry points."""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from pathlib import Path
from typing import Any, Iterable

from .categories import ENTITY_CATEGORIES
from .migrations import ensure_legacy_sql_schema
from .scan_service import ScanService
from .worker import ImportWorker, ProgressState

__all__ = ["run_cli_legacy_import", "run_default_plan_import"]


def _db_path() -> Path:
    root = Path(os.environ.get("CARDIO_APP_ROOT") or Path(__file__).resolve().parents[2]).resolve()
    data = Path(os.environ.get("CARDIO_DATA_DIR") or (root / "data")).resolve()
    return data / "cardiologie.sqlite3"


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(_db_path()))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def _make_job(dump_path: Path, selected: list[str], session_id: str) -> int:
    with _connect() as conn:
        ensure_legacy_sql_schema(conn)
        cur = conn.execute(
            """INSERT INTO import_jobs
               (source_type, source_name, status, selected_categories, session_id, dump_filename, created_at)
               VALUES ('legacy_sql', ?, 'pending', ?, ?, ?, CURRENT_TIMESTAMP)""",
            (dump_path.name, json.dumps(selected, ensure_ascii=False), session_id, dump_path.name),
        )
        conn.commit()
        return int(cur.lastrowid)


def _run_programmatic(dump_path: Path, categories: Iterable[str], user_id: int = 1) -> dict[str, Any]:
    path = Path(dump_path)
    report = ScanService().scan(path)
    selected = list(categories)
    job_id = _make_job(path, selected, report.session_id)
    progress = ProgressState(report.session_id)
    return ImportWorker(
        job_id=job_id,
        session_id=report.session_id,
        plan={"selected_categories": selected},
        dump_path=path,
        db_path=_db_path(),
        user_id=user_id,
        cancel_event=threading.Event(),
        progress_state=progress,
    ).run()


def run_cli_legacy_import(dump_path: Path, categories: Iterable[str]) -> int:
    """Run the selective importer from a CLI shim."""

    result = _run_programmatic(Path(dump_path), categories)
    return 0 if result.get("status") == "done" else 1


def run_default_plan_import(dump_path: Path) -> dict[str, Any]:
    """Run every fully supported category with default conflict behavior."""

    categories = []
    for info in ENTITY_CATEGORIES.values():
        if info.status == "Supporté" and info.name not in categories:
            categories.append(info.name)
    return _run_programmatic(Path(dump_path), categories)
