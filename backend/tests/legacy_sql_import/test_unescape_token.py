"""Unit tests for :func:`backend.legacy_sql_import.parser.unescape_token`.

Covers task 2.2 of the ``sql-import-selective-wizard`` spec:

* Unquoted ``NULL`` decodes to Python ``None`` while a quoted ``'NULL'``
  decodes to the Python string ``"NULL"`` (Requirement 2.4).
* Inside single-quoted literals, every escape sequence listed in
  Requirement 2.3 decodes to its documented character: ``\\\\``, ``\\'``,
  ``\\"``, ``\\n``, ``\\r``, ``\\t``, ``\\0``, ``\\Z``, ``\\b``.
* The doubled-quote MySQL escape ``''`` inside a single-quoted literal
  decodes to a single apostrophe (Requirement 2.3).
* Unquoted integer and decimal literals are pass-through and produce
  Python ``int`` and :class:`decimal.Decimal` respectively (Requirement 2.4).
* The function is exposed both as a module-level callable and as a
  static method on :class:`LegacyMysqlParser` so the design contract
  documented in ``design.md`` (``LegacyMysqlParser.unescape_token``) is
  honoured.
"""

from __future__ import annotations

from decimal import Decimal

import pytest

from backend.legacy_sql_import.parser import LegacyMysqlParser, unescape_token


# ---------------------------------------------------------------------------
# NULL handling — unquoted vs. quoted (Requirement 2.4)
# ---------------------------------------------------------------------------


def test_unquoted_NULL_decodes_to_None() -> None:
    assert unescape_token("NULL", quoted=False) is None


def test_quoted_NULL_decodes_to_string_NULL() -> None:
    # The lexer strips the surrounding quotes before passing ``raw`` in,
    # so the ``raw`` for a quoted ``'NULL'`` literal is the four-letter
    # word ``NULL``.
    result = unescape_token("NULL", quoted=True)
    assert result == "NULL"
    assert isinstance(result, str)


# ---------------------------------------------------------------------------
# Backslash escapes inside quoted literals (Requirement 2.3)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        # Each ``raw`` value is the *content between the outer quotes*,
        # i.e. the form the FSM hands to ``unescape_token``. The
        # backslash escapes therefore appear as their two-character
        # source form (``\\\\``, ``\\n``...).
        ("\\\\", "\\"),       # \\  -> backslash
        ("\\'", "'"),         # \'  -> apostrophe
        ('\\"', '"'),         # \"  -> double quote
        ("\\n", "\n"),        # \n  -> U+000A
        ("\\r", "\r"),        # \r  -> U+000D
        ("\\t", "\t"),        # \t  -> U+0009
        ("\\0", "\0"),        # \0  -> U+0000
        ("\\Z", "\x1a"),      # \Z  -> U+001A
        ("\\b", "\b"),        # \b  -> U+0008
    ],
    ids=[
        "backslash",
        "single_quote",
        "double_quote",
        "newline",
        "carriage_return",
        "tab",
        "nul",
        "ctrl_z",
        "backspace",
    ],
)
def test_backslash_escapes_decode_inside_quoted_literal(
    raw: str, expected: str
) -> None:
    assert unescape_token(raw, quoted=True) == expected


def test_backslash_escapes_compose_inside_one_literal() -> None:
    """A quoted literal mixing several escapes decodes char-by-char."""

    # Source: ' a\nb\tc\\d\'e ' (between outer quotes).
    raw = "a\\nb\\tc\\\\d\\'e"
    assert unescape_token(raw, quoted=True) == "a\nb\tc\\d'e"


# ---------------------------------------------------------------------------
# Doubled-quote escape ``''`` (Requirement 2.3)
# ---------------------------------------------------------------------------


def test_doubled_quote_decodes_to_single_quote() -> None:
    # Source SQL: 'it''s'  ->  cell ``raw`` = "it''s"
    assert unescape_token("it''s", quoted=True) == "it's"


def test_doubled_quote_at_start_and_end_of_literal() -> None:
    # Source SQL: '''hello'''  ->  cell ``raw`` = "''hello''"
    assert unescape_token("''hello''", quoted=True) == "'hello'"


def test_doubled_quote_does_not_collapse_backslash_escaped_quotes() -> None:
    """``\\'\\'`` is two backslash-escaped apostrophes, NOT a doubled-quote.

    Each ``\\'`` independently decodes to ``'``; the lexer preserves the
    backslash escape verbatim so the doubled-quote detector must not
    collapse them.
    """

    raw = "\\'\\'"
    assert unescape_token(raw, quoted=True) == "''"


# ---------------------------------------------------------------------------
# Pass-through numeric literals (Requirement 2.4)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("0", 0),
        ("42", 42),
        ("-7", -7),
        ("2147483647", 2_147_483_647),
        ("-9223372036854775808", -9_223_372_036_854_775_808),
    ],
)
def test_unquoted_integer_literals_decode_to_int(
    raw: str, expected: int
) -> None:
    result = unescape_token(raw, quoted=False)
    assert result == expected
    # ``bool`` is a subclass of ``int`` in Python — guard against it
    # so the type contract is unambiguous.
    assert type(result) is int


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("3.14", Decimal("3.14")),
        ("-0.5", Decimal("-0.5")),
        ("1E3", Decimal("1E3")),
        ("0.000001", Decimal("0.000001")),
    ],
)
def test_unquoted_decimal_literals_decode_to_Decimal(
    raw: str, expected: Decimal
) -> None:
    result = unescape_token(raw, quoted=False)
    assert result == expected
    assert isinstance(result, Decimal)


# ---------------------------------------------------------------------------
# Edge cases
# ---------------------------------------------------------------------------


def test_empty_quoted_literal_decodes_to_empty_string() -> None:
    assert unescape_token("", quoted=True) == ""


def test_plain_text_quoted_literal_passes_through_unchanged() -> None:
    assert unescape_token("hello world", quoted=True) == "hello world"


def test_diacritics_in_quoted_literal_pass_through() -> None:
    # The decoder operates on already-decoded ``str`` input; diacritics
    # must round-trip verbatim — they have no escape semantics.
    assert unescape_token("café à l'hôpital", quoted=True) == "café à l'hôpital"


# ---------------------------------------------------------------------------
# Class-level alias matches the design contract
# ---------------------------------------------------------------------------


def test_class_static_method_matches_module_function() -> None:
    """``LegacyMysqlParser.unescape_token`` MUST be the same callable.

    The design document specifies the decoder as
    ``LegacyMysqlParser.unescape_token`` (a static method); the
    implementation aliases the module-level function. Either spelling
    must produce the same result.
    """

    cases: list[tuple[str, bool]] = [
        ("NULL", False),
        ("NULL", True),
        ("\\n", True),
        ("it''s", True),
        ("42", False),
        ("3.14", False),
    ]
    for raw, quoted in cases:
        assert (
            LegacyMysqlParser.unescape_token(raw, quoted)
            == unescape_token(raw, quoted)
        )
