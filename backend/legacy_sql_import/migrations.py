"""Idempotent schema migration for the selective legacy SQL import wizard.

This module owns the schema additions needed by the
``sql-import-selective-wizard`` feature. The exact list of statements comes
straight from the design document, section *"Migration SQL Snippet"* — see
``.kiro/specs/sql-import-selective-wizard/design.md`` (around the
*"### Migration SQL Snippet"* heading).

The single public entry point, :func:`ensure_legacy_sql_schema`, is meant to
run once at backend startup *after* the existing ``_ensure_schema`` pass in
``backend/main.py`` has created the base ``import_jobs`` / ``import_logs``
tables (the wizard adds *columns* to those tables, it does not create them).

Wiring this into ``backend/main.py`` startup is intentionally out of scope
here — that is task 8.3 in the implementation plan. This file only exposes the
helper.

Idempotence pattern
-------------------
SQLite's ``ALTER TABLE ... ADD COLUMN`` raises
``sqlite3.OperationalError: duplicate column name: <col>`` when the column
already exists, and ``CREATE INDEX`` (without ``IF NOT EXISTS``) raises
``index <name> already exists`` on a re-run. Wrapping every statement in a
``try / except sqlite3.OperationalError`` and silently swallowing those two
specific messages — while letting any other operational error (read-only DB,
locked DB, malformed schema, etc.) propagate — mirrors the pattern used by
``backend/main.py:_ensure_schema`` for its own ``ALTER TABLE`` block. The
``CREATE INDEX`` statements use ``IF NOT EXISTS`` directly so they are
naturally idempotent; they remain inside the same guarded loop only so a
single failed statement is reported with its label rather than aborting the
whole migration.

Requirements covered
--------------------
6.6, 6.7, 7.3, 9.1, 12.3, 13.7
"""

from __future__ import annotations

import logging
import sqlite3
from typing import Final

logger = logging.getLogger(__name__)

# Substrings of ``sqlite3.OperationalError`` messages that indicate a benign
# "the schema is already at the desired state" situation. Anything else
# (e.g. ``"attempt to write a readonly database"``) MUST surface so the caller
# can react.
_BENIGN_OPERATIONAL_ERROR_FRAGMENTS: Final[tuple[str, ...]] = (
    "duplicate column name",
    "already exists",
)


# Each entry is a ``(label, sql)`` tuple. ``label`` is used purely for error
# reporting so that an unexpected failure can be traced back to the exact
# statement, mirroring how ``backend/main.py`` prints which statement failed.
#
# The order matches the design "Migration SQL Snippet" block:
#   1. ``import_jobs`` column additions + session index
#   2. ``import_logs`` column additions + (job_id, action) and
#      (job_id, row_index) indexes
#   3. ``appointments`` / ``prescriptions`` / ``generated_documents``
#      ``legacy_*_id`` (and ``legacy_source``) column additions
#   4. Partial unique indexes on each new ``legacy_*_id`` column
_MIGRATION_STATEMENTS: Final[tuple[tuple[str, str], ...]] = (
    # ── import_jobs: columns added by the wizard ──────────────────────────
    (
        "import_jobs.started_at",
        "ALTER TABLE import_jobs ADD COLUMN started_at TEXT",
    ),
    (
        "import_jobs.selected_categories",
        "ALTER TABLE import_jobs ADD COLUMN selected_categories TEXT",
    ),
    (
        "import_jobs.conflict_resolutions",
        "ALTER TABLE import_jobs ADD COLUMN conflict_resolutions TEXT",
    ),
    (
        "import_jobs.per_category_counters",
        "ALTER TABLE import_jobs ADD COLUMN per_category_counters TEXT",
    ),
    (
        "import_jobs.rollback_trigger",
        "ALTER TABLE import_jobs ADD COLUMN rollback_trigger TEXT",
    ),
    (
        "import_jobs.session_id",
        "ALTER TABLE import_jobs ADD COLUMN session_id TEXT",
    ),
    (
        "import_jobs.dump_filename",
        "ALTER TABLE import_jobs ADD COLUMN dump_filename TEXT",
    ),
    (
        "idx_import_jobs_session",
        "CREATE INDEX IF NOT EXISTS idx_import_jobs_session "
        "ON import_jobs(session_id)",
    ),
    # ── import_logs: per-row provenance ───────────────────────────────────
    (
        "import_logs.row_index",
        "ALTER TABLE import_logs ADD COLUMN row_index INTEGER",
    ),
    (
        "import_logs.source_table",
        "ALTER TABLE import_logs ADD COLUMN source_table TEXT",
    ),
    (
        "idx_import_logs_job_action",
        "CREATE INDEX IF NOT EXISTS idx_import_logs_job_action "
        "ON import_logs(job_id, action)",
    ),
    (
        "idx_import_logs_job_row",
        "CREATE INDEX IF NOT EXISTS idx_import_logs_job_row "
        "ON import_logs(job_id, row_index)",
    ),
    # ── target tables: legacy_*_id linkage columns ────────────────────────
    # Per the design, the ``patients.legacy_patient_id`` and
    # ``visits.legacy_consultation_id`` columns already exist (created in
    # ``backend/schema.sql``); the wizard adds the rest.
    (
        "appointments.legacy_rdv_id",
        "ALTER TABLE appointments ADD COLUMN legacy_rdv_id INTEGER",
    ),
    (
        "appointments.legacy_app_id",
        "ALTER TABLE appointments ADD COLUMN legacy_app_id INTEGER",
    ),
    (
        "prescriptions.legacy_ordonnance_id",
        "ALTER TABLE prescriptions ADD COLUMN legacy_ordonnance_id INTEGER",
    ),
    (
        "generated_documents.legacy_courrier_id",
        "ALTER TABLE generated_documents ADD COLUMN legacy_courrier_id INTEGER",
    ),
    (
        "generated_documents.legacy_source",
        "ALTER TABLE generated_documents ADD COLUMN legacy_source TEXT",
    ),
    # ── partial unique indexes on each new legacy_*_id column ─────────────
    # ``WHERE <col> IS NOT NULL`` keeps NULLs from colliding while still
    # guaranteeing one-to-one mapping for non-null legacy IDs (Req 9.1).
    (
        "idx_appointments_legacy_rdv",
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_legacy_rdv "
        "ON appointments(legacy_rdv_id) WHERE legacy_rdv_id IS NOT NULL",
    ),
    (
        "idx_appointments_legacy_app",
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_legacy_app "
        "ON appointments(legacy_app_id) WHERE legacy_app_id IS NOT NULL",
    ),
    (
        "idx_pres_legacy_ordo",
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_pres_legacy_ordo "
        "ON prescriptions(legacy_ordonnance_id) "
        "WHERE legacy_ordonnance_id IS NOT NULL",
    ),
    (
        "idx_gendocs_legacy_courrier",
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_gendocs_legacy_courrier "
        "ON generated_documents(legacy_courrier_id) "
        "WHERE legacy_courrier_id IS NOT NULL",
    ),
)


