/**
 * Patient Medical Scores — auto-prefill resolver.
 *
 * Resolves each input's declared `prefill` path against the patient record
 * loaded by `PatientWorkstation` (the patient object carries
 * `detail.cardio.{cardio_profile, vital_signs, lab_results}` already loaded).
 *
 * Despite the `use*` name, this is a synchronous, pure resolver — it does
 * not call `useState` / `useEffect`. The result is wrapped in `useMemo`
 * keyed on `(patient, definition)` so that consumers receive stable
 * references across renders (important for `userOverrides: Set` book-keeping
 * in `ScoreEditor.jsx`).
 *
 * Supported path prefixes:
 *   - `patient.<field>`              → `patient.<field>`
 *   - `cardio_profile.<field>`       → `patient.detail.cardio.cardio_profile.<field>`
 *   - `vital_signs.latest.<field>`   → max-by-`measured_at` row of
 *                                      `patient.detail.cardio.vital_signs`
 *   - `lab_results.latest.<field>`   → max-by-`measured_at` row of
 *                                      `patient.detail.cardio.lab_results`
 *
 * Type coercion rules (matching the design "Auto-prefill" semantics):
 *   - `type === "int"`   → `parseInt(value, 10)` when the resolved value is
 *                           a string; NaN drops to `null`.
 *   - `type === "float"` → `parseFloat(value)` when the resolved value is
 *                           a string; NaN drops to `null`.
 *   - `cardio_profile.*` SQLite booleans: 0 → false, 1 → true,
 *                           anything else → `null`.
 *   - `sex`-style enums: French/English variants ("Feminin", "Masculin",
 *                          "F", "M", "Female", "Male", …) normalize to
 *                          `"M"` / `"F"`. Unrecognised strings → `null`.
 *
 * Output shape:
 *   {
 *     prefilledInputs:    { [inputKey]: value | null },
 *     missingPrefillKeys: Set<string>   // keys that DECLARED a prefill
 *                                       // path but resolved to null
 *   }
 *
 * Per Requirement 3.3, only inputs that DECLARED a `prefill` path appear
 * in `missingPrefillKeys` — manual-only inputs (no `prefill`) are not
 * flagged as "Non renseigné".
 */

import { useMemo } from "react";

/**
 * Strip diacritics and lowercase, for case- and accent-insensitive matching.
 * @param {string} raw
 * @returns {string}
 */
function foldString(raw) {
  return String(raw)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Normalize a sex/gender string to "M", "F" or null.
 * Accepts French and English variants, case- and accent-insensitive.
 *
 * Examples:
 *   "Feminin", "féminin", "Female", "F", "fem"  → "F"
 *   "Masculin", "Male", "M", "masc"             → "M"
 *   "", "Autre", "X", null                      → null
 *
 * @param {unknown} raw
 * @returns {"M"|"F"|null}
 */
export function normalizeSex(raw) {
  if (raw === null || raw === undefined) return null;
  if (raw === "M" || raw === "F") return raw;
  if (typeof raw !== "string") return null;
  const folded = foldString(raw);
  if (!folded) return null;
  // Test "masc" before "m" so that "masc..." routes to M, and bare "m" still works.
  if (folded.startsWith("masc") || folded === "m" || folded.startsWith("male")) {
    return "M";
  }
  if (
    folded.startsWith("fem") ||
    folded === "f" ||
    folded.startsWith("female")
  ) {
    return "F";
  }
  // Bare "m" / "f" already covered above. Anything else is unrecognised.
  if (folded.length === 1) {
    if (folded === "m") return "M";
    if (folded === "f") return "F";
  }
  return null;
}

/**
 * Pick the latest row by `measured_at` (string ISO 8601 sorts lexicographically
 * for well-formed values), falling back to `created_at` when `measured_at`
 * is missing on a row. Returns `null` for empty / non-array inputs.
 *
 * @param {Array<Object>|null|undefined} rows
 * @returns {Object|null}
 */
function pickLatestRow(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  let best = null;
  let bestKey = null;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const key = row.measured_at ?? row.created_at ?? null;
    if (key === null || key === undefined) continue;
    if (bestKey === null || key > bestKey) {
      best = row;
      bestKey = key;
    }
  }
  // If no row had a measured_at/created_at, fall back to the last entry.
  if (best === null) {
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      if (rows[i] && typeof rows[i] === "object") return rows[i];
    }
    return null;
  }
  return best;
}

/**
 * Coerce a SQLite boolean column (stored as 0/1 INTEGER) into a JS boolean.
 * Accepts JS booleans verbatim. Returns `null` for null/undefined/anything
 * other than 0, 1, true or false.
 *
 * @param {unknown} raw
 * @returns {boolean|null}
 */
function coerceCardioBool(raw) {
  if (raw === true || raw === 1) return true;
  if (raw === false || raw === 0) return false;
  return null;
}

/**
 * Resolve one declared prefill path against the patient record. Returns the
 * raw resolved value (or `null` when the source row/column is missing) — the
 * caller is responsible for type coercion.
 *
 * @param {Object} patient
 * @param {string} path  Dotted prefill path, e.g. "vital_signs.latest.systolic_bp".
 * @returns {unknown}
 */
