"""Background import worker for the legacy SQL import wizard."""

from __future__ import annotations

import json
import secrets
import sqlite3
import threading
from dataclasses import asdict, dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable

from backend.migration.importer import _upsert_link, compute_checksum, now_iso

from .auth import audit_finish, audit_start
from .backup_service import BackupService
from .categories import classify
from .dates import parse_legacy_date
from .migrations import ensure_legacy_sql_schema
from .parser import LegacyMysqlParser, ParsedRow, _INSERT_INTO_RE, _statement_terminates
from .scan_service import _count_insert_rows_fast

__all__ = ["CategoryProgress", "ProgressState", "ImportWorker"]


SUPPORTED_SOURCE_TABLES = {
    "Patients": ["patient"],
    "Antécédents": ["antecedent"],
    "AntÃ©cÃ©dents": ["antecedent"],
    "Consultations": ["consultation"],
    "Rendez_Vous": ["rdvtable", "appointments"],
    "Motifs_Visite": ["motif"],
    "Médicaments": ["medicine"],
    "MÃ©dicaments": ["medicine"],
    "Ordonnances": ["ordonnance"],
    "Courriers": ["courrier"],
    "Examens": ["examenpatientstore"],
    "Configuration_Cabinet": ["configuration"],
}

IMPORT_CATEGORY_ORDER = [
    "Patients",
    "Antécédents",
    "Consultations",
    "Motifs_Visite",
    "Médicaments",
    "Ordonnances",
    "Courriers",
    "Examens",
    "Rendez_Vous",
    "Configuration_Cabinet",
    "Autre",
]


def _category_sort_key(category: str) -> tuple[int, str]:
    normalized = _canonical_category(category)
    try:
        return (IMPORT_CATEGORY_ORDER.index(normalized), category)
    except ValueError:
        return (len(IMPORT_CATEGORY_ORDER), category)


def _canonical_category(category: str) -> str:
    text = str(category or "")
    normalized = (
        text.replace("Ã©", "é")
        .replace("ÃƒÂ©", "é")
        .replace("Ã¨", "è")
        .replace("ÃƒÂ¨", "è")
        .replace("?", "é")
    )
    lowered = normalized.lower()
    if lowered.startswith("ant"):
        return "Antécédents"
    if "dicament" in lowered or "décament" in lowered:
        return "Médicaments"
    return normalized


def _source_tables_for(category: str) -> list[str]:
    canonical = _canonical_category(category)
    return SUPPORTED_SOURCE_TABLES.get(category) or SUPPORTED_SOURCE_TABLES.get(canonical) or []


@dataclass
class CategoryProgress:
    name: str
    total_rows: int = 0
    current_row: int = 0
    pct: float = 0.0
    inserted: int = 0
    updated: int = 0
    skipped: int = 0
    errors: int = 0
    threshold_exceeded: bool = False


@dataclass
class ProgressState:
    session_id: str
    phase: str = "pending"
    message: str = ""
    status: str = "pending"
    current_category: str = ""
    global_errors: int = 0
    per_category: dict[str, CategoryProgress] = field(default_factory=dict)
    started_at: str = field(default_factory=now_iso)
    finished_at: str | None = None
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def set_phase(self, phase: str, message: str = "", status: str | None = None) -> None:
        with self._lock:
            self.phase = phase
            self.message = message
            if status is not None:
                self.status = status

    def bump_total(self, category: str, total: int) -> None:
        with self._lock:
            self.per_category.setdefault(category, CategoryProgress(category)).total_rows = total

    def advance(self, category: str, field_name: str | None = None) -> None:
        with self._lock:
            progress = self.per_category.setdefault(category, CategoryProgress(category))
            progress.current_row += 1
            if field_name:
                setattr(progress, field_name, getattr(progress, field_name) + 1)
                if field_name == "errors":
                    self.global_errors += 1
            progress.pct = 100.0 if progress.total_rows <= 0 else max(0.0, min(100.0, round(progress.current_row / progress.total_rows * 100, 1)))
            self.current_category = category

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return {
                "session_id": self.session_id,
                "phase": self.phase,
                "message": self.message,
                "status": self.status,
                "current_category": self.current_category,
                "global_errors": self.global_errors,
                "started_at": self.started_at,
                "finished_at": self.finished_at,
                "per_category": {name: asdict(value) for name, value in self.per_category.items()},
            }


