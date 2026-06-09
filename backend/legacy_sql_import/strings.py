"""French message catalog for the legacy SQL import wizard (backend side).

This module is the **backend single source of truth** for the French wizard
messages emitted by the legacy SQL import feature (Requirement 13.1 — every
label, button, message, and tooltip must be in French, with no English fallback
and no locale negotiation).

The frontend has its own equivalent table at ``src/legacy_sql_import/strings.fr.js``;
both files are intentionally kept in sync but the backend uses *this* module
for any French string emitted via the API (progress phase labels, structured
error messages, audit failure messages, the 401/403 response bodies, etc.).

The phase strings come from the design's "French progress messages" section
and the additional keys cover backend-only error paths described in the
design (lock acquisition, audit failure, log write failure, error threshold,
auth responses).

Public surface:

- ``FR_MESSAGES``: ``dict[str, str]`` — message catalog. Some values contain
  ``str.format`` placeholders (for example ``running`` uses ``{nom}``).
- ``format_message(key, **params)`` — convenience helper that retrieves a
  template by key and applies ``.format(**params)`` to it. Raises ``KeyError``
  if the key is unknown.
"""

from __future__ import annotations

__all__ = ["FR_MESSAGES", "format_message"]


FR_MESSAGES: dict[str, str] = {
    # --- Phase messages (design "French progress messages" table) -----------
    "backing_up": "Sauvegarde en cours…",
    "running": "Import de la catégorie {nom}…",
    "rolling_back": "Restauration de la base de données…",
    "done": "Import terminé.",
    "error": "Erreur — import annulé.",
    "rolled_back": "Import annulé — base de données restaurée.",
    "rollback_failed": "Restauration impossible — contactez le support.",

    # --- Backend error paths -------------------------------------------------
    "lock_acquisition_timeout": (
        "Impossible d'acquérir le verrou de la base de données — import annulé."
    ),
    "audit_failure": "Échec de l'écriture du journal d'audit — import annulé",
    "log_write_failed": "Journal d'import indisponible — import annulé",
    "error_threshold_global": "Trop d'erreurs détectées — import annulé",

    # --- HTTP auth response bodies (Req 12.1, 12.2) --------------------------
    "unauthorized_401": "Authentification requise pour accéder à cette ressource.",
    "forbidden_403": (
        "Accès refusé : seuls les rôles 'doctor' et 'admin' peuvent importer"
    ),
}


def format_message(key: str, **params: object) -> str:
    """Return the French message identified by ``key`` with ``params`` applied.

    The lookup is strict: an unknown key raises ``KeyError`` so that callers
    catch missing translations during development instead of silently emitting
    an English placeholder.

    Args:
        key: Identifier of the message in :data:`FR_MESSAGES`.
        **params: Substitution parameters passed straight to
            :py:meth:`str.format`. For templates without placeholders the
            keyword arguments are simply ignored by ``str.format``.

    Returns:
        The formatted French message.

    Raises:
        KeyError: If ``key`` is not present in :data:`FR_MESSAGES`.
    """
    template = FR_MESSAGES[key]  # KeyError surfaces unknown identifiers.
    return template.format(**params)
