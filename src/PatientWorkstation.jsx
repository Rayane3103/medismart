// PatientWorkstation — MediSmart Pro strict layout
// Top: [Important à signaler | {État Civil ↔ Antécédents toggle} ]
// Middle: Dossier vertical bar [Ordonnances | Bilans | Courriers] + Tabs [Visite | État | Règlement]
// Bottom: Enregistrer | Actualiser | Date consultation
import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  ArrowDownUp,
  AlertTriangle, Save, RefreshCw, Calendar,
  Users, Stethoscope, CreditCard, Heart, FileText, Eye,
  User as UserIcon, Activity, Pill, FlaskConical, Send,
  X, Trash2,
} from "lucide-react";
import { api } from "./api.js";
import ClinicalTextareaSuggest from "./ClinicalTextareaSuggest.jsx";
import DeleteConfirmDialog from "./DeleteConfirmDialog.jsx";

function ageDetailed(value) {
  const text = String(value || "").slice(0, 10);
  if (!text) return { years: "", months: "" };
  const birth = new Date(text + "T00:00:00");
  if (Number.isNaN(birth.getTime())) return { years: "", months: "" };
  const today = new Date();
  let years = today.getFullYear() - birth.getFullYear();
  let months = today.getMonth() - birth.getMonth();
  if (today.getDate() < birth.getDate()) months -= 1;
  if (months < 0) { years -= 1; months += 12; }
  if (years < 0 || years > 130) return { years: "", months: "" };
  return { years: String(years), months: String(months) };
}

const EC_FREE_TEXT_SUGGESTIONS = {
  situation_familiale: ["Célibataire", "Marié(e)", "Divorcé(e)", "Veuf(ve)", "Séparé(e)", "Union libre"],
  tabagisme: ["Non", "Oui", "Passé", "Non fumeur", "Fumeur actif", "Ancien fumeur", "Occasionnel", "Sevrage en cours", "Tabagisme passif"],
};

function normalizeEcSuggestion(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function optionGhostSuffix(value, label) {
  const current = String(value || "");
  if (!current || !label) return "";
  const normalizedCurrent = normalizeEcSuggestion(current);
  const normalizedLabel = normalizeEcSuggestion(label);
  if (!normalizedCurrent || !normalizedLabel.startsWith(normalizedCurrent) || normalizedCurrent === normalizedLabel) return "";
  return String(label).slice(current.length);
}

/* ── EcField: compact label+input row ── */
function EcField({ label, value, onChange, type, readOnly, options }) {
  const controlClass = `patient-ws-ec-field__control${readOnly ? " is-readonly" : ""}`;
  return (
    <div className="patient-ws-ec-field">
      <span className="patient-ws-ec-field__label">{label}</span>
      {options ? (
        <select value={value || ""} onChange={e => onChange?.(e.target.value)} disabled={readOnly} className={controlClass}>
          <option value="">—</option>
          {options.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : (
        <input
          type={type || "text"}
          value={value || ""}
          readOnly={readOnly}
          onChange={e => onChange?.(e.target.value)}
          className={controlClass}
        />
      )}
    </div>
  );
}

function EcSuggestField({ label, value, onChange, readOnly, suggestions = [] }) {
  const inputRef = useRef(null);
  const text = String(value || "");
  const best = useMemo(() => {
    const q = normalizeEcSuggestion(text);
    if (!q) return null;
    return suggestions.find((item) => normalizeEcSuggestion(item).startsWith(q)) || null;
  }, [suggestions, text]);
  const ghostSuffix = best ? optionGhostSuffix(text, best) : "";
  const showGhost = !!ghostSuffix && !readOnly;

  function applyCompletion() {
    if (!showGhost || !best) return;
    onChange?.(best);
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(best.length, best.length);
    });
  }

  return (
    <div className="patient-ws-ec-field">
      <span className="patient-ws-ec-field__label">{label}</span>
      <div className="patient-ws-ec-suggest">
        <div className="patient-ws-ec-suggest__ghost" aria-hidden>
          <span style={{ color: "transparent" }}>{text}</span>
          {showGhost && <span>{ghostSuffix}</span>}
        </div>
        <input
          ref={inputRef}
          type="text"
          value={text}
          readOnly={readOnly}
          onChange={(e) => onChange?.(e.target.value)}
          onKeyDown={(e) => {
            if ((e.key === "Tab" || e.key === "ArrowRight") && showGhost) {
              e.preventDefault();
              applyCompletion();
            }
          }}
          className="patient-ws-ec-field__control patient-ws-ec-suggest__input"
          placeholder={suggestions[0] ? `Ex: ${suggestions[0]}` : ""}
          autoComplete="off"
        />
      </div>
    </div>
  );
}

/* ── AntField: labeled textarea for antecedents ── */
function AntField({ label, value, onChange, rows, accent }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <label style={{ fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: accent || "#475569", textTransform: "uppercase", letterSpacing: ".3px" }}>{label}</label>
      <textarea value={value || ""} onChange={e => onChange?.(e.target.value)} rows={rows || 3}
        placeholder={"Saisir " + label.toLowerCase() + "…"}
        style={{ width: "100%", resize: "vertical", border: "1px solid #dde3ef", borderRadius: 5, padding: "7px 10px", fontSize: "calc(12.5px + var(--app-text-bump))", fontFamily: "inherit", outline: "none", background: "#fff", color: "#0f172a", lineHeight: 1.55 }}
        onFocus={e => { e.target.style.borderColor = accent || "#2563eb"; }}
        onBlur={e => { e.target.style.borderColor = "#dde3ef"; }}
      />
    </div>
  );
}

