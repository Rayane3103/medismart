"""Entity category mapping for legacy ``GestionMedicale`` source tables.

This module owns the static mapping between a legacy MySQL source-table name
(``patient``, ``consultation``, ``rdvtable``, ...) and the wizard-facing
``Entity_Category`` it belongs to (``Patients``, ``Consultations``,
``Rendez_Vous``, ...). The mapping is the single source of truth used by the
``ScanService`` to group rows in the Scan_Report (Req 2.7) and to render the
status badge in the wizard's selection step (Req 2.8).

The mapping is intentionally implemented as a plain frozen dataclass plus a
module-level dict — it is a configuration table, not a computation, and we
want it to be import-cheap, side-effect free, and trivially testable.

Design contract
---------------
* ``CategoryInfo`` is a frozen dataclass so instances are immutable, hashable,
  and safe to share across threads (the ImportWorker runs in a background
  thread).
* ``target_tables`` is stored as a ``tuple[str, ...]`` rather than a
  ``list[str]`` to keep ``CategoryInfo`` hashable while still preserving the
  declared order of target tables (consultation -> visits, vital_signs,
  anthropometric_records — order matters because dependent rows reference the
  ``visits.id`` produced by inserting into ``visits`` first).
* ``status`` is constrained at the type-system level (Literal) to exactly the
  three French badges allowed by Req 2.8: ``"Supporté"``,
  ``"Partiellement supporté"``, ``"Non supporté"``.
* ``classify`` is *total* — every possible input string returns a
  ``CategoryInfo`` (Req 2.7 mandates a fall-through to ``Autre`` /
  ``Non supporté`` for any unknown source table).

See the design document, section "EntityCategoryMapper", for the rationale of
the specific source-table -> Entity_Category bindings encoded in
``ENTITY_CATEGORIES`` below.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

__all__ = ["CategoryInfo", "CategoryStatus", "ENTITY_CATEGORIES", "classify"]


# Constrain the status field at type-check time. Req 2.8 mandates that the
# wizard render a status badge whose value is *exactly* one of these three
# French strings; encoding the constraint as a ``Literal`` lets mypy/pyright
# catch any future drift before it reaches the UI.
CategoryStatus = Literal["Supporté", "Partiellement supporté", "Non supporté"]


@dataclass(frozen=True)
class CategoryInfo:
    """Static metadata describing one ``Entity_Category``.

    A ``CategoryInfo`` is *immutable configuration* — it is built once at
    module import time and shared across the scan, conflict-detection, and
    import-worker phases of the wizard. Frozen dataclass semantics give us
    (a) immutability so callers cannot mutate the shared mapping by
    accident, and (b) hashability so the value can be used as a dict key
    or stored in a set if needed.

    Attributes
    ----------
    name:
        French ``Entity_Category`` label rendered in the wizard
        (e.g. ``"Patients"``, ``"Consultations"``, ``"Rendez_Vous"``,
        ``"Médicaments"``). Multiple source tables MAY map to the same
        ``name`` — for example both ``rdvtable`` and ``appointments`` map to
        ``"Rendez_Vous"`` because they target the same ``appointments`` table.
    status:
        Support badge for the category. Exactly one of ``"Supporté"``,
        ``"Partiellement supporté"``, ``"Non supporté"`` (Req 2.8). The
        ``ScanReportStep`` renders this verbatim and the
        ``CategorySelectionStep`` uses it to pre-check / disable the
        corresponding checkbox (Req 3.2, 3.3).
    target_tables:
        Ordered tuple of MediSmart target-table names that rows from this
        Entity_Category are written to. Empty tuple iff ``status`` is
        ``"Non supporté"`` — a non-supported category has nowhere to go.
        The order is significant: when a single source row fans out to
        multiple target tables (e.g. consultation -> visits, vital_signs,
        anthropometric_records), the parent table comes first because the
        children reference its primary key.
    """

    name: str
    status: CategoryStatus
    target_tables: tuple[str, ...]


# ---------------------------------------------------------------------------
# Static source-table -> CategoryInfo mapping.
#
# Keys are lowercased legacy source-table names exactly as they appear in
# ``CREATE TABLE`` / ``INSERT INTO`` statements of the GestionMedicale dump.
# ``classify()`` normalises its input to lowercase before lookup, so callers
# can pass the raw token from the parser without pre-processing.
#
# This table is the single source of truth — it MUST stay in sync with the
# ``EntityCategoryMapper`` section of design.md and with the row-mapper
# implementations under ``row_mappers/`` (a target_table listed here MUST be
# written to by the corresponding mapper, and vice versa).
# ---------------------------------------------------------------------------
ENTITY_CATEGORIES: dict[str, CategoryInfo] = {
    # --- Patients & medical history ------------------------------------------------
    "patient": CategoryInfo(
        name="Patients",
        status="Supporté",
        target_tables=("patients",),
    ),
    "antecedent": CategoryInfo(
        # Antécédents are appended into the dedicated patients.antecedents*
        # columns — no dedicated target table, but the patients row is the
        # write target.
        name="Antécédents",
        status="Supporté",
        target_tables=("patients",),
    ),

    # --- Consultations (fan-out to vitals + anthropometrics) -----------------------
    "consultation": CategoryInfo(
        name="Consultations",
        status="Supporté",
        target_tables=("visits", "vital_signs", "anthropometric_records"),
    ),

    # --- Appointments (two source tables collapse into one Entity_Category) --------
    "rdvtable": CategoryInfo(
        name="Rendez_Vous",
        status="Supporté",
        target_tables=("appointments",),
    ),
    "appointments": CategoryInfo(
        name="Rendez_Vous",
        status="Supporté",
        target_tables=("appointments",),
    ),

    # --- Visit types ---------------------------------------------------------------
    "motif": CategoryInfo(
        name="Motifs_Visite",
        status="Supporté",
        target_tables=("visit_types",),
    ),

    # --- Medicines & prescriptions -------------------------------------------------
    "medicine": CategoryInfo(
        name="Médicaments",
        status="Supporté",
        target_tables=("medicines_db",),
    ),
    "ordonnance": CategoryInfo(
        name="Ordonnances",
        status="Supporté",
        target_tables=("prescriptions",),
    ),
    "ordonnancemedicine": CategoryInfo(
        # Same Entity_Category as ``ordonnance``; the row mapper writes the
        # child ``prescription_items`` linked to the parent prescription.
        name="Ordonnances",
        status="Supporté",
        target_tables=("prescription_items",),
    ),

    # --- Documents & exam results --------------------------------------------------
    "courrier": CategoryInfo(
        name="Courriers",
        status="Supporté",
        target_tables=("generated_documents",),
    ),
    "examenpatientstore": CategoryInfo(
        name="Examens",
        status="Supporté",
        target_tables=("bilans", "bilan_items"),
    ),

    # --- Cabinet configuration & users (partial support) ---------------------------
    # ``configuration`` is "Partiellement supporté" because only a whitelist of
    # keys lands in ``app_settings`` (see ConfigurationMapper).
    "configuration": CategoryInfo(
        name="Configuration_Cabinet",
        status="Partiellement supporté",
        target_tables=("app_settings",),
    ),
    # ``users`` is "Partiellement supporté" because passwords are not migrated;
    # the doctor must reset them after import.
    "users": CategoryInfo(
        name="Utilisateurs",
        status="Partiellement supporté",
        target_tables=("users",),
    ),

    # --- Known-but-unsupported source tables ---------------------------------------
    # These tables are recognised by the parser but have no target table in
    # MediSmart's schema. They are surfaced to the doctor so the Scan_Report is
    # transparent (rather than silently dropping rows), but their checkbox is
    # rendered disabled in the selection step (Req 3.3).
    "ophtalmologie": CategoryInfo(
        name="Ophtalmologie",
        status="Non supporté",
        target_tables=(),
    ),
    "vaccination": CategoryInfo(
        name="Vaccination",
        status="Non supporté",
        target_tables=(),
    ),
    "diabete_pediatrique": CategoryInfo(
        name="Diabète_Pédiatrique",
        status="Non supporté",
        target_tables=(),
    ),
}


# Sentinel returned by ``classify`` for any source table not present in
# ``ENTITY_CATEGORIES``. Built once at module load — Req 2.7 mandates that
# every Source_Table classifies into exactly one Entity_Category, with
# ``Autre`` as the fall-through bucket. We deliberately reuse the same
# instance for every unknown table because ``CategoryInfo`` is frozen; this
# keeps ``classify`` allocation-free on the hot path used by ``ScanService``.
_AUTRE: CategoryInfo = CategoryInfo(
    name="Autre",
    status="Non supporté",
    target_tables=(),
)


def classify(source_table: str) -> CategoryInfo:
    """Map a legacy source-table name to its ``CategoryInfo``.

    This function is *total*: every possible string input — including the
    empty string, table names with surrounding whitespace, mixed-case
    names, and unknown tables — returns a valid ``CategoryInfo`` instance
    (Req 2.7).

    Lookup normalisation
    --------------------
    The input is normalised by stripping leading/trailing whitespace and
    lowercasing before lookup. This matches the convention used by the
    ``LegacyMysqlParser`` (which lowercases identifiers consistently) and
    keeps the ``ENTITY_CATEGORIES`` keys in canonical form.

    Parameters
    ----------
    source_table:
        Raw source-table identifier as extracted from the dump (e.g.
        ``"patient"``, ``"PATIENT"``, ``" rdvtable "``,
        ``"unknown_table_xyz"``).

    Returns
    -------
    CategoryInfo
        The configured ``CategoryInfo`` for known tables, or the shared
        ``Autre`` / ``Non supporté`` sentinel for any unrecognised input.
        Never raises and never returns ``None``.
    """

    key = source_table.strip().lower()
    return ENTITY_CATEGORIES.get(key, _AUTRE)
