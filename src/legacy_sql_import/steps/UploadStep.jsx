import React, { useRef } from "react";
import { Database, FileText, Loader2, Upload } from "lucide-react";
import { STRINGS } from "../strings.fr.js";

export function UploadStep({ file, setFile, error, busy, onScan }) {
  const inputRef = useRef(null);

  return (
    <div className="imp-card">
      <h2 className="imp-card__title"><Database size={18} /> {STRINGS.title}</h2>
      <div className="legacy-sql-upload">
        <div className="legacy-sql-upload__icon"><FileText size={30} /></div>
        <div className="legacy-sql-upload__body">
          <strong>Dump SQL GestionMedicale</strong>
          <span>Choisissez le fichier .sql exporte depuis l'ancien logiciel.</span>
        </div>
        <button
          type="button"
          className="imp-btn imp-btn--primary"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          <Upload size={14} /> Importer un dump SQL GestionMedicale
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".sql"
          onChange={e => setFile(e.target.files?.[0] || null)}
        />
      </div>
      {file && <div className="imp-info-box">{file.name} - {(file.size / 1048576).toFixed(2)} MB</div>}
      {error && <div className="imp-error">{error}</div>}
      <div className="imp-actions">
        <button className="imp-btn imp-btn--primary" disabled={!file || busy} onClick={onScan}>
          {busy ? <Loader2 size={14} className="imp-spin" /> : <Upload size={14} />} {STRINGS.scan}
        </button>
      </div>
    </div>
  );
}
