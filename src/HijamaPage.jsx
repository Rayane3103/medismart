import React, { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Edit3,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  UserRound,
  WalletCards,
  X,
} from "lucide-react";
import { api } from "./api.js";

const todayIso = () => new Date().toISOString().slice(0, 10);
const toDate = (iso) => new Date(`${String(iso || "").slice(0, 10)}T00:00:00`);
const dateTimeLocal = (value) => String(value || "").replace(" ", "T").slice(0, 16);
const money = (value) => `${Number(value || 0).toLocaleString("fr-DZ")} DA`;

function addMonths(date, delta) {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

function patientName(row) {
  return [row?.nom, row?.prenom].filter(Boolean).join(" ") || "Patient";
}

function defaultForm(selectedDate, selectedPatient, scheduleMode = "single") {
  return {
    patient_id: selectedPatient?.id ? String(selectedPatient.id) : "",
    scheduled_at: `${selectedDate || todayIso()}T09:00`,
    status: "scheduled",
    notes: "",
    visit_fee: "",
    fee_paid: "",
    mode_paiement: "",
    schedule_mode: scheduleMode,
    start_date: selectedDate || todayIso(),
    preferred_time: "09:00",
    series_count: 3,
    series_months: 3,
  };
}

const statusLabels = {
  scheduled: "Programme",
  done: "Realise",
  cancelled: "Annule",
};

const statusTones = {
  scheduled: "blue",
  done: "green",
  cancelled: "red",
};

export default function HijamaPage({ patients = [], selectedPatient = null, onOpenPatient }) {
  const [cursor, setCursor] = useState(() => new Date());
  const [calendarMode, setCalendarMode] = useState("miladi");
  const [calendar, setCalendar] = useState(null);
  const [loadingCalendar, setLoadingCalendar] = useState(false);
  const [selectedDate, setSelectedDate] = useState(todayIso());
  const [appointments, setAppointments] = useState([]);
  const [loadingDay, setLoadingDay] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(defaultForm(todayIso(), selectedPatient));
  const [patientQuery, setPatientQuery] = useState("");
  const [error, setError] = useState("");

  const year = cursor.getFullYear();
  const month = cursor.getMonth() + 1;
  const days = calendar?.days || [];
  const selectedDay = days.find((day) => day.date === selectedDate);

  const monthLabel = cursor.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  const monthAppointments = days.reduce((sum, day) => sum + Number(day.appointment_count || 0), 0);
  const recommendedDays = days.filter((day) => day.is_recommended).length;
  const selectedDayCount = selectedDay?.appointment_count || appointments.filter((row) => String(row.scheduled_at || "").slice(0, 10) === selectedDate).length;

  const filteredPatients = useMemo(() => {
    const q = patientQuery.trim().toLowerCase();
    const rows = patients || [];
    if (!q) return rows.slice(0, 80);
    return rows.filter((p) => (
      String(p.nom || "").toLowerCase().includes(q) ||
      String(p.prenom || "").toLowerCase().includes(q) ||
      String(p.code || "").toLowerCase().includes(q) ||
      String(p.telephone || "").toLowerCase().includes(q)
    )).slice(0, 80);
  }, [patients, patientQuery]);

  async function loadCalendar(refresh = false) {
    setLoadingCalendar(true);
    setError("");
    try {
      const data = await api.hijamaCalendar({ year, month, refresh: refresh ? 1 : 0 });
      setCalendar(data);
      if (!data.days?.some((day) => day.date === selectedDate)) {
        const currentMonthToday = data.days?.find((day) => day.is_today);
        setSelectedDate(currentMonthToday?.date || data.days?.find((day) => day.is_recommended)?.date || data.days?.[0]?.date || todayIso());
      }
    } catch (e) {
      setError(e.message || "Erreur calendrier Hijama");
      setCalendar({ days: [] });
    } finally {
      setLoadingCalendar(false);
    }
  }

  async function loadAppointments() {
    if (!selectedDate) return;
    setLoadingDay(true);
    try {
      const data = await api.hijamaAppointments({ date: selectedDate });
      setAppointments(data.rows || []);
    } catch (e) {
      setError(e.message || "Erreur rendez-vous Hijama");
      setAppointments([]);
    } finally {
      setLoadingDay(false);
    }
  }

  useEffect(() => { loadCalendar(false); }, [year, month]);
  useEffect(() => { loadAppointments(); }, [selectedDate]);

  const leadingBlanks = useMemo(() => {
    if (!days.length) return [];
    const first = toDate(days[0].date);
    return Array.from({ length: (first.getDay() + 6) % 7 });
  }, [days]);

  function openAdd(scheduleMode = "single") {
    setEditing(null);
    setPatientQuery("");
    setForm(defaultForm(selectedDate, selectedPatient, scheduleMode));
    setFormOpen(true);
  }

  function openEdit(row) {
    setEditing(row);
    setPatientQuery("");
    setForm({
      patient_id: row.patient_id ? String(row.patient_id) : "",
      scheduled_at: dateTimeLocal(row.scheduled_at),
      status: row.status || "scheduled",
      notes: row.notes || "",
      visit_fee: row.visit_fee ?? "",
      fee_paid: row.fee_paid ?? "",
      mode_paiement: row.mode_paiement || "",
      schedule_mode: "single",
      start_date: String(row.scheduled_at || "").slice(0, 10) || selectedDate,
      preferred_time: dateTimeLocal(row.scheduled_at).slice(11, 16) || "09:00",
      series_count: 3,
      series_months: 3,
    });
    setFormOpen(true);
  }

  async function saveForm() {
    if (!form.patient_id) {
      setError("Selectionnez un patient");
      return;
    }
    const payload = {
      patient_id: Number(form.patient_id),
      scheduled_at: form.scheduled_at,
      status: form.status,
      notes: form.notes,
      visit_fee: Number(form.visit_fee || 0),
      fee_paid: Number(form.fee_paid || 0),
      mode_paiement: form.mode_paiement,
      schedule_mode: form.schedule_mode,
      start_date: form.start_date,
      preferred_time: form.preferred_time,
      series_count: Number(form.series_count || 1),
      series_months: Number(form.series_months || 1),
    };
    try {
      if (editing?.id) {
        await api.updateHijamaAppointment(editing.id, payload);
      } else {
        await api.createHijamaAppointment(payload);
      }
      setFormOpen(false);
      setEditing(null);
      await Promise.all([loadCalendar(false), loadAppointments()]);
    } catch (e) {
      setError(e.message || "Erreur enregistrement Hijama");
    }
  }

  async function removeAppointment(row) {
    if (!window.confirm("Supprimer ce rendez-vous Hijama ?")) return;
    try {
      await api.deleteHijamaAppointment(row.id);
      await Promise.all([loadCalendar(false), loadAppointments()]);
    } catch (e) {
      setError(e.message || "Erreur suppression Hijama");
    }
  }

  const selectedPatientOption = selectedPatient?.id && !filteredPatients.some((p) => String(p.id) === String(selectedPatient.id))
    ? [selectedPatient]
    : [];

  return (
    <div className="hijama-page">
      <style>{HIJAMA_CSS}</style>
      <header className="hijama-header">
        <div className="hijama-title">
          <span className="hijama-title__icon"><CalendarDays size={22} /></span>
          <div>
            <h1>Hijama Management</h1>
            <p>Calendrier Miladi et Hijri, jours recommandes, planning et reglements.</p>
          </div>
        </div>
        <div className="hijama-header__actions">
          <button className="hijama-icon-btn" title="Mois precedent" onClick={() => setCursor(addMonths(cursor, -1))}>
            <ChevronLeft size={17} />
          </button>
          <strong className="hijama-month-label">{monthLabel}</strong>
          <button className="hijama-icon-btn" title="Mois suivant" onClick={() => setCursor(addMonths(cursor, 1))}>
            <ChevronRight size={17} />
          </button>
          <button className="hijama-icon-btn" title="Actualiser Hijri" onClick={() => loadCalendar(true)}>
            <RefreshCw size={16} />
          </button>
          <button className="hijama-primary" onClick={() => openAdd("single")}>
            <Plus size={16} /> Nouveau
          </button>
        </div>
      </header>

      {error && (
        <div className="hijama-error">
          <X size={14} /> {error}
        </div>
      )}

      <section className="hijama-toolbar">
        <div className="hijama-segmented">
          <button className={calendarMode === "miladi" ? "is-active" : ""} onClick={() => setCalendarMode("miladi")}>Miladi</button>
          <button className={calendarMode === "hijri" ? "is-active" : ""} onClick={() => setCalendarMode("hijri")}>Hijri</button>
        </div>
        <Stat icon={Sparkles} label="Jours recommandes" value={recommendedDays} tone="amber" />
        <Stat icon={UserRound} label="Sessions du mois" value={monthAppointments} tone="blue" />
        <Stat icon={Clock} label="Jour selectionne" value={selectedDayCount} tone="green" />
        <span className="hijama-source">Hijri: {calendar?.source || "..."}</span>
      </section>

      <div className="hijama-layout">
        <section className="hijama-calendar-panel">
          <div className="hijama-weekdays">
            {["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((day) => <span key={day}>{day}</span>)}
          </div>
          <div className="hijama-calendar-grid">
            {leadingBlanks.map((_, index) => <div key={`blank-${index}`} className="hijama-day is-empty" />)}
            {loadingCalendar && (
              <div className="hijama-loading">
                <Loader2 size={18} className="spin" /> Chargement...
              </div>
            )}
            {!loadingCalendar && days.map((day) => {
              const active = selectedDate === day.date;
              const primary = calendarMode === "miladi" ? day.day : day.hijri_day;
              const secondary = calendarMode === "miladi"
                ? `${day.hijri_day || "-"} ${day.hijri_month_label || ""}`
                : day.date.slice(8, 10);
              return (
                <button
                  key={day.date}
                  className={`hijama-day ${active ? "is-active" : ""} ${day.is_today ? "is-today" : ""} ${day.is_recommended ? "is-recommended" : ""}`}
                  onClick={() => setSelectedDate(day.date)}
                >
                  <span className="hijama-day__top">
                    <strong>{primary}</strong>
                    {day.appointment_count > 0 && <em>{day.appointment_count}</em>}
                  </span>
                  <span className="hijama-day__sub">{secondary}</span>
                  {day.is_recommended && <span className="hijama-day__badge">Recommande</span>}
                </button>
              );
            })}
          </div>
        </section>

        <aside className="hijama-day-panel">
          <div className="hijama-day-panel__head">
            <div>
              <span>{selectedDate}</span>
              <h2>{selectedDay?.hijri_label || "Hijri en cours"}</h2>
            </div>
            <div className="hijama-day-panel__buttons">
              <button className="hijama-soft" onClick={() => openAdd("series")}>
                <CalendarDays size={15} /> Serie
              </button>
              <button className="hijama-primary" onClick={() => openAdd("single")}>
                <Plus size={15} /> Session
              </button>
            </div>
          </div>

          <div className="hijama-legend">
            <span><i className="is-recommended" /> Jour recommande Hijama</span>
            <span><i className="has-count" /> Nombre de sessions</span>
          </div>

          <div className="hijama-appointments">
            {loadingDay && <div className="hijama-empty"><Loader2 size={16} className="spin" /> Chargement...</div>}
            {!loadingDay && appointments.length === 0 && <div className="hijama-empty">Aucun rendez-vous Hijama.</div>}
            {!loadingDay && appointments.map((row) => {
              const status = row.status || "scheduled";
              const balance = Math.max(0, Number(row.visit_fee || 0) - Number(row.fee_paid || 0));
              return (
                <article key={row.id} className="hijama-appt">
                  <div className="hijama-appt__time">
                    <Clock size={14} />
                    <strong>{String(row.scheduled_at || "").slice(11, 16)}</strong>
                  </div>
                  <div className="hijama-appt__main">
                    <div className="hijama-appt__head">
                      <strong>{patientName(row)}</strong>
                      <span className={`hijama-status is-${statusTones[status] || "blue"}`}>{statusLabels[status] || status}</span>
                    </div>
                    <div className="hijama-appt__meta">
                      <span>{row.code || `#${row.patient_id}`}</span>
                      <span>{row.hijri_label || selectedDay?.hijri_label || "-"}</span>
                      <span>{money(row.fee_paid)} / {money(row.visit_fee)}</span>
                      {balance > 0 && <span className="is-balance">Reste {money(balance)}</span>}
                    </div>
                    {row.notes && <p>{row.notes}</p>}
                  </div>
                  <div className="hijama-appt__actions">
                    <button title="Ouvrir dossier" onClick={() => onOpenPatient?.(row.patient_id, "hijama")}><FolderOpen size={15} /></button>
                    <button title="Modifier" onClick={() => openEdit(row)}><Edit3 size={15} /></button>
                    <button title="Supprimer" onClick={() => removeAppointment(row)}><Trash2 size={15} /></button>
                  </div>
                </article>
              );
            })}
          </div>
        </aside>
      </div>

      {formOpen && (
        <div className="hijama-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setFormOpen(false); }}>
          <section className="hijama-modal">
            <header>
              <div>
                <span>{editing ? "Modifier" : form.schedule_mode === "series" ? "Programmer une serie" : "Nouvelle session"}</span>
                <h2>Rendez-vous Hijama</h2>
              </div>
              <button title="Fermer" onClick={() => setFormOpen(false)}><X size={17} /></button>
            </header>

            <div className="hijama-form">
              <label className="hijama-field is-wide">
                <span>Patient</span>
                <div className="hijama-patient-search">
                  <Search size={14} />
                  <input value={patientQuery} onChange={(e) => setPatientQuery(e.target.value)} placeholder="Rechercher par nom, code ou telephone" />
                </div>
                <select value={form.patient_id} onChange={(e) => setForm((f) => ({ ...f, patient_id: e.target.value }))}>
                  <option value="">Selectionner...</option>
                  {[...selectedPatientOption, ...filteredPatients].map((p) => (
                    <option key={p.id} value={p.id}>
                      {[p.nom, p.prenom].filter(Boolean).join(" ")}{p.code ? ` - ${p.code}` : ""}
                    </option>
                  ))}
                </select>
              </label>

              {!editing && (
                <label className="hijama-field">
                  <span>Mode</span>
                  <select value={form.schedule_mode} onChange={(e) => setForm((f) => ({ ...f, schedule_mode: e.target.value }))}>
                    <option value="single">Une session</option>
                    <option value="series">Serie recommandee</option>
                  </select>
                </label>
              )}

              {form.schedule_mode === "series" && !editing ? (
                <>
                  <label className="hijama-field">
                    <span>Date debut</span>
                    <input type="date" value={form.start_date} onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))} />
                  </label>
                  <label className="hijama-field">
                    <span>Heure</span>
                    <input type="time" value={form.preferred_time} onChange={(e) => setForm((f) => ({ ...f, preferred_time: e.target.value }))} />
                  </label>
                  <label className="hijama-field">
                    <span>Sessions</span>
                    <input type="number" min="1" max="24" value={form.series_count} onChange={(e) => setForm((f) => ({ ...f, series_count: e.target.value }))} />
                  </label>
                  <label className="hijama-field">
                    <span>Mois futurs</span>
                    <input type="number" min="1" max="24" value={form.series_months} onChange={(e) => setForm((f) => ({ ...f, series_months: e.target.value }))} />
                  </label>
                </>
              ) : (
                <label className="hijama-field">
                  <span>Date & heure</span>
                  <input type="datetime-local" value={form.scheduled_at} onChange={(e) => setForm((f) => ({ ...f, scheduled_at: e.target.value }))} />
                </label>
              )}

              <label className="hijama-field">
                <span>Statut</span>
                <select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}>
                  <option value="scheduled">Programme</option>
                  <option value="done">Realise</option>
                  <option value="cancelled">Annule</option>
                </select>
              </label>
              <label className="hijama-field">
                <span>Honoraires</span>
                <input type="number" min="0" value={form.visit_fee} onChange={(e) => setForm((f) => ({ ...f, visit_fee: e.target.value }))} />
              </label>
              <label className="hijama-field">
                <span>Paye</span>
                <input type="number" min="0" value={form.fee_paid} onChange={(e) => setForm((f) => ({ ...f, fee_paid: e.target.value }))} />
              </label>
              <label className="hijama-field">
                <span>Mode paiement</span>
                <select value={form.mode_paiement} onChange={(e) => setForm((f) => ({ ...f, mode_paiement: e.target.value }))}>
                  <option value="">-</option>
                  <option value="Especes">Especes</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Carte">Carte</option>
                  <option value="Virement">Virement</option>
                  <option value="Gratuit">Gratuit</option>
                </select>
              </label>
              <label className="hijama-field is-wide">
                <span>Notes</span>
                <textarea rows={3} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
              </label>
            </div>

            <footer>
              <button className="hijama-soft" onClick={() => setFormOpen(false)}><X size={15} /> Annuler</button>
              <button className="hijama-primary" onClick={saveForm}><Save size={15} /> Enregistrer</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value, tone }) {
  return (
    <div className={`hijama-stat is-${tone}`}>
      <Icon size={15} />
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

const HIJAMA_CSS = `
.hijama-page {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: #f6f8fb;
  color: #0f172a;
  overflow: hidden;
}
.hijama-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 22px;
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
}
.hijama-title { display: flex; align-items: center; gap: 12px; min-width: 0; }
.hijama-title__icon {
  width: 42px; height: 42px; border-radius: 8px;
  display: inline-flex; align-items: center; justify-content: center;
  color: #0f766e; background: #ccfbf1; flex: 0 0 auto;
}
.hijama-title h1 { margin: 0; font-size: calc(20px + var(--app-text-bump)); font-weight: 800; letter-spacing: 0; }
.hijama-title p { margin: 3px 0 0; color: #64748b; font-size: calc(13px + var(--app-text-bump)); }
.hijama-header__actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.hijama-month-label { min-width: 148px; text-align: center; text-transform: capitalize; font-size: calc(14px + var(--app-text-bump)); }
.hijama-icon-btn,
.hijama-appt__actions button,
.hijama-modal header button {
  width: 34px; height: 34px; border-radius: 8px; border: 1px solid #dbe3ef;
  background: #fff; color: #475569; display: inline-flex; align-items: center;
  justify-content: center; cursor: pointer;
}
.hijama-primary,
.hijama-soft {
  height: 34px; border-radius: 8px; padding: 0 12px; display: inline-flex;
  align-items: center; gap: 7px; border: 1px solid transparent; cursor: pointer;
  font-size: calc(12.5px + var(--app-text-bump)); font-weight: 800;
}
.hijama-primary { background: #0f766e; color: #fff; border-color: #0f766e; }
.hijama-soft { background: #fff; color: #0f766e; border-color: #99f6e4; }
.hijama-error {
  margin: 10px 22px 0; padding: 9px 12px; border-radius: 8px;
  background: #fef2f2; border: 1px solid #fecaca; color: #991b1b;
  display: flex; align-items: center; gap: 8px; font-size: calc(12.5px + var(--app-text-bump)); font-weight: 700;
}
.hijama-toolbar {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 12px 22px; background: #fff; border-bottom: 1px solid #e5e7eb;
}
.hijama-segmented { display: inline-flex; border: 1px solid #dbe3ef; border-radius: 8px; overflow: hidden; }
.hijama-segmented button {
  border: 0; background: #fff; color: #64748b; padding: 8px 12px;
  font-size: calc(12px + var(--app-text-bump)); font-weight: 800; cursor: pointer;
}
.hijama-segmented button.is-active { background: #0f766e; color: #fff; }
.hijama-stat {
  display: inline-flex; align-items: center; gap: 6px; padding: 7px 10px;
  border-radius: 8px; border: 1px solid #e5e7eb; background: #fff;
  color: #475569; font-size: calc(12px + var(--app-text-bump)); font-weight: 700;
}
.hijama-stat strong { color: #0f172a; font-variant-numeric: tabular-nums; }
.hijama-stat.is-blue svg { color: #2563eb; }
.hijama-stat.is-green svg { color: #059669; }
.hijama-stat.is-amber svg { color: #d97706; }
.hijama-source {
  margin-left: auto; color: #64748b; font-size: calc(12px + var(--app-text-bump)); font-weight: 700;
  background: #f8fafc; border: 1px solid #e5e7eb; border-radius: 8px; padding: 7px 10px;
}
.hijama-layout { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(520px, 1fr) 420px; gap: 14px; padding: 14px; overflow: hidden; }
.hijama-calendar-panel,
.hijama-day-panel {
  min-height: 0; overflow: hidden; background: #fff; border: 1px solid #e5e7eb; border-radius: 8px;
}
.hijama-calendar-panel { display: flex; flex-direction: column; }
.hijama-weekdays { display: grid; grid-template-columns: repeat(7, 1fr); border-bottom: 1px solid #eef2f7; background: #f8fafc; }
.hijama-weekdays span { padding: 10px 8px; color: #64748b; font-size: calc(11px + var(--app-text-bump)); font-weight: 800; text-align: center; text-transform: uppercase; }
.hijama-calendar-grid { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(7, 1fr); grid-auto-rows: minmax(92px, 1fr); gap: 1px; background: #e5e7eb; overflow: auto; position: relative; }
.hijama-day {
  border: 0; background: #fff; padding: 10px; text-align: left; cursor: pointer;
  display: flex; flex-direction: column; gap: 6px; min-width: 0; color: #0f172a;
}
.hijama-day.is-empty { background: #f8fafc; cursor: default; }
.hijama-day:hover { background: #f0fdfa; }
.hijama-day.is-active { box-shadow: inset 0 0 0 2px #0f766e; background: #ecfdf5; }
.hijama-day.is-today .hijama-day__top strong { color: #2563eb; }
.hijama-day.is-recommended { background: #fffbeb; }
.hijama-day.is-active.is-recommended { background: #fef3c7; }
.hijama-day__top { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.hijama-day__top strong { font-size: calc(19px + var(--app-text-bump)); line-height: 1; }
.hijama-day__top em {
  min-width: 22px; height: 22px; border-radius: 999px; background: #2563eb; color: #fff;
  font-style: normal; font-size: calc(11px + var(--app-text-bump)); font-weight: 800; display: inline-flex;
  align-items: center; justify-content: center; font-variant-numeric: tabular-nums;
}
.hijama-day__sub { color: #64748b; font-size: calc(11.5px + var(--app-text-bump)); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.hijama-day__badge {
  margin-top: auto; align-self: flex-start; border-radius: 999px; background: #fff7ed;
  border: 1px solid #fed7aa; color: #9a3412; padding: 3px 7px; font-size: calc(10.5px + var(--app-text-bump)); font-weight: 800;
}
.hijama-loading {
  position: absolute; inset: 0; background: rgba(255,255,255,.82); z-index: 2;
  display: flex; align-items: center; justify-content: center; gap: 8px; font-weight: 800; color: #475569;
}
.hijama-day-panel { display: flex; flex-direction: column; }
.hijama-day-panel__head {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
  padding: 15px; border-bottom: 1px solid #e5e7eb; background: #fff;
}
.hijama-day-panel__head span { display: block; color: #64748b; font-size: calc(12px + var(--app-text-bump)); font-weight: 800; }
.hijama-day-panel__head h2 { margin: 3px 0 0; font-size: calc(16px + var(--app-text-bump)); line-height: 1.25; }
.hijama-day-panel__buttons { display: flex; gap: 7px; flex-wrap: wrap; justify-content: flex-end; }
.hijama-legend {
  display: flex; gap: 10px; flex-wrap: wrap; padding: 10px 15px; border-bottom: 1px solid #eef2f7;
  color: #64748b; font-size: calc(11.5px + var(--app-text-bump)); font-weight: 700;
}
.hijama-legend span { display: inline-flex; align-items: center; gap: 6px; }
.hijama-legend i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
.hijama-legend i.is-recommended { background: #fbbf24; }
.hijama-legend i.has-count { background: #2563eb; border-radius: 999px; }
.hijama-appointments { flex: 1; min-height: 0; overflow: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.hijama-empty {
  border: 1px dashed #cbd5e1; border-radius: 8px; padding: 22px; text-align: center; color: #64748b;
  display: flex; align-items: center; justify-content: center; gap: 8px; font-weight: 700;
}
.hijama-appt {
  display: grid; grid-template-columns: 58px 1fr auto; gap: 10px; align-items: flex-start;
  border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px; background: #fff;
}
.hijama-appt__time {
  border-radius: 8px; background: #f0fdfa; color: #0f766e; padding: 8px 6px;
  display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: calc(12px + var(--app-text-bump));
}
.hijama-appt__head { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.hijama-appt__head strong { font-size: calc(14px + var(--app-text-bump)); }
.hijama-status { border-radius: 999px; padding: 3px 8px; font-size: calc(10.5px + var(--app-text-bump)); font-weight: 800; }
.hijama-status.is-blue { background: #eff6ff; color: #1d4ed8; }
.hijama-status.is-green { background: #ecfdf5; color: #047857; }
.hijama-status.is-red { background: #fef2f2; color: #b91c1c; }
.hijama-appt__meta { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px; color: #64748b; font-size: calc(11.5px + var(--app-text-bump)); font-weight: 700; }
.hijama-appt__meta .is-balance { color: #b45309; }
.hijama-appt p { margin: 7px 0 0; color: #475569; font-size: calc(12px + var(--app-text-bump)); line-height: 1.45; }
.hijama-appt__actions { display: flex; gap: 5px; }
.hijama-modal-backdrop {
  position: fixed; inset: 0; z-index: 500; background: rgba(15, 23, 42, .48);
  display: flex; align-items: center; justify-content: center; padding: 18px;
}
.hijama-modal {
  width: min(680px, 100%); max-height: min(820px, 92vh); overflow: hidden;
  background: #fff; border-radius: 8px; box-shadow: 0 24px 80px rgba(15,23,42,.3);
  display: flex; flex-direction: column;
}
.hijama-modal header,
.hijama-modal footer {
  padding: 14px 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  border-bottom: 1px solid #e5e7eb;
}
.hijama-modal footer { border-top: 1px solid #e5e7eb; border-bottom: 0; justify-content: flex-end; }
.hijama-modal header span { color: #0f766e; font-size: calc(11px + var(--app-text-bump)); font-weight: 900; text-transform: uppercase; letter-spacing: 0; }
.hijama-modal header h2 { margin: 2px 0 0; font-size: calc(18px + var(--app-text-bump)); }
.hijama-form { padding: 16px; overflow: auto; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.hijama-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.hijama-field.is-wide { grid-column: 1 / -1; }
.hijama-field span { color: #64748b; font-size: calc(11px + var(--app-text-bump)); font-weight: 900; text-transform: uppercase; letter-spacing: 0; }
.hijama-field input,
.hijama-field select,
.hijama-field textarea {
  width: 100%; border: 1px solid #dbe3ef; border-radius: 8px; padding: 9px 10px;
  font-size: calc(13px + var(--app-text-bump)); outline: none; color: #0f172a; background: #fff; font-family: inherit;
}
.hijama-patient-search {
  display: flex; align-items: center; gap: 8px; border: 1px solid #dbe3ef; border-radius: 8px;
  padding: 0 9px; background: #fff;
}
.hijama-patient-search input { border: 0; padding-left: 0; }
.spin { animation: hijama-spin 1s linear infinite; }
@keyframes hijama-spin { to { transform: rotate(360deg); } }
@media (max-width: 1100px) {
  .hijama-layout { grid-template-columns: 1fr; overflow: auto; }
  .hijama-calendar-panel { min-height: 620px; }
  .hijama-day-panel { min-height: 420px; }
}
@media (max-width: 720px) {
  .hijama-page { overflow: auto; }
  .hijama-header { align-items: flex-start; flex-direction: column; }
  .hijama-header__actions { width: 100%; justify-content: flex-start; }
  .hijama-source { margin-left: 0; }
  .hijama-layout { padding: 10px; }
  .hijama-calendar-grid { grid-auto-rows: minmax(82px, 1fr); }
  .hijama-day { padding: 8px; }
  .hijama-day__top strong { font-size: calc(16px + var(--app-text-bump)); }
  .hijama-appt { grid-template-columns: 1fr; }
  .hijama-appt__time { flex-direction: row; justify-content: flex-start; }
  .hijama-appt__actions { justify-content: flex-end; }
  .hijama-form { grid-template-columns: 1fr; }
}
`;
