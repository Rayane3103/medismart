"""Read-only conflict detector for legacy SQL import plans."""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable

from .dates import parse_legacy_date
from .parser import LegacyMysqlParser, ParsedRow

__all__ = ["Conflict", "ConflictReport", "ConflictDetector"]


@dataclass(frozen=True)
class Conflict:
    category: str
    legacy_id: str
    colliding_fields: dict[str, Any]
    medismart_id: int
    target_table: str


@dataclass
class ConflictReport:
    total_by_category: dict[str, int] = field(default_factory=dict)
    sample: list[Conflict] = field(default_factory=list)


def _v(row: ParsedRow, idx: int) -> str:
    if idx >= len(row.values) or row.values[idx] is None:
        return ""
    return str(row.values[idx]).strip()


def _i(value: Any) -> int | None:
    try:
        return int(str(value).strip())
    except Exception:
        return None


def _date(value: str) -> str | None:
    parsed, _ = parse_legacy_date(value)
    return parsed.split(" ", 1)[0] if parsed and " " in parsed else parsed


class ConflictDetector:
    """Detect candidate collisions without writing to SQLite."""

    def __init__(
        self,
        db_path: Path,
        parser: LegacyMysqlParser | None = None,
        dump_path: Path | None = None,
    ) -> None:
        self.db_path = Path(db_path)
        self.parser = parser
        self.dump_path = Path(dump_path) if dump_path is not None else None

    def _parser(self) -> LegacyMysqlParser:
        parser = self.parser
        if parser is None:
            if self.dump_path is None:
                raise ValueError("dump_path or parser is required")
            parser = LegacyMysqlParser(self.dump_path)
        list(parser.iter_create_tables())
        return parser

    def detect(self, selected: Iterable[str], session_id: str | None = None) -> ConflictReport:
        selected_set = set(selected)
        parser = self._parser()
        conn = sqlite3.connect(f"file:{self.db_path.resolve()}?mode=ro", uri=True)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA query_only=1")
        report = ConflictReport()
        try:
            if "Patients" in selected_set:
                self._detect_patients(conn, parser, report)
            if "Consultations" in selected_set:
                self._detect_visits(conn, parser, report)
            if "Rendez_Vous" in selected_set:
                self._detect_appointments(conn, parser, report, "rdvtable")
                self._detect_appointments(conn, parser, report, "appointments")
            if "Ordonnances" in selected_set:
                self._detect_by_legacy_id(conn, parser, report, "Ordonnances", "ordonnance", "prescriptions", "legacy_ordonnance_id")
            if "Courriers" in selected_set:
                self._detect_by_legacy_id(conn, parser, report, "Courriers", "courrier", "generated_documents", "legacy_courrier_id")
        finally:
            conn.close()
        return report

    def _add(self, report: ConflictReport, conflict: Conflict) -> None:
        report.total_by_category[conflict.category] = report.total_by_category.get(conflict.category, 0) + 1
        if len(report.sample) < 500:
            report.sample.append(conflict)

    def _detect_patients(self, conn: sqlite3.Connection, parser: LegacyMysqlParser, report: ConflictReport) -> None:
        for row in parser.iter_insert_rows("patient"):
            legacy_id = _i(_v(row, 0))
            nom = _v(row, 12).lower()
            prenom = _v(row, 11).lower()
            dob = _date(_v(row, 14))
            phone = _v(row, 16) or _v(row, 18) or _v(row, 19)
            code = _v(row, 32) or (f"GM{legacy_id}" if legacy_id is not None else "")
            checks: list[tuple[str, tuple[Any, ...], str, Any]] = []
            if legacy_id is not None:
                checks.append(("SELECT id FROM patients WHERE legacy_patient_id=? LIMIT 1", (legacy_id,), "legacy_patient_id", legacy_id))
            if code:
                checks.append(("SELECT id FROM patients WHERE code=? LIMIT 1", (code,), "code", code))
            if nom and prenom and dob:
                checks.append(("SELECT id FROM patients WHERE lower(trim(nom))=? AND lower(trim(prenom))=? AND date_naissance=? LIMIT 1", (nom, prenom, dob), "identite", {"nom": nom, "prenom": prenom, "date_naissance": dob}))
            if phone.strip():
                checks.append(("SELECT id FROM patients WHERE trim(telephone)=? LIMIT 1", (phone.strip(),), "telephone", phone.strip()))
            for sql, params, field, value in checks:
                hit = conn.execute(sql, params).fetchone()
                if hit:
                    self._add(report, Conflict("Patients", str(legacy_id or row.index), {field: value}, int(hit["id"]), "patients"))
                    break

    def _legacy_patient_to_id(self, conn: sqlite3.Connection, legacy_patient_id: int | None) -> int | None:
        if legacy_patient_id is None:
            return None
        row = conn.execute("SELECT id FROM patients WHERE legacy_patient_id=? LIMIT 1", (legacy_patient_id,)).fetchone()
        return int(row["id"]) if row else None

    def _detect_visits(self, conn: sqlite3.Connection, parser: LegacyMysqlParser, report: ConflictReport) -> None:
        for row in parser.iter_insert_rows("consultation"):
            legacy_id = _i(_v(row, 0))
            checks: list[tuple[str, tuple[Any, ...], str, Any]] = []
            if legacy_id is not None:
                checks.append(("SELECT id FROM visits WHERE legacy_consultation_id=? LIMIT 1", (legacy_id,), "legacy_consultation_id", legacy_id))
            patient_id = self._legacy_patient_to_id(conn, _i(_v(row, 1)))
            date_visite = _date(_v(row, 5))
            if patient_id and date_visite:
                checks.append(("SELECT id FROM visits WHERE patient_id=? AND date_visite=? LIMIT 1", (patient_id, date_visite), "patient_date", {"patient_id": patient_id, "date_visite": date_visite}))
            for sql, params, field, value in checks:
                hit = conn.execute(sql, params).fetchone()
                if hit:
                    self._add(report, Conflict("Consultations", str(legacy_id or row.index), {field: value}, int(hit["id"]), "visits"))
                    break

    def _detect_appointments(self, conn: sqlite3.Connection, parser: LegacyMysqlParser, report: ConflictReport, table: str) -> None:
        legacy_col = "legacy_rdv_id" if table == "rdvtable" else "legacy_app_id"
        for row in parser.iter_insert_rows(table):
            legacy_id = _i(_v(row, 0))
            checks: list[tuple[str, tuple[Any, ...], str, Any]] = []
            if legacy_id is not None:
                checks.append((f"SELECT id FROM appointments WHERE {legacy_col}=? LIMIT 1", (legacy_id,), legacy_col, legacy_id))
            pid_idx = 1 if table == "rdvtable" else 3
            date_idx = 2 if table == "rdvtable" else 1
            patient_id = self._legacy_patient_to_id(conn, _i(_v(row, pid_idx)))
            scheduled = _v(row, date_idx)
            if patient_id and scheduled:
                checks.append(("SELECT id FROM appointments WHERE patient_id=? AND scheduled_at=? LIMIT 1", (patient_id, scheduled), "patient_scheduled", {"patient_id": patient_id, "scheduled_at": scheduled}))
            for sql, params, field, value in checks:
                hit = conn.execute(sql, params).fetchone()
                if hit:
                    self._add(report, Conflict("Rendez_Vous", str(legacy_id or row.index), {field: value}, int(hit["id"]), "appointments"))
                    break

    def _detect_by_legacy_id(
        self,
        conn: sqlite3.Connection,
        parser: LegacyMysqlParser,
        report: ConflictReport,
        category: str,
        source_table: str,
        target_table: str,
        legacy_column: str,
    ) -> None:
        for row in parser.iter_insert_rows(source_table):
            legacy_id = _i(_v(row, 0))
            if legacy_id is None:
                continue
            hit = conn.execute(
                f"SELECT id FROM {target_table} WHERE {legacy_column}=? LIMIT 1",
                (legacy_id,),
            ).fetchone()
            if hit:
                self._add(report, Conflict(category, str(legacy_id), {legacy_column: legacy_id}, int(hit["id"]), target_table))
