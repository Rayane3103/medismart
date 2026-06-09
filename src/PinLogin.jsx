import React, { useState, useEffect, useRef } from "react";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  HeartPulse,
  LockKeyhole,
  ShieldCheck,
  Stethoscope,
  X,
} from "lucide-react";
import { api } from "./api.js";

const APP_LOGO_SRC = "/medismart-logo.png";

function PinInput({ value, onChange, maxLength = 4, error, onComplete }) {
  const inputsRef = useRef([]);
  
  const handleKeyDown = (e, index) => {
    if (e.key === 'Backspace' && !value[index] && index > 0) {
      inputsRef.current[index - 1]?.focus();
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      inputsRef.current[index - 1]?.focus();
    }
    if (e.key === 'ArrowRight' && index < maxLength - 1) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  const handleInput = (e, index) => {
    const val = e.target.value;
    if (!/^\d*$/.test(val)) return; // Only allow digits
    
    const newPin = value.split('');
    newPin[index] = val.slice(-1); // Take only the last character
    const newPinStr = newPin.join('');
    onChange(newPinStr);
    
    // Auto-focus next input
    if (val && index < maxLength - 1) {
      inputsRef.current[index + 1]?.focus();
    }
    
    // Call onComplete when PIN is complete
    if (newPinStr.length === maxLength && onComplete) {
      onComplete(newPinStr);
    }
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData('text').slice(0, maxLength);
    if (!/^\d+$/.test(pastedData)) return;
    onChange(pastedData);
    if (pastedData.length === maxLength && onComplete) {
      onComplete(pastedData);
    }
  };

  const handleFocus = (e, index) => {
    e.target.select();
  };

  return (
    <div className={`pin-login-inputs ${error ? 'pin-login-inputs--error' : ''}`}>
      {Array(maxLength).fill(0).map((_, index) => (
        <input
          key={index}
          ref={(el) => inputsRef.current[index] = el}
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={1}
          className="pin-login-digit"
          value={value[index] || ''}
          onChange={(e) => handleInput(e, index)}
          onKeyDown={(e) => handleKeyDown(e, index)}
          onFocus={(e) => handleFocus(e, index)}
          onPaste={handlePaste}
        />
      ))}
    </div>
  );
}

export default function PinLoginGate({ onLogin }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [shake, setShake] = useState(false);

  const handlePinComplete = async (completedPin) => {
    setError("");
    setLoading(true);

    try {
      const result = await api.login({ pin: completedPin });
      if (result.token) {
        localStorage.setItem("auth_token", result.token);
      }
      if (result.user) {
        localStorage.setItem("current_user", JSON.stringify(result.user));
        localStorage.setItem("cardio-user", JSON.stringify(result.user));
      }
      onLogin(result.user);
    } catch (loginError) {
      setError(loginError.message);
      setShake(true);
      setTimeout(() => setShake(false), 500);
      setPin("");
      setLoading(false);
      // Focus first input after error
      setTimeout(() => {
        document.querySelector('.pin-login-digit')?.focus();
      }, 100);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && pin.length === 4) {
      handlePinComplete(pin);
    }
    if (e.key === 'Escape') {
      setPin("");
      setError("");
    }
  };

  useEffect(() => {
    // Auto-focus first input on mount
    document.querySelector('.pin-login-digit')?.focus();
  }, []);

  return (
    <main className="login-screen auth-screen">
      <section className="auth-brand-panel" aria-label="MediSmart">
        <div className="auth-brand-top">
          <img src={APP_LOGO_SRC} alt="MediSmart" className="auth-brand-logo" />
          <div>
            <strong>MediSmart Pro</strong>
            <span>The Doctor Edition</span>
          </div>
        </div>
        <div className="auth-brand-copy">
          <span className="auth-kicker">Cabinet medical connecte</span>
          <h1>Un espace calme pour travailler vite et bien.</h1>
          <p>Dossiers, rendez-vous, finances et outils medicaux dans une interface pensee pour le cabinet.</p>
        </div>
        <div className="auth-visual-card">
          <div className="auth-visual-header">
            <div>
              <span>Dossier patient</span>
              <strong>Consultation active</strong>
            </div>
            <HeartPulse size={22} />
          </div>
          <div className="auth-visual-grid">
            <div>
              <Activity size={16} />
              <span>Constantes</span>
              <strong>Stables</strong>
            </div>
            <div>
              <Stethoscope size={16} />
              <span>Visites</span>
              <strong>A jour</strong>
            </div>
            <div>
              <ShieldCheck size={16} />
              <span>Acces</span>
              <strong>Protege</strong>
            </div>
          </div>
        </div>
      </section>

      <section className={`login-panel pin-login-panel auth-access-card ${shake ? 'shake' : ''}`}>
        <div className="pin-login-logo">
          <div className="auth-icon-tile">
            <LockKeyhole size={28} />
          </div>
        </div>

        <div className="auth-card-heading">
          <span>Bienvenue</span>
          <h2 className="pin-login-title">Acces securise</h2>
          <p className="pin-login-subtitle">Saisissez votre code PIN pour ouvrir le cabinet.</p>
        </div>

        <div className="pin-login-security">
          <CheckCircle2 size={16} />
          <span>Session locale protegee</span>
        </div>

        <div className="pin-login-input-container">
          <PinInput
            value={pin}
            onChange={setPin}
            maxLength={4}
            error={error}
            onComplete={handlePinComplete}
          />
        </div>

        {error && (
          <div className="pin-login-error">
            <AlertCircle size={16} />
            <span>{error}</span>
            <button 
              className="pin-login-error-close"
              onClick={() => {
                setError("");
                setPin("");
              }}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {loading && (
          <div className="pin-login-loading">
            <div className="pin-login-spinner"></div>
            <span>Verification en cours...</span>
          </div>
        )}

        <button
          type="button"
          className="auth-submit-hint"
          disabled={pin.length !== 4 || loading}
          onClick={() => pin.length === 4 && handlePinComplete(pin)}
        >
          Entrer dans MediSmart <ArrowRight size={16} />
        </button>
      </section>
    </main>
  );
}
