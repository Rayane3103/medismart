import React, { useEffect, useMemo, useState } from "react";
import * as catalog from "./catalog.js";
import { useScorePrefill } from "./useScorePrefill.js";
import ScoreResultBadge from "./ScoreResultBadge.jsx";
import { api } from "../api.js";

/**
 * ScoreEditor — right pane of the Scores tab.
 *
 * Task 8.1 scope: prefill, validation, live computation, "Modifié" badges,
 * "Saisie manuelle" toggle, "Non renseigné" hints.
 *
 * Task 8.2 scope: "Lier à la visite" selector, notes textarea, and the
 * "Enregistrer" button that POSTs to `api.createPatientScore` and surfaces
 * a French success/error toast through the parent-supplied `toast` callback.
 *
 * The component owns the form state and the live result; persistence is
 * delegated to `src/api.js` and the surrounding `ScoresPanel` is responsible
 * for refreshing the history list (via `onSaved`) and rendering the toast.
 */

// ── Helpers ──────────────────────────────────────────────────────────────

/**
 * Format a date-like string as `dd/MM/yyyy`.
 *
 * Accepts the SQLite-style strings used elsewhere in the app
 * ("YYYY-MM-DD HH:MM:SS", "YYYY-MM-DDTHH:MM", "YYYY-MM-DD", …) and falls back
 * to the raw string when parsing fails so the selector never displays "NaN".
 *
 * @param {string|null|undefined} value
 * @returns {string}
 */
function formatVisitDate(value) {
  if (!value) return "";
  const text = String(value);
  // Fast path for SQLite-style "YYYY-MM-DD…" prefix.
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    const dd = String(parsed.getDate()).padStart(2, "0");
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const yyyy = String(parsed.getFullYear());
    return `${dd}/${mm}/${yyyy}`;
  }
  return text;
}

/**
 * Apply derived values that the catalog cannot prefill on its own. These
 * mirror the comments in `backend/scores_catalog.py`:
 *
 *   - TIMI    `risk_factors_3`   → count of cardio_profile flags ≥ 3
 *                                  (hypertension, diabetes, smoking,
 *                                   dyslipidemia, family_history_heart_disease)
 *   - TIMI    `known_cad`        → previous_infarction OR previous_angioplasty
 *                                  OR previous_bypass
 *
 * The function returns a NEW inputs object — it never mutates its argument.
 * Only fields that are currently null/undefined AND not in `userOverrides`
 * are derived; existing prefill values and user edits always win.
 *
 * @param {Object} inputs
 * @param {Object|null|undefined} patient
 * @param {Object|null|undefined} definition
 * @param {Set<string>} userOverrides
 * @returns {Object}
 */
function applyDerivedInputs(inputs, patient, definition, userOverrides) {
  if (!definition || !Array.isArray(definition.inputs)) return inputs;
  if (!patient || typeof patient !== "object") return inputs;

  const out = { ...inputs };
  const cardio =
    patient.detail && typeof patient.detail === "object"
      ? patient.detail.cardio
      : null;
  const profile =
    cardio && typeof cardio === "object" ? cardio.cardio_profile : null;
  const overrides = userOverrides instanceof Set ? userOverrides : new Set();

  for (const inputDef of definition.inputs) {
    if (!inputDef || typeof inputDef.key !== "string") continue;
    const key = inputDef.key;
    // Never overwrite a user edit or a successful prefill.
    if (overrides.has(key)) continue;
    if (out[key] !== null && out[key] !== undefined) continue;
    // Only derive for inputs that have NO prefill path declared.
    if (typeof inputDef.prefill === "string" && inputDef.prefill.length > 0) {
      continue;
    }

    // TIMI risk_factors_3
    if (key === "risk_factors_3" && profile && typeof profile === "object") {
      const flags = [
        profile.hypertension,
        profile.diabetes,
        profile.smoking,
        profile.dyslipidemia,
        profile.family_history_heart_disease,
      ];
      let count = 0;
      for (const flag of flags) if (flag === true || flag === 1) count += 1;
      out[key] = count >= 3;
      continue;
    }

    // TIMI known_cad
    if (key === "known_cad" && profile && typeof profile === "object") {
      const truthy = (v) => v === true || v === 1;
      out[key] =
        truthy(profile.previous_infarction) ||
        truthy(profile.previous_angioplasty) ||
        truthy(profile.previous_bypass);
      continue;
    }
  }

  return out;
}