def _v(row: ParsedRow, idx: int) -> str:
    if idx >= len(row.values) or row.values[idx] is None:
        return ""
    return str(row.values[idx]).strip()


def _i(value: Any) -> int | None:
    try:
        text = str(value).strip()
        return int(text) if text else None
    except Exception:
        return None


def _f(value: Any) -> float | None:
    try:
        text = str(value).strip().replace(",", ".")
        return float(text) if text else None
    except Exception:
        return None


def _date(value: Any) -> str | None:
    parsed, _ = parse_legacy_date(None if value is None else str(value))
    if parsed and " " in parsed:
        return parsed.split(" ", 1)[0]
    return parsed


def _norm_sex(value: str) -> str:
    s = value.lower()
    if s.startswith("m") or s == "1" or "homme" in s or "masc" in s:
        return "Masculin"
    if s.startswith("f") or s == "2" or "femme" in s or "fem" in s:
        return "Féminin"
    return value


class ImportWorker:
    """Run one selective legacy SQL import."""

    BATCH_SIZE = 500

    def __init__(
        self,
        job_id: int,
        session_id: str,
        plan: dict[str, Any],
        dump_path: Path,
        db_path: Path,
        user_id: int = 1,
        cancel_event: threading.Event | None = None,
        progress_state: ProgressState | None = None,
    ) -> None:
        self.job_id = int(job_id)
        self.session_id = session_id
        self.plan = plan
        self.dump_path = Path(dump_path)
        self.db_path = Path(db_path)
        self.user_id = int(user_id or 1)
        self.cancel_event = cancel_event or threading.Event()
        self.progress = progress_state or ProgressState(session_id)
        self.backup_path: Path | None = None
        self.patient_id_map: dict[int, int] = {}
        self.source_name = self.dump_path.name

    def run(self) -> dict[str, Any]:
        conn = sqlite3.connect(str(self.db_path))
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        ensure_legacy_sql_schema(conn)
        selected = list(self.plan.get("selected_categories") or self.plan.get("categories") or [])
        if not selected:
            selected = ["Patients", "Antécédents", "Consultations", "Rendez_Vous", "Médicaments", "Motifs_Visite", "Ordonnances", "Courriers", "Examens", "Configuration_Cabinet"]
        selected = sorted(dict.fromkeys(selected), key=_category_sort_key)

        try:
            self.progress.set_phase("backing_up", "Sauvegarde en cours...", "running")
            conn.execute(
                "UPDATE import_jobs SET status='running', started_at=?, selected_categories=?, session_id=?, dump_filename=? WHERE id=?",
                (now_iso(), json.dumps(selected, ensure_ascii=False), self.session_id, self.dump_path.name, self.job_id),
            )
            conn.commit()
            audit_start(conn, self.job_id, self.user_id, self.dump_path.name, selected)
            self.backup_path = BackupService().create(self.db_path)
            conn.execute("UPDATE import_jobs SET backup_path=? WHERE id=?", (str(self.backup_path), self.job_id))
            conn.commit()

            self.progress.set_phase("counting", "Analyse du dump SQL...", "running")
            parser = LegacyMysqlParser(self.dump_path)
            list(parser.iter_create_tables())
            totals = self._category_totals(parser, selected)
            for name, total in totals.items():
                self.progress.bump_total(name, total)

            for category in selected:
                if self.cancel_event.is_set():
                    return self._rollback(conn, "user_cancellation", "Import annule par l'utilisateur")
                self.progress.set_phase("running", f"Import de la categorie {category}...", "running")
                conn.execute("BEGIN")
                try:
                    self._import_category(conn, parser, category)
                    conn.commit()
                except Exception:
                    conn.rollback()
                    raise

            cleaned_legacy_notes = 0
            if any(_canonical_category(category) == "AntÃ©cÃ©dents" for category in selected):
                cleaned_legacy_notes = self._cleanup_legacy_antecedent_notes(conn)
                conn.commit()

            self._rebuild_fts(conn)
            snapshot = self.progress.snapshot()["per_category"]
            conn.execute(
                "UPDATE import_jobs SET status='done', finished_at=?, per_category_counters=? WHERE id=?",
                (now_iso(), json.dumps(snapshot, ensure_ascii=False), self.job_id),
            )
            conn.commit()
            audit_finish(conn, self.job_id, self.user_id, "done", snapshot)
            self.progress.finished_at = now_iso()
            self.progress.set_phase("done", "Import termine.", "done")
            return {
                "status": "done",
                "job_id": self.job_id,
                "per_category": snapshot,
                "backup_path": str(self.backup_path or ""),
                "legacy_notes_cleaned": cleaned_legacy_notes,
            }
        except Exception as exc:
            try:
                return self._rollback(conn, "unhandled_exception", str(exc))
            finally:
                conn.close()
        finally:
            try:
                conn.close()
            except Exception:
                pass

    def _category_totals(self, parser: LegacyMysqlParser, selected: Iterable[str]) -> dict[str, int]:
        totals: dict[str, int] = {category: 0 for category in selected}
        table_to_category: dict[str, str] = {}
        for category in selected:
            for table in _source_tables_for(category):
                table_to_category[table] = category

        collecting_category = ""
        statement_lines: list[str] = []

        for line in parser._iter_decoded_lines():
            if self.cancel_event.is_set():
                raise RuntimeError("Import annule par l'utilisateur")

            if collecting_category:
                statement_lines.append(line)
                if _statement_terminates("".join(statement_lines)):
                    totals[collecting_category] += _count_insert_rows_fast("".join(statement_lines))
                    collecting_category = ""
                    statement_lines = []
                continue

            match = _INSERT_INTO_RE.match(line)
            if match is None:
                continue
            category = table_to_category.get(match.group(1))
            if not category:
                continue

            collecting_category = category
            statement_lines = [line]
            if _statement_terminates(line):
                totals[category] += _count_insert_rows_fast(line)
                collecting_category = ""
                statement_lines = []

        return totals

    def _import_category(self, conn: sqlite3.Connection, parser: LegacyMysqlParser, category: str) -> None:
        canonical = _canonical_category(category)
        if canonical == "Patients":
            for row in parser.iter_insert_rows("patient"):
                self._guard_cancel()
                self._safe_row(conn, category, row, self._import_patient)
        elif canonical == "Antécédents":
            for row in parser.iter_insert_rows("antecedent"):
                self._guard_cancel()
                self._safe_row(conn, category, row, self._import_antecedent)
        elif canonical == "Consultations":
            for row in parser.iter_insert_rows("consultation"):
                self._guard_cancel()
                self._safe_row(conn, category, row, self._import_consultation)
        elif canonical == "Rendez_Vous":
            for table in ("rdvtable", "appointments"):
                for row in parser.iter_insert_rows(table):
                    self._guard_cancel()
                    self._safe_row(conn, category, row, self._import_appointment)
        elif canonical == "Médicaments":
            for row in parser.iter_insert_rows("medicine"):
                self._guard_cancel()
                self._safe_row(conn, category, row, self._import_medicine)
        elif canonical == "Motifs_Visite":
            for row in parser.iter_insert_rows("motif"):
                self._guard_cancel()
                self._safe_row(conn, category, row, self._import_motif)
        elif canonical == "Ordonnances":
            items_by_ordonnance: dict[int, list[ParsedRow]] = {}
            for item in parser.iter_insert_rows("ordonnancemedicine"):
                self._guard_cancel()
                for key in {_i(_v(item, 1)), _i(_v(item, 2))}:
                    if key is not None:
                        items_by_ordonnance.setdefault(key, []).append(item)
            for row in parser.iter_insert_rows("ordonnance"):
                self._guard_cancel()
                self._safe_row(conn, category, row, lambda c, r: self._import_ordonnance(c, r, items_by_ordonnance))
        elif canonical == "Courriers":
            for row in parser.iter_insert_rows("courrier"):
                self._guard_cancel()
                self._safe_row(conn, category, row, self._import_courrier)
        elif canonical == "Examens":
            exam_patient_map = {
                _i(_v(row, 0)): _i(_v(row, 2))
                for row in parser.iter_insert_rows("examenpatient")
                if _i(_v(row, 0)) is not None
            }
            for row in parser.iter_insert_rows("examenpatientstore"):
                self._guard_cancel()
                self._safe_row(conn, category, row, lambda c, r: self._import_exam(c, r, exam_patient_map))
        elif canonical == "Configuration_Cabinet":
            for row in parser.iter_insert_rows("configuration"):
                self._guard_cancel()
                self._safe_row(conn, category, row, self._import_configuration)

    def _guard_cancel(self) -> None:
        if self.cancel_event.is_set():
            raise RuntimeError("Import annule par l'utilisateur")

    def _safe_row(self, conn: sqlite3.Connection, category: str, row: ParsedRow, func: Any) -> None:
        try:
            outcome = func(conn, row)
            self.progress.advance(category, outcome)
        except Exception as exc:
            self._log_error(conn, row, category, exc)
            self.progress.advance(category, "errors")

    def _log_error(self, conn: sqlite3.Connection, row: ParsedRow, category: str, exc: Exception) -> None:
        details = {
            "category": category,
            "source_table": row.source_table,
            "row_index": row.index,
            "exception": type(exc).__name__,
            "message": str(exc)[:500],
            "created_at": now_iso(),
        }
        conn.execute(
            "INSERT INTO import_logs (job_id, entity, action, details, row_index, source_table) VALUES (?, ?, 'error', ?, ?, ?)",
            (self.job_id, category, json.dumps(details, ensure_ascii=False), row.index, row.source_table),
        )

    def _columns(self, conn: sqlite3.Connection, table: str) -> set[str]:
        return {r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}

    def _insert(self, conn: sqlite3.Connection, table: str, data: dict[str, Any]) -> int:
        cols = [k for k in data if k in self._columns(conn, table)]
        sql = f"INSERT INTO {table} ({','.join(cols)}) VALUES ({','.join('?' for _ in cols)})"
        return int(conn.execute(sql, [data[k] for k in cols]).lastrowid)

    def _append(self, base: str | None, addition: str) -> str:
        addition = str(addition or "").strip()
        if not addition:
            return base or ""
        if base and addition in base:
            return base
        if base and base.strip():
            return base.rstrip() + "\n" + addition
        return addition

    def _append_patient_text_fields(self, conn: sqlite3.Connection, patient_id: int, additions: dict[str, str]) -> bool:
        patient_columns = self._columns(conn, "patients")
        data = {field: text.strip() for field, text in additions.items() if field in patient_columns and text and text.strip()}
        if not data:
            return False

        cols = list(data)
        current = conn.execute(f"SELECT {','.join(cols)} FROM patients WHERE id=?", (patient_id,)).fetchone()
        if current is None:
            return False

        values = [self._append(current[field], data[field]) for field in cols]
        sets = [f"{field}=?" for field in cols]
        if "updated_at" in patient_columns:
            sets.append("updated_at=?")
            values.append(now_iso())
        values.append(patient_id)
        conn.execute(f"UPDATE patients SET {','.join(sets)} WHERE id=?", values)
        return True

    def _cleanup_legacy_antecedent_notes(self, conn: sqlite3.Connection) -> int:
        patient_columns = self._columns(conn, "patients")
        required = {
            "notes_importantes",
            "antecedents",
            "antecedents_chirurgicaux",
            "antecedents_familiaux",
            "antecedents_gyneco",
            "autres_antecedents",
            "legacy_patient_id",
        }
        if not required.issubset(patient_columns):
            return 0

        rows = conn.execute(
            """SELECT id, notes_importantes, antecedents, antecedents_chirurgicaux,
                      antecedents_familiaux, antecedents_gyneco, autres_antecedents
               FROM patients
               WHERE COALESCE(TRIM(notes_importantes), '') <> ''
                 AND legacy_patient_id IS NOT NULL"""
        ).fetchall()

        cleaned = 0
        for row in rows:
            removable = self._legacy_antecedent_note_variants(row)
            if not removable:
                continue
            note_lines = [line.strip() for line in str(row["notes_importantes"] or "").splitlines()]
            non_empty_lines = [line for line in note_lines if line]
            kept = [line for line in non_empty_lines if line not in removable]
            if kept == non_empty_lines:
                continue
            new_notes = "\n".join(kept)
            if "updated_at" in patient_columns:
                conn.execute("UPDATE patients SET notes_importantes=?, updated_at=? WHERE id=?", (new_notes, now_iso(), row["id"]))
            else:
                conn.execute("UPDATE patients SET notes_importantes=? WHERE id=?", (new_notes, row["id"]))
            cleaned += 1
        return cleaned

    def _legacy_antecedent_note_variants(self, row: sqlite3.Row) -> set[str]:
        variants: set[str] = set()

        def add(value: str | None, *prefixes: str) -> None:
            for line in str(value or "").splitlines():
                text = line.strip()
                if not text:
                    continue
                variants.add(text)
                for prefix in prefixes:
                    variants.add(f"{prefix}{text}")

        add(row["antecedents"])
        add(row["antecedents_chirurgicaux"], "ATCD Chirurgie: ", "Chirurgie: ")
        add(row["antecedents_familiaux"], "ATCD Familiaux: ", "Familiaux: ")
        add(row["autres_antecedents"])
        for line in str(row["antecedents_gyneco"] or "").splitlines():
            text = line.strip()
            if not text:
                continue
            variants.add(text)
            if not text.lower().startswith("obstetrique:"):
                variants.add(f"Gyneco: {text}")
        return variants

    def _patient_id(self, conn: sqlite3.Connection, legacy_patient_id: int | None) -> int | None:
        if legacy_patient_id is None:
            return None
        if legacy_patient_id in self.patient_id_map:
            return self.patient_id_map[legacy_patient_id]
        row = conn.execute("SELECT id FROM patients WHERE legacy_patient_id=? LIMIT 1", (legacy_patient_id,)).fetchone()
        if row:
            self.patient_id_map[legacy_patient_id] = int(row["id"])
            return int(row["id"])
        return None

    def _import_patient(self, conn: sqlite3.Connection, row: ParsedRow) -> str:
        legacy_id = _i(_v(row, 0))
        if legacy_id is None:
            return "skipped"
        existing = conn.execute("SELECT id FROM patients WHERE legacy_patient_id=? LIMIT 1", (legacy_id,)).fetchone()
        if existing:
            self.patient_id_map[legacy_id] = int(existing["id"])
            return "skipped"
        code = _v(row, 32) or f"GM{legacy_id}"
        if conn.execute("SELECT 1 FROM patients WHERE code=? LIMIT 1", (code,)).fetchone():
            code = f"{code}-{legacy_id}"
        patient_id = self._insert(conn, "patients", {
            "code": code,
            "nom": _v(row, 12) or "INCONNU",
            "prenom": _v(row, 11) or "INCONNU",
            "date_naissance": _date(_v(row, 14)),
            "age": _i(_v(row, 15)),
            "sexe": _norm_sex(_v(row, 13)),
            "groupe_sanguin": _v(row, 45),
            "situation_familiale": _v(row, 21),
            "adresse": ", ".join(p for p in [_v(row, 10), _v(row, 9), _v(row, 5)] if p),
            "telephone": _v(row, 16) or _v(row, 18) or _v(row, 19),
            "profession": _v(row, 30),
            "oriente_par": _v(row, 51),
            "maladies": _v(row, 41),
            "qr_token": secrets.token_hex(16),
            "legacy_patient_id": legacy_id,
            "created_at": now_iso(),
            "updated_at": now_iso(),
        })
        self.patient_id_map[legacy_id] = patient_id
        _upsert_link(conn, self.source_name, "legacy_sql", "patient", str(legacy_id), "patients", patient_id, compute_checksum({"id": legacy_id, "row": row.values}))
        return "inserted"

    def _import_antecedent(self, conn: sqlite3.Connection, row: ParsedRow) -> str:
        patient_id = self._patient_id(conn, _i(_v(row, 5)))
        if not patient_id:
            return "skipped"

        gyneco = "\n".join(p for p in [_v(row, 7), f"Obstetrique: {_v(row, 8)}" if _v(row, 8) else ""] if p)
        other = "\n".join(p for p in [_v(row, 4), f"ATCD conjoint: {_v(row, 6)}" if _v(row, 6) else ""] if p)
        updated = self._append_patient_text_fields(
            conn,
            patient_id,
            {
                "antecedents": _v(row, 2),
                "antecedents_chirurgicaux": _v(row, 1),
                "antecedents_familiaux": _v(row, 3),
                "antecedents_gyneco": gyneco,
                "autres_antecedents": other,
            },
        )
        return "updated" if updated else "skipped"

    def _import_consultation(self, conn: sqlite3.Connection, row: ParsedRow) -> str:
        legacy_id = _i(_v(row, 0))
        if legacy_id is None or conn.execute("SELECT 1 FROM visits WHERE legacy_consultation_id=? LIMIT 1", (legacy_id,)).fetchone():
            return "skipped"
        patient_id = self._patient_id(conn, _i(_v(row, 1)))
        if not patient_id:
            return "skipped"
        date_v = _date(_v(row, 5)) or now_iso()[:10]
        fee = _f(_v(row, 3)) or 0
        paid = _f(_v(row, 4)) or 0
        visit_id = self._insert(conn, "visits", {
            "patient_id": patient_id,
            "date_visite": date_v,
            "motif": _v(row, 9) or _v(row, 2),
            "diagnostics": _v(row, 6),
            "examens": _v(row, 13),
            "traitements": _v(row, 14),
            "tension": f"{_v(row, 18)}/{_v(row, 19)}" if _v(row, 18) and _v(row, 19) else _v(row, 18),
            "frequence_cardiaque": _v(row, 20),
            "glycemie": _v(row, 20),
            "poids": _v(row, 10),
            "taille": _v(row, 11),
            "visit_fee": fee,
            "fee_paid": paid,
            "payment_status": "paid" if fee and paid >= fee else ("partial" if paid else "pending"),
            "legacy_consultation_id": legacy_id,
            "created_at": now_iso(),
        })
        systolic, diastolic = _i(_v(row, 18)), _i(_v(row, 19))
        heart_rate = _i(_v(row, 20))
        if any(v is not None for v in (systolic, diastolic, heart_rate)):
            self._insert(conn, "vital_signs", {"patient_id": patient_id, "measured_at": date_v, "systolic_bp": systolic, "diastolic_bp": diastolic, "heart_rate": heart_rate})
        weight, height = _f(_v(row, 10)), _f(_v(row, 11))
        if any(v is not None for v in (weight, height)):
            bmi = round(weight / ((height / 100) ** 2), 2) if weight and height else None
            self._insert(conn, "anthropometric_records", {"patient_id": patient_id, "measured_at": date_v, "weight_kg": weight, "height_cm": height, "bmi": bmi})
        _upsert_link(conn, self.source_name, "legacy_sql", "consultation", str(legacy_id), "visits", visit_id, compute_checksum({"id": legacy_id, "row": row.values}))
        return "inserted"

    def _import_appointment(self, conn: sqlite3.Connection, row: ParsedRow) -> str:
        table = row.source_table
        legacy_id = _i(_v(row, 0))
        legacy_col = "legacy_rdv_id" if table == "rdvtable" else "legacy_app_id"
        if legacy_id is not None and legacy_col in self._columns(conn, "appointments"):
            if conn.execute(f"SELECT 1 FROM appointments WHERE {legacy_col}=? LIMIT 1", (legacy_id,)).fetchone():
                return "skipped"
        pid_idx, date_idx = (1, 2) if table == "rdvtable" else (3, 1)
        patient_id = self._patient_id(conn, _i(_v(row, pid_idx)))
        scheduled = _v(row, date_idx) or now_iso()
        title = (_v(row, 5) or _v(row, 3) or "Rendez-vous") if table == "rdvtable" else (_v(row, 7) or _v(row, 4) or "Rendez-vous")
        notes = _v(row, 4) if table == "rdvtable" else _v(row, 8)
        appointment_id = self._insert(conn, "appointments", {
            "patient_id": patient_id,
            "title": title,
            "scheduled_at": scheduled,
            "status": "normal",
            "notes": notes,
            legacy_col: legacy_id,
        })
        if legacy_id is not None:
            _upsert_link(conn, self.source_name, "legacy_sql", table, str(legacy_id), "appointments", appointment_id, compute_checksum({"id": legacy_id, "row": row.values}))
        return "inserted"

    def _import_motif(self, conn: sqlite3.Connection, row: ParsedRow) -> str:
        name = _v(row, 1) or _v(row, 0)
        if not name or conn.execute("SELECT 1 FROM visit_types WHERE name=? LIMIT 1", (name,)).fetchone():
            return "skipped"
        self._insert(conn, "visit_types", {"name": name, "price": _f(_v(row, 2)) or 0, "active": 1})
        return "inserted"

    def _import_medicine(self, conn: sqlite3.Connection, row: ParsedRow) -> str:
        brand = _v(row, 1) or _v(row, 2) or _v(row, 0)
        dosage = _v(row, 3) or _v(row, 4)
        if not brand:
            return "skipped"
        hit = conn.execute("SELECT id FROM medicines_db WHERE lower(brand_name)=lower(?) AND lower(coalesce(dosage_strength,''))=lower(?) LIMIT 1", (brand, dosage)).fetchone()
        if hit:
            return "skipped"
        self._insert(conn, "medicines_db", {"brand_name": brand, "dci": _v(row, 2), "dosage_strength": dosage, "form": _v(row, 5), "source": "gestion_medicale"})
        return "inserted"

    def _import_ordonnance(self, conn: sqlite3.Connection, row: ParsedRow, items_by_ordonnance: dict[int, list[ParsedRow]]) -> str:
        legacy_id = _i(_v(row, 0))
        if legacy_id is None or conn.execute("SELECT 1 FROM prescriptions WHERE legacy_ordonnance_id=? LIMIT 1", (legacy_id,)).fetchone():
            return "skipped"
        patient_id = self._patient_id(conn, _i(_v(row, 3) or _v(row, 1)))
        if not patient_id:
            return "skipped"
        linked_items = items_by_ordonnance.get(legacy_id, [])
        lines = "\n".join(
            " ".join(
                part
                for part in [_v(it, 6), _v(it, 10), _v(it, 7), _v(it, 4) or _v(it, 8), _v(it, 11)]
                if part
            )
            for it in linked_items
        )
        prescription_id = self._insert(conn, "prescriptions", {"patient_id": patient_id, "lines": lines or _v(row, 5) or "Ordonnance importee", "legacy_ordonnance_id": legacy_id, "created_at": _date(_v(row, 4)) or now_iso()})
        for idx, item in enumerate(linked_items):
            self._insert(conn, "prescription_items", {"prescription_id": prescription_id, "medicine_name": _v(item, 6) or _v(item, 3) or "Medicament", "dosage": _v(item, 10), "frequency": _v(item, 7), "duration": _v(item, 4) or _v(item, 8), "sort_order": idx})
        _upsert_link(conn, self.source_name, "legacy_sql", "ordonnance", str(legacy_id), "prescriptions", prescription_id, compute_checksum({"id": legacy_id, "row": row.values}))
        return "inserted"

    def _import_courrier(self, conn: sqlite3.Connection, row: ParsedRow) -> str:
        legacy_id = _i(_v(row, 0))
        if legacy_id is None or conn.execute("SELECT 1 FROM generated_documents WHERE legacy_courrier_id=? LIMIT 1", (legacy_id,)).fetchone():
            return "skipped"
        patient_id = self._patient_id(conn, _i(_v(row, 1)))
        if not patient_id:
            return "skipped"
        doc_id = self._insert(conn, "generated_documents", {"patient_id": patient_id, "title": _v(row, 2) or "Courrier importe", "body_html": _v(row, 3) or _v(row, 4), "rendered_text": _v(row, 3) or _v(row, 4), "legacy_courrier_id": legacy_id, "legacy_source": "gestion_medicale"})
        _upsert_link(conn, self.source_name, "legacy_sql", "courrier", str(legacy_id), "generated_documents", doc_id, compute_checksum({"id": legacy_id, "row": row.values}))
        return "inserted"

    def _import_exam(self, conn: sqlite3.Connection, row: ParsedRow, exam_patient_map: dict[int | None, int | None]) -> str:
        legacy_exam_patient_id = _i(_v(row, 2))
        patient_id = self._patient_id(conn, exam_patient_map.get(legacy_exam_patient_id))
        if not patient_id:
            return "skipped"
        requested_date = _date(_v(row, 1)) or _date(_v(row, 5)) or now_iso()[:10]
        visit = conn.execute("SELECT id FROM visits WHERE patient_id=? AND date_visite=? LIMIT 1", (patient_id, requested_date)).fetchone()
        bilan_id = self._insert(conn, "bilans", {"patient_id": patient_id, "visit_id": int(visit["id"]) if visit else None, "requested_date": requested_date, "doctor_note": _v(row, 8) or _v(row, 7)})
        self._insert(conn, "bilan_items", {"bilan_id": bilan_id, "custom_name": _v(row, 4) or _v(row, 3) or "Examen importe", "result": _v(row, 6), "result_date": _date(_v(row, 5)) or requested_date})
        return "inserted"

    def _import_configuration(self, conn: sqlite3.Connection, row: ParsedRow) -> str:
        allowed = {"DOCTOR_NAME", "DOCTOR_ADDRESS", "DOCTOR_PHONE", "DOCTOR_EMAIL", "DOCTOR_SPECIALTY", "DOCTOR_ORDER_NUMBER", "CABINET_ADDRESS", "CABINET_PHONE"}
        key = _v(row, 0)
        value = _v(row, 1)
        if key not in allowed or not value:
            return "skipped"
        conn.execute("INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at", (key, value, now_iso()))
        return "updated"

    def _rebuild_fts(self, conn: sqlite3.Connection) -> None:
        for table in ("patients_fts", "medicines_fts"):
            try:
                conn.execute(f"INSERT INTO {table}({table}) VALUES('rebuild')")
            except Exception:
                pass

    def _rollback(self, conn: sqlite3.Connection, trigger: str, reason: str) -> dict[str, Any]:
        self.progress.set_phase("rolling_back", "Restauration de la base de donnees...", "rolling_back")
        try:
            conn.close()
        except Exception:
            pass
        if self.backup_path:
            BackupService().restore(self.backup_path, self.db_path)
        conn2 = sqlite3.connect(str(self.db_path))
        try:
            errors = json.dumps({"trigger": trigger, "reason": reason[:2000]}, ensure_ascii=False)
            conn2.execute("UPDATE import_jobs SET status='rolled_back', rollback_trigger=?, errors=?, finished_at=? WHERE id=?", (trigger, errors, now_iso(), self.job_id))
            conn2.commit()
        finally:
            conn2.close()
        self.progress.finished_at = now_iso()
        self.progress.set_phase("rolled_back", "Import annule - base de donnees restauree.", "rolled_back")
        return {"status": "rolled_back", "job_id": self.job_id, "rollback_trigger": trigger, "error": reason}
