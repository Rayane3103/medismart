import React, { useCallback, useReducer, useState } from "react";
import { X } from "lucide-react";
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

export default function LegacySqlImportWizardModal({ open, onClose }) {
  const [state, dispatch] = useReducer(wizardReducer, initialState);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { validate } = useFileValidator();

  const onStatus = useCallback(async (status) => {
    dispatch({ type: ACTIONS.STATUS_OK, status });
    if (["done", "rolled_back", "rollback_failed", "error", "failed"].includes(status.status) && state.jobId) {
      const summary = await legacySqlApi.report(state.jobId).catch(() => ({ status: status.status, per_category: status.per_category }));
      dispatch({ type: ACTIONS.SUMMARY_OK, summary });
    }
  }, [state.jobId]);

  useImportPolling(state.sessionId, state.step === "progress", onStatus);

  if (!open) return null;

  const scan = async () => {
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

  const close = () => {
    dispatch({ type: ACTIONS.RESET });
    setFile(null);
    setError("");
    onClose?.();
  };

  const isImportRunning =
    state.step === "progress" &&
    !["done", "rolled_back", "rollback_failed", "error", "failed"].includes(state.status?.status || "");
  const shouldConfirmClose = busy || isImportRunning || state.step === "progress";

  const requestClose = async () => {
    if (shouldConfirmClose) {
      const confirmed = window.confirm(
        isImportRunning
          ? "Un import est en cours. Voulez-vous vraiment annuler l'import et fermer cette fenetre ?"
          : "Une operation est en cours. Voulez-vous vraiment l'annuler et fermer cette fenetre ?"
      );
      if (!confirmed) return;
      if (isImportRunning && state.sessionId) {
        try {
          await legacySqlApi.cancel(state.sessionId);
        } catch {
          // The window can still close; the status endpoint may already be gone.
        }
      }
    }
    close();
  };

  return (
    <div className="imp-history-overlay" onClick={requestClose}>
      <div className="imp-history-modal" style={{ width: "min(1080px, 96vw)", maxHeight: "92vh", overflow: "auto" }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
          <button className="imp-btn imp-btn--ghost imp-btn--sm" onClick={requestClose}><X size={13} /> Fermer</button>
        </div>
        {state.step === "upload" && <UploadStep file={file} setFile={setFile} error={error} busy={busy} onScan={scan} />}
        {state.step === "scan" && <ScanReportStep report={state.scanReport} onBack={() => dispatch({ type: ACTIONS.SET_STEP, step: "upload" })} onNext={() => dispatch({ type: ACTIONS.SET_STEP, step: "selection" })} />}
        {state.step === "selection" && <CategorySelectionStep report={state.scanReport} selected={state.selected} busy={busy} onToggle={name => dispatch({ type: ACTIONS.TOGGLE, name })} onAll={() => dispatch({ type: ACTIONS.SELECT_ALL })} onNone={() => dispatch({ type: ACTIONS.CLEAR_ALL })} onBack={() => dispatch({ type: ACTIONS.SET_STEP, step: "scan" })} onNext={detect} />}
        {state.step === "conflicts" && <ConflictReviewStep conflicts={state.conflicts} onBack={() => dispatch({ type: ACTIONS.SET_STEP, step: "selection" })} onNext={() => dispatch({ type: ACTIONS.SET_STEP, step: "confirm" })} />}
        {state.step === "confirm" && <ConfirmationStep selected={state.selected} busy={busy} onBack={() => dispatch({ type: ACTIONS.SET_STEP, step: state.conflicts?.sample?.length ? "conflicts" : "selection" })} onStart={start} />}
        {state.step === "progress" && <ProgressStep status={state.status} onCancel={() => legacySqlApi.cancel(state.sessionId)} />}
        {state.step === "summary" && <SummaryStep summary={state.summary} onClose={requestClose} />}
        {error && state.step !== "upload" && <div className="imp-error" style={{ marginTop: 12 }}>{error}</div>}
      </div>
    </div>
  );
}
