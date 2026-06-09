import { useEffect } from "react";
import { legacySqlApi } from "../api.js";

export function useImportPolling(sessionId, active, onStatus) {
  useEffect(() => {
    if (!sessionId || !active) return undefined;
    let cancelled = false;
    let delay = 500;
    let timer = null;
    let failures = 0;
    const tick = async () => {
      try {
        const status = await legacySqlApi.status(sessionId);
        if (cancelled) return;
        failures = 0;
        onStatus(status);
        if (["done", "error", "rolled_back", "rollback_failed", "failed"].includes(status.status)) return;
      } catch (error) {
        if (cancelled) return;
        failures += 1;
        onStatus({
          session_id: sessionId,
          status: "running",
          phase: "polling_retry",
          message: failures > 1
            ? "Import toujours en cours, reconnexion au suivi de progression..."
            : "Import en cours, actualisation de la progression...",
          polling_error: error.message,
        });
      }
      delay = Math.min(1500, Math.round(delay * 1.5));
      timer = setTimeout(tick, delay);
    };
    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [sessionId, active, onStatus]);
}
