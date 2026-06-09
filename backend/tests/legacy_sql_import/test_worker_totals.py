from __future__ import annotations

import threading
from pathlib import Path

import pytest

from backend.legacy_sql_import.parser import LegacyMysqlParser
from backend.legacy_sql_import.worker import ImportWorker, _canonical_category, _category_sort_key


def _worker(dump_path: Path, cancel_event: threading.Event | None = None) -> ImportWorker:
    return ImportWorker(
        job_id=1,
        session_id="test-session",
        plan={},
        dump_path=dump_path,
        db_path=dump_path.parent / "app.sqlite3",
        cancel_event=cancel_event,
    )


def test_category_totals_counts_selected_tables_without_decoding_rows(tmp_path: Path) -> None:
    dump_path = tmp_path / "legacy.sql"
    dump_path.write_text(
        """
CREATE TABLE `patient` (`id` int, `nom` varchar(255));
CREATE TABLE `rdvtable` (`id` int, `patient_id` int);
CREATE TABLE `medicine` (`id` int, `name` varchar(255));
INSERT INTO `patient` VALUES
(1,'Alpha'),
(2,'Beta; still text');
INSERT INTO `rdvtable` VALUES (1,1),(2,2),(3,2);
INSERT INTO `medicine` VALUES (1,'Ignored');
""".strip(),
        encoding="utf-8",
    )
    parser = LegacyMysqlParser(dump_path)
    list(parser.iter_create_tables())

    totals = _worker(dump_path)._category_totals(parser, ["Patients", "Rendez_Vous"])

    assert totals == {"Patients": 2, "Rendez_Vous": 3}


def test_category_totals_honors_cancel_event(tmp_path: Path) -> None:
    dump_path = tmp_path / "legacy.sql"
    dump_path.write_text(
        "CREATE TABLE `patient` (`id` int);\nINSERT INTO `patient` VALUES (1);\n",
        encoding="utf-8",
    )
    parser = LegacyMysqlParser(dump_path)
    cancel_event = threading.Event()
    cancel_event.set()

    with pytest.raises(RuntimeError, match="Import annule"):
        _worker(dump_path, cancel_event)._category_totals(parser, ["Patients"])


def test_category_sort_key_imports_patients_before_dependents() -> None:
    selected = ["Ordonnances", "Consultations", "Patients", "Antécédents", "Rendez_Vous"]

    assert sorted(selected, key=_category_sort_key) == [
        "Patients",
        "Antécédents",
        "Consultations",
        "Ordonnances",
        "Rendez_Vous",
    ]


def test_canonical_category_tolerates_mojibake() -> None:
    assert _canonical_category("Ant?c?dents") == "Antécédents"
    assert _canonical_category("M?dicaments") == "Médicaments"
