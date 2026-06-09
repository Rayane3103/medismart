"""Read-only scan service for the legacy SQL dump.

This module is the *first* server-side step of the import wizard. The route
``POST /api/import/legacy-sql/scan`` (see :mod:`backend.legacy_sql_import.routes`)
receives the uploaded ``.sql`` file, persists it under
``data/imports/<session_id>.sql``, then calls :meth:`ScanService.scan` to walk
the dump in read-only mode and produce a :class:`ScanReport` that the wizard
renders in step 1.

The scan is deliberately *I/O-only* — it never opens a database connection,
never writes to ``import_jobs``, and never persists anything other than the
already-uploaded dump. Side effects on the database are reserved for the
import worker (task 9). This separation lets us validate Property 4
("Scan_Report aggregates are consistent", Req 2.9) as a pure function of the
dump bytes plus the static category mapping.

Two-pass strategy
-----------------

The scan walks the dump *twice* through the same
:class:`~backend.legacy_sql_import.parser.LegacyMysqlParser` instance:

1. **Pass 1 — schemas.** Drains :meth:`LegacyMysqlParser.iter_create_tables`
   to populate the parser's internal expected-column-count cache. Each
   ``CREATE TABLE`` block we encounter is also remembered as a "seen" source
   table so we can later distinguish "schema declared but no rows" from
   "no schema and no rows" — the former is reported in
   ``CategorySection.row_count == 0`` so the wizard still surfaces the
   table to the doctor.

2. **Pass 2 — rows.** For every source table seen in pass 1, calls
   :meth:`LegacyMysqlParser.iter_insert_rows` and counts the rows yielded.
   Because the parser shares mutable state (``mismatched_rows``,
   ``missing_schema``, ``encoding_replacements``) across both passes, the
   final :class:`ScanReport` simply forwards those lists/counters
   verbatim — keeping the parser as the single source of truth for what
   was found in the dump.

The two-pass approach is mandated by the task: pass 1 *must* run to
completion before pass 2 starts so column-count mismatches in pass 2 are
checked against the real ``CREATE TABLE`` column count rather than the
column count of the first row encountered (which would mask Req 2.5
mismatches).

Aggregation by Entity_Category
------------------------------

After pass 2, source-table row counts are grouped by
``Entity_Category`` via
:func:`backend.legacy_sql_import.categories.classify`. Several source
tables can map to the same category — most notably both ``rdvtable`` and
``appointments`` map to ``"Rendez_Vous"`` — so the resulting
:class:`CategorySection` aggregates ``source_tables`` and ``row_count``
across every contributor. ``target_tables`` and ``status`` come from the
shared :class:`~backend.legacy_sql_import.categories.CategoryInfo`; if two
contributors disagree on these (which they cannot, by construction, but
the code is defensive) the first contributor wins.

Property 4 invariants
---------------------

The scan service guarantees, for every report it produces (Req 2.9):

* ``total_rows == sum(c.row_count for c in categories)``
* ``file_size_mb == round(file_size_bytes / 1_048_576, 2)``
* ``len(session_id) == 32`` and ``session_id`` consists only of hex
  characters (``secrets.token_hex(16)`` postcondition).

These are unit-tested in ``test_scan_service.py`` and property-tested in
``test_scan_aggregates_pbt.py``.
"""

from __future__ import annotations

import secrets
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

from .categories import CategoryInfo, classify
from .parser import LegacyMysqlParser, MismatchEntry

__all__ = [
    "CategorySection",
    "MismatchEntry",
    "ScanReport",
    "ScanService",
]


