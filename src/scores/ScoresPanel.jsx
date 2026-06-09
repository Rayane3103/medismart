import React, { useEffect, useMemo, useRef, useState } from "react";
import { Calculator } from "lucide-react";
import { api, printDocument } from "../api.js";
import ScoresCatalog from "./ScoresCatalog.jsx";
import ScoreEditor from "./ScoreEditor.jsx";
import ScoresHistory from "./ScoresHistory.jsx";

/**
 * ScoresPanel — top-level container for the SCORES sidebar tab.
 *
 * Mounts a three-area layout:
 *   ┌────────────────────────────────────────────────────┐
 *   │ Patient header (nom, prénom, sexe — âge ans)       │
 *   ├────────────────────┬───────────────────────────────┤
 *   │ ScoresCatalog 340  │ ScoreEditor (or placeholder)  │
 *   ├────────────────────┴───────────────────────────────┤
 *   │ ScoresHistory (grouped, with print/export wiring)  │
 *   └────────────────────────────────────────────────────┘
 *
 * Owns:
 *   - the saved-scores list (refreshed on mount, after save and after delete);
 *   - the currently-selected catalog definition;
 *   - the inline French toast (success / error pill, 3 s auto-dismiss);
 *   - the print and "Exporter tout" handlers.
 *
 * Every API call is wrapped in `try/catch` so a failure never crashes the
 * surrounding `PatientWorkstation`.
 *
 * @param {{
 *   patient:       any,                     // loaded patient (id, nom, prenom, age, sexe…)
 *   detail:        any,                     // { cardio: { cardio_profile, vital_signs, lab_results }, visits: [...] }
 *   activeVisitId: number | string | null,  // optional currently-active visit id
 * }} props
 */
function ScoresPanel({ patient, detail, activeVisitId }) {
  // ── State ───────────────────────────────────────────────────────────
  const [rows, setRows] = useState([]);
  const [selectedDef, setSelectedDef] = useState(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null); // { id, message, kind }

  // Stable id generator for toasts (used as the effect key for auto-dismiss).
  const toastIdRef = useRef(0);

  function showToast(message, kind = "success") {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message: String(message || ""), kind });
  }

  // Auto-dismiss the toast after 3 s. The dependency on `toast?.id` ensures
  // that consecutive toasts each get their own 3-second window.
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast?.id]);

  // ── Loaders ─────────────────────────────────────────────────────────
  async function loadRows() {
    if (!patient?.id) {
      setRows([]);
      return;
    }
    try {
      const result = await api.patientScores(patient.id);
      setRows(Array.isArray(result?.items) ? result.items : []);
    } catch (err) {
      showToast(err?.message || "Échec du chargement des scores.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setLoading(true);
    loadRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient?.id]);

  // ── Derived ─────────────────────────────────────────────────────────

  // The editor's prefill hook reads from `patient.detail.cardio`. The parent
  // (`App.jsx`) splits `patient` and `detail` into separate props, so we
  // synthesize a combined object the editor can consume directly.
  const enhancedPatient = useMemo(
    () => (patient ? { ...patient, detail } : null),
    [patient, detail]
  );

  const visits = useMemo(
    () => (Array.isArray(detail?.visits) ? detail.visits : []),
    [detail]
  );

  // ── Handlers ────────────────────────────────────────────────────────

  async function handleSaved() {
    await loadRows();
  }

  async function handleDelete(id) {
    try {
      await api.deletePatientScore(id);
      await loadRows();
      showToast("Score supprimé.", "success");
    } catch (err) {
      showToast(err?.message || "Échec de la suppression.", "error");
      throw err;
    }
  }

  function handlePrint(row) {
    if (!row || row.id == null) return;
    try {
      const url = api.patientScorePreview(row.id);
      // `printDocument` itself catches network errors and falls back to
      // window.open — but a synchronous throw (e.g. malformed URL) is still
      // possible, so we keep the guard.
      printDocument(url, "A5");
    } catch (err) {
      showToast(err?.message || "Échec de l'impression.", "error");
    }
  }

  async function handleExportAll() {
    if (!patient?.id) return;
    // `printDocument` swallows fetch errors and silently falls back to
    // window.open, so we cannot rely on it to surface a 404. Short-circuit
    // here when there are no rows so the user gets the dedicated French
    // message instead of a fallback PDF window.
    if (!Array.isArray(rows) || rows.length === 0) {
      showToast("Aucun score à exporter.", "error");
      return;
    }
    try {
      const url = api.patientScoresExportPreview(patient.id);
      await printDocument(url, "A5");
    } catch (err) {
      const text = err?.message || "";
      const msg = /404/.test(text)
        ? "Aucun score à exporter."
        : text || "Échec de l'export.";
      showToast(msg, "error");
    }
  }

  // ── Render ──────────────────────────────────────────────────────────

  if (!patient) {
    return (
      <div
        style={{
          padding: 24,
          color: "#64748b",
          fontStyle: "italic",
          fontSize: "calc(13px + var(--app-text-bump))",
        }}
      >
        Sélectionnez un patient pour calculer un score.
      </div>
    );
  }

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        gap: 16,
        padding: "8px 0",
      }}
    >
      {/* Toast (top-right pill) */}
      {toast && <Toast toast={toast} />}

      {/* Patient header (BILANS-style) */}
      <PatientHeader patient={patient} />

      {/* Top section: Catalog (left) + Editor (right) */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "340px 1fr",
          gap: 16,
          alignItems: "start",
        }}
      >
        <ScoresCatalog
          selectedCode={selectedDef?.score_code || null}
          onSelect={setSelectedDef}
        />
        {selectedDef ? (
          <ScoreEditor
            patient={enhancedPatient}
            definition={selectedDef}
            visitId={activeVisitId}
            visits={visits}
            onSaved={handleSaved}
            toast={showToast}
          />
        ) : (
          <PlaceholderEditor />
        )}
      </div>

      {/* History (full width) */}
      {loading ? (
        <div
          style={{
            background: "#fff",
            borderRadius: 12,
            border: "1px solid #e2e8f0",
            padding: "40px 20px",
            textAlign: "center",
            color: "#94a3b8",
            fontSize: "calc(13px + var(--app-text-bump))",
          }}
        >
          Chargement de l'historique…
        </div>
      ) : (
        <ScoresHistory
          rows={rows}
          onDelete={handleDelete}
          onPrint={handlePrint}
          onExportAll={handleExportAll}
        />
      )}
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────

