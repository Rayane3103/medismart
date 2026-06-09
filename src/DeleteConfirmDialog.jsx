import { AlertTriangle, Trash2 } from "lucide-react";

export default function DeleteConfirmDialog({ name, onConfirm, onCancel }) {
  return (
    <div className="delete-dialog-overlay" onClick={onCancel}>
      <div className="delete-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="delete-dialog__icon"><AlertTriangle size={28} /></div>
        <h3 className="delete-dialog__title">Supprimer ce patient ?</h3>
        <p className="delete-dialog__body">
          Le dossier patient de <strong>{name}</strong> sera définitivement supprimé avec toutes ses consultations, documents et ordonnances.
          <br /><span className="delete-dialog__warn">Cette action est irréversible.</span>
        </p>
        <div className="delete-dialog__actions">
          <button className="btn btn--secondary" type="button" onClick={onCancel}>Annuler</button>
          <button className="btn btn--danger" type="button" onClick={onConfirm}>
            <Trash2 size={14} /> Supprimer patient
          </button>
        </div>
      </div>
    </div>
  );
}
