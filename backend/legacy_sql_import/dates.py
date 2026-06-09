"""Date parsing helpers for legacy MySQL values.

This module exposes a single public helper, :func:`parse_legacy_date`, which
normalises the date strings that appear in legacy ``GestionMedicale`` MySQL
dumps so the import worker can store them as either ISO ``YYYY-MM-DD`` /
``YYYY-MM-DD HH:MM:SS`` strings or ``NULL`` (Requirements 13.4 - 13.7).

The helper is **pure** (no DB access, no I/O, no logging) so it can be reused
freely by row mappers and exercised exhaustively by property-based tests.
The actual ``import_logs`` row described in Requirement 13.7 is emitted by
the caller — this module only reports the parse outcome.
"""

from __future__ import annotations

import datetime as _dt
import re

__all__ = ["parse_legacy_date"]


# ---- Internal regexes ------------------------------------------------------
#
# The patterns are intentionally strict: they must reject ambiguous inputs
# such as ``2025-1-1`` or ``1/2/2025`` so callers can rely on the second
# tuple element ``"unparseable"`` to feed the ``unparseable_date`` log row.

# ISO date: YYYY-MM-DD  (calendar correctness is not enforced here because
# Requirement 13.6 mandates we store the value "unchanged" when it already
# matches the ISO shape; the source DB is the authority for ISO content.)
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# ISO datetime: YYYY-MM-DD HH:MM:SS  (single space separator, no timezone).
_ISO_DATETIME_RE = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$")

# French DD/MM/YYYY.  Bounds and calendar correctness are enforced below
# so that ``31/04/2025`` or ``29/02/2025`` are rejected.
_FRENCH_DATE_RE = re.compile(r"^(\d{2})/(\d{2})/(\d{4})$")

# MySQL zero-date sentinels.  Both must be mapped to NULL per Req 13.4.
_ZERO_DATES = frozenset({"0000-00-00", "0000-00-00 00:00:00"})

# French DD/MM/YYYY year bounds (inclusive) per Req 13.5.
_MIN_YEAR = 1900
_MAX_YEAR = 2100

_UNPARSEABLE = "unparseable"


def parse_legacy_date(value: str | None) -> tuple[str | None, str | None]:
    """Normalise a legacy date value to ISO or ``NULL``.

    Parameters
    ----------
    value:
        Raw cell value coming out of the MySQL parser. Either ``None`` (the
        SQL ``NULL`` token) or a ``str``. Any surrounding whitespace is
        stripped before matching.

    Returns
    -------
    tuple[str | None, str | None]
        ``(parsed_iso_or_none, error_reason_or_none)`` where:

        * ``parsed_iso_or_none`` is the value to store in the target column
          (``None`` means store SQL ``NULL``).
        * ``error_reason_or_none`` is ``None`` when the value was recognised
          and ``"unparseable"`` when the caller MUST emit an
          ``unparseable_date`` row in ``import_logs`` (Req 13.7).

    Branches (in order of evaluation)
    ---------------------------------
    1. ``None`` or empty / whitespace-only string  →  ``(None, None)``.
       SQL ``NULL`` and missing values are not considered errors.
    2. MySQL zero-date sentinels ``"0000-00-00"`` and
       ``"0000-00-00 00:00:00"``  →  ``(None, None)``  (Req 13.4).
    3. ISO date ``YYYY-MM-DD``  →  ``(value_stripped, None)``  (Req 13.6).
    4. ISO datetime ``YYYY-MM-DD HH:MM:SS``  →  ``(value_stripped, None)``
       (Req 13.6).
    5. French ``DD/MM/YYYY`` with ``DD ∈ 01..31``, ``MM ∈ 01..12``,
       ``YYYY ∈ 1900..2100`` AND a valid calendar date  →
       ``("YYYY-MM-DD", None)``  (Req 13.5). Calendar correctness is
       enforced via :class:`datetime.date`, so impossible combinations like
       ``31/04/2025`` or ``29/02/2025`` are rejected.
    6. Anything else  →  ``(None, "unparseable")``  (Req 13.7).

    The function is total: every input in the declared type domain produces
    a tuple, never an exception.
    """
    # Branch 1 - missing values.
    if value is None:
        return (None, None)

    text = value.strip()
    if not text:
        return (None, None)

    # Branch 2 - MySQL zero-date sentinels.
    if text in _ZERO_DATES:
        return (None, None)

    # Branches 3 and 4 - ISO formats are stored unchanged.
    if _ISO_DATE_RE.match(text) or _ISO_DATETIME_RE.match(text):
        return (text, None)

    # Branch 5 - French DD/MM/YYYY with bounds + calendar check.
    french_match = _FRENCH_DATE_RE.match(text)
    if french_match is not None:
        day_s, month_s, year_s = french_match.groups()
        day = int(day_s)
        month = int(month_s)
        year = int(year_s)
        if (
            1 <= day <= 31
            and 1 <= month <= 12
            and _MIN_YEAR <= year <= _MAX_YEAR
        ):
            try:
                iso_date = _dt.date(year, month, day)
            except ValueError:
                # Calendar-invalid combinations (e.g. 31/04/2025, 29/02/2025).
                return (None, _UNPARSEABLE)
            return (iso_date.isoformat(), None)
        # Bounds violated (e.g. year 1899 or month 13).
        return (None, _UNPARSEABLE)

    # Branch 6 - anything else is unparseable.
    return (None, _UNPARSEABLE)
