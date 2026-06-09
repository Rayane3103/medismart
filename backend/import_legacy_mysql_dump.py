"""Deprecated shim for the GestionMedicale SQL dump importer."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DUMP_PATH = ROOT / "GestionMedicaleDBbackup_02-05-2026.sql"


def latest_sql_backup_path() -> Path:
    candidates = sorted(ROOT.glob("GestionMedicaleDBbackup*.sql"), reverse=True)
    return candidates[0] if candidates else DUMP_PATH


def main() -> int:
    from backend.legacy_sql_import import run_cli_legacy_import

    dump_path = latest_sql_backup_path()
    if not dump_path.exists():
        print(f"Missing dump file: {dump_path}", file=sys.stderr)
        return 1
    return run_cli_legacy_import(dump_path, categories=["Patients", "Consultations"])


if __name__ == "__main__":
    raise SystemExit(main())
