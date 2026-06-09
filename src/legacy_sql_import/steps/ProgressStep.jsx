import React from "react";
import { STRINGS } from "../strings.fr.js";

export function ProgressStep({ status, onCancel }) {
  const cats = Object.values(status?.per_category || {});
  const total = cats.reduce((sum, c) => sum + Number(c.total_rows || 0), 0);
  const current = cats.reduce((sum, c) => sum + Number(c.current_row || 0), 0);
  const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((current / total) * 100))) : 0;
  return (
    <div className="imp-card">
      <h2 className="imp-card__title">Progression</h2>
      <div className="imp-info-box">{status?.message || "Import en cours..."}</div>
      <div className="legacy-sql-progress">
        <div className="legacy-sql-progress__meta">
          <strong>{status?.current_category ? `Categorie: ${status.current_category}` : "Preparation"}</strong>
          <span>{total > 0 ? `${current}/${total} lignes - ${pct}%` : "Analyse des lignes..."}</span>
        </div>
        <div className="legacy-sql-progress__bar">
          <div style={{ width: `${pct}%` }} />
        </div>
      </div>
      {cats.length ? (
        <div className="imp-preview-table-wrap">
          <table className="imp-preview-table">
            <thead><tr><th>Categorie</th><th>Avancement</th><th>Inserees</th><th>Mises a jour</th><th>Ignorees</th><th>Erreurs</th></tr></thead>
            <tbody>{cats.map(c => <tr key={c.name}><td>{c.name}</td><td>{c.current_row}/{c.total_rows} ({c.pct}%)</td><td>{c.inserted}</td><td>{c.updated}</td><td>{c.skipped}</td><td>{c.errors}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="imp-info-box">Preparation de la liste des categories...</div>
      )}
      <div className="imp-actions"><button className="imp-btn imp-btn--danger" disabled={status?.phase === "rolling_back"} onClick={onCancel}>{STRINGS.cancel}</button></div>
    </div>
  );
}