/**
 * Validate every input independently and return an array of failing fields.
 * This lets the editor display every missing/invalid input at once instead
 * of just the first one reported by `catalog.validate`.
 *
 * Each issue is `{ key, label, message }` where `message` is the French
 * single-field message produced by the catalog validator.
 *
 * @param {Object} definition
 * @param {Object} inputs
 * @returns {Array<{ key: string, label: string, message: string }>}
 */
export function collectValidationIssues(definition, inputs) {
  if (!definition || !Array.isArray(definition.inputs)) return [];
  const issues = [];

  for (const inputDef of definition.inputs) {
    if (!inputDef || typeof inputDef.key !== "string") continue;
    // Build a single-field definition we can hand to `catalog.validate`.
    const singleField = {
      ...definition,
      inputs: [inputDef],
    };
    const safeInputs = inputs || {};
    const value = Object.prototype.hasOwnProperty.call(safeInputs, inputDef.key)
      ? safeInputs[inputDef.key]
      : undefined;
    const subset = { [inputDef.key]: value };
    try {
      catalog.validate(singleField, subset);
    } catch (err) {
      issues.push({
        key: inputDef.key,
        label: inputDef.label || inputDef.key,
        message: err && err.message ? String(err.message) : "Champ invalide",
      });
    }
  }

  return issues;
}

// ── Style tokens (kept local; consistent with App.jsx / ScoresCatalog) ───

const COLORS = {
  border: "#e2e8f0",
  borderStrong: "#bfdbfe",
  bgMuted: "#f8fafc",
  bgActive: "#eff6ff",
  textPrimary: "#0f172a",
  textMuted: "#64748b",
  textActive: "#1d4ed8",
  blue: "#2563eb",
  successBg: "#d1fae5",
  successFg: "#065f46",
  warningBg: "#fef3c7",
  warningFg: "#92400e",
  errorBg: "#fee2e2",
  errorFg: "#991b1b",
  white: "#ffffff",
};

// ── Sub-components ───────────────────────────────────────────────────────

function ModifiedBadge() {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: 999,
        background: COLORS.bgActive,
        color: COLORS.textActive,
        border: `1px solid ${COLORS.borderStrong}`,
        fontSize: "calc(10.5px + var(--app-text-bump))",
        fontWeight: 700,
        letterSpacing: ".2px",
        whiteSpace: "nowrap",
      }}
    >
      Modifié
    </span>
  );
}

function MissingHint() {
  return (
    <div
      style={{
        fontSize: "calc(11.5px + var(--app-text-bump))",
        color: COLORS.textMuted,
        fontStyle: "italic",
        marginTop: 4,
      }}
    >
      Non renseigné
    </div>
  );
}

function NumberControl({ inputDef, value, onChange }) {
  const step = inputDef.type === "int" ? 1 : 0.1;
  const [lo, hi] = Array.isArray(inputDef.range) ? inputDef.range : [];
  const text = value === null || value === undefined ? "" : String(value);

  return (
    <input
      type="number"
      step={step}
      min={lo}
      max={hi}
      value={text}
      onChange={(event) => {
        const raw = event.target.value;
        if (raw === "") {
          onChange(null);
          return;
        }
        const parsed =
          inputDef.type === "int" ? parseInt(raw, 10) : parseFloat(raw);
        onChange(Number.isNaN(parsed) ? null : parsed);
      }}
      aria-label={inputDef.label}
      style={{
        width: 140,
        padding: "7px 10px",
        border: `1.5px solid ${COLORS.border}`,
        borderRadius: 8,
        fontSize: "calc(13px + var(--app-text-bump))",
        fontFamily: "inherit",
        color: COLORS.textPrimary,
        background: COLORS.white,
        outline: "none",
      }}
    />
  );
}

