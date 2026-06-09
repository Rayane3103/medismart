import React, { useCallback, useEffect, useReducer, useState } from "react";
import { CheckCircle2, Database, FileText, Loader2, RefreshCw, ShieldCheck, Upload } from "lucide-react";
import { legacySqlApi } from "./api.js";
import { useFileValidator } from "./hooks/useFileValidator.js";
import { useImportPolling } from "./hooks/useImportPolling.js";
import { ACTIONS } from "./state/actions.js";
import { initialState, wizardReducer } from "./state/reducer.js";
import { UploadStep } from "./steps/UploadStep.jsx";
import { ScanReportStep } from "./steps/ScanReportStep.jsx";
import { CategorySelectionStep } from "./steps/CategorySelectionStep.jsx";
import { ConflictReviewStep } from "./steps/ConflictReviewStep.jsx";
import { ConfirmationStep } from "./steps/ConfirmationStep.jsx";
import { ProgressStep } from "./steps/ProgressStep.jsx";
import { SummaryStep } from "./steps/SummaryStep.jsx";

const STEP_LABELS = [
  "Source",
  "Connexion",
  "Tables",
  "Mapping",
  "Apercu/Doublons",
  "Import",
  "Rapport",
];

const STEP_INDEX = {
  upload: 0,
  scan: 2,
  selection: 3,
  conflicts: 4,
  confirm: 5,
  progress: 5,
  summary: 6,
};

function LegacyStepBar({ step }) {
  const current = STEP_INDEX[step] ?? 0;
  return (
    <div className="legacy-sql-stepbar">
      {STEP_LABELS.map((label, index) => {
        const done = index < current || step === "summary";
        const active = index === current && step !== "summary";
        return (
          <div
            key={label}
            className={`legacy-sql-step ${active ? "is-active" : ""} ${done ? "is-done" : ""}`}
          >
            <div className="legacy-sql-step__dot">
              {done ? <CheckCircle2 size={12} /> : index + 1}
            </div>
            <span>{label}</span>
          </div>
        );
      })}
    </div>
  );
}

function ActiveImportProgress({ activeImport }) {
  if (!activeImport) return null;
  const status = activeImport.status || {};
  const categories = Object.values(status.per_category || {});
  const total = categories.reduce((sum, c) => sum + Number(c.total_rows || 0), 0);
  const current = categories.reduce((sum, c) => sum + Number(c.current_row || 0), 0);
  const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((current / total) * 100))) : 0;

  return (
    <div className="legacy-sql-active-note">
      <div className="legacy-sql-active-note__head">
        <strong><Loader2 size={14} className="imp-spin" /> Import SQL en cours</strong>
        <span>{status.message || status.phase || "Import en cours..."}</span>
      </div>
      <div className="legacy-sql-active-note__bar">
        <div style={{ width: `${pct}%` }} />
      </div>
      <div className="legacy-sql-active-note__meta">
        <span>Session {activeImport.session_id}</span>
        <span>{total > 0 ? `${current}/${total} lignes - ${pct}%` : "Preparation..."}</span>
      </div>
    </div>
  );
}

