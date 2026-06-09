"""Authorization and audit helpers for the legacy SQL import wizard."""

from __future__ import annotations

import json
import os
import sqlite3
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import Header, HTTPException

__all__ = ["require_doctor_or_admin", "audit_start", "audit_finish"]


FORBIDDEN_DETAIL = "Accès refusé : seuls les rôles 'doctor' et 'admin' peuvent importer"
AUDIT_FAILURE_DETAIL = "Échec de l'écriture du journal d'audit"


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def _db_path() -> Path:
    root = Path(os.environ.get("CARDIO_APP_ROOT") or Path(__file__).resolve().parents[2]).resolve()
    data = Path(os.environ.get("CARDIO_DATA_DIR") or (root / "data")).resolve()
    return data / "cardiologie.sqlite3"


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(_db_path()))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def _parse_local_token(value: str) -> int | None:
    token = value.strip()
    if token.lower().startswith("bearer "):
        token = token.split(" ", 1)[1].strip()
    # Login/register currently emit local-<user_id>-<uuid>.
    parts = token.split("-")
    if len(parts) >= 3 and parts[0] == "local" and parts[1].isdigit():
        return int(parts[1])
    return None


def require_doctor_or_admin(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    """FastAPI dependency allowing only authenticated doctor/admin users."""

    user_id = _parse_local_token(authorization or "")
    if user_id is None:
        raise HTTPException(status_code=401, detail="Authentification requise")
    with _connect() as conn:
        row = conn.execute(
            "SELECT id, role, doctor_name FROM users WHERE id=? LIMIT 1",
            (user_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=401, detail="Authentification requise")
    role = str(row["role"] or "")
    if role not in {"doctor", "admin"}:
        raise HTTPException(status_code=403, detail=FORBIDDEN_DETAIL)
    return {"id": int(row["id"]), "role": role, "doctor_name": row["doctor_name"]}


def _insert_audit(conn: sqlite3.Connection, user_id: int, action: str, job_id: int, detail: dict[str, Any]) -> None:
    conn.execute(
        "INSERT INTO audit_log (user_id, action, entity, entity_id, detail, created_at) "
        "VALUES (?, ?, 'import_jobs', ?, ?, ?)",
        (user_id, action, job_id, json.dumps(detail, ensure_ascii=False), _now()),
    )


def audit_start(
    conn: sqlite3.Connection,
    job_id: int,
    user_id: int,
    dump_filename: str,
    selected_categories: list[str],
) -> None:
    """Insert the start audit row or mark the job as error and raise."""

    try:
        conn.execute("BEGIN IMMEDIATE")
        _insert_audit(
            conn,
            user_id,
            "legacy_sql_import_started",
            job_id,
            {"dump": dump_filename[:255], "categories": selected_categories},
        )
        conn.commit()
    except Exception as exc:
        conn.rollback()
        conn.execute("UPDATE import_jobs SET status='error', errors=? WHERE id=?", (AUDIT_FAILURE_DETAIL, job_id))
        conn.commit()
        raise HTTPException(status_code=500, detail=AUDIT_FAILURE_DETAIL) from exc


def audit_finish(
    conn: sqlite3.Connection,
    job_id: int,
    user_id: int,
    status: str,
    per_category: dict[str, Any],
) -> None:
    """Insert the finish audit row, retrying short transient failures."""

    last_exc: Exception | None = None
    for _ in range(3):
        try:
            _insert_audit(
                conn,
                user_id,
                "legacy_sql_import_finished",
                job_id,
                {"status": status, "counters": per_category},
            )
            conn.commit()
            return
        except Exception as exc:  # pragma: no cover - depends on timing/locks
            conn.rollback()
            last_exc = exc
            time.sleep(0.2)
    conn.execute("UPDATE import_jobs SET status='error', errors=? WHERE id=?", (AUDIT_FAILURE_DETAIL, job_id))
    conn.commit()
    raise RuntimeError(AUDIT_FAILURE_DETAIL) from last_exc
