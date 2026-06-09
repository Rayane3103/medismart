"""Row-mapper protocol and ``MappedWrite`` sum type for the legacy SQL importer.

Each ``Entity_Category`` (Patients, Consultations, Rendez_Vous, ...) is
implemented as a concrete :class:`RowMapper` (see sibling modules ``patient``,
``consultation``, ``rdv``, ...). A mapper takes a :class:`ParsedRow`
(produced by :class:`backend.legacy_sql_import.parser.LegacyMysqlParser`) and
turns it into one of the four :data:`MappedWrite` variants:

* :class:`MappedInsert` — a new row to insert into a target table, optionally
  with dependent ``extra_inserts`` (e.g. a ``visits`` row may carry a
  ``vital_signs`` insert as a dependent).
* :class:`MappedUpdate` — an existing target row identified by
  ``target_id`` should be updated. ``mode`` distinguishes ``"fill_empty"``
  (only fill columns whose current value is null/empty — Requirement 10.9
  + the conflict-resolution ``Fusionner`` action) from ``"overwrite"``
  (replace every supplied column — the conflict-resolution ``Écraser``
  action).
* :class:`MappedSkip` — the row is already represented in the active
  database (``"unchanged_checksum"``, ``"duplicate"``) or cannot be linked
  to a parent (``"missing_parent"``) and must be left untouched.
* :class:`MappedError` — a deterministic failure detected by the mapper
  itself (bad data, unparseable critical column). The worker turns this
  into an ``import_logs`` row with ``action='error'``.

The :class:`RowMapper` :class:`~typing.Protocol` defines the structural
contract every mapper class must satisfy; it is intentionally a Protocol so
mappers can be plain classes without explicit inheritance, which keeps each
module short and the unit tests trivial.

Idempotence (Requirement 9) is implemented by two cooperating helpers:

* :func:`compute_checksum` — re-uses
  :func:`backend.migration.importer.compute_checksum` so the checksum format
  is identical to the one already stored in ``old_record_links.checksum``,
  guaranteeing that a re-run of the wizard on an unchanged source row
  produces a matching checksum and short-circuits to ``MappedSkip`` (Req
  9.6).
* :func:`lookup_via_links` — reads the ``old_record_links`` table on the
  uniqueness key ``(source_name, old_table, old_id)`` (see Requirement 9.5
  for the upsert contract) and returns the linked ``medismart_id`` if the
  row was already imported. Mappers call it as the second step of their
  idempotence lookup chain (after consulting any ``legacy_*_id`` column on
  the target table, per Req 9.1) and as the only lookup for entities whose
  target table has no dedicated ``legacy_*_id`` column (Req 9.2, 9.3, 9.4,
  9.7).
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol, Union, runtime_checkable

from backend.legacy_sql_import.parser import ParsedRow
from backend.migration.importer import compute_checksum as _importer_compute_checksum

__all__ = [
    "RowMapper",
    "MappedInsert",
    "MappedUpdate",
    "MappedSkip",
    "MappedError",
    "MappedWrite",
    "compute_checksum",
    "lookup_via_links",
]


# ── MappedWrite sum type ─────────────────────────────────────────────────────


@dataclass
class MappedInsert:
    """A new row to insert into ``target_table``.

    Attributes
    ----------
    target_table:
        Name of the MediSmart SQLite table the row belongs to (for example
        ``"patients"`` or ``"visits"``).
    columns:
        Column-name → value mapping for the new row. Values are already
        normalised by the mapper (dates parsed via
        :func:`backend.legacy_sql_import.dates.parse_legacy_date`,
        strings decoded, numerics converted, etc.).
    legacy_id_column:
        Name of the dedicated ``legacy_*_id`` column on the target table
        (for instance ``"legacy_patient_id"``), or ``None`` when the
        target table has no such column (the worker then relies solely on
        ``old_record_links`` for idempotence — Req 9.2-9.4).
    legacy_id_value:
        Source primary-key value to write into ``legacy_id_column`` when
        present.
    extra_inserts:
        Dependent rows that must be inserted in the same transaction once
        the principal row is in place (the worker substitutes the new
        principal row's ``id`` into ``columns`` keys whose value is the
        sentinel placeholder ``"__parent_id__"``). Used by
        :class:`ConsultationMapper` to emit ``vital_signs`` and
        ``anthropometric_records`` (Req 10.4, 10.5) and by
        :class:`OrdonnanceMapper` to emit one ``prescription_items`` row
        per source ``ordonnancemedicine`` (Req 10.11).
    """

    target_table: str
    columns: dict[str, Any]
    legacy_id_column: str | None = None
    legacy_id_value: int | str | None = None
    extra_inserts: list["MappedInsert"] = field(default_factory=list)


@dataclass
class MappedUpdate:
    """Update an existing target row identified by ``target_id``.

    ``mode`` controls the column merge strategy:

    * ``"fill_empty"`` — only update columns whose current value is null
      or an empty string. Used for the ``Fusionner`` conflict-resolution
      action and for the ``medicines_db`` enrichment path (Req 10.9).
    * ``"overwrite"`` — overwrite every supplied column. Used for the
      ``Écraser`` conflict-resolution action.
    """

    target_table: str
    target_id: int
    columns: dict[str, Any]
    mode: Literal["fill_empty", "overwrite"]


@dataclass
class MappedSkip:
    """Skip the row without writing.

    ``reason`` is a short machine-readable code consumed by the worker:

    * ``"duplicate"`` — the row collides with an existing row and the
      doctor chose ``Ignorer`` for that conflict.
    * ``"unchanged_checksum"`` — the row was previously imported and its
      checksum is unchanged (Req 9.6).
    * ``"missing_parent"`` — a dependent row references a legacy patient
      that cannot be linked to any MediSmart patient (Req 10.18).

    ``log_action`` is the value to write in ``import_logs.action`` for
    audit purposes (``"skipped"``, ``"skipped_missing_parent"``,
    ``"linked_to_existing_parent"``, ...). Empty string means the worker
    must not emit an ``import_logs`` row for this skip (e.g. unchanged
    checksum on a steady-state re-import does not need to log every row).
    """

    reason: str
    log_action: str = ""


@dataclass
class MappedError:
    """A deterministic mapping error detected by the mapper itself.

    Used for malformed source data the mapper cannot recover from (for
    instance, an ``ordonnancemedicine`` row whose parent ``ordonnance``
    is not present in the dump). The worker turns this into a single
    ``import_logs`` row with ``action='error'`` (Req 11.1, 11.2) and
    continues with the next source row.
    """

    error: str
    legacy_id: str | None = None


# Tagged-union alias the worker pattern-matches on. Using
# :data:`typing.Union` (rather than ``X | Y``) keeps the alias usable as a
# runtime annotation on every supported Python 3.11 interpreter.
MappedWrite = Union[MappedInsert, MappedUpdate, MappedSkip, MappedError]


# ── RowMapper Protocol ───────────────────────────────────────────────────────


@runtime_checkable
class RowMapper(Protocol):
    """Structural contract every per-category row mapper must satisfy.

    Each concrete mapper (``PatientMapper``, ``ConsultationMapper``, …)
    declares which source tables it consumes, which target tables it
    writes, which legacy-ID column it populates, and implements the
    idempotence lookup, the checksum, and the row-to-:data:`MappedWrite`
    translation.
    """

    #: Source MySQL tables this mapper consumes (e.g. ``["patient"]``,
    #: ``["rdvtable"]``, ``["consultation"]``). Multiple source tables can
    #: feed the same ``Entity_Category`` (``Rendez_Vous`` is fed by both
    #: ``rdvtable`` and ``appointments`` — Req 10.6, 10.7) so the registry
    #: in ``row_mappers/__init__.py`` maps each category to a list of
    #: mappers.
    source_tables: list[str]

    #: MediSmart target tables this mapper writes to (e.g.
    #: ``["visits", "vital_signs", "anthropometric_records"]`` for
    #: :class:`ConsultationMapper`).
    target_tables: list[str]

    #: Name of the dedicated ``legacy_*_id`` column on the principal
    #: target table, or ``None`` when the target table has no such
    #: column. Used by :meth:`lookup_existing` step 1 (Req 9.1).
    legacy_id_column: str | None

    def lookup_existing(
        self,
        conn: sqlite3.Connection,
        row: ParsedRow,
        source_name: str,
    ) -> int | None:
        """Return the ``id`` of an existing target row that already
        represents ``row`` (idempotence chain — Requirement 9).

        Implementations MUST consult, in order:

        1. The dedicated ``legacy_*_id`` column on the principal target
           table when :attr:`legacy_id_column` is not ``None`` (Req 9.1).
        2. ``old_record_links`` via :func:`lookup_via_links` keyed on
           ``(source_name, old_table, old_id)`` (Req 9.2, 9.3, 9.4, 9.7).

        Return ``None`` when no link can be established — the worker then
        treats the row as a fresh insertion candidate.
        """
        ...

    def checksum(self, row: ParsedRow) -> str:
        """Stable 16-hex-digit checksum over the source row's key fields.

        The same checksum is later written to
        ``old_record_links.checksum`` so a re-import of the same source
        row short-circuits to :class:`MappedSkip` with reason
        ``"unchanged_checksum"`` (Req 9.6). Implementations should call
        :func:`compute_checksum` on a dict of the columns that materially
        define the row (excluding free-form notes that may be re-edited
        between exports).
        """
        ...

    def map_row(
        self,
        conn: sqlite3.Connection,
        row: ParsedRow,
        conflict_resolution: str,
        patient_id_map: dict[int, int],
        source_name: str,
    ) -> MappedWrite:
        """Translate one :class:`ParsedRow` into a :data:`MappedWrite`.

        Parameters
        ----------
        conn:
            Read-only handle for parent lookups and existing-row queries.
            The mapper MUST NOT perform writes itself; the worker
            executes the returned :data:`MappedWrite` so every write is
            traced and counted.
        row:
            One source-table tuple, decoded by :class:`LegacyMysqlParser`.
        conflict_resolution:
            One of ``"ignore"``, ``"merge"``, ``"overwrite"``,
            ``"duplicate"`` (matching the four UI choices —
            Requirement 4.11). Mappers translate ``"merge"`` to
            ``MappedUpdate(mode="fill_empty")`` and ``"overwrite"`` to
            ``MappedUpdate(mode="overwrite")``.
        patient_id_map:
            Map from source legacy patient id → MediSmart ``patients.id``
            built up by :class:`PatientMapper` during the same job. Used
            by every dependent mapper (consultation, ordonnance, …) to
            resolve the parent FK without an extra DB query.
        source_name:
            Convention-bound dump filename used as the ``source_name``
            key in ``old_record_links`` (e.g.
            ``GestionMedicaleDBbackup_02-05-2026.sql``). Passed through
            to :meth:`lookup_existing` and any
            :func:`lookup_via_links` calls so every mapper writes the
            same key shape.
        """
        ...


# ── Helpers ──────────────────────────────────────────────────────────────────


def compute_checksum(values: dict[str, Any], fields: list[str] | None = None) -> str:
    """Re-export of :func:`backend.migration.importer.compute_checksum`.

    Centralised here so every row mapper produces a checksum format
    identical to the one already persisted by the original importer in
    ``old_record_links.checksum``. Sharing the implementation guarantees
    that a record imported via the legacy CSV/SQLite importer and a
    record imported via the new SQL-dump wizard collide on the same
    checksum, which is what makes Req 9.6 hold across the two import
    paths.

    Parameters
    ----------
    values:
        Mapping of column name → cell value. Only non-empty values
        contribute to the checksum (matching the existing
        :func:`backend.migration.importer.compute_checksum` semantics).
    fields:
        Optional explicit ordered list of keys to hash. When ``None``,
        the keys of ``values`` are used in sorted order (so callers do
        not need to remember to sort their dicts to get a stable hash).

    Returns
    -------
    str
        16-character lowercase hex prefix of the SHA-256 digest, matching
        the existing format already stored in ``old_record_links``.
    """

    return _importer_compute_checksum(values, fields)


def lookup_via_links(
    conn: sqlite3.Connection,
    source_name: str,
    old_table: str,
    old_id: int | str,
) -> int | None:
    """Return the MediSmart row id linked to the given legacy row, if any.

    Reads the ``old_record_links`` table on its uniqueness key
    ``(source_name, old_table, old_id)`` (see schema in
    ``backend/main.py:_ensure_schema``). The legacy row id is stored in
    ``old_id`` as text — :func:`backend.migration.importer._upsert_link`
    writes it as a Python string, so this function coerces ``old_id`` to
    ``str`` to be symmetric and case-insensitively safe across
    integer-vs-string call sites (e.g. a mapper may pass
    ``row.values[0]`` which is ``int`` for an integer PK).

    Parameters
    ----------
    conn:
        Open SQLite connection. The function executes a single
        ``SELECT`` and is therefore safe to call inside a read-only
        connection (``PRAGMA query_only=1``) when the caller needs to
        keep the active database read-only — for instance during the
        scan/conflict-detection phase that runs before any write.
    source_name:
        Convention-bound dump filename, e.g.
        ``"GestionMedicaleDBbackup_02-05-2026.sql"``.
    old_table:
        Name of the source MySQL table, e.g. ``"consultation"``,
        ``"ordonnance"``, ``"courrier"``.
    old_id:
        Primary-key value of the source row. Coerced to ``str`` to match
        the storage convention.

    Returns
    -------
    int | None
        ``medismart_id`` of the linked target row, or ``None`` if no
        link exists for the given key.
    """

    cursor = conn.execute(
        "SELECT medismart_id FROM old_record_links "
        "WHERE source_name = ? AND old_table = ? AND old_id = ? LIMIT 1",
        (source_name, old_table, str(old_id)),
    )
    row = cursor.fetchone()
    if row is None:
        return None
    # ``row`` is either a ``sqlite3.Row`` (when the connection has
    # ``row_factory=sqlite3.Row``) or a plain tuple. Both support index
    # access on position 0, so this works under both configurations.
    medismart_id = row[0]
    return int(medismart_id) if medismart_id is not None else None
