"""FastAPI router for the selective legacy SQL import wizard."""

from __future__ import annotations

import json
import os
import re
import shutil
import threading
from dataclasses import asdict, is_dataclass
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile

from .auth import require_doctor_or_admin
from .conflict_detector import ConflictDetector, ConflictReport
from .migrations import ensure_legacy_sql_schema
from .registry import ACTIVE_IMPORTS, ImportAlreadyRunningError, acquire, release
from .scan_service import ScanService
from .worker import ImportWorker, ProgressState

router = APIRouter(
    prefix="/api/import/legacy-sql",
    tags=["legacy-sql-import"],
    dependencies=[Depends(require_doctor_or_admin)],
)

MAX_UPLOAD_BYTES = 524_288_000
IMPORT_DIR = Path("data") / "imports"


def _db_path() -> Path:
    root = Path(os.environ.get("CARDIO_APP_ROOT") or Path(__file__).resolve().parents[2]).resolve()
    data = Path(os.environ.get("CARDIO_DATA_DIR") or (root / "data")).resolve()
    return data / "cardiologie.sqlite3"


def _connect() -> Any:
    import sqlite3

    conn = sqlite3.connect(str(_db_path()))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def _jsonable(value: Any) -> Any:
    if is_dataclass(value):
        return asdict(value)
    if isinstance(value, list):
        return [_jsonable(v) for v in value]
    if isinstance(value, tuple):
        return [_jsonable(v) for v in value]
    if isinstance(value, dict):
        return {k: _jsonable(v) for k, v in value.items()}
    return value