def _is_benign_operational_error(exc: sqlite3.OperationalError) -> bool:
    """Return True when ``exc`` reports a "schema already at desired state".

    SQLite's English error messages are stable across versions for the two
    cases we need to swallow:

    * ``ALTER TABLE ... ADD COLUMN`` on an existing column raises
      ``"duplicate column name: <col>"``.
    * ``CREATE INDEX`` (without ``IF NOT EXISTS``) on an existing index
      raises ``"index <name> already exists"``. We use ``IF NOT EXISTS`` so
      this never surfaces in practice, but the check is kept for symmetry.

    Any other operational error — for example
    ``"attempt to write a readonly database"`` or
    ``"database is locked"`` — is *not* benign and must propagate so the
    caller can decide what to do.
    """

    message = str(exc).lower()
    return any(fragment in message for fragment in _BENIGN_OPERATIONAL_ERROR_FRAGMENTS)


def ensure_legacy_sql_schema(conn: sqlite3.Connection) -> None:
    """Apply the legacy-SQL-import schema additions to ``conn``.

    Idempotent: safe to call on every backend start. Each statement is
    executed inside its own ``try / except sqlite3.OperationalError`` so that
    "duplicate column name" / "already exists" errors are silently swallowed
    while every other operational error (read-only DB, locked DB, etc.) is
    re-raised with a label that identifies which statement failed.

    The function commits at the end via ``conn.commit()`` so the schema
    additions are durable even when the caller forgets to commit.

    Parameters
    ----------
    conn:
        An open writable :class:`sqlite3.Connection` to the active MediSmart
        database. The caller retains ownership and is responsible for
        closing it.

    Returns
    -------
    None

    Raises
    ------
    sqlite3.OperationalError
        Re-raised verbatim when an operational error is *not* the benign
        "schema already at the desired state" case (e.g. the database is
        read-only, locked, or otherwise unusable).
    """

    for label, sql in _MIGRATION_STATEMENTS:
        try:
            conn.execute(sql)
        except sqlite3.OperationalError as exc:
            if _is_benign_operational_error(exc):
                # Already applied in a previous run — exactly the situation
                # this idempotent migration is designed to tolerate.
                continue
            logger.error(
                "ensure_legacy_sql_schema: statement %s failed: %s",
                label,
                exc,
            )
            raise

    conn.commit()