function autosaveStatusLabel(status) {
  if (status === "saving") return "Enregistrement…";
  if (status === "saved") return "Enregistré";
  if (status === "error") return "Erreur";
  return "";
}

function PatientIdentityBar({ form, patient }) {
  const f = form || {};
  const p = patient || {};
  const hasIdentity = !!p.id || !!String(f.nom || f.prenom || "").trim();
  if (!hasIdentity) return null;

  const displayName = [f.prenom, f.nom].filter(Boolean).join(" ").trim() || "Nouveau dossier patient";
  const birthDate = String(f.date_naissance || "").slice(0, 10);
  const identityMeta = [
    f.code ? `ID ${f.code}` : p.id ? `Patient #${p.id}` : null,
    birthDate ? `Ne le ${birthDate}` : null,
    f.age ? `${f.age} ans` : null,
    f.sexe || null,
  ].filter(Boolean);

  return (
    <div className="patient-ws-identity" aria-label="Patient actuellement ouvert">
      <div className="patient-ws-identity__main">
        <span className="patient-ws-identity__icon" aria-hidden>
          <UserIcon size={18} />
        </span>
        <div className="patient-ws-identity__text">
          <span className="patient-ws-identity__label">Dossier patient</span>
          <strong className="patient-ws-identity__name">{displayName}</strong>
        </div>
      </div>
      {identityMeta.length > 0 && (
        <div className="patient-ws-identity__meta">
          {identityMeta.map((item) => (
            <span key={item} className="patient-ws-identity__chip">{item}</span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PatientWorkstation({
  patient, detail, patientForm, setPatientForm, saving,
  patientAutosaveStatus = "", visitAutosaveStatus = "",
  onSavePatient, onDeletePatient, onBackToDirectory,
  visit, setVisit, onSaveVisit, onDictate, onRefreshPatient, onNewPatient,
  uploadMode, specialityConfig, medications, appointments,
  onSaveAppointment, onSavePrescription, onUpload, onSaveDocumentNotes,
  onSaveCardioProfile, onSaveVitals, onSaveLabs, onSaveEcg,
  onSaveImaging, onSaveDiagnosis, onDeleteDiagnosis, onAutoFollowup,
  section, embeddedPanels, dossierPanels, initialDossierTab, onOpenSection,
  hijamaEnabled = false, hijamaPanel = null
}) {
  const validBottomTabs = ["visite", "etat", "reglement", ...(hijamaEnabled ? ["hijama"] : [])];
  const dossierSectionIds = ["ordonnances", "bilans", "courriers"];
  const [bottomTab, setBottomTab] = useState(validBottomTabs.includes(initialDossierTab) ? initialDossierTab : "visite");
  const [topTab, setTopTab] = useState("civil");       // "civil" | "antecedents"
  const [dossierModal, setDossierModal] = useState(null); // null | 'ordonnances' | 'bilans' | 'courriers'
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [importantSaving, setImportantSaving] = useState(false);
  const [importantMsg, setImportantMsg] = useState("");
  const [lastSavedImportant, setLastSavedImportant] = useState(patient?.notes_importantes || "");
  const [visitHistorySortOrder, setVisitHistorySortOrder] = useState("newest");
  const importantSavingRef = useRef(false);

  useEffect(() => {
    if (section && section !== "dossier") {
      setDossierModal(null);
      if (validBottomTabs.includes(initialDossierTab)) setBottomTab(initialDossierTab);
      return;
    }
    if (dossierSectionIds.includes(initialDossierTab) && !onOpenSection) {
      setDossierModal(initialDossierTab);
      setBottomTab("visite");
    } else {
      setBottomTab(validBottomTabs.includes(initialDossierTab) ? initialDossierTab : "visite");
    }
  }, [initialDossierTab, patient?.id, section]);

  const p = patient || {};
  const f = patientForm || {};
  const visits = (detail && detail.visits) || [];
  const sortedVisitHistory = useMemo(() => {
    const rows = Array.isArray(detail?.visits) ? detail.visits : [];
    return [...rows].sort((a, b) => {
      const aDate = String(a?.date_visite || a?.created_at || "");
      const bDate = String(b?.date_visite || b?.created_at || "");
      return visitHistorySortOrder === "oldest"
        ? aDate.localeCompare(bDate)
        : bDate.localeCompare(aDate);
    });
  }, [detail?.visits, visitHistorySortOrder]);
  const visitHistorySortLabel = visitHistorySortOrder === "oldest"
    ? "Ancien -> nouveau"
    : "Nouveau -> ancien";
  const currentImportant = String(f.notes_importantes || "");
  const importantDirty = !!patient?.id && currentImportant !== String(lastSavedImportant || "");
  const bottomAutosaveIsSaving = patientAutosaveStatus === "saving" || visitAutosaveStatus === "saving";
  const bottomAutosaveHasError = patientAutosaveStatus === "error" || visitAutosaveStatus === "error";
  const bottomAutosaveLabel = bottomAutosaveHasError
    ? "Erreur de sauvegarde"
    : bottomAutosaveIsSaving
      ? (bottomTab === "reglement" ? "" : "Enregistrement automatique…")
      : (patientAutosaveStatus || visitAutosaveStatus ? "Sauvegardé" : "");

  useEffect(() => {
    setLastSavedImportant(patient?.notes_importantes || "");
    setImportantMsg("");
    setConfirmDelete(false);
    setDeleting(false);
  }, [patient?.id, patient?.notes_importantes]);

  const patientName = [f.prenom, f.nom].filter(Boolean).join(" ") || "ce patient";

  async function handleDeletePatient() {
    if (!patient?.id || !onDeletePatient) return;
    setDeleting(true);
    try {
      await onDeletePatient(patient.id);
      setConfirmDelete(false);
    } catch (_) {
      // Parent sets error message
    } finally {
      setDeleting(false);
    }
  }

  const update = (key, val) => setPatientForm?.(prev => {
    if (key === "date_naissance") {
      const text = String(val || "").slice(0, 10);
      if (!text) return { ...prev, date_naissance: val };
      const birth = new Date(text + "T00:00:00");
      if (Number.isNaN(birth.getTime())) return { ...prev, date_naissance: val };
      const today = new Date();
      let age = today.getFullYear() - birth.getFullYear();
      const before = today.getMonth() < birth.getMonth() || (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate());
      if (before) age -= 1;
      return { ...prev, date_naissance: val, age: age >= 0 && age <= 130 ? String(age) : "" };
    }
    return { ...prev, [key]: val };
  });

  const updateVisit = (key, val) => setVisit?.(prev => ({ ...prev, [key]: val }));

  function openDossierSection(sectionId) {
    if (onOpenSection) {
      onOpenSection(sectionId);
      return;
    }
    setDossierModal(sectionId);
  }

  const saveImportantNote = async () => {
    if (!patient?.id || !onSavePatient || !importantDirty || importantSavingRef.current) return;
    importantSavingRef.current = true;
    setImportantSaving(true);
    setImportantMsg("");
    try {
      await onSavePatient();
      setLastSavedImportant(currentImportant);
      await onRefreshPatient?.();
      setImportantMsg("Sauvegarde");
      window.setTimeout(() => setImportantMsg(""), 1800);
    } catch (error) {
      setImportantMsg("Erreur");
    } finally {
      importantSavingRef.current = false;
      setImportantSaving(false);
    }
  };

  // Check if we should show an embedded panel from sidebar
  const embeddedSection = section && section !== "dossier" && embeddedPanels?.[section];
  if (embeddedSection) {
    const isDocumentSection = dossierSectionIds.includes(section);
    return (
      <div className="patient-ws patient-ws--embedded" style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden", background: "#eef2f8" }}>
        <PatientIdentityBar form={f} patient={patient} />
        <div className={`patient-ws-embedded-content${isDocumentSection ? " patient-ws-embedded-content--document" : ""}`} style={{ flex: 1, overflow: "auto", padding: isDocumentSection ? 0 : "16px 20px", background: "#f0f4f8" }}>
          {embeddedPanels[section]}
        </div>
      </div>
    );
  }

  const aged = ageDetailed(f.date_naissance);
  const isFemale = /fem|fém|^f$/i.test(f.sexe || "");
  const sexIcon = isFemale ? "♀" : "♂";
  const sexColor = isFemale ? "#ec4899" : "#3b82f6";

  // IMC calculation for État du Patient tab
  const calcIMC = (poids, taille) => {
    const w = parseFloat(poids);
    const h = parseFloat(taille);
    if (w > 0 && h > 0) return (w / Math.pow(h / 100, 2)).toFixed(1);
    return "";
  };

  return (
    <div className="patient-ws" style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden", background: "#eef2f8", fontFamily: "inherit", position: "relative" }}>
      <PatientIdentityBar form={f} patient={patient} />
      {confirmDelete && (
        <DeleteConfirmDialog
          name={patientName}
          onConfirm={handleDeletePatient}
          onCancel={() => !deleting && setConfirmDelete(false)}
        />
      )}

      {/* ═══════════ TOP ROW: Important | {État Civil ↔ Antécédents} ═══════════ */}
      <div className="patient-ws-top-row" style={{ display: "flex", flex: "1 1 0", minHeight: 0, maxHeight: "none" }}>

        {/* ── LEFT: Important à signaler ── */}
        <div className="patient-ws-important" style={{ width: 260, flexShrink: 0, background: "#fff", borderRight: "1px solid #dde3ef", display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 10px", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
            <AlertTriangle size={13} style={{ color: "#dc2626", flexShrink: 0 }} />
            <span style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", textTransform: "uppercase", letterSpacing: ".4px" }}>Important à signaler</span>
            {patient?.id && (importantDirty || importantMsg || patientAutosaveStatus) && (
              <span style={{ marginLeft: "auto", fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: patientAutosaveStatus === "error" ? "#dc2626" : "#64748b" }}>
                {importantSaving ? "Enregistrement…" : autosaveStatusLabel(patientAutosaveStatus) || (importantMsg || "")}
              </span>
            )}
          </div>
          <div style={{ flex: 1, padding: "10px 12px", overflow: "auto", fontSize: "calc(13px + var(--app-text-bump))", color: "#dc2626", fontWeight: 700, position: "relative" }}>
            <textarea
              value={f.notes_importantes || ""}
              onChange={e => update("notes_importantes", e.target.value)}
              onBlur={saveImportantNote}
              style={{ width: "100%", height: "100%", border: "none", resize: "none", outline: "none", fontSize: "calc(13px + var(--app-text-bump))", color: "#dc2626", fontWeight: 700, fontFamily: "inherit", background: "transparent" }}
              placeholder="Notes importantes, allergies..."
            />
            {patient?.id && (importantDirty || importantMsg) && (
              <div style={{
                position: "absolute", right: 8, bottom: 6, padding: "2px 7px", borderRadius: 999,
                fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700,
                color: importantMsg === "Erreur" ? "#991b1b" : importantDirty ? "#b45309" : "#047857",
                background: importantMsg === "Erreur" ? "#fee2e2" : importantDirty ? "#fffbeb" : "#ecfdf5",
                border: `1px solid ${importantMsg === "Erreur" ? "#fecaca" : importantDirty ? "#fde68a" : "#a7f3d0"}`,
              }}>
                {importantMsg || "Non sauvegarde"}
              </div>
            )}
          </div>
        </div>

        {/* ── CENTER: Toggle area {État Civil | Antécédents} ── */}
        <div className="patient-ws-top-main" style={{ flex: 1, background: "#fff", display: "flex", flexDirection: "column", overflow: "hidden" }}>

          {/* TWO TOGGLE BUTTONS — side by side, active = blue */}
          <div className="patient-ws-top-tabs" style={{ display: "flex", alignItems: "stretch", borderBottom: "1px solid #dde3ef", flexShrink: 0 }}>
            <button type="button" className="patient-ws-top-tab" onClick={() => setTopTab("civil")}
              style={{
                flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 7, padding: "10px 0", border: "none", cursor: "pointer", fontFamily: "inherit",
                background: topTab === "civil" ? "#eff6ff" : "#fff",
                borderBottom: topTab === "civil" ? "3px solid #1d4ed8" : "3px solid transparent",
                color: topTab === "civil" ? "#1d4ed8" : "#64748b",
                fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px",
              }}>
              <UserIcon size={14} /> État Civil
            </button>
            <button type="button" className="patient-ws-top-tab" onClick={() => setTopTab("antecedents")}
              style={{
                flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 7, padding: "10px 0", border: "none", cursor: "pointer", fontFamily: "inherit",
                background: topTab === "antecedents" ? "#eff6ff" : "#fff",
                borderBottom: topTab === "antecedents" ? "3px solid #1d4ed8" : "3px solid transparent",
                color: topTab === "antecedents" ? "#1d4ed8" : "#64748b",
                fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px",
              }}>
              <Stethoscope size={14} /> Antécédents
            </button>
          </div>

          {/* CONTENT: État Civil */}
          {topTab === "civil" && (
            <div className="patient-ws-civil-wrap" style={{ flex: 1, padding: "8px 14px", overflow: "auto" }}>
              <div className="patient-ws-civil-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "2px 16px" }}>
                {/* Col 1 */}
                <EcField label="ID :" value={f.code} onChange={v => update("code", v)} />
                <EcField label="D.D.N :" value={String(f.date_naissance || "").slice(0, 10)} type="date" onChange={v => update("date_naissance", v)} />
                <EcSuggestField label="Sit. familiale :" value={f.situation_familiale} suggestions={EC_FREE_TEXT_SUGGESTIONS.situation_familiale} onChange={v => update("situation_familiale", v)} />

                <EcField label="Nom :" value={f.nom} onChange={v => update("nom", v.toUpperCase())} />
                <div className="patient-ws-ec-field patient-ws-ec-field--compact">
                  <span className="patient-ws-ec-field__label">Âge :</span>
                  <input value={aged.years || f.age || ""} readOnly className="patient-ws-ec-field__control patient-ws-ec-field__control--xs is-readonly" style={{ textAlign: "center" }} />
                  <span className="patient-ws-ec-field__suffix">ans</span>
                  <input value={aged.months || ""} readOnly className="patient-ws-ec-field__control patient-ws-ec-field__control--xxs is-readonly" style={{ textAlign: "center" }} />
                  <span className="patient-ws-ec-field__suffix">mois</span>
                </div>
                <EcField label="Adresse :" value={f.adresse} onChange={v => update("adresse", v)} />

                <EcField label="Prénom :" value={f.prenom} onChange={v => update("prenom", v)} />
                <div className="patient-ws-ec-field patient-ws-ec-field--compact">
                  <span className="patient-ws-ec-field__label">Sexe :</span>
                  <span className="patient-ws-ec-field__sex-icon" style={{ color: sexColor }}>{sexIcon}</span>
                  <select value={f.sexe || ""} onChange={e => update("sexe", e.target.value)} className="patient-ws-ec-field__control">
                    <option value="">—</option>
                    <option value="Feminin">Féminin</option>
                    <option value="Masculin">Masculin</option>
                  </select>
                </div>
                <div />

                <EcField label="Téléphone :" value={f.telephone} onChange={v => update("telephone", v)} />
                <EcField label="Groupage :" value={f.groupe_sanguin} options={["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]} onChange={v => update("groupe_sanguin", v)} />
                <EcField label="Orienté par :" value={f.oriente_par} onChange={v => update("oriente_par", v)} />

                <EcField label="Profession :" value={f.profession} onChange={v => update("profession", v)} />
                <EcSuggestField label="Tabagisme :" value={f.tabagisme} suggestions={EC_FREE_TEXT_SUGGESTIONS.tabagisme} onChange={v => update("tabagisme", v)} />
              </div>
              {!patient?.id && (
                <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 6, background: "#eff6ff", color: "#1d4ed8", fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 600 }}>
                  Complétez l'état civil puis utilisez le bouton d'enregistrement en bas pour créer le patient.
                </div>
              )}
            </div>
          )}

          {/* CONTENT: Antécédents — column layout like visite médicale */}
          {topTab === "antecedents" && (
            <div className="patient-ws-antecedents-grid" style={{ flex: 1, display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8, padding: "3px 8px 8px", overflow: "hidden", minHeight: 0, background: "#f0f2f5" }}>
              {[
                { key: "antecedents", label: "Antécédents médicaux", accent: "#3b82f6" },
                { key: "antecedents_chirurgicaux", label: "Antécédents chirurgicaux", accent: "#06b6d4" },
                { key: "antecedents_familiaux", label: "Antécédents familiaux", accent: "#8b5cf6" },
                { key: "antecedents_gyneco", label: "Antécédents gynéco-obstétricaux", accent: "#ec4899" },
                { key: "autres_antecedents", label: "Autres antécédents", accent: "#64748b" },
              ].map((col) => (
                <div key={col.key} style={{ display: "flex", flexDirection: "column", overflow: "hidden", background: "#fff", border: "1px solid #cbd5e1", borderRadius: 8, borderLeft: `3px solid ${col.accent}`, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", borderBottom: "1px solid #e2e8f0", flexShrink: 0, background: "#f8fafc" }}>
                    <span style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", textTransform: "uppercase", letterSpacing: ".3px" }}>{col.label}</span>
                  </div>
                  <div style={{ flex: 1, overflow: "auto", display: "flex", flexDirection: "column", minHeight: 0 }}>
                    <ClinicalTextareaSuggest
                      value={f[col.key] || ""}
                      onChange={(val) => update(col.key, val)}
                      placeholder={"Saisir " + col.label.toLowerCase() + "…"}
                      accent={col.accent}
                      minHeight={80}
                      chipMode
                      style={{ height: "100%", flex: 1 }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          {bottomTab === "hijama" && (
            <div style={{ flex: 1, overflow: "hidden", background: "#f8fafc" }}>
              {hijamaPanel}
            </div>
          )}
        </div>
      </div>

      {/* ═══════════ MIDDLE AREA: Left vertical bar + Right tabs/content ═══════════ */}
      <div className="patient-ws-middle" style={{ display: "flex", flex: "1 1 0", minHeight: 0, overflow: "hidden" }}>

        {/* ── LEFT VERTICAL BAR: Dossier actions ── */}
        <div className="patient-ws-actionbar" style={{ width: 260, flexShrink: 0, background: "#f8fafc", borderRight: "1px solid #dde3ef", display: "flex", flexDirection: "column", gap: 8, padding: "12px 12px" }}>
          {[
            { id: "ordonnances", label: "Ordonnances", icon: Pill, color: "#2563eb", bg: "#eff6ff", hoverBg: "#dbeafe" },
            { id: "bilans",      label: "Bilans",      icon: FlaskConical, color: "#7c3aed", bg: "#f5f3ff", hoverBg: "#ede9fe" },
            { id: "courriers",   label: "Courriers",   icon: Send, color: "#d97706", bg: "#fffbeb", hoverBg: "#fef3c7" },
          ].map(b => (
            <button key={b.id} onClick={() => openDossierSection(b.id)}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, cursor: "pointer", fontFamily: "inherit",
                background: dossierModal === b.id ? b.bg : "#fff",
                color: dossierModal === b.id ? b.color : "#475569",
                fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".3px",
                boxShadow: dossierModal === b.id ? "0 4px 12px rgba(0,0,0,.08)" : "0 1px 3px rgba(0,0,0,.04)",
                borderLeft: dossierModal === b.id ? `4px solid ${b.color}` : "4px solid transparent",
                transition: "all 0.2s ease",
              }}
              onMouseEnter={e => {
                if (dossierModal !== b.id) {
                  e.target.style.background = b.hoverBg;
                  e.target.style.transform = "translateX(2px)";
                }
              }}
              onMouseLeave={e => {
                if (dossierModal !== b.id) {
                  e.target.style.background = "#fff";
                  e.target.style.transform = "translateX(0)";
                }
              }}>
              <b.icon size={16} />
              <span style={{ lineHeight: 1.3 }}>{b.label}</span>
            </button>
          ))}
        </div>

        {/* ── RIGHT: Tabs + Content ── */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>

          {/* TAB BAR: Visite Médicale | État du Patient | Règlement */}
          <div style={{ display: "flex", alignItems: "stretch", background: "#fff", borderBottom: "1px solid #dde3ef", flexShrink: 0, overflowX: "auto" }}>
            {[
              { id: "visite",    label: "VISITE MÉDICALE",  icon: Stethoscope, accent: "#1d4ed8", activeText: "#1d4ed8", activeBg: "#fff",     hoverBg: "#eff6ff" },
              { id: "etat",      label: "ÉTAT DU PATIENT",  icon: Heart,       accent: "#16a34a", activeText: "#15803d", activeBg: "#f0fdf4", hoverBg: "#f0fdf4" },
              { id: "reglement", label: "RÈGLEMENT",        icon: CreditCard,  accent: "#047857", activeText: "#065f46", activeBg: "#ecfdf5", hoverBg: "#ecfdf5" },
              ...(hijamaEnabled ? [{ id: "hijama", label: "HIJAMA", icon: Calendar, accent: "#0f766e", activeText: "#0f766e", activeBg: "#f0fdfa", hoverBg: "#f0fdfa" }] : []),
            ].map(t => {
              const isAct = bottomTab === t.id;
              return (
                <button key={t.id} onClick={() => setBottomTab(t.id)}
                  style={{ display: "flex", alignItems: "center", gap: 6, padding: "10px 18px", border: "none", whiteSpace: "nowrap",
                    background: isAct ? t.activeBg : "transparent",
                    borderBottom: `3px solid ${t.accent}`,
                    color: t.activeText,
                    fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 700, cursor: "pointer", textTransform: "uppercase", letterSpacing: ".3px", transition: "color .15s, background .15s" }}
                  onMouseEnter={e => { if (!isAct) { e.currentTarget.style.background = t.hoverBg; } }}
                  onMouseLeave={e => { if (!isAct) { e.currentTarget.style.background = "transparent"; } }}>
                  <t.icon size={13} /> {t.label}
                </button>
              );
            })}
          </div>

          {/* CONTENT AREA */}

          {/* ── VISITE MÉDICALE: 4 columns ── */}
          {bottomTab === "visite" && (
            <div className="patient-ws-visit-grid" style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 8, padding: 8, overflow: "hidden", minHeight: 0, background: "#f0f2f5" }}>
              {[
                { key: "motif", label: "Motif de visite", accent: "#3b82f6" },
                { key: "examens", label: "Examens", accent: "#10b981" },
                { key: "diagnostics", label: "Diagnostic", accent: "#f59e0b" },
                { key: "traitements", label: "Traitement", accent: "#6366f1" },
              ].map((col) => (
                <div key={col.key} style={{ display: "flex", flexDirection: "column", overflow: "hidden", background: "#fff", border: "1px solid #cbd5e1", borderRadius: 8, borderLeft: `3px solid ${col.accent}`, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", borderBottom: "1px solid #e2e8f0", flexShrink: 0, background: "#f8fafc" }}>
                    <span style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", textTransform: "uppercase", letterSpacing: ".4px" }}>{col.label}</span>
                  </div>
                  <div style={{ flex: 1, overflow: "auto" }}>
                    <textarea
                      value={visit?.[col.key] || ""}
                      onChange={e => updateVisit(col.key, e.target.value)}
                      placeholder={"Saisir " + col.label.toLowerCase() + "…"}
                      style={{ width: "100%", height: "100%", padding: "10px 12px", border: "none", resize: "none", outline: "none", background: "#fff", color: "#0f172a", fontSize: "calc(13px + var(--app-text-bump))", fontFamily: "inherit", lineHeight: 1.6, minHeight: 120 }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ── ÉTAT DU PATIENT: Vitals + Visit History ── */}
          {bottomTab === "etat" && (
            <div style={{ flex: 1, overflow: "auto", padding: "20px 24px", background: "#f8fafc" }}>
              {/* Current vitals */}
              <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: 18, marginBottom: 18 }}>
                <div style={{ fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#1d4ed8", textTransform: "uppercase", letterSpacing: ".4px", marginBottom: 10 }}>Constantes actuelles</div>
                <div className="patient-ws-vitals-grid" style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 8 }}>
                  {(() => {
                    const vp = parseFloat(visit?.poids); const vt = parseFloat(visit?.taille);
                    const imc = (vp > 0 && vt > 0) ? (vp / Math.pow(vt / 100, 2)).toFixed(1) : "";
                    const fields = [
                      { key: "poids",               label: "Poids (kg)",  ph: "kg",  isV: true },
                      { key: "taille",              label: "Taille (cm)",  ph: "cm",  isV: true },
                      { key: "_imc",                label: "IMC",         computed: imc },
                      { key: "tour_de_taille",      label: "Tour de taille (cm)", ph: "cm", isV: true },
                      { key: "tension",             label: "TAS / TAD",   ph: "ex: 120/80", isV: true },
                      { key: "frequence_cardiaque", label: "FC (bpm)",   ph: "bpm", isV: true },
                      { key: "glycemie",            label: "Glycémie",    ph: "g/L", isV: true },
                      { key: "hba1c",               label: "HbA1c",       ph: "%", isV: true },
                    ];
                    return fields.map(fl => (
                      <label key={fl.key} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <span style={{ fontSize: "calc(9.5px + var(--app-text-bump))", fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: ".3px" }}>{fl.label}</span>
                        {fl.computed !== undefined ? (
                          <div style={{ padding: "6px 8px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: parseFloat(fl.computed) >= 30 ? "#dc2626" : parseFloat(fl.computed) >= 25 ? "#d97706" : "#059669" }}>
                            {fl.computed || "—"}
                          </div>
                        ) : (
                          <input type="text"
                            value={fl.isPf ? (f[fl.key] || "") : (visit?.[fl.key] || "")}
                            placeholder={fl.ph}
                            onChange={e => fl.isV ? updateVisit(fl.key, e.target.value) : update(fl.key, e.target.value)}
                            style={{ padding: "6px 8px", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(12.5px + var(--app-text-bump))", fontFamily: "inherit", outline: "none", background: "#fff" }}
                            onFocus={e => { e.target.style.borderColor = "#2563eb"; }}
                            onBlur={e => { e.target.style.borderColor = "#e2e8f0"; }}
                          />
                        )}
                      </label>
                    ));
                  })()}
                </div>
              </div>

              {/* Visit history table */}
              <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "8px 14px", borderBottom: "1px solid #e2e8f0", background: "#fafbfc" }}>
                  <span style={{ fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#1d4ed8", textTransform: "uppercase", letterSpacing: ".4px" }}>
                    Historique des visites ({visits.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setVisitHistorySortOrder((order) => order === "oldest" ? "newest" : "oldest")}
                    title="Changer l'ordre des visites"
                    style={{
                      display: "inline-flex", alignItems: "center", gap: 6, flex: "0 0 auto",
                      padding: "5px 10px", border: "1px solid #bfdbfe", borderRadius: 999,
                      background: "#fff", color: "#1d4ed8", cursor: "pointer",
                      fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700,
                      whiteSpace: "nowrap",
                    }}
                  >
                    <ArrowDownUp size={13} />
                    Trier: {visitHistorySortLabel}
                  </button>
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "calc(12px + var(--app-text-bump))" }}>
                    <thead>
                      <tr style={{ background: "#f8fafc" }}>
                        {["Date", "Poids", "Taille", "IMC", "Tour taille", "TAS/TAD", "FC", "Glycémie", "HbA1c", "Diagnostic"].map(h => (
                          <th key={h} style={{ textAlign: "left", padding: "7px 10px", fontWeight: 600, color: "#64748b", whiteSpace: "nowrap", borderBottom: "1px solid #e2e8f0", fontSize: "calc(10.5px + var(--app-text-bump))", textTransform: "uppercase", letterSpacing: ".3px" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visits.length === 0 && (
                        <tr><td colSpan={10} style={{ padding: "20px 12px", textAlign: "center", color: "#94a3b8", fontStyle: "italic" }}>Aucune visite enregistrée</td></tr>
                      )}
                      {sortedVisitHistory.map(v => {
                        const vimc = calcIMC(v.poids, v.taille);
                        return (
                          <tr key={v.id} style={{ borderTop: "1px solid #f1f5f9" }}>
                            <td style={{ padding: "7px 10px", whiteSpace: "nowrap", fontWeight: 600 }}>{String(v.date_visite || "").slice(0, 10)}</td>
                            <td style={{ padding: "7px 10px" }}>{v.poids || "—"}</td>
                            <td style={{ padding: "7px 10px" }}>{v.taille || "—"}</td>
                            <td style={{ padding: "7px 10px", fontWeight: 600, color: parseFloat(vimc) >= 30 ? "#dc2626" : parseFloat(vimc) >= 25 ? "#d97706" : "#0f172a" }}>{vimc || "—"}</td>
                            <td style={{ padding: "7px 10px" }}>{v.tour_de_taille || "—"}</td>
                            <td style={{ padding: "7px 10px" }}>{v.tension || "—"}</td>
                            <td style={{ padding: "7px 10px" }}>{v.frequence_cardiaque || "—"}</td>
                            <td style={{ padding: "7px 10px" }}>{v.glycemie || "—"}</td>
                            <td style={{ padding: "7px 10px" }}>{v.hba1c || "—"}</td>
                            <td style={{ padding: "7px 10px", maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.diagnostics || "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ── RÈGLEMENT: Today's visit payment ── */}
          {bottomTab === "reglement" && (
            <div style={{ flex: 1, overflow: "auto", padding: "20px 24px", background: "#f8fafc" }}>
              {embeddedPanels?.reglement ? embeddedPanels.reglement : (
                <>
                  {/* Current consultation */}
                  <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: 14, marginBottom: 14 }}>
                    <div style={{ fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#1d4ed8", textTransform: "uppercase", letterSpacing: ".4px", marginBottom: 10 }}>Consultation du jour</div>
                    <div className="patient-ws-payment-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr", gap: 10 }}>
                      <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <span style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 600, color: "#64748b", textTransform: "uppercase" }}>Type consultation</span>
                        <input value={visit?.visit_type || visit?.motif || ""} readOnly
                          style={{ padding: "6px 8px", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(12px + var(--app-text-bump))", background: "#f8fafc" }} />
                      </label>
                      <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <span style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 600, color: "#64748b", textTransform: "uppercase" }}>Tarif (DA)</span>
                        <input type="number" value={visit?.visit_fee || ""} onChange={e => updateVisit("visit_fee", e.target.value)}
                          style={{ padding: "6px 8px", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(12px + var(--app-text-bump))", background: "#fff", outline: "none" }} />
                      </label>
                      <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <span style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 600, color: "#64748b", textTransform: "uppercase" }}>Payé (DA)</span>
                        <input type="number" value={visit?.fee_paid || ""} onChange={e => updateVisit("fee_paid", e.target.value)}
                          style={{ padding: "6px 8px", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(12px + var(--app-text-bump))", background: "#fff", outline: "none" }} />
                      </label>
                      <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <span style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 600, color: "#64748b", textTransform: "uppercase" }}>Reste</span>
                        <div style={{ padding: "6px 8px", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(12px + var(--app-text-bump))", background: "#f8fafc", fontWeight: 700, color: (parseFloat(visit?.visit_fee || 0) - parseFloat(visit?.fee_paid || 0)) > 0 ? "#dc2626" : "#059669" }}>
                          {Math.max(0, (parseFloat(visit?.visit_fee || 0) - parseFloat(visit?.fee_paid || 0))).toLocaleString("fr-FR")} DA
                        </div>
                      </label>
                      <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <span style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 600, color: "#64748b", textTransform: "uppercase" }}>Mode paiement</span>
                        <select value={visit?.mode_paiement || ""} onChange={e => updateVisit("mode_paiement", e.target.value)}
                          style={{ padding: "6px 8px", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(12px + var(--app-text-bump))", background: "#fff", outline: "none" }}>
                          <option value="">—</option>
                          {["Espèces", "Chèque", "Carte", "Virement", "Gratuit"].map(o => <option key={o} value={o}>{o}</option>)}
                        </select>
                      </label>
                    </div>
                  </div>

                  {/* Payment history table */}
                  <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, overflow: "hidden" }}>
                    <div style={{ padding: "8px 14px", fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#1d4ed8", textTransform: "uppercase", letterSpacing: ".4px", borderBottom: "1px solid #e2e8f0", background: "#fafbfc" }}>
                      Historique des règlements
                    </div>
                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "calc(12px + var(--app-text-bump))" }}>
                        <thead>
                          <tr style={{ background: "#f8fafc" }}>
                            {["Date", "Acte / Motif", "Montant", "Payé", "Reste", "Statut"].map(h => (
                              <th key={h} style={{ textAlign: "left", padding: "7px 10px", fontWeight: 600, color: "#64748b", borderBottom: "1px solid #e2e8f0", fontSize: "calc(10.5px + var(--app-text-bump))", textTransform: "uppercase", letterSpacing: ".3px" }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {visits.length === 0 && (
                            <tr><td colSpan={6} style={{ padding: "20px 12px", textAlign: "center", color: "#94a3b8", fontStyle: "italic" }}>Aucun règlement</td></tr>
                          )}
                          {visits.map(v => {
                            const honoraire = parseFloat(v.visit_fee || 0);
                            const paye = parseFloat(v.fee_paid || 0);
                            const reste = Math.max(0, honoraire - paye);
                            const isPaid = reste === 0 && honoraire > 0;
                            return (
                              <tr key={v.id} style={{ borderTop: "1px solid #f1f5f9" }}>
                                <td style={{ padding: "7px 10px", whiteSpace: "nowrap" }}>{String(v.date_visite || "").slice(0, 10)}</td>
                                <td style={{ padding: "7px 10px" }}>{v.motif || v.visit_type || "Consultation"}</td>
                                <td style={{ padding: "7px 10px", fontWeight: 600 }}>{honoraire > 0 ? honoraire.toLocaleString("fr-FR") + " DA" : "—"}</td>
                                <td style={{ padding: "7px 10px", color: "#059669", fontWeight: 600 }}>{paye > 0 ? paye.toLocaleString("fr-FR") + " DA" : "—"}</td>
                                <td style={{ padding: "7px 10px", color: reste > 0 ? "#dc2626" : "#64748b", fontWeight: reste > 0 ? 700 : 400 }}>{reste > 0 ? reste.toLocaleString("fr-FR") + " DA" : "0"}</td>
                                <td style={{ padding: "7px 10px" }}>
                                  <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 4, fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700,
                                    background: isPaid ? "#ecfdf5" : reste > 0 ? "#fef2f2" : "#f8fafc",
                                    color: isPaid ? "#059669" : reste > 0 ? "#dc2626" : "#94a3b8" }}>
                                    {isPaid ? "Payé" : reste > 0 ? "Impayé" : "—"}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {/* Totals */}
                    {visits.length > 0 && (() => {
                      const totalHon = visits.reduce((s, v) => s + parseFloat(v.visit_fee || 0), 0);
                      const totalPaye = visits.reduce((s, v) => s + parseFloat(v.fee_paid || 0), 0);
                      const totalReste = Math.max(0, totalHon - totalPaye);
                      return (
                        <div style={{ display: "flex", gap: 20, padding: "10px 14px", borderTop: "2px solid #e2e8f0", background: "#fafbfc", fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 700 }}>
                          <span>Total honoraires : <span style={{ color: "#0f172a" }}>{totalHon.toLocaleString("fr-FR")} DA</span></span>
                          <span>Total payé : <span style={{ color: "#059669" }}>{totalPaye.toLocaleString("fr-FR")} DA</span></span>
                          <span>Total impayé : <span style={{ color: totalReste > 0 ? "#dc2626" : "#64748b" }}>{totalReste.toLocaleString("fr-FR")} DA</span></span>
                        </div>
                      );
                    })()}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ═══════════ DOSSIER MODAL OVERLAY ═══════════ */}
      {dossierModal && (
        <div style={{ position: "absolute", inset: 0, zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(15,23,42,0.45)", backdropFilter: "blur(2px)" }}
          onClick={(e) => { if (e.target === e.currentTarget) setDossierModal(null); }}>
          <div style={{ width: "min(1100px, 96%)", height: "min(860px, 90%)", background: "#fff", borderRadius: 12, boxShadow: "0 20px 60px rgba(0,0,0,0.25)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            {/* Modal header */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 18px", borderBottom: "1px solid #e2e8f0", flexShrink: 0, background: "#f8fafc" }}>
              <span style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", color: "#0f172a" }}>
                {dossierModal === "ordonnances" ? "Ordonnances" : dossierModal === "bilans" ? "Bilans" : "Courriers"}
              </span>
              <button onClick={() => setDossierModal(null)} style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b", padding: 4, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <X size={18} />
              </button>
            </div>
            {/* Modal body */}
            <div style={{ flex: 1, overflow: "auto", padding: 0 }}>
              {dossierPanels?.[dossierModal] || <div style={{ padding: 24, color: "#94a3b8", textAlign: "center" }}>Chargement…</div>}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════ BOTTOM ACTION BAR ═══════════ */}
      <div className="patient-ws-bottom-bar">
        <div className="patient-ws-bottom-bar__actions">
          {!patient?.id && (
            <button type="button" className="patient-ws-bottom-bar__btn patient-ws-bottom-bar__btn--create" onClick={onSavePatient}>
              <Save size={14} /> Créer le patient
            </button>
          )}
          {patient?.id && bottomAutosaveLabel && (
            <span className={`patient-ws-bottom-bar__status${bottomAutosaveHasError ? " is-error" : ""}`}>
              {bottomAutosaveLabel}
            </span>
          )}
          <button type="button" className="patient-ws-bottom-bar__btn patient-ws-bottom-bar__btn--secondary" onClick={onRefreshPatient}>
            <RefreshCw size={14} /> Actualiser
          </button>
          {patient?.id && onDeletePatient && (
            <button
              type="button"
              className="patient-ws-bottom-bar__btn patient-ws-bottom-bar__btn--danger"
              disabled={deleting}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 size={14} /> Supprimer patient
            </button>
          )}
        </div>
        <div className="patient-ws-bottom-bar__date">
          <span className="patient-ws-bottom-bar__date-label">Date de consultation :</span>
          <input
            type="datetime-local"
            className="patient-ws-bottom-bar__date-input"
            value={String(visit?.date_visite || "").replace(" ", "T").slice(0, 16)}
            onChange={e => updateVisit("date_visite", e.target.value)}
          />
          <button type="button" className="patient-ws-bottom-bar__date-btn" aria-label="Calendrier">
            <Calendar size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
