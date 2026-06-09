import React from "react";
import { STRINGS } from "../strings.fr.js";

export function ConflictReviewStep({ conflicts, onNext, onBack }) {
  const sample = conflicts?.sample || [];
  return (
    <div className="imp-card">
      <h2 className="imp-card__title">{STRINGS.conflicts}</h2>
      {!sample.length && <div className="imp-info-box">{STRINGS.noConflict}</div>}
      {!!sample.length && (
        <div className="imp-preview-table-wrap">
          <table className="imp-preview-table">
            <thead><tr><th>Categorie</th><th>Identifiant legacy</th><th>Champs</th><th>Action</th></tr></thead>
            <tbody>{sample.slice(0, 500).map((c, i) => <tr key={i}><td>{c.category}</td><td>{c.legacy_id}</td><td>{JSON.stringify(c.colliding_fields)}</td><td><select defaultValue="ignore"><option value="ignore">{STRINGS.actions.ignore}</option><option value="merge">{STRINGS.actions.merge}</option><option value="overwrite">{STRINGS.actions.overwrite}</option><option value="duplicate">{STRINGS.actions.duplicate}</option></select></td></tr>)}</tbody>
          </table>
        </div>
      )}
      <div className="imp-actions">
        <button className="imp-btn imp-btn--ghost" onClick={onBack}>Retour</button>
        <button className="imp-btn imp-btn--primary" onClick={onNext}>Continuer</button>
      </div>
    </div>
  );
}