export default function LegacySqlImportWizardPanel({ importLocked = false, activeImport = null, onImportActivityChange = null }) {
  const [state, dispatch] = useReducer(wizardReducer, initialState);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { validate } = useFileValidator();

  const isImportRunning =
    state.step === "progress" &&
    !["done", "rolled_back", "rollback_failed", "error", "failed"].includes(state.status?.status || "");

  useEffect(() => {
    if (!onImportActivityChange) return;
    onImportActivityChange(
      isImportRunning && state.sessionId
        ? {
            active: true,
            session_id: state.sessionId,
            job_id: state.jobId,
            status: state.status || { status: "running", phase: "running" },
          }
        : null
    );
  }, [isImportRunning, onImportActivityChange, state.jobId, state.sessionId, state.status]);

  useEffect(() => {
    return () => onImportActivityChange?.(null);
  }, [onImportActivityChange]);

  const onStatus = useCallback(async (status) => {
    dispatch({ type: ACTIONS.STATUS_OK, status });
    if (["done", "rolled_back", "rollback_failed", "error", "failed"].includes(status.status) && state.jobId) {
      const summary = await legacySqlApi
        .report(state.jobId)
        .catch(() => ({ status: status.status, per_category: status.per_category }));
      dispatch({ type: ACTIONS.SUMMARY_OK, summary });
    }
  }, [state.jobId]);

  useImportPolling(state.sessionId, state.step === "progress", onStatus);

  const reset = async () => {
    if (busy || isImportRunning || state.step === "progress") {
      const confirmed = window.confirm(
        isImportRunning
          ? "Un import est en cours. Voulez-vous annuler l'import et revenir au depart ?"
          : "Une operation est en cours. Voulez-vous l'annuler et revenir au depart ?"
      );
      if (!confirmed) return;
      if (isImportRunning && state.sessionId) {
        await legacySqlApi.cancel(state.sessionId).catch(() => {});
      }
    }
    dispatch({ type: ACTIONS.RESET });
    setFile(null);
    setError("");
  };

  const scan = async () => {
    if (importLocked || activeImport) {
      setError("Un import est deja en cours. Attendez la fin avant de lancer une autre operation.");
      return;
    }
    const validation = validate(file);
    if (validation) {
      setError(validation);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await legacySqlApi.scan(file);
      dispatch({ type: ACTIONS.SCAN_OK, sessionId: data.session_id, scanReport: data.scan_report });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const detect = async () => {
    setBusy(true);
    setError("");
    try {
      const conflicts = await legacySqlApi.detectConflicts(state.sessionId, state.selected);
      dispatch({ type: ACTIONS.CONFLICTS_OK, conflicts });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await legacySqlApi.start({
        session_id: state.sessionId,
        selected_categories: state.selected,
        conflict_resolutions: state.resolutions,
      });
      dispatch({ type: ACTIONS.START_OK, jobId: data.job_id });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="legacy-sql-page">
      <header className="legacy-sql-hero">
        <div className="legacy-sql-hero__icon"><Database size={22} /></div>
        <div className="legacy-sql-hero__copy">
          <h1>Import SQL GestionMedicale</h1>
          <p>
            Import guidé du dump SQL avec scan, choix des données, contrôle des doublons,
            import sécurisé et rapport final.
          </p>
          <div className="legacy-sql-hero__chips">
            <span><ShieldCheck size={13} /> Sauvegarde avant import</span>
            <span><FileText size={13} /> Patients, visites, RDV, examens, ordonnances, courriers</span>
          </div>
        </div>
        <button className="imp-btn imp-btn--ghost" disabled={busy} onClick={reset}>
          <RefreshCw size={13} /> Reinitialiser
        </button>
      </header>

      <LegacyStepBar step={state.step} />

      <ActiveImportProgress activeImport={activeImport} />

      <div className="legacy-sql-workspace">
        {state.step === "upload" && (
          <UploadStep
            file={file}
            setFile={setFile}
            error={error}
            busy={busy || importLocked}
            onScan={scan}
          />
        )}
        {state.step === "scan" && (
          <ScanReportStep
            report={state.scanReport}
            onBack={() => dispatch({ type: ACTIONS.SET_STEP, step: "upload" })}
            onNext={() => dispatch({ type: ACTIONS.SET_STEP, step: "selection" })}
          />
        )}
        {state.step === "selection" && (
          <CategorySelectionStep
            report={state.scanReport}
            selected={state.selected}
            busy={busy}
            onToggle={name => dispatch({ type: ACTIONS.TOGGLE, name })}
            onAll={() => dispatch({ type: ACTIONS.SELECT_ALL })}
            onNone={() => dispatch({ type: ACTIONS.CLEAR_ALL })}
            onBack={() => dispatch({ type: ACTIONS.SET_STEP, step: "scan" })}
            onNext={detect}
          />
        )}
        {state.step === "conflicts" && (
          <ConflictReviewStep
            conflicts={state.conflicts}
            onBack={() => dispatch({ type: ACTIONS.SET_STEP, step: "selection" })}
            onNext={() => dispatch({ type: ACTIONS.SET_STEP, step: "confirm" })}
          />
        )}
        {state.step === "confirm" && (
          <ConfirmationStep
            selected={state.selected}
            busy={busy}
            onBack={() => dispatch({ type: ACTIONS.SET_STEP, step: state.conflicts?.sample?.length ? "conflicts" : "selection" })}
            onStart={start}
          />
        )}
        {state.step === "progress" && (
          <ProgressStep status={state.status} onCancel={() => legacySqlApi.cancel(state.sessionId)} />
        )}
        {state.step === "summary" && (
          <SummaryStep summary={state.summary} onClose={reset} closeLabel="Nouvel import" />
        )}
        {error && state.step !== "upload" && <div className="imp-error legacy-sql-error">{error}</div>}
      </div>
    </section>
  );
}
