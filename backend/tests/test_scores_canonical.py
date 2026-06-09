"""Canonical-vector smoke test for the replacement score catalog.

Loads ``backend/tests/fixtures/scores_canonical_vectors.json`` and asserts
that :func:`backend.scores_catalog.compute_and_interpret` returns the
expected tuple for every entry.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from backend.scores_catalog import compute_and_interpret


# ---------------------------------------------------------------------------
# Fixture loading
# ---------------------------------------------------------------------------

_FIXTURE_PATH = (
    Path(__file__).parent / "fixtures" / "scores_canonical_vectors.json"
)


def _load_vectors() -> list[dict[str, Any]]:
    """Read the canonical-vector fixture from disk."""
    with _FIXTURE_PATH.open(encoding="utf-8") as f:
        data = json.load(f)
    return list(data["vectors"])


_VECTORS = _load_vectors()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

_PERCENTAGE_SCORES = frozenset(
    {
        "grace",
        "euroscore_ii",
        "score2",
        "score2_op",
        "score2_diabetes",
        "prevent_2024",
        "hcm_risk_scd",
        "sts_score",
        "seattle_heart_failure_model",
    }
)
_PERCENTAGE_TOLERANCE = 1e-3


def is_percentage_score(score_code: str) -> bool:
    """Return True for scores whose ``result_value`` is a percentage."""
    return score_code in _PERCENTAGE_SCORES


# ---------------------------------------------------------------------------
# Test
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "vector",
    [
        pytest.param(v, id=f"{v['score_code']}::{v['name']}")
        for v in _VECTORS
    ],
)
def test_score_matches_canonical_vector(vector: dict[str, Any]) -> None:
    """Each canonical vector must round-trip through ``compute_and_interpret``.

    Validates: Requirements 12.1, 13.4
    """
    score_code: str = vector["score_code"]
    inputs: dict[str, Any] = vector["inputs"]
    expected: dict[str, Any] = vector["expected"]

    actual = compute_and_interpret(score_code, inputs)

    # result_value: tolerance for percentages, exact match otherwise.
    if is_percentage_score(score_code):
        assert abs(actual["result_value"] - expected["result_value"]) < _PERCENTAGE_TOLERANCE, (
            f"{score_code} ({vector['name']}): result_value "
            f"{actual['result_value']!r} differs from expected "
            f"{expected['result_value']!r} by more than {_PERCENTAGE_TOLERANCE}"
        )
    else:
        assert actual["result_value"] == expected["result_value"], (
            f"{score_code} ({vector['name']}): result_value mismatch "
            f"(got {actual['result_value']!r}, expected "
            f"{expected['result_value']!r})"
        )

    # User-visible strings: exact equality always.
    assert actual["result_label"] == expected["result_label"], (
        f"{score_code} ({vector['name']}): result_label mismatch"
    )
    assert actual["risk_level"] == expected["risk_level"], (
        f"{score_code} ({vector['name']}): risk_level mismatch"
    )
    assert actual["risk_label"] == expected["risk_label"], (
        f"{score_code} ({vector['name']}): risk_label mismatch"
    )