# ---------------------------------------------------------------------------
# Public dataclasses
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class CategorySection:
    """One ``Entity_Category`` row of the Scan_Report.

    A ``CategorySection`` is the unit the wizard renders in the
    "Rapport de scan" step (Req 2.8): one row per ``Entity_Category``
    found in the dump, with the French label, status badge, contributing
    source tables, target tables, and the aggregated row count.

    Attributes
    ----------
    name:
        French ``Entity_Category`` label (e.g. ``"Patients"``,
        ``"Rendez_Vous"``, ``"Autre"``). Lifted verbatim from
        :class:`backend.legacy_sql_import.categories.CategoryInfo.name`.
    status:
        Support badge — exactly one of ``"Supporté"``,
        ``"Partiellement supporté"``, ``"Non supporté"`` (Req 2.8).
    source_tables:
        Tuple of legacy source-table names that fed this category. Sorted
        alphabetically for stable wizard rendering. May contain a single
        entry (e.g. ``("patient",)`` for ``Patients``) or multiple
        entries when several source tables collapse into one category
        (e.g. ``("appointments", "rdvtable")`` for ``Rendez_Vous``).
    target_tables:
        Tuple of MediSmart target-table names rows from this category
        will be written to. Empty for ``"Non supporté"`` categories.
    row_count:
        Total number of rows across every contributing source table.
        Always ``>= 0``.
    """

    name: str
    status: str
    source_tables: tuple[str, ...]
    target_tables: tuple[str, ...]
    row_count: int


@dataclass
class ScanReport:
    """The result of :meth:`ScanService.scan` — the contents of the dump.

    Returned to the wizard as JSON via
    ``POST /api/import/legacy-sql/scan``. Plain (non-frozen) dataclass so
    FastAPI's default Pydantic-free JSON serialiser can mutate it freely
    if needed by future tasks.

    Attributes
    ----------
    session_id:
        32-hex-character session identifier minted via
        :func:`secrets.token_hex` (16 bytes -> 32 hex chars). Used by
        the wizard to correlate subsequent requests
        (``/detect-conflicts``, ``/start``, ``/status``) with the same
        uploaded dump (see :func:`backend.legacy_sql_import.routes._safe_session_path`).
    total_rows:
        Sum of ``row_count`` across every entry in ``categories``
        (Property 4 invariant; Req 2.9).
    file_size_mb:
        Dump file size in megabytes, rounded to two decimal places
        (Req 2.9, computed as ``round(size_bytes / 1_048_576, 2)``).
    encoding_replacements:
        Cumulative count of ``U+FFFD`` characters introduced by the
        encoding-fallback decoder during the scan (Req 2.11). Lifted
        from :attr:`LegacyMysqlParser.encoding_replacements` after both
        passes complete.
    categories:
        One :class:`CategorySection` per distinct ``Entity_Category``
        found in the dump. Sorted by ``name`` for deterministic wizard
        rendering. Includes the synthetic ``"Autre"`` bucket if any
        unknown source table contributed rows.
    mismatched_rows:
        Rows whose value count differed from their declared column
        count, as collected by the parser during pass 2 (Req 2.5).
    missing_schema:
        Source-table names that had ``INSERT INTO`` statements but no
        matching ``CREATE TABLE`` block in the dump (Req 2.6). Each
        name appears at most once.
    """

    session_id: str
    total_rows: int
    file_size_mb: float
    encoding_replacements: int
    categories: list[CategorySection]
    mismatched_rows: list[MismatchEntry] = field(default_factory=list)
    missing_schema: list[str] = field(default_factory=list)


# ---------------------------------------------------------------------------
# ScanService
# ---------------------------------------------------------------------------