function resolvePrefillPath(patient, path) {
  if (!patient || typeof patient !== "object" || typeof path !== "string") {
    return null;
  }
  const cardio =
    patient.detail && typeof patient.detail === "object"
      ? patient.detail.cardio
      : null;

  if (path.startsWith("patient.")) {
    const field = path.slice("patient.".length);
    if (!field) return null;
    const value = patient[field];
    return value === undefined ? null : value;
  }

  if (path.startsWith("cardio_profile.")) {
    const field = path.slice("cardio_profile.".length);
    if (!field) return null;
    const profile =
      cardio && typeof cardio === "object" ? cardio.cardio_profile : null;
    if (!profile || typeof profile !== "object") return null;
    const value = profile[field];
    return value === undefined ? null : value;
  }

  if (path.startsWith("vital_signs.latest.")) {
    const field = path.slice("vital_signs.latest.".length);
    if (!field) return null;
    const rows =
      cardio && typeof cardio === "object" ? cardio.vital_signs : null;
    const latest = pickLatestRow(rows);
    if (!latest) return null;
    const value = latest[field];
    return value === undefined ? null : value;
  }

  if (path.startsWith("lab_results.latest.")) {
    const field = path.slice("lab_results.latest.".length);
    if (!field) return null;
    const rows =
      cardio && typeof cardio === "object" ? cardio.lab_results : null;
    const latest = pickLatestRow(rows);
    if (!latest) return null;
    const value = latest[field];
    return value === undefined ? null : value;
  }

  // Unknown prefix — treat as missing rather than throwing, so that the
  // editor still renders cleanly when the catalog evolves ahead of the hook.
  return null;
}

/**
 * Apply the per-input type coercion rules described at the top of this file.
 *
 * @param {Object} inputDef
 * @param {string} prefillPath  The original declared prefill path (used to
 *                              detect cardio_profile boolean coercion).
 * @param {unknown} raw
 * @returns {unknown|null}
 */
function coerceValue(inputDef, prefillPath, raw) {
  if (raw === null || raw === undefined) return null;

  // Cardio profile booleans — SQLite stores them as 0/1 INTEGER.
  if (
    inputDef.type === "bool" &&
    typeof prefillPath === "string" &&
    prefillPath.startsWith("cardio_profile.")
  ) {
    return coerceCardioBool(raw);
  }

  // Sex enum — normalize French/English variants to "M"/"F".
  if (inputDef.type === "enum" && inputDef.key === "sex") {
    return normalizeSex(raw);
  }

  if (inputDef.type === "int") {
    if (typeof raw === "number") {
      return Number.isFinite(raw) ? Math.trunc(raw) : null;
    }
    if (typeof raw === "string") {
      const parsed = parseInt(raw, 10);
      return Number.isNaN(parsed) ? null : parsed;
    }
    if (typeof raw === "boolean") return raw ? 1 : 0;
    return null;
  }

  if (inputDef.type === "float") {
    if (typeof raw === "number") {
      return Number.isFinite(raw) ? raw : null;
    }
    if (typeof raw === "string") {
      const parsed = parseFloat(raw);
      return Number.isNaN(parsed) ? null : parsed;
    }
    return null;
  }

  if (inputDef.type === "bool") {
    if (typeof raw === "boolean") return raw;
    if (raw === 0) return false;
    if (raw === 1) return true;
    return null;
  }

  // enum (non-sex), or unknown type — pass through as-is, but reject obvious
  // missing markers (empty string).
  if (typeof raw === "string" && raw.trim() === "") return null;
  return raw;
}

/**
 * Pure resolver — does the actual work. Exported separately so unit tests
 * and non-React callers can use the function without paying the React
 * dispatcher tax.
 *
 * @param {Object|null|undefined} patient
 * @param {Object|null|undefined} definition  ScoreDefinition from `catalog.js`.
 * @returns {{ prefilledInputs: Object, missingPrefillKeys: Set<string> }}
 */
export function resolveScorePrefill(patient, definition) {
  const prefilledInputs = {};
  const missingPrefillKeys = new Set();

  if (!definition || !Array.isArray(definition.inputs)) {
    return { prefilledInputs, missingPrefillKeys };
  }

  for (const inputDef of definition.inputs) {
    if (!inputDef || typeof inputDef.key !== "string") continue;

    const path = inputDef.prefill;
    if (typeof path !== "string" || path.length === 0) {
      // No prefill configured — leave empty, do NOT flag as missing
      // (Requirement 3.3).
      prefilledInputs[inputDef.key] = null;
      continue;
    }

    const raw = resolvePrefillPath(patient, path);
    const coerced = coerceValue(inputDef, path, raw);

    prefilledInputs[inputDef.key] = coerced;
    if (coerced === null || coerced === undefined) {
      missingPrefillKeys.add(inputDef.key);
    }
  }

  return { prefilledInputs, missingPrefillKeys };
}

/**
 * Resolve every input's prefill path against the patient record.
 *
 * Wraps `resolveScorePrefill` in `useMemo` keyed on `(patient, definition)`
 * when called from inside a React render. If called outside a render context
 * (e.g. from a smoke test or unit test), falls back to direct evaluation —
 * the function is pure either way.
 *
 * @param {Object|null|undefined} patient
 * @param {Object|null|undefined} definition  ScoreDefinition from `catalog.js`.
 * @returns {{ prefilledInputs: Object, missingPrefillKeys: Set<string> }}
 */
export function useScorePrefill(patient, definition) {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useMemo(
      () => resolveScorePrefill(patient, definition),
      [patient, definition]
    );
  } catch {
    // No active React dispatcher (called outside a render). Fall back to
    // a direct synchronous evaluation; the function is pure so this is safe.
    return resolveScorePrefill(patient, definition);
  }
}

export default useScorePrefill;
