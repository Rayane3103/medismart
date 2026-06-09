import React, { useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  HeartPulse,
  ImagePlus,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserRound,
} from "lucide-react";
import { SPECIALITY_LIST, isSelectableSpeciality } from "./specialities/index.js";

const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const APP_LOGO_SRC = "/medismart-logo.png";
const STEPS = ["Compte", "Specialite", "Verification"];

async function apiCall(path, opts = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: opts.body && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : {},
    ...opts,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => res.statusText);
    let detail = res.statusText;
    try {
      const j = JSON.parse(txt);
      detail = j.detail || j.message || txt;
    } catch (_) {
      detail = txt || res.statusText;
    }
    throw new Error(detail);
  }
  return res.json();
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result || "");
    reader.onerror = () => reject(reader.error || new Error("Logo upload failed"));
    reader.readAsDataURL(file);
  });
}

function StepDot({ n, current }) {
  return (
    <div className={`sw-dot ${n < current ? "sw-dot--done" : n === current ? "sw-dot--active" : ""}`}>
      {n < current ? <CheckCircle2 size={12} /> : n + 1}
    </div>
  );
}

function PinInput({ value, onChange, maxLength = 4, label, error }) {
  const [focused, setFocused] = useState(false);

  const handleKeyDown = (e) => {
    if (e.key === "Backspace" && !value && e.target.previousSibling) {
      e.target.previousSibling.focus();
    }
  };

  const handleInput = (e, index) => {
    const val = e.target.value;
    if (!/^\d*$/.test(val)) return;

    const newPin = value.split("");
    newPin[index] = val.slice(-1);
    onChange(newPin.join(""));

    if (val && index < maxLength - 1) {
      e.target.nextSibling?.focus();
    }
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData("text").slice(0, maxLength);
    if (!/^\d+$/.test(pastedData)) return;
    onChange(pastedData.padEnd(maxLength, " ").slice(0, maxLength));
  };

  return (
    <div className="pin-input-container">
      {label && <label className="pin-label">{label}</label>}
      <div className={`pin-inputs ${focused ? "pin-inputs--focused" : ""} ${error ? "pin-inputs--error" : ""}`}>
        {Array(maxLength).fill(0).map((_, index) => (
          <input
            key={index}
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={1}
            className="pin-digit"
            value={value[index] || ""}
            onChange={(e) => handleInput(e, index)}
            onKeyDown={handleKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onPaste={handlePaste}
          />
        ))}
      </div>
      {error && <div className="pin-error">{error}</div>}
    </div>
  );
}

export default function PinRegistration({ onSetupComplete }) {
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [account, setAccount] = useState({
    doctorName: "",
    doctorAddress: "",
    doctorPhone: "",
    doctorEmail: "",
    pin: "",
    confirmPin: "",
  });
  const [logo, setLogo] = useState({ name: "", dataUrl: "" });
  const [speciality, setSpeciality] = useState("");
  const [hijamaEnabled, setHijamaEnabled] = useState(false);
  const [clinic, setClinic] = useState({ clinicName: "" });

  const selectedSpec = SPECIALITY_LIST.find((s) => s.id === speciality);

  const validateStep1 = () => {
    setError("");
    if (!account.doctorName || account.doctorName.length < 2) {
      setError("Le nom du medecin est requis");
      return false;
    }
    if (!account.doctorAddress || account.doctorAddress.trim().length < 3) {
      setError("L'adresse du cabinet est requise");
      return false;
    }
    if (!account.doctorPhone || account.doctorPhone.trim().length < 6) {
      setError("Le telephone est requis");
      return false;
    }
    if (!account.doctorEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account.doctorEmail.trim())) {
      setError("Un email valide est requis");
      return false;
    }
    if (!account.pin || account.pin.length !== 4) {
      setError("Le PIN doit contenir exactement 4 chiffres");
      return false;
    }
    if (!/^\d+$/.test(account.pin)) {
      setError("Le PIN doit contenir uniquement des chiffres");
      return false;
    }
    if (account.pin !== account.confirmPin) {
      setError("Les PIN ne correspondent pas");
      return false;
    }
    return true;
  };

  const validateStep2 = () => {
    setError("");
    if (!speciality) {
      setError("Veuillez choisir une specialite");
      return false;
    }
    return true;
  };

  const handleNext = () => {
    if (step === 0 && !validateStep1()) return;
    if (step === 1 && !validateStep2()) return;
    if (step < STEPS.length - 1) setStep(step + 1);
  };

  const handleBack = () => {
    if (step > 0) setStep(step - 1);
  };

  const handleLogoChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) {
      setLogo({ name: "", dataUrl: "" });
      return;
    }
    if (!file.type.startsWith("image/")) {
      setError("Le logo doit etre une image");
      return;
    }
    if (file.size > 1024 * 1024) {
      setError("Le logo doit faire moins de 1 Mo");
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setLogo({ name: file.name, dataUrl });
    } catch (e) {
      setError(e.message || "Echec de l'import du logo");
    }
  };

  const handleComplete = async () => {
    setError("");
    setLoading(true);

    try {
      const response = await apiCall("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          pin: account.pin,
          confirm_pin: account.confirmPin,
          doctor_name: account.doctorName,
          speciality,
          clinic_name: clinic.clinicName,
          doctor_email: account.doctorEmail,
          doctor_phone: account.doctorPhone,
          doctor_address: account.doctorAddress,
          doctor_logo_b64: logo.dataUrl,
          hijama_management_enabled: hijamaEnabled,
        }),
      });

      if (response.user && response.token) onSetupComplete(response);
    } catch (e) {
      setError(e.message || "Echec de l'inscription");
      setLoading(false);
    }
  };

  const canContinueAccount =
    account.doctorName &&
    account.doctorAddress &&
    account.doctorPhone &&
    account.doctorEmail &&
    account.pin.length === 4 &&
    account.confirmPin.length === 4;

  return (
    <main className="sw-overlay auth-setup-screen">
      <section className="auth-brand-panel auth-setup-brand" aria-label="MediSmart">
        <div className="auth-brand-top">
          <img src={APP_LOGO_SRC} alt="MediSmart" className="auth-brand-logo" />
          <div>
            <strong>MediSmart Pro</strong>
            <span>The Doctor Edition</span>
          </div>
        </div>
        <div className="auth-brand-copy">
          <span className="auth-kicker">Premier demarrage</span>
          <h1>Configurez votre cabinet avec une base propre.</h1>
          <p>Profil medecin, specialite et acces PIN sont regroupes dans une installation rapide.</p>
        </div>
        <div className="auth-visual-card">
          <div className="auth-visual-header">
            <div>
              <span>Cabinet medical</span>
              <strong>{clinic.clinicName || account.doctorName || "Nouveau profil"}</strong>
            </div>
            <ClipboardCheck size={22} />
          </div>
          <div className="auth-visual-grid">
            <div>
              <UserRound size={16} />
              <span>Profil</span>
              <strong>{account.doctorName ? "Pret" : "A saisir"}</strong>
            </div>
            <div>
              <HeartPulse size={16} />
              <span>Specialite</span>
              <strong>{selectedSpec?.label || "A choisir"}</strong>
            </div>
            <div>
              <ShieldCheck size={16} />
              <span>PIN</span>
              <strong>{account.pin.length === 4 && account.pin === account.confirmPin ? "Valide" : "En cours"}</strong>
            </div>
          </div>
        </div>
      </section>

      <section className="sw-modal auth-setup-card">
        <div className="sw-header">
          <div className="sw-header__logo">
            <Sparkles size={24} />
          </div>
          <div>
            <h1 className="sw-header__title">Creation du cabinet</h1>
            <p className="sw-header__sub">MediSmart adapte l'espace de travail a votre pratique.</p>
          </div>
        </div>

        <div className="sw-stepbar">
          {STEPS.map((s, i) => (
            <React.Fragment key={s}>
              <div className="sw-step">
                <StepDot n={i} current={step} />
                <span
                  className={`sw-step__label ${
                    i === step ? "sw-step__label--active" : i < step ? "sw-step__label--done" : ""
                  }`}
                >
                  {s}
                </span>
              </div>
              {i < STEPS.length - 1 && <div className="sw-step__line" />}
            </React.Fragment>
          ))}
        </div>

        {error && (
          <div className="sw-error-banner">
            <AlertCircle size={16} />
            {error}
          </div>
        )}

        {step === 0 && (
          <div className="sw-body">
            <h2 className="sw-section-title">Informations du medecin</h2>
            <p className="sw-section-sub">Ces donnees alimentent les documents et l'en-tete du cabinet.</p>

            <div className="sw-form-grid">
              <label className="sw-field">
                <span><UserRound size={13} /> Nom complet *</span>
                <input
                  type="text"
                  placeholder="Dr. Nom Prenom"
                  value={account.doctorName}
                  onChange={(e) => setAccount((a) => ({ ...a, doctorName: e.target.value }))}
                />
              </label>
              <label className="sw-field">
                <span><Mail size={13} /> Email *</span>
                <input
                  type="email"
                  placeholder="cabinet@example.com"
                  value={account.doctorEmail}
                  onChange={(e) => setAccount((a) => ({ ...a, doctorEmail: e.target.value }))}
                />
              </label>
              <label className="sw-field">
                <span><Phone size={13} /> Telephone *</span>
                <input
                  type="tel"
                  placeholder="+213 555 000 000"
                  value={account.doctorPhone}
                  onChange={(e) => setAccount((a) => ({ ...a, doctorPhone: e.target.value }))}
                />
              </label>
              <label className="sw-field">
                <span><MapPin size={13} /> Adresse *</span>
                <input
                  type="text"
                  placeholder="Adresse du cabinet"
                  value={account.doctorAddress}
                  onChange={(e) => setAccount((a) => ({ ...a, doctorAddress: e.target.value }))}
                />
              </label>
              <label className="sw-field">
                <span><Building2 size={13} /> Cabinet</span>
                <input
                  type="text"
                  placeholder="Nom du cabinet"
                  value={clinic.clinicName}
                  onChange={(e) => setClinic((c) => ({ ...c, clinicName: e.target.value }))}
                />
              </label>
              <label className="sw-field sw-file-field">
                <span><ImagePlus size={13} /> Logo</span>
                <input type="file" accept="image/*" onChange={handleLogoChange} />
              </label>
            </div>

            {logo.dataUrl && (
              <div className="sw-logo-row">
                <div className="sw-logo-upload">
                  <img src={logo.dataUrl} alt="Apercu du logo" className="sw-logo-preview" />
                  <span>{logo.name || "Logo selectionne"}</span>
                </div>
              </div>
            )}

            <div className="pin-setup-container">
              <div className="pin-security-badge">
                <ShieldCheck size={18} />
                <span>Code PIN a 4 chiffres</span>
              </div>
              <div className="pin-setup-grid">
                <PinInput
                  label="PIN"
                  value={account.pin}
                  onChange={(value) => setAccount((a) => ({ ...a, pin: value }))}
                  maxLength={4}
                  error={error && (!account.pin || account.pin.length !== 4) ? error : ""}
                />
                <PinInput
                  label="Confirmation"
                  value={account.confirmPin}
                  onChange={(value) => setAccount((a) => ({ ...a, confirmPin: value }))}
                  maxLength={4}
                  error={error && account.pin && account.pin !== account.confirmPin ? "Les PIN ne correspondent pas" : ""}
                />
              </div>
            </div>

            <div className="sw-actions">
              <button className="sw-btn sw-btn--primary" disabled={!canContinueAccount} onClick={handleNext}>
                Continuer <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="sw-body">
            <h2 className="sw-section-title">Specialite du cabinet</h2>
            <p className="sw-section-sub">La navigation et les dossiers patients seront ajustes automatiquement.</p>

            <div className="sw-spec-grid sw-spec-grid--compact">
              {SPECIALITY_LIST.map((spec) => {
                const enabled = isSelectableSpeciality(spec.id);
                return (
                  <button
                    key={spec.id}
                    className={`sw-spec-btn ${speciality === spec.id ? "sw-spec-btn--active" : ""} ${!enabled ? "sw-spec-btn--disabled" : ""}`}
                    disabled={!enabled}
                    title={!enabled ? "Bientot disponible" : ""}
                    onClick={() => setSpeciality(spec.id)}
                    style={{ "--spec-color": spec.color }}
                  >
                    <span className="sw-spec-btn__icon">{spec.icon}</span>
                    <span className="sw-spec-btn__label">{spec.label}</span>
                    {!enabled && <span className="sw-spec-btn__soon">Bientot</span>}
                    {speciality === spec.id && (
                      <span className="sw-spec-btn__check">
                        <CheckCircle2 size={14} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <label className={`sw-hijama-option ${hijamaEnabled ? "sw-hijama-option--active" : ""}`}>
              <input
                type="checkbox"
                checked={hijamaEnabled}
                onChange={(e) => setHijamaEnabled(e.target.checked)}
              />
              <span className="sw-hijama-option__icon"><CalendarDays size={18} /></span>
              <span>
                <strong>Activer Hijama Management</strong>
                <small>Calendrier Miladi/Hijri, jours recommandes, series et reglements.</small>
              </span>
            </label>

            <div className="sw-actions">
              <button className="sw-btn sw-btn--ghost" onClick={handleBack}>
                <ArrowLeft size={14} /> Retour
              </button>
              <button className="sw-btn sw-btn--primary" disabled={!speciality} onClick={handleNext}>
                Continuer <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="sw-body">
            <h2 className="sw-section-title">Verification finale</h2>
            <p className="sw-section-sub">Controlez les informations avant d'ouvrir MediSmart.</p>

            <div className="sw-review-box">
              <div className="sw-review-row">
                <span className="sw-review-label">Medecin</span>
                <span className="sw-review-value">{account.doctorName}</span>
              </div>
              <div className="sw-review-row">
                <span className="sw-review-label">Adresse</span>
                <span className="sw-review-value">{account.doctorAddress}</span>
              </div>
              <div className="sw-review-row">
                <span className="sw-review-label">Telephone</span>
                <span className="sw-review-value">{account.doctorPhone}</span>
              </div>
              <div className="sw-review-row">
                <span className="sw-review-label">Email</span>
                <span className="sw-review-value">{account.doctorEmail}</span>
              </div>
              <div className="sw-review-row">
                <span className="sw-review-label">PIN</span>
                <span className="sw-review-value">****</span>
              </div>
              <div className="sw-review-row">
                <span className="sw-review-label">Specialite</span>
                <span className="sw-review-value">
                  {selectedSpec?.icon} {selectedSpec?.label}
                </span>
              </div>
              <div className="sw-review-row">
                <span className="sw-review-label">Hijama</span>
                <span className="sw-review-value">{hijamaEnabled ? "Active" : "Non active"}</span>
              </div>
              {clinic.clinicName && (
                <div className="sw-review-row">
                  <span className="sw-review-label">Cabinet</span>
                  <span className="sw-review-value">{clinic.clinicName}</span>
                </div>
              )}
              {logo.dataUrl && (
                <div className="sw-review-row">
                  <span className="sw-review-label">Logo</span>
                  <span className="sw-review-value">{logo.name || "Selectionne"}</span>
                </div>
              )}
            </div>

            <div className="sw-actions">
              <button className="sw-btn sw-btn--ghost" onClick={handleBack} disabled={loading}>
                <ArrowLeft size={14} /> Retour
              </button>
              <button className="sw-btn sw-btn--primary" onClick={handleComplete} disabled={loading}>
                {loading ? "Creation..." : "Ouvrir le cabinet"} <CheckCircle2 size={14} />
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