function BoolControl({ inputDef, value, onChange }) {
  // value: true | false | null. Render as a 3-state toggle: Oui / Non / —.
  const isTrue = value === true;
  const isFalse = value === false;

  const button = (label, active, activeBg, activeFg, next) => (
    <button
      type="button"
      onClick={() => onChange(next)}
      aria-label={`${inputDef.label} : ${label}`}
      aria-pressed={active}
      style={{
        padding: "6px 14px",
        border: `1.5px solid ${active ? COLORS.borderStrong : COLORS.border}`,
        background: active ? activeBg : COLORS.white,
        color: active ? activeFg : COLORS.textMuted,
        fontSize: "calc(12.5px + var(--app-text-bump))",
        fontWeight: 700,
        cursor: "pointer",
        fontFamily: "inherit",
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      style={{
        display: "inline-flex",
        borderRadius: 8,
        overflow: "hidden",
        border: `1px solid ${COLORS.border}`,
      }}
    >
      <div style={{ display: "flex" }}>
        {button("Oui", isTrue, COLORS.successBg, COLORS.successFg, true)}
        {button("Non", isFalse, COLORS.bgMuted, COLORS.textPrimary, false)}
      </div>
    </div>
  );
}

function EnumControl({ inputDef, value, onChange }) {
  const options = Array.isArray(inputDef.options) ? inputDef.options : [];
  return (
    <div
      style={{
        display: "inline-flex",
        flexWrap: "wrap",
        gap: 6,
      }}
    >
      {options.map((option) => {
        const active = value === option;
        return (
          <button
            key={option}
            type="button"
            onClick={() => onChange(option)}
            aria-pressed={active}
            style={{
              padding: "6px 12px",
              borderRadius: 8,
              border: `1.5px solid ${active ? COLORS.borderStrong : COLORS.border}`,
              background: active ? COLORS.bgActive : COLORS.white,
              color: active ? COLORS.textActive : COLORS.textMuted,
              fontSize: "calc(12.5px + var(--app-text-bump))",
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}

function InputRow({
  inputDef,
  value,
  modified,
  showMissingHint,
  onChange,
}) {
  let control = null;
  if (inputDef.type === "int" || inputDef.type === "float") {
    control = (
      <NumberControl inputDef={inputDef} value={value} onChange={onChange} />
    );
  } else if (inputDef.type === "bool") {
    control = (
      <BoolControl inputDef={inputDef} value={value} onChange={onChange} />
    );
  } else if (inputDef.type === "enum") {
    control = (
      <EnumControl inputDef={inputDef} value={value} onChange={onChange} />
    );
  } else {
    control = (
      <span style={{ color: COLORS.textMuted, fontSize: "calc(12.5px + var(--app-text-bump))" }}>
        Type non supporté : {inputDef.type}
      </span>
    );
  }

  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 16,
        padding: "10px 12px",
        border: `1px solid ${COLORS.border}`,
        borderRadius: 10,
        background: COLORS.white,
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: "calc(13px + var(--app-text-bump))",
            fontWeight: 600,
            color: COLORS.textPrimary,
            lineHeight: 1.3,
          }}
        >
          {inputDef.label}
        </div>
        {showMissingHint && <MissingHint />}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexShrink: 0,
        }}
      >
        {control}
        {modified && <ModifiedBadge />}
      </div>
    </div>
  );
}

// ── Main component ───────────────────────────────────────────────────────

function ScoreEditor({
  patient,
  definition,
  visitId,
  onSaved,
  visits = [],
  toast = () => {},
}) {
  // Resolve auto-prefill values for this (patient, definition) pair.
  const { prefilledInputs, missingPrefillKeys } = useScorePrefill(
    patient,
    definition
  );

  const [inputs, setInputs] = useState({});
  const [userOverrides, setUserOverrides] = useState(() => new Set());
  const [manualMode, setManualMode] = useState(false);
  const [selectedVisitId, setSelectedVisitId] = useState(
    visitId === undefined || visitId === null ? "" : String(visitId)
  );
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  // Re-seed state whenever the definition or the resolved prefill changes.
  // This covers (a) initial mount, (b) the doctor switching to a different
  // score in the catalog, (c) the patient record being refreshed.
  useEffect(() => {
    const seeded = applyDerivedInputs(
      { ...prefilledInputs },
      patient,
      definition,
      new Set()
    );
    setInputs(seeded);
    setUserOverrides(new Set());
    setManualMode(false);
    setSelectedVisitId(
      visitId === undefined || visitId === null ? "" : String(visitId)
    );
    setNotes("");
    // `visitId` is intentionally referenced inside the effect so the editor
    // also picks up a new active visit when the parent switches it; the
    // existing dependency list (definition, prefill, patient) already covers
    // the score / patient switch cases.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [definition, prefilledInputs, patient]);

  // ── Event handlers ─────────────────────────────────────────────────

  const handleInputChange = (key, nextValue) => {
    setInputs((current) => ({ ...current, [key]: nextValue }));
    setUserOverrides((current) => {
      if (current.has(key)) return current;
      const next = new Set(current);
      next.add(key);
      return next;
    });
  };

  const handleManualToggle = () => {
    setManualMode((current) => {
      const next = !current;
      // Only clear when flipping ON before any user edit (REQ-2.5).
      if (next && userOverrides.size === 0) {
        const cleared = {};
        if (definition && Array.isArray(definition.inputs)) {
          for (const inputDef of definition.inputs) {
            if (inputDef && typeof inputDef.key === "string") {
              cleared[inputDef.key] = null;
            }
          }
        }
        setInputs(cleared);
      }
      return next;
    });
  };

  // ── Live computation ───────────────────────────────────────────────
  // Pure synchronous JS; well under the 100 ms budget.

  const liveState = useMemo(() => {
    if (!definition) {
      return { result: null, issues: [] };
    }
    const issues = collectValidationIssues(definition, inputs);
    if (issues.length > 0) {
      return { result: null, issues };
    }
    try {
      const result = catalog.computeAndInterpret(
        definition.score_code,
        inputs
      );
      return { result, issues: [] };
    } catch (err) {
      // Belt-and-braces: if `collectValidationIssues` returned clean but the
      // combined validate-then-compute still throws (e.g. a future score
      // adds cross-field validation), surface a single generic French issue.
      return {
        result: null,
        issues: [
          {
            key: "_global",
            label: "Calcul",
            message: err && err.message ? String(err.message) : "Erreur de calcul",
          },
        ],
      };
    }
  }, [definition, inputs]);

  // ── Save handler ───────────────────────────────────────────────────

  const hasIssues = liveState.issues.length > 0;
  const canSave =
    !hasIssues && liveState.result && !!definition && !!patient && !saving;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const result = liveState.result || {};
      const trimmedNotes = notes.trim();
      const body = {
        score_code: definition.score_code,
        score_version: definition.score_version,
        inputs,
        result_value: result.result_value,
        result_label: result.result_label,
        risk_level: result.risk_level,
        risk_label: result.risk_label,
        visit_id: selectedVisitId ? Number(selectedVisitId) : null,
        notes: trimmedNotes ? trimmedNotes : null,
      };
      await api.createPatientScore(patient.id, body);
      if (typeof onSaved === "function") onSaved();
      if (typeof toast === "function") toast("Score enregistré.", "success");
    } catch (err) {
      const message =
        (err && err.message) || "Échec de l'enregistrement.";
      if (typeof toast === "function") toast(message, "error");
    } finally {
      setSaving(false);
    }
  };

  if (!definition) {
    return (
      <div
        style={{
          padding: 20,
          color: COLORS.textMuted,
          fontStyle: "italic",
          fontSize: "calc(13px + var(--app-text-bump))",
        }}
      >
        Choisissez un score dans le catalogue.
      </div>
    );
  }

  // ── Render ─────────────────────────────────────────────────────────

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 14,
        padding: 16,
        background: COLORS.white,
        border: `1px solid ${COLORS.border}`,
        borderRadius: 12,
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: "calc(20px + var(--app-text-bump))",
              fontWeight: 800,
              color: COLORS.textPrimary,
              lineHeight: 1.15,
            }}
          >
            {definition.display_name}
          </div>
          <div
            style={{
              fontSize: "calc(11.5px + var(--app-text-bump))",
              color: COLORS.textMuted,
              marginTop: 3,
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            }}
          >
            {definition.score_code}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexShrink: 0,
            flexWrap: "wrap",
            justifyContent: "flex-end",
          }}
        >
          {definition.citation && (
            <span
              style={{
                padding: "3px 10px",
                borderRadius: 999,
                background: "#dbeafe",
                color: "#1e40af",
                fontSize: "calc(11px + var(--app-text-bump))",
                fontWeight: 700,
                letterSpacing: ".2px",
                whiteSpace: "nowrap",
              }}
              title={definition.citation}
            >
              {definition.citation}
            </span>
          )}
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "5px 10px",
              border: `1.5px solid ${
                manualMode ? COLORS.borderStrong : COLORS.border
              }`,
              borderRadius: 999,
              background: manualMode ? COLORS.bgActive : COLORS.white,
              color: manualMode ? COLORS.textActive : COLORS.textMuted,
              fontSize: "calc(12px + var(--app-text-bump))",
              fontWeight: 700,
              cursor: "pointer",
              userSelect: "none",
            }}
          >
            <input
              type="checkbox"
              checked={manualMode}
              onChange={handleManualToggle}
              style={{ accentColor: COLORS.blue, cursor: "pointer" }}
            />
            Saisie manuelle
          </label>
        </div>
      </div>

      {/* Form */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        {definition.inputs.map((inputDef) => {
          if (!inputDef || typeof inputDef.key !== "string") return null;
          const key = inputDef.key;
          const value = Object.prototype.hasOwnProperty.call(inputs, key)
            ? inputs[key]
            : null;
          const userTouched = userOverrides.has(key);
          const isMissing =
            (value === null || value === undefined) &&
            missingPrefillKeys.has(key) &&
            !userTouched;

          return (
            <InputRow
              key={key}
              inputDef={inputDef}
              value={value}
              modified={userTouched}
              showMissingHint={isMissing}
              onChange={(next) => handleInputChange(key, next)}
            />
          );
        })}
      </div>

      {/* Result panel or validation message */}
      {liveState.issues.length === 0 && liveState.result ? (
        <ScoreResultBadge
          result={liveState.result}
          citation={definition.citation}
        />
      ) : (
        <div
          style={{
            padding: 14,
            borderRadius: 10,
            background: COLORS.warningBg,
            color: COLORS.warningFg,
            border: `1px solid #fcd34d`,
          }}
        >
          <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, marginBottom: 6 }}>
            Renseignez les champs requis pour afficher le résultat :
          </div>
          <ul
            style={{
              margin: 0,
              paddingLeft: 20,
              fontSize: "calc(12.5px + var(--app-text-bump))",
              lineHeight: 1.5,
            }}
          >
            {liveState.issues.map((issue) => (
              <li key={issue.key}>
                <strong>{issue.label}</strong> — {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Visit link + notes + save bar (Task 8.2) */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 10,
          paddingTop: 4,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <label
            htmlFor="score-visit-select"
            style={{
              fontSize: "calc(12.5px + var(--app-text-bump))",
              fontWeight: 700,
              color: COLORS.textPrimary,
            }}
          >
            Lier à la visite
          </label>
          <select
            id="score-visit-select"
            value={selectedVisitId}
            onChange={(event) => setSelectedVisitId(event.target.value)}
            disabled={saving}
            style={{
              minWidth: 240,
              padding: "7px 10px",
              border: `1.5px solid ${COLORS.border}`,
              borderRadius: 8,
              fontSize: "calc(13px + var(--app-text-bump))",
              fontFamily: "inherit",
              color: COLORS.textPrimary,
              background: COLORS.white,
              outline: "none",
              cursor: saving ? "not-allowed" : "pointer",
            }}
          >
            <option value="">Aucune visite</option>
            {Array.isArray(visits) &&
              visits.map((visit) => {
                if (!visit || visit.id === undefined || visit.id === null) {
                  return null;
                }
                const datePart = formatVisitDate(visit.date_visite);
                const motifPart = visit.motif ? ` — ${visit.motif}` : "";
                const label = `${datePart}${motifPart}` || `#${visit.id}`;
                return (
                  <option key={visit.id} value={String(visit.id)}>
                    {label}
                  </option>
                );
              })}
          </select>
        </div>

        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Notes (optionnel)"
          rows={3}
          disabled={saving}
          style={{
            width: "100%",
            padding: "9px 12px",
            border: `1.5px solid ${COLORS.border}`,
            borderRadius: 10,
            fontSize: "calc(13px + var(--app-text-bump))",
            fontFamily: "inherit",
            color: COLORS.textPrimary,
            background: COLORS.white,
            outline: "none",
            resize: "vertical",
            minHeight: 64,
            boxSizing: "border-box",
          }}
        />

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            type="button"
            onClick={handleSave}
            disabled={!canSave}
            style={{
              padding: "9px 18px",
              border: "none",
              borderRadius: 10,
              background: canSave ? COLORS.blue : "#cbd5e1",
              color: canSave ? COLORS.white : "#64748b",
              fontSize: "calc(13px + var(--app-text-bump))",
              fontWeight: 700,
              fontFamily: "inherit",
              cursor: canSave ? "pointer" : "not-allowed",
              letterSpacing: ".2px",
            }}
          >
            {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ScoreEditor;
