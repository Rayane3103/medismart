import React, { useState } from "react";
import { CheckCircle2, ArrowRight, ArrowLeft, Eye, EyeOff, AlertCircle, CalendarDays } from "lucide-react";
import { SPECIALITY_LIST, isSelectableSpeciality } from "./specialities/index.js";

const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";
const APP_LOGO_SRC = "/medismart-logo.png";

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

const STEPS = ["Compte", "Spécialité", "Vérification"];

function StepDot({ n, current }) {
  return (
    <div className={`sw-dot ${n < current ? "sw-dot--done" : n === current ? "sw-dot--active" : ""}`}>
      {n < current ? <CheckCircle2 size={12} /> : n + 1}
    </div>
  );
}

export default function InitialSetupWizard({ onSetupComplete }) {
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Step 1: Account
  const [account, setAccount] = useState({
    username: "",
    password: "",
    confirmPassword: "",
    doctorName: "",
  });

  // Step 2: Speciality
  const [speciality, setSpeciality] = useState("");
  const [hijamaEnabled, setHijamaEnabled] = useState(false);
  const [clinic, setClinic] = useState({
    clinicName: "",
    doctorEmail: "",
    doctorPhone: "",
  });

  const selectedSpec = SPECIALITY_LIST.find((s) => s.id === speciality);

  const validateStep1 = () => {
    setError("");
    if (!account.username || account.username.length < 3) {
      setError("Username must be at least 3 characters");
      return false;
    }
    if (!account.password || account.password.length < 6) {
      setError("Password must be at least 6 characters");
      return false;
    }
    if (account.password !== account.confirmPassword) {
      setError("Passwords don't match");
      return false;
    }
    if (!account.doctorName || account.doctorName.length < 2) {
      setError("Doctor name is required");
      return false;
    }
    return true;
  };

  const validateStep2 = () => {
    setError("");
    if (!speciality) {
      setError("Please select a speciality");
      return false;
    }
    return true;
  };

  const handleNext = () => {
    if (step === 0 && !validateStep1()) return;
    if (step === 1 && !validateStep2()) return;
    if (step < STEPS.length - 1) {
      setStep(step + 1);
    }
  };

  const handleComplete = async () => {
    setError("");
    setLoading(true);

    try {
      const response = await apiCall("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          username: account.username,
          password: account.password,
          doctor_name: account.doctorName,
          speciality,
          clinic_name: clinic.clinicName,
          doctor_email: clinic.doctorEmail,
          doctor_phone: clinic.doctorPhone,
          hijama_management_enabled: hijamaEnabled,
        }),
      });

      if (response.user && response.token) {
        // Store auth data
        localStorage.setItem("auth_token", response.token);
        localStorage.setItem("current_user", JSON.stringify(response.user));
        onSetupComplete(response);
      }
    } catch (e) {
      setError(e.message || "Registration failed");
      setLoading(false);
    }
  };

  return (
    <div className="sw-overlay">
      <div className="sw-modal">
        {/* Header */}
        <div className="sw-header">
          <div className="sw-header__logo">
            <img className="sw-header__logo-img" src={APP_LOGO_SRC} alt="MediSmart logo" />
          </div>
          <div>
            <h1 className="sw-header__title">Welcome to MediSmart</h1>
            <p className="sw-header__sub">Setup your medical cabinet in 3 simple steps</p>
          </div>
        </div>

        {/* Step bar */}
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

        {/* Error message */}
        {error && (
          <div className="sw-error-banner">
            <AlertCircle size={16} />
            {error}
          </div>
        )}

        {/* ── Step 0: Account ── */}
        {step === 0 && (
          <div className="sw-body">
            <h2 className="sw-section-title">Create Your Account</h2>
            <p className="sw-section-sub">Set up your login credentials and doctor profile</p>

            <div className="sw-form-grid">
              {/* Doctor Name */}
              <label className="sw-field">
                <span>Doctor Name *</span>
                <input
                  type="text"
                  placeholder="Dr. John Doe"
                  value={account.doctorName}
                  onChange={(e) => setAccount((a) => ({ ...a, doctorName: e.target.value }))}
                />
              </label>

              {/* Username */}
              <label className="sw-field">
                <span>Username *</span>
                <input
                  type="text"
                  placeholder="username"
                  value={account.username}
                  onChange={(e) => setAccount((a) => ({ ...a, username: e.target.value }))}
                />
              </label>

              {/* Password */}
              <label className="sw-field">
                <span>Password *</span>
                <div className="sw-password-input">
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={account.password}
                    onChange={(e) => setAccount((a) => ({ ...a, password: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="sw-password-toggle"
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>

              {/* Confirm Password */}
              <label className="sw-field">
                <span>Confirm Password *</span>
                <div className="sw-password-input">
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={account.confirmPassword}
                    onChange={(e) => setAccount((a) => ({ ...a, confirmPassword: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="sw-password-toggle"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  >
                    {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>
            </div>

            <div className="sw-actions">
              <button
                className="sw-btn sw-btn--primary"
                disabled={!account.username || !account.password || !account.doctorName}
                onClick={handleNext}
              >
                Continue <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}

        {/* ── Step 1: Speciality ── */}
        {step === 1 && (
          <div className="sw-body">
            <h2 className="sw-section-title">Select Your Speciality</h2>
            <p className="sw-section-sub">This adapts the interface, forms, and AI assistant to your practice</p>

            <div className="sw-spec-grid">
              {SPECIALITY_LIST.map((s) => {
                const enabled = isSelectableSpeciality(s.id);
                return (
                  <button
                    key={s.id}
                    className={`sw-spec-btn ${speciality === s.id ? "sw-spec-btn--active" : ""} ${!enabled ? "sw-spec-btn--disabled" : ""}`}
                    style={
                      speciality === s.id
                        ? { borderColor: s.color, background: `${s.color}15` }
                        : {}
                    }
                    disabled={!enabled}
                    title={!enabled ? "Bientot disponible" : ""}
                    onClick={() => setSpeciality(s.id)}
                  >
                    <span className="sw-spec-btn__icon">{s.icon}</span>
                    <span className="sw-spec-btn__label">{s.label}</span>
                    {speciality === s.id && (
                      <span className="sw-spec-btn__check" style={{ color: s.color }}>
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
                <strong>Activate Hijama Management</strong>
                <small>Miladi/Hijri calendar, recommended days, series and payments.</small>
              </span>
            </label>

            <div className="sw-section-title" style={{ marginTop: "2rem" }}>Clinic Information (Optional)</div>
            <div className="sw-form-grid">
              <label className="sw-field">
                <span>Clinic Name</span>
                <input
                  type="text"
                  placeholder="e.g., Central Medical Clinic"
                  value={clinic.clinicName}
                  onChange={(e) => setClinic((c) => ({ ...c, clinicName: e.target.value }))}
                />
              </label>

              <label className="sw-field">
                <span>Email</span>
                <input
                  type="email"
                  placeholder="clinic@example.com"
                  value={clinic.doctorEmail}
                  onChange={(e) => setClinic((c) => ({ ...c, doctorEmail: e.target.value }))}
                />
              </label>

              <label className="sw-field">
                <span>Phone</span>
                <input
                  type="tel"
                  placeholder="+1 (555) 123-4567"
                  value={clinic.doctorPhone}
                  onChange={(e) => setClinic((c) => ({ ...c, doctorPhone: e.target.value }))}
                />
              </label>
            </div>

            <div className="sw-actions">
              <button className="sw-btn sw-btn--ghost" onClick={() => setStep(0)}>
                <ArrowLeft size={14} /> Back
              </button>
              <button className="sw-btn sw-btn--primary" disabled={!speciality} onClick={handleNext}>
                Continue <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}

        {/* ── Step 2: Review ── */}
        {step === 2 && (
          <div className="sw-body">
            <h2 className="sw-section-title">Verify Your Information</h2>
            <p className="sw-section-sub">Please review your information before completing setup</p>

            <div className="sw-review-box">
              <div className="sw-review-row">
                <span className="sw-review-label">Doctor Name:</span>
                <span className="sw-review-value">{account.doctorName}</span>
              </div>
              <div className="sw-review-row">
                <span className="sw-review-label">Username:</span>
                <span className="sw-review-value">{account.username}</span>
              </div>
              <div className="sw-review-row">
                <span className="sw-review-label">Speciality:</span>
                <span className="sw-review-value">
                  <span style={{ marginRight: "8px" }}>{selectedSpec?.icon}</span>
                  {selectedSpec?.label}
                </span>
              </div>
              <div className="sw-review-row">
                <span className="sw-review-label">Hijama:</span>
                <span className="sw-review-value">{hijamaEnabled ? "Active" : "Inactive"}</span>
              </div>
              {clinic.clinicName && (
                <div className="sw-review-row">
                  <span className="sw-review-label">Clinic:</span>
                  <span className="sw-review-value">{clinic.clinicName}</span>
                </div>
              )}
              {clinic.doctorEmail && (
                <div className="sw-review-row">
                  <span className="sw-review-label">Email:</span>
                  <span className="sw-review-value">{clinic.doctorEmail}</span>
                </div>
              )}
              {clinic.doctorPhone && (
                <div className="sw-review-row">
                  <span className="sw-review-label">Phone:</span>
                  <span className="sw-review-value">{clinic.doctorPhone}</span>
                </div>
              )}
            </div>

            <div className="sw-actions">
              <button className="sw-btn sw-btn--ghost" onClick={() => setStep(1)}>
                <ArrowLeft size={14} /> Back
              </button>
              <button
                className="sw-btn sw-btn--primary"
                onClick={handleComplete}
                disabled={loading}
              >
                {loading ? "Setting up..." : "Complete Setup"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