def _safe_session_path(session_id: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{32}", session_id or ""):
        raise HTTPException(status_code=400, detail="session_id invalide")
    base = IMPORT_DIR.resolve()
    base.mkdir(parents=True, exist_ok=True)
    target = (base / f"{session_id}.sql").resolve()
    if target.parent != base:
        raise HTTPException(status_code=400, detail="Chemin invalide")
    return target


@router.post("/scan")
async def scan_dump(
    request: Request,
    file: UploadFile = File(...),
    user: dict[str, Any] = Depends(require_doctor_or_admin),
) -> dict[str, Any]:
    content_length = request.headers.get("content-length")
    if content_length and int(content_length) > MAX_UPLOAD_BYTES + 2048:
        raise HTTPException(status_code=413, detail="Fichier trop volumineux (max 500 MB)")
    if not (file.filename or "").lower().endswith(".sql"):
        raise HTTPException(status_code=400, detail="Seuls les fichiers .sql sont acceptes")

    IMPORT_DIR.mkdir(parents=True, exist_ok=True)
    tmp_path = IMPORT_DIR / f"upload_{threading.get_ident()}.tmp"
    total = 0
    try:
        with tmp_path.open("wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="Fichier trop volumineux (max 500 MB)")
                out.write(chunk)
        if total < 1:
            raise HTTPException(status_code=400, detail="Le fichier est vide")
        report = ScanService().scan(tmp_path)
        final_path = _safe_session_path(report.session_id)
        shutil.move(str(tmp_path), str(final_path))
        return {"session_id": report.session_id, "scan_report": _jsonable(report)}
    finally:
        try:
            if tmp_path.exists():
                tmp_path.unlink()
        except OSError:
            pass


@router.post("/detect-conflicts")
def detect_conflicts(body: dict[str, Any], user: dict[str, Any] = Depends(require_doctor_or_admin)) -> dict[str, Any]:
    session_id = str(body.get("session_id") or "")
    selected = list(body.get("selected_categories") or [])
    dump_path = _safe_session_path(session_id)
    if dump_path.stat().st_size > 20 * 1024 * 1024:
        return _jsonable(ConflictReport())
    detector = ConflictDetector(_db_path(), dump_path=dump_path)
    report = detector.detect(selected, session_id)
    return _jsonable(report)


@router.get("/active")
def active_import(user: dict[str, Any] = Depends(require_doctor_or_admin)) -> dict[str, Any]:
    if ACTIVE_IMPORTS:
        session_id, session = next(iter(ACTIVE_IMPORTS.items()))
        snapshot = session.progress_state.snapshot() if session.progress_state is not None else {}
        return {
            "active": True,
            "session_id": session_id,
            "job_id": session.job_id,
            "started_at": session.started_at,
            "status": snapshot,
        }
    return {"active": False}


@router.post("/start")
def start_import(body: dict[str, Any], user: dict[str, Any] = Depends(require_doctor_or_admin)) -> dict[str, Any]:
    session_id = str(body.get("session_id") or "")
    dump_path = _safe_session_path(session_id)
    selected = list(body.get("selected_categories") or [])
    try:
        session = acquire(session_id)
    except ImportAlreadyRunningError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    progress = ProgressState(session_id=session_id)
    session.progress_state = progress
    with _connect() as conn:
        ensure_legacy_sql_schema(conn)
        cur = conn.execute(
            """INSERT INTO import_jobs
               (source_type, source_name, status, selected_categories, session_id, dump_filename, created_at)
               VALUES ('legacy_sql', ?, 'pending', ?, ?, ?, CURRENT_TIMESTAMP)""",
            (dump_path.name, json.dumps(selected, ensure_ascii=False), session_id, dump_path.name),
        )
        conn.commit()
        job_id = int(cur.lastrowid)
    session.job_id = job_id
    plan = {
        "selected_categories": selected,
        "conflict_resolutions": body.get("conflict_resolutions") or {},
        "category_default_actions": body.get("category_default_actions") or {},
    }

    def _run() -> None:
        try:
            ImportWorker(
                job_id=job_id,
                session_id=session_id,
                plan=plan,
                dump_path=dump_path,
                db_path=_db_path(),
                user_id=int(user.get("id") or 1),
                cancel_event=session.cancel_event,
                progress_state=progress,
            ).run()
        finally:
            release(session_id)
            try:
                dump_path.unlink()
            except OSError:
                pass

    threading.Thread(target=_run, daemon=True).start()
    return {"job_id": job_id, "status": "started"}


@router.get("/status/{session_id}")
def status(session_id: str, user: dict[str, Any] = Depends(require_doctor_or_admin)) -> dict[str, Any]:
    session = ACTIVE_IMPORTS.get(session_id)
    if session and session.progress_state is not None:
        return session.progress_state.snapshot()
    with _connect() as conn:
        row = conn.execute("SELECT * FROM import_jobs WHERE session_id=? ORDER BY id DESC LIMIT 1", (session_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Import introuvable")
        if row["status"] in {"pending", "running", "rolling_back"}:
            errors = json.dumps(
                {
                    "trigger": "orphaned_worker",
                    "reason": "Le processus d'import n'est plus actif.",
                },
                ensure_ascii=False,
            )
            conn.execute(
                "UPDATE import_jobs SET status='failed', errors=?, finished_at=CURRENT_TIMESTAMP WHERE id=?",
                (errors, row["id"]),
            )
            conn.commit()
            return {
                "session_id": session_id,
                "status": "failed",
                "phase": "failed",
                "message": "Import interrompu: le processus d'import n'est plus actif.",
                "job_id": row["id"],
                "per_category": json.loads(row["per_category_counters"] or "{}"),
            }
    return {"session_id": session_id, "status": row["status"], "phase": row["status"], "job_id": row["id"], "per_category": json.loads(row["per_category_counters"] or "{}")}


@router.post("/cancel/{session_id}")
def cancel(session_id: str, user: dict[str, Any] = Depends(require_doctor_or_admin)) -> dict[str, Any]:
    session = ACTIVE_IMPORTS.get(session_id)
    if session:
        session.cancel_event.set()
    return {"acknowledged": True}


@router.get("/report/{job_id}")
def report(job_id: int, user: dict[str, Any] = Depends(require_doctor_or_admin)) -> dict[str, Any]:
    with _connect() as conn:
        row = conn.execute("SELECT * FROM import_jobs WHERE id=?", (job_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Rapport introuvable")
        data = dict(row)
        data["per_category"] = json.loads(data.get("per_category_counters") or "{}")
        data["errors_count"] = conn.execute("SELECT COUNT(*) AS n FROM import_logs WHERE job_id=? AND action='error'", (job_id,)).fetchone()["n"]
        return data


@router.get("/errors/{job_id}")
def errors(job_id: int, page: int = 1, size: int = 50, user: dict[str, Any] = Depends(require_doctor_or_admin)) -> dict[str, Any]:
    page = max(1, int(page))
    size = min(200, max(1, int(size)))
    offset = (page - 1) * size
    with _connect() as conn:
        total = conn.execute("SELECT COUNT(*) AS n FROM import_logs WHERE job_id=? AND action='error'", (job_id,)).fetchone()["n"]
        rows = conn.execute(
            "SELECT * FROM import_logs WHERE job_id=? AND action='error' ORDER BY row_index ASC LIMIT ? OFFSET ?",
            (job_id, size, offset),
        ).fetchall()
    return {"page": page, "size": size, "total": total, "rows": [dict(r) for r in rows]}