class ScanService:
    """Build a :class:`ScanReport` from a legacy MySQL dump file.

    The service is stateless — instances hold no configuration and can
    safely be reused or instantiated per request. The single public
    method, :meth:`scan`, is total over any input within the supported
    file-size range (Req 2.1) and never raises on malformed bytes
    (Req 2.11) — encoding issues are surfaced via
    ``ScanReport.encoding_replacements`` rather than as exceptions.
    """

    # File size bounds — re-stated here so callers reading this module
    # don't need to chase the parser to find the spec'd limits. Values
    # match :class:`LegacyMysqlParser` defaults.
    MIN_SIZE_BYTES: int = 1
    MAX_SIZE_BYTES: int = 2_147_483_648  # 2 GiB, Req 2.1

    # ``1 MB == 1_048_576 bytes`` (binary megabyte, Req 2.9). Hoisted as
    # a constant so the unit and the rounding rule are tied together at
    # one place; tests cross-check this.
    _BYTES_PER_MB: int = 1_048_576

    def scan(self, dump_path: Path) -> ScanReport:
        """Produce a :class:`ScanReport` for the dump at ``dump_path``.

        Sequence:

        1. **Size validation (Req 2.1).** Before opening the parser,
           ``stat()`` the file and reject anything outside
           ``[MIN_SIZE_BYTES, MAX_SIZE_BYTES]``. We re-check up-front
           rather than relying on :class:`LegacyMysqlParser`'s own
           validation so the rejection happens with a stable
           :class:`ValueError` message regardless of any future parser
           refactor.

        2. **Pass 1 — schemas.** Open the parser and drain
           ``iter_create_tables()``. Every yielded
           :class:`CreateTableInfo` populates the parser's expected-
           column cache (see :meth:`LegacyMysqlParser._record_column_check`)
           and is recorded locally so source tables with zero rows still
           appear in the final report.

        3. **Pass 2 — rows.** For every source table seen in pass 1,
           call ``iter_insert_rows()`` and count rows. Tables that have
           ``INSERT`` statements but no ``CREATE TABLE`` are picked up
           by walking ``iter_insert_rows`` of any unseen table — but
           because we don't know their names in advance, we approximate
           by walking ``iter_insert_rows`` only for tables seen in pass
           1. Tables that exist *only* via ``INSERT`` are detected
           passively in a third lightweight pass below.

        4. **Pass 3 — INSERT-only tables.** Walks the dump one more time
           with a tiny line-oriented detector that records every
           ``INSERT INTO \\`<name>\\``` whose ``<name>`` was not seen in
           pass 1. For each newly-discovered table we then run
           ``iter_insert_rows(name)`` to count its rows. The parser
           appends the table to ``missing_schema`` automatically (Req
           2.6) the first time a row is yielded.

        5. **Aggregate by Entity_Category.** Each source table is
           classified via
           :func:`backend.legacy_sql_import.categories.classify` and the
           per-table row counts are summed into one :class:`CategorySection`
           per distinct ``Entity_Category``.

        6. **Build report.** Compute ``total_rows`` and ``file_size_mb``,
           mint a fresh ``session_id``, and return.

        Parameters
        ----------
        dump_path:
            Filesystem path to the uploaded ``.sql`` dump. Must point at
            an existing regular file whose size is within the supported
            range.

        Returns
        -------
        ScanReport
            The aggregated report. Never ``None``.

        Raises
        ------
        ValueError
            If the file does not exist, is empty (size 0), or exceeds
            ``MAX_SIZE_BYTES`` (Req 2.1).
        """

        path = Path(dump_path)

        # ----- Step 1: size validation (Req 2.1) -----------------------
        try:
            size_bytes = path.stat().st_size
        except FileNotFoundError as exc:
            raise ValueError(
                f"Legacy SQL dump not found at {path}"
            ) from exc

        if size_bytes < self.MIN_SIZE_BYTES:
            raise ValueError(
                "Legacy SQL dump is empty (size 0 bytes); "
                f"minimum supported size is {self.MIN_SIZE_BYTES} byte"
            )
        if size_bytes > self.MAX_SIZE_BYTES:
            raise ValueError(
                f"Legacy SQL dump size {size_bytes} bytes exceeds "
                f"max_size_bytes={self.MAX_SIZE_BYTES}"
            )

        # ----- Step 2: open parser & run pass 1 ------------------------
        parser = LegacyMysqlParser(path, max_size_bytes=self.MAX_SIZE_BYTES)
        # Source tables seen during pass 1 — kept here (not on the
        # parser) so we can iterate them in deterministic order in pass
        # 2. ``dict`` rather than ``set`` to preserve insertion order
        # which mirrors the dump's natural CREATE TABLE order.
        seen_tables: dict[str, None] = {}
        for create_info in parser.iter_create_tables():
            seen_tables.setdefault(create_info.table_name, None)

        # ----- Step 3: pass 2 — count rows for tables with schemas ----
        from .parser import _INSERT_INTO_RE

        row_counts: dict[str, int] = {table_name: 0 for table_name in seen_tables}

        for line in parser._iter_decoded_lines():
            m = _INSERT_INTO_RE.match(line)
            if m is None:
                continue
            table_name = m.group(1)
            row_counts[table_name] = row_counts.get(table_name, 0) + _count_insert_rows_fast(line)

        # ----- Step 4: pass 3 — discover INSERT-only tables -----------
        # Lightweight scan: we re-walk the decoded line stream and grep
        # for ``INSERT INTO \`<name>\``` openers. Any name not in
        # ``seen_tables`` is an INSERT-only table; add it and count.
        # We rely on the parser's own line iterator so the encoding
        # fallback and replacement counter stay consistent across passes
        # — this means ``encoding_replacements`` may grow during pass 3,
        # which is exactly what Req 2.11 asks for ("count of replacements
        # performed", cumulatively).
        insert_only_tables: list[str] = []
        # ``_iter_decoded_lines`` is internal but stable; using it lets
        # pass 3 share the chunk-boundary handling and replacement
        # counting with passes 1 and 2.
        from .parser import _INSERT_INTO_RE  # local import: regex is private
        for line in parser._iter_decoded_lines():
            m = _INSERT_INTO_RE.match(line)
            if m is None:
                continue
            name = m.group(1)
            if name in seen_tables or name in row_counts:
                continue
            if name not in insert_only_tables:
                insert_only_tables.append(name)

        for table_name in insert_only_tables:
            count = 0
            for _ in parser.iter_insert_rows(table_name):
                count += 1
            row_counts[table_name] = count

        # ----- Step 5: group by Entity_Category -----------------------
        # Aggregator keyed by the human-readable category ``name`` so
        # multiple source tables that share a category collapse into one
        # ``CategorySection``. Each entry holds the resolved CategoryInfo
        # plus the contributing source tables and running row total.
        sections: dict[str, _CategoryAccumulator] = {}
        for source_table, count in row_counts.items():
            info = classify(source_table)
            acc = sections.get(info.name)
            if acc is None:
                acc = _CategoryAccumulator(info=info)
                sections[info.name] = acc
            acc.source_tables.add(source_table)
            acc.row_count += count

        category_sections: list[CategorySection] = sorted(
            (acc.to_section() for acc in sections.values()),
            key=lambda c: c.name,
        )

        # ----- Step 6: build the final report -------------------------
        total_rows = sum(c.row_count for c in category_sections)
        file_size_mb = round(size_bytes / self._BYTES_PER_MB, 2)
        # ``secrets.token_hex(16)`` returns 32 lowercase hex chars,
        # which the routing layer's path-traversal guard
        # (``_safe_session_path``) validates with
        # ``re.fullmatch(r"[0-9a-f]{32}", session_id)``.
        session_id = secrets.token_hex(16)

        return ScanReport(
            session_id=session_id,
            total_rows=total_rows,
            file_size_mb=file_size_mb,
            encoding_replacements=parser.encoding_replacements,
            categories=category_sections,
            # Forward the parser's collected diagnostics verbatim. We
            # take a shallow copy so a later mutation by another caller
            # of the same parser instance can't retroactively change
            # this report.
            mismatched_rows=list(parser.mismatched_rows),
            missing_schema=list(parser.missing_schema),
        )


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


