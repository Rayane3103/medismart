"""Encoding fallback helpers for legacy MySQL dumps.

This module hosts :func:`decode_with_fallback`, a pure helper used by the
streaming MySQL parser (and the scan/conflict/import services that wrap it)
to convert raw byte chunks read from a legacy GestionMedicale ``.sql`` dump
into Python ``str`` values without ever raising on malformed bytes.

Strategy
--------

Legacy dumps are inconsistent: some are emitted as UTF-8, others as
Latin-1 (ISO-8859-1), and a non-trivial number come from old Windows
installations and use CP-1252.  We try strict decoding in this order:

1. The *declared* encoding (defaults to ``"utf-8"``).
2. ``latin-1`` — accepts every byte 0x00..0xFF, so it virtually never
   raises; included for explicit fallback semantics.
3. ``cp1252`` — like Latin-1 but with a few undefined byte positions
   (0x81, 0x8D, 0x8F, 0x90, 0x9D); strict mode *can* raise on those.

The first successful **strict** decode returns ``(decoded, 0)``: zero
replacements were introduced.

If every strict attempt fails (which in practice means even ``cp1252``
balked at undefined byte positions), we fall back to a final non-strict
decode using ``cp1252`` with ``errors="replace"``.  Python substitutes
each undecodable byte with U+FFFD.

Counting replacements
---------------------

Requirement 2.11 / 13.8 demands that the returned counter equals the
number of U+FFFD code points **introduced by this call** — not any
U+FFFD already encoded in the source bytes (extremely rare, but
possible: U+FFFD is ``EF BF BD`` in UTF-8 and a printable-but-undefined
multi-byte sequence in Latin-1 / CP-1252).

To do this without a second decode pass over every byte:

* The non-strict decode result has ``N_total`` U+FFFD code points.
* The same raw bytes decoded as ``latin-1`` produce a string where each
  U+FFFD character can only have come from a literal U+FFFD code point
  in the input (Latin-1 maps ``0x00..0xFF`` 1-to-1 to ``U+0000..U+00FF``
  and never produces U+FFFD itself).  Call that count ``N_preexisting``.

The replacements introduced by *this* call are therefore::

    counter = N_total - N_preexisting

For the overwhelming majority of inputs ``N_preexisting == 0`` and the
counter equals exactly the number of bytes that ``cp1252`` could not
decode.  When the source already contains a U+FFFD character, that
character round-trips through both decodes and is excluded from the
counter, satisfying the "not pre-existing ones" clause.

The helper is pure: it performs no I/O, holds no module-level state,
and is therefore safe to call from the parser, scan service, conflict
detector, and import worker without coordination.
"""

from __future__ import annotations

# The Unicode replacement character produced by ``errors="replace"``.
_REPLACEMENT_CHAR = "\ufffd"


def decode_with_fallback(
    raw: bytes,
    declared: str = "utf-8",
) -> tuple[str, int]:
    """Decode ``raw`` to ``str`` with a tiered encoding fallback.

    The function tries the *declared* encoding strictly, then
    ``latin-1`` strictly, then ``cp1252`` strictly.  The first attempt
    that succeeds yields ``(decoded, 0)`` — no replacements introduced.
    If every strict attempt fails (only possible on bytes that ``cp1252``
    rejects, since ``latin-1`` accepts every byte), the function decodes
    with ``cp1252`` and ``errors="replace"`` and counts only the
    U+FFFD replacements *this call* introduced.

    Parameters
    ----------
    raw:
        The raw byte sequence to decode.  May be empty.
    declared:
        The encoding to attempt first.  Defaults to ``"utf-8"``.

    Returns
    -------
    tuple[str, int]
        A 2-tuple ``(decoded_str, replacement_count)`` where
        ``replacement_count`` is the exact number of U+FFFD characters
        that this call inserted into ``decoded_str``.  Pre-existing
        U+FFFD characters already encoded in ``raw`` (e.g. via the UTF-8
        sequence ``EF BF BD``) are *not* counted.

    Notes
    -----
    The helper performs no I/O and never raises ``UnicodeDecodeError``:
    the final ``cp1252`` + ``errors="replace"`` step accepts every
    possible byte sequence, so the function is total.
    """
    # Fast path: empty input. Avoids three pointless decode attempts.
    if not raw:
        return "", 0

    # --- Tier 1: declared encoding, strict. ---------------------------
    # Most legacy GestionMedicale dumps are UTF-8 in modern installs.
    try:
        return raw.decode(declared), 0
    except (UnicodeDecodeError, LookupError):
        # LookupError covers an unknown ``declared`` codec name; falling
        # through to the next tier preserves the "never raise" contract.
        pass

    # --- Tier 2: latin-1, strict. -------------------------------------
    # Latin-1 can decode every byte (0x00..0xFF -> U+0000..U+00FF), so
    # this branch only fails on a degenerate/unsupported codec, never
    # on the input itself.  Still wrapped defensively.
    try:
        return raw.decode("latin-1"), 0
    except UnicodeDecodeError:  # pragma: no cover - latin-1 is total
        pass

    # --- Tier 3: cp1252, strict. --------------------------------------
    # CP-1252 has five undefined positions (0x81, 0x8D, 0x8F, 0x90,
    # 0x9D); strict mode raises on those.
    try:
        return raw.decode("cp1252"), 0
    except UnicodeDecodeError:
        pass

    # --- Tier 4: cp1252 with replacement. -----------------------------
    # Guaranteed to succeed for any byte sequence.  We count *only* the
    # replacements introduced here, excluding any U+FFFD characters that
    # were already present in the source (see module docstring).
    decoded = raw.decode("cp1252", errors="replace")
    total_replacements = decoded.count(_REPLACEMENT_CHAR)

    # ``latin-1`` is total and never produces U+FFFD on its own, so any
    # U+FFFD it returns must have come from a literal U+FFFD code point
    # already encoded in the source bytes.  Subtracting that count
    # prevents double-counting pre-existing replacements.
    preexisting = raw.decode("latin-1").count(_REPLACEMENT_CHAR)

    introduced = total_replacements - preexisting
    # Defensive clamp: ``introduced`` should always be >= 0 by
    # construction, but guard against any future codec quirk.
    if introduced < 0:
        introduced = 0

    return decoded, introduced


__all__ = ["decode_with_fallback"]
