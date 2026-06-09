"""Small concrete row mappers used by tests and the worker registry.

The production worker executes direct SQL for speed, but these mapper classes
provide the public mapper surface promised by the feature spec.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from typing import Any

from backend.legacy_sql_import.parser import ParsedRow

from .base import MappedInsert, MappedSkip, MappedUpdate, compute_checksum, lookup_via_links


def _v(row: ParsedRow, idx: int) -> Any:
    return row.values[idx] if idx < len(row.values) else None


@dataclass
class SimpleMapper:
    source_tables: list[str]
    target_tables: list[str]
    target_table: str
    legacy_id_column: str | None = None

    def lookup_existing(self, conn: sqlite3.Connection, row: ParsedRow, source_name: str) -> int | None:
        old_id = _v(row, 0)
        if old_id is None:
            return None
        if self.legacy_id_column:
            try:
                hit = conn.execute(
                    f"SELECT id FROM {self.target_table} WHERE {self.legacy_id_column}=? LIMIT 1",
                    (old_id,),
                ).fetchone()
                if hit:
                    return int(hit[0])
            except sqlite3.OperationalError:
                pass
        return lookup_via_links(conn, source_name, self.source_tables[0], old_id)

    def checksum(self, row: ParsedRow) -> str:
        return compute_checksum({"source_table": row.source_table, "values": row.values})

    def map_row(
        self,
        conn: sqlite3.Connection,
        row: ParsedRow,
        conflict_resolution: str,
        patient_id_map: dict[int, int],
        source_name: str,
    ):
        existing = self.lookup_existing(conn, row, source_name)
        if existing and conflict_resolution == "ignore":
            return MappedSkip("duplicate", "skipped")
        if existing and conflict_resolution in {"merge", "overwrite"}:
            return MappedUpdate(
                self.target_table,
                existing,
                {},
                "fill_empty" if conflict_resolution == "merge" else "overwrite",
            )
        return MappedInsert(
            self.target_table,
            {},
            legacy_id_column=self.legacy_id_column,
            legacy_id_value=_v(row, 0),
        )


class PatientMapper(SimpleMapper):
    def __init__(self) -> None:
        super().__init__(["patient"], ["patients"], "patients", "legacy_patient_id")


class AntecedentMapper(SimpleMapper):
    def __init__(self) -> None:
        super().__init__(["antecedent"], ["patients"], "patients", None)


class ConsultationMapper(SimpleMapper):
    def __init__(self) -> None:
        super().__init__(["consultation"], ["visits", "vital_signs", "anthropometric_records"], "visits", "legacy_consultation_id")


class RdvMapper(SimpleMapper):
    def __init__(self) -> None:
        super().__init__(["rdvtable"], ["appointments"], "appointments", "legacy_rdv_id")


class AppointmentMapper(SimpleMapper):
    def __init__(self) -> None:
        super().__init__(["appointments"], ["appointments"], "appointments", "legacy_app_id")


class MotifMapper(SimpleMapper):
    def __init__(self) -> None:
        super().__init__(["motif"], ["visit_types"], "visit_types", None)


class MedicineMapper(SimpleMapper):
    def __init__(self) -> None:
        super().__init__(["medicine"], ["medicines_db"], "medicines_db", None)


class ConfigurationMapper(SimpleMapper):
    def __init__(self) -> None:
        super().__init__(["configuration"], ["app_settings"], "app_settings", None)


class OrdonnanceMapper(SimpleMapper):
    def __init__(self) -> None:
        super().__init__(["ordonnance"], ["prescriptions", "prescription_items"], "prescriptions", "legacy_ordonnance_id")


class CourrierMapper(SimpleMapper):
    def __init__(self) -> None:
        super().__init__(["courrier"], ["generated_documents"], "generated_documents", "legacy_courrier_id")


class ExamenMapper(SimpleMapper):
    def __init__(self) -> None:
        super().__init__(["examenpatientstore"], ["bilans", "bilan_items"], "bilans", None)