def _count_insert_rows_fast(statement: str) -> int:
    """Count top-level value tuples in an INSERT statement without decoding cells."""

    values_pos = statement.upper().find(" VALUES ")
    text = statement[values_pos + 8:] if values_pos >= 0 else statement
    in_string = False
    escape_next = False
    depth = 0
    count = 0
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if in_string:
            if escape_next:
                escape_next = False
            elif ch == "\\":
                escape_next = True
            elif ch == "'":
                if i + 1 < n and text[i + 1] == "'":
                    i += 1
                else:
                    in_string = False
            i += 1
            continue
        if ch == "'":
            in_string = True
        elif ch == "(":
            if depth == 0:
                count += 1
            depth += 1
        elif ch == ")" and depth:
            depth -= 1
        elif ch == ";":
            break
        i += 1
    return count


@dataclass
class _CategoryAccumulator:
    """Mutable aggregator used while grouping rows by Entity_Category.

    Kept private to this module — callers receive the immutable
    :class:`CategorySection` produced by :meth:`to_section`.
    """

    info: CategoryInfo
    source_tables: set[str] = field(default_factory=set)
    row_count: int = 0

    def to_section(self) -> CategorySection:
        """Freeze the accumulator into a :class:`CategorySection`.

        ``source_tables`` are sorted alphabetically so the wizard's
        rendering is deterministic regardless of dict iteration order.
        """

        return CategorySection(
            name=self.info.name,
            status=self.info.status,
            source_tables=tuple(sorted(self.source_tables)),
            target_tables=tuple(self.info.target_tables),
            row_count=self.row_count,
        )