/**
 * Patient header — visual style mirrors the BILANS tab card header
 * (white background, rounded corners, soft border, a small icon tile and a
 * 2-line title block).
 */
function PatientHeader({ patient }) {
  const fullName = [patient?.nom, patient?.prenom].filter(Boolean).join(" ").trim();
  const sexe = patient?.sexe || "";
  const age = patient?.age != null && patient?.age !== "" ? `${patient.age} ans` : "";
  const subtitle = [sexe, age].filter(Boolean).join(" — ");

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "14px 18px",
        background: "#fff",
        border: "1px solid #eef2f7",
        borderRadius: 12,
      }}
    >
      <div
        style={{
          width: 36,
          height: 36,
          borderRadius: 9,
          background: "#eff6ff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <Calculator size={17} style={{ color: "#2563eb" }} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            fontSize: "calc(15px + var(--app-text-bump))",
            fontWeight: 700,
            color: "#0f172a",
            lineHeight: 1.2,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {fullName || "Patient"}
        </div>
        {subtitle && (
          <div
            style={{
              fontSize: "calc(12px + var(--app-text-bump))",
              color: "#64748b",
              marginTop: 2,
            }}
          >
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Friendly empty-state shown in the editor area when no score has been
 * picked from the catalog yet.
 */
function PlaceholderEditor() {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
        padding: "60px 24px",
        background: "#fff",
        border: "1px dashed #e2e8f0",
        borderRadius: 12,
        color: "#64748b",
        textAlign: "center",
        minHeight: 280,
      }}
    >
      <Calculator size={36} style={{ color: "#94a3b8", opacity: 0.6 }} />
      <div style={{ fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 600, color: "#475569" }}>
        Choisissez un score dans le catalogue pour démarrer
      </div>
      <div style={{ fontSize: "calc(12.5px + var(--app-text-bump))", color: "#94a3b8" }}>
        Les valeurs disponibles dans le dossier seront pré-remplies automatiquement.
      </div>
    </div>
  );
}

/**
 * Inline toast pill rendered in the top-right corner. Auto-dismissed by
 * the parent through a `setTimeout` keyed on `toast.id`.
 */
function Toast({ toast }) {
  const isError = toast.kind === "error";
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "absolute",
        top: 8,
        right: 8,
        zIndex: 50,
        padding: "10px 14px",
        borderRadius: 10,
        fontSize: "calc(13px + var(--app-text-bump))",
        fontWeight: 600,
        boxShadow: "0 6px 20px rgba(15,23,42,.12)",
        border: `1px solid ${isError ? "#fecaca" : "#a7f3d0"}`,
        background: isError ? "#fee2e2" : "#d1fae5",
        color: isError ? "#991b1b" : "#065f46",
        maxWidth: 360,
        lineHeight: 1.35,
        wordBreak: "break-word",
      }}
    >
      {toast.message}
    </div>
  );
}

export default ScoresPanel;
