"""Streaming parser for legacy ``GestionMedicale`` MySQL dumps.

This module hosts :class:`LegacyMysqlParser` — a memory-bounded parser that
walks a MySQL ``mysqldump``-style ``.sql`` file line by line, never loading
the full file into RAM, and yields:

* :class:`CreateTableInfo` records for each ``CREATE TABLE \\`<name>\\` (...)``
  block (``iter_create_tables``).
* :class:`ParsedRow` records for each tuple inside an
  ``INSERT INTO \\`<table>\\` ... VALUES (..),(..),...;`` block, possibly
  spanning multiple lines (``iter_insert_rows``).

It also exposes a serialiser companion that is intentionally filled in by a
sibling task so this module can ship in independently reviewable slices:

* :meth:`LegacyMysqlParser.serialize_insert_block` — round-trip serialiser,
  **task 2.3**.

The escape decoder :func:`unescape_token` (also exposed as
:meth:`LegacyMysqlParser.unescape_token`) is implemented in this module
(task 2.2) and used directly by :meth:`LegacyMysqlParser.iter_insert_rows`.

The parser is purely structural. It never connects to SQLite, never opens a
network resource, and never logs to ``import_logs`` — those side effects are
the responsibility of :mod:`backend.legacy_sql_import.scan_service`,
:mod:`backend.legacy_sql_import.conflict_detector`, and the import worker.
The mutable state on the parser instance (``mismatched_rows``,
``missing_schema``, ``encoding_replacements``) is scoped to a single parser
instance and is mutated only as the iterators advance.

Two-pass usage contract
-----------------------

The typical caller (the scan service and the import worker) does:

1. Construct a parser bound to the dump path.
2. Iterate ``iter_create_tables()`` to completion. This populates the
   internal column-count cache so subsequent ``iter_insert_rows`` calls can
   detect column-count mismatches accurately (Requirement 2.5).
3. For each table of interest, iterate ``iter_insert_rows(table)``.

Calling ``iter_insert_rows`` *before* ``iter_create_tables`` is also valid:
the parser falls back to inferring the expected column count from the first
parsed row of that table, and records the table name once in
``missing_schema`` so the wizard can flag it (Requirement 2.6).

In-memory testing
-----------------

The :meth:`LegacyMysqlParser.from_string` classmethod returns a parser that
reads from an in-memory ``str`` instead of the filesystem. This is the
canonical entry point for property-based tests (task 2.4) and the fast unit
tests (task 2.7). The size validation in this branch is performed against
the UTF-8 byte length of the supplied string so it stays consistent with the
on-disk path.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, Iterable, Iterator

from .encoding import decode_with_fallback

__all__ = [
    "ParsedRow",
    "CreateTableInfo",
    "MismatchEntry",
    "LegacyMysqlParser",
    "unescape_token",
]


# ---------------------------------------------------------------------------
# Public dataclasses
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ParsedRow:
    """A single tuple parsed from an ``INSERT INTO ... VALUES (...)`` block.

    Attributes
    ----------
    index:
        Zero-based position of this tuple within its source table, counted
        across every ``INSERT INTO`` statement targeting that table.
    source_table:
        Name of the source table (the identifier between backticks in
        ``INSERT INTO \\`...\\``).
    values:
        Decoded Python values for each column position, in the order they
        appear inside the tuple. ``None`` represents an unquoted ``NULL``;
        the literal string ``"NULL"`` represents a quoted ``'NULL'``.
        Numeric / decimal cells are ``int`` or :class:`decimal.Decimal`,
        decoded by :func:`unescape_token` (task 2.2).
    """

    index: int
    source_table: str
    values: list[Any]


@dataclass(frozen=True)
class CreateTableInfo:
    """Schema metadata for a single ``CREATE TABLE`` block.

    Attributes
    ----------
    table_name:
        The identifier between backticks after ``CREATE TABLE``.
    columns:
        Ordered list of column names, preserving the exact case used in the
        dump (real GestionMedicale dumps emit lowercase, but the parser
        does not normalise).
    """

    table_name: str
    columns: list[str]


@dataclass
class MismatchEntry:
    """One row whose value count did not match its declared column count.

    Plain (non-frozen) dataclass because the scan service currently appends
    these as-is and never hashes them.

    Attributes
    ----------
    source_table:
        Source table the offending row belongs to.
    row_index:
        Zero-based row index within ``source_table``.
    expected_columns:
        Column count from the matching ``CREATE TABLE`` (or the column
        count of the first parsed row when the table has no schema; see
        Requirement 2.6).
    actual_columns:
        The column count this particular row produced.
    """

    source_table: str
    row_index: int
    expected_columns: int
    actual_columns: int


# ---------------------------------------------------------------------------
# Token decoder (task 2.2) and serialiser companion (task 2.3)
# ---------------------------------------------------------------------------


# Single-character backslash escapes recognised inside quoted literals.
# The mapping is the standard MySQL set documented in Requirement 2.3.
# Keys are the character that follows the leading backslash (one byte);
# values are the decoded character. Any escape ``\X`` whose ``X`` is not
# in this table decodes to bare ``X`` — this matches MySQL's permissive
# default where unknown escapes drop the backslash.
_MYSQL_BACKSLASH_DECODE: dict[str, str] = {
    "\\": "\\",
    "'": "'",
    '"': '"',
    "n": "\n",
    "r": "\r",
    "t": "\t",
    "0": "\0",
    "Z": "\x1a",
    "b": "\b",
}

# Inverse map for the serialiser (task 2.3). Substitution order matters:
# the backslash itself must be substituted first so that subsequent
# substitutions which insert backslashes (e.g. ``\n``) do not get
# re-escaped on a second pass. The order below is preserved by
# iterating the tuple in :meth:`LegacyMysqlParser.serialize_insert_block`.
_MYSQL_BACKSLASH_ENCODE_ORDER: tuple[tuple[str, str], ...] = (
    ("\\", "\\\\"),     # MUST be first.
    ("\0", "\\0"),
    ("\x1a", "\\Z"),
    ("\b", "\\b"),
    ("\n", "\\n"),
    ("\r", "\\r"),
    ("\t", "\\t"),
    ("'", "\\'"),
)


def unescape_token(raw: str, quoted: bool) -> Any:
    """Decode a single MySQL ``VALUES`` token.

    Parameters
    ----------
    raw:
        For quoted literals (``quoted=True``), the content *between* the
        surrounding single quotes — backslash escape sequences are still
        present as their two-character source form (e.g. ``"\\\\n"`` for
        a newline escape). For unquoted literals (``quoted=False``), the
        trimmed token text (``"NULL"``, ``"42"``, ``"-3.14"`` …).
    quoted:
        ``True`` when ``raw`` was originally enclosed in single quotes,
        ``False`` for an unquoted literal.

    Returns
    -------
    Any
        - Python ``None`` for an unquoted ``NULL`` token (case-sensitive
          uppercase match — real ``mysqldump`` output is consistent).
        - The string ``"NULL"`` for a quoted ``'NULL'`` token (the value
          remains a string per Requirement 2.4).
        - A Python :class:`int` for unquoted integer tokens.
        - A Python :class:`decimal.Decimal` for unquoted decimal tokens
          (anything that ``int`` rejects but :class:`Decimal` accepts).
        - A Python :class:`str` for any quoted literal, with all escape
          sequences decoded per Requirements 2.3 and 2.4.
        - The raw token unchanged when it is unquoted but neither the
          ``NULL`` keyword nor a numeric literal — defensive path used
          for unsupported tokens such as ``TRUE``, ``FALSE`` or hex
          literals which do not appear in real GestionMedicale dumps.

    Notes
    -----
    The decoder applies the doubled-quote MySQL escape ``''`` *before*
    backslash escapes. Mixing the two on the same character is allowed
    by MySQL; processing them in this order matches the reference server
    behaviour and keeps the round-trip property (Requirement 2.10) total
    over the strategies described in design "PBT 1".
    """

    if not quoted:
        # Unquoted token — only ``NULL``, integer, decimal supported.
        if raw == "NULL":
            return None
        try:
            return int(raw)
        except ValueError:
            pass
        try:
            return Decimal(raw)
        except (InvalidOperation, ValueError):
            pass
        # Defensive fallthrough: keep the token as-is so the caller can
        # decide what to do with truly exotic literals (TRUE/FALSE, hex,
        # bit literals). The scan path simply forwards them to the row
        # mappers.
        return raw

    # Quoted literal: first collapse the doubled-quote escape, then
    # decode backslash escapes left to right.
    # Step 1 — ``''`` -> ``'``. Performed before backslash decoding so
    # ``\\''`` (a literal backslash followed by an apostrophe) decodes
    # to ``\'`` rather than corrupting the backslash run.
    out_chars: list[str] = []
    i = 0
    n = len(raw)
    # First, walk the string emitting characters, collapsing ``''``.
    # We can't do a naive ``raw.replace("''", "'")`` because that would
    # also collapse a literal apostrophe inside a sequence like
    # ``\'\'`` which is two backslash-escaped apostrophes (each a single
    # apostrophe after backslash decoding). The lexer has already
    # preserved ``\'`` as the two characters ``\`` + ``'``, so detecting
    # ``''`` correctly requires skipping over backslash sequences.
    intermediate: list[str] = []
    while i < n:
        ch = raw[i]
        if ch == "\\" and i + 1 < n:
            # Preserve the backslash escape verbatim — it is decoded in
            # the next pass.
            intermediate.append(raw[i])
            intermediate.append(raw[i + 1])
            i += 2
            continue
        if ch == "'" and i + 1 < n and raw[i + 1] == "'":
            intermediate.append("'")
            i += 2
            continue
        intermediate.append(ch)
        i += 1
    # Step 2 — decode backslash escapes.
    j = 0
    m = len(intermediate)
    while j < m:
        ch = intermediate[j]
        if ch == "\\" and j + 1 < m:
            nxt = intermediate[j + 1]
            out_chars.append(_MYSQL_BACKSLASH_DECODE.get(nxt, nxt))
            j += 2
            continue
        out_chars.append(ch)
        j += 1
    return "".join(out_chars)


# ---------------------------------------------------------------------------
# Internal regex / constants
# ---------------------------------------------------------------------------

# ``CREATE TABLE \`<name>\``` — opener line. Allows the optional
# ``IF NOT EXISTS`` qualifier MySQL dumps occasionally include.
_CREATE_TABLE_RE = re.compile(
    r"^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`([^`]+)`",
    re.IGNORECASE,
)

# A column-definition line inside a CREATE TABLE block: starts with a
# backtick-enclosed identifier. Constraint lines (PRIMARY KEY, KEY,
# UNIQUE KEY, CONSTRAINT, FOREIGN KEY, FULLTEXT KEY, INDEX) start with one
# of those keywords *before* any backticked identifier, so this pattern
# correctly excludes them.
_COLUMN_DEF_RE = re.compile(r"^\s*`([^`]+)`")

# Constraint-line opener tokens that may precede a backticked identifier
# but should not be mistaken for column names. The check is case-insensitive.
_CONSTRAINT_PREFIXES = (
    "PRIMARY KEY",
    "UNIQUE KEY",
    "FULLTEXT KEY",
    "FULLTEXT INDEX",
    "SPATIAL KEY",
    "SPATIAL INDEX",
    "FOREIGN KEY",
    "CONSTRAINT",
    "KEY ",
    "KEY(",
    "INDEX ",
    "INDEX(",
)

# ``INSERT INTO \`<table>\``` — opener. Captures the table name only; the
# parser then walks forward to ``VALUES`` and through the comma-separated
# tuple list, terminated by the first ``;`` that is not inside a quoted
# string literal.
_INSERT_INTO_RE = re.compile(
    r"^\s*INSERT\s+INTO\s+`([^`]+)`",
    re.IGNORECASE,
)


# Read chunk size for the on-disk path. 64 KiB is a good compromise between
# syscall overhead and peak memory: a single chunk plus the small carry
# buffer holds, in the worst case, a couple of thousand short rows.
_READ_CHUNK_BYTES = 64 * 1024


# ---------------------------------------------------------------------------
# LegacyMysqlParser
# ---------------------------------------------------------------------------


class LegacyMysqlParser:
    """Streaming parser for legacy GestionMedicale MySQL dump files.

    Construct with either a filesystem path::

        parser = LegacyMysqlParser(Path("dump.sql"))

    or with an in-memory string for tests::

        parser = LegacyMysqlParser.from_string(\"INSERT INTO `t` VALUES (1);\")

    Then iterate the public methods :meth:`iter_create_tables` and
    :meth:`iter_insert_rows`. Both methods are re-entrant: each call opens
    a fresh stream over the source dump.

    Public mutable state
    --------------------

    The following attributes are mutated as the iterators advance and are
    read by the scan service and import worker after iteration completes:

    * ``mismatched_rows`` — list of :class:`MismatchEntry` records, one per
      row whose value count differed from the declared (or first-row-
      inferred) column count for its table (Requirement 2.5).
    * ``missing_schema`` — list of source-table names that had no
      ``CREATE TABLE`` block in the dump but were referenced by an
      ``INSERT INTO`` statement (Requirement 2.6). Each table name appears
      at most once.
    * ``encoding_replacements`` — cumulative count of U+FFFD characters the
      decoder had to introduce when neither UTF-8 nor Latin-1 nor CP-1252
      could strictly decode a chunk (Requirement 2.11). Counted once per
      stream traversal; an additional traversal adds to the same counter.
    """

    # Re-export so callers / tests don't have to know they live at module
    # level.
    ParsedRow = ParsedRow
    CreateTableInfo = CreateTableInfo
    MismatchEntry = MismatchEntry

    # Expose the module-level decoder as a static method too, matching the
    # design contract (``LegacyMysqlParser.unescape_token``). Both the
    # module-level function and the class attribute resolve to the same
    # implementation so callers / tests can pick whichever spelling reads
    # best in context.
    unescape_token = staticmethod(unescape_token)

    def __init__(
        self,
        dump_path: Path,
        max_size_bytes: int = 2_147_483_648,
    ) -> None:
        """Bind the parser to a dump file on disk and validate its size.

        Parameters
        ----------
        dump_path:
            Absolute or relative path to the ``.sql`` dump.
        max_size_bytes:
            Upper bound (inclusive) on the dump's byte size. Defaults to
            2 GiB, matching Requirement 2.1. Must be at least 1.

        Raises
        ------
        ValueError
            If the file does not exist, or its size is below 1 byte, or
            its size exceeds ``max_size_bytes``.
        """

        # Track the in-memory mode by leaving ``_in_memory_text`` set to
        # ``None`` here; the ``from_string`` classmethod populates it
        # without going through this initialiser.
        self.dump_path: Path = Path(dump_path)
        self.max_size_bytes: int = int(max_size_bytes)
        self._in_memory_text: str | None = None

        if self.max_size_bytes < 1:
            raise ValueError(
                f"max_size_bytes must be >= 1 (got {self.max_size_bytes})"
            )

        # ``stat()`` raises FileNotFoundError naturally; we re-raise as
        # ValueError for a uniform "out-of-range" diagnostic surface.
        try:
            file_size = self.dump_path.stat().st_size
        except FileNotFoundError as exc:
            raise ValueError(
                f"Legacy SQL dump not found at {self.dump_path}"
            ) from exc

        self._validate_size(file_size)
        self._file_size_bytes: int = file_size

        # Public mutable state populated by the iterators.
        self.mismatched_rows: list[MismatchEntry] = []
        self.missing_schema: list[str] = []
        self.encoding_replacements: int = 0

        # Internal column-count cache: source-table -> expected column
        # count. Populated by ``iter_create_tables`` and consulted by
        # ``iter_insert_rows`` to flag mismatches.
        self._expected_columns: dict[str, int] = {}

    # ------------------------------------------------------------------
    # Construction / validation helpers
    # ------------------------------------------------------------------

    @classmethod
    def from_string(cls, s: str) -> "LegacyMysqlParser":
        """Return a parser bound to an in-memory dump string.

        Useful for unit and property-based tests so they do not need to
        write fixtures to a temporary file. Size validation is performed
        against the UTF-8 byte length of ``s`` (matching the on-disk
        contract).

        Parameters
        ----------
        s:
            The full dump contents.

        Raises
        ------
        ValueError
            If the encoded byte length is less than 1 or greater than the
            default ``max_size_bytes`` (2 GiB).
        """

        # Bypass __init__ so we don't try to ``stat()`` a non-existent file.
        instance = cls.__new__(cls)
        instance.dump_path = Path("<memory>")
        instance.max_size_bytes = 2_147_483_648
        instance._in_memory_text = s

        encoded = s.encode("utf-8")
        instance._validate_size(len(encoded))
        instance._file_size_bytes = len(encoded)

        instance.mismatched_rows = []
        instance.missing_schema = []
        instance.encoding_replacements = 0
        instance._expected_columns = {}
        return instance

    def _validate_size(self, size_bytes: int) -> None:
        """Raise ``ValueError`` when ``size_bytes`` is out of range.

        The lower bound is hard-coded to 1 (Requirement 2.1) — empty
        dumps are rejected earlier by the upload pipeline (Requirement
        1.4) but this guard provides defense in depth for direct callers.
        """

        if size_bytes < 1:
            raise ValueError(
                "Legacy SQL dump is empty (size 0 bytes); "
                "minimum supported size is 1 byte"
            )
        if size_bytes > self.max_size_bytes:
            raise ValueError(
                f"Legacy SQL dump size {size_bytes} bytes exceeds "
                f"max_size_bytes={self.max_size_bytes}"
            )

    # ------------------------------------------------------------------
    # Decoded-character stream
    # ------------------------------------------------------------------

    def _iter_decoded_chunks(self) -> Iterator[str]:
        """Yield decoded ``str`` chunks of the dump.

        For the on-disk path, the file is opened in binary mode and read
        in 64 KiB blocks; each block is decoded via
        :func:`backend.legacy_sql_import.encoding.decode_with_fallback`
        and the parser's ``encoding_replacements`` counter is updated.

        For the in-memory path (``from_string``), the entire string is
        yielded once. Encoding replacements are counted from the
        already-encoded UTF-8 bytes so the counter remains meaningful in
        both modes.

        Notes on chunk-boundary correctness
        -----------------------------------
        Reading in fixed-size byte chunks can split a multi-byte UTF-8
        sequence at the chunk boundary and cause spurious U+FFFD
        replacements. To avoid that we hold back any trailing bytes that
        look like the start of a multi-byte UTF-8 sequence and prepend
        them to the next chunk before decoding.

        For SQL dumps this matters mostly for diacritics in patient names
        (``é``, ``à``, ``ô`` …). Without the carry, a chunk ending in
        ``0xC3`` (the lead byte of ``é`` in UTF-8) would be replaced with
        U+FFFD and the next chunk would start with a stray continuation
        byte ``0xA9`` that is also unrecognisable in strict mode. With the
        carry, both are decoded together as the original ``é``.
        """

        if self._in_memory_text is not None:
            # Cheap, total path: one yield, replacements counted via the
            # standard helper so the public counter stays meaningful.
            decoded, replacements = decode_with_fallback(
                self._in_memory_text.encode("utf-8")
            )
            self.encoding_replacements += replacements
            yield decoded
            return

        carry = b""
        with self.dump_path.open("rb") as handle:
            while True:
                chunk = handle.read(_READ_CHUNK_BYTES)
                if not chunk:
                    break
                buf = carry + chunk
                # Find the last byte that is *not* a UTF-8 continuation
                # byte — the lead byte of a possible incomplete sequence.
                # If the trailing few bytes form a complete UTF-8
                # sequence the split happens between them and decoding
                # works as-is.
                hold = _utf8_carry_length(buf)
                if hold:
                    carry = buf[-hold:]
                    buf = buf[:-hold]
                else:
                    carry = b""

                decoded, replacements = decode_with_fallback(buf)
                self.encoding_replacements += replacements
                yield decoded

            # Flush whatever is left in the carry. If it was a real
            # incomplete sequence ``decode_with_fallback`` will fall back
            # to Latin-1 / CP-1252 which are total over single bytes.
            if carry:
                decoded, replacements = decode_with_fallback(carry)
                self.encoding_replacements += replacements
                yield decoded

    def _iter_decoded_lines(self) -> Iterator[str]:
        """Yield logical lines from the decoded stream.

        Reassembles lines across chunk boundaries: the last (possibly
        partial) line of one chunk is concatenated with the first line of
        the next chunk before being yielded. This is needed because most
        of the parser's pattern-matching is line-oriented (``CREATE
        TABLE`` openers, ``INSERT INTO`` openers) and a chunk read may
        legitimately split a long ``INSERT`` line in the middle.
        """

        if self._in_memory_text is None:
            with self.dump_path.open("rb") as handle:
                for raw_line in handle:
                    decoded, replacements = decode_with_fallback(raw_line)
                    self.encoding_replacements += replacements
                    yield decoded
            return

        carry = ""
        for chunk in self._iter_decoded_chunks():
            buf = carry + chunk
            # ``splitlines(keepends=True)`` preserves the trailing newline
            # which keeps line offsets predictable for the FSM.
            lines = buf.splitlines(keepends=True)
            if not lines:
                carry = ""
                continue
            # If the chunk ended *without* a newline the last "line" is
            # incomplete; carry it over to the next chunk.
            if not lines[-1].endswith(("\n", "\r")):
                carry = lines[-1]
                lines = lines[:-1]
            else:
                carry = ""
            for line in lines:
                yield line
        if carry:
            yield carry

    # ------------------------------------------------------------------
    # CREATE TABLE iteration (first pass)
    # ------------------------------------------------------------------

    def iter_create_tables(self) -> Iterator[CreateTableInfo]:
        """Yield :class:`CreateTableInfo` for every ``CREATE TABLE`` block.

        The implementation is a small line-oriented state machine:

        * Outside a block, every line is checked against
          :data:`_CREATE_TABLE_RE`. A match opens a new block and seeds
          the column accumulator.
        * Inside a block, each line is checked first for a constraint
          prefix (``PRIMARY KEY``, ``KEY``, ``UNIQUE KEY``, ``FOREIGN
          KEY``, ``CONSTRAINT``, …) and skipped if it matches; otherwise,
          a leading backtick-enclosed identifier is captured as the next
          column name.
        * The block closes on the first line that begins with a closing
          parenthesis ``)`` (the ``ENGINE=...`` trailer line). At that
          point we yield the accumulated ``CreateTableInfo`` and update
          the internal expected-column-count cache.

        The ``CREATE TABLE`` syntax produced by ``mysqldump`` is
        consistent enough that this line-based approach is reliable and
        does not need to track string-literal state. We deliberately do
        **not** treat any ``;`` outside the column list as a terminator
        because the whole block ends at the closing ``)`` before
        ``ENGINE=…;``.
        """

        in_block = False
        current_table = ""
        current_columns: list[str] = []

        for line in self._iter_decoded_lines():
            stripped = line.strip()

            if not in_block:
                m = _CREATE_TABLE_RE.match(line)
                if m:
                    in_block = True
                    current_table = m.group(1)
                    current_columns = []
                continue

            # Block-closing line: starts with `)` (e.g. ``) ENGINE=...;``).
            if stripped.startswith(")"):
                info = CreateTableInfo(
                    table_name=current_table,
                    columns=current_columns,
                )
                # Cache for the column-count mismatch detector.
                self._expected_columns[current_table] = len(current_columns)
                yield info
                in_block = False
                current_table = ""
                current_columns = []
                continue

            # Skip constraint lines so they aren't mistaken for columns.
            upper = stripped.upper()
            if any(upper.startswith(p) for p in _CONSTRAINT_PREFIXES):
                continue

            m = _COLUMN_DEF_RE.match(line)
            if m:
                current_columns.append(m.group(1))

    # ------------------------------------------------------------------
    # INSERT INTO iteration (second pass)
    # ------------------------------------------------------------------

    def iter_insert_rows(self, table: str) -> Iterator[ParsedRow]:
        """Stream every row from ``INSERT INTO \\`<table>\\` ... VALUES (...);``.

        Behaviour details:

        * Rows are yielded in the dump's natural order. Their ``index``
          attribute is a monotonic zero-based counter scoped to ``table``.
        * Each tuple ``(...)`` is parsed token-by-token via the value
          splitter and :func:`unescape_token` (task 2.2). ``None`` is
          produced for unquoted ``NULL`` tokens, ``int`` / :class:`Decimal`
          for unquoted numeric tokens, and decoded :class:`str` for any
          quoted literal (with ``''`` collapsed and the standard MySQL
          backslash escapes applied).
        * Multi-line ``INSERT`` statements (``mysqldump --extended-insert``
          can emit a single statement with hundreds of tuples spread
          across many lines) are stitched back together: the parser
          accumulates lines until the statement-terminating ``;`` is
          found *outside* a quoted string literal.
        * Rows whose value count differs from the cached expected column
          count emit a :class:`MismatchEntry` into ``self.mismatched_rows``
          and are still yielded (Requirement 2.5).
        * If ``table`` has no entry in the column cache (i.e.
          ``iter_create_tables`` was never run, or the dump did not
          declare a schema for it), the parser appends ``table`` to
          ``self.missing_schema`` exactly once and uses the column count
          of the first parsed row as the expected count for subsequent
          mismatch checks (Requirement 2.6).
        """

        row_index = 0
        # Lines that constitute the current INSERT statement.
        statement_lines: list[str] = []
        # ``True`` while we have read the opening line of an INSERT for
        # ``table`` and are still looking for the terminating ``;``.
        collecting = False

        for line in self._iter_decoded_lines():
            if not collecting:
                m = _INSERT_INTO_RE.match(line)
                if m and m.group(1) == table:
                    collecting = True
                    statement_lines = [line]
                    if _statement_terminates(line):
                        # Single-line INSERT — emit immediately.
                        for parsed in self._emit_rows_from_statement(
                            "".join(statement_lines), table, row_index
                        ):
                            yield parsed
                            row_index += 1
                        collecting = False
                        statement_lines = []
                # Skip non-matching lines silently.
                continue

            statement_lines.append(line)
            if _statement_terminates("".join(statement_lines)):
                for parsed in self._emit_rows_from_statement(
                    "".join(statement_lines), table, row_index
                ):
                    yield parsed
                    row_index += 1
                collecting = False
                statement_lines = []

    # ------------------------------------------------------------------
    # Per-statement helpers
    # ------------------------------------------------------------------

    def _emit_rows_from_statement(
        self,
        statement: str,
        table: str,
        starting_index: int,
    ) -> Iterator[ParsedRow]:
        """Split one ``INSERT INTO ... VALUES (...);`` block into rows.

        The split is handed off to :func:`_split_value_tuples` which
        runs the FSM and yields per-cell ``(raw_text, was_quoted)`` pairs;
        each pair is decoded by :func:`unescape_token` (task 2.2) before
        being assembled into the :class:`ParsedRow`.

        Before splitting we trim everything up to (and including) the
        ``VALUES`` keyword. This protects the FSM from misinterpreting
        a leading column list — ``mysqldump`` and the round-trip
        serialiser :meth:`LegacyMysqlParser.serialize_insert_block`
        both emit ``INSERT INTO \\`t\\` (\\`c0\\`,\\`c1\\`) VALUES (..)``,
        whose column-list parentheses would otherwise be parsed as a
        spurious tuple ahead of the real value tuples.
        """

        body = _trim_to_values_body(statement)
        index = starting_index
        for tuple_tokens in _split_value_tuples(body):
            values = [
                unescape_token(token, quoted)
                for token, quoted in tuple_tokens
            ]
            self._record_column_check(table, index, values)
            yield ParsedRow(
                index=index,
                source_table=table,
                values=values,
            )
            index += 1

    def _record_column_check(
        self,
        table: str,
        row_index: int,
        values: list[Any],
    ) -> None:
        """Update ``mismatched_rows`` / ``missing_schema`` for this row.

        * If ``table`` has no expected-count entry yet, this is the first
          time we have seen rows for it without a ``CREATE TABLE``. The
          first-row column count becomes the cached expected count and
          the table name is appended to ``missing_schema`` (only once).
        * If the row's value count differs from the cached expected
          count, a :class:`MismatchEntry` is appended.
        """

        actual = len(values)
        expected = self._expected_columns.get(table)
        if expected is None:
            self._expected_columns[table] = actual
            if table not in self.missing_schema:
                self.missing_schema.append(table)
            return

        if actual != expected:
            self.mismatched_rows.append(
                MismatchEntry(
                    source_table=table,
                    row_index=row_index,
                    expected_columns=expected,
                    actual_columns=actual,
                )
            )

    # ------------------------------------------------------------------
    # Round-trip companion (task 2.3)
    # ------------------------------------------------------------------

    @staticmethod
    def serialize_insert_block(
        table: str,
        columns: list[str],
        rows: Iterable[list[Any]],
    ) -> str:
        """Serialise rows into a MySQL-compatible ``INSERT`` block.

        Inverse of :meth:`iter_insert_rows`: the output is a single
        ``INSERT INTO \\`<table>\\` (\\`c0\\`,\\`c1\\`,...) VALUES (..),(..);``
        statement whose re-parse via the same parser produces rows whose
        Python value AND Python type match the input ``rows`` cell-for-cell
        (Requirement 2.10).

        Parameters
        ----------
        table:
            Source table name. Will be wrapped in MySQL backticks.
        columns:
            Ordered list of column names. Each is wrapped in backticks
            and rendered between the parentheses that follow the table
            name. Must match the column count of every row in ``rows``.
        rows:
            Iterable of value lists. Each value list represents one
            tuple to emit. Allowed cell types per Requirement 2.4:

            * ``None`` — emitted as the unquoted token ``NULL``.
            * The string ``"NULL"`` — emitted as the quoted literal
              ``'NULL'`` so the round-trip restores the string.
            * :class:`int` — emitted as ``str(value)`` unquoted.
            * :class:`decimal.Decimal` — emitted as ``str(value)``
              unquoted; ``Decimal(str(d))`` is the inverse on re-parse.
            * Any other :class:`str` — wrapped in single quotes with
              the inverse escape table.

        Raises
        ------
        TypeError
            If a cell is :class:`bool` (Python's ``bool`` is a subclass
            of ``int`` but the parser never produces it; rejecting it
            here keeps the round-trip contract honest), or any other
            unsupported type (``float``, ``datetime`` …).

        Notes
        -----
        The serialiser uses ``\\'`` uniformly for embedded apostrophes
        and never emits the doubled-quote ``''`` shortcut. The parser
        accepts both forms (Requirement 2.3), so the asymmetry is
        sound — round-trip equivalence is defined on the *decoded
        Python values*, not on the byte-for-byte text.
        """

        header = (
            "INSERT INTO `" + table + "` ("
            + ",".join("`" + c + "`" for c in columns)
            + ") VALUES "
        )
        tuple_strings: list[str] = []
        for row in rows:
            cell_strings = [
                LegacyMysqlParser._serialise_cell(cell) for cell in row
            ]
            tuple_strings.append("(" + ",".join(cell_strings) + ")")
        return header + ",".join(tuple_strings) + ";"

    @staticmethod
    def _serialise_cell(value: Any) -> str:
        """Render a single Python value as a MySQL ``VALUES`` token.

        See :meth:`serialize_insert_block` for the full contract. This
        helper is split out so it stays focused and unit-testable from
        the per-cell tests in task 2.7.
        """

        # ``None`` -> unquoted ``NULL``.
        if value is None:
            return "NULL"
        # The parser produces the string ``"NULL"`` when it encounters
        # a quoted ``'NULL'`` literal (Requirement 2.4); to round-trip
        # we MUST re-emit it quoted so the second parse picks it up as
        # a string again rather than collapsing to ``None``.
        if isinstance(value, str) and value == "NULL":
            return "'NULL'"
        # ``bool`` is a subclass of ``int``; the parser never emits it,
        # so the serialiser refuses it explicitly to keep the
        # round-trip contract well-defined.
        if isinstance(value, bool):
            raise TypeError(
                "serialize_insert_block does not accept bool values; "
                "use int (1/0) explicitly if a boolean is intended"
            )
        if isinstance(value, int):
            return str(value)
        if isinstance(value, Decimal):
            return str(value)
        if isinstance(value, str):
            # Apply the inverse escape table in the documented order so
            # the backslash substitution does not double-escape the
            # backslashes inserted by later substitutions.
            escaped = value
            for needle, replacement in _MYSQL_BACKSLASH_ENCODE_ORDER:
                escaped = escaped.replace(needle, replacement)
            return "'" + escaped + "'"
        raise TypeError(
            f"serialize_insert_block cannot encode value of type "
            f"{type(value).__name__}: {value!r}"
        )


# ---------------------------------------------------------------------------
# Helpers — value-tuple splitter (FSM) and friends
# ---------------------------------------------------------------------------

# A tuple cell is represented as ``(raw_text, was_quoted)``; ``raw_text``
# excludes the surrounding single quotes when ``was_quoted`` is ``True``.
_Cell = tuple[str, bool]


def _trim_to_values_body(statement: str) -> str:
    """Return the ``(...)``-list portion of an ``INSERT`` statement.

    Walks the statement looking for the bare keyword ``VALUES`` (any
    case), tracking single-quote and backtick state so the keyword is
    only matched outside any quoted identifier or string literal. The
    returned string starts at the first character after the ``VALUES``
    keyword.

    If no such keyword is found, the original statement is returned
    unchanged. This keeps the helper backwards compatible with the
    minimal ``INSERT INTO \\`t\\` VALUES (..)`` form (no column list)
    that earlier code paths may pass through verbatim.
    """

    n = len(statement)
    i = 0
    in_string = False
    escape_next = False
    in_backtick = False
    while i < n:
        ch = statement[i]
        if in_string:
            if escape_next:
                escape_next = False
                i += 1
                continue
            if ch == "\\":
                escape_next = True
                i += 1
                continue
            if ch == "'":
                if i + 1 < n and statement[i + 1] == "'":
                    i += 2
                    continue
                in_string = False
                i += 1
                continue
            i += 1
            continue
        if in_backtick:
            if ch == "`":
                in_backtick = False
            i += 1
            continue
        if ch == "'":
            in_string = True
            i += 1
            continue
        if ch == "`":
            in_backtick = True
            i += 1
            continue
        # Match the bare keyword ``VALUES`` with word boundaries to
        # avoid accidentally matching identifiers like ``VALUESTOP``.
        if (ch in ("V", "v")
            and i + 6 <= n
            and statement[i:i + 6].upper() == "VALUES"
            and (i == 0 or not (statement[i - 1].isalnum()
                                or statement[i - 1] == "_"))
            and (i + 6 == n or not (statement[i + 6].isalnum()
                                    or statement[i + 6] == "_"))):
            return statement[i + 6:]
        i += 1
    return statement


def _split_value_tuples(statement: str) -> Iterator[list[_Cell]]:
    """Yield one list of cells per ``(...)`` tuple in an ``INSERT`` block.

    The function is a small finite-state machine that walks the statement
    character by character. It tracks three pieces of state:

    * Are we currently *inside* a tuple (between ``(`` and the matching
      ``)``)?
    * Are we currently *inside* a quoted string literal?
    * If inside a quoted literal, was the previous character a backslash
      (which escapes the next character whatever it is)?

    The MySQL doubled-quote escape ``''`` (a single quote produced by
    immediately repeating the closing quote) is handled by peeking at the
    character that follows a closing quote: if it is another quote, the
    closing quote is "cancelled" and we stay inside the literal with one
    literal apostrophe accumulated.

    Comma separators outside string literals split cells; the closing
    ``)`` of a tuple flushes the accumulated cells. A trailing ``;``
    outside any literal terminates the iteration.
    """

    in_tuple = False
    in_string = False
    escape_next = False
    quoted_current_cell = False

    cells: list[_Cell] = []
    token_chars: list[str] = []

    i = 0
    n = len(statement)
    while i < n:
        ch = statement[i]

        if not in_tuple:
            # Outside any tuple. We just look for the next opening paren;
            # everything else (the ``INSERT INTO ... VALUES`` prefix, the
            # commas separating tuples, whitespace, the trailing ``;``)
            # is irrelevant here.
            if ch == "(":
                in_tuple = True
                cells = []
                token_chars = []
                quoted_current_cell = False
            i += 1
            continue

        if in_string:
            if escape_next:
                # The previous character was a backslash; pass *both*
                # through verbatim so :func:`unescape_token` can interpret
                # the escape as a single unit.
                token_chars.append("\\")
                token_chars.append(ch)
                escape_next = False
                i += 1
                continue
            if ch == "\\":
                escape_next = True
                i += 1
                continue
            if ch == "'":
                # Possible end of string literal *or* doubled-quote escape.
                if i + 1 < n and statement[i + 1] == "'":
                    # Doubled quote: keep both characters, stay inside.
                    token_chars.append("'")
                    token_chars.append("'")
                    i += 2
                    continue
                in_string = False
                i += 1
                continue
            token_chars.append(ch)
            i += 1
            continue

        # Outside a string literal but inside a tuple.
        if ch == "'":
            in_string = True
            quoted_current_cell = True
            # A quoted literal "owns" the cell: discard any whitespace
            # that may have been accumulated between the comma separator
            # and the opening quote (mysqldump rarely emits such
            # whitespace, but human-edited dumps and tests do).
            token_chars = []
            i += 1
            continue
        if ch == ",":
            cells.append(("".join(token_chars), quoted_current_cell))
            token_chars = []
            quoted_current_cell = False
            i += 1
            continue
        if ch == ")":
            cells.append(("".join(token_chars), quoted_current_cell))
            yield cells
            cells = []
            token_chars = []
            quoted_current_cell = False
            in_tuple = False
            i += 1
            continue
        # Whitespace immediately after a closing quote (and before the
        # comma / closing paren) is structurally insignificant and would
        # otherwise corrupt the cell text. We drop it explicitly.
        if quoted_current_cell and ch in (" ", "\t", "\r", "\n"):
            i += 1
            continue
        token_chars.append(ch)
        i += 1


def _statement_terminates(text: str) -> bool:
    """Return ``True`` when ``text`` contains a top-level ``;``.

    "Top-level" means *not* inside a single-quoted string literal, with
    the same string-state semantics as :func:`_split_value_tuples`
    (backslash escapes the next character; ``''`` is the doubled-quote
    escape).

    This is used by :meth:`LegacyMysqlParser.iter_insert_rows` to decide
    whether to flush the accumulated INSERT block after appending a new
    line: a single-line statement gets flushed immediately, a multi-line
    statement waits for a continuation line containing the unescaped
    ``;``.
    """

    in_string = False
    escape_next = False
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if in_string:
            if escape_next:
                escape_next = False
                i += 1
                continue
            if ch == "\\":
                escape_next = True
                i += 1
                continue
            if ch == "'":
                if i + 1 < n and text[i + 1] == "'":
                    i += 2
                    continue
                in_string = False
                i += 1
                continue
            i += 1
            continue
        if ch == "'":
            in_string = True
            i += 1
            continue
        if ch == ";":
            return True
        i += 1
    return False


def _utf8_carry_length(buf: bytes) -> int:
    """Return how many trailing bytes of ``buf`` should be carried over.

    A UTF-8 sequence is at most 4 bytes long, so we only need to inspect
    the last 3 bytes. Continuation bytes have the bit pattern ``10xxxxxx``
    (``0x80..0xBF``); a lead byte's high bits indicate the total length:

    ===============  ==========  ==========
    Lead byte mask   Pattern     Sequence
    ---------------  ----------  ----------
    ``0xxxxxxx``     ``< 0x80``  1 byte
    ``110xxxxx``     ``0xC0..``  2 bytes
    ``1110xxxx``     ``0xE0..``  3 bytes
    ``11110xxx``     ``0xF0..``  4 bytes
    ===============  ==========  ==========

    Walking back from the end of ``buf`` we count continuation bytes; if
    we then reach a lead byte before consuming the whole sequence the
    incomplete tail length is the carry. If the sequence is already
    complete, we return ``0``.
    """

    if not buf:
        return 0

    # Scan up to the last 4 bytes (UTF-8 max sequence length).
    max_lookback = min(4, len(buf))
    # Walk backwards counting continuation bytes.
    cont_count = 0
    for offset in range(1, max_lookback + 1):
        b = buf[-offset]
        if 0x80 <= b <= 0xBF:
            cont_count += 1
            continue
        # Found a non-continuation byte. Determine the expected total
        # length of the sequence that starts here.
        if b < 0x80:
            expected = 1
        elif 0xC0 <= b <= 0xDF:
            expected = 2
        elif 0xE0 <= b <= 0xEF:
            expected = 3
        elif 0xF0 <= b <= 0xF7:
            expected = 4
        else:
            # Invalid lead byte (e.g. 0xC0/0xC1 or 0xF8+). Treat as
            # standalone — let the decoder fallback handle it.
            return 0
        actual = cont_count + 1  # include this lead byte
        if actual < expected:
            # Incomplete sequence — carry it over.
            return actual
        return 0
    # All inspected bytes were continuation bytes — pathological but
    # treat as carry to avoid a spurious replacement at the boundary.
    return cont_count
