import React from "react";
import { Download } from "lucide-react";

export function SummaryStep({ summary, onClose, closeLabel = "Fermer" }) {
  const cats = Object.values(summary?.per_category || {});
  const download = () => {
    const blob = new Blob([JSON.stringify(summary, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rapport_import_sql_${summary?.id || Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="imp-card">
      <h2 className="imp-card__title">Rapport final</h2>
      <div className="imp-info-box">Statut : {summary?.status}</div>
      <div className="imp-preview-table-wrap">
        <table className="imp-preview-table">
          <thead><tr><th>Categorie</th><th>Lus</th><th>Inseres</th><th>Mis a jour</th><th>Ignores</th><th>Erreurs</th></tr></thead>
          <tbody>{cats.map(c => <tr key={c.name}><td>{c.name}</td><td>{c.current_row}</td><td>{c.inserted}</td><td>{c.updated}</td><td>{c.skipped}</td><td>{c.errors}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="imp-actions">
        <button className="imp-btn imp-btn--ghost" onClick={download}><Download size={13} /> Telecharger le rapport</button>
        <button className="imp-btn imp-btn--primary" onClick={onClose}>{closeLabel}</button>
      </div>
    </div>
  );
}
