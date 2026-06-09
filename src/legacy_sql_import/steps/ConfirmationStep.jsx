import React from "react";
import { STRINGS } from "../strings.fr.js";

export function ConfirmationStep({ selected, busy, onStart, onBack }) {
  return (
    <div className="imp-card">
      <h2 className="imp-card__title">Confirmation</h2>
      <div className="imp-launch-summary">{selected.map(c => <div key={c}>{c}</div>)}</div>
      <div className="imp-safety-box">Une sauvegarde automatique sera creee avant l'import.</div>
      <div className="imp-actions">
        <button className="imp-btn imp-btn--ghost" disabled={busy} onClick={onBack}>Retour</button>
        <button className="imp-btn imp-btn--primary" disabled={busy} onClick={onStart}>{STRINGS.confirm}</button>
      </div>
    </div>
  );
}
