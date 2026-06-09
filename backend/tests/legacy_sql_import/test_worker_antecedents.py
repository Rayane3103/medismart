from __future__ import annotations

import sqlite3
from pathlib import Path

from backend.legacy_sql_import.parser import ParsedRow
from backend.legacy_sql_import.worker import ImportWorker


def _worker(dump_path: Path) -> ImportWorker:
    return ImportWorker(
        job_id=1,
        session_id="test-session",
        plan={},
        dump_path=dump_path,
        db_path=dump_path.parent / "app.sqlite3",
    )


def test_import_antecedent_uses_dedicated_fields_not_important_notes(tmp_path: Path, tmp_db) -> None:
    for column in (
        "antecedents",
        "antecedents_chirurgicaux",
        "antecedents_familiaux",
        "antecedents_gyneco",
        "autres_antecedents",
    ):
        tmp_db.execute(f"ALTER TABLE patients ADD COLUMN {column} TEXT DEFAULT ''")
    tmp_db.row_factory = sqlite3.Row
    tmp_db.execute(
        """INSERT INTO patients
           (id, code, nom, prenom, qr_token, legacy_patient_id, notes_importantes, maladies)
           VALUES (1, 'P1', 'Nom', 'Prenom', 'qr1', 42, 'Allergie penicilline', 'Maladie existante')"""
    )

    row = ParsedRow(
        index=0,
        source_table="antecedent",
        values=[
            1,
            "Appendicectomie",
            "HTA",
            "Pere HTA",
            "Autre info",
            42,
            "Conjoint info",
            "Menopause",
            "G2P2",
        ],
    )

    outcome = _worker(tmp_path / "legacy.sql")._import_antecedent(tmp_db, row)

    patient = tmp_db.execute(
        """SELECT maladies, notes_importantes, antecedents, antecedents_chirurgicaux,
                  antecedents_familiaux, antecedents_gyneco, autres_antecedents
           FROM patients WHERE id=1"""
    ).fetchone()
    assert outcome == "updated"
    assert patient["maladies"] == "Maladie existante"
    assert patient["notes_importantes"] == "Allergie penicilline"
    assert patient["antecedents"] == "HTA"
    assert patient["antecedents_chirurgicaux"] == "Appendicectomie"
    assert patient["antecedents_familiaux"] == "Pere HTA"
    assert patient["antecedents_gyneco"] == "Menopause\nObstetrique: G2P2"
    assert patient["autres_antecedents"] == "Autre info\nATCD conjoint: Conjoint info"


def test_cleanup_legacy_antecedent_notes_keeps_real_notes(tmp_path: Path, tmp_db) -> None:
    for column in (
        "antecedents",
        "antecedents_chirurgicaux",
        "antecedents_familiaux",
        "antecedents_gyneco",
        "autres_antecedents",
    ):
        tmp_db.execute(f"ALTER TABLE patients ADD COLUMN {column} TEXT DEFAULT ''")
    tmp_db.row_factory = sqlite3.Row
    tmp_db.execute(
        """INSERT INTO patients
           (id, code, nom, prenom, qr_token, legacy_patient_id, notes_importantes,
            antecedents, antecedents_chirurgicaux, antecedents_familiaux,
            antecedents_gyneco, autres_antecedents)
           VALUES (
            1, 'P1', 'Nom', 'Prenom', 'qr1', 42,
            'ATCD Chirurgie: Appendicectomie\nGyneco: Menopause\nA surveiller: allergie iode',
            'HTA', 'Appendicectomie', 'Pere HTA', 'Menopause\nObstetrique: G2P2', 'Autre info'
           )"""
    )

    cleaned = _worker(tmp_path / "legacy.sql")._cleanup_legacy_antecedent_notes(tmp_db)

    patient = tmp_db.execute("SELECT notes_importantes FROM patients WHERE id=1").fetchone()
    assert cleaned == 1
    assert patient["notes_importantes"] == "A surveiller: allergie iode"
