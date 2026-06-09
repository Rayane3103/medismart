import React from "react";
import { Loader2 } from "lucide-react";
import { STRINGS } from "../strings.fr.js";

export function CategorySelectionStep({ report, selected, onToggle, onAll, onNone, onNext, onBack, busy = false }) {
  const categories = report?.categories || [];
  const disabled = !selected.length;
  return (
    <div className="imp-card">
      <h2 className="imp-card__title">Categories a importer</h2>
      <div className="imp-actions" style={{ justifyContent: "flex-start" }}>
        <button className="imp-btn imp-btn--ghost imp-btn--sm" onClick={onAll}>{STRINGS.selectAll}</button>
        <button className="imp-btn imp-btn--ghost imp-btn--sm" onClick={onNone}>{STRINGS.clearAll}</button>
      </div>
      {categories.map(c => {
        const isUnsupported = c.status === "Non supporte" || c.status === "Non supportÃ©";
        return (
          <label key={c.name} className="imp-checkbox" title={isUnsupported ? "Aucune table cible n'existe pour cette categorie" : ""}>
            <input type="checkbox" disabled={isUnsupported} checked={selected.includes(c.name)} onChange={() => onToggle(c.name)} />
            <div><strong>{c.name}</strong><span style={{ display: "block", fontSize: "calc(11px + var(--app-text-bump))" }}>{c.row_count} lignes - {c.status}</span></div>
          </label>
        );
      })}
      {disabled && <div className="imp-error">{STRINGS.errors.selection}</div>}
      <div className="imp-actions">
        <button className="imp-btn imp-btn--ghost" disabled={busy} onClick={onBack}>Retour</button>
        <button className="imp-btn imp-btn--primary" disabled={disabled || busy} onClick={onNext}>
          {busy ? <Loader2 size={14} className="imp-spin" /> : null} {busy ? "Verification..." : "Continuer"}
        </button>
      </div>
    </div>
  );
}
