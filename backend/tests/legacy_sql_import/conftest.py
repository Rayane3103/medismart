"""Shared pytest fixtures for the legacy SQL import test suite.

The most important fixture exposed here is :func:`tmp_db`, an in-memory
SQLite connection with the production schema loaded from
``backend/schema.sql``. Tests that need to assert against the real schema
(scan service, conflict detector, row mappers, worker, ...) depend on it
instead of hand-rolling a mock database.
"""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Iterator

import pytest


# ``backend/schema.sql`` lives two directories up from this file:
#   backend/tests/legacy_sql_import/conftest.py
#   backend/tests/                   <- parent
#   backend/                         <- parent of parent (where schema.sql lives)
_SCHEMA_PATH = Path(__file__).resolve().parents[2] / "schema.sql"


@pytest.fixture
def tmp_db() -> Iterator[sqlite3.Connection]:
    """Yield a fresh in-memory SQLite connection with the production schema.

    The connection is opened against ``:memory:`` (so each test gets an
    isolated database), executes the contents of ``backend/schema.sql`` once
    via :py:meth:`sqlite3.Connection.executescript`, and is closed
    automatically at teardown.

    Yields
    ------
    sqlite3.Connection
        Connection with foreign keys enabled and the full production schema
        loaded. Tests are free to ``ALTER TABLE`` / ``INSERT`` against it
        without affecting any other test.
    """

    conn = sqlite3.connect(":memory:")
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        schema_sql = _SCHEMA_PATH.read_text(encoding="utf-8")
        conn.executescript(schema_sql)
        conn.commit()
        yield conn
    finally:
        conn.close()
