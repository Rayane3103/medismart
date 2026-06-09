import React from "react";

export function ScanReportStep({ report, onNext, onBack }) {
  const categories = report?.categories || [];
  return (
    <div className="imp-card">
      <h2 className="imp-card__title">Rapport de scan</h2>
      <div className="imp-stats-row">
        <div className="imp-stat imp-stat--blue"><span>{report.total_rows}</span><small>Lignes</small></div>
        <div className="imp-stat imp-stat--teal"><span>{report.file_size_mb}</span><small>MB</small></div>
      </div>
      <div className="imp-preview-table-wrap">
        <table className="imp-preview-table">
          <thead><tr><th>Categorie</th><th>Sources</th><th>Cibles</th><th>Statut</th><th>Lignes</th></tr></thead>
          <tbody>{categories.map(c => <tr key={c.name}><td>{c.name}</td><td>{c.source_tables.join(", ")}</td><td>{c.target_tables.join(", ")}</td><td>{c.status}</td><td>{c.row_count}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="imp-actions">
        <button className="imp-btn imp-btn--ghost" onClick={onBack}>Retour</button>
        <button className="imp-btn imp-btn--primary" onClick={onNext}>Continuer</button>
      </div>
    </div>
  );
}
