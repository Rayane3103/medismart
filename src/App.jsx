import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import anime from "animejs/lib/anime.es.js";
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  Archive,
  Bell,
  Bot,
  CalendarDays,
  ClipboardList,
  DatabaseBackup,
  Eye,
  FileImage,
  FileText,
  FlaskConical,
  Heart,
  HelpCircle,
  Keyboard,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mic,
  Pill,
  Plus,
  QrCode,
  Save,
  Scan,
  Search,
  Settings,
  SlidersHorizontal,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Upload,
  UserRound,
  Users,
  WalletCards,
  Wifi,
  WifiOff,
  Globe,
  Link,
  CheckCircle,
  XCircle,
  Smartphone,
  Scale,
  FileCheck,
  BookOpen,
  ClipboardPlus,
  Copy,
  Download,
  X,
  DollarSign,
  TrendingUp,
  Clock,
  Filter,
  CreditCard,
  Receipt,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Calendar,
  BarChart3,
  Phone,
  Pencil,
  RefreshCw,
  Sparkles,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  Printer,
  MessageCircle,
  Send,
  Star,
  Info,
  TestTube,
  CheckSquare,
  Edit3,
  Loader2,
  PlusCircle,
  Hash,
  FolderOpen,
  Table2,
  Image,
  Type,
  Strikethrough,
  Minus,
  Columns,
  Database,
  Layers,
  ChevronDown,
  Calculator,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api, apiBase, printPrescription, printBilan, printGeneratedDocument } from "./api.js";
import LegacySqlImportWizardPanel from "./legacy_sql_import/LegacySqlImportWizardPanel.jsx";
import { legacySqlApi } from "./legacy_sql_import/api.js";
import SetupWizardPanel from "./SetupWizardPanel.jsx";
import PinRegistration from "./PinRegistration.jsx";
import SpecialityFieldsPanel from "./SpecialityFieldsPanel.jsx";
import PinLoginGate from "./PinLogin.jsx";
import PatientWorkstation from "./PatientWorkstation.jsx";
import ClinicalTextareaSuggest from "./ClinicalTextareaSuggest.jsx";
import DeleteConfirmDialog from "./DeleteConfirmDialog.jsx";
import DoctorsPage from "./DoctorsPage.jsx";
import DiagnosticPage from "./DiagnosticPage.jsx";
import HijamaPage from "./HijamaPage.jsx";
import ProfessionalTemplateEditor from "./ProfessionalTemplateEditor.jsx";
import { PatientsListPage, TodayPatientsPage, AppointmentsPageV2 } from "./PatientNavPages.jsx";
import { getSpecialityConfig, buildTabList, SPECIALITY_LIST } from "./specialities/index.js";
import { cloudAi, getCloudConfig, setCloudBaseUrl, clearCloudSession, isCloudConfigured } from "./cloudAi.js";
import MedicalScoresPanel from "./scores/ScoresPanel.jsx";

const DOC_SHELL_PRINT_CSS = `
.doc-shell{width:100%;border-collapse:collapse;border-spacing:0}
.doc-shell thead{display:table-header-group}
.doc-shell tfoot{display:table-footer-group}
.doc-shell tbody{display:table-row-group}
.doc-shell td{padding:0;vertical-align:top}
.doc-shell__ftr{border-top:1px solid #000;padding-top:5px;font-size:8pt;text-align:center;color:#374151;background:#fff}
.doc-shell__body{vertical-align:top}`;
const DOC_SIG_PRINT_CSS = `
.sig-block{margin-top:10mm;text-align:right;font-size:9pt;color:#374151;page-break-inside:avoid;break-inside:avoid}
.sig-line{height:1px;background:#cbd5e1;width:140px;margin-left:auto;margin-bottom:5px}`;
const DOC_SIG_HTML = `<div class="sig-block"><div class="sig-line"></div><div style="font-style:italic">Signature et Cachet du MÃ©decin</div></div>`;

const DIRECTORY_PAGE_SIZE = 50;
const APP_LOGO_SRC = "/medismart-logo.png";
const LEGACY_IMPORT_LEAVE_MESSAGE = "Si vous quittez cette page, l'import sera annulÃ©.";
const LEGACY_IMPORT_LEAVE_CONFIRM = `${LEGACY_IMPORT_LEAVE_MESSAGE}\n\nVoulez-vous quitter cette page et annuler l'import ?`;
const LEGACY_IMPORT_TERMINAL_STATUSES = new Set(["done", "rolled_back", "rollback_failed", "error", "failed"]);

function isActiveLegacyImport(activeImport) {
  if (!activeImport?.session_id) return false;
  const status = String(activeImport.status?.status || activeImport.status?.phase || "").toLowerCase();
  return !LEGACY_IMPORT_TERMINAL_STATUSES.has(status);
}

const blankPatient = {
  code: "",
  nom: "",
  prenom: "",
  date_naissance: "",
  age: "",
  sexe: "Feminin",
  groupe_sanguin: "",
  situation_familiale: "",
  adresse: "",
  telephone: "",
  profession: "",
  oriente_par: "",
  allergies: "",
  maladies: "",
  notes_importantes: "",
  antecedents: "",
  cin: "",
  tabagisme: "",
  antecedents_chirurgicaux: "",
  antecedents_familiaux: "",
  antecedents_gyneco: "",
  autres_antecedents: "",
  alcool: "",
  sport: ""
};

const blankVisit = {
  id: null,
  date_visite: new Date().toISOString().slice(0, 16),
  motif: "",
  histoire: "",
  examens: "",
  diagnostics: "",
  traitements: "",
  tension: "",
  frequence_cardiaque: "",
  glycemie: "",
  hba1c: "",
  poids: "",
  tour_de_taille: "",
  taille: "",
  visit_fee: 0,
  fee_paid: 0,
  payment_status: "pending",
  visit_type: "",
  mode_paiement: ""
};

function makeBlankVisit() {
  return { ...blankVisit, id: null, date_visite: new Date().toISOString().slice(0, 16) };
}

const VISIT_SESSION_MAX_HOURS = 2;
const AUTOSAVE_DEBOUNCE_MS = 2500;

const PATIENT_AUTOSAVE_KEYS = [
  "code", "nom", "prenom", "date_naissance", "age", "sexe", "telephone", "adresse",
  "profession", "situation_familiale", "groupe_sanguin", "tabagisme", "oriente_par",
  "notes_importantes", "antecedents", "antecedents_chirurgicaux", "antecedents_familiaux",
  "antecedents_gyneco", "autres_antecedents", "alcool", "sport",
];

function patientAutosaveSnapshot(form) {
  const slice = {};
  for (const key of PATIENT_AUTOSAVE_KEYS) slice[key] = form?.[key] ?? "";
  return JSON.stringify(slice);
}

function visitAutosaveSnapshot(visit) {
  const keys = [
    "id", "date_visite", "motif", "histoire", "examens", "diagnostics", "traitements",
    "poids", "taille", "tour_de_taille", "tension", "frequence_cardiaque", "glycemie", "hba1c",
    "visit_fee", "fee_paid", "payment_status", "visit_type", "mode_paiement",
  ];
  const slice = {};
  for (const key of keys) slice[key] = visit?.[key] ?? (key === "id" ? null : "");
  return JSON.stringify(slice);
}

function visitHasAutosaveContent(visit) {
  const textFields = ["motif", "histoire", "examens", "diagnostics", "traitements"];
  if (textFields.some((key) => String(visit?.[key] || "").trim())) return true;
  const vitals = ["poids", "taille", "tour_de_taille", "tension", "frequence_cardiaque", "glycemie", "hba1c"];
  if (vitals.some((key) => String(visit?.[key] || "").trim())) return true;
  if (Number(visit?.visit_fee) > 0 || Number(visit?.fee_paid) > 0) return true;
  if (String(visit?.visit_type || "").trim() || String(visit?.mode_paiement || "").trim()) return true;
  return false;
}

function mapServerVisitToForm(row) {
  const fallback = makeBlankVisit();
  if (!row) return fallback;
  const date = String(row.date_visite || "").replace("T", " ").slice(0, 16);
  return {
    ...fallback,
    id: row.id ?? null,
    date_visite: date || fallback.date_visite,
    motif: row.motif || "",
    histoire: row.histoire || "",
    examens: row.examens || "",
    diagnostics: row.diagnostics || "",
    traitements: row.traitements || "",
    tension: row.tension || "",
    frequence_cardiaque: row.frequence_cardiaque || "",
    glycemie: row.glycemie || "",
    hba1c: row.hba1c || "",
    poids: row.poids ?? "",
    tour_de_taille: row.tour_de_taille || "",
    taille: row.taille ?? "",
    visit_fee: row.visit_fee ?? 0,
    fee_paid: row.fee_paid ?? 0,
    payment_status: row.payment_status || "pending",
    visit_type: row.visit_type || "",
    mode_paiement: row.mode_paiement || "",
  };
}

function findSessionVisit(visits) {
  if (!Array.isArray(visits) || !visits.length) return null;
  const now = Date.now();
  const maxMs = VISIT_SESSION_MAX_HOURS * 60 * 60 * 1000;
  for (const row of visits) {
    const raw = String(row.date_visite || "").replace(" ", "T");
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) continue;
    const ageMs = now - parsed.getTime();
    const withinHours = ageMs >= 0 && ageMs <= maxMs;
    if (withinHours) return row;
  }
  return null;
}

function buildVisitPayload(visit) {
  const date = String(visit.date_visite || new Date().toISOString().slice(0, 16)).replace("T", " ");
  return {
    ...visit,
    date_visite: date,
    visit_fee: Number(visit.visit_fee) || 0,
    fee_paid: Number(visit.fee_paid) || 0,
  };
}

const blankAppointment = {
  title: "Consultation cardiologie",
  scheduled_at: new Date().toISOString().slice(0, 16),
  status: "normal",
  reminder_channel: "whatsapp",
  reminder_note: "",
  notes: ""
};

const aiSafetyWarning = "Analyse IA a verifier par le medecin.";
const AI_DECISION_SUPPORT_WARNING = "Analyse IA a verifier par le medecin";
const INTERNET_CHAT_MAX_TOKENS = 1800;
const CLINICAL_CHAT_FORMAT_INSTRUCTIONS = [
  "Format de sortie obligatoire pour le chat:",
  "- Si le medecin pose une question courte, reponds directement en 2 a 5 phrases completes avant toute structure.",
  "- Reponds en Markdown simple, lisible pour un medecin.",
  "- Structure avec des titres courts: Resume clinique, Points importants, Conduite immediate, Elements a verifier, Conduite proposee.",
  "- Saute une ligne entre les sections.",
  "- Utilise des listes a puces ou numerotees pour les actions; un seul point par ligne.",
  "- Ne regroupe jamais plusieurs items numerotes dans un seul paragraphe.",
  "- Pas de tableau sauf si le medecin le demande explicitement.",
].join("\n");

const OR_DEFAULT_MODEL_NAME = "qwen/qwen-2.5-7b-instruct";

const medicalTabs = [
  { id: "profile", label: "Profil Cardio", icon: ShieldCheck },
  { id: "vitals", label: "Constantes", icon: Activity },
  { id: "bmi", label: "IMC / Tour taille", icon: Scale },
  { id: "ecg", label: "ECG", icon: FileImage },
  { id: "scores", label: "Scores", icon: AlertTriangle },
  { id: "imaging", label: "Imagerie / Labs", icon: Stethoscope },
  { id: "diagnosis", label: "Diagnostic / Traitement", icon: Pill },
  { id: "bilan", label: "Bilan / Examens", icon: FlaskConical },
  { id: "followup", label: "Suivi", icon: CalendarDays },
  { id: "docs", label: "Documents", icon: FileImage },
  { id: "templates", label: "ModÃ¨les", icon: FileCheck },
  { id: "medicines", label: "Base MÃ©dicaments", icon: BookOpen },
  { id: "ai", label: "AI MÃ©dical", icon: Bot },
  { id: "settings", label: "ParamÃ¨tres", icon: Settings }
];

const sidebarSections = [
  {
    label: "GÃ©nÃ©ral",
    items: [
      { id: "dashboard", label: "Tableau de bord", icon: LayoutDashboard },
      { id: "patients-list", label: "Liste des Patients", icon: Users },
      { id: "patients-today", label: "Patients vus aujourd'hui", icon: Stethoscope },
    ],
  },
  {
    label: "Outils",
    items: [
      { id: "medicines-nav", label: "MÃ©dicaments", icon: BookOpen },
      { id: "ai-credits", label: "IA & limites", icon: Bot },
    ],
  },
  {
    label: "Administration",
    items: [
      { id: "finance-page", label: "Gestion Finance", icon: DollarSign },
      { id: "import-legacy", label: "Import ancienne base", icon: Upload },
      { id: "settings-nav", label: "ParamÃ¨tres", icon: Settings },
    ],
  },
];

function specialityLabel(id) {
  return SPECIALITY_LIST.find((speciality) => speciality.id === id)?.label || id || "";
}

function syncClinicHeaderFromUser(user) {
  if (!user) return;
  try {
    const current = JSON.parse(localStorage.getItem("ms_clinic_header") || "{}");
    const next = {
      ...current,
      doctor_name: user.doctor_name || current.doctor_name || "",
      specialty: specialityLabel(user.speciality) || current.specialty || "",
      clinic: user.clinic_name || current.clinic || "",
      phone: user.doctor_phone || current.phone || "",
      email: user.doctor_email || current.email || "",
      address: user.doctor_address || current.address || "",
    };
    localStorage.setItem("ms_clinic_header", JSON.stringify(next));
  } catch {
    // Ignore storage errors; the backend settings remain the source of truth.
  }
}


function fieldValue(value) {
  return value ?? "";
}

// Auto-detect inverted nom/prenom from legacy import.
// Heuristic: if prenom is ALL-UPPERCASE (â‰¥3 chars) and nom has lowercase letters,
// the columns are swapped â€” return the corrected pair for display.
function correctName(rawNom, rawPrenom) {
  const nom = (rawNom || "").trim();
  const prenom = (rawPrenom || "").trim();
  if (!nom || !prenom) return { nom: nom.toUpperCase(), prenom };
  const hasLetter = (text) => text.toLowerCase() !== text.toUpperCase();
  const prenomLooksLikeFamily = prenom.length >= 3 && prenom === prenom.toUpperCase() && hasLetter(prenom);
  const nomLooksLikeFirst = nom !== nom.toUpperCase();
  if (prenomLooksLikeFamily && nomLooksLikeFirst) {
    return { nom: prenom.toUpperCase(), prenom: nom.charAt(0).toUpperCase() + nom.slice(1).toLowerCase() };
  }
  return { nom: nom.toUpperCase(), prenom };
}

function fullname(patient) {
  if (!patient) return "Nouveau patient";
  // DB has nom=first_name, prenom=last_name (swapped from legacy import)
  const nom = (patient.prenom || "").trim().toUpperCase();
  const prenom = (patient.nom || "").trim();
  return [nom, prenom].filter(Boolean).join(" ") || "Nouveau patient";
}

function displayValue(value, fallback = "Non renseigne") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function shortValue(value, fallback = "-") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function latestByDate(items = [], keys = []) {
  return [...(items || [])].sort((a, b) => {
    const ad = keys.map((key) => a?.[key]).find(Boolean) || a?.created_at || "";
    const bd = keys.map((key) => b?.[key]).find(Boolean) || b?.created_at || "";
    return String(bd).localeCompare(String(ad));
  })[0] || null;
}

function buildInternetPatientPrompt(patient, detail, specialityConfig) {
  if (!patient) return "";
  const isCardiology = specialityConfig?.id === "cardiologie";
  const visits = detail?.visits || [];
  const cardio = detail?.cardio || {};
  const latestVisit = latestByDate(visits, ["date_visite", "created_at"]);
  const latestVital = latestByDate(cardio?.vitals || [], ["measured_at", "date_visite", "created_at"]);
  const latestLab = latestByDate(cardio?.labs || [], ["measured_at", "created_at"]);
  const latestEcg = latestByDate(cardio?.ecgs || [], ["recorded_at", "created_at"]);
  const latestImaging = latestByDate(cardio?.imaging || [], ["performed_at", "created_at"]);
  const recentDocs = (detail?.documents || []).slice(0, 5).map((doc) => ({
    type: doc.type_document,
    name: doc.original_name,
    ai_summary: doc.ai_summary || "",
  }));
  const lines = [
    "Contexte par defaut pour le chat de la page INTERNET.",
    "Utilise ces donnees patient automatiquement dans tes reponses, reste concis, clinique et prudent.",
    specialityConfig?.ai_system_prompt ? `Consigne specialite: ${specialityConfig.ai_system_prompt}` : "",
    `Patient: ${fullname(patient)}`,
    `Age: ${shortValue(patient.age)} | Sexe: ${shortValue(patient.sexe)} | Telephone: ${shortValue(patient.telephone)}`,
    `Naissance: ${shortValue(String(patient.date_naissance || "").slice(0, 10))} | Groupe sanguin: ${shortValue(patient.groupe_sanguin)}`,
    `Allergies: ${shortValue(patient.allergies)}`,
    `Maladies / antecedents: ${shortValue(patient.maladies || patient.antecedents || patient.notes_importantes)}`,
    latestVisit ? `Derniere consultation: ${shortValue(latestVisit.date_visite)} | Motif: ${shortValue(latestVisit.motif || latestVisit.ConsultationName)} | Diagnostic: ${shortValue(latestVisit.diagnostics || latestVisit.diagnostic)}` : "",
    latestVital ? `Dernieres constantes: TA ${shortValue(latestVital.systolic_bp)}/${shortValue(latestVital.diastolic_bp)}, FC ${shortValue(latestVital.heart_rate)}, poids ${shortValue(latestVital.weight)}` : "",
    latestLab
      ? isCardiology
        ? `Derniere biologie: creatinine ${shortValue(latestLab.creatinine)}, LDL ${shortValue(latestLab.ldl)}, troponine ${shortValue(latestLab.troponin)}`
        : `Derniere biologie: creatinine ${shortValue(latestLab.creatinine)}, glycemie ${shortValue(latestLab.glucose)}, HbA1c ${shortValue(latestLab.hba1c)}, LDL ${shortValue(latestLab.ldl)}`
      : "",
    isCardiology && latestEcg ? `Dernier ECG: rythme ${shortValue(latestEcg.rhythm)}, QTc ${shortValue(latestEcg.qtc_ms)}, severite ${shortValue(latestEcg.severity)}` : "",
    isCardiology && latestImaging ? `Derniere imagerie: FEVG ${shortValue(latestImaging.ejection_fraction)}, valves ${shortValue(latestImaging.valve_status)}, severite ${shortValue(latestImaging.severity)}` : "",
    recentDocs.length ? `Documents recents: ${JSON.stringify(recentDocs)}` : "",
    AI_DECISION_SUPPORT_WARNING,
  ].filter(Boolean);
  return lines.join("\n");
}

function patientInitials(patient) {
  // DB swapped: prenom=family name, nom=first name
  const first = String(patient?.prenom || patient?.nom || "?").trim().slice(0, 1);
  const second = String(patient?.nom || "").trim().slice(0, 1);
  return `${first}${second}`.toUpperCase();
}

function calculateAgeFromBirthDate(value) {
  const text = String(value || "").slice(0, 10);
  if (!text) return "";
  const birth = new Date(`${text}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return "";
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const beforeBirthday =
    today.getMonth() < birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate());
  if (beforeBirthday) age -= 1;
  return age >= 0 && age <= 130 ? String(age) : "";
}

function isMalePatient(patient) {
  return String(patient?.sexe || "").trim().toLowerCase().startsWith("masc");
}

function patientGenderClass(patient) {
  return isMalePatient(patient) ? "is-male" : "is-female";
}

function GenderIcon({ patient, size = 20 }) {
  const male = isMalePatient(patient);
  const color = male ? "#2563eb" : "#ec4899";
  return male ? (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-label="Homme">
      <circle cx="12" cy="12" r="10" /><path d="M16 8l4-4M20 8l-4-4M20 8v4" />
    </svg>
  ) : (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-label="Femme">
      <circle cx="12" cy="12" r="10" /><path d="M12 16v6M9 20h6" />
    </svg>
  );
}

// â”€â”€ WhatsApp integration â”€â”€
// Normalizes an Algerian/international phone number and opens a WhatsApp
// chat (wa.me). Works with the installed WhatsApp Desktop app on Windows
// or WhatsApp Web in the default browser â€” no API key or setup needed.
function normalizePhoneForWhatsApp(raw) {
  if (!raw) return null;
  let digits = String(raw).replace(/[^\d+]/g, "");
  // Drop leading "+" then re-add
  if (digits.startsWith("+")) digits = digits.slice(1);
  // Handle local Algerian format starting with 0
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = "213" + digits.slice(1); // default: Algeria
  // Strip anything non-numeric left
  digits = digits.replace(/\D/g, "");
  return digits || null;
}

function openWhatsApp(phone, message = "") {
  const normalized = normalizePhoneForWhatsApp(phone);
  if (!normalized) {
    alert("NumÃ©ro de tÃ©lÃ©phone invalide. Format attendu: 0555xxxxxx ou +213555xxxxxx");
    return;
  }
  const encoded = message ? `?text=${encodeURIComponent(message)}` : "";
  const url = `https://wa.me/${normalized}${encoded}`;
  window.open(url, "_blank", "noopener,noreferrer");
}

function WhatsAppButton({ phone, patient, message, children, style, className, compact = false }) {
  if (!phone) return null;
  const defaultMsg = message ||
    (patient ? `Bonjour ${patient.prenom || ""}, ` : "");
  return (
    <button
      type="button"
      className={className}
      onClick={(e) => { e.stopPropagation(); openWhatsApp(phone, defaultMsg); }}
      title={`Envoyer un message WhatsApp Ã  ${phone}`}
      style={{
        display: "inline-flex", alignItems: "center", gap: compact ? 4 : 6,
        padding: compact ? "3px 8px" : "6px 12px", borderRadius: 999,
        background: "#25D366", color: "#fff", border: "none",
        fontSize: compact ? 11 : 12, fontWeight: 600, cursor: "pointer",
        transition: "all .15s",
        ...style,
      }}
      onMouseOver={(e) => e.currentTarget.style.background = "#1da851"}
      onMouseOut={(e) => e.currentTarget.style.background = "#25D366"}
    >
      <MessageCircle size={compact ? 11 : 14} />
      {children || (compact ? "WA" : "WhatsApp")}
    </button>
  );
}

function normalizeSearchText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function patientSearchHaystack(patient) {
  const nom = patient?.nom || "";
  const prenom = patient?.prenom || "";
  return normalizeSearchText([
    nom,
    prenom,
    `${nom} ${prenom}`,
    `${prenom} ${nom}`,
    patient?.code,
    patient?.telephone,
    patient?.adresse,
    patient?.profession,
    patient?.age,
  ].filter(Boolean).join(" "));
}

function patientMatchesSearch(patient, query) {
  const terms = normalizeSearchText(query).split(" ").filter(Boolean);
  if (!terms.length) return true;
  const haystack = patientSearchHaystack(patient);
  const phoneDigits = String(patient?.telephone || "").replace(/\D/g, "");
  return terms.every((term) => {
    const digitTerm = term.replace(/\D/g, "");
    return haystack.includes(term) || (digitTerm.length > 0 && phoneDigits.includes(digitTerm));
  });
}

function isSettingEnabled(value) {
  return ["1", "true", "yes", "oui", "on"].includes(String(value || "").toLowerCase());
}

function normalizeMedicationSafetyLevel(level) {
  const value = String(level || "").toLowerCase();
  if (["danger", "red", "rouge", "risky", "risque"].includes(value)) return "danger";
  if (["warning", "warn", "yellow", "jaune", "caution", "prudence"].includes(value)) return "warning";
  return "ok";
}

function medicationNameMatch(source, target) {
  const a = String(source || "").toLowerCase().trim();
  const b = String(target || "").toLowerCase().trim();
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a) || a.split(/\s+/)[0] === b.split(/\s+/)[0];
}

function verdictForMedication(verdicts, name) {
  return (verdicts || []).find((item) => medicationNameMatch(item.medication || item.name, name)) || null;
}

function alertFromAiVerdict(verdict) {
  if (!verdict) return null;
  const level = normalizeMedicationSafetyLevel(verdict.level);
  if (level === "ok") return null;
  return {
    level,
    message: `${verdict.medication || "Medicament"}: ${verdict.remark || "A verifier cliniquement."}`,
    source: "cloud",
  };
}

function safetyAiErrorMessage(ai) {
  if (!ai?.error) return "";
  const label = ai.provider === "cloud" ? "IA Cloud" : "IA";
  return `${label}: ${ai.error}`;
}

function medicationSafetyTone(level) {
  const normalized = normalizeMedicationSafetyLevel(level);
  if (normalized === "danger") return { bg: "#fee2e2", border: "#fecaca", color: "#991b1b", label: "Risque eleve" };
  if (normalized === "warning") return { bg: "#fef3c7", border: "#fde68a", color: "#92400e", label: "Prudence" };
  return { bg: "#dcfce7", border: "#bbf7d0", color: "#166534", label: "OK" };
}

const CLOUD_ACTION_LABELS = {
  chat: "Chat",
  lab_analysis: "Analyse biologie",
  pdf_analysis: "Analyse PDF",
  ecg_analysis: "Analyse ECG",
  image_analysis: "Analyse image",
  multimodal_analysis: "Analyse multimodale",
  irm_analysis: "Analyse IRM",
};

function finiteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function firstFiniteNumber(...values) {
  for (const value of values) {
    const number = finiteNumber(value);
    if (number !== null) return number;
  }
  return null;
}

function cloudLimitState(subscription = {}) {
  const monthlyLimit = firstFiniteNumber(subscription.monthly_limit, subscription.monthly_credits);
  const monthlyUsed = firstFiniteNumber(subscription.monthly_used, subscription.used_credits);
  const monthlyRemaining = firstFiniteNumber(
    subscription.monthly_remaining,
    subscription.remaining_credits,
    monthlyLimit !== null && monthlyUsed !== null ? monthlyLimit - monthlyUsed : null
  );
  const dailyLimit = firstFiniteNumber(subscription.daily_limit);
  const dailyUsed = firstFiniteNumber(subscription.daily_used);
  const dailyRemaining = firstFiniteNumber(
    subscription.daily_remaining,
    dailyLimit !== null && dailyUsed !== null ? dailyLimit - dailyUsed : null
  );
  return {
    dailyLimit,
    dailyUsed,
    dailyRemaining,
    monthlyLimit,
    monthlyUsed,
    monthlyRemaining,
  };
}

function formatLimitValue(value, fallback = "--") {
  if (value === Infinity) return "Illimite";
  if (value === null || value === undefined || value === "") return fallback;
  return String(Math.max(0, Number(value)));
}

function limitRatio(used, limit) {
  if (used === null || limit === null || limit <= 0) return 0;
  return Math.min(1, Math.max(0, used / limit));
}

function cloudHasAssignedApiKey(subscription = {}) {
  if (Object.prototype.hasOwnProperty.call(subscription, "assigned_api_key_name")) {
    return Boolean(String(subscription.assigned_api_key_name || "").trim());
  }
  if (Object.prototype.hasOwnProperty.call(subscription, "has_ai_key")) {
    return subscription.has_ai_key !== false;
  }
  return true;
}

function cloudSubscriptionMessages(subscription) {
  if (!subscription) return [];
  const limits = cloudLimitState(subscription);
  const messages = [];
  if (subscription.active === false) {
    messages.push("Votre compte medecin est inactif. Contactez votre administrateur MediSmart.");
  }
  if (subscription.ai_enabled === false) {
    messages.push("L'IA est desactivee pour votre compte. Contactez votre administrateur MediSmart.");
  }
  if (!cloudHasAssignedApiKey(subscription)) {
    messages.push("Aucune cle IA active n'est assignee a votre compte. Contactez votre administrateur MediSmart.");
  }
  if (limits.dailyRemaining !== null && limits.dailyRemaining <= 0) {
    messages.push("Votre limite quotidienne IA est atteinte. Vous pourrez reessayer apres le prochain renouvellement quotidien.");
  }
  if (!subscription.unlimited && limits.monthlyRemaining !== null && limits.monthlyRemaining <= 0) {
    messages.push("Votre limite mensuelle IA est atteinte. Contactez votre administrateur pour augmenter ou renouveler votre quota.");
  }
  return messages;
}

function cloudUsageShortText(subscription) {
  if (!subscription) return "Cloud IA";
  const limits = cloudLimitState(subscription);
  if (limits.dailyRemaining !== null) return `Jour: ${formatLimitValue(limits.dailyRemaining)}`;
  if (subscription.unlimited) return "Mois: Illimite";
  if (limits.monthlyRemaining !== null) return `Mois: ${formatLimitValue(limits.monthlyRemaining)}`;
  return "Cloud IA connecte";
}

function cloudUsageLow(subscription) {
  if (!subscription) return false;
  const limits = cloudLimitState(subscription);
  if (limits.dailyRemaining !== null) return limits.dailyRemaining <= 0 || (limits.dailyLimit && limits.dailyRemaining <= Math.max(1, limits.dailyLimit * 0.1));
  if (!subscription.unlimited && limits.monthlyRemaining !== null) return limits.monthlyRemaining <= 0 || (limits.monthlyLimit && limits.monthlyRemaining <= Math.max(1, limits.monthlyLimit * 0.1));
  return false;
}

function cloudAiUsable(subscription) {
  if (!subscription) return isCloudConfigured();
  if (subscription.active === false || subscription.ai_enabled === false) return false;
  if (!cloudHasAssignedApiKey(subscription)) return false;
  const limits = cloudLimitState(subscription);
  if (limits.dailyRemaining !== null && limits.dailyRemaining <= 0) return false;
  if (!subscription.unlimited && limits.monthlyRemaining !== null && limits.monthlyRemaining <= 0) return false;
  if (limits.dailyRemaining !== null || limits.monthlyRemaining !== null) return true;
  return Boolean(subscription.unlimited || Number(subscription.remaining_credits || 0) > 0);
}

async function syncCloudSettingsToBackend() {
  return false;
}

async function hydrateCloudConfigFromBackend() {
  return isCloudConfigured();
}

function formatCloudActionType(actionType) {
  return CLOUD_ACTION_LABELS[actionType] || actionType || "IA";
}

function cloudResponseText(result) {
  if (typeof result === "string") return result;
  return result?.content || result?.answer || result?.message || result?.response || result?.text || result?.result || "Analyse cloud terminee.";
}

function cloudChatTokenLimit(mode = "short") {
  const normalized = String(mode || "short").toLowerCase();
  if (normalized === "detailed") return 3200;
  if (normalized === "normal") return 2400;
  return INTERNET_CHAT_MAX_TOKENS;
}

function isMissingCloudChatKeyError(error) {
  return /aucune cle ia|cle api|api key|configuration ia cloud|configuration cloud ia/i.test(String(error?.message || error || ""));
}

function directCloudAnswerLooksIncomplete(text) {
  const clean = String(text || "").trim();
  if (!clean) return false;
  if (/[.!?)]$/.test(clean)) return false;
  if (clean.length < 80) return false;
  return true;
}

async function runDirectCloudClinicalChat({ message, systemPromptPrefix, historyMessages = [], actionType = "chat", fallbackActionType = "", analysisMode = "short" }) {
  const recentHistory = (historyMessages || [])
    .filter((item) => item?.role === "user" || item?.role === "assistant")
    .slice(-8)
    .map((item) => ({
      role: item.role === "assistant" ? "assistant" : "user",
      content: String(item.content || "").slice(0, 2400),
    }))
    .filter((item) => item.content.trim());
  const cloudMessages = [
    {
      role: "system",
      content: [
        "Tu es dans un chat interactif avec le medecin.",
        "Reponds directement a la derniere question du medecin avant tout resume.",
        "Utilise le contexte patient/document uniquement comme contexte; ne refais pas le resume du document sauf si le medecin le demande.",
        "Si le medecin demande si c'est un cancer, distingue clairement suspicion radiologique et diagnostic certain; rappelle que la certitude depend de l'anatomopathologie/biopsie.",
        "Assistant d'aide a la decision medicale. Style concis, clinique, structure.",
        "Termine toujours tes phrases. Ne laisse jamais une reponse coupee au milieu d'une phrase.",
        "Ne pose pas de diagnostic final et ne remplace pas le medecin.",
        systemPromptPrefix || "",
        `IMPORTANT: ${AI_DECISION_SUPPORT_WARNING}`,
      ].filter(Boolean).join("\n\n"),
    },
    ...recentHistory,
    { role: "user", content: message },
  ];
  let result;
  let usedActionType = actionType || "chat";
  try {
    result = await cloudAi.chat(cloudMessages, usedActionType, cloudChatTokenLimit(analysisMode));
  } catch (error) {
    if (!fallbackActionType || fallbackActionType === actionType || !isMissingCloudChatKeyError(error)) throw error;
    usedActionType = fallbackActionType;
    result = await cloudAi.chat(cloudMessages, fallbackActionType, cloudChatTokenLimit(analysisMode));
  }
  let rawAnswer = cloudResponseText(result).trim();
  if (directCloudAnswerLooksIncomplete(rawAnswer)) {
    try {
      const continuation = await cloudAi.chat([
        ...cloudMessages,
        { role: "assistant", content: rawAnswer },
        { role: "user", content: "La reponse precedente est coupee. Continue uniquement la phrase et termine la reponse en 1 a 3 phrases, sans repeter le debut." },
      ], usedActionType, 900);
      const continuationText = cloudResponseText(continuation).trim();
      if (continuationText) rawAnswer = `${rawAnswer} ${continuationText}`;
    } catch {}
  }
  const answer = rawAnswer.includes(AI_DECISION_SUPPORT_WARNING)
    ? rawAnswer
    : `${rawAnswer}\n\n${AI_DECISION_SUPPORT_WARNING}`;
  return { result, answer };
}

function upsertConversationHistory(current, conversation) {
  if (!conversation?.id) return current;
  return [conversation, ...current.filter((item) => item.id !== conversation.id)];
}

function cleanAnalysisText(value) {
  return String(value || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/^\s*>+\s*/gm, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripAnalysisSafetyBoilerplate(value) {
  return String(value || "")
    .replace(/analyse ia\s+(?:a|ÃƒÂ |Ã )\s+v(?:e|ÃƒÂ©|Ã©)rifier\s+par\s+le\s+m(?:e|ÃƒÂ©|Ã©)decin\.?/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function cleanAnalysisItem(value) {
  return stripAnalysisSafetyBoilerplate(cleanAnalysisText(value))
    .replace(/\n+/g, " ")
    .replace(/^[\s*â€¢-]*(?:\d+[\).]\s*)?/, "")
    .replace(/^[:;-]\s*/, "")
    .trim();
}

function normalizeAnalysisHeading(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, " ")
    .replace(/[*_`#]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function classifyAnalysisSection(value) {
  const normalized = normalizeAnalysisHeading(value);
  if (!normalized || normalized.length > 90) return "";
  if (/\b(resume|synthese|summary)\b/.test(normalized)) return "summary";
  if (/\b(points?|elements?)\b/.test(normalized) && /\b(importants?|cles?|key)\b/.test(normalized)) return "important_points";
  if (/\b(anomalies?|abnormalit)\b/.test(normalized)) return "possible_abnormalities";
  if (/\b(elements?|signes?)\b/.test(normalized) && /\b(possibles?|suspectes?|verifier|surveiller)\b/.test(normalized)) return "possible_abnormalities";
  if (/\b(donnees?|data|valeurs?|structurees?|structured|extraites?|visibles?)\b/.test(normalized)) return "structured_notes";
  if (/\b(conclusion|recommandations?|avis)\b/.test(normalized)) return "conclusion";
  return "";
}

function preprocessCloudAnalysisText(value) {
  const plainHeadingPattern = /(^|\n|\.\s+)((?:R[eÃ©]sum[eÃ©]|Synth[eÃ¨]se)(?:\s+de\s+l['â€™]analyse)?|Points?\s+importants?|Anomalies?\s+(?:possibles?(?:\s+(?:a|Ã )\s+v[eÃ©]rifier)?|(?:a|Ã )\s+v[eÃ©]rifier)|Donn[eÃ©]es\s+structur[eÃ©]es(?:\s+si\s+visibles?)?|Conclusion|Recommandations?)\s*:?(?=\s|$)/gi;
  return String(value || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\*\*([^*]{2,90})\*\*/g, (match, inner) => classifyAnalysisSection(inner) ? `\n${inner}\n` : inner)
    .replace(/^#{1,6}\s*/gm, "")
    .replace(plainHeadingPattern, (match, prefix, heading) => `${prefix}\n${heading}\n`);
}

function consumeAnalysisSectionPrefix(line) {
  const trimmed = cleanAnalysisText(line).replace(/\n+/g, " ").trim();
  if (!trimmed) return { section: "", rest: "" };
  const directSection = classifyAnalysisSection(trimmed);
  if (directSection && normalizeAnalysisHeading(trimmed).split(" ").length <= 6) {
    return { section: directSection, rest: "" };
  }
  const patterns = [
    { section: "summary", regex: /^(?:r[eÃ©]sum[eÃ©]|synth[eÃ¨]se|summary)(?:\s+(?:medical|m[eÃ©]dical|de\s+l['â€™]analyse))?\s*:?\s*/i },
    { section: "important_points", regex: /^(?:points?|[eÃ©]l[eÃ©]ments?)\s+(?:importants?|cl[eÃ©]s?|key)\s*:?\s*/i },
    { section: "possible_abnormalities", regex: /^(?:anomalies?|signes?|[eÃ©]l[eÃ©]ments?)\s+(?:possibles?(?:\s+(?:a|Ã )\s+v[eÃ©]rifier)?|suspectes?|(?:a|Ã )\s+v[eÃ©]rifier|(?:a|Ã )\s+surveiller)\s*:?\s*/i },
    { section: "structured_notes", regex: /^(?:donn[eÃ©]es?|data|valeurs?)\s+(?:structur[eÃ©]es?|extraites?|visibles?)\s*:?\s*/i },
    { section: "conclusion", regex: /^(?:conclusion|recommandations?|avis)\s*:?\s*/i },
  ];
  for (const item of patterns) {
    const match = trimmed.match(item.regex);
    if (match && match[0].trim()) {
      return { section: item.section, rest: trimmed.slice(match[0].length).trim() };
    }
  }
  return { section: "", rest: trimmed };
}

function splitAnalysisItems(value) {
  const text = cleanAnalysisText(value);
  if (!text) return [];
  const prepared = text
    .replace(/\s+(?=\d+[\).]\s+)/g, "\n")
    .replace(/\s+(?=[*â€¢-]\s+)/g, "\n");
  return prepared
    .split(/\n+/)
    .map(cleanAnalysisItem)
    .filter(Boolean)
    .filter((item) => !classifyAnalysisSection(item));
}

function isAnalysisJunkItem(value) {
  // Local OCR/rule fallback boilerplate that must never appear in a real AI
  // analysis (it gets merged in from the local preview).
  const normalized = normalizeAnalysisHeading(value);
  if (!normalized) return true;
  return /(ocr local indisponible|texte non lisible|aucun texte exploitable|analyse locale limitee|image medicale.*sans texte|analyse visuelle par l ia recommandee|analyse ia a verifier par le medecin)/.test(normalized);
}

function uniqueAnalysisItems(...lists) {
  const seen = new Set();
  return lists
    .flatMap((list) => Array.isArray(list) ? list : [list])
    .flatMap((item) => splitAnalysisItems(item))
    .filter((item) => !isAnalysisJunkItem(item))
    .filter((item) => {
      const key = normalizeAnalysisHeading(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function analysisTextLooksStructured(value) {
  const text = String(value || "");
  if (!text.trim()) return false;
  // Raw JSON object payloads (sometimes prefixed with stray tokens like "son")
  // should be treated as structured so they get parsed instead of shown as-is.
  if (/\{[\s\S]*"(summary|resume|important_points|points_importants|document_type)"\s*:/i.test(text)) return true;
  const boldSections = [...text.matchAll(/\*\*([^*]{2,90})\*\*/g)].some((match) => classifyAnalysisSection(match[1]));
  if (boldSections || /(^|\n)\s*#{1,6}\s+/.test(text)) return true;
  const normalized = normalizeAnalysisHeading(text);
  return /(resume de l analyse|points importants?|anomalies? possibles?|donnees structurees|conclusion)/.test(normalized);
}

const CLINICAL_CHAT_HEADING_SOURCE = [
  "R[e\\u00e9\\u00e8]sum[e\\u00e9](?:\\s+clinique|\\s+m[e\\u00e9]dical)?",
  "Synth[e\\u00e8]se(?:\\s+clinique|\\s+m[e\\u00e9]dicale)?",
  "Conduite\\s+(?:imm[e\\u00e9]diate|propos[e\\u00e9]e?)",
  "[Ee\\u00c9\\u00e9]l[e\\u00e9]ments?\\s+(?:a|\\u00e0)\\s+v[e\\u00e9]rifier",
  "Points?\\s+importants?",
  "Observations?\\s+importantes?",
  "Pr[e\\u00e9]cautions?",
  "Vigilance",
  "Conclusion",
  "Recommandations?",
].join("|");

const CLINICAL_CHAT_HEADING_RE = new RegExp(`(^|\\n|\\.\\s+|\\s{2,})(${CLINICAL_CHAT_HEADING_SOURCE})\\s*:`, "gi");

function cleanChatMarkdownText(value) {
  return String(value || "")
    .replace(/\r\n?/g, "\n")
    .replace(/^```(?:\w+)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .replace(/^\s*>+\s?/gm, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function canonicalClinicalChatHeading(value) {
  const normalized = normalizeAnalysisHeading(value);
  if (!normalized) return "";
  if (/\b(resume|synthese)\b/.test(normalized)) return "Resume clinique";
  if (/conduite.*immediate/.test(normalized)) return "Conduite immediate";
  if (/conduite.*proposee|recommandation|conclusion/.test(normalized)) return "Conduite proposee";
  if (/element.*verifier|a verifier/.test(normalized)) return "Elements a verifier";
  if (/point.*important|observation.*importante/.test(normalized)) return "Points importants";
  if (/precaution|vigilance/.test(normalized)) return "Precautions";
  return "";
}

function normalizeClinicalChatMarkdown(value) {
  let text = cleanChatMarkdownText(value);
  if (!text) return "";
  text = text.replace(CLINICAL_CHAT_HEADING_RE, (match, prefix, heading) => {
    const title = canonicalClinicalChatHeading(heading) || cleanChatMarkdownText(heading);
    const gap = String(prefix || "").includes(".") ? ".\n\n" : "\n\n";
    return `${gap}### ${title}\n`;
  });
  text = text
    .replace(/[ \t]+(?=\d+[\).](?:\s+\S|\s*(?:\n|$)))/g, "\n")
    .replace(/[ \t]+(?=(?:[-*\u2022])\s+\S)/g, "\n")
    .replace(/(^|\n)\s*[*\u2022]\s+/g, "$1- ")
    .replace(/(^|\n)-\s+\*([^*\n]{2,90}:?)\*\s*/g, "$1- **$2** ")
    .replace(/(^|\n)\s*(#{1,6})\s*(.+?)\s*$/gm, (match, prefix, hashes, heading) => {
      const title = canonicalClinicalChatHeading(heading) || cleanChatMarkdownText(heading);
      return `${prefix}### ${title}`;
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text;
}

function renderInlineClinicalMarkdown(text, keyPrefix) {
  const source = String(text || "");
  const nodes = [];
  const pattern = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match;
  let index = 0;
  while ((match = pattern.exec(source))) {
    if (match.index > lastIndex) nodes.push(source.slice(lastIndex, match.index));
    const token = match[0];
    const key = `${keyPrefix}-inline-${index}`;
    if (token.startsWith("**")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    lastIndex = match.index + token.length;
    index += 1;
  }
  if (lastIndex < source.length) nodes.push(source.slice(lastIndex));
  return nodes;
}

function renderInlineClinicalMarkdownWithBreaks(text, keyPrefix) {
  const lines = String(text || "").split("\n");
  const nodes = [];
  lines.forEach((line, index) => {
    if (index > 0) nodes.push(<br key={`${keyPrefix}-br-${index}`} />);
    nodes.push(...renderInlineClinicalMarkdown(line, `${keyPrefix}-${index}`));
  });
  return nodes;
}

function clinicalMarkdownLineType(line) {
  if (/^\s*[-\u2022*]\s+\S/.test(line)) return "ul";
  if (/^\s*\d+[\).]\s*\S/.test(line)) return "ol";
  return "";
}

function clinicalMarkdownListContent(line) {
  return String(line || "")
    .replace(/^\s*[-\u2022*]\s+/, "")
    .replace(/^\s*\d+[\).]\s*/, "")
    .trim();
}

function parseClinicalMarkdownBlocks(value) {
  const lines = normalizeClinicalChatMarkdown(value).split("\n");
  const blocks = [];
  for (let index = 0; index < lines.length;) {
    const line = lines[index].trim();
    if (!line) {
      index += 1;
      continue;
    }
    if (/^\d+[\).]\s*$/.test(line)) {
      index += 1;
      continue;
    }
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    if (heading) {
      blocks.push({ type: "heading", text: heading[1].trim() });
      index += 1;
      continue;
    }
    const implicitHeading = line.match(/^(.{2,80}):$/);
    const implicitTitle = implicitHeading ? canonicalClinicalChatHeading(implicitHeading[1]) : "";
    if (implicitTitle) {
      blocks.push({ type: "heading", text: implicitTitle });
      index += 1;
      continue;
    }
    const listType = clinicalMarkdownLineType(line);
    if (listType) {
      const items = [];
      while (index < lines.length && clinicalMarkdownLineType(lines[index].trim()) === listType) {
        const content = clinicalMarkdownListContent(lines[index]);
        if (content) items.push(content);
        index += 1;
      }
      if (items.length) blocks.push({ type: listType, items });
      continue;
    }
    const paragraph = [];
    while (index < lines.length) {
      const current = lines[index].trim();
      if (!current || /^#{1,6}\s+/.test(current) || clinicalMarkdownLineType(current)) break;
      paragraph.push(current);
      index += 1;
    }
    if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join("\n") });
  }
  return blocks;
}

function ClinicalMarkdown({ text, className = "" }) {
  const blocks = parseClinicalMarkdownBlocks(text);
  return (
    <div className={["clinical-md", className].filter(Boolean).join(" ")}>
      {blocks.map((block, index) => {
        const key = `clinical-md-${index}`;
        if (block.type === "heading") {
          return <h4 key={key}>{renderInlineClinicalMarkdown(block.text, key)}</h4>;
        }
        if (block.type === "ul") {
          return (
            <ul key={key}>
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-${itemIndex}`}>{renderInlineClinicalMarkdownWithBreaks(item, `${key}-${itemIndex}`)}</li>
              ))}
            </ul>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={key}>
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-${itemIndex}`}>{renderInlineClinicalMarkdownWithBreaks(item, `${key}-${itemIndex}`)}</li>
              ))}
            </ol>
          );
        }
        return <p key={key}>{renderInlineClinicalMarkdownWithBreaks(block.text, key)}</p>;
      })}
    </div>
  );
}

function sanitizeJsonLikeText(input) {
  // Models sometimes return JSON with JS-style comments (// ... or /* ... */)
  // and trailing commas, which makes JSON.parse throw and the whole structured
  // response leak into the summary box as raw text. Strip them safely without
  // touching content inside string literals.
  const text = String(input || "");
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === "/" && next === "/") {
      // Skip a line comment. It normally ends at a newline, but single-line
      // JSON payloads may run the comment until the JSON structure resumes,
      // so also stop at the next structural token (closing quote/brace/bracket).
      i += 2;
      while (i < text.length && !["\n", '"', "}", "]"].includes(text[i])) i += 1;
      i -= 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i + 1 < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  // Drop trailing commas before a closing brace/bracket.
  return out.replace(/,(\s*[}\]])/g, "$1");
}

function parseJsonLoose(jsonText) {
  try {
    return JSON.parse(jsonText);
  } catch {}
  try {
    return JSON.parse(sanitizeJsonLikeText(jsonText));
  } catch {}
  return null;
}

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function jsonObjectCandidate(text) {
  const raw = String(text || "").replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const start = raw.indexOf("{");
  if (start < 0) return "";
  const end = raw.lastIndexOf("}");
  return end > start ? raw.slice(start, end + 1) : raw.slice(start);
}

function partialJsonStringField(source, ...keys) {
  const text = String(source || "");
  for (const key of keys) {
    const match = new RegExp(`"${escapeRegExp(key)}"\\s*:\\s*"`, "i").exec(text);
    if (!match) continue;
    let out = "";
    let escaped = false;
    for (let i = match.index + match[0].length; i < text.length; i++) {
      const ch = text[i];
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        try {
          return JSON.parse(`"${out.replace(/"/g, '\\"')}"`);
        } catch {
          return out;
        }
      }
      out += ch;
    }
    return out.trim();
  }
  return "";
}

function partialJsonNumberField(source, key) {
  const match = new RegExp(`"${escapeRegExp(key)}"\\s*:\\s*([0-9]+(?:[\\.,][0-9]+)?)`, "i").exec(String(source || ""));
  if (!match) return null;
  const number = Number(match[1].replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

function jsonValueSource(source, key) {
  const text = String(source || "");
  const match = new RegExp(`"${escapeRegExp(key)}"\\s*:\\s*`, "i").exec(text);
  if (!match) return "";
  const start = match.index + match[0].length;
  const opener = text[start];
  const closer = opener === "[" ? "]" : opener === "{" ? "}" : "";
  if (!closer) return "";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === opener) depth += 1;
    else if (ch === closer) {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return "";
}

function partialJsonArrayField(source, ...keys) {
  for (const key of keys) {
    const valueSource = jsonValueSource(source, key);
    if (!valueSource) continue;
    const parsed = parseJsonLoose(valueSource);
    if (Array.isArray(parsed)) return parsed;
  }
  return [];
}

function partialJsonObjectField(source, ...keys) {
  for (const key of keys) {
    const valueSource = jsonValueSource(source, key);
    if (!valueSource) continue;
    const parsed = parseJsonLoose(valueSource);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  }
  return null;
}

function parsedCloudObjectFromText(value) {
  const source = jsonObjectCandidate(value);
  if (!source || !/"(?:summary|resume|important_points|points_importants|document_type|type_de_document)"\s*:/i.test(source)) return null;
  const parsed = parseJsonLoose(source);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  return {
    category: partialJsonStringField(source, "category", "categorie"),
    document_type: partialJsonStringField(source, "document_type", "type_de_document"),
    summary: partialJsonStringField(source, "summary", "resume", "resume_medical"),
    important_points: partialJsonArrayField(source, "important_points", "points_importants", "points"),
    possible_abnormalities: partialJsonArrayField(source, "possible_abnormalities", "anomalies_possibles", "possible_risks"),
    structured_notes: partialJsonArrayField(source, "structured_notes", "notes_structurees"),
    key_values: partialJsonArrayField(source, "key_values"),
    extracted_values: partialJsonArrayField(source, "extracted_values"),
    structured: partialJsonObjectField(source, "structured"),
    recommendation: partialJsonStringField(source, "recommendation", "conclusion"),
    risk_level: partialJsonStringField(source, "risk_level", "niveau_urgence"),
    confidence: partialJsonNumberField(source, "confidence"),
  };
}

function entriesToAnalysisItems(value) {
  // Accept arrays (already correct) or plain objects ({ "HR": "76 bpm", ... })
  // and turn the latter into the array shape the UI expects.
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    return Object.entries(value).map(([key, raw]) => {
      const val = raw && typeof raw === "object" ? JSON.stringify(raw) : String(raw ?? "");
      return { key, label: key, analyte: key, name: key, value: val };
    });
  }
  return [];
}

function parseCloudAnalysisText(value) {
  const raw = preprocessCloudAnalysisText(value);
  const parsed = parsedCloudObjectFromText(raw);
  if (parsed && typeof parsed === "object") {
      const documentType = cleanAnalysisItem(parsed.document_type || parsed.type_de_document || "");
      return {
        category: normalizeAnalysisCategory(parsed.category, documentType),
        structured: parsed.structured && typeof parsed.structured === "object" ? parsed.structured : null,
        document_type: documentType,
        summary: cleanAnalysisItem(parsed.summary || parsed.resume || parsed.resume_medical || ""),
        important_points: uniqueAnalysisItems(parsed.important_points || parsed.points_importants || parsed.points || []),
        possible_abnormalities: uniqueAnalysisItems(parsed.possible_abnormalities || parsed.anomalies_possibles || parsed.possible_risks || []),
        structured_notes: uniqueAnalysisItems(parsed.structured_notes || parsed.notes_structurees || []),
        key_values: entriesToAnalysisItems(parsed.key_values),
        extracted_values: entriesToAnalysisItems(parsed.extracted_values),
        conclusion: cleanAnalysisItem(parsed.recommendation || parsed.conclusion || ""),
        risk_level: parsed.risk_level || "",
        confidence: parsed.confidence,
      };
  }
  const buffers = {
    summary: [],
    important_points: [],
    possible_abnormalities: [],
    structured_notes: [],
    conclusion: [],
  };
  let section = "summary";
  const lines = preprocessCloudAnalysisText(value)
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    const next = consumeAnalysisSectionPrefix(line);
    if (next.section) {
      section = next.section;
      if (next.rest) buffers[section].push(next.rest);
      continue;
    }
    buffers[section].push(next.rest || line);
  }

  return {
    category: "other",
    structured: null,
    document_type: "",
    summary: cleanAnalysisItem(buffers.summary.join(" ")),
    important_points: uniqueAnalysisItems(buffers.important_points.join("\n")),
    possible_abnormalities: uniqueAnalysisItems(buffers.possible_abnormalities.join("\n")),
    structured_notes: uniqueAnalysisItems(buffers.structured_notes.join("\n")),
    key_values: [],
    extracted_values: [],
    conclusion: cleanAnalysisItem(buffers.conclusion.join(" ")),
    risk_level: "",
    confidence: null,
  };
}

function formatClinicalAssistantReply(value) {
  const text = cloudResponseText(value);
  if (!analysisTextLooksStructured(text) && !jsonObjectCandidate(text)) return normalizeClinicalChatMarkdown(text);
  const parsed = parseCloudAnalysisText(text);
  const blocks = [];
  if (parsed.document_type) blocks.push(`### Document identifie\n${parsed.document_type}`);
  if (parsed.summary) blocks.push(`### Resume clinique\n${normalizeClinicalChatMarkdown(parsed.summary)}`);
  if (parsed.important_points.length) {
    blocks.push(`### Points importants\n${parsed.important_points.map((item) => `- ${normalizeClinicalChatMarkdown(item)}`).join("\n")}`);
  }
  if (parsed.possible_abnormalities.length) {
    blocks.push(`### Elements a verifier\n${parsed.possible_abnormalities.map((item) => `- ${normalizeClinicalChatMarkdown(item)}`).join("\n")}`);
  }
  if (parsed.conclusion) blocks.push(`### Conduite proposee\n${normalizeClinicalChatMarkdown(parsed.conclusion)}`);
  const rendered = blocks.filter(Boolean).join("\n\n").trim();
  return rendered || normalizeClinicalChatMarkdown(text);
}

function collectParsedAnalysis(analysis, payload = {}) {
  const parsed = {
    summary: "",
    important_points: [],
    possible_abnormalities: [],
    structured_notes: [],
    conclusion: "",
  };
  const addSource = (source, force = false) => {
    if (!source || (!force && !analysisTextLooksStructured(source))) return;
    const next = parseCloudAnalysisText(source);
    if (!parsed.summary && next.summary) parsed.summary = next.summary;
    if (!parsed.conclusion && next.conclusion) parsed.conclusion = next.conclusion;
    parsed.important_points.push(...next.important_points);
    parsed.possible_abnormalities.push(...next.possible_abnormalities);
    parsed.structured_notes.push(...next.structured_notes);
  };

  addSource(analysis?.validated_summary);
  addSource(analysis?.summary);
  addSource(payload.summary);
  (payload.important_points || []).forEach((item) => addSource(item));
  (payload.possible_abnormalities || []).forEach((item) => addSource(item));
  if (payload.cloud_response) addSource(cloudResponseText(payload.cloud_response), true);

  return {
    ...parsed,
    important_points: uniqueAnalysisItems(parsed.important_points),
    possible_abnormalities: uniqueAnalysisItems(parsed.possible_abnormalities),
    structured_notes: uniqueAnalysisItems(parsed.structured_notes),
  };
}

function displayAnalysisSummary(analysis, payload = {}) {
  const primary = analysis?.validated_summary || analysis?.summary || payload.summary || "";
  const parsedPrimary = parseCloudAnalysisText(primary);
  const parsedSources = collectParsedAnalysis(analysis, payload);
  return parsedPrimary.summary || parsedSources.summary || cleanAnalysisItem(primary);
}

function displayImportantPoints(payload = {}, analysis = null) {
  const parsedSources = collectParsedAnalysis(analysis, payload);
  const directPoints = (payload.important_points || []).flatMap((item) => {
    if (analysisTextLooksStructured(item)) return parseCloudAnalysisText(item).important_points;
    return splitAnalysisItems(item);
  });
  return uniqueAnalysisItems(parsedSources.important_points, directPoints);
}

function displayPossibleAbnormalities(payload = {}, analysis = null) {
  const parsedSources = collectParsedAnalysis(analysis, payload);
  const directItems = (payload.possible_abnormalities || []).flatMap((item) => {
    if (analysisTextLooksStructured(item)) return parseCloudAnalysisText(item).possible_abnormalities;
    return splitAnalysisItems(item);
  });
  return uniqueAnalysisItems(parsedSources.possible_abnormalities, directItems);
}

function displayAnalysisRecommendation(payload = {}, analysis = null) {
  if (payload.recommendation && !analysisTextLooksStructured(payload.recommendation)) {
    return cleanAnalysisItem(payload.recommendation);
  }
  const parsedRecommendation = payload.recommendation ? parseCloudAnalysisText(payload.recommendation).conclusion : "";
  const parsedSources = collectParsedAnalysis(analysis, payload);
  return parsedRecommendation || parsedSources.conclusion || aiSafetyWarning;
}

function doctorCloudRequiredMessage() {
  return "Connectez l'IA Cloud avec votre Doctor ID/secret dans IA & limites.";
}

function getAnalysisCategory(analysis, payload = {}) {
  const fromPayload = payload.category || analysis?.category;
  return normalizeAnalysisCategory(fromPayload, analysis?.document_type || payload.document_type);
}

function getAnalysisStructured(payload = {}) {
  const structured = payload.structured;
  return structured && typeof structured === "object" ? structured : null;
}

function asList(value) {
  if (Array.isArray(value)) return value.filter((item) => item !== null && item !== undefined && String(item).trim() !== "");
  if (value === null || value === undefined || String(value).trim() === "") return [];
  return [value];
}

function hasText(value) {
  return value !== null && value !== undefined && String(value).trim() !== "";
}

function StructuredField({ label, value }) {
  if (!hasText(value)) return null;
  return (
    <div className="ai-struct-field">
      <small>{label}</small>
      <strong>{String(value)}</strong>
    </div>
  );
}

function flagClass(flag) {
  const f = normalizeAnalysisHeading(flag);
  if (/critique|critical/.test(f)) return "is-critical";
  if (/haut|high|eleve|\bsup\b/.test(f)) return "is-high";
  if (/bas|low|\binf\b/.test(f)) return "is-low";
  return "is-normal";
}

// Renders the category-specific structured block. Returns null when there is no
// usable structured data so the generic sections still show.
function StructuredAnalysisView({ category, structured }) {
  if (!structured || typeof structured !== "object") return null;

  if (category === "ecg") {
    const intervals = structured.intervals && typeof structured.intervals === "object" ? structured.intervals : {};
    const intervalEntries = Object.entries(intervals).filter(([, v]) => hasText(v));
    const hasAny = hasText(structured.rhythm) || hasText(structured.heart_rate) || hasText(structured.axis)
      || hasText(structured.conduction) || hasText(structured.interpretation) || intervalEntries.length;
    if (!hasAny) return null;
    return (
      <div className="ai-struct ai-struct--ecg">
        <div className="ai-struct-grid">
          <StructuredField label="Rythme" value={structured.rhythm} />
          <StructuredField label="FrÃ©quence" value={structured.heart_rate} />
          <StructuredField label="Axe" value={structured.axis} />
          <StructuredField label="Conduction" value={structured.conduction} />
        </div>
        {intervalEntries.length > 0 && (
          <div className="ai-struct-intervals">
            {intervalEntries.map(([key, val]) => (
              <div key={key} className="ai-struct-interval">
                <small>{key}</small>
                <strong>{String(val)}</strong>
              </div>
            ))}
          </div>
        )}
        {hasText(structured.interpretation) && (
          <p className="ai-struct-note"><Activity size={13} /> {structured.interpretation}</p>
        )}
      </div>
    );
  }

  if (category === "imaging") {
    const findings = asList(structured.findings);
    const measurements = Array.isArray(structured.measurements) ? structured.measurements.filter((m) => m && (hasText(m.label) || hasText(m.value))) : [];
    const hasAny = hasText(structured.modality) || hasText(structured.region) || hasText(structured.technique)
      || hasText(structured.impression) || findings.length || measurements.length;
    if (!hasAny) return null;
    return (
      <div className="ai-struct ai-struct--imaging">
        <div className="ai-struct-grid">
          <StructuredField label="ModalitÃ©" value={structured.modality} />
          <StructuredField label="RÃ©gion" value={structured.region} />
          <StructuredField label="Technique" value={structured.technique} />
        </div>
        {findings.length > 0 && (
          <div className="ai-struct-list">
            <small className="ai-struct-list__title">Observations</small>
            {findings.map((item, index) => (
              <div key={index} className="ai-struct-list__item"><Eye size={13} /> {String(item)}</div>
            ))}
          </div>
        )}
        {measurements.length > 0 && (
          <div className="ai-struct-chips">
            {measurements.map((m, index) => (
              <div key={index} className="ai-struct-chip">
                <small>{m.label}</small>
                <strong>{m.value}{hasText(m.unit) ? ` ${m.unit}` : ""}</strong>
              </div>
            ))}
          </div>
        )}
        {hasText(structured.impression) && (
          <p className="ai-struct-note"><Scan size={13} /> {structured.impression}</p>
        )}
      </div>
    );
  }

  if (category === "biology") {
    const panels = Array.isArray(structured.panels) ? structured.panels.filter((p) => p && Array.isArray(p.results) && p.results.length) : [];
    if (!panels.length) return null;
    return (
      <div className="ai-struct ai-struct--biology">
        {panels.map((panel, pIndex) => (
          <div key={pIndex} className="ai-struct-panel">
            {hasText(panel.name) && <div className="ai-struct-panel__title"><FlaskConical size={13} /> {panel.name}</div>}
            <div className="ai-struct-table-wrap">
              <table className="ai-struct-table">
                <thead><tr><th>Analyte</th><th>Valeur</th><th>UnitÃ©</th><th>RÃ©fÃ©rence</th><th>Ã‰tat</th></tr></thead>
                <tbody>
                  {panel.results.filter((r) => r && (hasText(r.analyte) || hasText(r.value))).map((r, rIndex) => (
                    <tr key={rIndex} className={flagClass(r.flag)}>
                      <td>{r.analyte || "-"}</td>
                      <td><strong>{r.value || "-"}</strong></td>
                      <td>{r.unit || "-"}</td>
                      <td>{r.reference_range || "-"}</td>
                      <td><span className={`ai-struct-flag ${flagClass(r.flag)}`}>{r.flag || "normal"}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (category === "prescription") {
    const meds = Array.isArray(structured.medications) ? structured.medications.filter((m) => m && hasText(m.name)) : [];
    const instructions = asList(structured.instructions);
    if (!meds.length && !instructions.length) return null;
    return (
      <div className="ai-struct ai-struct--prescription">
        {meds.length > 0 && (
          <div className="ai-struct-meds">
            {meds.map((m, index) => (
              <div key={index} className="ai-struct-med">
                <div className="ai-struct-med__name"><Pill size={14} /> {m.name}</div>
                <div className="ai-struct-med__meta">
                  {hasText(m.dosage) && <span>{m.dosage}</span>}
                  {hasText(m.frequency) && <span>{m.frequency}</span>}
                  {hasText(m.duration) && <span>{m.duration}</span>}
                  {hasText(m.route) && <span>{m.route}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
        {instructions.length > 0 && (
          <div className="ai-struct-list">
            <small className="ai-struct-list__title">Instructions</small>
            {instructions.map((item, index) => (
              <div key={index} className="ai-struct-list__item"><Info size={13} /> {String(item)}</div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (category === "report") {
    const sections = Array.isArray(structured.sections) ? structured.sections.filter((s) => s && (hasText(s.title) || hasText(s.content))) : [];
    const diagnoses = asList(structured.diagnoses);
    const hasAny = sections.length || diagnoses.length || hasText(structured.conclusion);
    if (!hasAny) return null;
    return (
      <div className="ai-struct ai-struct--report">
        {diagnoses.length > 0 && (
          <div className="ai-struct-chips">
            {diagnoses.map((d, index) => (
              <div key={index} className="ai-struct-chip ai-struct-chip--diag"><Stethoscope size={12} /> {String(d)}</div>
            ))}
          </div>
        )}
        {sections.map((s, index) => (
          <div key={index} className="ai-struct-section">
            {hasText(s.title) && <div className="ai-struct-section__title">{s.title}</div>}
            {hasText(s.content) && <p>{s.content}</p>}
          </div>
        ))}
        {hasText(structured.conclusion) && (
          <p className="ai-struct-note"><FileCheck size={13} /> {structured.conclusion}</p>
        )}
      </div>
    );
  }

  // other / fallback
  const fields = Array.isArray(structured.fields) ? structured.fields.filter((f) => f && (hasText(f.label) || hasText(f.value))) : [];
  if (!fields.length) return null;
  return (
    <div className="ai-struct ai-struct--other">
      <div className="ai-struct-grid">
        {fields.map((f, index) => (
          <StructuredField key={index} label={f.label} value={f.value} />
        ))}
      </div>
    </div>
  );
}

function AnalysisCategoryBadge({ category }) {
  const cfg = analysisCategoryConfig(category);
  const Icon = cfg.icon || ClipboardList;
  return (
    <span className="ai-category-badge" style={{ "--cat-accent": cfg.accent }}>
      <Icon size={13} /> {cfg.label}
    </span>
  );
}

const DEFAULT_UPLOAD_DOCUMENT_TYPE = "Document medical";
const CLOUD_IMAGE_INLINE_MAX_BYTES = 4 * 1024 * 1024;
const CLOUD_DOCUMENT_INLINE_MAX_BYTES = 8 * 1024 * 1024;
const CLOUD_IMAGE_MAX_EDGE = 2200;

// Canonical medical-document categories. The "category" key returned by the AI
// drives which structured view the frontend renders. Each entry documents the
// expected shape of the `structured` object so the prompt and UI stay in sync.
const ANALYSIS_CATEGORIES = {
  ecg: {
    label: "ECG / Ã‰lectrocardiogramme",
    icon: Activity,
    accent: "#dc2626",
    keywords: ["ecg", "electrocardiogramme", "Ã©lectrocardiogramme", "holter", "rythme"],
    structured: '{"rhythm": string, "heart_rate": string, "intervals": {"P": string, "PR": string, "QRS": string, "QT": string, "QTc": string}, "axis": string, "conduction": string, "interpretation": string}',
  },
  imaging: {
    label: "Imagerie (Radio, Scanner, IRM, Ã‰cho)",
    icon: Scan,
    accent: "#7c3aed",
    keywords: ["radio", "radiographie", "scanner", "ct", "irm", "mri", "echo", "Ã©chographie", "echographie", "imagerie", "mammographie", "doppler"],
    structured: '{"modality": string, "region": string, "technique": string, "findings": [string], "impression": string, "measurements": [{"label": string, "value": string, "unit": string}]}',
  },
  biology: {
    label: "Biologie / Laboratoire",
    icon: FlaskConical,
    accent: "#0891b2",
    keywords: ["biolog", "laboratoire", "labo", "analyse de sang", "bilan", "serolog", "hematolog", "glycemie", "cholesterol"],
    structured: '{"panels": [{"name": string, "results": [{"analyte": string, "value": string, "unit": string, "reference_range": string, "flag": "normal"|"bas"|"haut"|"critique"}]}]}',
  },
  prescription: {
    label: "Ordonnance / Prescription",
    icon: Pill,
    accent: "#16a34a",
    keywords: ["ordonnance", "prescription", "traitement", "posologie", "medicament", "mÃ©dicament"],
    structured: '{"medications": [{"name": string, "dosage": string, "frequency": string, "duration": string, "route": string}], "instructions": [string]}',
  },
  report: {
    label: "Compte rendu / Courrier",
    icon: FileText,
    accent: "#2563eb",
    keywords: ["compte rendu", "compte-rendu", "courrier", "consultation", "hospitalisation", "operatoire", "opÃ©ratoire", "lettre"],
    structured: '{"sections": [{"title": string, "content": string}], "diagnoses": [string], "conclusion": string}',
  },
  other: {
    label: "Autre document medical",
    icon: ClipboardList,
    accent: "#64748b",
    keywords: [],
    structured: '{"fields": [{"label": string, "value": string}]}',
  },
};

const ANALYSIS_CATEGORY_ORDER = ["ecg", "imaging", "biology", "prescription", "report", "other"];

function normalizeAnalysisCategory(value, documentType = "") {
  const raw = normalizeAnalysisHeading(`${value || ""} ${documentType || ""}`);
  if (!raw) return "other";
  if (ANALYSIS_CATEGORIES[raw]) return raw;
  for (const key of ANALYSIS_CATEGORY_ORDER) {
    const cfg = ANALYSIS_CATEGORIES[key];
    if (cfg.keywords.some((kw) => raw.includes(normalizeAnalysisHeading(kw)))) return key;
  }
  return "other";
}

function analysisCategoryConfig(category) {
  return ANALYSIS_CATEGORIES[category] || ANALYSIS_CATEGORIES.other;
}

function buildDocumentAnalysisPrompt(doc, analysisMode, { hasAttachment, values, rawOcr }) {
  const categoryDocs = ANALYSIS_CATEGORY_ORDER
    .map((key) => `- "${key}" (${ANALYSIS_CATEGORIES[key].label}): structured = ${ANALYSIS_CATEGORIES[key].structured}`)
    .join("\n");
  return [
    "Tu es un assistant medical expert charge d'analyser TOUT type de document medical (image, photo, scan ou PDF) pour aider un medecin. Tu n'es pas un simple OCR: tu observes, tu comprends et tu commentes cliniquement.",
    "Identifie toi-meme la nature reelle du document a partir de son contenu visible (ne fais pas confiance au type declare).",
    hasAttachment
      ? "Le document est joint. Analyse-le VISUELLEMENT en detail (structures, trace, densites, alignements, mesures, annotations) meme s'il ne contient aucun texte lisible. Ne reponds JAMAIS que l'image est non exploitable: decris precisement ce que tu observes."
      : "Aucune piece n'est jointe: base-toi sur le texte OCR fourni.",
    "Reste prudent et clinique. Tu ne poses jamais de diagnostic definitif et tu ne prescris jamais: le medecin valide.",
    "",
    "Tu DOIS classer le document dans EXACTEMENT une de ces categories (champ \"category\"):",
    categoryDocs,
    "",
    "Reponds STRICTEMENT avec un seul objet JSON valide. Aucune phrase avant ou apres, aucune balise Markdown (pas de ```), aucun commentaire // ou /* */, aucune virgule finale.",
    "Schema commun obligatoire:",
    '{',
    '  "category": une des cles ci-dessus,',
    '  "document_type": string (libelle lisible, ex: "Radiographie du thorax"),',
    '  "summary": string (3 a 6 phrases, synthese clinique riche et specifique au document observe),',
    '  "important_points": [string, ... au moins 3 points cliniques concrets et specifiques],',
    '  "possible_abnormalities": [string, ...],',
    '  "recommendation": string,',
    '  "risk_level": "faible" | "moyen" | "eleve",',
    '  "confidence": number entre 0 et 1,',
    '  "key_values": [{"key": string, "value": string, "unit": string}],',
    '  "extracted_values": [{"analyte": string, "value": string, "unit": string, "reference_range": string, "flag": string}],',
    '  "structured": objet dont la forme depend de la categorie (voir ci-dessus)',
    '}',
    "Le champ \"structured\" doit suivre exactement la forme indiquee pour la categorie choisie. Laisse une valeur vide (\"\" ou []) si une information n'est pas visible, mais ne supprime pas les cles.",
    "Les important_points doivent etre specifiques au contenu (jamais generiques, jamais de mention d'OCR indisponible).",
    "",
    `Nom du fichier: ${doc?.original_name || "inconnu"}`,
    `Mode d'analyse demande: ${analysisMode} (short = concis, detailed = plus developpe mais clinique).`,
    values?.length ? `Valeurs deja extraites localement (indicatif): ${JSON.stringify(values.slice(0, 40))}` : null,
    rawOcr ? `Texte OCR disponible:\n${String(rawOcr).slice(0, 10000)}` : null,
  ].filter((line) => line !== null && line !== undefined).join("\n");
}


function cloudActionTypeForDocument(doc) {
  const mime = String(doc?.mime_type || "").toLowerCase();
  const name = String(doc?.original_name || "").toLowerCase();
  return mime.startsWith("image/") || /\.(png|jpe?g|webp|bmp|gif|tiff?)$/.test(name) ? "image_analysis" : "pdf_analysis";
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Lecture image impossible"));
    reader.readAsDataURL(blob);
  });
}

function loadBlobImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = document.createElement("img");
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Image non lisible par le navigateur"));
    };
    image.src = url;
  });
}

async function imageBlobToCloudDataUrl(blob) {
  if (blob.size <= CLOUD_IMAGE_INLINE_MAX_BYTES && /^image\/(png|jpe?g|webp)$/i.test(blob.type || "")) {
    return blobToDataUrl(blob);
  }
  try {
    const image = await loadBlobImage(blob);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) return blobToDataUrl(blob);
    const scale = Math.min(1, CLOUD_IMAGE_MAX_EDGE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return blobToDataUrl(blob);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const compressed = await new Promise((resolve) => {
      if (canvas.toBlob) canvas.toBlob(resolve, "image/jpeg", 0.92);
      else resolve(null);
    });
    return compressed ? blobToDataUrl(compressed) : canvas.toDataURL("image/jpeg", 0.92);
  } catch {
    return blobToDataUrl(blob);
  }
}

async function documentAttachmentPartsForCloud(doc) {
  const mime = String(doc?.mime_type || "").toLowerCase();
  const name = String(doc?.original_name || "").toLowerCase();
  if (!doc?.id || /\.(dcm|dicom)$/.test(name)) return [];
  const imageByName = /\.(png|jpe?g|webp|bmp|gif|tiff?)$/.test(name);
  const supported = mime.startsWith("image/") || imageByName || mime.includes("pdf") || name.endsWith(".pdf");
  if (!supported) return [];
  // Bypass the HTTP cache: the same URL is also loaded via <img>/<iframe>
  // (no-CORS), and reusing that cached response here would drop the CORS
  // headers and trigger "No 'Access-Control-Allow-Origin'" errors.
  const response = await fetch(`${apiBase}/api/documents/${doc.id}`, { cache: "no-store", mode: "cors" });
  if (!response.ok) throw new Error("Impossible de charger le document pour l'analyse Cloud.");
  const blob = await response.blob();
  const blobType = String(blob.type || mime).toLowerCase();
  if (blobType.startsWith("image/") || imageByName) {
    const url = await imageBlobToCloudDataUrl(blob);
    return [{
      type: "image_url",
      image_url: { url, detail: "high" },
    }];
  }
  if ((blobType.includes("pdf") || name.endsWith(".pdf")) && blob.size <= CLOUD_DOCUMENT_INLINE_MAX_BYTES) {
    const url = await blobToDataUrl(blob);
    return [{
      type: "input_file",
      file: {
        filename: doc?.original_name || "document.pdf",
        url,
      },
    }];
  }
  return [];
}

async function analyzeDocumentWithDoctorCloud(doc, localAnalysis, analysisMode = "short") {
  const payload = getAnalysisPayload(localAnalysis);
  const values = getAnalysisValues(localAnalysis);
  const rawOcr = payload.raw_ocr || localAnalysis?.raw_ocr || "";
  const attachmentParts = await documentAttachmentPartsForCloud(doc);
  const hasAttachment = attachmentParts.length > 0;
  const prompt = buildDocumentAnalysisPrompt(doc, analysisMode, { hasAttachment, values, rawOcr });
  const cloudInput = hasAttachment
    ? [{ role: "user", content: [{ type: "text", text: prompt }, ...attachmentParts] }]
    : prompt;
  const maxTokens = analysisMode === "detailed" ? 2600 : analysisMode === "normal" ? 2200 : 1800;
  const cloudResult = await cloudAi.chat(cloudInput, cloudActionTypeForDocument(doc), maxTokens);
  const cloudText = cloudResponseText(cloudResult);
  const parsedCloud = parseCloudAnalysisText(cloudText);
  const summary = parsedCloud.summary || cleanAnalysisItem(cloudText);
  const category = normalizeAnalysisCategory(parsedCloud.category, parsedCloud.document_type || payload.document_type || doc?.type_document);
  return {
    category,
    structured: parsedCloud.structured || null,
    document_type: parsedCloud.document_type || payload.document_type || DEFAULT_UPLOAD_DOCUMENT_TYPE,
    analysis_mode: analysisMode,
    summary,
    raw_ocr: rawOcr,
    important_points: uniqueAnalysisItems(parsedCloud.important_points, payload.important_points),
    possible_abnormalities: uniqueAnalysisItems(parsedCloud.possible_abnormalities, payload.possible_abnormalities),
    structured_notes: parsedCloud.structured_notes,
    key_values: parsedCloud.key_values?.length ? parsedCloud.key_values : (payload.key_values || []),
    recommendation: parsedCloud.conclusion || payload.recommendation || aiSafetyWarning,
    extracted_values: parsedCloud.extracted_values?.length ? parsedCloud.extracted_values : values,
    risk_level: parsedCloud.risk_level || localAnalysis?.risk_level || payload.risk_level || "faible",
    cloud_response: cloudResult,
  };
}

function getAnalysisPayload(analysis) {
  if (!analysis) return {};
  const validated = analysis.validated_extracted_json;
  if (validated && typeof validated === "object" && Object.keys(validated).length) return validated;
  const extracted = analysis.extracted_json;
  return extracted && typeof extracted === "object" ? extracted : {};
}

function getAnalysisValues(analysis) {
  const fromRows = (analysis?.lab_values || []).map((item) => ({
    id: item.id,
    analyte: item.analyte || "",
    value: item.value || "",
    unit: item.unit || "",
    reference_range: item.reference_range || "",
    abnormal_flag: item.abnormal_flag || ""
  }));
  if (fromRows.length) return fromRows;
  return entriesToAnalysisItems(getAnalysisPayload(analysis).extracted_values).map((item) => ({
    id: item.id,
    analyte: item.analyte || item.key || item.label || "",
    value: item.value || "",
    unit: item.unit || "",
    reference_range: item.reference_range || "",
    abnormal_flag: item.abnormal_flag || ""
  }));
}

function getAnalysisKeyValues(analysis, fallbackValues = []) {
  const payload = getAnalysisPayload(analysis);
  const direct = entriesToAnalysisItems(payload.key_values);
  const normalized = direct.map((item) => ({
    key: item.key || item.label || item.name || item.analyte || "",
    value: item.value || item.valeur || "",
    unit: item.unit || item.unite || "",
    explanation: item.explanation || item.explication || item.note || ""
  })).filter((item) => item.key && item.value);
  if (normalized.length) return normalized;
  return (fallbackValues || []).map((item) => ({
    key: item.analyte || "",
    value: item.value || "",
    unit: item.unit || "",
    explanation: item.reference_range || item.abnormal_flag || ""
  })).filter((item) => item.key && item.value);
}

function riskClass(value) {
  const normalized = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (["eleve", "high", "danger"].includes(normalized)) return "high";
  if (["moyen", "moderate", "medium"].includes(normalized)) return "moderate";
  if (["faible", "low"].includes(normalized)) return "low";
  return "n-a";
}

const trackedClinicalOrder = ["poids", "taille", "imc", "tour_de_taille", "tas", "tad", "fc", "glycemie", "hba1c"];
const trackedClinicalLabels = {
  poids: "Poids",
  taille: "Taille",
  imc: "IMC",
  tour_de_taille: "Tour de taille",
  tas: "TAS",
  tad: "TAD",
  fc: "FC",
  hba1c: "HbA1c",
  glycemie: "Glycemie",
};

function normalizeClinicalAnalyte(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/-/g, " ")
    .replace(/[^a-z0-9/% ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTrackedClinicalValues(values) {
  const found = new Map();
  (values || []).forEach((item) => {
    const analyte = normalizeClinicalAnalyte(item?.analyte);
    const rawValue = String(item?.value || "").trim();
    if (!rawValue) return;
    if (["ta", "tension", "tension arterielle", "blood pressure"].includes(analyte)) {
      const match = rawValue.match(/(\d{2,3})\s*[/\-]\s*(\d{2,3})/);
      if (match) {
        found.set("tas", { key: "tas", label: "TAS", value: match[1], unit: "mmHg", source: item.analyte || "TA" });
        found.set("tad", { key: "tad", label: "TAD", value: match[2], unit: "mmHg", source: item.analyte || "TA" });
      }
      return;
    }
    const aliases = {
      poids: "poids",
      weight: "poids",
      taille: "taille",
      height: "taille",
      imc: "imc",
      bmi: "imc",
      "tour de taille": "tour_de_taille",
      "perimetre abdominal": "tour_de_taille",
      "perimetre ombilical": "tour_de_taille",
      waist: "tour_de_taille",
      hba1c: "hba1c",
      "hb a1c": "hba1c",
      "hemoglobine glyquee": "hba1c",
      glucose: "glycemie",
      glycemie: "glycemie",
      "glycemie a jeun": "glycemie",
      tas: "tas",
      pas: "tas",
      sbp: "tas",
      tad: "tad",
      pad: "tad",
      dbp: "tad",
      fc: "fc",
      hr: "fc",
      "frequence cardiaque": "fc",
      pouls: "fc"
    };
    const key = aliases[analyte];
    if (!key) return;
    found.set(key, {
      key,
      label: trackedClinicalLabels[key],
      value: rawValue,
      unit: String(item?.unit || "").trim(),
      source: item?.analyte || trackedClinicalLabels[key]
    });
  });
  return trackedClinicalOrder.map((key) => found.get(key)).filter(Boolean);
}

function riskLevelClass(level) {
  const normalized = String(level || "").toLowerCase().replace("Ã©", "e");
  if (normalized.includes("eleve") || normalized.includes("high")) return "ai-risk--high";
  if (normalized.includes("moyen") || normalized.includes("medium")) return "ai-risk--medium";
  return "ai-risk--low";
}

function Field({ label, value, onChange, type = "text", wide = false, inputRef, readOnly = false }) {
  return (
    <label className={wide ? "field field--wide" : "field"}>
      <span>{label}</span>
      <input ref={inputRef} type={type} value={fieldValue(value)} readOnly={readOnly} onChange={(event) => onChange?.(event.target.value)} />
    </label>
  );
}

function SelectField({ label, value, onChange, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={fieldValue(value)} onChange={(event) => onChange(event.target.value)}>
        {children}
      </select>
    </label>
  );
}

function CheckField({ label, checked, onChange }) {
  return (
    <label className="check-field">
      <input type="checkbox" checked={Boolean(checked)} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

function TextArea({ label, value, onChange, compact = false, readOnly = false }) {
  return (
    <label className={compact ? "textbox textbox--compact" : "textbox"}>
      <span>{label}</span>
      <textarea readOnly={readOnly} value={fieldValue(value)} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}



function PatientList({ patients, selectedId, onSelect }) {
  // Simple windowing: render only the visible slice + a buffer so long lists
  // (10k+ patients) stay smooth. Each row is fixed-height (~52px).
  const ROW_HEIGHT = 52;
  const BUFFER = 8;
  const scrollerRef = useRef(null);
  const [viewport, setViewport] = useState({ top: 0, height: 600 });

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onScroll = () => setViewport((v) => ({ ...v, top: el.scrollTop }));
    const onResize = () => setViewport({ top: el.scrollTop, height: el.clientHeight });
    onResize();
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  if (patients.length === 0) {
    return (
      <div className="empty-state">
        <Users size={32} />
        <strong>Aucun patient</strong>
        <span>Commencez par ajouter un patient.</span>
      </div>
    );
  }

  // Virtualize only when the list is big enough; small lists render directly
  const virtualize = patients.length > 80;
  const startIdx = virtualize
    ? Math.max(0, Math.floor(viewport.top / ROW_HEIGHT) - BUFFER)
    : 0;
  const visibleCount = virtualize
    ? Math.ceil(viewport.height / ROW_HEIGHT) + BUFFER * 2
    : patients.length;
  const endIdx = Math.min(patients.length, startIdx + visibleCount);
  const visiblePatients = patients.slice(startIdx, endIdx);
  const topPadding = startIdx * ROW_HEIGHT;
  const bottomPadding = (patients.length - endIdx) * ROW_HEIGHT;

  const row = (patient) => {
    const isActive = patient.id === selectedId;
    return (
      <button
        key={patient.id}
        className={`patient-row ${isActive ? "is-active" : ""}`}
        onClick={() => onSelect(patient.id)}
        style={{ height: ROW_HEIGHT }}
      >
        <div className={`patient-row-avatar ${patientGenderClass(patient)}`}>
          <GenderIcon patient={patient} size={18} />
        </div>
        <div className="patient-row-info">
          <strong>{patient.prenom} {patient.nom}</strong>
          <span>{patient.code || patient.id} â€¢ {patient.age || "?"} ans</span>
        </div>
        {patient.telephone && (
          <MessageCircle
            size={14}
            color="#25D366"
            style={{ marginRight: 6, flexShrink: 0 }}
            onClick={(e) => { e.stopPropagation(); openWhatsApp(patient.telephone, `Bonjour ${patient.prenom || ""}, `); }}
            aria-label="Envoyer WhatsApp"
          />
        )}
        {isActive && <ChevronRight size={14} className="patient-row-arrow" />}
      </button>
    );
  };

  return (
    <div className="patient-list" ref={scrollerRef} style={{ overflowY: "auto", position: "relative" }}>
      {virtualize ? (
        <>
          <div style={{ height: topPadding }} />
          {visiblePatients.map(row)}
          <div style={{ height: bottomPadding }} />
        </>
      ) : (
        patients.map(row)
      )}
    </div>
  );
}

function NewPatientWorkspace({ form, setForm, onSave, onReset, onCancel, saving, duplicateMatches, patientConflict, onOpenExisting }) {
  const displayName = fullname(form);
  const duplicate = patientConflict || duplicateMatches?.[0];

  return (
    <section className="patient-dossier patient-dossier--create">
      <div className="dossier-back-bar">
        <button className="btn btn--secondary" onClick={onCancel}>
          <ChevronLeft size={18} /> Retour a l'annuaire
        </button>
        <div className="dossier-patient-mini">
          <span className={`dossier-avatar ${patientGenderClass(form)}`}>
            <GenderIcon patient={form} size={18} />
          </span>
          <span className="dossier-name">Creation d'un nouveau dossier patient</span>
        </div>
      </div>

      <section className="patient-create-hero">
        <div className="patient-create-hero__content">
          <span className="hero-id">Nouveau dossier</span>
          <h1>{displayName}</h1>
          <p>Renseignez l'identite du patient, puis enregistrez le dossier en local sans perdre les donnees existantes.</p>
        </div>
        <div className="patient-create-hero__actions">
          <button className="btn btn--secondary" onClick={onReset}>
            <RefreshCw size={16} /> Reinitialiser
          </button>
          <button className="btn btn--primary" onClick={onSave} disabled={saving}>
            <Save size={16} /> Enregistrer le patient
          </button>
        </div>
      </section>

      {duplicate && (
        <section className="soft-warning patient-warning-card">
          <div>
            <strong>Un dossier similaire existe deja.</strong>
            <p>{patientConflict?.message || `${duplicate.nom} ${duplicate.prenom} est deja visible dans la base.`}</p>
          </div>
          {duplicate.id || patientConflict?.existing_patient_id ? (
            <button className="btn btn--secondary" onClick={() => onOpenExisting(patientConflict?.existing_patient_id || duplicate.id)}>
              <Users size={16} /> Ouvrir le dossier existant
            </button>
          ) : null}
        </section>
      )}

      <div className="patient-create-grid">
        <div className="dossier-main">
          <CivilPanelCard
            form={form}
            setForm={setForm}
            selected={null}
            saving={saving}
            onNew={onReset}
            onSave={onSave}
            onDelete={() => {}}
          />
        </div>
        <aside className="dossier-side">
          <section className="tool-card">
            <h3><ShieldCheck size={16} /> Verification rapide</h3>
            <div className="patient-create-checklist">
              <div className={form.nom ? "is-complete" : ""}>Nom renseigne</div>
              <div className={form.prenom ? "is-complete" : ""}>Prenom renseigne</div>
              <div className={form.telephone ? "is-complete" : ""}>Telephone ou contact</div>
              <div className={form.date_naissance || form.age ? "is-complete" : ""}>Age ou date de naissance</div>
            </div>
          </section>
          <section className="tool-card">
            <h3><AlertTriangle size={16} /> Doublons</h3>
            {duplicateMatches?.length ? (
              <div className="patient-create-duplicates">
                {duplicateMatches.slice(0, 4).map((item) => (
                  <button key={item.id} className="patient-create-duplicate" onClick={() => onOpenExisting(item.id)}>
                    <strong>{item.nom} {item.prenom}</strong>
                    <span>{item.code || `ID ${item.id}`} {item.age ? `- ${item.age} ans` : ""}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="empty-note">Aucun doublon detecte parmi les dossiers charges.</p>
            )}
          </section>
        </aside>
      </div>
    </section>
  );
}



function DashboardPage({ dashboard, onNav }) {
  const counts = dashboard?.counts || {};
  const stats = dashboard?.cardio_stats || {};
  const appointments = dashboard?.appointments_today || [];
  const alerts = dashboard?.alerts || [];

  const now = new Date();
  const greeting = now.getHours() < 12 ? "Bonjour" : now.getHours() < 18 ? "Bon aprÃ¨s-midi" : "Bonsoir";
  const dateStr = now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const cardioStats = [
    { label: "HTA", value: stats.hta || 0 },
    { label: "DiabÃ¨te", value: stats.diabete || 0 },
    { label: "Coronaro.", value: stats.cad || 0 },
    { label: "Insuf. Card.", value: stats.hf || 0 },
  ];
  const maxBar = Math.max(...cardioStats.map((b) => b.value), 1);

  const statsData = [
    { icon: Users, label: "Total Patients", value: counts.patients || 0, tone: "blue" },
    { icon: Stethoscope, label: "Consultations", value: counts.visits || 0, tone: "teal" },
    { icon: Pill, label: "Ordonnances", value: counts.prescriptions || 0, tone: "sky" },
    { icon: Calendar, label: "Rendez-vous", value: counts.appointments || 0, tone: "indigo" },
  ];

  return (
    <div className="dash-pro-layout">
      {/* Hero */}
      <header className="dash-pro-hero">
        <div className="dash-pro-hero__main">
          <h1>{greeting}, Dr.</h1>
          <p>{dateStr} â€” Voici le rÃ©sumÃ© de votre activitÃ©.</p>
        </div>
        <div className="dash-pro-hero__stats">
          <div className="dash-pro-hero__stat">
            <strong>{counts.patients || 0}</strong>
            <span>Patients</span>
          </div>
          <div className="dash-pro-hero__stat">
            <strong>{counts.appointments || 0}</strong>
            <span>RDV</span>
          </div>
        </div>
      </header>

      {/* Stat Cards */}
      <div className="dash-pro-stats">
        {statsData.map((s) => {
          const Icon = s.icon;
          return (
            <div key={s.label} className="dash-pro-stat-card">
              <div className={`dash-pro-stat-card__icon is-${s.tone}`}>
                <Icon size={22} />
              </div>
              <div className="dash-pro-stat-card__value">{s.value}</div>
              <div className="dash-pro-stat-card__label">{s.label}</div>
            </div>
          );
        })}
      </div>

      {/* Alerts */}
      {alerts.length > 0 && (
        <div className="dash-pro-alerts">
          {alerts.map((a, i) => {
            const level = a.level || "warning";
            const labels = { danger: "Danger", warning: "Attention", info: "Info", success: "OK" };
            const Icon = level === "danger" ? AlertTriangle : level === "info" ? Activity : AlertTriangle;
            return (
              <div key={i} className={`dash-pro-alert is-${level}`}>
                <Icon size={13} />
                <span className="dash-pro-alert__label">{labels[level] || "Alerte"}</span>
                <span className="dash-pro-alert__sep">â€”</span>
                <span>{a.message}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Grid */}
      <div className="dash-pro-grid">
        {/* Appointments */}
        <section className="dash-pro-card">
          <div className="dash-pro-card__header">
            <div className="dash-pro-card__title">
              <CalendarDays size={16} />
              <span>RDV d'aujourd'hui</span>
              <span className="dash-pro-badge">{appointments.length}</span>
            </div>
            <button className="dash-pro-link" onClick={() => onNav("appointments-page")}>Tout voir</button>
          </div>
          <div className="dash-pro-card__body">
            {appointments.length === 0 ? (
              <div className="dash-pro-empty">
                <Calendar size={28} />
                <span>Aucun rendez-vous aujourd'hui</span>
                <button className="dash-pro-pill-btn" onClick={() => onNav("appointments-page")}>
                  <Plus size={13} /> Planifier un RDV
                </button>
              </div>
            ) : (
              <div className="dash-pro-appointments">
                {appointments.slice(0, 6).map((item) => (
                  <div key={item.id} className="dash-pro-appt">
                    <div className={`dash-pro-appt__time ${item.status === "urgent" ? "is-urgent" : ""}`}>
                      {String(item.scheduled_at || "").slice(11, 16)}
                    </div>
                    <div className="dash-pro-appt__info">
                      <strong>{fullname(item)}</strong>
                      <span>{item.motif || "Consultation standard"}</span>
                    </div>
                    <div className={`dash-pro-appt__tag ${item.status === "urgent" ? "is-urgent" : ""}`}>
                      {item.status === "urgent" ? "Urgent" : "Planifie"}
                    </div>
                  </div>
                ))}
                {appointments.length > 6 && (
                  <button className="dash-pro-see-more" onClick={() => onNav("appointments-page")}>
                    Voir les {appointments.length - 6} autres rendez-vous
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Cardio Stats */}
        <section className="dash-pro-card">
          <div className="dash-pro-card__header">
            <div className="dash-pro-card__title">
              <Activity size={16} />
              <span>Pathologies Cardio</span>
              <span className="dash-pro-badge">{cardioStats.reduce((a, s) => a + s.value, 0)}</span>
            </div>
          </div>
          <div className="dash-pro-card__body">
            <div className="dash-pro-bars">
              {cardioStats.map((stat) => (
                <div key={stat.label} className="dash-pro-bar-row">
                  <div className="dash-pro-bar-row__label">{stat.label}</div>
                  <div className="dash-pro-bar-row__track">
                    <div
                      className="dash-pro-bar-row__fill"
                      style={{ width: `${(stat.value / maxBar) * 100}%` }}
                    />
                  </div>
                  <div className="dash-pro-bar-row__value">
                    {stat.value}
                    <small>{maxBar > 0 ? Math.round((stat.value / maxBar) * 100) + "%" : "0%"}</small>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Quick Actions */}
      <div className="dash-pro-quick">
        <button className="dash-pro-quick__btn" onClick={() => onNav("patients")}>
          <span className="dash-pro-quick__icon is-blue"><Plus size={16} /></span>
          <span>Nouveau Patient</span>
        </button>
        <button className="dash-pro-quick__btn" onClick={() => onNav("ai-nav")}>
          <span className="dash-pro-quick__icon is-purple"><Bot size={16} /></span>
          <span>Assistant IA</span>
        </button>
        <button className="dash-pro-quick__btn" onClick={() => onNav("appointments-page")}>
          <span className="dash-pro-quick__icon is-teal"><CalendarDays size={16} /></span>
          <span>Nouveau RDV</span>
        </button>
        <button className="dash-pro-quick__btn" onClick={() => onNav("rx-workflow")}>
          <span className="dash-pro-quick__icon is-indigo"><ClipboardPlus size={16} /></span>
          <span>Ordonnance</span>
        </button>
      </div>
    </div>
  );
}



function DashboardMetricV2({ icon: Icon, label, value, detail, tone }) {
  return (
    <div className={`dash-v2-metric is-${tone || "blue"}`}>
      <span className="dash-v2-metric__icon"><Icon size={18} /></span>
      <span className="dash-v2-metric__label">{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}

function DashboardEmptyV2({ icon: Icon, title, action, onAction }) {
  return (
    <div className="dash-v2-empty">
      <Icon size={24} />
      <span>{title}</span>
      {action && (
        <button className="dash-v2-text-btn" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  );
}

// â”€â”€â”€ AnalyticsHub: parent with internal tabs (Vue d'ensemble / Finance) â”€â”€â”€
function AnalyticsHub({ dashboard, onNav, specialityConfig, onRefreshDashboard }) {
  const [tab, setTab] = useState("overview");
  const [fixMsg, setFixMsg] = useState("");
  const [fixing, setFixing] = useState(false);

  useEffect(() => {
    if (tab === "overview") onRefreshDashboard?.();
  }, [tab, onRefreshDashboard]);

  async function runFixNameSwap() {
    if (!window.confirm("DÃ©tecter et corriger les patients dont Nom/PrÃ©nom sont inversÃ©s ?")) return;
    setFixing(true);
    setFixMsg("");
    try {
      const r = await fetch("/api/admin/fix-name-swap", { method: "POST" });
      const data = await r.json();
      setFixMsg(`âœ“ ${data.total_fixed} patient(s) corrigÃ©(s).`);
    } catch (e) {
      setFixMsg("Erreur : " + e.message);
    } finally {
      setFixing(false);
      setTimeout(() => setFixMsg(""), 6000);
    }
  }

  const tabs = [
    { id: "overview", label: "VUE D'ENSEMBLE", sub: "KPIs & activitÃ© du cabinet", icon: BarChart3 },
    { id: "finance",  label: "FINANCE DÃ‰TAILLÃ‰E", sub: "Recettes, impayÃ©s, encaissements", icon: DollarSign },
  ];

  return (
    <div className="analytics-hub">
      <div className="analytics-tabs-shell">
        <div className="analytics-tabs" role="tablist" aria-label="Sections Analytics">
          {tabs.map(({ id, label, sub, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                className={`analytics-tab ${active ? "is-active" : ""}`}
                onClick={() => setTab(id)}
                role="tab"
                aria-selected={active}
              >
                <span className="analytics-tab__icon"><Icon size={16} /></span>
                <span className="analytics-tab__text">
                  <strong>{label}</strong>
                  <small>{sub}</small>
                </span>
              </button>
            );
          })}
        </div>
        <div className="analytics-tabs-actions">
          {fixMsg && (
            <span className={`analytics-fix-msg ${fixMsg.startsWith("âœ“") ? "is-ok" : "is-error"}`}>
              {fixMsg}
            </span>
          )}
          <button
            className="analytics-fix-btn"
            onClick={runFixNameSwap}
            disabled={fixing}
            title="Corriger les patients dont Nom et PrÃ©nom ont Ã©tÃ© inversÃ©s Ã  l'import"
          >
            <RefreshCw size={13} />
            <span>{fixing ? "Correction..." : "Corriger noms inversÃ©s"}</span>
          </button>
        </div>
      </div>
      <div className="analytics-tab-content">
        {tab === "overview" && <DashboardPageV2 dashboard={dashboard} onNav={onNav} specialityConfig={specialityConfig} />}
        {tab === "finance"  && <FinancePage />}
      </div>
    </div>
  );
}

function DashboardPageV2({ dashboard, onNav, specialityConfig }) {
  const counts = dashboard?.counts || {};
  const stats = dashboard?.cardio_stats || {};
  const appointments = dashboard?.appointments_today || [];
  const alerts = dashboard?.alerts || [];
  const latest = dashboard?.latest || [];
  const finance = dashboard?.finance || {};
  const recentImports = dashboard?.recent_imports || [];
  const aiToday = dashboard?.ai_today || {};
  const n = (v) => Number(v || 0);
  const fmtMoney = (v) => `${(v || 0).toLocaleString("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: 0 })} DA`;
  const fmtShort = (v) => {
    const x = Number(v || 0);
    if (x >= 1_000_000) return (x / 1_000_000).toFixed(1).replace(".0", "") + "M";
    if (x >= 1_000)     return (x / 1_000).toFixed(1).replace(".0", "") + "k";
    return String(x);
  };

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? "Bonjour" : hour < 18 ? "Bon aprÃ¨s-midi" : "Bonsoir";
  const dateStr = now.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const timeStr = now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const isCardiology = specialityConfig?.id === "cardiologie";

  // Main KPI cards (4 big)
  const heroKpis = [
    { icon: Users,        label: "Patients",       value: fmtShort(counts.patients),         detail: `${n(counts.visits)} consultations totales`, color: "#2563eb", bg: "#eff6ff", trend: n(finance.visits_today), trendLabel: "aujourd'hui" },
    { icon: DollarSign,   label: "Recette du jour",value: fmtMoney(finance.revenue_today),  detail: `Mois: ${fmtMoney(finance.revenue_month)}`, color: "#059669", bg: "#ecfdf5", trend: n(finance.visits_today), trendLabel: "encaissements" },
    { icon: Stethoscope,  label: "Consultations",  value: n(finance.visits_today),           detail: `${n(finance.appointments_today)} RDV planifiÃ©s`, color: "#7c3aed", bg: "#f5f3ff", trend: n(counts.prescriptions), trendLabel: "ordonnances" },
    { icon: WalletCards,  label: "ImpayÃ©s",        value: fmtMoney(finance.unpaid_total),   detail: "Reste Ã  percevoir", color: finance.unpaid_total > 0 ? "#dc2626" : "#64748b", bg: finance.unpaid_total > 0 ? "#fef2f2" : "#f8fafc", trend: null, trendLabel: "" },
  ];

  // Secondary stats strip
  const mini = [
    { icon: UserRound,   label: "MÃ©decins actifs", value: n(counts.doctors),       color: "#0284c7" },
    { icon: Pill,        label: "Ordonnances",     value: n(counts.prescriptions), color: "#db2777" },
    { icon: FileText,    label: "Documents",       value: n(counts.documents),     color: "#ea580c" },
    { icon: FlaskConical,label: "Examens labo",    value: n(counts.labs),          color: "#ca8a04" },
    { icon: BookOpen,    label: "MÃ©dicaments",     value: fmtShort(counts.medications), color: "#9333ea" },
    { icon: Bot,         label: "RequÃªtes AI",     value: n(aiToday.requests),     color: "#0891b2" },
  ];

  const cardioBars = [
    { label: "HTA",          value: n(stats.hta),          color: "#dc2626" },
    { label: "DiabÃ¨te",      value: n(stats.diabete),      color: "#d97706" },
    { label: "Coronarien",   value: n(stats.cad),          color: "#7c3aed" },
    { label: "Insuf. card.", value: n(stats.hf),           color: "#0891b2" },
    { label: "ACFA",         value: n(stats.acfa),         color: "#059669" },
    { label: "Haut risque",  value: n(stats.high_risk),    color: "#be123c" },
  ];
  const generalistBars = [
    { label: "HTA",         value: n(stats.hta),          color: "#dc2626" },
    { label: "Diabete",     value: n(stats.diabete),      color: "#d97706" },
    { label: "Alertes",     value: n(alerts.length),      color: "#be123c" },
    { label: "RDV urgents", value: n(stats.urgent_today), color: "#7c3aed" },
  ];
  const clinicalBars = isCardiology ? cardioBars : generalistBars;
  const clinicalLoadTitle = isCardiology ? "Charge clinique cardiologique" : "Suivi medecine generale";
  const clinicalMaxBar = Math.max(...clinicalBars.map((b) => b.value), 1);

  const attentionItems = alerts.map((item) => {
    const message = item.notes_importantes || item.allergies || item.maladies || "Alerte dossier patient";
    const level = item.notes_importantes ? "danger" : "warning";
    return { ...item, level, title: fullname(item), message, meta: item.code || `ID ${item.id}` };
  });

  // â”€â”€â”€ Modern dashboard styles (scoped, no external CSS) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const S = {
    wrap:    { padding: 20, height: "100%", overflow: "auto", background: "#f1f5f9", display: "flex", flexDirection: "column", gap: 16 },
    hero:    { background: "linear-gradient(135deg, #1e3a8a 0%, #1d4ed8 50%, #2563eb 100%)", borderRadius: 16, padding: "22px 28px", color: "#fff", display: "flex", justifyContent: "space-between", alignItems: "center", boxShadow: "0 8px 24px rgba(29,78,216,.25)", flexWrap: "wrap", gap: 14 },
    heroL:   { display: "flex", flexDirection: "column", gap: 4 },
    heroEye: { fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, letterSpacing: ".8px", textTransform: "uppercase", opacity: .75 },
    heroH:   { margin: 0, fontSize: "calc(26px + var(--app-text-bump))", fontWeight: 800, letterSpacing: "-.02em" },
    heroSub: { margin: 0, fontSize: "calc(13.5px + var(--app-text-bump))", opacity: .9, textTransform: "capitalize" },
    heroR:   { display: "flex", gap: 8, alignItems: "center" },
    heroBtn: { display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 16px", background: "rgba(255,255,255,.15)", color: "#fff", border: "1px solid rgba(255,255,255,.25)", borderRadius: 10, fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 700, cursor: "pointer", backdropFilter: "blur(6px)" },
    kpiGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 14 },
    kpi:     (c, bg) => ({ background: "#fff", borderRadius: 14, padding: 18, boxShadow: "0 1px 3px rgba(15,23,42,.06)", border: "1px solid #e2e8f0", borderLeft: `4px solid ${c}`, display: "flex", flexDirection: "column", gap: 10, transition: "transform .15s, box-shadow .15s", cursor: "default" }),
    kpiHd:   { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
    kpiLbl:  { fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: ".5px" },
    kpiIc:   (c, bg) => ({ width: 36, height: 36, borderRadius: 10, background: bg, color: c, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }),
    kpiVal:  (c) => ({ fontSize: "calc(28px + var(--app-text-bump))", fontWeight: 800, color: c, letterSpacing: "-.02em", lineHeight: 1 }),
    kpiDet:  { fontSize: "calc(11.5px + var(--app-text-bump))", color: "#94a3b8", marginTop: 2 },
    kpiTrend:(c) => ({ display: "inline-flex", alignItems: "center", gap: 4, fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: c, background: `${c}14`, padding: "2px 7px", borderRadius: 999, marginTop: 6 }),
    miniRow: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 },
    mini:    (c) => ({ background: "#fff", borderRadius: 10, padding: "12px 14px", border: "1px solid #e2e8f0", display: "flex", alignItems: "center", gap: 10, boxShadow: "0 1px 2px rgba(15,23,42,.04)" }),
    miniIc:  (c) => ({ width: 32, height: 32, borderRadius: 8, background: `${c}15`, color: c, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }),
    miniL:   { fontSize: "calc(10.5px + var(--app-text-bump))", color: "#64748b", fontWeight: 600, textTransform: "uppercase", letterSpacing: ".3px" },
    miniV:   { fontSize: "calc(17px + var(--app-text-bump))", fontWeight: 800, color: "#0f172a" },
    grid2:   { display: "grid", gridTemplateColumns: "2fr 1fr", gap: 14 },
    card:    { background: "#fff", borderRadius: 14, border: "1px solid #e2e8f0", boxShadow: "0 1px 3px rgba(15,23,42,.05)", display: "flex", flexDirection: "column", overflow: "hidden" },
    cardHd:  { padding: "14px 18px", borderBottom: "1px solid #f1f5f9", display: "flex", alignItems: "center", justifyContent: "space-between" },
    cardT:   { margin: 0, fontSize: "calc(14.5px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: 8 },
    cardSub: { fontSize: "calc(11px + var(--app-text-bump))", color: "#94a3b8", fontWeight: 500 },
    link:    { fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, color: "#2563eb", background: "none", border: "none", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 3 },
    cardBd:  { padding: "12px 18px", flex: 1, overflow: "auto", maxHeight: 340 },
    apptRow: (urgent) => ({ display: "grid", gridTemplateColumns: "60px 1fr auto", gap: 12, alignItems: "center", padding: "11px 0", borderBottom: "1px solid #f1f5f9" }),
    apptTime:(urgent) => ({ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 800, color: urgent ? "#dc2626" : "#1e40af", background: urgent ? "#fef2f2" : "#eff6ff", padding: "5px 9px", borderRadius: 7, textAlign: "center" }),
    apptN:   { fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", marginBottom: 1 },
    apptM:   { fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b" },
    apptTag: (urgent) => ({ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: urgent ? "#dc2626" : "#059669", textTransform: "uppercase", letterSpacing: ".4px" }),
    alertRow:(lvl) => ({ display: "flex", gap: 10, padding: "10px 0", borderBottom: "1px solid #f1f5f9" }),
    alertIc: (lvl) => ({ width: 30, height: 30, borderRadius: 8, background: lvl === "danger" ? "#fee2e2" : "#fef3c7", color: lvl === "danger" ? "#dc2626" : "#d97706", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }),
    empty:   { padding: 28, textAlign: "center", color: "#94a3b8", fontSize: "calc(12.5px + var(--app-text-bump))", fontStyle: "italic" },
    cardio:  { display: "flex", flexDirection: "column", gap: 10 },
    barRow:  { display: "grid", gridTemplateColumns: "110px 1fr 40px", gap: 10, alignItems: "center" },
    barLbl:  { fontSize: "calc(12px + var(--app-text-bump))", color: "#0f172a", fontWeight: 600 },
    barTrack:{ height: 8, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" },
    barFill: (c, w) => ({ height: "100%", width: `${w}%`, background: c, borderRadius: 999, transition: "width .4s ease" }),
    barVal:  { fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 800, color: "#0f172a", textAlign: "right" },
    qa:      { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 },
    qaBtn:   (c, bg) => ({ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", background: bg, border: `1px solid ${c}33`, borderRadius: 10, cursor: "pointer", textAlign: "left" }),
    qaIc:    (c) => ({ width: 34, height: 34, borderRadius: 9, background: "#fff", color: c, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: `0 1px 4px ${c}33` }),
    qaL:     (c) => ({ fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 700, color: c, flex: 1 }),
  };

  return (
    <div style={S.wrap}>
      {/* â”€â”€â”€ HERO HEADER â”€â”€â”€ */}
      <header style={S.hero}>
        <div style={S.heroL}>
          <span style={S.heroEye}>Tableau de bord Â· {timeStr}</span>
          <h1 style={S.heroH}>{greeting}, Docteur</h1>
          <p style={S.heroSub}>{dateStr}</p>
        </div>
        <div style={S.heroR}>
          <button style={S.heroBtn} onClick={() => onNav("patients")}><Users size={15} /> Nouveau patient</button>
          <button style={S.heroBtn} onClick={() => onNav("appointments-page")}><CalendarDays size={15} /> Agenda</button>
          <button style={S.heroBtn} onClick={() => onNav("finance-page")}><DollarSign size={15} /> Finance</button>
        </div>
      </header>

      {/* â”€â”€â”€ 4 HERO KPI CARDS â”€â”€â”€ */}
      <section style={S.kpiGrid}>
        {heroKpis.map(({ icon: Icon, label, value, detail, color, bg, trend, trendLabel }) => (
          <div key={label} style={S.kpi(color, bg)}>
            <div style={S.kpiHd}>
              <div>
                <div style={S.kpiLbl}>{label}</div>
                <div style={S.kpiVal(color)}>{value}</div>
                <div style={S.kpiDet}>{detail}</div>
              </div>
              <div style={S.kpiIc(color, bg)}><Icon size={18} /></div>
            </div>
            {trend !== null && trend > 0 && (
              <span style={S.kpiTrend(color)}>â–² {trend} {trendLabel}</span>
            )}
          </div>
        ))}
      </section>

      {/* â”€â”€â”€ MINI STATS STRIP â”€â”€â”€ */}
      <section style={S.miniRow}>
        {mini.map(({ icon: Icon, label, value, color }) => (
          <div key={label} style={S.mini(color)}>
            <div style={S.miniIc(color)}><Icon size={16} /></div>
            <div style={{ minWidth: 0 }}>
              <div style={S.miniL}>{label}</div>
              <div style={S.miniV}>{value}</div>
            </div>
          </div>
        ))}
      </section>

      {/* â”€â”€â”€ GRID: AGENDA (2) + ALERTS (1) â”€â”€â”€ */}
      <section style={S.grid2}>
        {/* Agenda */}
        <div style={S.card}>
          <div style={S.cardHd}>
            <h2 style={S.cardT}><CalendarDays size={15} color="#2563eb" /> Agenda d'aujourd'hui <span style={S.cardSub}>({appointments.length})</span></h2>
            <button style={S.link} onClick={() => onNav("appointments-page")}>Tout voir <ChevronRight size={12} /></button>
          </div>
          <div style={S.cardBd}>
            {appointments.length === 0 ? (
              <div style={S.empty}>Aucun rendez-vous aujourd'hui</div>
            ) : appointments.slice(0, 8).map((a) => {
              const urgent = a.status === "urgent";
              return (
                <div key={a.id} style={S.apptRow(urgent)}>
                  <div style={S.apptTime(urgent)}>{String(a.scheduled_at || "").slice(11, 16) || "--:--"}</div>
                  <div>
                    <div style={S.apptN}>{fullname(a)}</div>
                    <div style={S.apptM}>{a.motif || a.title || "Consultation"}</div>
                  </div>
                  <div style={S.apptTag(urgent)}>{urgent ? "Urgent" : "PlanifiÃ©"}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Alerts */}
        <div style={S.card}>
          <div style={S.cardHd}>
            <h2 style={S.cardT}><AlertTriangle size={15} color="#dc2626" /> Patients Ã  surveiller</h2>
            <span style={{ ...S.cardSub, fontWeight: 700, color: "#dc2626" }}>{attentionItems.length}</span>
          </div>
          <div style={S.cardBd}>
            {attentionItems.length === 0 ? (
              <div style={S.empty}>Aucune alerte active</div>
            ) : attentionItems.slice(0, 6).map((it) => (
              <div key={it.id} style={S.alertRow(it.level)}>
                <div style={S.alertIc(it.level)}><AlertTriangle size={14} /></div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>{it.title}</div>
                  <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.message}</div>
                  <div style={{ fontSize: "calc(10px + var(--app-text-bump))", color: "#94a3b8", marginTop: 1 }}>{it.meta}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* â”€â”€â”€ GRID: CARDIO BARS + LATEST VISITS â”€â”€â”€ */}
      <section style={S.grid2}>
        <div style={S.card}>
          <div style={S.cardHd}>
            <h2 style={S.cardT}><Activity size={15} color="#7c3aed" /> {clinicalLoadTitle}</h2>
          </div>
          <div style={{ ...S.cardBd, maxHeight: "none" }}>
            <div style={S.cardio}>
              {clinicalBars.map((b) => (
                <div key={b.label} style={S.barRow}>
                  <div style={S.barLbl}>{b.label}</div>
                  <div style={S.barTrack}><div style={S.barFill(b.color, (b.value / clinicalMaxBar) * 100)} /></div>
                  <div style={S.barVal}>{b.value}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div style={S.card}>
          <div style={S.cardHd}>
            <h2 style={S.cardT}><Clock size={15} color="#059669" /> Consultations rÃ©centes</h2>
            <button style={S.link} onClick={() => onNav("patients")}>Patients <ChevronRight size={12} /></button>
          </div>
          <div style={S.cardBd}>
            {latest.length === 0 ? (
              <div style={S.empty}>Aucune consultation</div>
            ) : latest.slice(0, 6).map((v) => (
              <div key={v.id} style={{ padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
                <div style={{ fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>{fullname(v)}</div>
                <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", margin: "2px 0" }}>{String(v.date_visite || "").replace("T", " ").slice(0, 16) || "â€”"}</div>
                <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#475569", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.motif || v.diagnostics || "Consultation"}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* â”€â”€â”€ QUICK ACTIONS â”€â”€â”€ */}
      <section style={S.qa}>
        {[
          { icon: Plus,         label: "Nouveau patient", target: "patients",          color: "#2563eb", bg: "#eff6ff" },
          { icon: CalendarDays, label: "Planifier RDV",   target: "appointments-page", color: "#059669", bg: "#ecfdf5" },
          { icon: BookOpen,     label: "Base mÃ©dicaments",target: "medicines-nav",     color: "#7c3aed", bg: "#f5f3ff" },
          { icon: DollarSign,   label: "Finance & caisse",target: "finance-page",      color: "#d97706", bg: "#fffbeb" },
          { icon: Settings,     label: "ModÃ¨les & config",target: "settings-nav",      color: "#0284c7", bg: "#f0f9ff" },
          { icon: Upload,       label: "Importer base",   target: "import-legacy",     color: "#db2777", bg: "#fdf2f8" },
        ].map(({ icon: Icon, label, target, color, bg }) => (
          <button key={label} style={S.qaBtn(color, bg)} onClick={() => onNav(target)}
            onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = `0 4px 12px ${color}25`; }}
            onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = "none"; }}>
            <div style={S.qaIc(color)}><Icon size={16} /></div>
            <div style={S.qaL(color)}>{label}</div>
            <ChevronRight size={14} color={color} />
          </button>
        ))}
      </section>
    </div>
  );
}



// =====================================================================
// APPOINTMENTS PAGE (today / week / month / custom)
// =====================================================================
function AppointmentsPage({ patients, onSaveAppointment }) {
  const [period, setPeriod] = useState("today");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [urgent, setUrgent] = useState(0);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ ...blankAppointment });

  async function loadAppointments() {
    setLoading(true);
    try {
      const params = { period };
      if (period === "custom") { params.date_from = dateFrom; params.date_to = dateTo; }
      const data = await api.appointmentsFiltered(params);
      setRows(data.rows || []);
      setTotal(data.total || 0);
      setUrgent(data.urgent || 0);
    } catch (e) { /* */ }
    setLoading(false);
  }

  useEffect(() => { loadAppointments(); }, [period, dateFrom, dateTo]);

  async function handleSave() {
    if (!form.patient_id) return;
    await onSaveAppointment(form);
    setShowForm(false);
    setForm({ ...blankAppointment });
    loadAppointments();
  }

  return (
    <div className="appointments-container">
      <header className="page-header">
        <div className="page-title">
          <h1>Gestion des Rendez-vous</h1>
          <p>Planifiez et suivez vos consultations ({total})</p>
        </div>
        <div className="page-actions">
          <button className="btn btn--primary" onClick={() => setShowForm(!showForm)}>
            <Plus size={18} /> Nouveau RDV
          </button>
        </div>
      </header>

      <div className="filter-bar">
        <div className="filter-chips">
          {["today", "week", "month", "custom"].map((p) => (
            <button 
              key={p} 
              className={`filter-chip ${period === p ? "is-active" : ""}`}
              onClick={() => setPeriod(p)}
            >
              {p === "today" ? "Aujourd'hui" : p === "week" ? "Cette Semaine" : p === "month" ? "Ce Mois" : "PersonnalisÃ©"}
            </button>
          ))}
        </div>
        
        {period === "custom" && (
          <div className="date-inputs">
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            <span>au</span>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
        )}
      </div>

      <div className="dash-pro-stats" style={{ gridTemplateColumns: "repeat(2, 1fr)", maxWidth: "520px" }}>
        <div className="dash-pro-stat-card">
          <div className="dash-pro-stat-card__icon is-blue">
            <CalendarDays size={22} />
          </div>
          <div className="dash-pro-stat-card__value">{total}</div>
          <div className="dash-pro-stat-card__label">Total RDV</div>
        </div>
        <div className="dash-pro-stat-card">
          <div className="dash-pro-stat-card__icon is-indigo">
            <AlertTriangle size={22} />
          </div>
          <div className="dash-pro-stat-card__value">{urgent}</div>
          <div className="dash-pro-stat-card__label">Cas Urgents</div>
        </div>
      </div>

      {showForm && (
        <div className="blue-panel" style={{ padding: '24px', marginBottom: '24px' }}>
          <h3 style={{ marginBottom: '20px' }}>Planifier un nouveau rendez-vous</h3>
          <div className="field-grid">
            <SelectField label="Patient" value={form.patient_id || ""} onChange={(v) => setForm({ ...form, patient_id: Number(v) })}>
              <option value="">-- Choisir un patient --</option>
              {(patients || []).map((p) => <option key={p.id} value={p.id}>{fullname(p)}</option>)}
            </SelectField>
            <Field label="Titre / Motif" value={form.title} onChange={(v) => setForm({ ...form, title: v })} />
            <Field label="Date & Heure" type="datetime-local" value={String(form.scheduled_at || "").replace(" ", "T").slice(0, 16)} onChange={(v) => setForm({ ...form, scheduled_at: v })} />
            <SelectField label="PrioritÃ©" value={form.status} onChange={(v) => setForm({ ...form, status: v })}>
              <option value="normal">Normal</option>
              <option value="urgent">Urgent</option>
            </SelectField>
          </div>
          <TextArea label="Notes complÃ©mentaires" value={form.notes || ""} onChange={(v) => setForm({ ...form, notes: v })} />
          <div className="panel-actions" style={{ marginTop: '20px' }}>
            <button className="btn btn--secondary" onClick={() => setShowForm(false)}>Annuler</button>
            <button className="btn btn--primary" onClick={handleSave}><Save size={18} /> Confirmer le RDV</button>
          </div>
        </div>
      )}

      <div className="blue-panel">
        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date & Heure</th>
                <th>Patient</th>
                <th>Motif</th>
                <th>Statut</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><strong>{String(r.scheduled_at || "").replace("T", " ").slice(0, 16)}</strong></td>
                  <td>{r.nom ? `${r.nom} ${r.prenom || ""}` : "-"}</td>
                  <td>{r.title}</td>
                  <td>
                    <span className={`badge ${r.status === "urgent" ? "badge--danger" : r.status === "done" ? "badge--success" : "badge--info"}`}>
                      {r.status === "urgent" ? "Urgent" : r.status === "done" ? "TerminÃ©" : "PlanifiÃ©"}
                    </span>
                  </td>
                  <td>
                    <button className="btn-icon" title="DÃ©tails"><Eye size={16} /></button>
                  </td>
                </tr>
              ))}
              {!rows.length && !loading && (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '40px' }}>
                    <div className="empty-state">
                      <CalendarDays size={48} />
                      <p>Aucun rendez-vous trouvÃ© pour cette pÃ©riode.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}



// =====================================================================
// FINANCE PAGE
// =====================================================================
function FinancePage() {
  const [period, setPeriod] = useState("month");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  async function loadFinance() {
    setLoading(true);
    try {
      const params = {};
      if (period === "custom") { params.date_from = dateFrom; params.date_to = dateTo; }
      else { params.period = period; }
      const result = await api.financeSummary(params);
      setData(result);
    } catch (e) { /* */ }
    setLoading(false);
  }

  useEffect(() => { loadFinance(); }, [period, dateFrom, dateTo]);

  const summary = data?.summary || {};
  const byType = data?.by_type || [];
  const daily = data?.daily || [];
  const topByRevenue = data?.top_patients || [];
  const topByVisits = data?.top_patients_by_visits || [...topByRevenue].sort((a, b) => (b.visit_count || 0) - (a.visit_count || 0));
  const maxDaily = Math.max(...daily.map((d) => Math.max(Number(d.fees || 0), Number(d.paid || 0))), 1);
  const maxTypeCount = Math.max(...byType.map((t) => Number(t.count || 0)), 1);
  const maxVisits = Math.max(...topByVisits.map((p) => Number(p.visit_count || 0)), 1);
  const maxRevenue = Math.max(...topByRevenue.map((p) => Number(p.total_fees || 0)), 1);
  const totalFees = Number(summary.total_fees || 0);
  const totalPaid = Number(summary.total_paid || 0);
  const totalUnpaid = Number(summary.total_unpaid || 0);
  const totalVisits = Number(summary.total_visits || 0);
  const paidRate = totalFees > 0 ? Math.min(100, Math.round((totalPaid / totalFees) * 100)) : 0;
  const unpaidRate = totalFees > 0 ? Math.max(0, Math.round((totalUnpaid / totalFees) * 100)) : 0;

  function fmtDA(n) { return Number(n || 0).toLocaleString("fr-DZ") + " DA"; }
  function patientName(p) { return [p.nom, p.prenom].filter(Boolean).join(" ") || "Patient sans nom"; }
  function fmtShortDate(value) {
    if (!value) return "Aucune date";
    const parsed = new Date(String(value).replace(" ", "T"));
    if (Number.isNaN(parsed.getTime())) return String(value).slice(0, 10);
    return parsed.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
  }

  const periodLabels = {
    today: "Aujourd'hui",
    week: "Cette semaine",
    month: "Ce mois",
    year: "Cette annÃ©e",
    custom: "PersonnalisÃ©",
  };

  const MetricCard = ({ icon: Icon, label, value, note, tone }) => (
    <div className={`finance-kpi finance-kpi--medical is-${tone}`}>
      <span className="finance-kpi-icon"><Icon size={19} /></span>
      <span className="finance-kpi-label">{label}</span>
      <strong className="finance-kpi-value">{value}</strong>
      <small>{note}</small>
    </div>
  );

  const RankingCard = ({ icon: Icon, title, subtitle, rows, mode, maxValue }) => (
    <section className="finance-card finance-rank-card">
      <div className="finance-card-header">
        <div>
          <span><Icon size={18} /> {title}</span>
          <small>{subtitle}</small>
        </div>
      </div>
      <div className="finance-rank-list">
        {rows.length === 0 && <div className="empty-state empty-state--compact"><p>Aucune donnÃ©e pour cette pÃ©riode</p></div>}
        {rows.slice(0, 8).map((p, index) => {
          const measure = mode === "visits" ? Number(p.visit_count || 0) : Number(p.total_fees || 0);
          const width = maxValue > 0 ? Math.max(6, Math.min(100, (measure / maxValue) * 100)) : 0;
          return (
            <article key={`${mode}-${p.id}`} className="finance-rank-row">
              <span className="finance-rank-row__rank">{index + 1}</span>
              <div className="finance-rank-row__main">
                <div className="finance-rank-row__head">
                  <div>
                    <strong>{patientName(p)}</strong>
                    <small>{p.code || `Dossier #${p.id}`}</small>
                  </div>
                  <div className="finance-rank-row__metric">
                    <strong>{mode === "visits" ? `${p.visit_count || 0} visites` : fmtDA(p.total_fees)}</strong>
                    <small>{mode === "visits" ? fmtDA(p.total_fees) : `${p.visit_count || 0} visites`}</small>
                  </div>
                </div>
                <div className="finance-rank-row__bar" aria-hidden="true"><span style={{ width: `${width}%` }} /></div>
                <div className="finance-rank-row__meta">
                  <span>EncaissÃ© {fmtDA(p.total_paid)}</span>
                  <span className={Number(p.balance || 0) > 0 ? "is-warning" : "is-ok"}>Solde {fmtDA(p.balance)}</span>
                  {mode === "visits" && <span>DerniÃ¨re visite {fmtShortDate(p.last_visit)}</span>}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="finance-container finance-medical">
      <header className="finance-hero">
        <div className="finance-hero__identity">
          <span className="finance-hero__icon"><Stethoscope size={24} /></span>
          <div>
            <span className="finance-hero__eyebrow">Statistiques mÃ©dicales</span>
            <h1>Finance du cabinet</h1>
            <p>Honoraires, encaissements, impayÃ©s et patients les plus suivis.</p>
          </div>
        </div>
        <div className="finance-period-panel">
          <div className="finance-period-tabs" role="tablist" aria-label="PÃ©riode financiÃ¨re">
            {["today", "week", "month", "year", "custom"].map((p) => (
              <button
                key={p}
                className={period === p ? "is-active" : ""}
                onClick={() => setPeriod(p)}
                aria-pressed={period === p}
              >
                {periodLabels[p]}
              </button>
            ))}
          </div>
          {period === "custom" && (
            <div className="finance-date-range">
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="Date dÃ©but" />
              <span>au</span>
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="Date fin" />
            </div>
          )}
        </div>
      </header>

      {loading && (
        <div className="finance-status-line">
          <Loader2 size={15} className="spin" /> Chargement des donnÃ©es financiÃ¨res...
        </div>
      )}

      <div className="finance-kpi-grid">
        <MetricCard icon={Receipt} label="Honoraires" value={fmtDA(totalFees)} note={periodLabels[period]} tone="teal" />
        <MetricCard icon={CreditCard} label="EncaissÃ©" value={fmtDA(totalPaid)} note={`${paidRate}% des honoraires`} tone="blue" />
        <MetricCard icon={Clock} label="ImpayÃ©s" value={fmtDA(totalUnpaid)} note={`${unpaidRate}% Ã  rÃ©gulariser`} tone="amber" />
        <MetricCard icon={Stethoscope} label="Visites" value={totalVisits} note={totalVisits ? `${fmtDA(totalFees / totalVisits)} / visite` : "Aucune visite"} tone="rose" />
      </div>

      <section className="finance-command-grid">
        <div className="finance-card finance-collection-card">
          <div className="finance-card-header">
            <div>
              <span><ShieldCheck size={18} /> Encaissement du cabinet</span>
              <small>Vue de trÃ©sorerie clinique</small>
            </div>
          </div>
          <div className="finance-card-content">
            <div className="finance-collection">
              <div className="finance-collection__gauge" style={{ "--paid": `${paidRate}%` }}>
                <strong>{paidRate}%</strong>
                <span>encaissÃ©</span>
              </div>
              <div className="finance-collection__details">
                <div>
                  <span>Total encaissÃ©</span>
                  <strong>{fmtDA(totalPaid)}</strong>
                </div>
                <div>
                  <span>Reste Ã  percevoir</span>
                  <strong className={totalUnpaid > 0 ? "is-warning" : "is-ok"}>{fmtDA(totalUnpaid)}</strong>
                </div>
                <div className="finance-collection__bar" aria-hidden="true"><span style={{ width: `${paidRate}%` }} /></div>
              </div>
            </div>
          </div>
        </div>

        <div className="finance-card">
          <div className="finance-card-header">
            <div>
              <span><BarChart3 size={18} /> ActivitÃ© quotidienne</span>
              <small>Honoraires facturÃ©s et encaissÃ©s</small>
            </div>
          </div>
          <div className="finance-card-content">
            {daily.length === 0 && <div className="empty-state empty-state--compact"><p>Aucune donnÃ©e pour cette pÃ©riode</p></div>}
            {daily.slice(0, 10).map((d) => (
              <div key={d.day} className="finance-daily-row">
                <span className="finance-daily-row__date">{fmtShortDate(d.day)}</span>
                <div className="finance-daily-row__track">
                  <span className="is-fees" style={{ width: `${(Number(d.fees || 0) / maxDaily) * 100}%` }} />
                  <span className="is-paid" style={{ width: `${(Number(d.paid || 0) / maxDaily) * 100}%` }} />
                </div>
                <span className="finance-daily-row__value">{fmtDA(d.paid)}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="finance-ranking-grid">
        <RankingCard
          icon={Stethoscope}
          title="Patients les plus suivis"
          subtitle="Classement par nombre de visites"
          rows={topByVisits}
          mode="visits"
          maxValue={maxVisits}
        />
        <RankingCard
          icon={WalletCards}
          title="Top honoraires par patient"
          subtitle="Classement par honoraires facturÃ©s"
          rows={topByRevenue}
          mode="revenue"
          maxValue={maxRevenue}
        />
      </div>

      <section className="finance-card finance-type-card">
        <div className="finance-card-header">
          <div>
            <span><Filter size={18} /> Types de visite</span>
            <small>RÃ©partition des actes sur la pÃ©riode</small>
          </div>
        </div>
        <div className="finance-type-list">
          {byType.length === 0 && <div className="empty-state empty-state--compact"><p>Aucune donnÃ©e</p></div>}
          {byType.map((t, index) => {
            const count = Number(t.count || 0);
            return (
              <article key={`${t.visit_type}-${index}`} className="finance-type-row">
                <div>
                  <strong>{t.visit_type}</strong>
                  <span>{count} visite{count > 1 ? "s" : ""}</span>
                </div>
                <div className="finance-type-row__middle">
                  <div className="finance-type-meter" aria-hidden="true"><span style={{ width: `${(count / maxTypeCount) * 100}%` }} /></div>
                  <small>{fmtDA(t.total_paid)} encaissÃ©s</small>
                </div>
                <div className="finance-type-row__amount">
                  <strong>{fmtDA(t.total_fees)}</strong>
                  <span>honoraires</span>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function PatientHeaderCard({ patient, onTab, onRiskScan }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef(null);

  useEffect(() => {
    if (!moreOpen) return;
    const close = (e) => { if (moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [moreOpen]);

  if (!patient?.id) {
    return (
      <section style={{ padding: "28px 24px", textAlign: "center", background: "#fff", borderRadius: 12, border: "1px solid #eef2f7", color: "#64748b" }}>
        <strong style={{ fontSize: "calc(14px + var(--app-text-bump))", color: "#0f172a" }}>Aucun patient sÃ©lectionnÃ©</strong>
      </section>
    );
  }

  const txt = `${patient.maladies || ""} ${patient.notes_importantes || ""} ${patient.traitement_en_cours || ""}`.toLowerCase();
  const hasAllergies     = !!patient.allergies;
  const hasHTA           = /hta|hypertension/i.test(txt);
  const hasDiabete       = /diab/i.test(txt);
  const isAnticoagulant  = /anticoagulant|sintrom|previscan|eliquis|xarelto/i.test(txt);
  let alertLevel = "ok";
  if (hasAllergies || isAnticoagulant) alertLevel = "danger";
  else if (hasHTA || hasDiabete) alertLevel = "warning";

  const STATUS = {
    ok:      { label: "Stable",       color: "#059669", bg: "#ecfdf5" },
    warning: { label: "Ã€ surveiller", color: "#d97706", bg: "#fffbeb" },
    danger:  { label: "Risque Ã©levÃ©", color: "#dc2626", bg: "#fef2f2" },
  }[alertLevel];

  const isFemale = patient.sexe === "Feminin" || patient.sexe === "FÃ©minin" || patient.sexe === "F";
  const avatarColor = isFemale ? "#ec4899" : "#3b82f6";
  const sexLabel = isFemale ? "Femme" : (patient.sexe === "Masculin" || patient.sexe === "M") ? "Homme" : "â€”";

  const moreItems = [
    { label: "Analyse IA",       onClick: () => { setMoreOpen(false); onRiskScan?.(); } },
    { label: "QR Upload",        onClick: () => { setMoreOpen(false); onTab?.("docs"); } },
    { label: "Fiche patient",    onClick: () => { setMoreOpen(false); onTab?.("fiche"); } },
    { label: "Suivi & Rappels",  onClick: () => { setMoreOpen(false); onTab?.("followup"); } },
  ];

  return (
    <section style={{
      background: "#fff",
      border: "1px solid #eef2f7",
      borderRadius: 14,
      padding: "14px 18px",
      marginBottom: 10,
      display: "flex",
      alignItems: "center",
      gap: 14,
      minWidth: 0,
    }}>
      <div style={{
        width: 48, height: 48, borderRadius: "50%",
        background: avatarColor, color: "#fff",
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: "calc(18px + var(--app-text-bump))", fontWeight: 600, flexShrink: 0,
      }}>
        {patientInitials(patient)}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <h2 style={{ margin: 0, fontSize: "calc(18px + var(--app-text-bump))", fontWeight: 600, color: "#0f172a", letterSpacing: "-0.01em" }}>
          {fullname(patient)}
        </h2>
        <div style={{ marginTop: 3, display: "flex", alignItems: "center", gap: 10, fontSize: "calc(13px + var(--app-text-bump))", color: "#64748b" }}>
          {patient.age != null && <span>{patient.age} ans</span>}
          {patient.age != null && <span style={{ color: "#cbd5e1" }}>Â·</span>}
          <span>{sexLabel}</span>
          <span style={{ color: "#cbd5e1" }}>Â·</span>
          <span style={{ padding: "2px 9px", borderRadius: 999, background: STATUS.bg, color: STATUS.color, fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600 }}>
            {STATUS.label}
          </span>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, flexShrink: 0, alignItems: "center" }}>
        <button onClick={() => onTab?.("new-visit")}
          style={{
            padding: "9px 18px", background: "#3b82f6", color: "#fff",
            border: "none", borderRadius: 9, fontSize: "calc(13.5px + var(--app-text-bump))", fontWeight: 600,
            cursor: "pointer",
          }}>
          Nouvelle visite
        </button>
        <div style={{ position: "relative" }} ref={moreRef}>
          <button onClick={() => setMoreOpen(o => !o)} aria-label="Plus d'actions"
            style={{
              padding: "9px 12px", background: "#f8fafc", color: "#475569",
              border: "1px solid #e5e7eb", borderRadius: 9, fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 700,
              cursor: "pointer", lineHeight: 1, minWidth: 38,
            }}>
            â‹¯
          </button>
          {moreOpen && (
            <div style={{
              position: "absolute", right: 0, top: "calc(100% + 6px)",
              background: "#fff", border: "1px solid #eef2f7",
              borderRadius: 10, boxShadow: "0 8px 24px rgba(15,23,42,.08)",
              minWidth: 200, zIndex: 50, padding: 4,
            }}>
              {moreItems.map(it => (
                <button key={it.label} onClick={it.onClick}
                  style={{
                    display: "block", width: "100%", textAlign: "left",
                    padding: "9px 12px", background: "transparent",
                    border: "none", borderRadius: 6,
                    fontSize: "calc(13px + var(--app-text-bump))", color: "#0f172a", cursor: "pointer",
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = "#f8fafc"}
                  onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                  {it.label}
                </button>
              ))}
              {patient.telephone && (
                <div style={{ borderTop: "1px solid #f1f5f9", marginTop: 4, paddingTop: 4 }}>
                  <div style={{ padding: "4px 8px" }}>
                    <WhatsAppButton phone={patient.telephone} patient={patient} compact />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function CivilPanelCard({ form, setForm, onNew, onSave, onDelete, saving, selected, detail }) {
  const update = (key, value) => setForm((current) => {
    if (key === "date_naissance") {
      return { ...current, date_naissance: value, age: calculateAgeFromBirthDate(value) };
    }
    return { ...current, [key]: value };
  });
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setEditing(!selected);
    setConfirmDelete(false);
  }, [selected?.id]);

  async function handleSave() {
    await onSave();
    if (selected) setEditing(false);
  }
  async function handleDelete() {
    setDeleting(true);
    try { await onDelete(); }
    finally { setDeleting(false); setConfirmDelete(false); }
  }

  const patientName = [form.nom, form.prenom].filter(Boolean).join(" ") || "ce patient";
  const visits = detail?.visits || [];
  const documents = detail?.documents || [];
  const prescriptions = detail?.prescriptions || [];

  // Calm shared styles (Apple-medical)
  const COL = { ink: "#0f172a", muted: "#64748b", line: "#eef2f7", soft: "#f8fafc", blue: "#3b82f6", red: "#dc2626", amber: "#d97706" };
  const sectionStyle = { background: "#fff", border: `1px solid ${COL.line}`, borderRadius: 14, padding: 22 };
  const sectionTitleStyle = { fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, color: COL.muted, textTransform: "uppercase", letterSpacing: ".4px", marginBottom: 14 };
  const fieldRowStyle = { display: "grid", gridTemplateColumns: "140px 1fr", gap: 12, padding: "9px 0", borderBottom: `1px solid ${COL.line}`, alignItems: "center", fontSize: "calc(14px + var(--app-text-bump))" };
  const labelStyle = { color: COL.muted, fontWeight: 500 };
  const valueStyle = { color: COL.ink, fontWeight: 500 };
  const emptyStyle = { color: "#cbd5e1", fontStyle: "italic", fontWeight: 400 };

  // Read-only row
  const Row = ({ label, value }) => (
    <div style={fieldRowStyle}>
      <span style={labelStyle}>{label}</span>
      <span style={value ? valueStyle : emptyStyle}>{value || "â€”"}</span>
    </div>
  );

  // Edit input row
  const InputRow = ({ label, value, onChange, type = "text", as }) => (
    <div style={fieldRowStyle}>
      <span style={labelStyle}>{label}</span>
      {as === "select" ? (
        <select value={value || ""} onChange={e => onChange(e.target.value)}
          style={{ padding: "8px 10px", border: `1px solid ${COL.line}`, borderRadius: 8, fontSize: "calc(14px + var(--app-text-bump))", background: "#fff", outline: "none" }}>
          <option value="">â€”</option>
          <option>Feminin</option>
          <option>Masculin</option>
        </select>
      ) : (
        <input type={type} value={value || ""} onChange={e => onChange(e.target.value)}
          style={{ padding: "8px 10px", border: `1px solid ${COL.line}`, borderRadius: 8, fontSize: "calc(14px + var(--app-text-bump))", outline: "none", background: "#fff" }} />
      )}
    </div>
  );

  const TextRow = ({ label, value, onChange, accent }) => (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, color: accent || COL.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: ".4px" }}>{label}</div>
      <textarea value={value || ""} onChange={e => onChange(e.target.value)} rows={3}
        style={{ width: "100%", padding: "10px 12px", border: `1px solid ${COL.line}`, borderRadius: 8, fontSize: "calc(13.5px + var(--app-text-bump))", fontFamily: "inherit", outline: "none", resize: "vertical", background: "#fff" }} />
    </div>
  );

  const MedBlock = ({ label, value, accent, emptyText = "Aucune donnÃ©e" }) => (
    <div style={{ padding: "12px 14px", background: COL.soft, borderRadius: 10, borderLeft: `3px solid ${accent}`, marginBottom: 10 }}>
      <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 600, color: accent, textTransform: "uppercase", letterSpacing: ".4px", marginBottom: 5 }}>{label}</div>
      <div style={{ fontSize: "calc(13.5px + var(--app-text-bump))", color: value ? COL.ink : "#94a3b8", lineHeight: 1.55, whiteSpace: "pre-wrap" }}>
        {value || emptyText}
      </div>
    </div>
  );

  return (
    <>
      {confirmDelete && (
        <DeleteConfirmDialog name={patientName} onConfirm={handleDelete} onCancel={() => setConfirmDelete(false)} />
      )}

      {/* Top action bar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18, gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "calc(20px + var(--app-text-bump))", fontWeight: 600, color: COL.ink, letterSpacing: "-0.01em" }}>Dossier patient</h2>
          <div style={{ marginTop: 3, fontSize: "calc(13px + var(--app-text-bump))", color: COL.muted }}>Ã‰tat civil, antÃ©cÃ©dents et historique mÃ©dical</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {!selected ? (
            <>
              <button onClick={onNew} style={{ padding: "9px 14px", background: "#fff", color: COL.muted, border: `1px solid ${COL.line}`, borderRadius: 9, fontSize: "calc(13.5px + var(--app-text-bump))", fontWeight: 500, cursor: "pointer" }}>Vider</button>
              <button onClick={handleSave} disabled={saving} style={{ padding: "9px 18px", background: COL.blue, color: "#fff", border: "none", borderRadius: 9, fontSize: "calc(13.5px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", opacity: saving ? .6 : 1 }}>Enregistrer</button>
            </>
          ) : !editing ? (
            <>
              <button onClick={() => setConfirmDelete(true)} disabled={deleting} style={{ padding: "9px 14px", background: "#fff", color: COL.red, border: `1px solid #fecaca`, borderRadius: 9, fontSize: "calc(13.5px + var(--app-text-bump))", fontWeight: 500, cursor: "pointer" }}>Supprimer patient</button>
              <button onClick={() => setEditing(true)} style={{ padding: "9px 18px", background: COL.blue, color: "#fff", border: "none", borderRadius: 9, fontSize: "calc(13.5px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>Modifier</button>
            </>
          ) : (
            <>
              <button onClick={() => setEditing(false)} style={{ padding: "9px 14px", background: "#fff", color: COL.muted, border: `1px solid ${COL.line}`, borderRadius: 9, fontSize: "calc(13.5px + var(--app-text-bump))", fontWeight: 500, cursor: "pointer" }}>Annuler</button>
              <button onClick={handleSave} disabled={saving} style={{ padding: "9px 18px", background: COL.blue, color: "#fff", border: "none", borderRadius: 9, fontSize: "calc(13.5px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", opacity: saving ? .6 : 1 }}>Enregistrer</button>
            </>
          )}
        </div>
      </div>

      {/* 2-column layout: left = identity, right = medical summary */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18, alignItems: "start" }}>
        {/* â”€â”€â”€ LEFT COLUMN: Ã‰tat civil + CoordonnÃ©es â”€â”€â”€ */}
        <div style={sectionStyle}>
          <div style={sectionTitleStyle}>Ã‰tat civil</div>
          {editing ? (
            <>
              <InputRow label="Code" value={form.code} onChange={v => update("code", v)} />
              <InputRow label="Nom" value={form.prenom} onChange={v => update("prenom", v.toUpperCase())} />
              <InputRow label="PrÃ©nom" value={form.nom} onChange={v => update("nom", v)} />
              <InputRow label="Date naissance" type="date" value={String(form.date_naissance || "").slice(0, 10)} onChange={v => update("date_naissance", v)} />
              <InputRow label="Ã‚ge" value={form.age} onChange={v => update("age", v)} />
              <InputRow label="Sexe" as="select" value={form.sexe} onChange={v => update("sexe", v)} />
              <InputRow label="Groupe sanguin" value={form.groupe_sanguin} onChange={v => update("groupe_sanguin", v)} />
            </>
          ) : (
            <>
              <Row label="Code" value={form.code} />
              <Row label="Nom" value={form.prenom} />
              <Row label="PrÃ©nom" value={form.nom} />
              <Row label="Date naissance" value={form.date_naissance} />
              <Row label="Ã‚ge" value={form.age ? `${form.age} ans` : ""} />
              <Row label="Sexe" value={form.sexe} />
              <Row label="Groupe sanguin" value={form.groupe_sanguin} />
            </>
          )}

          <div style={{ ...sectionTitleStyle, marginTop: 22 }}>CoordonnÃ©es</div>
          {editing ? (
            <>
              <InputRow label="TÃ©lÃ©phone" value={form.telephone} onChange={v => update("telephone", v)} />
              <InputRow label="Adresse" value={form.adresse} onChange={v => update("adresse", v)} />
              <InputRow label="Situation" value={form.situation_familiale} onChange={v => update("situation_familiale", v)} />
              <InputRow label="Profession" value={form.profession} onChange={v => update("profession", v)} />
              <InputRow label="OrientÃ© par" value={form.oriente_par} onChange={v => update("oriente_par", v)} />
            </>
          ) : (
            <>
              <Row label="TÃ©lÃ©phone" value={form.telephone} />
              <Row label="Adresse" value={form.adresse} />
              <Row label="Situation" value={form.situation_familiale} />
              <Row label="Profession" value={form.profession} />
              <Row label="OrientÃ© par" value={form.oriente_par} />
            </>
          )}
        </div>

        {/* â”€â”€â”€ RIGHT COLUMN: MÃ©dical + Historique â”€â”€â”€ */}
        <div style={sectionStyle}>
          <div style={sectionTitleStyle}>AntÃ©cÃ©dents & MÃ©dical</div>
          {editing ? (
            <>
              <TextRow label="AntÃ©cÃ©dents mÃ©dicaux" value={form.antecedents} onChange={v => update("antecedents", v)} accent={COL.amber} />
              <TextRow label="Allergies" value={form.allergies} onChange={v => update("allergies", v)} accent={COL.red} />
              <TextRow label="Maladies actuelles / Traitement en cours" value={form.maladies} onChange={v => update("maladies", v)} accent={COL.amber} />
              <TextRow label="Notes importantes" value={form.notes_importantes} onChange={v => update("notes_importantes", v)} accent={COL.blue} />
            </>
          ) : (
            <>
              <MedBlock label="AntÃ©cÃ©dents" value={form.antecedents} accent={COL.amber} emptyText="Aucun antÃ©cÃ©dent renseignÃ©" />
              <MedBlock label="Allergies" value={form.allergies} accent={COL.red} emptyText="Aucune allergie connue" />
              <MedBlock label="Maladies actuelles" value={form.maladies} accent={COL.amber} emptyText="Aucune" />
              <MedBlock label="Notes importantes" value={form.notes_importantes} accent={COL.blue} emptyText="Aucune note" />
            </>
          )}

          {/* Quick history overview (read-only summary) */}
          {selected && !editing && (
            <>
              <div style={{ ...sectionTitleStyle, marginTop: 22 }}>ActivitÃ© rÃ©cente</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 14 }}>
                {[
                  { label: "Visites", count: visits.length, color: COL.blue },
                  { label: "Ordonnances", count: prescriptions.length, color: "#10b981" },
                  { label: "Documents", count: documents.length, color: "#8b5cf6" },
                ].map(s => (
                  <div key={s.label} style={{ padding: "12px 10px", background: COL.soft, borderRadius: 10, textAlign: "center" }}>
                    <div style={{ fontSize: "calc(22px + var(--app-text-bump))", fontWeight: 600, color: s.color, lineHeight: 1 }}>{s.count}</div>
                    <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: COL.muted, marginTop: 4, fontWeight: 500 }}>{s.label}</div>
                  </div>
                ))}
              </div>

              {visits.length > 0 && (
                <div style={{ marginBottom: 8 }}>
                  <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 600, color: COL.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: ".4px" }}>DerniÃ¨re visite</div>
                  {visits.slice(0, 1).map(v => (
                    <div key={v.id} style={{ padding: "10px 12px", background: COL.soft, borderRadius: 10, fontSize: "calc(13px + var(--app-text-bump))" }}>
                      <div style={{ fontWeight: 600, color: COL.ink, marginBottom: 3 }}>
                        {v.date_visite ? String(v.date_visite).slice(0, 10) : "â€”"}
                        {v.motif ? ` Â· ${v.motif}` : ""}
                      </div>
                      {v.diagnostics && <div style={{ color: COL.muted, lineHeight: 1.5 }}>{String(v.diagnostics).slice(0, 150)}{v.diagnostics.length > 150 ? "â€¦" : ""}</div>}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}

function VisitPanel({ visit, setVisit, onSave, onDictate }) {
  const update = (key, value) => setVisit((current) => ({ ...current, [key]: value }));
  const [visitTypes, setVisitTypes] = useState([]);
  const columns = [
    ["motif", "Motif"],
    ["histoire", "Histoire"],
    ["examens", "Examens"],
    ["diagnostics", "Diagnostics"],
    ["traitements", "Traitements"]
  ];

  useEffect(() => {
    api.visitTypes().then((d) => setVisitTypes(d.rows || [])).catch(() => {});
  }, []);

  function handleTypeChange(typeName) {
    update("visit_type", typeName);
    const found = visitTypes.find((t) => t.name === typeName);
    if (found) {
      setVisit((c) => ({ ...c, visit_type: typeName, visit_fee: found.price }));
    }
  }

  const paidColor = visit.payment_status === "paid" ? "#10b981" : visit.payment_status === "partial" ? "#f59e0b" : "#94a3b8";
  const paidLabel = visit.payment_status === "paid" ? "Paye" : visit.payment_status === "partial" ? "Partiel" : "En attente";
  const remaining = (Number(visit.visit_fee) || 0) - (Number(visit.fee_paid) || 0);
  const visitImc = visitImcValue(visit.poids, visit.taille);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 16 }}>
      {/* Vitals row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: 6 }}>
        <Field label="Date" type="datetime-local" value={String(visit.date_visite || "").replace(" ", "T").slice(0, 16)} onChange={(v) => update("date_visite", v)} />
        <Field label="Poids" value={visit.poids || ""} onChange={(v) => update("poids", v)} placeholder="kg" />
        <Field label="Taille" value={visit.taille || ""} onChange={(v) => update("taille", v)} placeholder="cm" />
        <Field label="IMC" value={visitImc} readOnly onChange={() => {}} />
        <Field label="Tour de taille" value={visit.tour_de_taille || ""} onChange={(v) => update("tour_de_taille", v)} placeholder="cm" />
        <Field label="TAS / TAD" value={visit.tension} onChange={(v) => update("tension", v)} placeholder="mmHg" />
        <Field label="FC" value={visit.frequence_cardiaque} onChange={(v) => update("frequence_cardiaque", v)} placeholder="bpm" />
        <Field label="Glycemie" value={visit.glycemie} onChange={(v) => update("glycemie", v)} placeholder="g/L" />
        <Field label="HbA1c" value={visit.hba1c || ""} onChange={(v) => update("hba1c", v)} placeholder="%" />
      </div>

      {/* Fee & Payment - compact inline */}
      <div style={{ display: "flex", alignItems: "flex-end", gap: 6, padding: 10, background: visit.payment_status === "paid" ? "#f0fdf4" : "#f8fafc", borderRadius: 8, border: `1px solid ${paidColor}30`, borderLeft: `3px solid ${paidColor}` }}>
        <div style={{ flex: "1 1 150px" }}>
          <SelectField label="Type de visite" value={visit.visit_type || ""} onChange={handleTypeChange}>
            <option value="">-- Type --</option>
            {visitTypes.map((t) => <option key={t.id} value={t.name}>{t.name} ({t.price} DA)</option>)}
          </SelectField>
        </div>
        <div style={{ flex: "0 0 100px" }}>
          <Field label="Honoraire" type="number" value={visit.visit_fee || ""} onChange={(v) => update("visit_fee", Number(v))} />
        </div>
        <div style={{ flex: "0 0 100px" }}>
          <Field label="Paye" type="number" value={visit.fee_paid || ""} onChange={(v) => update("fee_paid", Number(v))} />
        </div>
        <div style={{ flex: "0 0 110px" }}>
          <SelectField label="Statut" value={visit.payment_status || "pending"} onChange={(v) => update("payment_status", v)}>
            <option value="pending">En attente</option>
            <option value="partial">Partiel</option>
            <option value="paid">Paye</option>
          </SelectField>
        </div>
        {remaining > 0 && <span style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#ef4444", whiteSpace: "nowrap", paddingBottom: 8 }}>Reste: {remaining} DA</span>}
        {remaining <= 0 && visit.visit_fee > 0 && <span style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#10b981", whiteSpace: "nowrap", paddingBottom: 8 }}>SoldÃ© âœ“</span>}
      </div>

      {/* Medical observations */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 8 }}>
        {columns.map(([key, label]) => (
          <TextArea key={key} label={label} value={visit[key]} onChange={(v) => update(key, v)} />
        ))}
      </div>

      {/* Actions */}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, paddingTop: 4 }}>
        <button className="btn btn--secondary" style={{ height: 34, fontSize: "calc(12px + var(--app-text-bump))", borderRadius: 8 }} onClick={() => onDictate("histoire")}><Mic size={13} /> Dictee</button>
        <button className="btn btn--primary" style={{ height: 34, fontSize: "calc(12px + var(--app-text-bump))", borderRadius: 8, padding: "0 20px", fontWeight: 700 }} onClick={onSave}><Save size={13} /> Sauvegarder</button>
      </div>
    </div>
  );
}

function ECGChart() {
  const points = [0, 48, 18, 48, 26, 44, 34, 52, 44, 12, 54, 76, 62, 49, 92, 48, 108, 48, 118, 41, 130, 58, 142, 20, 154, 72, 164, 49, 200, 48, 230, 48];
  const polyline = points.reduce((acc, value, index) => {
    if (index % 2 === 0) return `${acc}${value},`;
    return `${acc}${value} `;
  }, "");
  return (
    <svg className="ecg-chart" viewBox="0 0 230 90" role="img" aria-label="Trace ECG">
      <defs>
        <pattern id="grid" width="12" height="12" patternUnits="userSpaceOnUse">
          <path d="M 12 0 L 0 0 0 12" fill="none" stroke="#c9dceb" strokeWidth="0.8" />
        </pattern>
      </defs>
      <rect width="230" height="90" fill="url(#grid)" />
      <polyline points={polyline} fill="none" stroke="#c43737" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LineChart({ rows, fields, height = 120 }) {
  const data = [...(rows || [])].reverse().slice(-12);
  if (!data.length) return <div className="empty-note">Aucune donnee</div>;
  const values = data.flatMap((row) => fields.map((field) => Number(row[field.key])).filter(Number.isFinite));
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 1);
  const pointsFor = (field) => data.map((row, index) => {
    const x = data.length === 1 ? 10 : 10 + (index * 210) / (data.length - 1);
    const raw = Number(row[field.key]);
    const y = Number.isFinite(raw) ? height - 15 - ((raw - min) * (height - 30)) / Math.max(max - min, 1) : height - 15;
    return `${x},${y}`;
  }).join(" ");
  return (
    <svg className="trend-chart" viewBox={`0 0 230 ${height}`} role="img" aria-label="Evolution">
      <rect x="0" y="0" width="230" height={height} fill="#fff" />
      {[0, 1, 2, 3].map((line) => <line key={line} x1="8" x2="222" y1={15 + line * 28} y2={15 + line * 28} stroke="#d7e5f0" />)}
      {fields.map((field) => <polyline key={field.key} points={pointsFor(field)} fill="none" stroke={field.color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />)}
    </svg>
  );
}

function clinicalNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const normalized = typeof value === "string" ? value.replace(",", ".").trim() : value;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function visitImcValue(poids, taille) {
  const weight = clinicalNumber(poids);
  const height = clinicalNumber(taille);
  if (!weight || !height) return "";
  return (weight / Math.pow(height / 100, 2)).toFixed(1);
}

function fmtClinicalNumber(value, decimals = 2) {
  const n = clinicalNumber(value);
  if (n === null) return "--";
  const maxDecimals = Math.abs(n) >= 10 ? Math.min(decimals, 1) : decimals;
  return n.toLocaleString("fr-FR", { maximumFractionDigits: maxDecimals });
}

function chartDateLabel(value) {
  if (!value) return "--";
  const d = new Date(String(value).replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
}

function scientificSeriesRows(rows, dateKey, series) {
  return [...(rows || [])]
    .filter((row) => series.some((item) => clinicalNumber(row[item.key]) !== null))
    .sort((a, b) => {
      const da = new Date(String(a?.[dateKey] || "").replace(" ", "T")).getTime() || 0;
      const db = new Date(String(b?.[dateKey] || "").replace(" ", "T")).getTime() || 0;
      return da - db;
    })
    .slice(-12);
}

function ScientificTrendChart({
  title,
  subtitle,
  rows,
  dateKey = "measured_at",
  series,
  unit,
  yMin,
  yMax,
  normalRange,
  referenceLines = [],
  height = 190,
}) {
  const data = scientificSeriesRows(rows, dateKey, series);
  if (!data.length) {
    return (
      <div className="scientific-chart-card">
        <div className="scientific-chart-card__header">
          <div>
            <h4>{title}</h4>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        <div className="empty-note scientific-chart-empty">Aucune donnee exploitable</div>
      </div>
    );
  }

  const rawValues = data.flatMap((row) => series.map((item) => clinicalNumber(row[item.key])).filter((v) => v !== null));
  const referenceValues = [
    ...(normalRange || []),
    ...referenceLines.map((line) => line.value),
  ].map(clinicalNumber).filter((v) => v !== null);
  const minValue = yMin ?? Math.min(...rawValues, ...referenceValues);
  const maxValue = yMax ?? Math.max(...rawValues, ...referenceValues);
  const spread = Math.max(maxValue - minValue, 1);
  const low = yMin ?? Math.max(0, minValue - spread * 0.12);
  const high = yMax ?? (maxValue + spread * 0.12);

  const width = 520;
  const margin = { top: 18, right: 22, bottom: 36, left: 58 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;
  const xFor = (index) => margin.left + (data.length === 1 ? plotW / 2 : (index * plotW) / (data.length - 1));
  const yFor = (value) => margin.top + ((high - value) * plotH) / Math.max(high - low, 1);
  const ticks = [0, 1, 2, 3, 4].map((i) => low + ((high - low) * i) / 4).reverse();
  const xLabelIndexes = data.length <= 3
    ? data.map((_, i) => i)
    : [0, Math.floor((data.length - 1) / 2), data.length - 1];

  const linePoints = (item) => data
    .map((row, index) => {
      const value = clinicalNumber(row[item.key]);
      return value === null ? null : `${xFor(index)},${yFor(value)}`;
    })
    .filter(Boolean)
    .join(" ");

  const rangeY1 = normalRange ? yFor(Math.max(normalRange[0], low)) : null;
  const rangeY2 = normalRange ? yFor(Math.min(normalRange[1], high)) : null;

  return (
    <div className="scientific-chart-card">
      <div className="scientific-chart-card__header">
        <div>
          <h4>{title}</h4>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {unit && <span>{unit}</span>}
      </div>
      <svg className="scientific-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
        <rect x="0" y="0" width={width} height={height} fill="#fff" />
        {normalRange && (
          <rect
            x={margin.left}
            y={Math.min(rangeY1, rangeY2)}
            width={plotW}
            height={Math.abs(rangeY2 - rangeY1)}
            fill="#ecfdf5"
          />
        )}
        {ticks.map((tick) => {
          const y = yFor(tick);
          return (
            <g key={tick}>
              <line x1={margin.left} x2={width - margin.right} y1={y} y2={y} stroke="#e2e8f0" strokeWidth="1" />
              <text x={margin.left - 8} y={y + 4} textAnchor="end" className="scientific-chart__tick">{fmtClinicalNumber(tick)}</text>
            </g>
          );
        })}
        {referenceLines.map((line) => {
          const value = clinicalNumber(line.value);
          if (value === null || value < low || value > high) return null;
          const y = yFor(value);
          return (
            <g key={`${line.label}-${line.value}`}>
              <line x1={margin.left} x2={width - margin.right} y1={y} y2={y} stroke={line.color || "#64748b"} strokeWidth="1.4" strokeDasharray="5 4" />
              <text x={width - margin.right} y={y - 5} textAnchor="end" className="scientific-chart__reference">{line.label}</text>
            </g>
          );
        })}
        <line x1={margin.left} x2={margin.left} y1={margin.top} y2={height - margin.bottom} stroke="#94a3b8" />
        <line x1={margin.left} x2={width - margin.right} y1={height - margin.bottom} y2={height - margin.bottom} stroke="#94a3b8" />
        {series.map((item) => {
          const points = linePoints(item);
          if (!points) return null;
          return (
            <g key={item.key}>
              <polyline points={points} fill="none" stroke={item.color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              {data.map((row, index) => {
                const value = clinicalNumber(row[item.key]);
                if (value === null) return null;
                return <circle key={`${item.key}-${index}`} cx={xFor(index)} cy={yFor(value)} r="3.2" fill="#fff" stroke={item.color} strokeWidth="2" />;
              })}
            </g>
          );
        })}
        {xLabelIndexes.map((index) => (
          <text key={index} x={xFor(index)} y={height - 12} textAnchor="middle" className="scientific-chart__tick">
            {chartDateLabel(data[index]?.[dateKey])}
          </text>
        ))}
      </svg>
      <div className="scientific-chart-card__legend">
        {series.map((item) => {
          const latest = [...data].reverse().map((row) => clinicalNumber(row[item.key])).find((v) => v !== null);
          return (
            <span key={item.key}>
              <i style={{ background: item.color }} />
              {item.label}
              <strong>{fmtClinicalNumber(latest, item.decimals ?? 2)}</strong>
            </span>
          );
        })}
      </div>
    </div>
  );
}

function ScoreBadge({ label, score }) {
  return (
    <div className={`score-card score-card--${score?.level || "missing"}`}>
      <span>{label}</span>
      <strong>{score?.value ?? "--"}</strong>
      <em>{score?.level || "missing"}</em>
    </div>
  );
}

function CardioProfilePanel({ patient, cardio, onSave }) {
  const [form, setForm] = useState({});
  const keys = [
    ["hypertension", "Hypertension"],
    ["diabetes", "Diabete"],
    ["smoking", "Tabac"],
    ["obesity", "Obesite"],
    ["dyslipidemia", "Dyslipidemie"],
    ["family_history_heart_disease", "Famille cardio"],
    ["previous_infarction", "Infarctus"],
    ["previous_stroke", "AVC/AIT"],
    ["previous_angioplasty", "Angioplastie"],
    ["previous_bypass", "Pontage"],
    ["heart_failure", "Insuffisance cardiaque"],
    ["vascular_disease", "Maladie vasculaire"],
    ["abnormal_renal_function", "Renal anormal"],
    ["abnormal_liver_function", "Foie anormal"],
    ["bleeding_history", "Saignement"],
    ["labile_inr", "INR labile"],
    ["alcohol_or_drugs", "Alcool/AINS"]
  ];

  useEffect(() => {
    setForm(cardio?.profile || {});
  }, [cardio?.profile?.updated_at, patient?.id]);

  function update(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  return (
    <div className="cardio-profile-grid">
      <section className="tool-card">
        <h3><ShieldCheck size={16} /> Facteurs de risque et evenements</h3>
        <div className="check-grid">
          {keys.map(([key, label]) => <CheckField key={key} label={label} checked={form[key]} onChange={(value) => update(key, value)} />)}
        </div>
        <TextArea compact label="Medicaments actuels" value={form.current_medications || ""} onChange={(value) => update("current_medications", value)} />
        <button className="btn btn--primary" disabled={!patient} onClick={() => onSave(form)}><Save size={16} /> Enregistrer profil cardio</button>
      </section>
      <section className="tool-card">
        <h3><AlertTriangle size={16} /> Alertes patient</h3>
        {(cardio?.alerts || []).map((alert, index) => <div key={index} className={`ai-warning ai-warning--${alert.level}`}>{alert.message}</div>)}
        {!(cardio?.alerts || []).length && <div className="ai-warning ai-warning--ok">Aucune alerte cardio active.</div>}
      </section>
    </div>
  );
}

function VitalsPanel({ patient, cardio, onSave }) {
  const [form, setForm] = useState({ measured_at: new Date().toISOString().slice(0, 16), systolic_bp: "", diastolic_bp: "", heart_rate: "", oxygen_saturation: "", weight: "", height: "", notes: "" });
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  function submit() {
    onSave({
      ...form,
      measured_at: form.measured_at.replace("T", " "),
      systolic_bp: form.systolic_bp ? Number(form.systolic_bp) : null,
      diastolic_bp: form.diastolic_bp ? Number(form.diastolic_bp) : null,
      heart_rate: form.heart_rate ? Number(form.heart_rate) : null,
      oxygen_saturation: form.oxygen_saturation ? Number(form.oxygen_saturation) : null,
      weight: form.weight ? Number(form.weight) : null,
      height: form.height ? Number(form.height) : null
    });
  }

  return (
    <div className="vitals-grid">
      <section className="tool-card">
        <h3><Activity size={16} /> Constantes cardio</h3>
        <div className="compact-form-grid">
          <Field label="Date" type="datetime-local" value={String(form.measured_at || "").replace(" ", "T").slice(0, 16)} onChange={(value) => update("measured_at", value)} />
          <Field label="PAS" value={form.systolic_bp} onChange={(value) => update("systolic_bp", value)} />
          <Field label="PAD" value={form.diastolic_bp} onChange={(value) => update("diastolic_bp", value)} />
          <Field label="FrÃ©quence cardiaque (FC)" value={form.heart_rate} onChange={(value) => update("heart_rate", value)} />
          <Field label="SpO2" value={form.oxygen_saturation} onChange={(value) => update("oxygen_saturation", value)} />
          <Field label="Poids" value={form.weight} onChange={(value) => update("weight", value)} />
          <Field label="Taille cm" value={form.height} onChange={(value) => update("height", value)} />
        </div>
        <button className="btn btn--primary" disabled={!patient} onClick={submit}><Save size={16} /> Ajouter constantes</button>
      </section>
      <section className="tool-card">
        <h3>Evolution TA / FC</h3>
        <LineChart rows={cardio?.vitals || []} fields={[{ key: "systolic_bp", color: "#c74435" }, { key: "diastolic_bp", color: "#2b84bd" }, { key: "heart_rate", color: "#309b72" }]} />
      </section>
      <section className="tool-card document-list">
        <h3>Historique constantes</h3>
        {(cardio?.vitals || []).slice(0, 10).map((vital) => (
          <div key={vital.id} className={`mini-row ${vital.systolic_bp >= 160 ? "is-urgent" : ""}`}>
            <strong>{String(vital.measured_at || "").slice(0, 16)} - {vital.systolic_bp || "--"}/{vital.diastolic_bp || "--"}</strong>
            <span>FC {vital.heart_rate || "--"} / SpO2 {vital.oxygen_saturation || "--"} / BMI {vital.bmi || "--"}</span>
          </div>
        ))}
      </section>
    </div>
  );
}

function ScoresPanel({ cardio }) {
  const scores = cardio?.scores || {};
  return (
    <div className="scores-grid">
      <ScoreBadge label="Framingham 10 ans" score={scores.framingham_10y} />
      <ScoreBadge label="CHA2DS2-VASc" score={scores.cha2ds2_vasc} />
      <ScoreBadge label="HAS-BLED" score={scores.has_bled} />
      <ScoreBadge label="ASCVD 10 ans" score={scores.ascvd_10y} />
      <section className="tool-card">
        <h3>Inputs calcul</h3>
        <p className="summary-box">{JSON.stringify(scores.inputs || {}, null, 2)}</p>
        <p className="disclaimer">{scores.disclaimer}</p>
      </section>
    </div>
  );
}

function ECGPanel({ patient, detail, cardio, onSave }) {
  const [form, setForm] = useState({ document_id: "", recorded_at: new Date().toISOString().slice(0, 16), rhythm: "", heart_rate: "", pr_ms: "", qrs_ms: "", qt_ms: "", qtc_ms: "", annotations: "" });
  const [zoom, setZoom] = useState(1);
  const ecgDocs = (detail?.documents || []).filter((doc) => (doc.type_document || "").toLowerCase().includes("ecg") || (doc.mime_type || "").startsWith("image/"));
  const selectedDoc = ecgDocs.find((doc) => String(doc.id) === String(form.document_id)) || ecgDocs[0];
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  function submit() {
    onSave({
      ...form,
      document_id: form.document_id ? Number(form.document_id) : null,
      recorded_at: form.recorded_at.replace("T", " "),
      heart_rate: form.heart_rate ? Number(form.heart_rate) : null,
      pr_ms: form.pr_ms ? Number(form.pr_ms) : null,
      qrs_ms: form.qrs_ms ? Number(form.qrs_ms) : null,
      qt_ms: form.qt_ms ? Number(form.qt_ms) : null,
      qtc_ms: form.qtc_ms ? Number(form.qtc_ms) : null
    });
  }

  return (
    <div className="ecg-layout">
      <section className="tool-card">
        <h3><FileImage size={16} /> ECG viewer</h3>
        <select value={form.document_id || selectedDoc?.id || ""} onChange={(event) => update("document_id", event.target.value)}>
          <option value="">ECG sans fichier</option>
          {ecgDocs.map((doc) => <option key={doc.id} value={doc.id}>{doc.original_name}</option>)}
        </select>
        <input type="range" min="1" max="2.5" step="0.1" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
        <div className="ecg-viewer">
          {selectedDoc ? <img style={{ transform: `scale(${zoom})` }} src={`${apiBase}/api/documents/${selectedDoc.id}`} alt="ECG" /> : <ECGChart />}
        </div>
      </section>
      <section className="tool-card">
        <h3>Interpretation assistee</h3>
        <div className="compact-form-grid">
          <Field label="Date ECG" type="datetime-local" value={String(form.recorded_at || "").replace(" ", "T").slice(0, 16)} onChange={(value) => update("recorded_at", value)} />
          <Field label="Rythme" value={form.rhythm} onChange={(value) => update("rhythm", value)} />
          <Field label="FC" value={form.heart_rate} onChange={(value) => update("heart_rate", value)} />
          <Field label="PR ms" value={form.pr_ms} onChange={(value) => update("pr_ms", value)} />
          <Field label="QRS ms" value={form.qrs_ms} onChange={(value) => update("qrs_ms", value)} />
          <Field label="QT ms" value={form.qt_ms} onChange={(value) => update("qt_ms", value)} />
          <Field label="QTc ms" value={form.qtc_ms} onChange={(value) => update("qtc_ms", value)} />
        </div>
        <TextArea compact label="Annotations ECG" value={form.annotations} onChange={(value) => update("annotations", value)} />
        <button className="btn btn--primary" disabled={!patient} onClick={submit}><Save size={16} /> Enregistrer ECG</button>
      </section>
      <section className="tool-card document-list">
        <h3>ECG recents</h3>
        {(cardio?.ecgs || []).slice(0, 8).map((ecg) => (
          <div key={ecg.id} className={`mini-row ${ecg.severity === "critical" ? "is-urgent" : ""}`}>
            <strong>{String(ecg.recorded_at || "").slice(0, 16)} - {ecg.rhythm || "Rythme non renseigne"}</strong>
            <span>FC {ecg.heart_rate || "--"} / QTc {ecg.qtc_ms || "--"} / {ecg.severity}</span>
          </div>
        ))}
      </section>
    </div>
  );
}

function ImagingLabsPanel({ patient, cardio, onSaveImaging, onSaveLabs }) {
  const [imaging, setImaging] = useState({ imaging_type: "Echocardiographie", performed_at: new Date().toISOString().slice(0, 16), ejection_fraction: "", valve_status: "", wall_motion: "", report: "" });
  const [lab, setLab] = useState({ measured_at: new Date().toISOString().slice(0, 16), total_cholesterol: "", ldl: "", hdl: "", triglycerides: "", troponin: "", bnp: "", nt_probnp: "", creatinine: "" });
  const ui = (key, value) => setImaging((current) => ({ ...current, [key]: value }));
  const ul = (key, value) => setLab((current) => ({ ...current, [key]: value }));
  const numberOrNull = (value) => value === "" ? null : Number(value);

  return (
    <div className="imaging-labs-grid">
      <section className="tool-card">
        <h3>Imagerie cardio</h3>
        <SelectField label="Type" value={imaging.imaging_type} onChange={(value) => ui("imaging_type", value)}>
          <option>Echocardiographie</option>
          <option>IRM cardiaque</option>
          <option>Scanner coronaire</option>
        </SelectField>
        <div className="compact-form-grid">
          <Field label="Date" type="datetime-local" value={String(imaging.performed_at || "").replace(" ", "T").slice(0, 16)} onChange={(value) => ui("performed_at", value)} />
          <Field label="FEVG %" value={imaging.ejection_fraction} onChange={(value) => ui("ejection_fraction", value)} />
          <Field label="Valves" value={imaging.valve_status} onChange={(value) => ui("valve_status", value)} />
          <Field label="Cinetique" value={imaging.wall_motion} onChange={(value) => ui("wall_motion", value)} />
        </div>
        <TextArea compact label="Compte rendu structure" value={imaging.report} onChange={(value) => ui("report", value)} />
        <button className="btn btn--primary" disabled={!patient} onClick={() => onSaveImaging({ ...imaging, performed_at: imaging.performed_at.replace("T", " "), ejection_fraction: numberOrNull(imaging.ejection_fraction) })}><Save size={16} /> Enregistrer imagerie</button>
      </section>
      <section className="tool-card">
        <h3>Biologie cardio</h3>
        <div className="compact-form-grid">
          <Field label="Date" type="datetime-local" value={String(lab.measured_at || "").replace(" ", "T").slice(0, 16)} onChange={(value) => ul("measured_at", value)} />
          <Field label="Chol total" value={lab.total_cholesterol} onChange={(value) => ul("total_cholesterol", value)} />
          <Field label="LDL" value={lab.ldl} onChange={(value) => ul("ldl", value)} />
          <Field label="HDL" value={lab.hdl} onChange={(value) => ul("hdl", value)} />
          <Field label="TG" value={lab.triglycerides} onChange={(value) => ul("triglycerides", value)} />
          <Field label="Troponine" value={lab.troponin} onChange={(value) => ul("troponin", value)} />
          <Field label="BNP" value={lab.bnp} onChange={(value) => ul("bnp", value)} />
          <Field label="NT-proBNP" value={lab.nt_probnp} onChange={(value) => ul("nt_probnp", value)} />
          <Field label="Creatinine" value={lab.creatinine} onChange={(value) => ul("creatinine", value)} />
        </div>
        <button className="btn btn--primary" disabled={!patient} onClick={() => onSaveLabs(Object.fromEntries(Object.entries({ ...lab, measured_at: lab.measured_at.replace("T", " ") }).map(([key, value]) => [key, key === "measured_at" ? value : numberOrNull(value)])))}><Save size={16} /> Enregistrer biologie</button>
      </section>
      <section className="tool-card">
        <h3>Trends LDL / HDL / Creatinine</h3>
        <LineChart rows={cardio?.labs || []} fields={[{ key: "ldl", color: "#c74435" }, { key: "hdl", color: "#309b72" }, { key: "creatinine", color: "#2b84bd" }]} />
      </section>
    </div>
  );
}

// Severity classifier for cardio diagnoses â†’ why it's danger / warning / normal
const CARDIO_DIAG_SEVERITY = [
  { rx: /infarct|stemi|nstemi|sca|syndrome coronaire/i, level: "danger",  reason: "Urgence vitale \u2014 atteinte myocardique aigu\u00eb, prise en charge imm\u00e9diate." },
  { rx: /insuffisance card|heart failure|\bicc?\b|hf/i,  level: "danger",  reason: "Risque \u00e9lev\u00e9 de d\u00e9compensation, mortalit\u00e9 \u00e0 5 ans importante." },
  { rx: /av(c|c)|stroke|accident vasc/i,                  level: "danger",  reason: "Atteinte neurologique \u2014 risque de r\u00e9cidive et de s\u00e9quelles." },
  { rx: /embolie|thromb/i,                                 level: "danger",  reason: "Risque thromboembolique majeur \u2014 anticoagulation \u00e0 \u00e9valuer." },
  { rx: /aryth|fa\b|fibrill/i,                            level: "warning", reason: "Risque thromboembolique et h\u00e9modynamique \u2014 score CHA2DS2-VASc requis." },
  { rx: /angor|isch[Ã©e]m|coronar/i,                       level: "warning", reason: "Maladie coronarienne \u2014 risque \u00e9v\u00e9nement aigu, optimiser FDR." },
  { rx: /valvulopath|st[Ã©e]nose|insuf.*aort|mitral/i,     level: "warning", reason: "Valvulopathie \u2014 surveillance \u00e9chographique p\u00e9riodique." },
  { rx: /hypertension|\bhta\b/i,                          level: "warning", reason: "FDR cardiovasculaire majeur \u2014 contr\u00f4le tensionnel < 140/90 mmHg." },
  { rx: /diab[Ã©e]t/i,                                      level: "warning", reason: "FDR cardiovasculaire \u2014 cible HbA1c < 7%, surveillance r\u00e9nale." },
  { rx: /dyslipid|cholest[Ã©e]rol/i,                       level: "warning", reason: "FDR athromateux \u2014 statine selon SCORE2." },
  { rx: /bpco|asthme/i,                                    level: "warning", reason: "Comorbidit\u00e9 respiratoire \u2014 prudence b\u00eata-bloquants." },
];
function classifyDiagnosis(label) {
  const s = String(label || "");
  for (const r of CARDIO_DIAG_SEVERITY) {
    if (r.rx.test(s)) return r;
  }
  return { level: "normal", reason: "Pathologie courante \u2014 surveillance standard." };
}

function DiagnosisTreatmentPanel({ patient, cardio, medications, onDiagnosis, onDeleteDiagnosis, onSavePrescription }) {
  const QUICK_DIAGNOSES = [
    { label: "Hypertension artÃ©rielle", icon: "â¤ï¸", color: "#dc2626" },
    { label: "Insuffisance coronarienne", icon: "ðŸ«€", color: "#b91c1c" },
    { label: "Insuffisance cardiaque", icon: "ðŸ’”", color: "#9333ea" },
    { label: "Arythmie / FA", icon: "ðŸ“ˆ", color: "#d97706" },
    { label: "Valvulopathie", icon: "ðŸ”¬", color: "#2563eb" },
    { label: "Angor stable", icon: "âš¡", color: "#0891b2" },
    { label: "DiabÃ¨te type 2", icon: "ðŸ©¸", color: "#059669" },
    { label: "DyslipidÃ©mie", icon: "ðŸ§¬", color: "#7c3aed" },
    { label: "BPCO", icon: "ðŸ«", color: "#64748b" },
    { label: "Syndrome mÃ©tabolique", icon: "âš–ï¸", color: "#c2410c" },
  ];
  const cardioMeds = medications.filter((med) =>
    /IEC|Beta|Statine|Anticoag|Diuret|Calcium|ARA|Aspirine|Nitr|Antiarr/i.test(`${med.class_name} ${med.name}`)
  );
  const [rxSearch, setRxSearch] = useState("");
  const [rxResults, setRxResults] = useState([]);
  const [lines, setLines] = useState([]);
  const [diagSearch, setDiagSearch] = useState("");
  const [aiNote, setAiNote] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [safetyAlerts, setSafetyAlerts] = useState([]);
  const [checking, setChecking] = useState(false);
  const recentDiags = (cardio?.diagnoses || []).slice(0, 5);

  // Search medicines for treatment
  useEffect(() => {
    if (rxSearch.length < 2) { setRxResults([]); return; }
    const t = setTimeout(() => api.searchMedicines(rxSearch).then(d => setRxResults(d.rows || [])).catch(() => {}), 200);
    return () => clearTimeout(t);
  }, [rxSearch]);

  // AI safety check on prescription lines
  useEffect(() => {
    if (!patient?.id || !lines.length) { setSafetyAlerts([]); return; }
    setChecking(true);
    const t = setTimeout(() => {
      api.safetyCheck({ patient_id: patient.id, medications: lines.filter(Boolean) })
        .then(r => setSafetyAlerts(r.warnings || []))
        .catch(() => {})
        .finally(() => setChecking(false));
    }, 800);
    return () => clearTimeout(t);
  }, [lines.join("|"), patient?.id]);

  async function askAI() {
    if (!patient?.id) return;
    setAiBusy(true); setAiNote("");
    try {
      const diags = recentDiags.map(d => d.diagnosis).join(", ") || "non spÃ©cifiÃ©";
      const meds = lines.filter(Boolean).join(", ") || "aucun";
      const prompt = `RÃ©sume en 3 lignes les recommandations thÃ©rapeutiques actuelles pour ce patient avec: ${diags}. MÃ©dicaments actuels: ${meds}. Sois concis et pratique.`;
      if (!isCloudConfigured()) {
        setAiNote(doctorCloudRequiredMessage());
        return;
      }
      const cloudResult = await cloudAi.chat(prompt, "chat", 512);
      setAiNote(cloudResponseText(cloudResult));
    } catch (e) { setAiNote("IA indisponible: " + e.message); }
    setAiBusy(false);
  }

  function addLine(name) {
    if (!lines.includes(name)) setLines([...lines, name]);
    setRxSearch(""); setRxResults([]);
  }

  const danger = safetyAlerts.filter(a => a.level === "danger");
  const warns  = safetyAlerts.filter(a => a.level === "warning");

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, alignItems: "start" }}>

      {/* COL 1 â€” DIAGNOSES */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, padding: 16, boxShadow: "0 1px 4px #0001" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: "#dc2626", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <ClipboardList size={16} color="#fff" />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Diagnostic</h3>
              <p style={{ margin: 0, fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b" }}>Cliquez pour enregistrer</p>
            </div>
          </div>
          <input value={diagSearch} onChange={e => setDiagSearch(e.target.value)} placeholder="Filtrerâ€¦"
            style={{ width: "100%", padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: "calc(12px + var(--app-text-bump))", marginBottom: 8, boxSizing: "border-box" }} />
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {QUICK_DIAGNOSES.filter(d => !diagSearch || d.label.toLowerCase().includes(diagSearch.toLowerCase())).map(d => (
              <button key={d.label} disabled={!patient}
                onClick={() => onDiagnosis({ diagnosis: d.label })}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, cursor: "pointer", textAlign: "left", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, color: "#1e293b", transition: "all .12s" }}
                onMouseEnter={e => { e.currentTarget.style.background = d.color + "12"; e.currentTarget.style.borderColor = d.color + "60"; }}
                onMouseLeave={e => { e.currentTarget.style.background = "#f8fafc"; e.currentTarget.style.borderColor = "#e2e8f0"; }}
              >
                <span style={{ fontSize: "calc(15px + var(--app-text-bump))" }}>{d.icon}</span>
                <span style={{ flex: 1 }}>{d.label}</span>
                <Plus size={13} style={{ color: d.color }} />
              </button>
            ))}
          </div>
        </div>

        {/* Recent diagnoses with AI severity + delete */}
        {recentDiags.length > 0 && (
          <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, padding: 14, boxShadow: "0 1px 4px #0001" }}>
            <h4 style={{ margin: "0 0 8px", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: .3 }}>Diagnostics rÃ©cents</h4>
            {recentDiags.map(d => {
              const sev = classifyDiagnosis(d.diagnosis);
              const sevStyle = sev.level === "danger"
                ? { bg: "#fef2f2", border: "#fecaca", text: "#991b1b", badge: "#dc2626", label: "â›” DANGER" }
                : sev.level === "warning"
                ? { bg: "#fffbeb", border: "#fde68a", text: "#92400e", badge: "#d97706", label: "âš  ATTENTION" }
                : { bg: "#f0fdf4", border: "#bbf7d0", text: "#065f46", badge: "#059669", label: "âœ“ NORMAL" };
              return (
                <div key={d.id} style={{ padding: "8px 10px", marginBottom: 6, background: sevStyle.bg, border: `1px solid ${sevStyle.border}`, borderRadius: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 4 }}>
                    <span style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", flex: 1 }}>{d.diagnosis}</span>
                    <span style={{ fontSize: "calc(9px + var(--app-text-bump))", padding: "2px 6px", borderRadius: 4, fontWeight: 800, background: sevStyle.badge, color: "#fff" }}>{sevStyle.label}</span>
                    {onDeleteDiagnosis && (
                      <button onClick={() => onDeleteDiagnosis(d.id)} title="Supprimer ce diagnostic"
                        style={{ background: "none", border: "none", cursor: "pointer", color: "#94a3b8", padding: 2, display: "flex", alignItems: "center" }}>
                        <X size={13} />
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: "calc(10.5px + var(--app-text-bump))", color: sevStyle.text, lineHeight: 1.4 }}>
                    <strong>Pourquoi&nbsp;:</strong> {sev.reason}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* COL 2 â€” TREATMENT BUILDER */}
      <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, padding: 16, boxShadow: "0 1px 4px #0001" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <div style={{ width: 32, height: 32, borderRadius: 8, background: "#2563eb", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Pill size={16} color="#fff" />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Traitement</h3>
            <p style={{ margin: 0, fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b" }}>Recherche + raccourcis cardio</p>
          </div>
        </div>

        {/* Search */}
        <div style={{ position: "relative", marginBottom: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", border: "1.5px solid #bfdbfe", borderRadius: 10, background: "#eff6ff" }}>
            <Search size={14} style={{ color: "#2563eb", flexShrink: 0 }} />
            <input value={rxSearch} onChange={e => setRxSearch(e.target.value)} placeholder="Rechercher un mÃ©dicamentâ€¦"
              style={{ flex: 1, border: "none", background: "transparent", fontSize: "calc(13px + var(--app-text-bump))", outline: "none", color: "#0f172a" }} />
          </div>
          {rxResults.length > 0 && (
            <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, boxShadow: "0 6px 20px rgba(0,0,0,.12)", zIndex: 50, maxHeight: 220, overflowY: "auto" }}>
              {rxResults.map(med => (
                <button key={med.id} onClick={() => addLine(
                    med.brand_name
                    + (med.dosage_strength ? " " + med.dosage_strength : "")
                    + (med.default_posology ? " \u2014 " + med.default_posology : "")
                  )}
                  style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: "none", border: "none", cursor: "pointer", textAlign: "left", borderBottom: "1px solid #f8fafc" }}
                  onMouseEnter={e => e.currentTarget.style.background = "#eff6ff"}
                  onMouseLeave={e => e.currentTarget.style.background = "none"}
                >
                  <Plus size={13} style={{ color: "#2563eb" }} />
                  <div>
                    <div style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700 }}>{med.brand_name}</div>
                    <div style={{ fontSize: "calc(10px + var(--app-text-bump))", color: "#64748b" }}>{med.dci} {med.dosage_strength}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Cardio quick-add */}
        <div style={{ marginBottom: 10 }}>
          <p style={{ fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", margin: "0 0 6px", textTransform: "uppercase", letterSpacing: .3 }}>Raccourcis cardio</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            {cardioMeds.slice(0, 12).map(med => (
              <button key={med.id} onClick={() => addLine(med.name + (med.dosage || med.default_dose ? " " + (med.dosage || med.default_dose) : ""))}
                style={{ padding: "4px 10px", background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 12, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, color: "#1e40af", cursor: "pointer" }}>
                + {med.name}
              </button>
            ))}
          </div>
        </div>

        {/* Lines list */}
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          {lines.map((line, i) => {
            const alert = safetyAlerts.find(a => a.message?.toLowerCase().includes(line.toLowerCase().split(" ")[0]));
            return (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 5, padding: "7px 10px", background: alert?.level === "danger" ? "#fef2f2" : alert?.level === "warning" ? "#fffbeb" : "#f8fafc", border: `1px solid ${alert?.level === "danger" ? "#fecaca" : alert?.level === "warning" ? "#fde68a" : "#e2e8f0"}`, borderRadius: 8 }}>
                <input value={line} onChange={e => setLines(lines.map((l, j) => j === i ? e.target.value : l))}
                  style={{ flex: 1, border: "none", background: "transparent", fontSize: "calc(12px + var(--app-text-bump))", outline: "none" }} />
                {alert && (
                  <span style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, padding: "2px 6px", borderRadius: 8, background: alert.level === "danger" ? "#fecaca" : "#fde68a", color: alert.level === "danger" ? "#991b1b" : "#92400e" }}>
                    {alert.level === "danger" ? "â›”" : "âš ï¸"}
                  </span>
                )}
                {!alert && line && <span style={{ fontSize: "calc(10px + var(--app-text-bump))", color: "#059669" }}>âœ“</span>}
                <button onClick={() => setLines(lines.filter((_, j) => j !== i))} style={{ background: "none", border: "none", cursor: "pointer", color: "#94a3b8", padding: 2 }}><X size={12} /></button>
              </div>
            );
          })}
          <button onClick={() => setLines([...lines, ""])}
            style={{ padding: "7px", border: "2px dashed #e2e8f0", borderRadius: 8, background: "none", cursor: "pointer", color: "#64748b", fontSize: "calc(12px + var(--app-text-bump))", display: "flex", alignItems: "center", justifyContent: "center", gap: 5 }}>
            <Plus size={12} /> Ligne libre
          </button>
        </div>
      </div>

      {/* COL 3 â€” AI SUMMARY + SAVE */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {/* AI recommendation */}
        <div style={{ background: "linear-gradient(135deg,#faf5ff,#f0f9ff)", border: "1.5px solid #c4b5fd", borderRadius: 14, padding: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: "#7c3aed", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Sparkles size={15} color="#fff" />
              </div>
              <span style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#4c1d95" }}>Aide IA</span>
            </div>
            <button onClick={askAI} disabled={aiBusy || !patient}
              style={{ padding: "5px 12px", background: aiBusy ? "#a78bfa" : "#7c3aed", color: "#fff", border: "none", borderRadius: 7, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
              {aiBusy ? <><Loader2 size={10} style={{ animation: "spin 1s linear infinite" }} /> Analyseâ€¦</> : <><Sparkles size={10} /> Analyser</>}
            </button>
          </div>
          {aiNote
            ? <div style={{ fontSize: "calc(12px + var(--app-text-bump))", lineHeight: 1.65, color: "#1e1b4b", background: "#fff", borderRadius: 8, padding: "10px 12px", border: "1px solid #e9d5ff", whiteSpace: "pre-wrap" }}>{aiNote}</div>
            : <p style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#7c3aed", margin: 0, fontStyle: "italic" }}>Cliquez sur "Analyser" pour obtenir les recommandations IA basÃ©es sur les diagnostics et traitements du patient.</p>
          }
        </div>

        {/* Safety summary */}
        {(danger.length > 0 || warns.length > 0) && (
          <div style={{ background: danger.length > 0 ? "#fef2f2" : "#fffbeb", border: `1px solid ${danger.length > 0 ? "#fecaca" : "#fde68a"}`, borderRadius: 12, padding: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: "calc(12px + var(--app-text-bump))", color: danger.length > 0 ? "#991b1b" : "#92400e", marginBottom: 6 }}>
              <AlertTriangle size={14} />
              {danger.length > 0 ? `${danger.length} alerte(s) critique(s)` : `${warns.length} avertissement(s)`}
              {checking && <Loader2 size={11} style={{ animation: "spin 1s linear infinite", marginLeft: 4 }} />}
            </div>
            {[...danger, ...warns].slice(0, 4).map((a, i) => (
              <div key={i} style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#374151", marginTop: 3, paddingLeft: 8, borderLeft: `2px solid ${a.level === "danger" ? "#dc2626" : "#f59e0b"}` }}>
                {a.message}
              </div>
            ))}
          </div>
        )}

        {/* Save button */}
        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, padding: 16 }}>
          <h4 style={{ margin: "0 0 10px", fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Sauvegarder la prescription</h4>
          <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b", marginBottom: 10 }}>
            {lines.filter(Boolean).length > 0
              ? <><strong style={{ color: "#0f172a" }}>{lines.filter(Boolean).length}</strong> mÃ©dicament(s) dans la prescription</>
              : "Aucun mÃ©dicament ajoutÃ©"
            }
          </div>
          <button disabled={!patient || !lines.filter(Boolean).length}
            onClick={() => onSavePrescription(lines.filter(Boolean))}
            style={{ width: "100%", padding: "10px", background: (!patient || !lines.filter(Boolean).length) ? "#e2e8f0" : "#1d4ed8", color: (!patient || !lines.filter(Boolean).length) ? "#94a3b8" : "#fff", border: "none", borderRadius: 10, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, cursor: !patient || !lines.filter(Boolean).length ? "not-allowed" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
            <Save size={14} /> Enregistrer la prescription
          </button>
        </div>
      </div>
    </div>
  );
}

function FollowupPanel({ patient, cardio, appointments, onAutoFollowup, onSaveAppointment }) {
  return (
    <div className="patient-rdv-layout">
      <AppointmentPanel patient={patient} appointments={appointments} onSave={onSaveAppointment} />
      <section className="tool-card document-list">
        <h3>Suivi cardio</h3>
        <button className="btn btn--primary" disabled={!patient} onClick={onAutoFollowup}><CalendarDays size={16} /> Suivi automatique</button>
        {(cardio?.followups || []).slice(0, 10).map((item) => (
          <div key={item.id} className={`mini-row ${item.priority === "urgent" ? "is-urgent" : ""}`}>
            <strong>{String(item.due_at || "").slice(0, 16)} - {item.reason}</strong>
            <span>{item.priority} / {item.status}</span>
          </div>
        ))}
      </section>
    </div>
  );
}

function AppointmentPanel({ patient, appointments, onSave }) {
  const makeInitialForm = () => ({ ...blankAppointment, scheduled_at: new Date().toISOString().slice(0, 16) });
  const [form, setForm] = useState(makeInitialForm);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const patientAppointments = useMemo(
    () => (appointments || [])
      .filter((item) => patient?.id && String(item.patient_id) === String(patient.id))
      .sort((a, b) => {
        const da = new Date(String(a.scheduled_at || "").replace(" ", "T")).getTime() || 0;
        const db = new Date(String(b.scheduled_at || "").replace(" ", "T")).getTime() || 0;
        return da - db;
      }),
    [appointments, patient]
  );
  const nowTime = Date.now();
  const upcomingAppointments = patientAppointments.filter((item) => {
    const t = new Date(String(item.scheduled_at || "").replace(" ", "T")).getTime();
    return !Number.isFinite(t) || t >= nowTime;
  });
  const pastAppointments = patientAppointments
    .filter((item) => {
      const t = new Date(String(item.scheduled_at || "").replace(" ", "T")).getTime();
      return Number.isFinite(t) && t < nowTime;
    })
    .reverse();

  function update(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit() {
    if (!patient?.id || saving) return;
    setSaving(true);
    setMessage("");
    try {
      await onSave({
        ...form,
        patient_id: patient.id,
        scheduled_at: String(form.scheduled_at || "").replace("T", " "),
      });
      setForm(makeInitialForm());
      setMessage("Rendez-vous ajoute.");
      setTimeout(() => setMessage(""), 3500);
    } catch (e) {
      setMessage(`Erreur: ${e.message || "creation impossible"}`);
    } finally {
      setSaving(false);
    }
  }

  function fmtAppointmentDate(value) {
    if (!value) return "--";
    const d = new Date(String(value).replace(" ", "T"));
    if (Number.isNaN(d.getTime())) return String(value).slice(0, 16).replace("T", " ");
    return d.toLocaleString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function appointmentStatusMeta(status) {
    const key = String(status || "normal")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const statusKey = key === "annule" || key === "canceled" ? "cancelled" : key;
    const labels = {
      urgent: "Urgent",
      cancelled: "AnnulÃ©",
      done: "TerminÃ©",
      normal: "Normal",
    };
    return {
      key: statusKey || "normal",
      label: labels[statusKey] || status || "Normal",
    };
  }

  const AppointmentRow = ({ item, past = false }) => {
    const status = appointmentStatusMeta(item.status);
    return (
      <div className={`rdv-row ${status.key === "urgent" ? "is-urgent" : ""} ${past ? "is-past" : ""}`}>
        <div className="rdv-row__date">{fmtAppointmentDate(item.scheduled_at)}</div>
        <div className="rdv-row__main">
          <strong>{item.title || "Rendez-vous"}</strong>
          <span>{item.notes || item.reminder_note || "Aucune note"}</span>
        </div>
        <div className="rdv-row__meta">
          <span className={`rdv-status rdv-status--${status.key}`}>{status.label}</span>
          <small>{item.reminder_channel && item.reminder_channel !== "none" ? item.reminder_channel : "sans rappel"}</small>
        </div>
      </div>
    );
  };

  return (
    <div className="patient-rdv-panel">
      <section className="tool-card rdv-create-card">
        <h3><CalendarDays size={16} /> Nouveau rendez-vous</h3>
        <div className="rdv-patient-strip">
          <strong>{patient ? fullname(patient) : "Aucun patient selectionne"}</strong>
          {patient?.telephone && <span>{patient.telephone}</span>}
        </div>
        <Field label="Titre" value={form.title} onChange={(value) => update("title", value)} />
        <Field label="Date / heure" type="datetime-local" value={String(form.scheduled_at || "").replace(" ", "T").slice(0, 16)} onChange={(value) => update("scheduled_at", value)} />
        <SelectField label="Statut" value={form.status} onChange={(value) => update("status", value)}>
          <option value="normal">normal</option>
          <option value="urgent">urgent</option>
        </SelectField>
        <SelectField label="Rappel" value={form.reminder_channel} onChange={(value) => update("reminder_channel", value)}>
          <option value="none">none</option>
          <option value="sms">sms</option>
          <option value="whatsapp">whatsapp</option>
        </SelectField>
        <TextArea compact label="Note rappel" value={form.reminder_note} onChange={(value) => update("reminder_note", value)} />
        <TextArea compact label="Notes internes" value={form.notes} onChange={(value) => update("notes", value)} />
        <button className="btn btn--primary" disabled={!patient || saving} onClick={submit}>
          <Bell size={16} /> {saving ? "Planification..." : "Planifier"}
        </button>
        {message && <div className={message.startsWith("Erreur") ? "soft-error" : "soft-ok"}>{message}</div>}
      </section>

      <section className="tool-card rdv-list-card">
        <header className="rdv-list-header">
          <h3><FileText size={16} /> Rendez-vous du patient</h3>
          <div>
            <span>{upcomingAppointments.length} a venir</span>
            <span>{pastAppointments.length} passes</span>
          </div>
        </header>

        <div className="rdv-section">
          <h4>A venir</h4>
          {upcomingAppointments.length === 0 ? (
            <div className="empty-note">Aucun rendez-vous a venir.</div>
          ) : upcomingAppointments.map((item) => <AppointmentRow key={item.id} item={item} />)}
        </div>

        <div className="rdv-section">
          <h4>Passes</h4>
          {pastAppointments.length === 0 ? (
            <div className="empty-note">Aucun ancien rendez-vous.</div>
          ) : pastAppointments.map((item) => <AppointmentRow key={item.id} item={item} past />)}
        </div>
      </section>
    </div>
  );
}

function DocumentsPanel({ patient, detail, onUpload, onSaveNotes, uploadMode, onFillVisit, onRefreshPatient }) {
  const [file, setFile] = useState(null);
  const [notes, setNotes] = useState("");
  const [selectedDocId, setSelectedDocId] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [qrNonce, setQrNonce] = useState(Date.now());
  const [qrInfo, setQrInfo] = useState(null);
  const [qrDebug, setQrDebug] = useState(null);
  const [aiSettings, setAiSettings] = useState({});
  const [aiAnalyses, setAiAnalyses] = useState([]);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState(null);
  const [aiLoadingDocId, setAiLoadingDocId] = useState(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiMessage, setAiMessage] = useState("");
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [editingAnalysis, setEditingAnalysis] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState("");
  const [valuesDraft, setValuesDraft] = useState([]);
  const [fullscreenDoc, setFullscreenDoc] = useState(null);
  const uploadInputRef = useRef(null);
  const whatsappImportRef = useRef(null);
  const docs = detail?.documents || [];
  const selectedDoc = docs.find((doc) => doc.id === selectedDocId) || docs[0];
  const selectedAnalysis = aiAnalyses.find((item) => item.id === selectedAnalysisId) || aiAnalyses[0];
  const selectedPayload = getAnalysisPayload(selectedAnalysis);
  const analysisSummary = displayAnalysisSummary(selectedAnalysis, selectedPayload);
  const importantPoints = displayImportantPoints(selectedPayload, selectedAnalysis);
  const possibleAbnormalities = displayPossibleAbnormalities(selectedPayload, selectedAnalysis);
  const analysisRecommendation = displayAnalysisRecommendation(selectedPayload, selectedAnalysis);
  const uploadReady = Boolean(uploadMode?.upload_ready);
  const setupMessage = uploadMode?.setup_message || "Configurez le tunnel rÃ©seau pour activer le QR public.";
  const aiModel = aiSettings.AI_LOCKED_MODEL || aiSettings.AI_MODEL_NAME || OR_DEFAULT_MODEL_NAME;
  const documentAiEnabled = isSettingEnabled(aiSettings.AI_DOCUMENT_AI_ENABLED ?? "true");
  const activeAiProvider = aiSettings.AI_PROVIDER || "openrouter";
  const keyConfigured =
    activeAiProvider === "gemini"
      ? aiSettings.AI_GEMINI_API_KEY_CONFIGURED === "true"
      : activeAiProvider === "groq"
      ? aiSettings.AI_GROQ_API_KEY_CONFIGURED === "true"
      : activeAiProvider === "openai"
        ? aiSettings.AI_OPENAI_API_KEY_CONFIGURED === "true"
        : aiSettings.AI_OPENROUTER_API_KEY_CONFIGURED === "true";
  const consentRequired = isSettingEnabled(aiSettings.AI_REQUIRE_MANUAL_CONSENT ?? "false");
  const aiAnalysisMode = aiSettings.AI_ANALYSIS_MODE || "short";
  const [cloudSub, setCloudSub] = useState(null);
  const cloudConfigured = isCloudConfigured();
  const aiUnavailable = !documentAiEnabled || (!keyConfigured && !cloudConfigured);
  const linkedPatientLabel = fullname(patient);
  const remoteActive = uploadMode?.mode === "remote" && String(uploadMode?.active_url || "").startsWith("https://");
  const tunnelStatus = uploadMode?.tunnel?.status || "idle";
  const cloudflareStatus = remoteActive ? "Actif" : (tunnelStatus === "starting" ? "Demarrage" : (uploadMode?.cloudflared_available ? "Disponible" : "Non configure"));
  const trackedClinicalValues = useMemo(() => extractTrackedClinicalValues(valuesDraft), [valuesDraft]);
  const extractedInfo = useMemo(() => getAnalysisKeyValues(selectedAnalysis, valuesDraft), [selectedAnalysis, valuesDraft]);

  useEffect(() => {
    if (isCloudConfigured()) {
      syncCloudSettingsToBackend().catch(() => {});
      cloudAi.subscription().then(setCloudSub).catch(() => {});
    }
  }, []);

  const canSendToAi = selectedDoc && !aiUnavailable && (!consentRequired || consentConfirmed);

  useEffect(() => {
    api.getSettings().then((d) => setAiSettings(d.settings || {})).catch(() => {});
  }, []);

  useEffect(() => {
    setSelectedDocId(null);
    setAiAnalyses([]);
    setSelectedAnalysisId(null);
    setConsentConfirmed(false);
    setQrInfo(null);
    setQrDebug(null);
    setAiError("");
    setAiMessage("");
  }, [patient?.id]);

  useEffect(() => {
    api.qrDebug().then(setQrDebug).catch(() => {});
  }, [patient?.id, qrNonce]);

  useEffect(() => {
    if (!selectedDoc?.id) {
      setAiAnalyses([]);
      setSelectedAnalysisId(null);
      return;
    }
    loadAiAnalyses(selectedDoc.id);
  }, [selectedDoc?.id, selectedDoc?.ai_analysis_id, selectedDoc?.ai_analyzed_at]);

  useEffect(() => {
    if (!patient?.id || !uploadReady || !onRefreshPatient) return;
    const timer = window.setInterval(() => {
      onRefreshPatient?.();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [patient?.id, uploadReady, onRefreshPatient]);

  useEffect(() => {
    setSummaryDraft(displayAnalysisSummary(selectedAnalysis, getAnalysisPayload(selectedAnalysis)));
    setValuesDraft(getAnalysisValues(selectedAnalysis));
    setEditingAnalysis(false);
  }, [selectedAnalysis?.id]);

  function upsertAnalysis(analysis) {
    setAiAnalyses((current) => [analysis, ...current.filter((item) => item.id !== analysis.id)]);
    setSelectedAnalysisId(analysis.id);
  }

  async function loadAiAnalyses(documentId) {
    try {
      const result = await api.documentAiAnalysis(documentId);
      setAiAnalyses(result.rows || []);
      setSelectedAnalysisId(result.rows?.[0]?.id || null);
    } catch (error) {
      setAiError(error.message);
    }
  }

  async function runAiAnalysis(doc, consent = consentConfirmed, reAnalyze = false) {
    if (!doc) return;
    setAiLoadingDocId(doc.id);
    setAiError("");
    setAiMessage("");
    try {
      if (isCloudConfigured()) {
        const localResult = await api.analyzeDocument(doc.id, {
          consent_confirmed: consent,
          analysis_mode: aiAnalysisMode,
          re_analyze: reAnalyze,
          force_local: true,
        });
        const cloudData = await analyzeDocumentWithDoctorCloud(doc, localResult.analysis, aiAnalysisMode);
        const synced = await api.syncCloudAnalysis(doc.id, {
          provider: "cloud",
          model: cloudSub?.ai_model || "doctor-cloud",
          data: cloudData,
        });
        upsertAnalysis(synced.analysis);
        setAiMessage("Analyse Cloud terminee et synchronisee.");
        cloudAi.subscription().then(setCloudSub).catch(() => {});
        await onRefreshPatient?.();
        refreshUsage();
        return;
      }
      // Use the AI vision model whenever a key is configured so that images
      // (ECG, radio, etc.) are analysed even when no OCR text is extractable.
      const result = await api.analyzeDocument(doc.id, { consent_confirmed: consent, analysis_mode: aiAnalysisMode, re_analyze: reAnalyze, force_local: !keyConfigured });
      
      if (result.analysis?.use_cloud && isCloudConfigured()) {
        const cloudResult = await cloudAi.analyzeDocument(doc.id, result.analysis.messages, result.analysis.action_type);
        // Sync cloud result to local DB for persistence
        const synced = await api.syncCloudAnalysis(doc.id, {
          provider: "cloud",
          model: "qwen-2.5-7b",
          data: cloudResult.analysis || cloudResult
        });
        upsertAnalysis(synced.analysis);
        setAiMessage("Analyse Cloud (Qwen) terminÃ©e et synchronisÃ©e.");
        if (isCloudConfigured()) cloudAi.subscription().then(setCloudSub).catch(() => {});
      } else {
        upsertAnalysis(result.analysis);
        setAiMessage(keyConfigured ? "Analyse IA terminee." : "Analyse locale enregistree en brouillon. Connectez l'IA Cloud pour l'analyse distante.");
      }
    } catch (error) {
      setAiError(error.message === "AI analysis unavailable" ? "Analyse IA indisponible" : error.message);
    } finally {
      setAiLoadingDocId(null);
    }
  }

  async function uploadAndAttach(selectedFile) {
    if (!patient || !selectedFile || uploadingDoc) return;
    setUploadingDoc(true);
    setAiError("");
    setAiMessage("");
    setFile(selectedFile);
    try {
      const result = await onUpload(DEFAULT_UPLOAD_DOCUMENT_TYPE, selectedFile, notes);
      setFile(null);
      setNotes("");
      if (uploadInputRef.current) uploadInputRef.current.value = "";
      if (result?.id) {
        setSelectedDocId(result.id);
        setAiMessage("Document ajoute au dossier.");
        if (!consentRequired && documentAiEnabled && (keyConfigured || cloudConfigured)) {
          await runAiAnalysis({ id: result.id, mime_type: selectedFile.type, original_name: selectedFile.name }, false);
        }
      }
    } catch (error) {
      setAiError(error.message || "Erreur upload document");
    } finally {
      setUploadingDoc(false);
    }
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragging(false);
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) uploadAndAttach(dropped);
  }

  function preview() {
    if (!selectedDoc) return <p className="empty-note">Aucun document</p>;
    const url = `${apiBase}/api/documents/${selectedDoc.id}`;
    const isImage = (selectedDoc.mime_type || "").startsWith("image/");
    const isPdf = (selectedDoc.mime_type || "").includes("pdf");
    const expandBtn = (
      <button
        onClick={() => setFullscreenDoc(selectedDoc)}
        style={{
          position: "absolute", top: 8, right: 8, zIndex: 5,
          padding: "6px 12px", background: "#1e40af", color: "#fff",
          border: "none", borderRadius: 6, cursor: "pointer", fontSize: "calc(12px + var(--app-text-bump))",
          fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 5,
          boxShadow: "0 2px 8px rgba(0,0,0,.25)",
        }}
      >
        <Eye size={13} /> Agrandir
      </button>
    );
    if (isImage) {
      return (
        <div style={{ position: "relative" }}>
          {expandBtn}
          <img className="doc-preview" src={url} alt={selectedDoc.original_name} style={{ cursor: "zoom-in" }} onClick={() => setFullscreenDoc(selectedDoc)} />
        </div>
      );
    }
    if (isPdf) {
      return (
        <div style={{ position: "relative" }}>
          {expandBtn}
          <iframe className="doc-preview doc-preview--pdf" src={url} title={selectedDoc.original_name} />
        </div>
      );
    }
    return <a className="btn btn--primary" href={`${url}?download=1`} target="_blank" rel="noreferrer"><Eye size={16} /> TÃ©lÃ©charger</a>;
  }

  function updateValue(index, key, value) {
    setValuesDraft((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  }

  function addValueRow() {
    setValuesDraft((current) => [...current, { analyte: "", value: "", unit: "", reference_range: "", abnormal_flag: "" }]);
  }

  async function refreshQrLink() {
    if (!patient?.id) return;
    const result = await api.mobileUploadToken(patient.id);
    setQrInfo(result);
    setQrNonce(Date.now());
    api.qrDebug().then(setQrDebug).catch(() => {});
    return result;
  }

  async function testQrLink() {
    const result = qrInfo || await refreshQrLink();
    const link = result?.url;
    if (!link) return;
    window.open(link, "_blank", "noopener,noreferrer");
  }

  function editedExtractedJson() {
    return { ...selectedPayload, summary: summaryDraft, extracted_values: valuesDraft, recommendation: analysisRecommendation };
  }

  async function saveEditedAnalysis() {
    if (!selectedAnalysis) return;
    const result = await api.editAiAnalysis(selectedAnalysis.id, {
      summary: summaryDraft,
      extracted_json: editedExtractedJson(),
      risk_level: selectedAnalysis.risk_level,
      confidence: selectedAnalysis.confidence
    });
    upsertAnalysis(result.analysis);
    setEditingAnalysis(false);
    setAiMessage("Modification enregistree.");
  }

  async function acceptAnalysis() {
    if (!selectedAnalysis) return;
    const result = await api.acceptAiAnalysis(selectedAnalysis.id, {
      summary: summaryDraft,
      extracted_json: editedExtractedJson()
    });
    upsertAnalysis(result.analysis);
    setAiMessage("Analyse acceptee par le medecin.");
  }

  async function rejectAnalysis() {
    if (!selectedAnalysis) return;
    const result = await api.rejectAiAnalysis(selectedAnalysis.id);
    upsertAnalysis(result.analysis);
    setAiMessage("Analyse rejetee.");
  }

  async function validateAndSaveClinicalValues() {
    if (!selectedAnalysis) return;
    setAiError("");
    const accepted = await api.acceptAiAnalysis(selectedAnalysis.id, {
      summary: summaryDraft,
      extracted_json: editedExtractedJson()
    });
    upsertAnalysis(accepted.analysis);
    const result = await api.saveAiLabs(selectedAnalysis.id, { values: valuesDraft });
    upsertAnalysis(result.analysis);
    await onRefreshPatient?.();
    const savedTargets = [];
    if (result.lab_result_id) savedTargets.push("biologie");
    if (result.vital_result_id) savedTargets.push("constantes");
    setAiMessage(savedTargets.length ? `Valeurs validees et enregistrees dans ${savedTargets.join(" et ")}.` : "Valeurs validees.");
  }

  return (
    <div className="docs-pro-layout">
      {/* Left Sidebar: Document List */}
      <aside className="docs-pro-sidebar">
        <div className="docs-pro-sidebar__header">
          <FileText size={18} />
          <h3>Documents</h3>
          <span className="docs-pro-count">{docs.length}</span>
        </div>
        <div className="docs-pro-sidebar__body">
          {docs.map((doc) => (
            <div
              key={doc.id}
              className={`docs-pro-doc ${selectedDoc?.id === doc.id ? "is-active" : ""}`}
              style={{ display: "grid", gap: 8 }}
            >
              <button
                type="button"
                onClick={() => setSelectedDocId(doc.id)}
                className="docs-pro-doc__main"
              >
                <div className="docs-pro-doc__icon">
                  {doc.source === "QR Mobile" || doc.source === "mobile-qr" ? <Smartphone size={14} /> : <FileText size={14} />}
                </div>
                <div className="docs-pro-doc__info">
                  <strong>{doc.original_name}</strong>
                  <span>{doc.type_document}</span>
                  <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b" }}>Patient lie: {linkedPatientLabel}</span>
                </div>
                <span className={`docs-pro-doc__badge ${doc.source === "QR Mobile" || doc.source === "mobile-qr" ? "is-qr" : ""}`}>
                  {doc.source === "QR Mobile" || doc.source === "mobile-qr" ? "QR" : doc.type_document?.slice(0, 3)?.toUpperCase()}
                </span>
              </button>
              <div className="docs-pro-doc-ai-row">
                {doc.ai_analysis_id ? (
                  <>
                    <span className={`docs-pro-doc-ai-badge docs-pro-doc-ai-badge--${riskClass(doc.ai_risk_level)}`}>
                      <Bot size={11} /> IA {doc.ai_analysis_status || "draft"}
                    </span>
                    {doc.ai_summary && <span className="docs-pro-doc-ai-summary">{doc.ai_summary}</span>}
                  </>
                ) : (doc.source === "QR Mobile" || doc.source === "mobile-qr") && documentAiEnabled && !consentRequired ? (
                  <span className="docs-pro-doc-ai-badge docs-pro-doc-ai-badge--pending">
                    <Loader2 size={11} /> Analyse auto
                  </span>
                ) : null}
              </div>
              <div className="docs-pro-doc__actions">
                <button className="docs-pro-pill-btn" type="button" onClick={() => setSelectedDocId(doc.id)}>
                  <Eye size={13} /> Apercu
                </button>
                <button
                  className="docs-pro-pill-btn"
                  type="button"
                  disabled={aiUnavailable || aiLoadingDocId === doc.id || (consentRequired && !consentConfirmed)}
                  onClick={() => {
                    setSelectedDocId(doc.id);
                    runAiAnalysis(doc, consentConfirmed, false);
                  }}
                >
                  <Bot size={13} /> Analyser IA
                </button>
              </div>
            </div>
          ))}
          {!docs.length && (
            <div className="docs-pro-empty">
              <FileText size={20} />
              <span>Aucun document</span>
            </div>
          )}
        </div>
      </aside>

      {/* Right: Upload + QR + Preview + AI */}
      <div className="docs-pro-main">
        <section className="docs-pro-card">
          <div className="docs-pro-card__body" style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
              {[
                { label: "QR Upload", value: uploadReady ? "PrÃªt" : "Indisponible", tone: uploadReady ? "#059669" : "#b45309", icon: QrCode },
                { label: "Documents", value: String(docs.length), tone: "#0f172a", icon: FileText },
                { label: "Analyse IA", value: aiUnavailable ? "Indisponible" : "PrÃªte", tone: aiUnavailable ? "#b91c1c" : "#7c3aed", icon: Bot }
              ].map((item) => (
                <div key={item.label} style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 14, background: "#fff" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, color: item.tone, marginBottom: 8 }}>
                    <item.icon size={15} />
                    <strong style={{ fontSize: "calc(12px + var(--app-text-bump))" }}>{item.label}</strong>
                  </div>
                  <div style={{ fontSize: "calc(20px + var(--app-text-bump))", fontWeight: 800, color: "#0f172a" }}>{item.value}</div>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="docs-pro-gen-btn" disabled={!canSendToAi || aiLoadingDocId === selectedDoc?.id} onClick={() => runAiAnalysis(selectedDoc, consentConfirmed, false)}>
                <Bot size={14} /> Analyser IA
              </button>
            </div>
          </div>
        </section>

        {/* Upload Card */}
        <section
          className={`docs-pro-card docs-pro-card--upload ${dragging ? "is-dragging" : ""}`}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <div className="docs-pro-card__header">
            <div className="docs-pro-card__header-left">
              <Upload size={16} />
              <h3>Ajouter un document</h3>
            </div>
          </div>
          <div className="docs-pro-card__body">
            <div className="docs-pro-upload-row">
              <button
                type="button"
                className="docs-pro-upload-primary"
                disabled={!patient || uploadingDoc}
                onClick={() => uploadInputRef.current?.click()}
              >
                {uploadingDoc ? <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} /> : <Upload size={16} />}
                <span>{uploadingDoc ? "Ajout au dossier..." : "Choisir et ajouter au dossier"}</span>
                <small>{file?.name || "Images, PDF, DICOM, DOCX, XLSX"}</small>
              </button>
            </div>
            <div className="docs-pro-field">
              <TextArea compact label="Notes document" value={notes} onChange={setNotes} />
            </div>
            <div className="docs-pro-upload-help">
              <Upload size={13} />
              <span>Un clic suffit: le fichier est choisi, ajoute au dossier, puis analyse automatiquement si l'IA est disponible. Vous pouvez aussi glisser-deposer ici.</span>
            </div>
            <input
              ref={uploadInputRef}
              id="doc-file-input"
              type="file"
              accept="image/*,.pdf,.dcm,.dicom,.txt,.csv,.docx,.xlsx"
              style={{ display: "none" }}
              onChange={(event) => {
                const selectedFile = event.target.files?.[0];
                if (selectedFile) uploadAndAttach(selectedFile);
              }}
            />
            <div style={{ display: "none" }}>
              <button
                type="button"
                disabled={!patient}
                onClick={() => whatsappImportRef.current?.click()}
                title="Importer une image/PDF reÃ§u par WhatsApp (tÃ©lÃ©charger le fichier depuis WhatsApp d'abord)"
                style={{
                  padding: "10px 16px", borderRadius: 8, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600,
                  border: "none", cursor: patient ? "pointer" : "not-allowed",
                  background: patient ? "#25D366" : "#cbd5e1", color: "#fff",
                  display: "inline-flex", alignItems: "center", gap: 6,
                  opacity: patient ? 1 : .6,
                }}
              >
                <MessageCircle size={14} /> Importer depuis WhatsApp
              </button>
              <input
                ref={whatsappImportRef}
                type="file"
                accept="image/*,.pdf,.txt,.csv,.docx,.xlsx"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setFile(f);
                }}
              />
            </div>
            {!patient && <div className="docs-pro-hint">Selectionnez un patient pour uploader un document</div>}
          </div>
        </section>

        {/* QR Card */}
        <section className="docs-pro-card">
          <div className="docs-pro-card__header">
            <div className="docs-pro-card__header-left">
              <QrCode size={16} />
              <h3>QR upload telephone</h3>
            </div>
          </div>
          <div className="docs-pro-card__body">
            <div className="docs-pro-qr">
              {patient && uploadReady ? (
                <img src={`${apiBase}/api/patients/${patient.id}/qr?v=${qrNonce}`} alt="QR patient" />
              ) : (
                <div className="docs-pro-qr__placeholder">
                  <QrCode size={28} />
                  <span>{patient ? setupMessage : "Selectionnez un patient"}</span>
                </div>
              )}
            </div>
            {uploadReady && (
              <div className="docs-pro-qr__url">
                <Link size={12} />
                <span>{qrDebug?.active_url || uploadMode?.active_url || "local"}</span>
              </div>
            )}
            {qrInfo?.url && (
              <a className="docs-pro-qr__link" href={qrInfo.url} target="_blank" rel="noreferrer">{qrInfo.url}</a>
            )}
            <div className="docs-pro-qr__actions">
              <button className="docs-pro-pill-btn" disabled={!patient || !uploadReady} onClick={refreshQrLink}>
                <QrCode size={13} /> Nouveau QR 15 min
              </button>
              <button className="docs-pro-pill-btn" disabled={!patient || !uploadReady} onClick={testQrLink}>
                <Eye size={13} /> Test QR Link
              </button>
            </div>
            {qrDebug && (
              <div className="docs-pro-qr__debug">
                <span className={qrDebug.mobile_route_ok ? "is-ok" : "is-error"}>Mobile: {qrDebug.mobile_route_ok ? "OK" : "Erreur"}</span>
                <span className={qrDebug.upload_route_ok ? "is-ok" : "is-error"}>Upload: {qrDebug.upload_route_ok ? "OK" : "Erreur"}</span>
              </div>
            )}
            {patient && (
              <div className="docs-pro-qr__reports">
                <a href={`${apiBase}/api/patients/${patient.id}/cardiology-report/pdf`} target="_blank" rel="noreferrer">
                  <FileText size={13} /> Compte rendu
                </a>
                <a href={`${apiBase}/api/patients/${patient.id}/hospitalization-letter/pdf`} target="_blank" rel="noreferrer">
                  <FileText size={13} /> Lettre hospit.
                </a>
              </div>
            )}
          </div>
        </section>

        {/* Preview Card */}
        <section className="docs-pro-card docs-pro-card--preview">
          <div className="docs-pro-card__header">
            <div className="docs-pro-card__header-left">
              <Eye size={16} />
              <h3>Apercu</h3>
            </div>
            {selectedDoc && (
              <div className="docs-pro-card__header-right">
                <span className="docs-pro-tag">{selectedDoc.type_document}</span>
              </div>
            )}
          </div>
          <div className="docs-pro-card__body">
            {preview()}
            {selectedDoc && <DocumentNoteEditor doc={selectedDoc} onSave={onSaveNotes} />}
          </div>
        </section>

        {/* AI Analysis Card */}
        <section className="docs-pro-card docs-pro-card--ai">
          <div className="docs-pro-card__header">
            <div className="docs-pro-card__header-left">
              <Bot size={16} />
              <h3>Analyse IA document</h3>
              {selectedAnalysis && (
                <span className={`docs-pro-risk docs-pro-risk--${riskClass(selectedAnalysis.risk_level)}`}>
                  {selectedAnalysis.risk_level || "n/a"}
                </span>
              )}
            </div>
          </div>
          <div className="docs-pro-card__body">
            <div className="docs-pro-ai-meta">
              <span className="docs-pro-ai-badge">Mode: <strong>{aiAnalysisMode}</strong></span>
              {cloudSub ? (
                <span className={`docs-pro-ai-badge ${cloudUsageLow(cloudSub) ? "docs-pro-ai-badge--warn" : ""}`}>
                  Limites: <strong>{cloudUsageShortText(cloudSub)}</strong>
                </span>
              ) : cloudConfigured ? (
                <span className="docs-pro-ai-badge">Cloud IA connecte</span>
              ) : null}
              {aiUnavailable && <span className="docs-pro-ai-badge docs-pro-ai-badge--warn">IA indisponible</span>}
            </div>
            <div className="ai-pro-safety" style={{ marginBottom: 12, fontSize: "calc(12px + var(--app-text-bump))", padding: "8px 12px", background: "#fef2f2", border: "1px solid #fee2e2", borderRadius: 8, color: "#991b1b", display: "flex", alignItems: "center", gap: 8 }}>
              <AlertTriangle size={14} />
              <span>{AI_DECISION_SUPPORT_WARNING}</span>
            </div>
            {consentRequired && (
              <label className="docs-pro-consent">
                <input type="checkbox" checked={consentConfirmed} onChange={(event) => setConsentConfirmed(event.target.checked)} />
                <span>Consentement patient pour analyse IA externe</span>
              </label>
            )}
            <div className="docs-pro-ai-actions">
              <button className="docs-pro-gen-btn" disabled={!canSendToAi || aiLoadingDocId === selectedDoc?.id} onClick={() => runAiAnalysis(selectedDoc, consentConfirmed, false)}>
                <Bot size={14} /> Analyser par IA
              </button>
              <button className="docs-pro-pill-btn" disabled={!canSendToAi || aiLoadingDocId === selectedDoc?.id} onClick={() => runAiAnalysis(selectedDoc, consentConfirmed, true)}>
                <RefreshCw size={14} /> Re-analyser
              </button>
            </div>
            {aiLoadingDocId && <div className="docs-pro-status docs-pro-status--loading">Analyse IA en cours...</div>}
            {aiError && <div className="docs-pro-status docs-pro-status--error">{aiError}</div>}
            {aiMessage && <div className="docs-pro-status docs-pro-status--ok">{aiMessage}</div>}

            {!selectedAnalysis ? (
              <div className="docs-pro-empty">
                <Bot size={20} />
                <span>Aucune analyse IA pour ce document</span>
              </div>
            ) : (
              <div className="docs-pro-ai-grid">
                <section className="docs-pro-ai-section">
                  <div className="docs-pro-ai-section__meta">
                    <span>Type: <strong>{selectedAnalysis.document_type || selectedPayload.document_type || "n/a"}</strong></span>
                    <span>Status: <strong>{selectedAnalysis.status}</strong></span>
                    <span>Confiance: <strong>{Math.round((selectedAnalysis.confidence || 0) * 100)}%</strong></span>
                  </div>
                  <AnalysisCategoryBadge category={getAnalysisCategory(selectedAnalysis, selectedPayload)} />
                  {editingAnalysis ? (
                    <TextArea compact label="Resume medical" value={summaryDraft} onChange={setSummaryDraft} />
                  ) : (
                    <div className="docs-pro-ai-summary">
                      <div className="docs-pro-ai-section__title">Resume medical</div>
                      <p>{summaryDraft || analysisSummary || "Aucun resume disponible."}</p>
                    </div>
                  )}
                  {!editingAnalysis && (
                    <StructuredAnalysisView
                      category={getAnalysisCategory(selectedAnalysis, selectedPayload)}
                      structured={getAnalysisStructured(selectedPayload)}
                    />
                  )}
                  <div className="docs-pro-ai-section__actions">
                    {editingAnalysis ? (
                      <button className="docs-pro-gen-btn" onClick={saveEditedAnalysis}><Save size={14} /> Enregistrer</button>
                    ) : (
                      <button className="docs-pro-pill-btn" onClick={() => setEditingAnalysis(true)}><Pencil size={14} /> Modifier</button>
                    )}
                    <button className="docs-pro-gen-btn" onClick={acceptAnalysis}><CheckCircle size={14} /> Accepter</button>
                    <button className="docs-pro-pill-btn docs-pro-pill-btn--danger" onClick={rejectAnalysis}><XCircle size={14} /> Rejeter</button>
                  </div>
                </section>

                <section className="docs-pro-ai-section docs-pro-ai-section--kv">
                  <div className="docs-pro-ai-section__title"><List size={14} /> Informations extraites</div>
                  {extractedInfo.length ? (
                    <div className="docs-pro-kv-grid">
                      {extractedInfo.map((item, index) => (
                        <div className="docs-pro-kv-item" key={`${item.key}-${index}`}>
                          <div className="docs-pro-kv-item__label">{item.key}</div>
                          <div className="docs-pro-kv-item__value">{item.value}{item.unit ? ` ${item.unit}` : ""}</div>
                          {item.explanation && <div className="docs-pro-kv-item__note">{item.explanation}</div>}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="docs-pro-empty-text">Aucune information clÃ© structurÃ©e dÃ©tectÃ©e</p>
                  )}
                </section>

                <section className="docs-pro-ai-section">
                  <div className="docs-pro-ai-section__title"><FlaskConical size={14} /> Valeurs detectees</div>
                  {trackedClinicalValues.length > 0 && (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8, marginBottom: 12 }}>
                      {trackedClinicalValues.map((item) => (
                        <div key={item.key} style={{ border: "1px solid #dbeafe", background: "#f8fbff", borderRadius: 10, padding: "10px 12px" }}>
                          <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#1d4ed8", fontWeight: 700 }}>{item.label}</div>
                          <div style={{ fontSize: "calc(18px + var(--app-text-bump))", fontWeight: 800, color: "#0f172a", marginTop: 4 }}>
                            {item.value}{item.unit ? ` ${item.unit}` : ""}
                          </div>
                          <div style={{ fontSize: "calc(10.5px + var(--app-text-bump))", color: "#64748b", marginTop: 4 }}>{item.source}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  {valuesDraft.length ? (
                    <div className="docs-pro-table-wrap">
                      <table className="docs-pro-table">
                        <thead>
                          <tr><th>Analyte</th><th>Valeur</th><th>Unite</th><th>Reference</th><th>Flag</th></tr>
                        </thead>
                        <tbody>
                          {valuesDraft.map((item, index) => (
                            <tr key={`${item.id || "new"}-${index}`}>
                              <td><input disabled={!editingAnalysis} value={item.analyte} onChange={(event) => updateValue(index, "analyte", event.target.value)} /></td>
                              <td><input disabled={!editingAnalysis} value={item.value} onChange={(event) => updateValue(index, "value", event.target.value)} /></td>
                              <td><input disabled={!editingAnalysis} value={item.unit} onChange={(event) => updateValue(index, "unit", event.target.value)} /></td>
                              <td><input disabled={!editingAnalysis} value={item.reference_range} onChange={(event) => updateValue(index, "reference_range", event.target.value)} /></td>
                              <td><input disabled={!editingAnalysis} value={item.abnormal_flag} onChange={(event) => updateValue(index, "abnormal_flag", event.target.value)} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="docs-pro-empty-text">Aucune valeur structuree detectee</p>}
                  <div className="docs-pro-ai-section__actions">
                    {editingAnalysis && <button className="docs-pro-pill-btn" onClick={addValueRow}><Plus size={14} /> Valeur</button>}
                    <button className="docs-pro-gen-btn" disabled={!valuesDraft.length} onClick={validateAndSaveClinicalValues}>
                      <Save size={14} /> Valider et enregistrer
                    </button>
                    {onFillVisit && valuesDraft.length > 0 && (
                      <button className="docs-pro-gen-btn" style={{ background: "#059669" }} onClick={() => {
                        const data = {};
                        const labLines = [];
                        valuesDraft.forEach(v => {
                          const a = (v.analyte || "").toLowerCase();
                          const val = (v.value || "").trim();
                          if (!val) return;
                          if (a.includes("hba1c") || a.includes("hb a1c") || a.includes("hemoglobine glyquee") || a.includes("hÃ©moglobine glyquÃ©e")) { data.hba1c = val + (v.unit ? " " + v.unit : ""); }
                          else if (a.includes("glyc") || a.includes("glucose")) { data.glycemie = val + (v.unit ? " " + v.unit : ""); }
                          else if (a.includes("fc") || a.includes("fre") || a.includes("frÃ©quence") || a.includes("cardiaque") || a.includes("pouls") || a === "hr") { data.frequence_cardiaque = val; }
                          else if (a.includes("tension") || a === "ta" || a === "pas" || a === "pad" || a.includes("systol") || a.includes("diastol")) { data.tension = val; }
                          else if (a.includes("poids")) { data.poids = val; }
                          else if (a.includes("tour") && a.includes("taille")) { data.tour_de_taille = val; }
                          else if (a.includes("taille") && !a.includes("tour")) { data.taille = val; }
                          else { labLines.push(`${v.analyte}: ${val}${v.unit ? " " + v.unit : ""}${v.abnormal_flag ? " [" + v.abnormal_flag + "]" : ""}`); }
                        });
                        if (labLines.length) data.examens = labLines.join("\n");
                        onFillVisit(data);
                        setAiMessage("âœ“ Valeurs appliquÃ©es au dossier. VÃ©rifiez et sauvegardez.");
                        setTimeout(() => setAiMessage(""), 4000);
                      }}>
                        <CheckCircle size={14} /> Remplir le dossier
                      </button>
                    )}
                  </div>
                  {valuesDraft.length > 0 && (
                    <p style={{ fontSize: "calc(10.5px + var(--app-text-bump))", color: "#64748b", fontStyle: "italic", margin: "4px 0 0" }}>
                      Aucun enregistrement automatique: le medecin doit valider avant sauvegarde dans le dossier patient.
                    </p>
                  )}
                  {onFillVisit && valuesDraft.length > 0 && (
                    <p style={{ fontSize: "calc(10.5px + var(--app-text-bump))", color: "#64748b", fontStyle: "italic", margin: "4px 0 0" }}>
                      Analyse IA Ã  vÃ©rifier par le mÃ©decin avant enregistrement.
                    </p>
                  )}
                </section>

                <section className="docs-pro-ai-section">
                  <div className="docs-pro-ai-section__title"><AlertTriangle size={14} /> Points importants</div>
                  {possibleAbnormalities.map((item, index) => (
                    <div key={`a-${index}`} className="docs-pro-alert docs-pro-alert--warn">{item}</div>
                  ))}
                  {importantPoints.map((item, index) => (
                    <div key={`p-${index}`} className="docs-pro-alert docs-pro-alert--info">{item}</div>
                  ))}
                  <div className="docs-pro-alert docs-pro-alert--ok">Recommandation: {analysisRecommendation}</div>
                  {selectedPayload.raw_ocr && (
                    <details className="docs-pro-ocr">
                      <summary>Texte brut OCR</summary>
                      <p>{selectedPayload.raw_ocr}</p>
                    </details>
                  )}
                </section>
              </div>
            )}

            <div className="docs-pro-ai-history">
              <div className="docs-pro-ai-history__title">Historique des analyses</div>
              {aiAnalyses.map((item) => (
                <button key={item.id} className={`docs-pro-ai-history__item ${selectedAnalysis?.id === item.id ? "is-active" : ""}`} onClick={() => setSelectedAnalysisId(item.id)}>
                  <span>{String(item.created_at || "").slice(0, 16)}</span>
                  <span>{item.provider} / {item.status}</span>
                  <span className={`docs-pro-ai-history__risk docs-pro-ai-history__risk--${riskClass(item.risk_level)}`}>{item.risk_level || "n/a"}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Fullscreen document viewer */}
      {fullscreenDoc && (
        <FullscreenDocumentViewer
          doc={fullscreenDoc}
          onClose={() => setFullscreenDoc(null)}
        />
      )}
    </div>
  );
}

function FullscreenDocumentViewer({ doc, onClose }) {
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, posX: 0, posY: 0 });
  const url = `${apiBase}/api/documents/${doc.id}`;
  const isImage = (doc.mime_type || "").startsWith("image/");
  const isPdf = (doc.mime_type || "").includes("pdf");

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "+" || e.key === "=") setZoom(z => Math.min(z + 0.25, 6));
      else if (e.key === "-") setZoom(z => Math.max(z - 0.25, 0.25));
      else if (e.key === "0") { setZoom(1); setPos({ x: 0, y: 0 }); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const onWheel = (e) => {
    if (!isImage) return;
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.2 : 0.2;
    setZoom(z => Math.max(0.25, Math.min(6, z + delta)));
  };

  const onMouseDown = (e) => {
    if (!isImage || zoom <= 1) return;
    setDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY, posX: pos.x, posY: pos.y };
  };
  const onMouseMove = (e) => {
    if (!dragging) return;
    setPos({
      x: dragStart.current.posX + (e.clientX - dragStart.current.x),
      y: dragStart.current.posY + (e.clientY - dragStart.current.y),
    });
  };
  const onMouseUp = () => setDragging(false);

  const toolbar = (
    <div style={{
      position: "fixed", top: 16, left: "50%", transform: "translateX(-50%)",
      display: "flex", gap: 8, padding: "8px 14px", background: "rgba(15,23,42,.92)",
      borderRadius: 999, zIndex: 10001, backdropFilter: "blur(8px)",
      boxShadow: "0 8px 24px rgba(0,0,0,.4)",
    }}>
      <span style={{ color: "#e2e8f0", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, alignSelf: "center", paddingRight: 8, maxWidth: 300, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {doc.original_name}
      </span>
      {isImage && (
        <>
          <button onClick={() => setZoom(z => Math.max(0.25, z - 0.25))} style={iconBtnStyle}>âˆ’</button>
          <span style={{ color: "#e2e8f0", fontSize: "calc(12px + var(--app-text-bump))", alignSelf: "center", minWidth: 48, textAlign: "center" }}>
            {Math.round(zoom * 100)}%
          </span>
          <button onClick={() => setZoom(z => Math.min(6, z + 0.25))} style={iconBtnStyle}>+</button>
          <button onClick={() => { setZoom(1); setPos({ x: 0, y: 0 }); }} style={iconBtnStyle} title="RÃ©initialiser (0)">â†»</button>
        </>
      )}
      <a href={url} download={doc.original_name} style={{ ...iconBtnStyle, textDecoration: "none" }} title="TÃ©lÃ©charger">
        <Download size={14} />
      </a>
      <button onClick={onClose} style={{ ...iconBtnStyle, background: "#dc2626" }} title="Fermer (Esc)">
        <X size={14} />
      </button>
    </div>
  );

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,.94)",
        zIndex: 10000, display: "flex", alignItems: "center", justifyContent: "center",
        overflow: "hidden", cursor: dragging ? "grabbing" : (isImage && zoom > 1 ? "grab" : "default"),
      }}
      onWheel={onWheel}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseUp}
    >
      {toolbar}
      {isImage && (
        <img
          src={url}
          alt={doc.original_name}
          style={{
            maxWidth: "92vw", maxHeight: "88vh",
            transform: `translate(${pos.x}px, ${pos.y}px) scale(${zoom})`,
            transition: dragging ? "none" : "transform .15s ease-out",
            userSelect: "none", pointerEvents: "none",
          }}
          draggable={false}
        />
      )}
      {isPdf && (
        <iframe
          src={url}
          title={doc.original_name}
          style={{ width: "92vw", height: "90vh", border: "none", background: "#fff", borderRadius: 8 }}
        />
      )}
      {!isImage && !isPdf && (
        <div style={{ color: "#fff", textAlign: "center" }}>
          <p>Format non prÃ©visualisable.</p>
          <a href={url} download style={{ color: "#60a5fa" }}>TÃ©lÃ©charger le fichier</a>
        </div>
      )}
    </div>
  );
}

const iconBtnStyle = {
  padding: "5px 10px", borderRadius: 6, border: "none",
  background: "#334155", color: "#fff", cursor: "pointer",
  fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 4,
};

function DocumentNoteEditor({ doc, onSave }) {
  const [value, setValue] = useState(doc?.notes || "");

  useEffect(() => {
    setValue(doc?.notes || "");
  }, [doc?.id, doc?.notes]);

  return (
    <>
      <TextArea compact label="Notes" value={value} onChange={setValue} />
      <div className="panel-actions panel-actions--tight">
        <button className="btn btn--secondary" onClick={() => onSave(doc.id, value)}><Save size={16} /> Note</button>
        <a href={`${apiBase}/api/documents/${doc.id}`} target="_blank" rel="noreferrer">Ouvrir fichier original</a>
      </div>
    </>
  );
}

function PatientAiResultLoading({ fileName }) {
  return (
    <div className="patient-ai-loading" role="status" aria-live="polite">
      <div className="patient-ai-loading__main">
        <div className="patient-ai-loading__icon">
          <Loader2 size={22} className="ai-spin" />
        </div>
        <div className="patient-ai-loading__text">
          <strong>Analyse IA en cours</strong>
          <span>{fileName ? `Document: ${fileName}` : "Preparation du document medical."}</span>
        </div>
      </div>
      <div className="patient-ai-loading__bar" aria-hidden="true" />
      <div className="patient-ai-loading__steps" aria-hidden="true">
        <span>Lecture du fichier</span>
        <span>Extraction clinique</span>
        <span>Generation du resume</span>
      </div>
    </div>
  );
}

function InternetPanel({ patient, detail, onUpload, uploadMode, onRefreshPatient, specialityConfig }) {
  const docs = detail?.documents || [];
  const [uploadNotes, setUploadNotes] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState("");
  const [draggingUpload, setDraggingUpload] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState(null);
  const [aiAnalyses, setAiAnalyses] = useState([]);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState(null);
  const [aiLoadingDocId, setAiLoadingDocId] = useState(null);
  const [aiError, setAiError] = useState("");
  const [aiMessage, setAiMessage] = useState("");
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [qrNonce, setQrNonce] = useState(Date.now());
  const [qrInfo, setQrInfo] = useState(null);
  const [settings, setSettings] = useState({});
  const [usage, setUsage] = useState(null);
  const [cloudSub, setCloudSub] = useState(null);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const [chatReferenceDocId, setChatReferenceDocId] = useState("");
  const [imageZoom, setImageZoom] = useState(1);
  const [imageOffset, setImageOffset] = useState({ x: 0, y: 0 });
  const [imageFit, setImageFit] = useState({ width: 0, height: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState(null);
  const [deletingDocId, setDeletingDocId] = useState(null);
  const [activeInternetTab, setActiveInternetTab] = useState("upload");
  const panStateRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });
  const imageViewportRef = useRef(null);
  const uploadInputRef = useRef(null);
  const chatEndRef = useRef(null);
  const knownDocIdsRef = useRef(null);
  const patientPrompt = useMemo(() => buildInternetPatientPrompt(patient, detail, specialityConfig), [patient, detail, specialityConfig]);
  const uploadReady = Boolean(uploadMode?.upload_ready);
  const docsKey = useMemo(() => docs.map((doc) => doc.id).join(","), [docs]);
  const selectedDoc = docs.find((doc) => doc.id === selectedDocId) || docs[0] || null;
  const selectedAnalysis = aiAnalyses.find((item) => item.id === selectedAnalysisId) || aiAnalyses[0] || null;
  const activeAnalysisDocId = selectedDocId || selectedDoc?.id;
  const isAnalyzingSelectedDoc = Boolean(aiLoadingDocId && String(aiLoadingDocId) === String(activeAnalysisDocId));
  const selectedPayload = getAnalysisPayload(selectedAnalysis);
  const analysisSummary = displayAnalysisSummary(selectedAnalysis, selectedPayload);
  const importantPoints = displayImportantPoints(selectedPayload, selectedAnalysis);
  const possibleAbnormalities = displayPossibleAbnormalities(selectedPayload, selectedAnalysis);
  const analysisRecommendation = displayAnalysisRecommendation(selectedPayload, selectedAnalysis);
  const detectedValues = useMemo(() => getAnalysisValues(selectedAnalysis), [selectedAnalysis]);
  const extractedInfo = useMemo(() => getAnalysisKeyValues(selectedAnalysis, detectedValues), [selectedAnalysis, detectedValues]);
  const trackedClinicalValues = useMemo(() => extractTrackedClinicalValues(detectedValues), [detectedValues]);
  const chatReferenceDoc = docs.find((doc) => String(doc.id) === String(chatReferenceDocId)) || null;

  useEffect(() => {
    api.aiSettings().then((data) => setSettings(data.settings || {})).catch(() => {});
    api.aiUsage().then((data) => setUsage(data.summary || null)).catch(() => {});
    if (isCloudConfigured()) {
      syncCloudSettingsToBackend().catch(() => {});
      cloudAi.subscription().then(setCloudSub).catch(() => {});
    }
  }, []);

  useEffect(() => {
    setMessages([]);
    setConversationId(null);
    setMessage("");
    setChatError("");
    setUploadStatus("");
    setAiError("");
    setAiMessage("");
    setAiAnalyses([]);
    setSelectedAnalysisId(null);
    setConsentConfirmed(false);
    setChatReferenceDocId("");
    setQrInfo(null);
    setQrNonce(Date.now());
    setActiveInternetTab("upload");
    knownDocIdsRef.current = null;
    if (patient?.id) {
      api.aiConversations(patient.id).then((data) => setHistory(data.rows || [])).catch(() => {});
    } else {
      setHistory([]);
    }
  }, [patient?.id]);

  useEffect(() => {
    if (!docs.length) {
      knownDocIdsRef.current = new Set();
      setSelectedDocId(null);
      setChatReferenceDocId("");
      return;
    }
    const currentIds = docs.map((doc) => doc.id);
    const known = knownDocIdsRef.current;
    // First load for this patient: just record the ids without forcing selection.
    if (known === null) {
      knownDocIdsRef.current = new Set(currentIds);
    } else {
      const newDoc = docs.find((doc) => !known.has(doc.id));
      knownDocIdsRef.current = new Set(currentIds);
      // A new document arrived (e.g. uploaded from the phone via QR) -> bring it to focus.
      if (newDoc) {
        setSelectedDocId(newDoc.id);
        setChatReferenceDocId(String(newDoc.id));
        setActiveInternetTab("analysis");
        return;
      }
    }
    if (!selectedDocId || !docs.some((doc) => doc.id === selectedDocId)) {
      setSelectedDocId(docs[0].id);
    }
  }, [docsKey, selectedDocId]);

  useEffect(() => {
    if (!selectedDoc?.id) {
      setAiAnalyses([]);
      setSelectedAnalysisId(null);
      return;
    }
    loadAiAnalyses(selectedDoc.id);
  }, [selectedDoc?.id, selectedDoc?.ai_analysis_id, selectedDoc?.ai_analyzed_at]);

  const recalcImageFit = useCallback(() => {
    const viewport = imageViewportRef.current;
    const img = viewport?.querySelector("img");
    if (!viewport || !img?.naturalWidth || !img?.naturalHeight) return;
    const cw = viewport.clientWidth;
    const ch = viewport.clientHeight;
    if (!cw || !ch) return;
    const fit = Math.min(cw / img.naturalWidth, ch / img.naturalHeight);
    setImageFit({
      width: img.naturalWidth * fit,
      height: img.naturalHeight * fit,
    });
  }, []);

  // Reset zoom and pan when the previewed document changes
  useEffect(() => {
    setImageZoom(1);
    setImageOffset({ x: 0, y: 0 });
    setImageFit({ width: 0, height: 0 });
  }, [selectedDoc?.id]);

  useEffect(() => {
    const viewport = imageViewportRef.current;
    if (!viewport) return undefined;
    const observer = new ResizeObserver(() => recalcImageFit());
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [selectedDoc?.id, recalcImageFit]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  // Poll for documents uploaded from the phone via QR while the panel is open,
  // so mobile uploads appear without a manual refresh.
  useEffect(() => {
    if (!patient?.id || !uploadReady || !onRefreshPatient) return;
    const timer = window.setInterval(() => {
      onRefreshPatient?.();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [patient?.id, uploadReady, onRefreshPatient]);

  async function refreshUsage() {
    try {
      const data = await api.aiUsage();
      setUsage(data.summary || null);
      if (isCloudConfigured()) {
        await syncCloudSettingsToBackend().catch(() => {});
        cloudAi.subscription().then(setCloudSub).catch(() => {});
      }
    } catch {}
  }

  function upsertAnalysis(analysis) {
    if (!analysis) return;
    setAiAnalyses((current) => [analysis, ...current.filter((item) => item.id !== analysis.id)]);
    setSelectedAnalysisId(analysis.id);
  }

  async function loadAiAnalyses(documentId) {
    setAiError("");
    try {
      const result = await api.documentAiAnalysis(documentId);
      const rows = result.rows || [];
      setAiAnalyses(rows);
      setSelectedAnalysisId(rows[0]?.id || null);
    } catch (error) {
      setAiAnalyses([]);
      setSelectedAnalysisId(null);
      setAiError(error.message || "Analyses introuvables.");
    }
  }

  async function runAiAnalysis(doc = selectedDoc, reAnalyze = false) {
    if (!doc?.id) return;
    setSelectedDocId(doc.id);
    setActiveInternetTab("analysis");
    setAiLoadingDocId(doc.id);
    setAiError("");
    setAiMessage("");
    try {
      if (isCloudConfigured()) {
        const localResult = await api.analyzeDocument(doc.id, {
          consent_confirmed: consentConfirmed,
          analysis_mode: settings.AI_ANALYSIS_MODE || "short",
          re_analyze: reAnalyze,
          force_local: true,
        });
        const cloudData = await analyzeDocumentWithDoctorCloud(doc, localResult.analysis, settings.AI_ANALYSIS_MODE || "short");
        const synced = await api.syncCloudAnalysis(doc.id, {
          provider: "cloud",
          model: cloudSub?.ai_model || "doctor-cloud",
          data: cloudData,
        });
        upsertAnalysis(synced.analysis);
        setAiMessage("Analyse Cloud terminee et synchronisee.");
        cloudAi.subscription().then(setCloudSub).catch(() => {});
        await onRefreshPatient?.();
        refreshUsage();
        return;
      }
      const result = await api.analyzeDocument(doc.id, {
        consent_confirmed: consentConfirmed,
        analysis_mode: settings.AI_ANALYSIS_MODE || "short",
        re_analyze: reAnalyze,
        force_local: !hasLocalKey,
      });

      if (result.analysis?.use_cloud && isCloudConfigured()) {
        const cloudResult = await cloudAi.analyzeDocument(doc.id, result.analysis.messages, result.analysis.action_type);
        const synced = await api.syncCloudAnalysis(doc.id, {
          provider: "cloud",
          model: "qwen-2.5-7b",
          data: cloudResult.analysis || cloudResult,
        });
        upsertAnalysis(synced.analysis);
        setAiMessage("Analyse Cloud terminee et synchronisee.");
        cloudAi.subscription().then(setCloudSub).catch(() => {});
      } else {
        upsertAnalysis(result.analysis);
        setAiMessage(hasLocalKey ? "Analyse IA terminee." : "Analyse locale enregistree. Connectez l'IA Cloud pour l'analyse distante.");
      }
      await onRefreshPatient?.();
      refreshUsage();
    } catch (error) {
      setAiError(error.message === "AI analysis unavailable" ? "Analyse IA indisponible." : (error.message || "Analyse IA impossible."));
    } finally {
      setAiLoadingDocId(null);
    }
  }

  async function handleUpload(file) {
    if (!patient?.id || !file || uploading) return;
    setUploading(true);
    setUploadStatus("");
    setAiError("");
    setAiMessage("");
    try {
      const result = await onUpload(DEFAULT_UPLOAD_DOCUMENT_TYPE, file, uploadNotes);
      setUploadStatus("Document ajoute au dossier.");
      setUploadNotes("");
      uploadInputRef.current && (uploadInputRef.current.value = "");
      if (result?.id) {
        setSelectedDocId(result.id);
        setChatReferenceDocId(String(result.id));
        setActiveInternetTab("analysis");
      }
      await onRefreshPatient?.();
      if (result?.id && !aiUnavailable && (!consentRequired || consentConfirmed)) {
        await runAiAnalysis({ id: result.id, type_document: DEFAULT_UPLOAD_DOCUMENT_TYPE, mime_type: file.type, original_name: file.name }, false);
      }
    } catch (error) {
      setUploadStatus(error.message || "Ajout impossible.");
    } finally {
      setUploading(false);
    }
  }

  async function refreshQrLink() {
    if (!patient?.id) return;
    try {
      const result = await api.mobileUploadToken(patient.id);
      setQrInfo(result);
      setQrNonce(Date.now());
    } catch (error) {
      setUploadStatus(error.message || "QR indisponible.");
    }
  }

  function startNewChat() {
    setActiveInternetTab("chat");
    setConversationId(null);
    setMessages([]);
    setMessage("");
    setChatError("");
  }

  function buildHiddenSystemPrompt() {
    const lines = [patientPrompt || "Contexte patient indisponible."];
    lines.push(CLINICAL_CHAT_FORMAT_INSTRUCTIONS);
    if (chatReferenceDoc) {
      const referenceAnalysis = chatReferenceDoc.id === selectedDoc?.id ? selectedAnalysis : null;
      const payload = referenceAnalysis ? getAnalysisPayload(referenceAnalysis) : {};
      const values = referenceAnalysis ? getAnalysisValues(referenceAnalysis) : [];
      const facts = referenceAnalysis ? getAnalysisKeyValues(referenceAnalysis, values) : [];
      lines.push([
        "Document de reference selectionne pour cette conversation.",
        `Nom du fichier: ${chatReferenceDoc.original_name || ""}`,
        `Type: ${chatReferenceDoc.type_document || payload.document_type || ""}`,
        `Resume IA: ${referenceAnalysis ? displayAnalysisSummary(referenceAnalysis, payload) : chatReferenceDoc.ai_summary || ""}`,
        facts.length ? `Informations extraites: ${JSON.stringify(facts.slice(0, 20))}` : "",
        values.length ? `Valeurs detectees: ${JSON.stringify(values.slice(0, 30))}` : "",
        payload.raw_ocr ? `OCR brut: ${String(payload.raw_ocr).slice(0, 6000)}` : "",
      ].filter(Boolean).join("\n"));
    }
    lines.push(AI_DECISION_SUPPORT_WARNING);
    return lines.filter(Boolean).join("\n\n");
  }

  async function sendChat(nextMessage = message) {
    const text = nextMessage.trim();
    if (!text || !patient?.id || busy) return;
    setBusy(true);
    setChatError("");
    setMessage("");
    setMessages((current) => [...current, { role: "user", content: text, id: `local-${Date.now()}` }]);
    try {
      const analysisMode = settings.AI_ANALYSIS_MODE || "short";
      const systemPromptPrefix = buildHiddenSystemPrompt();
      const actionType = "chat";
      const fallbackActionType = chatReferenceDoc ? cloudActionTypeForDocument(chatReferenceDoc) : "pdf_analysis";
      if (isCloudConfigured()) {
        const { result, answer } = await runDirectCloudClinicalChat({
          message: text,
          systemPromptPrefix,
          historyMessages: messages,
          actionType,
          fallbackActionType,
          analysisMode,
        });
        try {
          const data = await api.syncCloudChat({
            patient_id: patient.id,
            conversation_id: Number.isFinite(Number(conversationId)) ? Number(conversationId) : null,
            message: text,
            answer,
            model: result?.model || cloudSub?.ai_model || "doctor-cloud",
            action_type: actionType,
          });
          setConversationId(data.conversation?.id || conversationId);
          setMessages(data.messages || []);
          setHistory((current) => upsertConversationHistory(current, data.conversation));
          api.aiConversations(patient.id).then((historyData) => setHistory(historyData.rows || [])).catch(() => {});
        } catch {
          setMessages((current) => [...current, { role: "assistant", content: answer, id: `cloud-${Date.now()}` }]);
        }
        refreshUsage();
        cloudAi.subscription().then(setCloudSub).catch(() => {});
        return;
      }

      const data = await api.aiPatientChat(patient.id, {
        message: text,
        conversation_id: conversationId,
        include_patient_context: true,
        analysis_mode: analysisMode,
        system_prompt_prefix: systemPromptPrefix,
        cloud_action_type: fallbackActionType,
      });
      setConversationId(data.conversation?.id || conversationId);
      setMessages(data.messages || []);
      setHistory((current) => upsertConversationHistory(current, data.conversation));
      api.aiConversations(patient.id).then((historyData) => setHistory(historyData.rows || [])).catch(() => {});
      refreshUsage();
      if (isCloudConfigured()) cloudAi.subscription().then(setCloudSub).catch(() => {});
    } catch (error) {
      setChatError(error.message || "Chat IA indisponible.");
    } finally {
      setBusy(false);
    }
  }

  async function openConversation(id) {
    try {
      const data = await api.aiConversation(id);
      setConversationId(id);
      setMessages(data.messages || []);
    } catch (error) {
      setChatError(error.message || "Conversation introuvable.");
    }
  }

  function selectReferenceDoc(value) {
    setActiveInternetTab("chat");
    setChatReferenceDocId(value);
    if (value) setSelectedDocId(Number(value));
  }

  async function confirmDeleteDocument() {
    const doc = confirmDeleteDoc;
    if (!doc?.id || deletingDocId) return;
    setDeletingDocId(doc.id);
    setAiError("");
    try {
      await api.deleteDocument(doc.id);
      if (selectedDocId === doc.id) {
        setSelectedDocId(null);
        setAiAnalyses([]);
        setSelectedAnalysisId(null);
      }
      if (String(chatReferenceDocId) === String(doc.id)) {
        setChatReferenceDocId("");
      }
      setConfirmDeleteDoc(null);
      setAiMessage("Document supprimÃ©.");
      await onRefreshPatient?.();
    } catch (error) {
      setAiError(error.message || "Suppression impossible.");
    } finally {
      setDeletingDocId(null);
    }
  }

  function handleUploadDrop(event) {
    event.preventDefault();
    setDraggingUpload(false);
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) handleUpload(dropped);
  }

  function analysisProfile(doc = selectedDoc, payload = selectedPayload) {
    const source = `${doc?.type_document || ""} ${payload?.document_type || ""}`.toLowerCase();
    if (/bio|bilan|lab|sang|gly|hba1c|creat|chol|ldl|hdl/.test(source)) {
      return { label: "Biologie", icon: FlaskConical, tone: "is-lab", empty: "Analyse biologique structuree" };
    }
    if (/ecg|holter|mapa|rythme|qtc/.test(source)) {
      return { label: "Cardio", icon: Heart, tone: "is-cardio", empty: "Lecture ECG / cardio" };
    }
    if (/echo|radio|scanner|irm|imagerie|radiographie/.test(source)) {
      return { label: "Imagerie", icon: Scan, tone: "is-imaging", empty: "Compte rendu d'imagerie" };
    }
    if (/ordonnance|prescription|traitement|medicament/.test(source)) {
      return { label: "Prescription", icon: Pill, tone: "is-rx", empty: "Ordonnance ou traitement" };
    }
    return { label: "Document", icon: FileText, tone: "is-doc", empty: "Document medical" };
  }

  function clampZoom(value) {
    return Math.min(Math.max(Number(value) || 1, 0.25), 6);
  }

  function changeZoom(nextValue) {
    const next = clampZoom(nextValue);
    setImageZoom(next);
    if (next <= 1) setImageOffset({ x: 0, y: 0 });
  }

  function zoomIn() { changeZoom(imageZoom + 0.25); }
  function zoomOut() { changeZoom(imageZoom - 0.25); }
  function resetZoom() {
    setImageZoom(1);
    setImageOffset({ x: 0, y: 0 });
  }

  function handlePreviewWheel(event) {
    event.preventDefault();
    const delta = event.deltaY > 0 ? -0.15 : 0.15;
    changeZoom(imageZoom + delta);
  }

  function startPan(event) {
    if (imageZoom <= 1) return;
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    if (target && typeof target.setPointerCapture === "function" && event.pointerId !== undefined) {
      try { target.setPointerCapture(event.pointerId); } catch {}
    }
    panStateRef.current = {
      active: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: imageOffset.x,
      originY: imageOffset.y,
    };
    setIsPanning(true);
  }

  function handlePan(event) {
    const state = panStateRef.current;
    if (!state.active) return;
    event.preventDefault();
    setImageOffset({
      x: state.originX + (event.clientX - state.startX),
      y: state.originY + (event.clientY - state.startY),
    });
  }

  function endPan(event) {
    const state = panStateRef.current;
    if (!state.active) return;
    const target = event?.currentTarget;
    if (target && typeof target.releasePointerCapture === "function" && state.pointerId !== undefined) {
      try { target.releasePointerCapture(state.pointerId); } catch {}
    }
    panStateRef.current = { active: false, startX: 0, startY: 0, originX: 0, originY: 0 };
    setIsPanning(false);
  }

  function documentPreview(doc = selectedDoc) {
    if (!doc) {
      return (
        <div className="ai-doc-preview-empty">
          <FileText size={28} />
          <span>Selectionnez ou ajoutez un document</span>
        </div>
      );
    }
    const url = `${apiBase}/api/documents/${doc.id}`;
    const mime = doc.mime_type || "";
    if (mime.startsWith("image/")) {
      const zoomPct = Math.round(imageZoom * 100);
      const pannable = imageZoom > 1;
      const fitted = imageFit.width > 0 && imageFit.height > 0;
      return (
        <div
          ref={imageViewportRef}
          className={`patient-ai-image-zoom ${pannable ? "is-pannable" : ""} ${isPanning ? "is-panning" : ""}`}
          onWheel={handlePreviewWheel}
          onPointerDown={startPan}
          onPointerMove={handlePan}
          onPointerUp={endPan}
          onPointerCancel={endPan}
        >
          <img
            src={url}
            alt={doc.original_name || "Document"}
            draggable={false}
            onLoad={recalcImageFit}
            style={{
              width: fitted ? `${imageFit.width}px` : "auto",
              height: fitted ? `${imageFit.height}px` : "auto",
              maxWidth: fitted ? "none" : "100%",
              maxHeight: fitted ? "none" : "100%",
              transform: `translate(${imageOffset.x}px, ${imageOffset.y}px) scale(${imageZoom})`,
              transformOrigin: "center center",
              transition: isPanning ? "none" : "transform 0.15s ease-out",
            }}
          />
          <div className="patient-ai-zoom-controls" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
            <button type="button" onClick={zoomOut} disabled={imageZoom <= 0.25} title="Zoom arriere">
              <ZoomOut size={14} />
            </button>
            <span title="Reinitialiser" onClick={resetZoom} role="button">{zoomPct}%</span>
            <button type="button" onClick={zoomIn} disabled={imageZoom >= 6} title="Zoom avant">
              <ZoomIn size={14} />
            </button>
          </div>
        </div>
      );
    }
    if (mime.includes("pdf")) {
      return <iframe src={url} title={doc.original_name || "Document"} />;
    }
    return (
      <div className="ai-doc-preview-empty">
        <FileText size={28} />
        <span>Preview non disponible pour ce format</span>
        <a href={`${url}?download=1`} target="_blank" rel="noreferrer">Telecharger le fichier</a>
      </div>
    );
  }

  const chatProvider = settings.AI_PROVIDER || "openrouter";
  const documentAiEnabled = isSettingEnabled(settings.AI_DOCUMENT_AI_ENABLED ?? "true");
  const consentRequired = isSettingEnabled(settings.AI_REQUIRE_MANUAL_CONSENT ?? "false");
  const hasLocalKey =
    chatProvider === "gemini"
      ? settings.AI_GEMINI_API_KEY_CONFIGURED === "true"
      : chatProvider === "groq"
      ? settings.AI_GROQ_API_KEY_CONFIGURED === "true"
      : chatProvider === "openai"
        ? settings.AI_OPENAI_API_KEY_CONFIGURED === "true"
        : settings.AI_OPENROUTER_API_KEY_CONFIGURED === "true";
  const hasCloud = isCloudConfigured();
  const aiUnavailable = !documentAiEnabled || (!hasLocalKey && !hasCloud);
  const canAnalyze = Boolean(selectedDoc?.id) && !aiUnavailable && (!consentRequired || consentConfirmed);
  const chatDisabled = !patient?.id || !isSettingEnabled(settings.AI_CHAT_ENABLED ?? "true") || (!hasLocalKey && !hasCloud);
  const usageText = cloudSub
    ? cloudUsageShortText(cloudSub)
    : usage?.limit_tokens > 0
      ? `${usage.total_tokens}/${usage.limit_tokens} tokens`
      : `${usage?.total_tokens || 0} tokens`;
  const profile = analysisProfile();
  const ProfileIcon = profile.icon;
  const quickPrompts = [
    { label: "Synthese", icon: FileText, prompt: "Resume ce dossier patient en points cliniques utiles pour la consultation." },
    { label: "Questions", icon: HelpCircle, prompt: "Quelles questions cliniques importantes devrais-je poser a ce patient ?" },
    { label: "Document", icon: ClipboardList, prompt: chatReferenceDoc ? "Explique le document selectionne, les points importants et les elements a verifier." : "Aide-moi a interpreter le dernier document medical du patient." },
    { label: "Precautions", icon: ShieldCheck, prompt: "Liste les precautions, interactions et points de securite a verifier pour ce patient." },
  ];
  const internetTabs = [
    { id: "upload", label: "Upload", detail: `${docs.length} document${docs.length > 1 ? "s" : ""}`, icon: Upload },
    { id: "analysis", label: "Apercu + analyse IA", detail: selectedDoc ? profile.label : "Aucun document", icon: Eye },
    { id: "chat", label: "Chat", detail: chatDisabled ? "IA hors ligne" : "IA prete", icon: MessageCircle },
  ];

  return (
    <div className="patient-ai-workspace patient-ai-workspace--tabbed">
      {confirmDeleteDoc && (
        <div className="delete-dialog-overlay" onClick={() => !deletingDocId && setConfirmDeleteDoc(null)}>
          <div className="delete-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="delete-dialog__icon"><AlertTriangle size={28} /></div>
            <h3 className="delete-dialog__title">Supprimer ce document ?</h3>
            <p className="delete-dialog__body">
              Le fichier <strong>{confirmDeleteDoc.original_name || "Document"}</strong> sera dÃ©finitivement retirÃ© du dossier patient
              {confirmDeleteDoc.ai_analysis_id ? ", ainsi que son analyse IA associÃ©e" : ""}.
              <br /><span className="delete-dialog__warn">Cette action est irrÃ©versible.</span>
            </p>
            <div className="delete-dialog__actions">
              <button className="btn btn--secondary" type="button" disabled={Boolean(deletingDocId)} onClick={() => setConfirmDeleteDoc(null)}>Annuler</button>
              <button className="btn btn--danger" type="button" disabled={Boolean(deletingDocId)} onClick={confirmDeleteDocument}>
                {deletingDocId ? <Loader2 size={14} className="ai-spin" /> : <Trash2 size={14} />}
                {deletingDocId ? "Suppression..." : "Supprimer dÃ©finitivement"}
              </button>
            </div>
          </div>
        </div>
      )}
      <section className="patient-ai-hero">
        <div className="patient-ai-identity">
          <div className="patient-ai-avatar">{patientInitials(patient)}</div>
          <div className="patient-ai-identity__text">
            <span>Assistant IA patient</span>
            <h2>{patient ? fullname(patient) : "Aucun patient selectionne"}</h2>
            <div className="patient-ai-chips">
              <span>{shortValue(patient?.age)} ans</span>
              <span>{shortValue(patient?.sexe)}</span>
              <span>{shortValue(patient?.telephone)}</span>
              <span>{docs.length} document{docs.length > 1 ? "s" : ""}</span>
            </div>
          </div>
        </div>
        <div className="patient-ai-status">
          <span className={chatDisabled ? "is-off" : "is-on"}><Bot size={13} /> {chatDisabled ? "IA hors ligne" : "IA prete"}</span>
          <span><WalletCards size={13} /> {usageText}</span>
          <button type="button" onClick={startNewChat}><Plus size={14} /> Nouveau chat</button>
        </div>
      </section>

      <nav className="patient-ai-tabs" role="tablist" aria-label="Outils internet patient">
        {internetTabs.map((tab) => {
          const TabIcon = tab.icon;
          const active = activeInternetTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`patient-ai-tabbtn-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls="patient-ai-tab-panel"
              className={active ? "is-active" : ""}
              onClick={() => setActiveInternetTab(tab.id)}
            >
              <span className="patient-ai-tab-icon"><TabIcon size={16} /></span>
              <span className="patient-ai-tab-text">
                <strong>{tab.label}</strong>
                <small>{tab.detail}</small>
              </span>
            </button>
          );
        })}
      </nav>

      <div
        id="patient-ai-tab-panel"
        className={`patient-ai-layout patient-ai-layout--tabs is-${activeInternetTab}`}
        role="tabpanel"
        aria-labelledby={`patient-ai-tabbtn-${activeInternetTab}`}
      >
        <aside className="patient-ai-rail" aria-hidden={activeInternetTab !== "upload"}>
          <section className="patient-ai-card patient-ai-card--upload">
            <div className="patient-ai-card__head">
              <div><Upload size={16} /><strong>Ajouter un document</strong></div>
              {uploading && <Loader2 size={15} className="ai-spin" />}
            </div>
            <div
              className={`patient-ai-drop ${draggingUpload ? "is-dragging" : ""}`}
              onDragOver={(event) => { event.preventDefault(); setDraggingUpload(true); }}
              onDragLeave={() => setDraggingUpload(false)}
              onDrop={handleUploadDrop}
              onClick={() => uploadInputRef.current?.click()}
            >
              <Upload size={22} />
              <strong>{uploading ? "Upload en cours..." : "Glisser ou choisir un fichier"}</strong>
              <span>Images, PDF, DICOM, TXT, DOCX, XLSX</span>
            </div>
            <textarea
              className="patient-ai-notes"
              value={uploadNotes}
              onChange={(event) => setUploadNotes(event.target.value)}
              placeholder="Note facultative pour ce document"
            />
            <input
              ref={uploadInputRef}
              type="file"
              accept="image/*,.pdf,.dcm,.dicom,.txt,.csv,.docx,.xlsx"
              hidden
              onChange={(event) => handleUpload(event.target.files?.[0])}
            />
            {consentRequired && (
              <label className="patient-ai-consent">
                <input type="checkbox" checked={consentConfirmed} onChange={(event) => setConsentConfirmed(event.target.checked)} />
                <span>Consentement patient pour analyse IA externe</span>
              </label>
            )}
            {uploadStatus && <div className={uploadStatus.includes("impossible") || uploadStatus.includes("indisponible") ? "patient-ai-alert is-error" : "patient-ai-alert is-ok"}>{uploadStatus}</div>}
          </section>

          <section className="patient-ai-card">
            <div className="patient-ai-card__head">
              <div><QrCode size={16} /><strong>QR telephone</strong></div>
              <button type="button" disabled={!patient?.id || !uploadReady} onClick={refreshQrLink}><RefreshCw size={13} /></button>
            </div>
            <div className="patient-ai-qr">
              {patient?.id && uploadReady ? (
                <img src={`${apiBase}/api/patients/${patient.id}/qr?v=${qrNonce}`} alt="QR upload patient" />
              ) : (
                <div><QrCode size={28} /><span>{patient?.id ? "QR indisponible" : "Selectionnez un patient"}</span></div>
              )}
            </div>
            {qrInfo?.url && <a className="patient-ai-link" href={qrInfo.url} target="_blank" rel="noreferrer">{qrInfo.url}</a>}
          </section>

          <section className="patient-ai-card patient-ai-docs">
            <div className="patient-ai-card__head">
              <div><FileText size={16} /><strong>Documents</strong></div>
              <span>{docs.length}</span>
            </div>
            <div className="patient-ai-doc-list">
              {docs.map((doc) => {
                const active = selectedDoc?.id === doc.id;
                return (
                  <button key={doc.id} type="button" className={active ? "is-active" : ""} onClick={() => { setSelectedDocId(doc.id); setActiveInternetTab("analysis"); }}>
                    <span className="patient-ai-doc-icon">{doc.source === "QR Mobile" || doc.source === "mobile-qr" ? <Smartphone size={14} /> : <FileText size={14} />}</span>
                    <span className="patient-ai-doc-main">
                      <strong>{doc.original_name || "Document"}</strong>
                      <small>{doc.type_document || "Document"} {doc.ai_analysis_id ? "- IA analysee" : ""}</small>
                    </span>
                    <span className="patient-ai-doc-actions">
                      <i onClick={(event) => { event.stopPropagation(); setSelectedDocId(doc.id); setActiveInternetTab("analysis"); runAiAnalysis(doc, false); }} title="Analyser IA"><Bot size={12} /></i>
                      <i onClick={(event) => { event.stopPropagation(); selectReferenceDoc(String(doc.id)); }} title="Utiliser dans le chat"><MessageCircle size={12} /></i>
                      <i className="is-danger" onClick={(event) => { event.stopPropagation(); setConfirmDeleteDoc(doc); }} title="Supprimer"><Trash2 size={12} /></i>
                    </span>
                  </button>
                );
              })}
              {!docs.length && <div className="patient-ai-empty">Aucun document dans ce dossier.</div>}
            </div>
          </section>
        </aside>

        <main className="patient-ai-analysis" aria-hidden={activeInternetTab !== "analysis"}>
          <section className="patient-ai-card patient-ai-preview-card">
            <div className="patient-ai-card__head">
              <div>
                <ProfileIcon size={16} />
                <strong>{selectedDoc ? selectedDoc.original_name : profile.empty}</strong>
              </div>
              <div className="patient-ai-actions">
                {selectedDoc && <a href={`${apiBase}/api/documents/${selectedDoc.id}`} target="_blank" rel="noreferrer"><Eye size={13} /> Ouvrir</a>}
                <button type="button" disabled={!canAnalyze || aiLoadingDocId === selectedDoc?.id} onClick={() => runAiAnalysis(selectedDoc, false)}>
                  {aiLoadingDocId === selectedDoc?.id ? <Loader2 size={13} className="ai-spin" /> : <Bot size={13} />}
                  Analyser
                </button>
                <button type="button" disabled={!canAnalyze || aiLoadingDocId === selectedDoc?.id} onClick={() => runAiAnalysis(selectedDoc, true)}>
                  <RefreshCw size={13} /> Refaire
                </button>
              </div>
            </div>
            {aiUnavailable && <div className="patient-ai-alert is-error">Connectez l'IA Cloud avec votre Doctor ID/secret pour analyser les documents.</div>}
            {aiError && <div className="patient-ai-alert is-error">{aiError}</div>}
            {aiMessage && <div className="patient-ai-alert is-ok">{aiMessage}</div>}
            <div className="patient-ai-preview">
              {documentPreview(selectedDoc)}
            </div>
          </section>

          <section className={`patient-ai-card patient-ai-results ${profile.tone}`}>
            <div className="patient-ai-card__head">
              <div>
                {isAnalyzingSelectedDoc ? <Loader2 size={16} className="ai-spin" /> : <ProfileIcon size={16} />}
                <strong>{isAnalyzingSelectedDoc ? "Analyse en cours" : "Resultats dynamiques"}</strong>
              </div>
              {selectedAnalysis && !isAnalyzingSelectedDoc && (
                <div className="patient-ai-result-meta">
                  <span>{selectedAnalysis.document_type || selectedPayload.document_type || profile.label}</span>
                  <span className={`risk-${riskClass(selectedAnalysis.risk_level)}`}>{selectedAnalysis.risk_level || "n/a"}</span>
                  <span>{Math.round((selectedAnalysis.confidence || 0) * 100)}%</span>
                </div>
              )}
            </div>
            {isAnalyzingSelectedDoc ? (
              <PatientAiResultLoading fileName={selectedDoc?.original_name} />
            ) : !selectedAnalysis ? (
              <div className="patient-ai-empty patient-ai-empty--large">
                <Sparkles size={28} />
                <strong>Aucune analyse pour ce document</strong>
                <span>Ajoutez un fichier ou lancez l'analyse IA pour afficher les valeurs, le resume et les points importants.</span>
              </div>
            ) : (
              <div className="patient-ai-result-sections">
                <article className="patient-ai-result-card patient-ai-result-card--summary">
                  <span>Resume medical</span>
                  <AnalysisCategoryBadge category={getAnalysisCategory(selectedAnalysis, selectedPayload)} />
                  <p>{analysisSummary || "Aucun resume disponible."}</p>
                  <StructuredAnalysisView
                    category={getAnalysisCategory(selectedAnalysis, selectedPayload)}
                    structured={getAnalysisStructured(selectedPayload)}
                  />
                </article>

                {trackedClinicalValues.length > 0 && (
                  <article className="patient-ai-result-card">
                    <span>Valeurs cliniques reperees</span>
                    <div className="patient-ai-metric-grid">
                      {trackedClinicalValues.map((item) => (
                        <div key={item.key}>
                          <small>{item.label}</small>
                          <strong>{item.value}{item.unit ? ` ${item.unit}` : ""}</strong>
                          <em>{item.source}</em>
                        </div>
                      ))}
                    </div>
                  </article>
                )}

                {detectedValues.length > 0 && (
                  <article className="patient-ai-result-card">
                    <span>{profile.label === "Biologie" ? "Table biologique" : "Valeurs structurees"}</span>
                    <div className="patient-ai-values-table">
                      <table>
                        <thead><tr><th>Element</th><th>Valeur</th><th>Unite</th><th>Reference</th><th>Flag</th></tr></thead>
                        <tbody>
                          {detectedValues.map((item, index) => (
                            <tr key={`${item.id || "v"}-${index}`}>
                              <td>{item.analyte || "-"}</td>
                              <td>{item.value || "-"}</td>
                              <td>{item.unit || "-"}</td>
                              <td>{item.reference_range || "-"}</td>
                              <td>{item.abnormal_flag || "-"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </article>
                )}

                {extractedInfo.length > 0 && (
                  <article className="patient-ai-result-card">
                    <span>{profile.label === "Prescription" ? "Medicaments / instructions" : "Informations extraites"}</span>
                    <div className="patient-ai-kv-grid">
                      {extractedInfo.slice(0, 16).map((item, index) => (
                        <div key={`${item.key}-${index}`}>
                          <small>{item.key}</small>
                          <strong>{item.value}{item.unit ? ` ${item.unit}` : ""}</strong>
                          {item.explanation && <em>{item.explanation}</em>}
                        </div>
                      ))}
                    </div>
                  </article>
                )}

                <article className="patient-ai-result-card">
                  <span>Points importants</span>
                  <div className="patient-ai-alert-list">
                    {possibleAbnormalities.map((item, index) => (
                      <div key={`a-${index}`} className="is-warn"><AlertTriangle size={13} /> {item}</div>
                    ))}
                    {importantPoints.map((item, index) => (
                      <div key={`p-${index}`}><Info size={13} /> {item}</div>
                    ))}
                    <div className="is-ok"><CheckCircle size={13} /> {analysisRecommendation}</div>
                  </div>
                  {selectedPayload.raw_ocr && (
                    <details className="patient-ai-ocr">
                      <summary>Texte OCR brut</summary>
                      <p>{selectedPayload.raw_ocr}</p>
                    </details>
                  )}
                </article>
              </div>
            )}
          </section>
        </main>

        <aside className="patient-ai-chat" aria-hidden={activeInternetTab !== "chat"}>
          <section className="patient-ai-card patient-ai-chat-card">
            <div className="patient-ai-card__head">
              <div><MessageCircle size={16} /><strong>Chat clinique</strong></div>
              <button type="button" onClick={startNewChat}><Plus size={13} /> Nouveau</button>
            </div>
            {chatDisabled && <div className="patient-ai-alert is-error">Connectez l'IA Cloud avec votre Doctor ID/secret pour utiliser le chat.</div>}
            <div className="patient-ai-reference">
              <label>Reference document</label>
              <select value={chatReferenceDocId} onChange={(event) => selectReferenceDoc(event.target.value)}>
                <option value="">Aucun document - chat libre</option>
                {docs.map((doc) => (
                  <option key={doc.id} value={doc.id}>{doc.original_name || `Document ${doc.id}`}</option>
                ))}
              </select>
              {chatReferenceDoc && <span><FileText size={12} /> Le document selectionne est ajoute au contexte cache du chat.</span>}
            </div>

            <div className="patient-ai-prompts">
              {quickPrompts.map((item) => {
                const Icon = item.icon;
                return (
                  <button key={item.label} type="button" disabled={chatDisabled || busy} onClick={() => sendChat(item.prompt)}>
                    <Icon size={13} /> {item.label}
                  </button>
                );
              })}
            </div>

            <div className="patient-ai-messages">
              {!messages.length && (
                <div className="patient-ai-empty patient-ai-empty--chat">
                  <Bot size={26} />
                  <strong>Demandez n'importe quoi</strong>
                  <span>Le contexte patient est transmis en arriere-plan. Choisissez un document si vous voulez l'utiliser comme reference.</span>
                </div>
              )}
              {messages.map((item, index) => (
                <div key={item.id || `${item.role}-${index}`} className={`patient-ai-msg patient-ai-msg--${item.role}`}>
                  <div className="patient-ai-msg__icon">{item.role === "assistant" ? <Bot size={13} /> : <Stethoscope size={13} />}</div>
                  <div className="patient-ai-msg__body">
                    <span>{item.role === "assistant" ? "Assistant IA" : "Medecin"}</span>
                    {item.role === "assistant" ? (
                      <ClinicalMarkdown className="patient-ai-msg__bubble" text={formatClinicalAssistantReply(item.content)} />
                    ) : (
                      <p>{item.content}</p>
                    )}
                  </div>
                </div>
              ))}
              {busy && (
                <div className="patient-ai-msg patient-ai-msg--assistant">
                  <div className="patient-ai-msg__icon"><Bot size={13} /></div>
                  <div className="patient-ai-msg__body"><p>Analyse en cours...</p></div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <div className="patient-ai-composer">
              <textarea
                value={message}
                placeholder={chatReferenceDoc ? "Posez une question sur le document selectionne..." : "Posez une question libre sur ce patient..."}
                onChange={(event) => setMessage(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    sendChat();
                  }
                }}
              />
              <button type="button" disabled={chatDisabled || busy || !message.trim()} onClick={() => sendChat()}>
                <Send size={15} /> Envoyer
              </button>
            </div>
            {chatError && <div className="patient-ai-alert is-error">{chatError}</div>}
          </section>

          <section className="patient-ai-card patient-ai-history">
            <div className="patient-ai-card__head">
              <div><Clock size={16} /><strong>Historique</strong></div>
            </div>
            <div className="patient-ai-history-list">
              {history.slice(0, 6).map((item) => (
                <button key={item.id} type="button" className={conversationId === item.id ? "is-active" : ""} onClick={() => openConversation(item.id)}>
                  <strong>{item.title || "Conversation"}</strong>
                  <span>{String(item.updated_at || "").slice(0, 16).replace("T", " ")} - {item.provider}</span>
                </button>
              ))}
              {!history.length && <div className="patient-ai-empty">Aucune conversation.</div>}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function PrescriptionPanel({ patient, onSavePrescription, medications }) {
  const [lines, setLines] = useState([""]);
  const [filter, setFilter] = useState("");
  const filtered = medications.filter((med) => {
    const needle = filter.toLowerCase();
    return !needle || med.name.toLowerCase().includes(needle) || (med.dci || "").toLowerCase().includes(needle);
  });

  function addMedication(med) {
    setLines([...lines.filter(Boolean), `${med.name} - ${med.dosage || med.default_dose || ""}`]);
  }

  return (
    <div className="rx-grid">
      <section className="tool-card">
        <h3><Pill size={16} /> Ordonnance</h3>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {lines.map((line, index) => (
            <input key={index} list="medication-suggestions" value={line} placeholder="Ex: ASPEGIC 100 - 1 sachet/j" onChange={(event) => {
              const next = [...lines];
              next[index] = event.target.value;
              setLines(next);
            }} style={{ padding: "10px 12px", border: "1px solid var(--border-light)", borderRadius: 10, fontSize: "calc(14px + var(--app-text-bump))" }} />
          ))}
        </div>
        <datalist id="medication-suggestions">
          {medications.map((med) => <option key={med.id} value={`${med.name} - ${med.dosage || med.default_dose || ""}`} />)}
        </datalist>
        <div className="panel-actions" style={{ marginTop: 16 }}>
          <button className="btn btn--secondary" onClick={() => setLines([...lines, ""])}><Plus size={16} /> Ligne</button>
          <button className="btn btn--primary" disabled={!patient} onClick={() => onSavePrescription(lines.filter(Boolean))}><Save size={16} /> Enregistrer Ordonnance</button>
        </div>
      </section>
      <section className="tool-card">
        <h3><DatabaseBackup size={16} /> Dataset Medicaments</h3>
        <input value={filter} placeholder="Filtrer medicament..." onChange={(event) => setFilter(event.target.value)} style={{ padding: "10px 12px", border: "1px solid var(--border-light)", borderRadius: 10, fontSize: "calc(14px + var(--app-text-bump))", marginBottom: 12, width: "100%" }} />
        <div className="medicine-list">
          {filtered.map((med) => (
            <button key={med.id} onClick={() => addMedication(med)}>
              <strong>{med.name}</strong>
              <small>{med.dci} / {med.indication || med.class_name}</small>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function AIPanel({ patient, aiWarnings, onCheck, specialityConfig }) {
  const isCardiology = specialityConfig?.id === "cardiologie";
  const [meds, setMeds] = useState(() => isCardiology ? "ASPEGIC 100\nSINTROM" : "");
  const [analyses, setAnalyses] = useState(() => isCardiology ? "Creatinine, INR, HbA1c" : "NFS, CRP, glycemie, creatinine");
  const [settings, setSettings] = useState({});
  const [usage, setUsage] = useState(null);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const [cloudSub, setCloudSub] = useState(null);

  useEffect(() => {
    api.aiSettings().then((data) => setSettings(data.settings || {})).catch(() => {});
    api.aiUsage().then((data) => setUsage(data.summary || null)).catch(() => {});
    if (isCloudConfigured()) {
      syncCloudSettingsToBackend().catch(() => {});
      cloudAi.subscription().then(setCloudSub).catch((error) => setChatError(error.message || ""));
    }
  }, []);

  useEffect(() => {
    api.aiConversations(patient?.id || null).then((data) => setHistory(data.rows || [])).catch(() => {});
  }, [patient?.id]);

  async function refreshUsage() {
    try {
      const data = await api.aiUsage();
      setUsage(data.summary || null);
      if (isCloudConfigured()) {
        await syncCloudSettingsToBackend().catch(() => {});
        const sub = await cloudAi.subscription();
        setCloudSub(sub);
      }
    } catch (error) {
      setChatError(error.message);
    }
  }

  async function sendChat(nextMessage = message) {
    const text = nextMessage.trim();
    if (!text) return;
    setBusy(true);
    setChatError("");
    setMessage("");
    setMessages((current) => [...current, { role: "user", content: text, id: `local-${Date.now()}` }]);
    try {
      const systemPromptPrefix = [
        specialityConfig?.ai_system_prompt ? `Consigne specialite: ${specialityConfig.ai_system_prompt}` : "",
        patient?.id ? `Patient: ${fullname(patient)} | Age: ${shortValue(patient.age)} | Sexe: ${shortValue(patient.sexe)}` : "",
        CLINICAL_CHAT_FORMAT_INSTRUCTIONS,
      ].filter(Boolean).join("\n\n");
      const analysisMode = settings.AI_ANALYSIS_MODE || "short";
      const actionType = "chat";
      const fallbackActionType = "pdf_analysis";
      if (isCloudConfigured()) {
        const { result, answer } = await runDirectCloudClinicalChat({
          message: text,
          systemPromptPrefix,
          historyMessages: messages,
          actionType,
          fallbackActionType,
          analysisMode,
        });
        try {
          const data = await api.syncCloudChat({
            patient_id: patient?.id || null,
            conversation_id: Number.isFinite(Number(conversationId)) ? Number(conversationId) : null,
            message: text,
            answer,
            model: result?.model || cloudSub?.ai_model || "doctor-cloud",
            action_type: actionType,
          });
          setConversationId(data.conversation?.id || conversationId);
          setMessages(data.messages || []);
          setHistory((current) => upsertConversationHistory(current, data.conversation));
          api.aiConversations(patient?.id || null).then((historyData) => setHistory(historyData.rows || [])).catch(() => {});
        } catch {
          setMessages((current) => [...current, { role: "assistant", content: answer, id: `cloud-${Date.now()}` }]);
        }
        refreshUsage();
        cloudAi.subscription().then(setCloudSub).catch(() => {});
        return;
      }

      const payload = {
        message: text,
        conversation_id: conversationId,
        include_patient_context: Boolean(patient?.id),
        analysis_mode: analysisMode,
        system_prompt_prefix: systemPromptPrefix,
        cloud_action_type: fallbackActionType,
      };
      const data = patient?.id ? await api.aiPatientChat(patient.id, payload) : await api.aiChat(payload);
      setConversationId(data.conversation?.id || conversationId);
      setMessages(data.messages || []);
      setHistory((current) => upsertConversationHistory(current, data.conversation));
      api.aiConversations(patient?.id || null).then((historyData) => setHistory(historyData.rows || [])).catch(() => {});
      refreshUsage();
      if (isCloudConfigured()) cloudAi.subscription().then(setCloudSub).catch(() => {});
    } catch (error) {
      setChatError(error.message || "Chat IA indisponible.");
    } finally {
      setBusy(false);
    }
  }

  async function openConversation(id) {
    try {
      const data = await api.aiConversation(id);
      setConversationId(id);
      setMessages(data.messages || []);
    } catch (error) {
      setChatError(error.message);
    }
  }

  const lockedModel = settings.AI_MODEL_NAME || settings.AI_GEMINI_MODEL || settings.AI_GROQ_MODEL || settings.AI_OPENAI_MODEL || settings.AI_LOCKED_MODEL || OR_DEFAULT_MODEL_NAME;
  const chatProvider = settings.AI_PROVIDER || "openrouter";
  const hasLocalKey =
    chatProvider === "gemini"
      ? settings.AI_GEMINI_API_KEY_CONFIGURED === "true"
      : chatProvider === "groq"
      ? settings.AI_GROQ_API_KEY_CONFIGURED === "true"
      : chatProvider === "openai"
        ? settings.AI_OPENAI_API_KEY_CONFIGURED === "true"
        : settings.AI_OPENROUTER_API_KEY_CONFIGURED === "true";
  const hasCloud = isCloudConfigured();
  const disabled = !isSettingEnabled(settings.AI_CHAT_ENABLED ?? "true") || (!hasLocalKey && !hasCloud);
  const usageText = usage
    ? usage.limit_tokens > 0
      ? `${usage.total_tokens}/${usage.limit_tokens} tokens`
      : `${usage.total_tokens} tokens`
    : "0 tokens";
  const quickPrompts = [
    { label: "Synthese", icon: FileText, prompt: "Resume la consultation et les points de vigilance." },
    { label: "Precautions", icon: ShieldCheck, prompt: "Verifie les precautions medicamenteuses pour ce patient." },
    { label: "Biologie", icon: FlaskConical, prompt: "Explique les anomalies biologiques importantes si visibles." },
    { label: "A verifier", icon: AlertTriangle, prompt: "Liste les points cliniques a verifier sans poser de diagnostic final." }
  ];
  const globalPrompt = "Fais une analyse globale prudente du dossier: resume clinique, risques, examens manquants et recommandations a verifier. Ne pose pas de diagnostic final. Reponds court.";

  return (
    <div className="ai-pro-layout">
      <div className="ai-pro-main">
        {/* Header */}
        <header className="ai-pro-header">
          <div className="ai-pro-header__left">
            <div className="ai-pro-avatar">
              <Bot size={22} />
            </div>
            <div>
              <h2>IA clinique</h2>
              <div className="ai-pro-meta">
                <span className={`ai-pro-badge ${disabled ? "is-off" : "is-on"}`}>
                  {disabled ? "Hors ligne" : "En ligne"}
                </span>
                <span className="ai-pro-badge ai-pro-badge--mode">{settings.AI_ANALYSIS_MODE || "short"}</span>
                {cloudSub ? (
                   <span className={`ai-pro-badge ${cloudUsageLow(cloudSub) ? "is-off" : "is-on"}`}>
                     {cloudUsageShortText(cloudSub)}
                   </span>
                 ) : hasCloud ? (
                   <span className="ai-pro-badge is-on">Cloud IA connecte</span>
                ) : (
                   <span className="ai-pro-badge ai-pro-badge--usage">{usageText}</span>
                )}
              </div>
            </div>
          </div>
          <div className="ai-pro-header__right">
            <button className="ai-pro-header-btn" disabled={busy} onClick={() => { refreshUsage(); if (isCloudConfigured()) cloudAi.subscription().then(setCloudSub).catch(() => {}); }} title="Rafraichir usage">
              <BarChart3 size={15} />
            </button>
          </div>
        </header>

        {/* Safety */}
        <div className="ai-pro-safety">
          <AlertTriangle size={14} />
          <span>{AI_DECISION_SUPPORT_WARNING}</span>
        </div>

        {/* Patient Context */}
        {patient?.id && (
          <div className="ai-pro-context">
            <UserRound size={14} />
            <span>Contexte actif: <strong>{fullname(patient)}</strong></span>
            <span className="ai-pro-context__hint">
              {specialityConfig?.id === "cardiologie"
                ? "Constantes, labs, ECG et documents valides inclus automatiquement"
                : "Constantes, bilans, antecedents et documents valides inclus automatiquement"}
            </span>
          </div>
        )}

        {/* Disabled Banner */}
        {disabled && (
          <div className="ai-pro-banner ai-pro-banner--warning">
            <AlertTriangle size={16} />
            <span>Analyse IA indisponible. Connectez l'IA Cloud avec votre Doctor ID/secret ou contactez votre administrateur.</span>
          </div>
        )}

        {/* Quick Actions */}
        <div className="ai-pro-actions">
          <button className="ai-pro-pill-btn ai-pro-pill-btn--primary" disabled={busy || disabled} onClick={() => sendChat(globalPrompt)}>
            <Sparkles size={14} /> Analyse globale
          </button>
          {quickPrompts.map((item) => {
            const Icon = item.icon;
            return (
            <button key={item.label} className="ai-pro-pill-btn" disabled={busy || disabled} onClick={() => sendChat(item.prompt)}>
              <Icon size={14} /> {item.label}
            </button>
            );
          })}
        </div>

        {/* Chat */}
        <div className="ai-pro-chat">
          {!messages.length && (
            <div className="ai-pro-chat__empty">
              <div className="ai-pro-chat__empty-icon"><Bot size={32} /></div>
              <strong>Conversation clinique</strong>
              <span>{patient?.id ? fullname(patient) : "Aucun patient selectionne"}</span>
            </div>
          )}
          <div className="ai-pro-messages">
            {messages.map((item, idx) => (
              <div key={item.id || `${item.role}-${idx}`} className={`ai-pro-msg ai-pro-msg--${item.role}`}>
                <div className="ai-pro-msg__avatar">
                  {item.role === "assistant" ? <Bot size={14} /> : <Stethoscope size={14} />}
                </div>
                <div className="ai-pro-msg__body">
                  <div className="ai-pro-msg__label">{item.role === "assistant" ? "Assistant IA" : "Vous"}</div>
                  <div className="ai-pro-msg__text">
                    {item.role === "assistant" ? <ClinicalMarkdown text={formatClinicalAssistantReply(item.content)} /> : item.content}
                  </div>
                </div>
              </div>
            ))}
            {busy && (
              <div className="ai-pro-msg ai-pro-msg--assistant">
                <div className="ai-pro-msg__avatar"><Bot size={14} /></div>
                <div className="ai-pro-msg__body">
                  <div className="ai-pro-typing"><span /><span /><span /></div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Input */}
        <div className="ai-pro-input">
          <textarea
            value={message}
            placeholder="Question clinique, synthese, precautions..."
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                sendChat();
              }
            }}
          />
          <button className="ai-pro-send" disabled={busy || disabled || !message.trim()} onClick={() => sendChat()}>
            <Bot size={16} />
          </button>
        </div>
        {chatError && <div className="ai-pro-error">{chatError}</div>}
      </div>

      {/* Side Stack */}
      <aside className="ai-pro-side">
        {/* Security Card */}
        <div className="ai-pro-card">
          <div className="ai-pro-card__header">
            <ShieldCheck size={16} />
            <h3>Securite ordonnance</h3>
          </div>
          <div className="ai-pro-card__body">
            <TextArea compact label="Medicaments a controler" value={meds} onChange={setMeds} />
            <TextArea compact label="Analyses / contexte" value={analyses} onChange={setAnalyses} />
            <button className="btn btn--primary btn--sm" disabled={!patient} onClick={() => onCheck(meds.split("\n").filter(Boolean), analyses)}>
              <ShieldCheck size={14} /> Verifier interactions
            </button>
            {(aiWarnings?.warnings || aiWarnings?.alerts || []).map((warning, index) => (
              <div key={index} className={`ai-pro-alert ai-pro-alert--${warning.level || "info"}`}>
                <AlertTriangle size={13} />
                <span>{warning.message || warning}</span>
              </div>
            ))}
          </div>
        </div>

        {/* History Card */}
        <div className="ai-pro-card">
          <div className="ai-pro-card__header">
            <Clock size={16} />
            <h3>Conversations</h3>
            <span className="ai-pro-card__count">{history.length}</span>
          </div>
          <div className="ai-pro-card__body">
            <div className="ai-pro-history">
              {history.map((item) => (
                <button key={item.id} className={`ai-pro-history__item ${conversationId === item.id ? "is-active" : ""}`} onClick={() => openConversation(item.id)}>
                  <div className="ai-pro-history__title">{item.title}</div>
                  <div className="ai-pro-history__meta">{String(item.updated_at || "").slice(0, 16).replace("T", " ")} Ø¢Â· {item.provider}</div>
                </button>
              ))}
              {!history.length && <p className="ai-pro-empty">Aucune conversation</p>}
            </div>
          </div>
        </div>

        {/* Summary Card */}
        <div className="ai-pro-card">
          <div className="ai-pro-card__header">
            <FileText size={16} />
            <h3>Resume IA</h3>
          </div>
          <div className="ai-pro-card__body">
            <p className="ai-pro-summary">{aiWarnings?.summary || "Le resume apparait apres verification."}</p>
            {(aiWarnings?.recommendations || aiWarnings?.suggestions || []).map((item, index) => (
              <div key={index} className="ai-pro-alert ai-pro-alert--info"><span>{item}</span></div>
            ))}
            {aiWarnings?.overall_risk && (
              <div className={`ai-pro-alert ai-pro-alert--${aiWarnings.overall_risk === "high" ? "danger" : aiWarnings.overall_risk === "moderate" ? "warning" : "ok"}`}>
                <ShieldCheck size={13} /> Risque global: <strong>{aiWarnings.overall_risk}</strong>
              </div>
            )}
            {aiWarnings?.disclaimer && <div className="ai-pro-alert ai-pro-alert--info">{aiWarnings.disclaimer}</div>}
          </div>
        </div>
      </aside>
    </div>
  );
}

function SettingsPanel({ uploadMode, onRefreshMode }) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!uploadMode) return;
    const ts = uploadMode.tunnel?.status;
    if (ts === "starting" || ts === "running") {
      const t = setInterval(() => onRefreshMode(), ts === "starting" ? 2000 : 8000);
      return () => clearInterval(t);
    }
  }, [uploadMode?.tunnel?.status]);

  async function startTunnel() {
    setBusy(true);
    try { await api.tunnelStart(); } catch (e) { /* handled by status poll */ }
    setTimeout(() => { onRefreshMode(); setBusy(false); }, 1500);
  }

  async function stopTunnel() {
    setBusy(true);
    try { await api.tunnelStop(); } catch (e) { /* */ }
    setTimeout(() => { onRefreshMode(); setBusy(false); }, 500);
  }

  const mode = uploadMode?.mode || "local";
  const tunnel = uploadMode?.tunnel || {};
  const isRemote = uploadMode?.mode === "remote" && Boolean(uploadMode?.remote_url);
  const isStarting = tunnel.status === "starting";

  return (
    <div className="settings-grid settings-qr-grid">
      <section className="tool-card settings-card settings-card--qr">
        <h3><Smartphone size={16} /> Mode Upload QR</h3>

        <div className={`tunnel-status ${isRemote ? "tunnel-status--ok" : "tunnel-status--local"}`}>
          {isRemote ? <Globe size={16} /> : <Wifi size={16} />}
          <div>
            <strong>{isRemote ? "Upload internet pret" : "Upload local pret"}</strong>
            <span style={{ display: "block", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 400, marginTop: 2 }}>
              {isRemote
                ? `Les telephones peuvent envoyer via ${uploadMode?.active_url}`
                : `Les telephones sur le meme Wi-Fi peuvent envoyer via ${uploadMode?.active_url || uploadMode?.local_url || ""}`}
            </span>
          </div>
        </div>

        <div className="mode-cards">
          <div className={`mode-card ${!isRemote ? "mode-card--active" : ""}`}>
            <Wifi size={20} />
            <strong>Mode local</strong>
            <p>QR direct vers ce PC pour les telephones connectes au meme reseau Wi-Fi.</p>
            {isRemote && <button className="btn btn--secondary" disabled={busy} onClick={stopTunnel}>Utiliser mode local</button>}
            {!isRemote && !isStarting && <span className="mode-badge">Actif</span>}
          </div>
          <div className={`mode-card ${isRemote ? "mode-card--active" : ""}`}>
            <Globe size={20} />
            <strong>Tunnel distant permanent</strong>
            <p>N'importe quel tÃ©lÃ©phone, Wi-Fi ou localisation aprÃ¨s configuration.</p>
            {!isRemote && !isStarting && uploadMode?.cloudflared_available && (
              <button className="btn btn--primary" disabled={busy} onClick={startTunnel}><Globe size={14} /> Activer upload distant</button>
            )}
            {!isRemote && !isStarting && !uploadMode?.cloudflared_available && (
              <span className="mode-badge mode-badge--warn">Service tunnel manquant</span>
            )}
            {isStarting && <span className="mode-badge mode-badge--starting">Demarrage...</span>}
            {isRemote && <span className="mode-badge">Actif</span>}
          </div>
        </div>

        {tunnel.error && (
          <div className="tunnel-status tunnel-status--warn">
            <XCircle size={16} />
            <div>
              <span>{tunnel.error}</span>
              <button className="btn btn--secondary" style={{ marginLeft: 10, fontSize: "calc(11px + var(--app-text-bump))", padding: "3px 10px" }} disabled={busy} onClick={startTunnel}>Reessayer</button>
            </div>
          </div>
        )}
        {tunnel.restart_count > 0 && tunnel.status !== "error" && (
          <div className="tunnel-status tunnel-status--local">
            <Wifi size={14} /> <span>Reconnexion automatique ({tunnel.restart_count}/3)...</span>
          </div>
        )}
      </section>

      <section className="tool-card settings-card settings-card--technical">
        <h3><Settings size={16} /> Informations techniques</h3>
        <table className="info-table">
          <tbody>
            <tr><td>IP locale</td><td><code>{uploadMode?.lan_ip || "..."}</code></td></tr>
            <tr><td>URL locale</td><td><code>{uploadMode?.local_url || "..."}</code></td></tr>
            <tr><td>Mode actif</td><td><strong>{mode}</strong></td></tr>
            <tr><td>Tunnel</td><td>{tunnel.status} {tunnel.url && <code>{tunnel.url}</code>}</td></tr>
            <tr><td>Service tunnel</td><td>{uploadMode?.cloudflared_available ? <><CheckCircle size={13} /> InstallÃ©</> : <><XCircle size={13} /> Non trouvÃ©</>}</td></tr>
            {tunnel.binary_path && <tr><td>Executable</td><td><code>{tunnel.binary_path}</code></td></tr>}
            <tr><td>URL QR active</td><td><code>{uploadMode?.active_url || "..."}</code></td></tr>
          </tbody>
        </table>
        {!uploadMode?.cloudflared_available && (
          <p style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#92400e", background: "var(--warning-light)", padding: 10, borderRadius: "var(--radius-sm)", border: "1px solid #fcd34d", marginTop: 8 }}>
            <AlertTriangle size={13} style={{ verticalAlign: "middle" }} /> Pour le mode internet, placez le service tunnel dans le dossier <code>bin/</code>.
          </p>
        )}
      </section>
    </div>
  );
}

// =====================================================================
// BMI / ANTHROPOMETRY PANEL
// =====================================================================
function BMIPanel({ patient }) {
  const [form, setForm] = useState({ measured_at: new Date().toISOString().slice(0, 16), weight_kg: "", height_cm: "", waist_circumference_cm: "", notes: "" });
  const [records, setRecords] = useState([]);
  const [result, setResult] = useState(null);
  const update = (key, value) => setForm((c) => ({ ...c, [key]: value }));

  useEffect(() => { if (patient?.id) loadRecords(); }, [patient?.id]);

  async function loadRecords() {
    try { const data = await api.getAnthropometry(patient.id); setRecords(data.rows || []); } catch (e) { /* */ }
  }

  async function submit() {
    if (!patient?.id) return;
    const payload = {
      measured_at: form.measured_at.replace("T", " "),
      weight_kg: form.weight_kg ? Number(form.weight_kg) : null,
      height_cm: form.height_cm ? Number(form.height_cm) : null,
      waist_circumference_cm: form.waist_circumference_cm ? Number(form.waist_circumference_cm) : null,
      notes: form.notes
    };
    const res = await api.addAnthropometry(patient.id, payload);
    setResult(res);
    loadRecords();
    setForm((c) => ({ ...c, weight_kg: "", waist_circumference_cm: "", notes: "" }));
  }

  const bmiColor = (cat) => cat === "Obesite" ? "#dc2626" : cat === "Surpoids" ? "#d97706" : cat === "Insuffisance ponderale" ? "#2563eb" : "#16a34a";

  return (
    <div className="vitals-grid">
      <section className="tool-card">
        <h3><Scale size={16} /> Mesures anthropometriques</h3>
        <div className="compact-form-grid">
          <Field label="Date" type="datetime-local" value={String(form.measured_at || "").replace(" ", "T").slice(0, 16)} onChange={(v) => update("measured_at", v)} />
          <Field label="Poids (kg)" value={form.weight_kg} onChange={(v) => update("weight_kg", v)} />
          <Field label="Taille (cm)" value={form.height_cm} onChange={(v) => update("height_cm", v)} />
          <Field label="Tour de taille (cm)" value={form.waist_circumference_cm} onChange={(v) => update("waist_circumference_cm", v)} />
        </div>
        <TextArea compact label="Notes" value={form.notes} onChange={(v) => update("notes", v)} />
        <button className="btn btn--primary" disabled={!patient} onClick={submit}><Save size={16} /> Enregistrer mesures</button>
        {result && (
          <div style={{ marginTop: 12, padding: 12, borderRadius: 8, background: "var(--bg)", border: "1px solid var(--border)" }}>
            <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: "calc(28px + var(--app-text-bump))", fontWeight: 700, color: bmiColor(result.bmi_category) }}>{result.bmi ?? "--"}</div>
                <div style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, color: bmiColor(result.bmi_category) }}>{result.bmi_category || "N/A"}</div>
                <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "var(--text-muted)" }}>IMC</div>
              </div>
              {result.waist_risk && (
                <div style={{ textAlign: "center" }}>
                  <div style={{ fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 600, color: result.waist_risk === "Risque eleve" ? "#dc2626" : "#16a34a" }}>{result.waist_risk}</div>
                  <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "var(--text-muted)" }}>Risque abdominal</div>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
      <section className="tool-card">
        <h3>Evolution IMC</h3>
        <LineChart rows={records} fields={[{ key: "bmi", color: "#2563eb" }, { key: "weight_kg", color: "#16a34a" }]} />
      </section>
      <section className="tool-card document-list">
        <h3>Historique mesures</h3>
        {records.slice(0, 15).map((r) => (
          <div key={r.id} className={`mini-row ${r.bmi_category === "Obesite" ? "is-urgent" : ""}`}>
            <strong>{String(r.measured_at || "").slice(0, 16)} - IMC: {r.bmi ?? "--"} ({r.bmi_category || ""})</strong>
            <span>{r.weight_kg || "--"} kg | {r.height_cm || "--"} cm | Taille: {r.waist_circumference_cm || "--"} cm ({r.waist_risk || ""})</span>
          </div>
        ))}
        {!records.length && <p className="empty-note">Aucune mesure</p>}
      </section>
    </div>
  );
}


// =====================================================================
// MEDICINE DATABASE PANEL
// =====================================================================
function MedicineDatabasePanel() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState(null);
  const [sourceFilter, setSourceFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refreshStats = () => api.medicinesStats().then(setStats).catch(() => {});
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const firstItem = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastItem = Math.min(total, page * pageSize);

  useEffect(() => { refreshStats(); }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => { setPage(1); }, [debouncedQuery, sourceFilter, pageSize]);

  useEffect(() => {
    let ignore = false;
    setLoading(true);
    setError("");
    api.listMedicines({
      q: debouncedQuery,
      source: sourceFilter,
      page,
      page_size: pageSize,
    })
      .then((d) => {
        if (ignore) return;
        setRows(d.rows || []);
        setTotal(d.total || 0);
        if (d.total_pages && page > d.total_pages) setPage(d.total_pages);
      })
      .catch((e) => {
        if (ignore) return;
        setRows([]);
        setTotal(0);
        setError(e.message || "Chargement impossible.");
      })
      .finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, [debouncedQuery, sourceFilter, page, pageSize]);

  return (
    <div className="med-db-shell med-db-shell--list">
      <section className="tool-card med-db-list-card">
        <div className="med-db-list-header">
          <div>
            <h3><BookOpen size={16} /> Liste des medicaments</h3>
            <p>
              {total.toLocaleString("fr-FR")} medicaments
              {debouncedQuery ? ` - recherche "${debouncedQuery}"` : ""}
            </p>
          </div>
        </div>

        <div className="med-db-list-controls">
          <div className="searchbox med-db-searchbox">
            <Search size={15} />
            <input
              value={query}
              placeholder="Rechercher par nom, DCI, CIS, CIP, laboratoire..."
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button className="searchbox-clear" title="Effacer" onClick={() => setQuery("")}>
                <X size={13} />
              </button>
            )}
          </div>

          <label className="med-db-select">
            <span>Source</span>
            <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
              <option value="all">Toutes</option>
              {(stats?.by_source || []).map((item) => {
                const value = item.source || "local";
                return <option key={value} value={value}>{value} ({item.count})</option>;
              })}
            </select>
          </label>

          <label className="med-db-select">
            <span>Par page</span>
            <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
              {[25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
        </div>

        {error && <div className="soft-error">{error}</div>}

        <div className="medicine-table-wrap">
          <table className="medicine-table">
            <thead>
              <tr>
                <th>Medicament</th>
                <th>DCI</th>
                <th>Dosage / forme</th>
                <th>Voie</th>
                <th>Laboratoire</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="6" className="medicine-table-empty">Chargement...</td></tr>
              ) : rows.length ? rows.map((med) => (
                <tr key={med.id}>
                  <td>
                    <strong>{med.brand_name || "-"}</strong>
                    <small>{med.cis_code ? `CIS ${med.cis_code}` : med.cip_code ? `CIP ${med.cip_code}` : `#${med.id}`}</small>
                  </td>
                  <td>{med.dci || med.active_substance || "-"}</td>
                  <td>{[med.dosage_strength, med.form].filter(Boolean).join(" / ") || "-"}</td>
                  <td>{med.route || "-"}</td>
                  <td>{med.laboratory || "-"}</td>
                  <td><span className="badge badge--info">{med.source || "local"}</span></td>
                </tr>
              )) : (
                <tr><td colSpan="6" className="medicine-table-empty">Aucun medicament trouve.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="med-db-pagination">
          <span>{firstItem}-{lastItem} sur {total.toLocaleString("fr-FR")} - page {page} / {totalPages}</span>
          <div>
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1 || loading}>
              <ChevronLeft size={14} /> Precedent
            </button>
            <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages || loading}>
              Suivant <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </section>
    </div>
  );

}


// =====================================================================
// SMART MEDICINE PILL (reusable chip for favorites/recent/specialty)
// =====================================================================
function SmartMedPill({ med, isFav, onAdd, onToggleFav, onDetail }) {
  return (
    <div style={{
      display: "inline-flex", alignItems: "center", gap: 5,
      padding: "5px 10px", borderRadius: 8, border: "1px solid #e2e8f0",
      background: "#fff", fontSize: "calc(12px + var(--app-text-bump))", cursor: "default",
    }}>
      <button onClick={onAdd} title="Ajouter" style={{ background: "none", border: "none", cursor: "pointer", color: "#2563eb", fontWeight: 700 }}>
        {med.brand_name}
      </button>
      <span style={{ color: "#94a3b8", fontSize: "calc(10px + var(--app-text-bump))" }}>{med.dosage_strength}</span>
      <button onClick={onToggleFav} title="Favori" style={{ background: "none", border: "none", cursor: "pointer", color: isFav ? "#f59e0b" : "#cbd5e1", padding: 0 }}>
        <Star size={12} fill={isFav ? "#f59e0b" : "none"} />
      </button>
      <button onClick={onDetail} title="Details" style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b", padding: 0 }}>
        <Info size={12} />
      </button>
    </div>
  );
}

// =====================================================================
// MEDICATION DETAILS MODAL
// =====================================================================
function MedicineDetailModal({ medicine, onClose }) {
  if (!medicine) return null;
  const fields = [
    { label: "Nom commercial", value: medicine.brand_name },
    { label: "DCI", value: medicine.dci },
    { label: "Principe actif", value: medicine.active_substance },
    { label: "Dosage / Forme", value: [medicine.dosage_strength, medicine.form].filter(Boolean).join(" / ") },
    { label: "Voie", value: medicine.route },
    { label: "Laboratoire", value: medicine.laboratory },
    { label: "Indications", value: medicine.indications },
    { label: "Contre-indications", value: medicine.contraindications },
    { label: "Interactions", value: medicine.interactions },
    { label: "Grossesse", value: medicine.pregnancy_warnings },
    { label: "Allaitement", value: medicine.breastfeeding_warnings },
    { label: "Precautions renales", value: medicine.renal_precautions },
    { label: "Precautions hepatiques", value: medicine.hepatic_precautions },
  ];
  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 9999,
      background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center",
    }} onClick={onClose}>
      <div style={{
        background: "#fff", borderRadius: 14, width: "min(600px, 92vw)", maxHeight: "85vh",
        overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,.25)",
      }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid #e2e8f0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Pill size={18} color="#2563eb" />
            <h3 style={{ margin: 0, fontSize: "calc(16px + var(--app-text-bump))", color: "#0f172a" }}>{medicine.brand_name || "Medicament"}</h3>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b" }}>
            <X size={18} />
          </button>
        </div>
        <div style={{ padding: "16px 20px" }}>
          {fields.map((f, i) => f.value ? (
            <div key={i} style={{ marginBottom: 10 }}>
              <div style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.5 }}>{f.label}</div>
              <div style={{ fontSize: "calc(13px + var(--app-text-bump))", color: "#334155", lineHeight: 1.45, marginTop: 2, whiteSpace: "pre-wrap" }}>{f.value}</div>
            </div>
          ) : null)}
          {medicine.rcp_text && (
            <div style={{ marginTop: 12, padding: 10, background: "#f8fafc", borderRadius: 8, border: "1px solid #e2e8f0" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, color: "#475569", marginBottom: 6 }}>
                <BookOpen size={13} />
                Resume des caracteristiques du produit (RCP)
              </div>
              <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#334155", lineHeight: 1.5, maxHeight: 200, overflowY: "auto" }}>{medicine.rcp_text}</div>
            </div>
          )}
        </div>
        <div style={{ padding: "10px 20px", borderTop: "1px solid #e2e8f0", display: "flex", justifyContent: "flex-end" }}>
          <button onClick={onClose} style={{ padding: "8px 16px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#475569", fontSize: "calc(13px + var(--app-text-bump))", cursor: "pointer" }}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}

// =====================================================================
// PRESCRIPTION WORKFLOW PANEL
// =====================================================================
function PrescriptionWorkflowPanel({ patient }) {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [safetyAlerts, setSafetyAlerts] = useState([]);
  const [aiSafetyVerdicts, setAiSafetyVerdicts] = useState([]);
  const [safetyChecking, setSafetyChecking] = useState(false);
  const [safetyError, setSafetyError] = useState("");
  const [previewId, setPreviewId] = useState(null);
  const [saveMessage, setSaveMessage] = useState("");
  // AI prescription assistant
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiResponse, setAiResponse] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  // Smart-lists: specialties, favorites, recent
  const [specialties, setSpecialties] = useState([]);
  const [activeSpecialty, setActiveSpecialty] = useState("");
  const [specialtyMeds, setSpecialtyMeds] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [recent, setRecent] = useState([]);
  const [smartTab, setSmartTab] = useState("mydb"); // mydb | recent | favorites | specialty
  const [detailMed, setDetailMed] = useState(null);   // medication details modal
  // Gestion DB â€” doctor's personal medicine history
  const [dbMeds, setDbMeds] = useState([]);
  const [dbMedsLoaded, setDbMedsLoaded] = useState(false);
  const [dbSearch, setDbSearch] = useState("");
  const [dbMedAiStatus, setDbMedAiStatus] = useState({}); // nameâ†’"checking"|"ok"|"warn"|"danger"
  const [docHeader, setDocHeader] = useState(() => {
    try { return JSON.parse(localStorage.getItem("ms_clinic_header") || "{}"); } catch { return {}; }
  });

  async function askAIForPrescription() {
    if (!patient?.id || !aiPrompt.trim()) return;
    setAiBusy(true);
    setAiResponse("");
    try {
      const currentMeds = items.map(i => i.medicine_name).filter(Boolean).join(", ") || "aucun";
      const instruction =
        `En tant qu'assistant mÃ©dical prudent, propose une ordonnance structurÃ©e pour ce patient.\n\n` +
        `CONTEXTE CLINIQUE: ${aiPrompt.trim()}\n` +
        `MÃ©dicaments dÃ©jÃ  listÃ©s: ${currentMeds}\n\n` +
        `RÃ©ponds au format exact suivant (une ligne par mÃ©dicament, sÃ©parÃ©es par des sauts de ligne):\n` +
        `NOM | DOSAGE | POSOLOGIE | DUREE | INSTRUCTIONS\n\n` +
        `Exemple:\n` +
        `AMLOR | 5 mg | 1 cp/j le matin | 3 mois | Ã€ prendre Ã  heure fixe\n` +
        `BISOPROLOL | 2.5 mg | 1 cp/j le matin | 3 mois | Surveiller FC\n\n` +
        `Ne propose PAS de mÃ©dicaments interdits chez ce patient (allergies/contre-indications). ` +
        `PrÃ©cise les posologies conformes aux recommandations.`;
      const result = await api.aiPrescription({
        patient_id: patient.id,
        prompt: aiPrompt.trim(),
        current_medications: items.map(i => i.medicine_name).filter(Boolean),
      });
      const answer = result.answer || "";
      setAiResponse(answer);
      const parsed = parseAIPrescription(answer);
      if (parsed.length > 0) {
        setItems([...items, ...parsed]);
      }
    } catch (e) {
      setAiResponse("Erreur IA: " + (e.message || "indisponible"));
    } finally {
      setAiBusy(false);
    }
  }

  function parseAIPrescription(text) {
    if (!text) return [];
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const result = [];
    for (const line of lines) {
      // Match "NOM | DOSAGE | POSOLOGIE | DUREE | INSTRUCTIONS"
      const parts = line.split("|").map(s => s.trim());
      if (parts.length < 3) continue;
      const [name, dosage, frequency, duration, instructions] = parts;
      // Skip lines that look like headers or the example format itself
      if (/^(NOM|EXEMPLE|MEDICAMENT)/i.test(name)) continue;
      if (!name || name.length < 2) continue;
      result.push({
        medicine_id: null,
        medicine_name: name,
        dci: "",
        dosage: dosage || "",
        frequency: frequency || "",
        duration: duration || "",
        instructions: instructions || "",
        quantity: "",
        renewable: false,
        is_free_text: false,
      });
    }
    return result;
  }

  useEffect(() => { api.prescriptionTemplates().then((d) => setTemplates(d.rows || [])).catch(() => {}); }, []);

  // Load smart-lists on mount
  useEffect(() => {
    api.medicineSpecialties().then((d) => setSpecialties(d.specialties || [])).catch(() => {});
    api.favoriteMedicines().then((d) => setFavorites(d.rows || [])).catch(() => {});
    api.recentMedicines().then((d) => setRecent(d.rows || [])).catch(() => {});
    api.gestionDbMedicines("", 500).then(d => { setDbMeds(d.rows || []); setDbMedsLoaded(true); }).catch(() => { setDbMedsLoaded(true); });
  }, []);

  useEffect(() => {
    api.doctorProfile().then(prof => {
      if (!prof) return;
      setDocHeader(prev => {
        const merged = {
          doctor_name: prev.doctor_name || prof.doctor_name || prof.name || "",
          specialty: prev.specialty || prof.specialty || prof.doctor_specialty || "",
          order_number: prev.order_number || prof.order_number || "",
          phone: prev.phone || prof.phone || "",
          email: prev.email || prof.email || "",
          address: prev.address || prof.address || "",
          city: prev.city || prof.clinic_city || "",
          logo: prof.logo_b64 ?? prev.logo ?? "",
        };
        localStorage.setItem("ms_clinic_header", JSON.stringify(merged));
        return merged;
      });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === "ms_clinic_header" && e.newValue) {
        try { setDocHeader(JSON.parse(e.newValue)); } catch {}
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Reload favorites when items change (after prescription creation)
  useEffect(() => {
    api.favoriteMedicines().then((d) => setFavorites(d.rows || [])).catch(() => {});
  }, [items.length]);

  useEffect(() => {
    if (search.length < 2) { setSearchResults([]); return; }
    const t = setTimeout(() => api.searchMedicines(search).then((d) => setSearchResults(d.rows || [])).catch(() => {}), 200);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!activeSpecialty) { setSpecialtyMeds([]); return; }
    api.medicinesBySpecialty(activeSpecialty).then((d) => setSpecialtyMeds(d.rows || [])).catch(() => {});
  }, [activeSpecialty]);

  // â”€â”€ Live AI safety check â”€â”€
  // Runs a debounced drug-safety analysis every time medications change.
  // The backend /api/safety-check cross-checks against the patient's
  // allergies, chronic diseases, renal/hepatic status, age and detects
  // drug-drug interactions using the local medicines_db.
  useEffect(() => {
    if (!patient?.id) { setSafetyAlerts([]); setAiSafetyVerdicts([]); setSafetyError(""); return; }
    const names = items.map(it => (it.medicine_name || "").trim()).filter(Boolean);
    if (!names.length) { setSafetyAlerts([]); setAiSafetyVerdicts([]); setSafetyError(""); return; }
    setSafetyChecking(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.safetyCheck({ patient_id: patient.id, medications: names });
        setSafetyAlerts(res.warnings || []);
        setAiSafetyVerdicts(res.ai_verdicts || []);
        setSafetyError(safetyAiErrorMessage(res.ai));
      } catch (e) {
        setSafetyAlerts([]);
        setAiSafetyVerdicts([]);
        setSafetyError(`Analyse IA indisponible: ${e.message || "erreur inconnue"}`);
      } finally {
        setSafetyChecking(false);
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [items.map(i => i.medicine_name).join("|"), patient?.id]);

  // Per-medication alert lookup (case-insensitive name match)
  function alertsForMed(name) {
    const n = (name || "").toLowerCase().trim();
    if (!n) return [];
    return safetyAlerts.filter(a =>
      a.level !== "ok" && a.message && a.message.toLowerCase().includes(n)
    );
  }
  const aiAlerts = aiSafetyVerdicts.map(alertFromAiVerdict).filter(Boolean);
  const combinedSafetyAlerts = [...safetyAlerts, ...aiAlerts];
  const danger = combinedSafetyAlerts.filter(a => a.level === "danger");
  const warningsCount = combinedSafetyAlerts.filter(a => a.level === "warning").length;

  function addMedicine(med) {
    setItems([...items, { medicine_id: med.id, medicine_name: med.brand_name, dci: med.dci, dosage: med.dosage_strength || "", frequency: "", duration: "", instructions: "", quantity: "", renewable: false, is_free_text: false }]);
    setSearch(""); setSearchResults([]);
  }

  async function addDbMedicine(med) {
    const name = med.name || "";
    const newItem = { medicine_id: null, medicine_name: name, dci: med.dci || "", dosage: "", frequency: med.posologie || "", duration: "", instructions: "", quantity: "", renewable: false, is_free_text: false };
    setItems(prev => [...prev, newItem]);
    setDbMedAiStatus(s => ({ ...s, [name]: "checking" }));
    try {
      const res = await api.safetyCheck({ patient_id: patient?.id || null, medications: [name] });
      const alerts = res.warnings || [];
      const verdict = verdictForMedication(res.ai_verdicts || [], name);
      const verdictLevel = normalizeMedicationSafetyLevel(verdict?.level);
      const level = verdictLevel === "danger" || alerts.some(a => a.level === "danger") ? "danger" : verdictLevel === "warning" || alerts.some(a => a.level === "warning") ? "warn" : "ok";
      setDbMedAiStatus(s => ({ ...s, [name]: level }));
    } catch (_) {
      setDbMedAiStatus(s => ({ ...s, [name]: "ok" }));
    }
  }

  async function toggleFavorite(med) {
    const isFav = favorites.some((f) => f.id === med.id);
    try {
      if (isFav) {
        await api.removeFavoriteMedicine(med.id);
        setFavorites(favorites.filter((f) => f.id !== med.id));
      } else {
        await api.addFavoriteMedicine(med.id);
        setFavorites([...favorites, med]);
      }
    } catch (_) {}
  }

  async function openDetail(med) {
    try {
      const d = await api.getMedicine(med.id);
      setDetailMed(d.medicine || med);
    } catch (_) {
      setDetailMed(med);
    }
  }

  function addFreeText() {
    setItems([...items, { medicine_name: "", dci: "", dosage: "", frequency: "", duration: "", instructions: "", quantity: "", renewable: false, is_free_text: true }]);
  }

  function loadTemplate(tmpl) {
    const newItems = (tmpl.items || []).map((it) => ({ ...it, medicine_id: null, quantity: "", renewable: false, is_free_text: false }));
    setItems(newItems);
  }

  function updateItem(idx, key, val) {
    setItems(items.map((item, i) => i === idx ? { ...item, [key]: val } : item));
  }

  function removeItem(idx) {
    setItems(items.filter((_, i) => i !== idx));
  }

  async function submit(validated = false) {
    if (!patient?.id || !items.length) return;
    // Require explicit confirmation when dangerous alerts are present
    if (validated && danger.length > 0) {
      const msg = "âš  DANGER DÃ‰TECTÃ‰:\n\n" +
        danger.map(d => "â€¢ " + d.message).join("\n") +
        "\n\nÃŠtes-vous sÃ»r de vouloir valider cette ordonnance malgrÃ© ces alertes critiques ?";
      if (!window.confirm(msg)) return;
    }
    try {
      const result = await api.createPrescriptionWorkflow({ patient_id: patient.id, items, doctor_validated: validated });
      setWarnings(result.warnings || []);
      setPreviewId(result.id || null);
      setSaveMessage(validated ? "Ordonnance prete a etre relue avant impression." : "Brouillon enregistre. Verifiez l'apercu avant impression.");
      return result.id || null;
    } catch (e) {
      setWarnings([{ level: "danger", message: e.message }]);
      setSaveMessage("");
      return null;
    }
  }

  function printCurrentEditor() {
    if (!items.length) return;
    const esc = (v) => String(v || "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
    const fmtDate = new Date().toLocaleDateString("fr-DZ");
    const p = patient || {};
    const logoHtml = docHeader.logo ? `<img src="${docHeader.logo}" style="max-height:50px;max-width:60px;object-fit:contain;" alt="logo"/>` : "";
    const docAddr = docHeader.address || "";
    const footerParts = [docHeader.phone ? `&#9990; ${esc(docHeader.phone)}` : "", docHeader.email ? `&#9993; ${esc(docHeader.email)}` : "", docAddr ? `&#9492; ${esc(docAddr)}` : ""].filter(Boolean).join(" &nbsp;|&nbsp; ");
    const linesHtml = items.map((it) => {
      const main = [it.medicine_name, it.dosage].filter(Boolean).map(esc).join(" ");
      const sub = [it.frequency, it.duration ? `pendant ${it.duration}` : "", it.quantity ? `QtÃ©: ${it.quantity}` : ""].filter(Boolean).map(esc).join(" â€” ");
      const instructions = it.instructions ? `<div class="rx-inst">${esc(it.instructions)}</div>` : "";
      return `<li><strong>${main || "MÃ©dicament"}</strong>${sub ? `<div>${sub}</div>` : ""}${instructions}</li>`;
    }).join("");
    const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><style>
@page{size:A5;margin:8mm 10mm}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Times New Roman',serif;font-size:11pt;color:#111}
${DOC_SHELL_PRINT_CSS}
${DOC_SIG_PRINT_CSS}
.hdr-tbl{width:100%;border-collapse:collapse;border-bottom:2px solid #000;padding-bottom:4px}
.hdr-tbl td{vertical-align:top;padding:0 3px}
.hdr-left{width:38%}.hdr-center{width:24%;text-align:center;vertical-align:middle}.hdr-right{width:38%;text-align:right}
.doc-name{font-size:11.5pt;font-weight:bold}.doc-spec{font-size:9pt;font-weight:bold}.doc-ordre{font-size:8pt;margin-top:2px}
.rl{font-size:9pt;margin:1px 0}.sep{border:none;border-top:2px solid #000;margin:4px 0 6px}
.title{text-align:center;font-size:14pt;font-weight:bold;text-transform:uppercase;margin:5mm 0 7mm}
.body{line-height:1.5;font-size:11pt;padding-top:4px}
.body ol{padding-left:20px}.body li{margin:0 0 7pt;page-break-inside:avoid;break-inside:avoid}.rx-inst{font-style:italic;font-size:10pt;margin-top:1pt}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<table class="doc-shell">
<thead><tr><td>
<table class="hdr-tbl"><tr>
  <td class="hdr-left"><div class="doc-name">${esc(docHeader.doctor_name || "Dr.")}</div><div class="doc-spec">${esc(docHeader.specialty || "")}</div>${docHeader.order_number ? `<div class="doc-ordre">N&deg; d'ordre : ${esc(docHeader.order_number)}</div>` : ""}</td>
  <td class="hdr-center">${logoHtml}</td>
  <td class="hdr-right">
    <div class="rl">Date : <strong>${fmtDate}</strong></div>
    ${p.nom ? `<div class="rl">Nom : <strong>${esc((p.nom || "").toUpperCase())}</strong></div>` : ""}
    ${p.prenom ? `<div class="rl">Pr&eacute;nom : <strong>${esc(p.prenom)}</strong></div>` : ""}
    ${p.age != null ? `<div class="rl">Age : <strong>${esc(p.age)} ans</strong></div>` : ""}
  </td>
</tr></table>
<hr class="sep"/>
<div class="title">Ordonnance mÃ©dicale</div>
</td></tr></thead>
<tfoot><tr><td class="doc-shell__ftr">${footerParts}</td></tr></tfoot>
<tbody><tr><td class="doc-shell__body">
<div class="body"><ol>${linesHtml}</ol></div>
${DOC_SIG_HTML}
</td></tr></tbody>
</table>
</body></html>`;
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.write(html); win.document.close();
    setTimeout(() => { win.focus(); win.print(); }, 400);
  }

  return (
    <div className="rx-pro-layout">
      {/* Left: Editor */}
      <div className="rx-pro-main">
        <section className="rx-pro-card">
          <div className="rx-pro-card__header">
            <div className="rx-pro-card__header-left">
              <ClipboardPlus size={16} />
              <h3>Ordonnance Pro</h3>
            </div>
          </div>
          <div className="rx-pro-card__body">
            {/* â•â•â• AI PRESCRIPTION ASSISTANT â•â•â• */}
            <div style={{
              marginBottom: 14,
              borderRadius: 10,
              border: `1px solid ${aiOpen ? "#8b5cf6" : "#e2e8f0"}`,
              background: aiOpen ? "#faf5ff" : "#f8fafc",
              overflow: "hidden",
              transition: "all .2s",
            }}>
              <button
                type="button"
                onClick={() => setAiOpen(v => !v)}
                style={{
                  width: "100%", padding: "10px 14px", background: "transparent",
                  border: "none", display: "flex", alignItems: "center", gap: 8,
                  cursor: "pointer", color: "#6d28d9", fontWeight: 700, fontSize: "calc(13px + var(--app-text-bump))",
                }}
              >
                <Bot size={15} />
                <span>Assistant IA â€” RÃ©daction d'ordonnance</span>
                <span style={{ marginLeft: "auto", fontSize: "calc(11px + var(--app-text-bump))", opacity: .7 }}>
                  {aiOpen ? "â–² Fermer" : "â–¼ Ouvrir"}
                </span>
              </button>
              {aiOpen && (
                <div style={{ padding: "4px 14px 14px" }}>
                  <textarea
                    value={aiPrompt}
                    onChange={e => setAiPrompt(e.target.value)}
                    placeholder="DÃ©crivez le contexte clinique. Ex: HTA de grade 2 + diabÃ¨te type 2 non Ã©quilibrÃ©, sans antÃ©cÃ©dents cardiaques. Proposer traitement de premiÃ¨re intention."
                    style={{
                      width: "100%", minHeight: 70, padding: "8px 10px",
                      border: "1px solid #cbd5e1", borderRadius: 8, fontSize: "calc(13px + var(--app-text-bump))",
                      fontFamily: "inherit", resize: "vertical", background: "#fff",
                    }}
                    disabled={aiBusy}
                  />
                  <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={askAIForPrescription}
                      disabled={aiBusy || !patient?.id || !aiPrompt.trim()}
                      style={{
                        padding: "8px 16px", borderRadius: 8, border: "none", fontSize: "calc(12px + var(--app-text-bump))",
                        fontWeight: 700, cursor: aiBusy ? "wait" : "pointer",
                        background: aiBusy ? "#94a3b8" : "#7c3aed", color: "#fff",
                        display: "inline-flex", alignItems: "center", gap: 6,
                      }}
                    >
                      <Sparkles size={13} />
                      {aiBusy ? "IA analyseâ€¦" : "Proposer une ordonnance"}
                    </button>
                    {aiResponse && (
                      <button
                        type="button"
                        onClick={() => { setAiResponse(""); setAiPrompt(""); }}
                        style={{
                          padding: "8px 12px", borderRadius: 8, border: "1px solid #cbd5e1",
                          background: "#fff", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", cursor: "pointer",
                        }}
                      >
                        Effacer
                      </button>
                    )}
                  </div>
                  {aiResponse && (
                    <div style={{
                      marginTop: 10, padding: "10px 12px", background: "#fff",
                      border: "1px solid #e9d5ff", borderRadius: 8, fontSize: "calc(12px + var(--app-text-bump))",
                      color: "#334155", whiteSpace: "pre-wrap", maxHeight: 180, overflowY: "auto",
                    }}>
                      <div style={{ fontWeight: 700, color: "#6d28d9", marginBottom: 4 }}>
                        RÃ©ponse IA (mÃ©dicaments ajoutÃ©s automatiquement)
                      </div>
                      {aiResponse}
                    </div>
                  )}
                  <div style={{ marginTop: 8, fontSize: "calc(10px + var(--app-text-bump))", color: "#7c3aed", fontStyle: "italic" }}>
                    âš  Suggestions IA Ã  vÃ©rifier et adapter. Le mÃ©decin reste seul responsable de la prescription.
                  </div>
                </div>
              )}
            </div>

            {/* Templates */}
            {templates.length > 0 && (
              <div className="rx-pro-templates">
                {templates.map((t) => (
                  <button key={t.id} className="rx-pro-template-pill" onClick={() => loadTemplate(t)}>
                    {t.name}
                  </button>
                ))}
              </div>
            )}

            {/* â•â•â• AI SAFETY BANNER â•â•â• */}
            {(danger.length > 0 || warningsCount > 0 || safetyChecking) && (
              <div
                className="rx-safety-banner"
                style={{
                  padding: "12px 14px",
                  borderRadius: 10,
                  marginBottom: 14,
                  border: `2px solid ${danger.length ? "#dc2626" : warningsCount ? "#f59e0b" : "#3b82f6"}`,
                  background: danger.length ? "#fef2f2" : warningsCount ? "#fffbeb" : "#eff6ff",
                  color: danger.length ? "#991b1b" : warningsCount ? "#92400e" : "#1e40af",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: "calc(13px + var(--app-text-bump))", marginBottom: danger.length || warningsCount ? 8 : 0 }}>
                  <AlertTriangle size={16} />
                  {safetyChecking
                    ? "Analyse IA de sÃ©curitÃ©â€¦"
                    : danger.length > 0
                      ? `âš  DANGER â€” ${danger.length} alerte(s) critique(s) pour ce patient`
                      : `Attention â€” ${warningsCount} avertissement(s)`}
                </div>
                {!safetyChecking && combinedSafetyAlerts.filter(a => a.level !== "ok" && a.level !== "info").map((w, i) => (
                  <div key={i} style={{ fontSize: "calc(12px + var(--app-text-bump))", lineHeight: 1.5, paddingLeft: 24, marginTop: 3 }}>
                    â€¢ {w.message}
                  </div>
                ))}
                <div style={{ fontSize: "calc(10px + var(--app-text-bump))", color: "inherit", opacity: .7, marginTop: 8, paddingLeft: 24, fontStyle: "italic" }}>
                  Aide Ã  la dÃ©cision automatique. Le mÃ©decin reste seul juge de la prescription.
                </div>
              </div>
            )}
            {safetyError && !safetyChecking && (
              <div
                className="rx-safety-banner"
                style={{
                  padding: "10px 12px",
                  borderRadius: 10,
                  marginBottom: 14,
                  border: "1px solid #facc15",
                  background: "#fefce8",
                  color: "#854d0e",
                  fontSize: "calc(12px + var(--app-text-bump))",
                  lineHeight: 1.45,
                }}
              >
                <strong>Analyse IA indisponible</strong>
                <div>{safetyError}</div>
              </div>
            )}

            {/* â•â•â• HERO MEDICINE ADD â•â•â• */}
            <div style={{
              background: "linear-gradient(135deg,#eff6ff 0%,#f0f9ff 100%)",
              border: "2px solid #bfdbfe", borderRadius: 14, padding: "16px 18px",
              marginBottom: 14, boxShadow: "0 2px 8px rgba(37,99,235,.08)"
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: "#2563eb", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }}>
                  <Pill size={18} />
                </div>
                <div style={{ flex: 1 }}>
                  <h3 style={{ margin: 0, fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Ajouter un mÃ©dicament</h3>
                  <p style={{ margin: 0, fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b" }}>
                    Recherche intelligente sur 15 000+ mÃ©dicaments BDPM â€” l'IA vÃ©rifie automatiquement les contre-indications
                  </p>
                </div>
                {safetyChecking && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#4338ca", background: "#e0e7ff", padding: "4px 10px", borderRadius: 12 }}>
                    <Loader2 size={11} style={{ animation: "spin 1s linear infinite" }} /> IA analyseâ€¦
                  </span>
                )}
              </div>

              <div className="rx-pro-search" style={{ position: "relative" }}>
                <Search size={18} style={{ color: "#2563eb" }} />
                <input
                  value={search}
                  placeholder="Tapez le nom d'un mÃ©dicament, DCI, ou indicationâ€¦ (ex: paracÃ©tamol, amlodipine, hypertension)"
                  onChange={(e) => setSearch(e.target.value)}
                  style={{ fontSize: "calc(14px + var(--app-text-bump))", padding: "12px 14px", minHeight: 42 }}
                  autoFocus
                />
                {searchResults.length > 0 && (
                  <div className="rx-pro-search__dropdown" style={{ maxHeight: 340 }}>
                    {searchResults.map((med) => {
                      const isFav = favorites.some(f => f.id === med.id);
                      return (
                        <div key={med.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: "1px solid #f1f5f9" }}>
                          <button
                            onClick={() => addMedicine(med)}
                            style={{ flex: 1, textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: 0 }}
                          >
                            <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>{med.brand_name}</div>
                            <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", marginTop: 2 }}>
                              {med.dci && <span>{med.dci}</span>}
                              {med.dosage_strength && <span> Â· {med.dosage_strength}</span>}
                              {med.form && <span> Â· {med.form}</span>}
                            </div>
                          </button>
                          <button
                            onClick={() => addMedicine(med)}
                            style={{ padding: "6px 12px", background: "#2563eb", color: "#fff", border: "none", borderRadius: 6, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                          ><Plus size={12} />Ajouter</button>
                          <button title="Favori" onClick={(e) => { e.stopPropagation(); toggleFavorite(med); }} style={{ background: "none", border: "none", cursor: "pointer", color: isFav ? "#f59e0b" : "#cbd5e1", padding: 4 }}>
                            <Star size={15} fill={isFav ? "#f59e0b" : "none"} />
                          </button>
                          <button title="DÃ©tails" onClick={(e) => { e.stopPropagation(); openDetail(med); }} style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b", padding: 4 }}>
                            <Info size={15} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Quick-add chips: recent + favorites */}
              {(recent.length > 0 || favorites.length > 0) && (
                <div style={{ marginTop: 10, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: 0.3, marginRight: 4 }}>Rapide :</span>
                  {[...favorites.slice(0, 3), ...recent.filter(r => !favorites.find(f => f.id === r.id)).slice(0, 6)].slice(0, 8).map(med => (
                    <button key={med.id} onClick={() => addMedicine(med)}
                      style={{ padding: "4px 10px", background: "#fff", border: "1px solid #cbd5e1", borderRadius: 14, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, color: "#1e40af", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 3 }}
                      title={`${med.dci || ""} ${med.dosage_strength || ""}`}>
                      {favorites.some(f => f.id === med.id) && <Star size={9} fill="#f59e0b" style={{ color: "#f59e0b" }} />}
                      + {med.brand_name}
                    </button>
                  ))}
                  <button onClick={addFreeText} style={{ padding: "4px 10px", background: "#fef3c7", border: "1px solid #fcd34d", borderRadius: 14, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, color: "#92400e", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 3 }}>
                    <Plus size={10} /> Texte libre
                  </button>
                </div>
              )}

              {/* Live global AI alerts summary */}
              {(danger.length > 0 || warningsCount > 0) && (
                <div style={{ marginTop: 10, padding: "8px 12px", background: danger.length > 0 ? "#fef2f2" : "#fffbeb", border: `1px solid ${danger.length > 0 ? "#fecaca" : "#fde68a"}`, borderRadius: 8, fontSize: "calc(11.5px + var(--app-text-bump))", color: danger.length > 0 ? "#991b1b" : "#92400e", display: "flex", alignItems: "center", gap: 6 }}>
                  <AlertTriangle size={13} />
                  <strong>{danger.length > 0 ? `${danger.length} alerte(s) critique(s)` : `${warningsCount} avertissement(s)`}</strong>
                  {" â€” vÃ©rifiez les mÃ©dicaments ci-dessous"}
                </div>
              )}
            </div>

            {/* Medication Items */}
            <div className="rx-pro-items">
              {items.map((item, idx) => {
                const itemAlerts = alertsForMed(item.medicine_name);
                const verdict = verdictForMedication(aiSafetyVerdicts, item.medicine_name);
                const verdictLevel = normalizeMedicationSafetyLevel(verdict?.level);
                const verdictTone = medicationSafetyTone(verdict?.level);
                const hasDanger = itemAlerts.some(a => a.level === "danger") || verdictLevel === "danger";
                const hasWarn = itemAlerts.some(a => a.level === "warning") || verdictLevel === "warning";
                const isChecked = item.medicine_name && item.medicine_name.trim().length > 1;
                // IA status badge
                const aiStatus = safetyChecking
                  ? { icon: <Loader2 size={10} style={{ animation: "spin 1s linear infinite" }} />, label: "IAâ€¦", bg: "#e0e7ff", color: "#4338ca" }
                  : hasDanger
                    ? { icon: <AlertTriangle size={10} />, label: "DANGER", bg: "#fecaca", color: "#991b1b" }
                    : hasWarn
                      ? { icon: <AlertTriangle size={10} />, label: "Attention", bg: "#fde68a", color: "#92400e" }
                      : isChecked
                        ? { icon: <CheckCircle size={10} />, label: "IA âœ“ OK", bg: "#d1fae5", color: "#065f46" }
                        : null;
                return (
                <div
                  key={idx}
                  className={`rx-pro-item ${item.is_free_text ? "is-free-text" : ""}`}
                  style={hasDanger
                    ? { borderLeft: "4px solid #dc2626", background: "#fef2f2" }
                    : hasWarn
                      ? { borderLeft: "4px solid #f59e0b", background: "#fffbeb" }
                      : isChecked
                        ? { borderLeft: "4px solid #10b981" }
                        : undefined}
                >
                  {aiStatus && (
                    <div style={{ position: "absolute", top: 4, right: 34, display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 7px", borderRadius: 10, fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, background: aiStatus.bg, color: aiStatus.color, zIndex: 2 }}>
                      {aiStatus.icon} {aiStatus.label}
                    </div>
                  )}
                  <div className="rx-pro-item__fields">
                    <input
                      className="rx-pro-item__name"
                      value={item.medicine_name}
                      placeholder={item.is_free_text ? "Texte libre..." : "Medicament"}
                      onChange={(e) => updateItem(idx, "medicine_name", e.target.value)}
                    />
                    <input value={item.dosage} placeholder="Dosage" onChange={(e) => updateItem(idx, "dosage", e.target.value)} />
                    <input value={item.frequency} placeholder="Posologie" onChange={(e) => updateItem(idx, "frequency", e.target.value)} />
                    <input value={item.duration} placeholder="Duree" onChange={(e) => updateItem(idx, "duration", e.target.value)} />
                    <input
                      className="rx-pro-item__instructions"
                      value={item.instructions || ""}
                      placeholder="Instructions"
                      onChange={(e) => updateItem(idx, "instructions", e.target.value)}
                    />
                  </div>
                  {verdict && (
                    <div style={{
                      padding: "6px 12px 8px",
                      fontSize: "calc(11px + var(--app-text-bump))",
                      color: verdictTone.color,
                    }}>
                      <div style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 5,
                        padding: "6px 8px",
                        borderRadius: 8,
                        border: `1px solid ${verdictTone.border}`,
                        background: verdictTone.bg,
                      }}>
                        {verdictLevel === "ok"
                          ? <CheckCircle size={11} style={{ flexShrink: 0, marginTop: 2 }} />
                          : <AlertTriangle size={11} style={{ flexShrink: 0, marginTop: 2 }} />}
                        <span><strong>IA {verdictTone.label}:</strong> {verdict.remark || "A verifier cliniquement."}</span>
                      </div>
                    </div>
                  )}
                  {itemAlerts.length > 0 && (
                    <div style={{ padding: "6px 12px 8px", fontSize: "calc(11px + var(--app-text-bump))", color: hasDanger ? "#991b1b" : "#92400e" }}>
                      {itemAlerts.map((a, i) => (
                        <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 5, marginTop: 2 }}>
                          <AlertTriangle size={11} style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>{a.message.replace(new RegExp(`^${item.medicine_name}:?\\s*`, "i"), "")}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <button className="rx-pro-item__remove" onClick={() => removeItem(idx)} title="Supprimer">
                    <X size={14} />
                  </button>
                </div>
                );
              })}
              {!items.length && (
                <div className="rx-pro-empty-items">
                  <Pill size={20} />
                  <span>Aucun medicament ajoute</span>
                </div>
              )}
            </div>

            {/* Smart-lists + Search */}
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
              {/* Tabs */}
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {[
                  { key: "mydb", label: "Ma Base", icon: DatabaseBackup },
                  { key: "recent", label: "RÃ©cents", icon: Clock },
                  { key: "favorites", label: "Favoris", icon: Star },
                  { key: "specialty", label: "SpÃ©cialitÃ©s", icon: Stethoscope },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    onClick={() => setSmartTab(tab.key)}
                    style={{
                      padding: "6px 12px", borderRadius: 20, border: "none",
                      fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer",
                      display: "flex", alignItems: "center", gap: 5,
                      background: smartTab === tab.key ? "#2563eb" : "#e2e8f0",
                      color: smartTab === tab.key ? "#fff" : "#475569",
                    }}
                  >
                    <tab.icon size={12} />
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Smart-list content */}
              {smartTab === "mydb" && (() => {
                const filtered = dbMeds.filter(m => !dbSearch || m.name.toLowerCase().includes(dbSearch.toLowerCase()) || (m.dci || "").toLowerCase().includes(dbSearch.toLowerCase()));
                const maxUse = Math.max(...dbMeds.map(m => m.use_count), 1);
                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {/* Header */}
                    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", background: "linear-gradient(135deg,#eff6ff,#f0f9ff)", border: "1px solid #bfdbfe", borderRadius: 10 }}>
                      <DatabaseBackup size={14} style={{ color: "#2563eb", flexShrink: 0 }} />
                      <div style={{ flex: 1 }}>
                        <span style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, color: "#1e40af" }}>Base personnelle â€” GestionMedical</span>
                        <span style={{ fontSize: "calc(10.5px + var(--app-text-bump))", color: "#64748b", marginLeft: 8 }}>{dbMeds.length} mÃ©dicaments Â· triÃ©s par usage</span>
                      </div>
                      {!dbMedsLoaded && <Loader2 size={12} style={{ color: "#2563eb", animation: "spin 1s linear infinite" }} />}
                    </div>
                    {/* Search */}
                    <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "6px 10px", border: "1px solid #e2e8f0", borderRadius: 8, background: "#f8fafc" }}>
                      <Search size={12} style={{ color: "#64748b", flexShrink: 0 }} />
                      <input value={dbSearch} onChange={e => setDbSearch(e.target.value)} placeholder="Filtrer ma baseâ€¦"
                        style={{ flex: 1, border: "none", background: "transparent", fontSize: "calc(12px + var(--app-text-bump))", outline: "none" }} />
                      {dbSearch && <button onClick={() => setDbSearch("")} style={{ background: "none", border: "none", cursor: "pointer", color: "#94a3b8", padding: 0 }}><X size={11} /></button>}
                    </div>
                    {/* Medicine list */}
                    <div style={{ maxHeight: 320, overflowY: "auto", display: "flex", flexDirection: "column", gap: 3 }}>
                      {filtered.length === 0 && <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#94a3b8", padding: "8px 0" }}>{dbMedsLoaded ? "Aucun rÃ©sultat" : "Chargementâ€¦"}</span>}
                      {filtered.slice(0, 80).map(med => {
                        const aiSt = dbMedAiStatus[med.name];
                        const usePct = Math.round((med.use_count / maxUse) * 100);
                        return (
                          <button key={med.id} onClick={() => addDbMedicine(med)}
                            style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, cursor: "pointer", textAlign: "left" }}
                            onMouseEnter={e => { e.currentTarget.style.background = "#eff6ff"; e.currentTarget.style.borderColor = "#bfdbfe"; }}
                            onMouseLeave={e => { e.currentTarget.style.background = "#f8fafc"; e.currentTarget.style.borderColor = "#e2e8f0"; }}>
                            <Plus size={12} style={{ color: "#2563eb", flexShrink: 0 }} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                                <span style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{med.name}</span>
                                {med.use_count > 0 && (
                                  <span style={{ fontSize: "calc(9.5px + var(--app-text-bump))", fontWeight: 700, background: "#dbeafe", color: "#1e40af", borderRadius: 8, padding: "1px 6px", flexShrink: 0 }}>
                                    Ã—{med.use_count}
                                  </span>
                                )}
                                {aiSt === "checking" && <Loader2 size={10} style={{ color: "#7c3aed", animation: "spin 1s linear infinite", flexShrink: 0 }} />}
                                {aiSt === "ok" && <CheckCircle size={10} style={{ color: "#10b981", flexShrink: 0 }} />}
                                {aiSt === "warn" && <AlertTriangle size={10} style={{ color: "#f59e0b", flexShrink: 0 }} />}
                                {aiSt === "danger" && <AlertTriangle size={10} style={{ color: "#dc2626", flexShrink: 0 }} />}
                              </div>
                              {(med.dci || med.posologie) && (
                                <div style={{ fontSize: "calc(10px + var(--app-text-bump))", color: "#64748b", marginTop: 1 }}>
                                  {med.dci && <span>{med.dci}</span>}
                                  {med.posologie && <span> Â· {med.posologie}</span>}
                                </div>
                              )}
                              {med.use_count > 0 && (
                                <div style={{ marginTop: 3, height: 3, background: "#e2e8f0", borderRadius: 2, overflow: "hidden" }}>
                                  <div style={{ width: `${usePct}%`, height: "100%", background: "#3b82f6", borderRadius: 2 }} />
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                      {filtered.length > 80 && <span style={{ fontSize: "calc(10.5px + var(--app-text-bump))", color: "#94a3b8", textAlign: "center", padding: "4px 0" }}>+{filtered.length - 80} autres â€” affinez la recherche</span>}
                    </div>
                  </div>
                );
              })()}
              {smartTab === "recent" && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {recent.length === 0 && <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#94a3b8" }}>Aucun medicament recent</span>}
                  {recent.map((med) => (
                    <SmartMedPill key={med.id} med={med} isFav={favorites.some(f => f.id === med.id)} onAdd={() => addMedicine(med)} onToggleFav={() => toggleFavorite(med)} onDetail={() => openDetail(med)} />
                  ))}
                </div>
              )}
              {smartTab === "favorites" && (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {favorites.length === 0 && <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#94a3b8" }}>Aucun favori â€” cliquez sur l etoile dans la recherche</span>}
                  {favorites.map((med) => (
                    <SmartMedPill key={med.id} med={med} isFav onAdd={() => addMedicine(med)} onToggleFav={() => toggleFavorite(med)} onDetail={() => openDetail(med)} />
                  ))}
                </div>
              )}
              {smartTab === "specialty" && (
                <div>
                  <select
                    value={activeSpecialty}
                    onChange={(e) => setActiveSpecialty(e.target.value)}
                    style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: "calc(12px + var(--app-text-bump))", marginBottom: 8, minWidth: 200 }}
                  >
                    <option value="">Choisir une specialite...</option>
                    {specialties.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {specialtyMeds.map((med) => (
                      <SmartMedPill key={med.id} med={med} isFav={favorites.some(f => f.id === med.id)} onAdd={() => addMedicine(med)} onToggleFav={() => toggleFavorite(med)} onDetail={() => openDetail(med)} />
                    ))}
                  </div>
                </div>
              )}

              {/* Free-text search */}
              <div className="rx-pro-add-row">
                <div className="rx-pro-search">
                  <Search size={14} />
                  <input
                    value={search}
                    placeholder="Rechercher medicament (nom, DCI, indication)..."
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {searchResults.length > 0 && (
                    <div className="rx-pro-search__dropdown">
                      {searchResults.map((med) => (
                        <div key={med.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 10px" }}>
                          <button style={{ flex: 1, textAlign: "left", background: "none", border: "none", cursor: "pointer" }} onClick={() => addMedicine(med)}>
                            <strong>{med.brand_name}</strong>
                            <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", marginLeft: 6 }}>{med.dci} | {med.dosage_strength}</span>
                          </button>
                          <div style={{ display: "flex", gap: 4 }}>
                            <button title="Favori" onClick={(e) => { e.stopPropagation(); toggleFavorite(med); }} style={{ background: "none", border: "none", cursor: "pointer", color: favorites.some(f => f.id === med.id) ? "#f59e0b" : "#cbd5e1" }}>
                              <Star size={13} fill={favorites.some(f => f.id === med.id) ? "#f59e0b" : "none"} />
                            </button>
                            <button title="Details" onClick={(e) => { e.stopPropagation(); openDetail(med); }} style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b" }}>
                              <Info size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <button className="rx-pro-pill-btn" onClick={addFreeText}>
                  <Plus size={13} /> Texte libre
                </button>
              </div>
            </div>

            {/* Actions */}
            <div className="rx-pro-actions">
              <button className="rx-pro-pill-btn rx-pro-pill-btn--secondary" onClick={() => submit(false)}>
                <Save size={14} /> Sauvegarder brouillon
              </button>
              <button className="rx-pro-gen-btn" disabled={!patient || !items.length} onClick={() => submit(true)}>
                <ShieldCheck size={14} /> Generer l'ordonnance
              </button>
            </div>

            {saveMessage && <div className="rx-pro-status">{saveMessage}</div>}
          </div>
        </section>
      </div>

      {/* Right: Preview */}
      <aside className="rx-pro-preview">
        <section className="rx-pro-card rx-pro-card--preview">
          <div className="rx-pro-card__header">
            <div className="rx-pro-card__header-left">
              <Eye size={16} />
              <h3>Apercu avant impression</h3>
            </div>
          </div>
          <div className="rx-pro-card__body">
            {warnings.map((w, i) => (
              <div key={i} className={`rx-pro-alert rx-pro-alert--${w.level}`}>{w.message}</div>
            ))}
            {previewId ? (
              <div className="rx-pro-preview__content">
                <div className="rx-pro-preview__actions">
                  <a className="rx-pro-link rx-pro-link--primary" href={api.prescriptionPreview(previewId)} target="_blank" rel="noreferrer">Imprimer</a>
                </div>
                <iframe title="Apercu ordonnance" className="rx-pro-iframe" src={api.prescriptionPreview(previewId)} />
              </div>
            ) : (
              <div className="rx-pro-preview__empty">
                <Eye size={24} />
                <span>L'ordonnance apparaitra ici avant impression.</span>
              </div>
            )}
          </div>
        </section>
      </aside>
      {detailMed && <MedicineDetailModal medicine={detailMed} onClose={() => setDetailMed(null)} />}
    </div>
  );
}

// =====================================================================
// ORDONNANCES HISTORY PANEL â€” sidebar tab wrapper
// =====================================================================
function prescriptionItemsFromRow(rx = {}) {
  const structured = Array.isArray(rx.items) ? rx.items : [];
  if (structured.length) {
    return structured.map((item, index) => ({
      local_id: `rx-${item.id || index}`,
      medicine_id: item.medicine_id || null,
      medicine_name: item.medicine_name || "",
      dci: item.dci || "",
      dosage: item.dosage || "",
      frequency: item.frequency || "",
      duration: item.duration || "",
      instructions: item.instructions || "",
      quantity: item.quantity || "",
      renewable: Boolean(item.renewable),
      is_free_text: Boolean(item.is_free_text),
    }));
  }
  let lines = [];
  try {
    const parsed = JSON.parse(rx.lines || "[]");
    lines = Array.isArray(parsed) ? parsed : [];
  } catch {
    lines = String(rx.lines || "").split("\n");
  }
  return lines.filter((line) => String(line || "").trim()).map((line, index) => ({
    local_id: `rx-line-${index}`,
    medicine_id: null,
    medicine_name: String(line || ""),
    dci: "",
    dosage: "",
    frequency: "",
    duration: "",
    instructions: "",
    quantity: "",
    renewable: false,
    is_free_text: true,
  }));
}

function PrescriptionEditPanel({ patient, prescription, onBack, onSaved }) {
  const [items, setItems] = useState(() => prescriptionItemsFromRow(prescription));
  const [validated, setValidated] = useState(Boolean(prescription?.doctor_validated));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  function updateItem(index, key, value) {
    setItems((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  }

  function addItem(freeText = false) {
    setItems((current) => [...current, {
      local_id: `rx-new-${Date.now()}-${current.length}`,
      medicine_id: null,
      medicine_name: "",
      dci: "",
      dosage: "",
      frequency: "",
      duration: "",
      instructions: "",
      quantity: "",
      renewable: false,
      is_free_text: freeText,
    }]);
  }

  function removeItem(index) {
    setItems((current) => current.filter((_, itemIndex) => itemIndex !== index));
  }

  async function save(printAfter = false) {
    const cleanItems = items
      .map((item) => ({
        medicine_id: item.medicine_id ? Number(item.medicine_id) : null,
        medicine_name: String(item.medicine_name || "").trim(),
        dci: item.dci || "",
        dosage: item.dosage || "",
        frequency: item.frequency || "",
        duration: item.duration || "",
        instructions: item.instructions || "",
        quantity: item.quantity || "",
        renewable: Boolean(item.renewable),
        is_free_text: Boolean(item.is_free_text),
      }))
      .filter((item) => item.medicine_name);
    if (!cleanItems.length) {
      setMsg("Ajoutez au moins une ligne.");
      return;
    }
    setSaving(true);
    setMsg("");
    try {
      await api.updatePrescription(prescription.id, {
        visit_id: prescription.visit_id || null,
        doctor_validated: validated,
        items: cleanItems,
      });
      if (printAfter) await printPrescription(prescription.id);
      await onSaved?.();
      onBack?.();
    } catch (error) {
      setMsg(error.message || "Sauvegarde impossible");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden", background: "#f8fafc" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
        <button onClick={onBack} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 14px", border: "1px solid #e2e8f0", borderRadius: 8, background: "#f8fafc", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
          <ChevronLeft size={14} /> Historique
        </button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Modifier ordonnance</div>
          <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b" }}>{[patient?.prenom, patient?.nom].filter(Boolean).join(" ")}</div>
        </div>
        {msg && <span style={{ color: msg.toLowerCase().includes("impossible") ? "#dc2626" : "#64748b", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600 }}>{msg}</span>}
        <button onClick={() => save(false)} disabled={saving} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", border: "none", borderRadius: 8, background: "#2563eb", color: "#fff", fontWeight: 700, cursor: saving ? "wait" : "pointer" }}>
          <Save size={14} /> Enregistrer
        </button>
        <button onClick={() => save(true)} disabled={saving} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", border: "1px solid #bfdbfe", borderRadius: 8, background: "#eff6ff", color: "#2563eb", fontWeight: 700, cursor: saving ? "wait" : "pointer" }}>
          <Printer size={14} /> Enregistrer + imprimer
        </button>
      </div>
      <div style={{ flex: 1, overflow: "auto", padding: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, color: "#475569" }}>
            <input type="checkbox" checked={validated} onChange={(e) => setValidated(e.target.checked)} /> Validee
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => addItem(false)} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 12px", border: "1px solid #bfdbfe", borderRadius: 8, background: "#fff", color: "#2563eb", fontWeight: 700, cursor: "pointer" }}>
              <Plus size={14} /> Medicament
            </button>
            <button onClick={() => addItem(true)} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 12px", border: "1px solid #cbd5e1", borderRadius: 8, background: "#fff", color: "#475569", fontWeight: 700, cursor: "pointer" }}>
              <Edit3 size={14} /> Ligne libre
            </button>
          </div>
        </div>
        {items.map((item, index) => (
          <div key={item.local_id || index} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: 12, marginBottom: 10, boxShadow: "0 1px 4px rgba(15,23,42,.04)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
              <strong style={{ color: "#2563eb", fontSize: "calc(12px + var(--app-text-bump))" }}>{index + 1}.</strong>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b", fontWeight: 700 }}>
                <input type="checkbox" checked={Boolean(item.is_free_text)} onChange={(e) => updateItem(index, "is_free_text", e.target.checked)} /> Texte libre
              </label>
              <button onClick={() => removeItem(index)} style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 9px", border: "1px solid #fecaca", borderRadius: 7, background: "#fff", color: "#dc2626", cursor: "pointer" }}>
                <Trash2 size={13} /> Retirer
              </button>
            </div>
            {item.is_free_text ? (
              <textarea value={item.medicine_name} onChange={(e) => updateItem(index, "medicine_name", e.target.value)} placeholder="Texte libre a imprimer sur l'ordonnance" style={{ width: "100%", minHeight: 76, resize: "vertical", border: "1px solid #cbd5e1", borderRadius: 8, padding: 10, fontFamily: "inherit", fontSize: "calc(13px + var(--app-text-bump))", lineHeight: 1.5 }} />
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "minmax(180px, 1.2fr) minmax(120px, .7fr) minmax(120px, .7fr) minmax(120px, .7fr)", gap: 10 }}>
                <input value={item.medicine_name} onChange={(e) => updateItem(index, "medicine_name", e.target.value)} placeholder="Nom medicament" style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px", fontSize: "calc(13px + var(--app-text-bump))" }} />
                <input value={item.dosage} onChange={(e) => updateItem(index, "dosage", e.target.value)} placeholder="Dosage" style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px" }} />
                <input value={item.frequency} onChange={(e) => updateItem(index, "frequency", e.target.value)} placeholder="Posologie" style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px" }} />
                <input value={item.duration} onChange={(e) => updateItem(index, "duration", e.target.value)} placeholder="Duree" style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px" }} />
                <input value={item.quantity} onChange={(e) => updateItem(index, "quantity", e.target.value)} placeholder="Quantite" style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px" }} />
                <input value={item.instructions} onChange={(e) => updateItem(index, "instructions", e.target.value)} placeholder="Instruction specifique" style={{ gridColumn: "span 3", border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px" }} />
              </div>
            )}
          </div>
        ))}
        {!items.length && (
          <div style={{ textAlign: "center", padding: 40, color: "#94a3b8", background: "#fff", border: "1px dashed #cbd5e1", borderRadius: 10 }}>
            Aucune ligne. Ajoutez un medicament ou une ligne libre.
          </div>
        )}
      </div>
    </div>
  );
}

function OrdonnancesHistoryPanel({ patient }) {
  const [prescriptions, setPrescriptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);
  const [view, setView] = useState("history"); // "history" | "new"
  const [newMode, setNewMode] = useState("structured"); // "structured" | "manual"
  const [editingRx, setEditingRx] = useState(null);

  function reload() {
    if (!patient?.id) return;
    setLoading(true);
    api.patientPrescriptions(patient.id)
      .then(d => setPrescriptions(d.rows || []))
      .catch(() => setPrescriptions([]))
      .finally(() => setLoading(false));
  }

  useEffect(() => { reload(); }, [patient?.id]);

  if (editingRx) {
    return (
      <PrescriptionEditPanel
        patient={patient}
        prescription={editingRx}
        onBack={() => setEditingRx(null)}
        onSaved={reload}
      />
    );
  }

  if (view === "new") {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
          <button onClick={() => { reload(); setView("history"); }}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 14px", border: "1px solid #e2e8f0", borderRadius: 8, background: "#f8fafc", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
            <ChevronLeft size={14} /> Historique
          </button>
          <span style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Nouvelle ordonnance</span>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 4, padding: "10px 16px", background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
            <button onClick={() => setNewMode("structured")}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", border: "none", borderRadius: 7, background: newMode === "structured" ? "#2563eb" : "transparent", color: newMode === "structured" ? "#fff" : "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, cursor: "pointer" }}>
              <Pill size={13} /> Structuree
            </button>
            <button onClick={() => setNewMode("manual")}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", border: "none", borderRadius: 7, background: newMode === "manual" ? "#2563eb" : "transparent", color: newMode === "manual" ? "#fff" : "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, cursor: "pointer" }}>
              <Pencil size={13} /> Manuelle
            </button>
          </div>
          <div style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
            {newMode === "structured" ? (
              <PrescriptionPaperPanel patient={patient} />
            ) : (
              <DocumentTemplatesPanel patient={patient} defaultCategory="ordonnance" allowedCategories={["ordonnance"]} />
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden", background: "#f8fafc" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 20px", background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: "#eff6ff", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Pill size={17} style={{ color: "#2563eb" }} />
          </div>
          <div>
            <div style={{ fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Ordonnances</div>
            <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b" }}>{prescriptions.length} ordonnance{prescriptions.length !== 1 ? "s" : ""} enregistrÃ©e{prescriptions.length !== 1 ? "s" : ""}</div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button onClick={() => { setNewMode("structured"); setView("new"); }}
            style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 18px", background: "#2563eb", color: "#fff", border: "none", borderRadius: 9, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", boxShadow: "0 2px 8px rgba(37,99,235,.25)" }}>
            <Plus size={14} /> Nouvelle ordonnance
          </button>
        </div>
      </div>

      {/* List */}
      <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px" }}>
        {loading && (
          <div style={{ textAlign: "center", padding: "60px 0", color: "#94a3b8" }}>
            <Loader2 size={28} style={{ animation: "spin 1s linear infinite", opacity: 0.4 }} />
            <div style={{ marginTop: 10, fontSize: "calc(13px + var(--app-text-bump))" }}>Chargementâ€¦</div>
          </div>
        )}
        {!loading && prescriptions.length === 0 && (
          <div style={{ textAlign: "center", padding: "60px 0", color: "#94a3b8" }}>
            <Pill size={40} style={{ opacity: 0.2, marginBottom: 12 }} />
            <div style={{ fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 600, marginBottom: 6 }}>Aucune ordonnance</div>
            <div style={{ fontSize: "calc(13px + var(--app-text-bump))", marginBottom: 20 }}>CrÃ©ez la premiÃ¨re ordonnance pour ce patient.</div>
            <div style={{ display: "inline-flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
              <button onClick={() => { setNewMode("structured"); setView("new"); }}
                style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 20px", background: "#2563eb", color: "#fff", border: "none", borderRadius: 9, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
                <Plus size={14} /> Nouvelle ordonnance
              </button>
            </div>
          </div>
        )}
        {!loading && prescriptions.map(rx => {
          const items = rx.items || [];
          const isExp = expanded === rx.id;
          const dateStr = String(rx.created_at || "").slice(0, 16).replace("T", " ");
          const validated = rx.doctor_validated;
          return (
            <div key={rx.id} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, marginBottom: 10, overflow: "hidden", boxShadow: "0 1px 4px rgba(0,0,0,.04)" }}>
              {/* Row header */}
              <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", cursor: "pointer", userSelect: "none" }}
                onClick={() => setExpanded(isExp ? null : rx.id)}>
                <div style={{ width: 36, height: 36, borderRadius: 8, background: validated ? "#eff6ff" : "#f8fafc", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <Pill size={16} style={{ color: validated ? "#2563eb" : "#94a3b8" }} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>
                    Ordonnance du {dateStr}
                  </div>
                  <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b", marginTop: 2 }}>
                    {items.length} mÃ©dicament{items.length !== 1 ? "s" : ""}
                    {rx.ai_warnings && JSON.parse(rx.ai_warnings || "[]").length > 0 && (
                      <span style={{ marginLeft: 8, color: "#d97706", fontWeight: 600 }}>âš  alertes IA</span>
                    )}
                  </div>
                </div>
                <span style={{ fontSize: "calc(10.5px + var(--app-text-bump))", padding: "3px 10px", borderRadius: 12, fontWeight: 600, background: validated ? "#dbeafe" : "#f1f5f9", color: validated ? "#1d4ed8" : "#64748b" }}>
                  {validated ? "ValidÃ©e" : "Brouillon"}
                </span>
                <button onClick={e => { e.stopPropagation(); printPrescription(rx.id); }}
                  title="RÃ©imprimer"
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 12px", border: "1px solid #bfdbfe", borderRadius: 7, background: "#eff6ff", color: "#2563eb", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
                  <Printer size={13} /> RÃ©imprimer
                </button>
                <button onClick={e => { e.stopPropagation(); setEditingRx(rx); }}
                  title="Modifier"
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 12px", border: "1px solid #cbd5e1", borderRadius: 7, background: "#fff", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
                  <Pencil size={13} /> Modifier
                </button>
                <span style={{ color: "#94a3b8", fontSize: "calc(12px + var(--app-text-bump))" }}>{isExp ? "â–²" : "â–¼"}</span>
              </div>
              {/* Expanded items */}
              {isExp && (
                <div style={{ borderTop: "1px solid #f1f5f9", padding: "12px 16px 14px", background: "#fafbfc" }}>
                  {items.length === 0 && (
                    <p style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#94a3b8", margin: 0 }}>Aucun mÃ©dicament structurÃ© (ordonnance texte libre).</p>
                  )}
                  {items.map((it, idx) => (
                    <div key={it.id} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "8px 0", borderBottom: idx < items.length - 1 ? "1px solid #f1f5f9" : "none" }}>
                      <span style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, color: "#2563eb", minWidth: 20 }}>{idx + 1}.</span>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>
                          {it.medicine_name}{it.dosage ? ` ${it.dosage}` : ""}
                          {it.dci && <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", fontWeight: 400, marginLeft: 6 }}>({it.dci})</span>}
                        </div>
                        <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#475569", marginTop: 2 }}>
                          {[it.frequency, it.duration, it.quantity ? `QtÃ©: ${it.quantity}` : ""].filter(Boolean).join(" Â· ")}
                        </div>
                        {it.instructions && <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", marginTop: 1, fontStyle: "italic" }}>{it.instructions}</div>}
                      </div>
                    </div>
                  ))}
                  {/* Fallback: show raw lines if no structured items */}
                  {items.length === 0 && rx.lines && (() => {
                    try {
                      const lines = JSON.parse(rx.lines);
                      return Array.isArray(lines) && lines.length > 0 ? (
                        <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#475569", whiteSpace: "pre-wrap" }}>
                          {lines.map((l, i) => <div key={i} style={{ padding: "4px 0", borderBottom: "1px solid #f1f5f9" }}>{typeof l === "string" ? l : JSON.stringify(l)}</div>)}
                        </div>
                      ) : null;
                    } catch { return null; }
                  })()}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// =====================================================================
// BILANS HISTORY PANEL â€” sidebar tab wrapper
// =====================================================================
function bilanItemsFromRow(bilan = {}) {
  const items = Array.isArray(bilan.items) ? bilan.items : [];
  return items.map((item, index) => {
    const name = item.catalog_name || item.custom_name || "";
    return {
      local_id: `bilan-${item.id || index}`,
      id: item.id || null,
      catalog_id: item.catalog_id || null,
      original_name: name,
      name,
      result: item.result || "",
      result_date: String(item.result_date || "").replace(" ", "T").slice(0, 16),
      unit: item.unit || "",
      reference_range: item.reference_range || "",
      status: item.status || "pending",
    };
  });
}

function BilanEditPanel({ patient, bilan, onBack, onSaved }) {
  const [requestedDate, setRequestedDate] = useState(String(bilan?.requested_date || bilan?.created_at || "").replace(" ", "T").slice(0, 16));
  const [status, setStatus] = useState(bilan?.status || "requested");
  const [note, setNote] = useState(bilan?.doctor_note || "");
  const [items, setItems] = useState(() => bilanItemsFromRow(bilan));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  function updateItem(index, key, value) {
    setItems((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  }

  function addItem() {
    setItems((current) => [...current, {
      local_id: `bilan-new-${Date.now()}-${current.length}`,
      id: null,
      catalog_id: null,
      original_name: "",
      name: "",
      result: "",
      result_date: "",
      unit: "",
      reference_range: "",
      status: "pending",
    }]);
  }

  function removeItem(index) {
    setItems((current) => current.filter((_, itemIndex) => itemIndex !== index));
  }

  async function save(printAfter = false) {
    const cleanItems = items
      .map((item) => {
        const name = String(item.name || "").trim();
        const unchangedCatalogName = item.catalog_id && name === String(item.original_name || "").trim();
        return {
          id: item.id || null,
          catalog_id: unchangedCatalogName ? item.catalog_id : null,
          custom_name: name,
          result: item.result || "",
          result_date: item.result_date ? String(item.result_date).replace("T", " ") : "",
          unit: item.unit || "",
          reference_range: item.reference_range || "",
          status: item.status || "pending",
        };
      })
      .filter((item) => item.custom_name || item.catalog_id);
    if (!cleanItems.length) {
      setMsg("Ajoutez au moins un examen.");
      return;
    }
    setSaving(true);
    setMsg("");
    try {
      await api.updateBilan(bilan.id, {
        requested_date: requestedDate ? String(requestedDate).replace("T", " ") : null,
        doctor_note: note,
        status,
        items: cleanItems,
      });
      if (printAfter) await printBilan(bilan.id);
      await onSaved?.();
      onBack?.();
    } catch (error) {
      setMsg(error.message || "Sauvegarde impossible");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden", background: "#f8fafc" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
        <button onClick={onBack} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 14px", border: "1px solid #e2e8f0", borderRadius: 8, background: "#f8fafc", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
          <ChevronLeft size={14} /> Historique
        </button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Modifier bilan</div>
          <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b" }}>{[patient?.prenom, patient?.nom].filter(Boolean).join(" ")}</div>
        </div>
        {msg && <span style={{ color: msg.toLowerCase().includes("impossible") ? "#dc2626" : "#64748b", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600 }}>{msg}</span>}
        <button onClick={() => save(false)} disabled={saving} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", border: "none", borderRadius: 8, background: "#7c3aed", color: "#fff", fontWeight: 700, cursor: saving ? "wait" : "pointer" }}>
          <Save size={14} /> Enregistrer
        </button>
        <button onClick={() => save(true)} disabled={saving} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", border: "1px solid #ddd6fe", borderRadius: 8, background: "#f5f3ff", color: "#7c3aed", fontWeight: 700, cursor: saving ? "wait" : "pointer" }}>
          <Printer size={14} /> Enregistrer + imprimer
        </button>
      </div>
      <div style={{ flex: 1, overflow: "auto", padding: 18 }}>
        <div style={{ display: "grid", gridTemplateColumns: "180px 160px minmax(260px, 1fr) auto", gap: 10, alignItems: "end", marginBottom: 12 }}>
          <label style={{ display: "grid", gap: 4, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>
            Date
            <input type="datetime-local" value={requestedDate} onChange={(e) => setRequestedDate(e.target.value)} style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px", fontWeight: 500, textTransform: "none" }} />
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>
            Statut
            <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px", fontWeight: 500, textTransform: "none" }}>
              <option value="requested">Demande</option>
              <option value="done">Termine</option>
              <option value="cancelled">Annule</option>
            </select>
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase" }}>
            Note
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note specifique pour ce patient" style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px", fontWeight: 500, textTransform: "none" }} />
          </label>
          <button onClick={addItem} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 13px", border: "1px solid #ddd6fe", borderRadius: 8, background: "#fff", color: "#7c3aed", fontWeight: 700, cursor: "pointer" }}>
            <Plus size={14} /> Examen
          </button>
        </div>
        {items.map((item, index) => (
          <div key={item.local_id || index} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, padding: 12, marginBottom: 10, boxShadow: "0 1px 4px rgba(15,23,42,.04)" }}>
            <div style={{ display: "grid", gridTemplateColumns: "26px minmax(220px, 1.3fr) 110px 120px 1fr 120px auto", gap: 8, alignItems: "center" }}>
              <strong style={{ color: "#7c3aed", fontSize: "calc(12px + var(--app-text-bump))" }}>{index + 1}.</strong>
              <input value={item.name} onChange={(e) => updateItem(index, "name", e.target.value)} placeholder="Nom de l'examen" style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px", fontSize: "calc(13px + var(--app-text-bump))" }} />
              <select value={item.status} onChange={(e) => updateItem(index, "status", e.target.value)} style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 8px" }}>
                <option value="pending">En attente</option>
                <option value="done">Fait</option>
                <option value="abnormal">Anormal</option>
              </select>
              <input value={item.result} onChange={(e) => updateItem(index, "result", e.target.value)} placeholder="Resultat" style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px" }} />
              <input value={item.reference_range} onChange={(e) => updateItem(index, "reference_range", e.target.value)} placeholder="Reference / detail manuel" style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px" }} />
              <input value={item.unit} onChange={(e) => updateItem(index, "unit", e.target.value)} placeholder="Unite" style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "9px 10px" }} />
              <button onClick={() => removeItem(index)} style={{ display: "inline-flex", alignItems: "center", padding: "8px 9px", border: "1px solid #fecaca", borderRadius: 8, background: "#fff", color: "#dc2626", cursor: "pointer" }}>
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
        {!items.length && (
          <div style={{ textAlign: "center", padding: 40, color: "#94a3b8", background: "#fff", border: "1px dashed #cbd5e1", borderRadius: 10 }}>
            Aucun examen. Ajoutez une ligne pour ce bilan.
          </div>
        )}
      </div>
    </div>
  );
}

function BilansHistoryPanel({ patient }) {
  const [bilans, setBilans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);
  const [view, setView] = useState("history"); // "history" | "new" | "manual"
  const [editingBilan, setEditingBilan] = useState(null);

  const catColors = { Biologie: "#1d4ed8", Radiologie: "#7c3aed", Imagerie: "#7c3aed", Autre: "#059669" };

  function reload() {
    if (!patient?.id) return;
    setLoading(true);
    api.patientBilans(patient.id)
      .then(d => setBilans(d.rows || []))
      .catch(() => setBilans([]))
      .finally(() => setLoading(false));
  }

  useEffect(() => { reload(); }, [patient?.id]);

  async function handleDelete(bilanId, e) {
    e.stopPropagation();
    if (!window.confirm("Supprimer ce bilan ?")) return;
    await api.deleteBilan(bilanId);
    setBilans(prev => prev.filter(b => b.id !== bilanId));
  }

  if (editingBilan) {
    return (
      <BilanEditPanel
        patient={patient}
        bilan={editingBilan}
        onBack={() => setEditingBilan(null)}
        onSaved={reload}
      />
    );
  }

  if (view === "new") {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
          <button onClick={() => { reload(); setView("history"); }}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 14px", border: "1px solid #e2e8f0", borderRadius: 8, background: "#f8fafc", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
            â† Historique
          </button>
          <span style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Nouveau bilan</span>
        </div>
        <div style={{ flex: 1, overflow: "hidden" }}>
          <BilanPanel patient={patient} />
        </div>
      </div>
    );
  }

  if (view === "manual") {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
          <button onClick={() => { reload(); setView("history"); }}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 14px", border: "1px solid #e2e8f0", borderRadius: 8, background: "#f8fafc", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
            <ChevronLeft size={14} /> Historique
          </button>
          <span style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Bilan manuel modifiable</span>
        </div>
        <div style={{ flex: 1, overflow: "hidden" }}>
          <DocumentTemplatesPanel patient={patient} defaultCategory="bilan" allowedCategories={["bilan"]} />
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden", background: "#f8fafc" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 20px", background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: "#f5f3ff", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <FlaskConical size={17} style={{ color: "#7c3aed" }} />
          </div>
          <div>
            <div style={{ fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Bilans</div>
            <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b" }}>{bilans.length} bilan{bilans.length !== 1 ? "s" : ""} enregistrÃ©{bilans.length !== 1 ? "s" : ""}</div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button onClick={() => setView("manual")}
            style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 16px", background: "#fff", color: "#7c3aed", border: "1px solid #ddd6fe", borderRadius: 9, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
            <Pencil size={14} /> Document manuel
          </button>
          <button onClick={() => setView("new")}
            style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 18px", background: "#7c3aed", color: "#fff", border: "none", borderRadius: 9, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", boxShadow: "0 2px 8px rgba(124,58,237,.25)" }}>
            <Plus size={14} /> Bilan structure
          </button>
        </div>
      </div>

      {/* List */}
      <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px" }}>
        {loading && (
          <div style={{ textAlign: "center", padding: "60px 0", color: "#94a3b8" }}>
            <Loader2 size={28} style={{ animation: "spin 1s linear infinite", opacity: 0.4 }} />
            <div style={{ marginTop: 10, fontSize: "calc(13px + var(--app-text-bump))" }}>Chargementâ€¦</div>
          </div>
        )}
        {!loading && bilans.length === 0 && (
          <div style={{ textAlign: "center", padding: "60px 0", color: "#94a3b8" }}>
            <FlaskConical size={40} style={{ opacity: 0.2, marginBottom: 12 }} />
            <div style={{ fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 600, marginBottom: 6 }}>Aucun bilan</div>
            <div style={{ fontSize: "calc(13px + var(--app-text-bump))", marginBottom: 20 }}>CrÃ©ez le premier bilan pour ce patient.</div>
            <div style={{ display: "inline-flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
              <button onClick={() => setView("manual")}
                style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 18px", background: "#fff", color: "#7c3aed", border: "1px solid #ddd6fe", borderRadius: 9, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
                <Pencil size={14} /> Document manuel
              </button>
              <button onClick={() => setView("new")}
                style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 20px", background: "#7c3aed", color: "#fff", border: "none", borderRadius: 9, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
                <Plus size={14} /> Bilan structure
              </button>
            </div>
          </div>
        )}
        {!loading && bilans.map(b => {
          const isExp = expanded === b.id;
          const dateStr = String(b.requested_date || b.created_at || "").slice(0, 16).replace("T", " ");
          const items = b.items || [];
          return (
            <div key={b.id} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, marginBottom: 10, overflow: "hidden", boxShadow: "0 1px 4px rgba(0,0,0,.04)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", cursor: "pointer", userSelect: "none" }}
                onClick={() => setExpanded(isExp ? null : b.id)}>
                <div style={{ width: 36, height: 36, borderRadius: 8, background: "#f5f3ff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <FlaskConical size={16} style={{ color: "#7c3aed" }} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Bilan du {dateStr}</div>
                  <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b", marginTop: 2 }}>{items.length} examen{items.length !== 1 ? "s" : ""}</div>
                </div>
                <span style={{ fontSize: "calc(10.5px + var(--app-text-bump))", padding: "3px 10px", borderRadius: 12, fontWeight: 600,
                  background: b.status === "done" ? "#d1fae5" : b.status === "cancelled" ? "#fee2e2" : "#eff6ff",
                  color: b.status === "done" ? "#059669" : b.status === "cancelled" ? "#dc2626" : "#2563eb" }}>
                  {b.status === "done" ? "TerminÃ©" : b.status === "cancelled" ? "AnnulÃ©" : "DemandÃ©"}
                </span>
                <button onClick={e => { e.stopPropagation(); printBilan(b.id); }}
                  title="RÃ©imprimer"
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 12px", border: "1px solid #ddd6fe", borderRadius: 7, background: "#f5f3ff", color: "#7c3aed", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
                  <Printer size={13} /> RÃ©imprimer
                </button>
                <button onClick={e => { e.stopPropagation(); setEditingBilan(b); }}
                  title="Modifier"
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 12px", border: "1px solid #cbd5e1", borderRadius: 7, background: "#fff", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
                  <Pencil size={13} /> Modifier
                </button>
                <button onClick={e => handleDelete(b.id, e)}
                  title="Supprimer"
                  style={{ display: "inline-flex", alignItems: "center", padding: "6px 8px", border: "1px solid #fecaca", borderRadius: 7, background: "#fff", color: "#dc2626", cursor: "pointer" }}>
                  <Trash2 size={13} />
                </button>
                <span style={{ color: "#94a3b8", fontSize: "calc(12px + var(--app-text-bump))" }}>{isExp ? "â–²" : "â–¼"}</span>
              </div>
              {isExp && (
                <div style={{ borderTop: "1px solid #f1f5f9", padding: "12px 16px 14px", background: "#fafbfc" }}>
                  {b.doctor_note && (
                    <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b", marginBottom: 10, padding: "6px 10px", background: "#f8fafc", borderRadius: 6, borderLeft: "3px solid #7c3aed" }}>
                      Note : {b.doctor_note}
                    </div>
                  )}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {items.map(it => (
                      <span key={it.id} style={{ fontSize: "calc(12px + var(--app-text-bump))", padding: "4px 12px", borderRadius: 12,
                        background: (catColors[it.category] || "#64748b") + "18",
                        border: `1px solid ${(catColors[it.category] || "#64748b") + "40"}`,
                        color: catColors[it.category] || "#475569", fontWeight: 500 }}>
                        {it.catalog_name || it.custom_name}
                        {it.status === "done" && <span style={{ marginLeft: 4, color: "#059669" }}>âœ“</span>}
                        {it.status === "abnormal" && <span style={{ marginLeft: 4, color: "#dc2626" }}>âš </span>}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// =====================================================================
// COURRIERS HISTORY PANEL â€” sidebar tab wrapper
// =====================================================================
function editableDocumentSrcDoc(htmlValue) {
  const editStyle = `<style id="ms-edit-style">
    body[contenteditable="true"]{outline:0}
    body[contenteditable="true"]:focus{outline:2px solid #f59e0b;outline-offset:-2px}
    body{min-height:100vh}
  </style>`;
  const value = String(htmlValue || "<p></p>").trim();
  const complete = /^\s*(?:<!doctype|<html\b|<head\b)/i.test(value);
  if (complete && /<body\b/i.test(value)) {
    let out = value.replace(/<body([^>]*)>/i, (_match, attrs = "") => {
      const cleanAttrs = String(attrs).replace(/\scontenteditable=(?:"[^"]*"|'[^']*'|\S+)/i, "").replace(/\sspellcheck=(?:"[^"]*"|'[^']*'|\S+)/i, "");
      return `<body${cleanAttrs} contenteditable="true" spellcheck="false">`;
    });
    if (/<\/head>/i.test(out)) {
      out = out.replace(/<\/head>/i, `${editStyle}</head>`);
    } else {
      out = out.replace(/<html([^>]*)>/i, `<html$1><head>${editStyle}</head>`);
    }
    return out;
  }
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">${editStyle}<style>
    body{margin:0;background:#eef4fb;font-family:Arial,Helvetica,sans-serif;color:#0f172a}
    .editable-sheet{width:min(148mm,calc(100% - 32px));min-height:210mm;margin:18px auto;background:#fff;box-shadow:0 18px 40px rgba(15,23,42,.12);box-sizing:border-box;padding:10mm;line-height:1.55}
    @media print{body{background:#fff}.editable-sheet{width:auto;min-height:0;margin:0;box-shadow:none}}
  </style></head><body contenteditable="true" spellcheck="false"><div class="editable-sheet">${value}</div></body></html>`;
}

function readEditableDocumentHtml(iframeRef) {
  const frameDoc = iframeRef.current?.contentDocument;
  if (!frameDoc?.documentElement) return "";
  const clone = frameDoc.documentElement.cloneNode(true);
  clone.querySelector("#ms-edit-style")?.remove();
  clone.querySelectorAll("[contenteditable]").forEach((node) => {
    node.removeAttribute("contenteditable");
    node.removeAttribute("spellcheck");
  });
  return `<!doctype html>\n${clone.outerHTML}`;
}

function GeneratedDocumentEditPanel({ patient, doc, onBack, onSaved }) {
  const iframeRef = useRef(null);
  const [title, setTitle] = useState(doc?.title || "Document");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const srcDoc = useMemo(() => editableDocumentSrcDoc(doc?.rendered_text || doc?.body_html || "<p></p>"), [doc?.id]);

  async function save(printAfter = false) {
    const editedHtml = readEditableDocumentHtml(iframeRef);
    if (!editedHtml.trim()) {
      setMsg("Document vide.");
      return;
    }
    setSaving(true);
    setMsg("");
    try {
      await api.updateGeneratedDocument(doc.id, {
        title,
        body_html: editedHtml,
        rendered_text: editedHtml,
      });
      if (printAfter) await printGeneratedDocument(doc.id, "A5");
      await onSaved?.();
      onBack?.();
    } catch (error) {
      setMsg(error.message || "Sauvegarde impossible");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden", background: "#f8fafc" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
        <button onClick={onBack} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 14px", border: "1px solid #e2e8f0", borderRadius: 8, background: "#f8fafc", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
          <ChevronLeft size={14} /> Historique
        </button>
        <div style={{ flex: 1, display: "grid", gap: 3 }}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} style={{ border: "1px solid #fed7aa", borderRadius: 8, padding: "8px 10px", fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }} />
          <span style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b" }}>{[patient?.prenom, patient?.nom].filter(Boolean).join(" ")}</span>
        </div>
        {msg && <span style={{ color: msg.toLowerCase().includes("impossible") ? "#dc2626" : "#64748b", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600 }}>{msg}</span>}
        <button onClick={() => save(false)} disabled={saving} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", border: "none", borderRadius: 8, background: "#d97706", color: "#fff", fontWeight: 700, cursor: saving ? "wait" : "pointer" }}>
          <Save size={14} /> Enregistrer
        </button>
        <button onClick={() => save(true)} disabled={saving} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", border: "1px solid #fde68a", borderRadius: 8, background: "#fffbeb", color: "#d97706", fontWeight: 700, cursor: saving ? "wait" : "pointer" }}>
          <Printer size={14} /> Enregistrer + imprimer
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0, padding: 14, overflow: "hidden" }}>
        <iframe
          ref={iframeRef}
          title="Document modifiable"
          srcDoc={srcDoc}
          style={{ width: "100%", height: "100%", border: "1px solid #fed7aa", borderRadius: 10, background: "#fff", boxShadow: "0 1px 5px rgba(15,23,42,.08)" }}
        />
      </div>
    </div>
  );
}

function CourriersHistoryPanel({ patient }) {
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState("history"); // "history" | "new"
  const [editingDoc, setEditingDoc] = useState(null);

  const CAT_CFG = {
    ordonnance: { color: "#3b82f6", bg: "#eff6ff", label: "Ordonnance" },
    bilan:      { color: "#8b5cf6", bg: "#f5f3ff", label: "Bilan" },
    certificat: { color: "#22c55e", bg: "#f0fdf4", label: "Certificat" },
    courrier:   { color: "#f59e0b", bg: "#fffbeb", label: "Courrier" },
    rapport:    { color: "#ec4899", bg: "#fdf2f8", label: "Compte rendu" },
    general:    { color: "#64748b", bg: "#f8fafc", label: "GÃ©nÃ©ral" },
  };

  function reload() {
    if (!patient?.id) return;
    setLoading(true);
    api.patientGeneratedDocuments(patient.id)
      .then(d => setDocs(d.rows || []))
      .catch(() => setDocs([]))
      .finally(() => setLoading(false));
  }

  useEffect(() => { reload(); }, [patient?.id]);

  if (editingDoc) {
    return (
      <GeneratedDocumentEditPanel
        patient={patient}
        doc={editingDoc}
        onBack={() => setEditingDoc(null)}
        onSaved={reload}
      />
    );
  }

  if (view === "new") {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
          <button onClick={() => { reload(); setView("history"); }}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 14px", border: "1px solid #e2e8f0", borderRadius: 8, background: "#f8fafc", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
            â† Historique
          </button>
          <span style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Nouveau courrier / document</span>
        </div>
        <div style={{ flex: 1, overflow: "hidden" }}>
          <DocumentTemplatesPanel patient={patient} defaultCategory="courrier" allowedCategories={["certificat", "rapport", "courrier", "general"]} />
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden", background: "#f8fafc" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 20px", background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: "#fffbeb", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Send size={17} style={{ color: "#d97706" }} />
          </div>
          <div>
            <div style={{ fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Courriers & Documents</div>
            <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b" }}>{docs.length} document{docs.length !== 1 ? "s" : ""} gÃ©nÃ©rÃ©{docs.length !== 1 ? "s" : ""}</div>
          </div>
        </div>
        <button onClick={() => setView("new")}
          style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 18px", background: "#d97706", color: "#fff", border: "none", borderRadius: 9, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", boxShadow: "0 2px 8px rgba(217,119,6,.25)" }}>
          <Plus size={14} /> Nouveau document
        </button>
      </div>

      {/* List */}
      <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px" }}>
        {loading && (
          <div style={{ textAlign: "center", padding: "60px 0", color: "#94a3b8" }}>
            <Loader2 size={28} style={{ animation: "spin 1s linear infinite", opacity: 0.4 }} />
            <div style={{ marginTop: 10, fontSize: "calc(13px + var(--app-text-bump))" }}>Chargementâ€¦</div>
          </div>
        )}
        {!loading && docs.length === 0 && (
          <div style={{ textAlign: "center", padding: "60px 0", color: "#94a3b8" }}>
            <Send size={40} style={{ opacity: 0.2, marginBottom: 12 }} />
            <div style={{ fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 600, marginBottom: 6 }}>Aucun document</div>
            <div style={{ fontSize: "calc(13px + var(--app-text-bump))", marginBottom: 20 }}>CrÃ©ez le premier courrier ou document pour ce patient.</div>
            <button onClick={() => setView("new")}
              style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "10px 20px", background: "#d97706", color: "#fff", border: "none", borderRadius: 9, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
              <Plus size={14} /> Nouveau document
            </button>
          </div>
        )}
        {!loading && docs.map(doc => {
          const cat = doc.category || "general";
          const cfg = CAT_CFG[cat] || CAT_CFG.general;
          const dateStr = String(doc.created_at || "").slice(0, 16).replace("T", " ");
          return (
            <div key={doc.id} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, marginBottom: 10, overflow: "hidden", boxShadow: "0 1px 4px rgba(0,0,0,.04)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px" }}>
                <div style={{ width: 36, height: 36, borderRadius: 8, background: cfg.bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <FileText size={16} style={{ color: cfg.color }} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {doc.title || "Document"}
                  </div>
                  <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b", marginTop: 2, display: "flex", alignItems: "center", gap: 8 }}>
                    <span>{dateStr}</span>
                    {cat !== "general" && (
                      <span style={{ padding: "1px 8px", borderRadius: 10, fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 600, background: cfg.bg, color: cfg.color }}>
                        {cfg.label}
                      </span>
                    )}
                  </div>
                </div>
                <button onClick={() => printGeneratedDocument(doc.id, "A5")}
                  title="RÃ©imprimer"
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 12px", border: "1px solid #fde68a", borderRadius: 7, background: "#fffbeb", color: "#d97706", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
                  <Printer size={13} /> RÃ©imprimer
                </button>
                <button onClick={() => setEditingDoc(doc)}
                  title="Modifier"
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 12px", border: "1px solid #cbd5e1", borderRadius: 7, background: "#fff", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
                  <Pencil size={13} /> Modifier
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PrescriptionPaperPanel({ patient }) {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [safetyAlerts, setSafetyAlerts] = useState([]);
  const [aiSafetyVerdicts, setAiSafetyVerdicts] = useState([]);
  const [safetyChecking, setSafetyChecking] = useState(false);
  const [safetyError, setSafetyError] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [docHeader, setDocHeader] = useState(() => {
    try { return JSON.parse(localStorage.getItem("ms_clinic_header") || "{}"); } catch { return {}; }
  });
  const safetyItemsKey = items.map((item) => `${item.is_free_text ? "free" : "med"}:${item.medicine_name || ""}:${item.dosage || ""}:${item.frequency || ""}`).join("|");

  useEffect(() => {
    api.prescriptionTemplates().then((d) => setTemplates(d.rows || [])).catch(() => {});
    api.doctorProfile().then(prof => {
      if (!prof) return;
      setDocHeader(prev => {
        const merged = {
          doctor_name: prev.doctor_name || prof.doctor_name || prof.name || "",
          specialty: prev.specialty || prof.specialty || prof.doctor_specialty || "",
          order_number: prev.order_number || prof.order_number || "",
          phone: prev.phone || prof.phone || "",
          email: prev.email || prof.email || "",
          address: prev.address || prof.address || "",
          city: prev.city || prof.clinic_city || "",
          logo: prof.logo_b64 ?? prev.logo ?? "",
          clinic_name: prev.clinic_name || prof.clinic_name || "",
        };
        localStorage.setItem("ms_clinic_header", JSON.stringify(merged));
        return merged;
      });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (search.length < 2) { setSearchResults([]); return; }
    const t = setTimeout(() => api.searchMedicines(search, 40).then((d) => setSearchResults(d.rows || [])).catch(() => setSearchResults([])), 220);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!patient?.id) { setSafetyAlerts([]); setAiSafetyVerdicts([]); setSafetyError(""); return; }
    const names = safetyMedicationTexts(items);
    if (!names.length) { setSafetyAlerts([]); setAiSafetyVerdicts([]); setSafetyError(""); return; }
    setSafetyChecking(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.safetyCheck({ patient_id: patient.id, medications: names });
        setSafetyAlerts(res.warnings || []);
        setAiSafetyVerdicts(res.ai_verdicts || []);
        setSafetyError(safetyAiErrorMessage(res.ai));
      } catch (e) {
        setSafetyAlerts([]);
        setAiSafetyVerdicts([]);
        setSafetyError(`Analyse IA indisponible: ${e.message || "erreur inconnue"}`);
      } finally {
        setSafetyChecking(false);
      }
    }, 650);
    return () => clearTimeout(timer);
  }, [safetyItemsKey, patient?.id]);

  function blankPrescriptionItem(isFreeText = false) {
    return {
      medicine_id: null,
      medicine_name: "",
      dci: "",
      dosage: "",
      frequency: "",
      duration: "",
      instructions: "",
      quantity: "",
      renewable: false,
      is_free_text: isFreeText,
    };
  }

  function cleanPrescriptionItems(source = items) {
    return source
      .map((item) => {
        const isFreeText = Boolean(item.is_free_text);
        return {
          medicine_id: isFreeText ? null : (item.medicine_id ? Number(item.medicine_id) : null),
          medicine_name: String(item.medicine_name || "").trim(),
          dci: isFreeText ? "" : (item.dci || ""),
          dosage: isFreeText ? "" : (item.dosage || ""),
          frequency: isFreeText ? "" : (item.frequency || ""),
          duration: isFreeText ? "" : (item.duration || ""),
          instructions: isFreeText ? "" : (item.instructions || ""),
          quantity: isFreeText ? "" : (item.quantity || ""),
          renewable: isFreeText ? false : Boolean(item.renewable),
          is_free_text: isFreeText,
        };
      })
      .filter((item) => item.medicine_name);
  }

  function safetyMedicationTexts(source = items) {
    return cleanPrescriptionItems(source)
      .flatMap((item) => {
        const text = String(item.medicine_name || "").trim();
        if (!text) return [];
        if (item.is_free_text) {
          return text
            .split(/\n+|;+/)
            .map((line) => line.trim())
            .filter(Boolean);
        }
        return [[item.medicine_name, item.dosage].filter(Boolean).join(" ").trim()];
      })
      .filter(Boolean);
  }

  function addMedicine(med) {
    setItems(prev => [...prev, {
      medicine_id: med.id || null,
      medicine_name: med.brand_name || med.name || med.dci || "",
      dci: med.dci || "",
      dosage: med.dosage_strength || "",
      frequency: med.default_posology || med.posologie || "",
      duration: "",
      instructions: "",
      quantity: "",
      renewable: false,
      is_free_text: false,
    }]);
    setSearch("");
    setSearchResults([]);
  }

  function addStructuredLine() {
    setItems(prev => [...prev, blankPrescriptionItem(false)]);
  }

  function addManualLine() {
    setItems(prev => [...prev, blankPrescriptionItem(true)]);
  }

  function updateItem(idx, key, val) {
    setItems((current) => current.map((item, i) => i === idx ? { ...item, [key]: val } : item));
  }

  function removeItem(idx) {
    setItems((current) => current.filter((_, i) => i !== idx));
  }

  function loadTemplate(tmpl) {
    const next = (tmpl.items || []).map((it) => ({
      medicine_id: it.medicine_id || null,
      medicine_name: it.medicine_name || "",
      dci: it.dci || "",
      dosage: it.dosage || "",
      frequency: it.frequency || "",
      duration: it.duration || "",
      instructions: it.instructions || "",
      quantity: it.quantity || "",
      renewable: Boolean(it.renewable),
      is_free_text: Boolean(it.is_free_text),
    }));
    setItems(next);
  }

  async function submit(validated = true) {
    const printableItems = cleanPrescriptionItems();
    if (!patient?.id || !printableItems.length) return null;
    const danger = combinedSafetyAlerts.filter(a => a.level === "danger");
    if (validated && danger.length > 0) {
      const text = "âš  DANGER DÃ‰TECTÃ‰:\n\n" + danger.map(d => "â€¢ " + d.message).join("\n") + "\n\nValider malgrÃ© ces alertes ?";
      if (!window.confirm(text)) return null;
    }
    setSaving(true);
    setMsg("");
    try {
      const result = await api.createPrescriptionWorkflow({ patient_id: patient.id, items: printableItems, doctor_validated: validated });
      setMsg(validated ? "Ordonnance enregistrÃ©e âœ“" : "Brouillon enregistrÃ© âœ“");
      return result.id || null;
    } catch (e) {
      setMsg("Erreur: " + e.message);
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function printCurrentEditor() {
    if (!cleanPrescriptionItems().length) return;
    const id = await submit(false);
    if (id) {
      printPrescription(id);
    }
  }

  const aiAlerts = aiSafetyVerdicts.map(alertFromAiVerdict).filter(Boolean);
  const combinedSafetyAlerts = [...safetyAlerts, ...aiAlerts];
  const danger = combinedSafetyAlerts.filter(a => a.level === "danger");
  const warningCount = combinedSafetyAlerts.filter(a => a.level === "warning").length;
  const visibleSafetyAlerts = combinedSafetyAlerts.filter(a => a.level !== "ok" && a.level !== "info");
  const safetyTone = danger.length ? "danger" : warningCount ? "warning" : "ok";
  const fmtDate = new Date().toLocaleDateString("fr-DZ");
  const printableItems = cleanPrescriptionItems();
  const monitoredLineCount = safetyMedicationTexts(printableItems).length;

  return (
    <div className="rx-paper-layout">
      <aside className="rx-paper-sidebar">
        <div className="bilan-sidebar__title"><Pill size={15} /> Ordonnance {printableItems.length > 0 && <span className="bilan-count-badge">{printableItems.length}</span>}</div>
        <div className="bilan-search">
          <Search size={13} style={{ color: "#94a3b8", flexShrink: 0 }} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher un mÃ©dicamentâ€¦" />
        </div>
        <div className="rx-paper-search-results">
          {searchResults.map(med => (
            <button key={med.id} className="rx-paper-med-item" onClick={() => addMedicine(med)}>
              <strong>{med.brand_name || med.name || med.dci}</strong>
              <span>{[med.dci, med.dosage_strength, med.form].filter(Boolean).join(" Â· ")}</span>
            </button>
          ))}
          {search.length >= 2 && !searchResults.length && <p className="bilan-empty">Aucun mÃ©dicament trouvÃ©.</p>}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <button onClick={addStructuredLine} className="bilan-submit-btn" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
            <Plus size={13} /> Medicament
          </button>
          <button onClick={addManualLine} className="bilan-submit-btn" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, background: "#0f766e" }}>
            <Edit3 size={13} /> Texte libre
          </button>
        </div>
        {templates.length > 0 && (
          <div className="rx-paper-template-box">
            <div className="rx-paper-side-label">ModÃ¨les</div>
            {templates.map(t => (
              <button key={t.id} onClick={() => loadTemplate(t)} className="rx-paper-template-btn">{t.name}</button>
            ))}
          </div>
        )}
        {items.length > 0 && (
          <div className="rx-paper-template-box">
            <div className="rx-paper-side-label">Edition directe</div>
            {items.map((item, idx) => {
              const isFreeText = Boolean(item.is_free_text);
              const verdict = verdictForMedication(aiSafetyVerdicts, item.medicine_name);
              const tone = medicationSafetyTone(verdict?.level);
              return (
              <div key={idx} className="rx-paper-med-edit">
                <div className="rx-paper-med-edit__head">
                  <div style={{ minWidth: 0 }}>
                    <strong>{idx + 1}. {isFreeText ? "Texte libre" : (item.medicine_name || "Medicament")}</strong>
                    <label className="rx-paper-med-edit__mode">
                      <input type="checkbox" checked={isFreeText} onChange={e => updateItem(idx, "is_free_text", e.target.checked)} />
                      Texte libre
                    </label>
                  </div>
                  <button type="button" onClick={() => removeItem(idx)}><X size={12} /></button>
                </div>
                {isFreeText ? (
                  <textarea value={item.medicine_name || ""} onChange={e => updateItem(idx, "medicine_name", e.target.value)} placeholder="Texte libre a imprimer sur l'ordonnance" />
                ) : (
                  <>
                    <input value={item.medicine_name || ""} onChange={e => updateItem(idx, "medicine_name", e.target.value)} placeholder="Medicament" />
                    <input value={item.dosage || ""} onChange={e => updateItem(idx, "dosage", e.target.value)} placeholder="Dosage" />
                    <input value={item.frequency || ""} onChange={e => updateItem(idx, "frequency", e.target.value)} placeholder="Posologie" />
                    <div className="rx-paper-med-edit__grid">
                      <input value={item.duration || ""} onChange={e => updateItem(idx, "duration", e.target.value)} placeholder="Duree" />
                      <input value={item.quantity || ""} onChange={e => updateItem(idx, "quantity", e.target.value)} placeholder="Qte" />
                    </div>
                    <input value={item.instructions || ""} onChange={e => updateItem(idx, "instructions", e.target.value)} placeholder="Instructions" />
                  </>
                )}
                {verdict && (
                  <div style={{
                    marginTop: 6,
                    padding: "7px 9px",
                    borderRadius: 8,
                    border: `1px solid ${tone.border}`,
                    background: tone.bg,
                    color: tone.color,
                    fontSize: "calc(11px + var(--app-text-bump))",
                    lineHeight: 1.35,
                    display: "flex",
                    gap: 6,
                    alignItems: "flex-start",
                  }}>
                    {normalizeMedicationSafetyLevel(verdict.level) === "ok"
                      ? <CheckCircle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                      : <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />}
                    <span><strong>IA {tone.label}:</strong> {verdict.remark || "A verifier cliniquement."}</span>
                  </div>
                )}
              </div>
              );
            })}
          </div>
        )}
        {msg && <div className={`bilan-msg${msg.startsWith("Erreur") ? " is-error" : ""}`}>{msg}</div>}
      </aside>

      <main className="bilan-editor-main">
        <div className="bilan-toolbar">
          <button className="bilan-print-btn" onClick={() => submit(false)} disabled={saving || !printableItems.length}><Save size={13} /> Brouillon</button>
          <button className="bilan-print-btn" onClick={printCurrentEditor} disabled={!printableItems.length}><Printer size={13} /> Imprimer A5</button>
          <button className="bilan-print-btn" onClick={() => setItems([])} disabled={!items.length} style={{ marginLeft: "auto", background: "#dc2626" }}><Trash2 size={13} /> Vider</button>
        </div>
        <TemplateRenderPreview patient={patient} category="ordonnance" prescriptionItems={printableItems} />
        {false && <div className="bilan-a4-wrap">
          <div className="bilan-a5-page rx-paper-page">
            {/* â”€â”€ Header â”€â”€ */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, padding: "10px 14px 6px", fontFamily: "'Times New Roman', serif", color: "#000" }}>
              {/* Left: doctor info */}
              <div style={{ display: "flex", flexDirection: "column", gap: 1, flex: 1 }}>
                <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700 }}>Dr.{docHeader.doctor_name ? docHeader.doctor_name.replace(/^Dr\.?\s*/i, "") : ""}.</div>
                <div style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, textTransform: "uppercase" }}>{docHeader.specialty || ""}</div>
                {docHeader.order_number && <div style={{ fontSize: "calc(10px + var(--app-text-bump))" }}>NÂ° d'ordre des mÃ©decins : {docHeader.order_number}</div>}
              </div>
              {/* Center: logo */}
              {docHeader.logo && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minWidth: 60 }}>
                  <img src={docHeader.logo} alt="logo" style={{ maxHeight: 44, maxWidth: 52, objectFit: "contain" }} />
                </div>
              )}
              {/* Right: patient info */}
              <div style={{ display: "flex", flexDirection: "column", gap: 1, textAlign: "right", fontSize: "calc(11px + var(--app-text-bump))", flex: 1 }}>
                <div><strong>Date :</strong> {fmtDate}</div>
                {patient?.nom && <div><strong>Nom :</strong> {String(patient.nom).toUpperCase()}</div>}
                {patient?.prenom && <div><strong>PrÃ©nom :</strong> {patient.prenom}</div>}
                {patient?.age != null && <div><strong>Age :</strong> {patient.age} ans</div>}
              </div>
            </div>
            {/* â”€â”€ Separator â”€â”€ */}
            <div style={{ borderTop: "2px solid #000", margin: "0 14px 8px" }} />
            {/* â”€â”€ Title â”€â”€ */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", margin: "4px 14px 10px" }}>
              <div style={{ fontSize: "calc(16px + var(--app-text-bump))", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", padding: "5px 28px", border: "2px solid #000", fontFamily: "'Times New Roman', serif" }}>Ordonnance mÃ©dicale</div>
            </div>

            {/* â”€â”€ Body â”€â”€ */}
            <div className="rx-paper-body" style={{ position: "relative", zIndex: 1 }}>
              {items.length === 0 && <div className="rx-paper-empty">SÃ©lectionnez un mÃ©dicament Ã  gauche pour l'ajouter ici.</div>}
              {items.map((item, idx) => (
                <div key={idx} className="rx-paper-line">
                  <div className="rx-paper-line__number">{idx + 1}</div>
                  <div className="rx-paper-line__fields">
                    <input className="rx-paper-med-name" value={item.medicine_name || ""} onChange={e => updateItem(idx, "medicine_name", e.target.value)} placeholder="MÃ©dicament" />
                    <input value={item.dosage || ""} onChange={e => updateItem(idx, "dosage", e.target.value)} placeholder="Dosage" />
                    <input value={item.frequency || ""} onChange={e => updateItem(idx, "frequency", e.target.value)} placeholder="Posologie" />
                    <input value={item.duration || ""} onChange={e => updateItem(idx, "duration", e.target.value)} placeholder="DurÃ©e" />
                    <input value={item.quantity || ""} onChange={e => updateItem(idx, "quantity", e.target.value)} placeholder="QtÃ©" />
                    <input className="rx-paper-instructions" value={item.instructions || ""} onChange={e => updateItem(idx, "instructions", e.target.value)} placeholder="Instructions" />
                  </div>
                  <button className="rx-paper-line__remove" onClick={() => removeItem(idx)}><X size={13} /></button>
                </div>
              ))}
            </div>

            {/* â”€â”€ Signature â”€â”€ */}
            <DocSignatureBlock />

            {/* â”€â”€ Footer â”€â”€ */}
            <div style={{ position: "relative", zIndex: 1, marginTop: 12, borderTop: "1.5px solid #0f5e9c", paddingTop: 8, textAlign: "center" }}>
              <div style={{ fontSize: "calc(10.5px + var(--app-text-bump))", fontStyle: "italic", color: "#0f5e9c", fontWeight: 600, marginBottom: 4, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                <span style={{ display: "inline-block", width: 30, height: 1, background: "#0f5e9c" }} />
                Votre santÃ©, notre prioritÃ©
                <span style={{ display: "inline-block", width: 30, height: 1, background: "#0f5e9c" }} />
              </div>
              <div style={{ fontSize: "calc(9px + var(--app-text-bump))", color: "#64748b", display: "flex", alignItems: "center", justifyContent: "center", gap: 12 }}>
                {docHeader.phone && <span>TÃ©l. {docHeader.phone}</span>}
                {docHeader.address && <span>{docHeader.address}</span>}
              </div>
            </div>
          </div>
        </div>}
      </main>

      <aside className={`rx-paper-alerts is-${safetyTone}`}>
        <div className="rx-paper-alerts__head">
          <div className="rx-paper-alerts__icon">
            {safetyChecking ? <Loader2 size={16} className="spin" /> : safetyTone === "ok" ? <ShieldCheck size={16} /> : <AlertTriangle size={16} />}
          </div>
          <div>
            <strong>Alertes IA</strong>
            <span>{monitoredLineCount ? `${monitoredLineCount} ligne${monitoredLineCount > 1 ? "s" : ""} surveillee${monitoredLineCount > 1 ? "s" : ""}` : "Aucune ligne"}</span>
          </div>
        </div>

        {safetyChecking && (
          <div className="rx-paper-alert-card is-muted">
            <strong>Analyse en cours</strong>
            <span>Verification avec les donnees du patient et la base medicaments.</span>
          </div>
        )}

        {!safetyChecking && safetyError && (
          <div className="rx-paper-alert-card is-warning">
            <strong>Analyse IA indisponible</strong>
            <span>{safetyError}</span>
          </div>
        )}

        {!safetyChecking && visibleSafetyAlerts.map((alert, idx) => (
          <div key={idx} className={`rx-paper-alert-card is-${alert.level === "danger" ? "danger" : "warning"}`}>
            <strong>{alert.level === "danger" ? "Danger" : "Prudence"}</strong>
            <span>{alert.message}</span>
          </div>
        ))}

        {!safetyChecking && !safetyError && !visibleSafetyAlerts.length && monitoredLineCount > 0 && (
          <div className="rx-paper-alert-card is-ok">
            <strong>Aucune alerte critique</strong>
            <span>La verification locale et IA ne signale pas de probleme majeur sur les lignes saisies. Validation medicale requise.</span>
          </div>
        )}

        {!printableItems.length && (
          <div className="rx-paper-alert-card is-muted">
            <strong>En attente</strong>
            <span>Ajoutez un medicament pour lancer la verification.</span>
          </div>
        )}
      </aside>
    </div>
  );
}


// =====================================================================
// DOCUMENT SIGNATURE â€” shared preview block
// =====================================================================
function DocSignatureBlock() {
  return (
    <div className="doc-sig-block">
      <div className="doc-sig-block__line" />
      <div style={{ fontStyle: "italic" }}>Signature et Cachet du MÃ©decin</div>
    </div>
  );
}


// =====================================================================
// DOCUMENT TEMPLATES PANEL â€” Word-like Editor
// =====================================================================
function TemplateRenderPreview({ patient, category, prescriptionItems = [], bilanItems = [], note = "" }) {
  const [html, setHtml] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const prescriptionKey = JSON.stringify(prescriptionItems);
  const bilanKey = JSON.stringify(bilanItems);

  useEffect(() => {
    if (!patient?.id) {
      setHtml("");
      return;
    }
    let stopped = false;
    setLoading(true);
    setError("");
    const timer = setTimeout(() => {
      api.renderDocumentTemplate({
        patient_id: patient.id,
        category,
        prescription_items: prescriptionItems,
        bilan_items: bilanItems,
        doctor_note: note,
      })
        .then((data) => {
          if (!stopped) setHtml(data.rendered_html || "");
        })
        .catch((err) => {
          if (!stopped) {
            setError(err.message || "Apercu indisponible");
            setHtml("");
          }
        })
        .finally(() => {
          if (!stopped) setLoading(false);
        });
    }, 180);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [patient?.id, category, prescriptionKey, bilanKey, note]);

  return (
    <div className="template-preview-host">
      {error && <div className="template-preview-state is-error">{error}</div>}
      {html ? (
        <iframe title={`Apercu ${category}`} className="template-preview-frame" srcDoc={html} />
      ) : (
        <div className="template-preview-empty">Aucun modele disponible.</div>
      )}
    </div>
  );
}


function TemplateSelector({ templates, selected, onSelect, onNew, CAT_CFG }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const grouped = ["ordonnance", "bilan", "certificat", "courrier", "rapport", "general"].reduce((a, c) => {
    a[c] = templates.filter(t => t.category === c && (!filter || (t.name || "").toLowerCase().includes(filter.toLowerCase())));
    return a;
  }, {});

  const cur = selected ? CAT_CFG[selected.category] || CAT_CFG.general : null;

  return (
    <div style={{ position: "relative", minWidth: 240 }} ref={ref}>
      <button onClick={() => setOpen(o => !o)}
        style={{
          display: "inline-flex", alignItems: "center", gap: 8,
          padding: "9px 14px", background: "#fafbfc",
          border: "1px solid #eef2f7", borderRadius: 9,
          fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 500, color: "#0f172a",
          cursor: "pointer", minWidth: 240, justifyContent: "space-between",
        }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0, overflow: "hidden" }}>
          <FileText size={14} style={{ color: cur?.color || "#64748b", flexShrink: 0 }} />
          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {selected ? selected.name : "Choisir un modÃ¨leâ€¦"}
          </span>
        </span>
        <span style={{ fontSize: "calc(10px + var(--app-text-bump))", opacity: .6 }}>â–¾</span>
      </button>
      {open && (
        <div style={{
          position: "absolute", top: "calc(100% + 4px)", left: 0,
          background: "#fff", border: "1px solid #eef2f7",
          borderRadius: 12, boxShadow: "0 8px 28px rgba(15,23,42,.08)",
          minWidth: 360, maxWidth: 420, maxHeight: 500, overflowY: "auto",
          zIndex: 60, padding: 6,
        }}>
          <div style={{ padding: "4px 6px 8px", display: "flex", gap: 6 }}>
            <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Rechercherâ€¦"
              autoFocus
              style={{ flex: 1, padding: "7px 10px", border: "1px solid #eef2f7", borderRadius: 8, fontSize: "calc(13px + var(--app-text-bump))", outline: "none" }} />
            <button onClick={() => { onNew(); setOpen(false); }}
              title="Nouveau modÃ¨le"
              style={{ padding: "7px 12px", background: "#3b82f6", color: "#fff", border: "none", borderRadius: 8, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5 }}>
              <Plus size={13} /> Nouveau
            </button>
          </div>
          {Object.keys(grouped).map(cat => {
            const items = grouped[cat]; if (!items || !items.length) return null;
            const cfg = CAT_CFG[cat] || { color: "#64748b", label: cat };
            return (
              <div key={cat} style={{ marginTop: 4 }}>
                <div style={{ padding: "5px 10px", fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: ".5px" }}>
                  {cfg.icon} {cfg.label}
                </div>
                {items.map(t => {
                  const isSel = selected?.id === t.id;
                  return (
                    <button key={t.id} onClick={() => { onSelect(t); setOpen(false); setFilter(""); }}
                      style={{
                        display: "block", width: "100%", textAlign: "left",
                        padding: "8px 12px", border: "none",
                        background: isSel ? "#eff6ff" : "transparent",
                        color: isSel ? "#1d4ed8" : "#0f172a",
                        fontSize: "calc(13px + var(--app-text-bump))", fontWeight: isSel ? 600 : 500,
                        cursor: "pointer", borderRadius: 6,
                      }}
                      onMouseEnter={e => { if (!isSel) e.currentTarget.style.background = "#f8fafc"; }}
                      onMouseLeave={e => { if (!isSel) e.currentTarget.style.background = "transparent"; }}>
                      {t.name}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {!templates.length && (
            <div style={{ padding: "20px 12px", textAlign: "center", color: "#94a3b8", fontSize: "calc(12px + var(--app-text-bump))" }}>
              Aucun modÃ¨le. Cliquez sur "Nouveau".
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function normalizeTemplateCategory(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "general";
  if (raw === "compte_rendu" || raw === "compte-rendu" || raw === "compterendu" || raw === "report") return "rapport";
  return raw;
}

function isFullPageTemplateHtml(html) {
  return /data-template-layout\s*=\s*["']full-page["']/i.test(String(html || ""));
}

function clinicLogoImgHtml(logo, size = "template") {
  if (!logo) return "";
  const maxHeight = size === "small" ? 64 : 70;
  const maxWidth = size === "small" ? 80 : 84;
  return `<img src="${logo}" alt="logo" style="max-height:${maxHeight}px;max-width:${maxWidth}px;object-fit:contain;display:block;margin:0 auto;"/>`;
}

function replaceLegacyTemplateLogoMarkup(html, replacement) {
  return String(html || "").replace(/<svg\b[^>]*viewBox=["']0 0 96 96["'][\s\S]*?<\/svg>/gi, replacement);
}

function TemplateMoreMenu({ onHeader, onDuplicate, onDelete, generatedDocs, category, setCategory, categoryOptions }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div style={{ position: "relative" }} ref={ref}>
      <button onClick={() => setOpen(o => !o)} title="Plus"
        style={{
          padding: "9px 12px", borderRadius: 9, border: "1px solid #eef2f7",
          background: "#fff", color: "#475569", fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 700,
          cursor: "pointer", lineHeight: 1, minWidth: 38,
        }}>â‹¯</button>
      {open && (
        <div style={{
          position: "absolute", right: 0, top: "calc(100% + 4px)",
          background: "#fff", border: "1px solid #eef2f7",
          borderRadius: 10, boxShadow: "0 8px 24px rgba(15,23,42,.08)",
          minWidth: 220, padding: 6, zIndex: 60,
        }}>
          <div style={{ padding: "4px 10px 6px", fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: ".4px" }}>CatÃ©gorie</div>
          <select value={category} onChange={e => setCategory(normalizeTemplateCategory(e.target.value))}
            style={{ display: "block", width: "calc(100% - 12px)", margin: "0 6px 6px", padding: "7px 10px", border: "1px solid #eef2f7", borderRadius: 7, fontSize: "calc(13px + var(--app-text-bump))", background: "#fff", outline: "none" }}>
            <option value="ordonnance">Ordonnance</option>
            <option value="bilan">Bilan</option>
            <option value="certificat">Certificat</option>
            <option value="courrier">Courrier</option>
            <option value="rapport">Compte rendu</option>
            <option value="general">GÃ©nÃ©ral</option>
          </select>
          <div style={{ borderTop: "1px solid #f1f5f9", marginTop: 4, paddingTop: 4 }}>
            <button onClick={() => { onDuplicate(); setOpen(false); }}
              style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "8px 12px", border: "none", background: "transparent", borderRadius: 6, fontSize: "calc(13px + var(--app-text-bump))", color: "#0f172a", cursor: "pointer", textAlign: "left" }}
              onMouseEnter={e => e.currentTarget.style.background = "#f8fafc"}
              onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
              <Copy size={13} /> Dupliquer
            </button>
            <button onClick={() => { onHeader(); setOpen(false); }}
              style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "8px 12px", border: "none", background: "transparent", borderRadius: 6, fontSize: "calc(13px + var(--app-text-bump))", color: "#0f172a", cursor: "pointer", textAlign: "left" }}
              onMouseEnter={e => e.currentTarget.style.background = "#f8fafc"}
              onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
              <Edit3 size={13} /> En-tÃªte du cabinet
            </button>
            {onDelete && (
              <button onClick={() => { onDelete(); setOpen(false); }}
                style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "8px 12px", border: "none", background: "transparent", borderRadius: 6, fontSize: "calc(13px + var(--app-text-bump))", color: "#dc2626", cursor: "pointer", textAlign: "left" }}
                onMouseEnter={e => e.currentTarget.style.background = "#fef2f2"}
                onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                <Trash2 size={13} /> Supprimer le modÃ¨le
              </button>
            )}
          </div>
          {generatedDocs && generatedDocs.length > 0 && (
            <div style={{ borderTop: "1px solid #f1f5f9", marginTop: 4, paddingTop: 4 }}>
              <div style={{ padding: "4px 10px 6px", fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: ".4px" }}>Documents gÃ©nÃ©rÃ©s</div>
              {generatedDocs.slice(0, 6).map(doc => (
                <a key={doc.id} href={api.generatedDocumentPdf(doc.id)} target="_blank" rel="noreferrer"
                  style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 12px", borderRadius: 6, fontSize: "calc(12.5px + var(--app-text-bump))", color: "#0f172a", textDecoration: "none" }}
                  onMouseEnter={e => e.currentTarget.style.background = "#f8fafc"}
                  onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                  <Download size={12} style={{ color: "#64748b" }} />
                  <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{doc.title}</span>
                  <span style={{ fontSize: "calc(10.5px + var(--app-text-bump))", color: "#94a3b8" }}>{String(doc.created_at || "").slice(0, 10)}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DocumentTemplatesPanel({ patient, defaultCategory, allowedCategories }) {
  return (
    <ProfessionalTemplateEditor
      patient={patient}
      defaultCategory={defaultCategory}
      allowedCategories={allowedCategories}
    />
  );
  const [header, setHeader] = useState(() => { try { return JSON.parse(localStorage.getItem("ms_clinic_header") || "{}"); } catch { return {}; } });
  const [showHeaderEditor, setShowHeaderEditor] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [selected, setSelected] = useState(null);
  const [editName, setEditName] = useState("");
  const normalizedDefaultCategory = normalizeTemplateCategory(defaultCategory || "ordonnance");
  const categoryScope = useMemo(() => {
    if (!allowedCategories?.length) return null;
    return [...new Set(allowedCategories.map((item) => normalizeTemplateCategory(item)))];
  }, [allowedCategories]);
  const [editCategory, setEditCategory] = useState(normalizedDefaultCategory);
  const [generatedDocs, setGeneratedDocs] = useState([]);
  const [saveMsg, setSaveMsg] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const editorRef = useRef(null);
  const savedSelectionRef = useRef(null);
  const headerSyncTimerRef = useRef(null);
  const [medSearch, setMedSearch] = useState("");
  const [medResults, setMedResults] = useState([]);
  const [isDirty, setIsDirty] = useState(false);
  const [prescriptionMeds, setPrescriptionMeds] = useState([]); // medicines added to aperÃ§u ordonnance
  const [aiMedChecks, setAiMedChecks] = useState({}); // nameâ†’"checking"|"ok"|"warn"|"danger"

  // Auto-load doctor profile from backend settings on mount â€” prefer localStorage edits
  useEffect(() => {
    api.doctorProfile().then(prof => {
      if (!prof) return;
      setHeader(prev => {
        const merged = {
          doctor_name: prev.doctor_name || prof.name || "",
          specialty: prev.specialty || prof.specialty || "",
          phone: prev.phone || prof.phone || "",
          address: prev.address || prof.address || "",
          email: prev.email || prof.email || "",
          order_number: prev.order_number || prof.order_number || "",
          clinic: prev.clinic || prof.clinic_name || "",
          city: prev.city || prof.clinic_city || "",
          logo: prof.logo_b64 ?? prev.logo ?? "",
        };
        localStorage.setItem("ms_clinic_header", JSON.stringify(merged));
        return merged;
      });
    }).catch(() => {});
    loadTemplates();
  }, []);
  useEffect(() => () => {
    if (headerSyncTimerRef.current) window.clearTimeout(headerSyncTimerRef.current);
  }, []);
  useEffect(() => { if (patient?.id) loadGeneratedDocs(); }, [patient?.id]);
  // Key for per-patient + per-template manual preview edits (localStorage persistence)
  const editsKey = (selected && patient) ? `ms_tmpl_edits_${patient.id}_${selected.id}` : null;

  useEffect(() => {
    if (categoryScope?.length) {
      setEditCategory((current) => (categoryScope.includes(current) ? current : categoryScope[0]));
      return;
    }
    setEditCategory(normalizedDefaultCategory);
  }, [categoryScope, normalizedDefaultCategory]);

  useEffect(() => {
    if (!selected) return;
    setEditName(selected.name || "");
    setEditCategory(normalizeTemplateCategory(selected.category));
  }, [selected?.id]);

  useEffect(() => {
    if (selected && editorRef.current) {
      const rawHtml = replaceLegacyTemplateLogoMarkup(selected.body_html || "<p>Saisissez le contenu ici...</p>", "{{clinic_logo_img}}");
      if (editMode) {
        // EDIT mode: show raw template with {{variables}} visible for editing
        editorRef.current.innerHTML = rawHtml;
      } else {
        // PREVIEW mode: prefer saved manual edit (per patient+template), else substitute fresh
        let manual = null;
        if (editsKey) {
          try { manual = localStorage.getItem(editsKey); } catch {}
        }
        editorRef.current.innerHTML = manual || substituteVariables(rawHtml);
      }
    }
  }, [selected?.id, editMode, patient?.id, header.doctor_name, header.specialty, header.order_number, header.logo, header.phone, header.address, header.email, header.clinic]);

  // Reset prescription meds & AI checks when switching template or patient (no cached state)
  useEffect(() => {
    setPrescriptionMeds([]);
    setAiMedChecks({});
    setMedSearch("");
    setMedResults([]);
  }, [selected?.id, patient?.id]);

  // Re-substitute {{treatment}} in preview when prescriptionMeds changes
  useEffect(() => {
    if (!selected || editMode || !editorRef.current) return;
    editorRef.current.innerHTML = substituteVariables(selected.body_html || "");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prescriptionMeds]);

  // Auto-save ONLY in edit mode (to avoid saving rendered patient data over template)
  useEffect(() => {
    if (!selected?.id || !editMode || !isDirty) return;
    const timer = setTimeout(async () => {
      try {
        const html = editorRef.current?.innerHTML || "";
        if (html === (selected.body_html || "")) {
          setIsDirty(false);
          return;
        }
        await api.updateDocumentTemplate(selected.id, { name: editName, category: normalizeTemplateCategory(editCategory), body_html: html });
        setSelected((current) => current?.id === selected.id ? { ...current, name: editName, category: normalizeTemplateCategory(editCategory), body_html: html } : current);
        setTemplates((current) => current.map((row) => row.id === selected.id ? { ...row, name: editName, category: normalizeTemplateCategory(editCategory), body_html: html } : row));
        setIsDirty(false);
        setSaveMsg("âœ“ Auto-sauvegardÃ©");
        setTimeout(() => setSaveMsg(""), 1500);
      } catch (_) {}
    }, 2000);
    return () => clearTimeout(timer);
  }, [editName, editCategory, selected?.id, editMode, isDirty]);

  async function loadTemplates() {
    try {
      const d = await api.documentTemplates();
      const rows = (d.rows || []).map((row) => ({ ...row, category: normalizeTemplateCategory(row.category) }));
      const filtered = categoryScope?.length ? rows.filter((row) => categoryScope.includes(row.category)) : rows;
      setTemplates(filtered);
      setSelected((current) => {
        if (current) {
          const match = filtered.find((row) => row.id === current.id);
          if (match) return match;
        }
        return filtered[0] || null;
      });
    } catch {}
  }
  async function loadGeneratedDocs() { if (!patient?.id) return; try { const d = await api.patientGeneratedDocuments(patient.id); setGeneratedDocs(d.rows || []); } catch {} }

  function syncHeaderSettings(h) {
    Promise.all([
      api.updateSetting("DOCTOR_NAME", h.doctor_name || ""),
      api.updateSetting("DOCTOR_SPECIALTY", h.specialty || ""),
      api.updateSetting("DOCTOR_ORDER_NUMBER", h.order_number || ""),
      api.updateSetting("CLINIC_NAME", h.clinic || ""),
      api.updateSetting("CLINIC_CITY", h.city || ""),
      api.updateSetting("DOCTOR_PHONE", h.phone || ""),
      api.updateSetting("DOCTOR_EMAIL", h.email || ""),
      api.updateSetting("DOCTOR_ADDRESS", h.address || ""),
      api.updateSetting("DOCTOR_ADDRESS_NOTE", h.address_note || ""),
      api.updateSetting("DOCTOR_LOGO_B64", h.logo || ""),
    ]).catch(() => {});
  }
  function saveHeader(h) {
    setHeader(h);
    localStorage.setItem("ms_clinic_header", JSON.stringify(h));
    window.dispatchEvent(new StorageEvent("storage", { key: "ms_clinic_header", newValue: JSON.stringify(h) }));
    if (headerSyncTimerRef.current) window.clearTimeout(headerSyncTimerRef.current);
    headerSyncTimerRef.current = window.setTimeout(() => syncHeaderSettings(h), 450);
  }
  function handleLogo(e) {
    const file = e.target.files?.[0]; if (!file) return;
    const r = new FileReader(); r.onload = ev => saveHeader({ ...header, logo: ev.target.result }); r.readAsDataURL(file);
  }
  async function generateWithAI() {
    if (!aiPrompt.trim()) return;
    setAiBusy(true);
    try {
      const ctx = patient ? `Patient: ${patient.nom || ""} ${patient.prenom || ""}, ${patient.age ?? ""} ans, ${patient.sexe || ""}. ` : "";
      const instruction = `${ctx}GÃ©nÃ¨re le CONTENU HTML d'un modÃ¨le mÃ©dical de type "${editCategory}" pour: ${aiPrompt.trim()}.\n\nRÃˆGLES STRICTES:\n- Retourne UNIQUEMENT le HTML du corps du document (sans <html>, <head>, <body>)\n- Utilise des balises <p>, <strong>, <em>, <br/>, <ul><li>\n- Laisse des espaces avec {{patient_full_name_upper}}, {{date_time_short}}, {{doctor_template_name}} lÃ  oÃ¹ c'est logique\n- Police Times New Roman, style mÃ©dical professionnel\n- NE RÃ‰PONDS QU'AVEC LE HTML, rien d'autre`;
      if (!isCloudConfigured()) {
        setSaveMsg(doctorCloudRequiredMessage());
        return;
      }
      const res = await cloudAi.chat(instruction, "chat", 800);
      const answer = cloudResponseText(res);
      const htmlMatch = answer.match(/<[a-z]/i);
      const htmlContent = htmlMatch ? answer.slice(answer.indexOf(htmlMatch[0])) : `<p>${answer}</p>`;
      if (editorRef.current) {
        editorRef.current.innerHTML = htmlContent;
        markTemplateDirty();
      }
      setAiOpen(false); setAiPrompt("");
    } catch (e) { setSaveMsg("Erreur IA: " + (e.message || "indisponible")); }
    setAiBusy(false);
  }

  function saveEditorSelection() {
    const editor = editorRef.current;
    const selection = window.getSelection?.();
    if (!editor || !selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (editor.contains(range.commonAncestorContainer)) {
      savedSelectionRef.current = range.cloneRange();
    }
  }

  function restoreEditorSelection() {
    const editor = editorRef.current;
    const selection = window.getSelection?.();
    if (!editor || !selection || !savedSelectionRef.current) return;
    editor.focus();
    selection.removeAllRanges();
    selection.addRange(savedSelectionRef.current);
  }

  function markTemplateDirty() {
    if (editMode) setIsDirty(true);
  }

  function exec(cmd, val = null) {
    restoreEditorSelection();
    editorRef.current?.focus();
    document.execCommand(cmd, false, val);
    saveEditorSelection();
    markTemplateDirty();
  }

  function selectTmpl(tmpl) { setSelected(tmpl); setEditName(tmpl.name); setEditCategory(tmpl.category); }

  async function saveTemplate() {
    if (!selected || !editorRef.current) return;
    // When patient is null (Configuration tab), allow saving directly without requiring editMode toggle
    // This is because in Configuration, we're editing templates, not patient documents
    if (!editMode) {
      setSaveMsg("âš  Activez le mode Ã‰dition pour modifier le modÃ¨le");
      setTimeout(() => setSaveMsg(""), 3000);
      return;
    }
    const html = editorRef.current.innerHTML;
    const category = normalizeTemplateCategory(editCategory);
    await api.updateDocumentTemplate(selected.id, { name: editName, category, body_html: html });
    setSelected((current) => current?.id === selected.id ? { ...current, name: editName, category, body_html: html } : current);
    setTemplates((current) => current.map((row) => row.id === selected.id ? { ...row, name: editName, category, body_html: html } : row));
    setSaveMsg("ModÃ¨le enregistrÃ© âœ“"); setTimeout(() => setSaveMsg(""), 2500); loadTemplates(); setIsDirty(false);
  }
  async function newTemplate() {
    const name = prompt("Nom du nouveau modÃ¨le ?"); if (!name) return;
    const nextCategory = normalizeTemplateCategory(editCategory);
    const tmpl = await api.createDocumentTemplate({ name, category: nextCategory, body_html: "<p></p>" });
    await loadTemplates(); if (tmpl?.id) selectTmpl({ ...tmpl, name, category: nextCategory, body_html: "<p></p>" });
  }
  async function dupTemplate() { if (!selected) return; await api.duplicateDocumentTemplate(selected.id); loadTemplates(); }
  async function delTemplate() {
    if (!selected) return;
    if (!confirm(`Supprimer le modÃ¨le "${selected.name}" ?`)) return;
    await api.deleteDocumentTemplate(selected.id);
    setSelected(null); setEditName(""); loadTemplates();
    setSaveMsg("ModÃ¨le supprimÃ©"); setTimeout(() => setSaveMsg(""), 2000);
  }

  function substituteVariables(html) {
    const today = new Date();
    const fmtDate = today.toLocaleDateString("fr-DZ");
    const fmtDateLong = today.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
    const fmtTime = today.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    const p = patient || {};
    const fullName = `${p.prenom || ""} ${(p.nom || "").toUpperCase()}`.trim();
    const ageStr = p.age != null ? `${p.age} ans` : (p.date_naissance ? `nÃ©(e) le ${String(p.date_naissance).slice(0,10)}` : "");
    const documentCategory = normalizeTemplateCategory(selected?.category || editCategory || normalizedDefaultCategory);
    const hideDocumentCity = documentCategory === "ordonnance" || documentCategory === "bilan";
    const documentCity = hideDocumentCity ? "" : (header.city || "");
    const treatmentHtml = prescriptionMeds.length === 0
      ? "<p style=\"color:#94a3b8;font-style:italic\">Aucun m&eacute;dicament prescrit</p>"
      : prescriptionMeds.map((m, i) =>
          `<p style="margin:0 0 2pt;padding-left:10pt;font-family:'Times New Roman',serif;font-size:11pt;line-height:1.4;page-break-inside:avoid">` +
          `<strong>${i + 1}. ${m.name}${m.dosage ? " " + m.dosage : ""}</strong>` +
          (m.dci ? ` <em>(${m.dci})</em>` : "") +
          " \u2014 " + (m.posologie || "Posologie\u00a0: ________") +
          (m.days ? ` \u2014 pendant ${m.days} jour${String(m.days).trim() === "1" ? "" : "s"}` : "") +
          (m.instructions ? ` \u2014 ${m.instructions}` : "") +
          "</p>"
        ).join("");
    const map = {
      "{{patient.nom}}": (p.nom || "").toUpperCase(),
      "{{patient.prenom}}": p.prenom || "",
      "{{patient.fullname}}": fullName,
      "{{patient.age}}": p.age != null ? String(p.age) : "",
      "{{patient.age_complet}}": ageStr,
      "{{patient.date_naissance}}": p.date_naissance ? String(p.date_naissance).slice(0, 10) : "",
      "{{patient.sexe}}": p.sexe || "",
      "{{patient.telephone}}": p.telephone || "",
      "{{patient.adresse}}": p.adresse || "",
      "{{patient.code}}": p.code || "",
      "{{patient.profession}}": p.profession || "",
      "{{patient.groupe_sanguin}}": p.groupe_sanguin || "",
      "{{patient.allergies}}": p.allergies || "",
      "{{patient.maladies}}": p.maladies || "",
      "{{patient.mutuelle}}": p.mutuelle || "",
      "{{patient.numero_securite}}": p.numero_securite || "",
      "{{date}}": fmtDate,
      "{{date_long}}": fmtDateLong,
      "{{heure}}": fmtTime,
      "{{doctor.name}}": header.doctor_name || "",
      "{{doctor.specialty}}": header.specialty || "",
      "{{doctor.phone}}": header.phone || "",
      "{{doctor.address}}": header.address || "",
      "{{doctor.email}}": header.email || "",
      "{{doctor.order_number}}": header.order_number || "",
      "{{doctor.city}}": documentCity,
      // Flat aliases ({{doctor_name}}, {{patient_name}} etc.)
      "{{doctor_name}}": header.doctor_name || "",
      "{{doctor_specialty}}": header.specialty || "",
      "{{doctor_order_number}}": header.order_number || "",
      "{{doctor_address}}": header.address || "",
      "{{doctor_phone}}": header.phone || "",
      "{{doctor_email}}": header.email || "",
      "{{doctor_city}}": documentCity,
      "{{patient_name}}": (p.nom || "").toUpperCase(),
      "{{patient_first_name}}": p.prenom || "",
      "{{patient_birth_date}}": p.date_naissance ? String(p.date_naissance).slice(0, 10) : "",
      "{{patient_age}}": p.age != null ? String(p.age) : "",
      "{{patient_phone}}": p.telephone || "",
      "{{patient_address}}": p.adresse || "",
      "{{date_today}}": fmtDate,
      "{{time_now}}": fmtTime,
      // Full-page template variables (from default certificat/ordonnance templates)
      "{{doctor_template_name}}": header.doctor_name || "",
      "{{doctor_specialty_template}}": header.specialty || "",
      "{{doctor_specialty_label}}": header.specialty || "",
      "{{date_time_short}}": fmtDate,
      "{{date_time_long}}": fmtDateLong,
      "{{date_time_full}}": `${fmtDate} ${fmtTime}`,
      "{{patient_name_upper}}": (p.nom || "").toUpperCase(),
      "{{patient_first_name_upper}}": (p.prenom || "").toUpperCase(),
      "{{patient_full_name_upper}}": `${(p.prenom || "").toUpperCase()} ${(p.nom || "").toUpperCase()}`.trim(),
      "{{patient_full_name}}": fullName,
      "{{patient_subject}}": p.sexe === "F" ? "La patiente" : "Le patient",
      "{{patient_birth_label}}": p.sexe === "F" ? "NÃ©e le" : "NÃ© le",
      "{{clinic_logo_data_url}}": header.logo || "",
      "{{clinic_logo_img}}": clinicLogoImgHtml(header.logo),
      "{{school_year}}": (() => { const y = today.getFullYear(); return today.getMonth() >= 8 ? `${y}-${y+1}` : `${y-1}-${y}`; })(),
      // Certificat de dispense â€” extra template variables
      "{{doctor_phone_template}}": header.phone || "",
      "{{doctor_email_template}}": header.email || "",
      "{{doctor_address_template}}": header.address || "",
      "{{doctor_address_note_template}}": header.address_note || header.address || "",
      "{{clinic_city_template}}": documentCity,
      "{{patient_request_label}}": p.sexe === "F" ? "l'int\u00e9ress\u00e9e" : "l'int\u00e9ress\u00e9",
      "{{treatment}}":   treatmentHtml,
      "{{medications}}": treatmentHtml,
      "{{ordonnance}}":  treatmentHtml,
      // Common placeholders that doctors fill in manually â€” show fillable underline
      "{{diagnosis}}":           "_______________________________________",
      "{{diagnostic}}":          "_______________________________________",
      "{{duration}}":            "_____________",
      "{{duree}}":               "_____________",
      "{{motif}}":               "_______________________________________",
      "{{motif_consultation}}":  "_______________________________________",
      "{{examen_clinique}}":     "_______________________________________",
      "{{conclusion}}":          "_______________________________________",
      "{{observations}}":        "_______________________________________",
      "{{antecedents}}":         p.antecedents || p.maladies || "_______________________________________",
      "{{allergies}}":           p.allergies || "Aucune connue",
    };
    let out = html;
    for (const [k, v] of Object.entries(map)) {
      out = out.split(k).join(v);
    }
    if (hideDocumentCity && header.city) {
      const escapedCity = String(header.city).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out
        .replace(new RegExp(`\\s*\\*{2,}\\s*${escapedCity}\\s*\\*{2,}\\.?`, "gi"), "")
        .replace(new RegExp(`\\s*(?:,|—|-|&mdash;|/)\\s*${escapedCity}`, "gi"), "");
    }
    // Final sweep: replace any leftover {{...}} placeholders with a fillable underline
    out = out.replace(/\{\{[^}]+\}\}/g, "_______________");
    // Replace or remove the hardcoded heart SVG inside legacy templates
    // (e.g., "Certificat de dispense sportive") with the doctor's uploaded logo.
    if (header.logo) {
      const logoImg = clinicLogoImgHtml(header.logo, "small");
      out = replaceLegacyTemplateLogoMarkup(out, logoImg);
    } else {
      out = replaceLegacyTemplateLogoMarkup(out, "");
    }
    return out;
  }

  function insertVariable(token) {
    restoreEditorSelection();
    editorRef.current?.focus();
    document.execCommand("insertText", false, token);
    saveEditorSelection();
    markTemplateDirty();
  }

  // Medicine search for right panel
  useEffect(() => {
    if (medSearch.length < 2) { setMedResults([]); return; }
    const t = setTimeout(() => api.searchMedicines(medSearch).then(d => setMedResults(d.rows || [])).catch(() => {}), 220);
    return () => clearTimeout(t);
  }, [medSearch]);

  async function insertMedicine(med) {
    const name = med.brand_name || med.name || "";
    const dosage = med.dosage_strength || "";
    const dci = med.dci || "";
    // Prefer imported GestionMÃ©dicale defaults so the doctor doesn't retype
    const posologie = med.default_posology || med.posologie || "";
    const qty = med.default_quantity || "1";
    const days = med.default_duration || med.days || "";
    setPrescriptionMeds(prev => [...prev, { name, dosage, dci, posologie, instructions: "", qty, days }]);
    setMedSearch(""); setMedResults([]);
    // Immediate AI check â€” store level + reasons so UI can explain
    setAiMedChecks(s => ({ ...s, [name]: { level: "checking", reasons: [] } }));
    try {
      const res = await api.safetyCheck({ patient_id: patient?.id || null, medications: [name] });
      const alerts = res.warnings || [];
      const level = alerts.some(a => a.level === "danger") ? "danger"
                  : alerts.some(a => a.level === "warning") ? "warn"
                  : "ok";
      const reasons = alerts.filter(a => a.level !== "ok").map(a => a.message).filter(Boolean);
      setAiMedChecks(s => ({ ...s, [name]: { level, reasons } }));
    } catch (_) {
      setAiMedChecks(s => ({ ...s, [name]: { level: "ok", reasons: [] } }));
    }
  }

  function buildPrintHtml(withPatient = false) {
    const rawContent = editorRef.current?.innerHTML || "";
    let content = substituteVariables(rawContent);
    // Sanitize legacy template CSS that wastes vertical space on A5
    content = content.replace(/min-height\s*:\s*[^;"]+;?/gi, "");
    const today = new Date();
    const fmtDate = today.toLocaleDateString("fr-DZ");
    const fmtTime = today.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    const p = patient || {};
    const pNom = (p.nom || "").toUpperCase();
    const pPrenom = p.prenom || "";
    const pAge = p.age != null ? `${p.age} ans` : "";
    const pDob = p.date_naissance ? String(p.date_naissance).slice(0, 10) : "";
    const pSex = p.sexe || "";
    const logoHtml = clinicLogoImgHtml(header.logo);
    const templateCategory = normalizeTemplateCategory(selected?.category || editCategory || normalizedDefaultCategory);
    const docAddr = templateCategory === "ordonnance" || templateCategory === "bilan"
      ? (header.address || "")
      : [header.address || "", header.city || ""].filter(Boolean).join(", ");
    const footerParts = [
      header.phone ? `&#9990; ${header.phone}` : "",
      header.email ? `&#9993; ${header.email}` : "",
      docAddr ? `&#9492; ${docAddr}` : "",
    ].filter(Boolean).join(" &nbsp;|&nbsp; ");
    // Full-page templates (like "Certificat de dispense sportive") embed their own header
    // with {{variable}} placeholders â€” just wrap in minimal print HTML, no outer header
    const isFullPage = isFullPageTemplateHtml(content);
    if (isFullPage) {
      return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>${header.doctor_name || "Document"}</title><style>
@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;padding:0;font-family:'Times New Roman',serif;padding-bottom:32mm}
${DOC_SIG_PRINT_CSS}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>${content}${DOC_SIG_HTML}</body></html>`;
    }
    // Append medicines at bottom only if template has no {{treatment}} placeholder
    const hasRxSlot = (selected?.body_html || "").includes("{{treatment}}");
    const rxHtml = (!hasRxSlot && prescriptionMeds.length > 0)
      ? `<div class="rx-block">` +
        prescriptionMeds.map((m, i) =>
          `<p style="padding-left:10pt">` +
          `<strong>${i + 1}. ${m.name}${m.dosage ? " " + m.dosage : ""}</strong>` +
          (m.dci ? ` <em>(${m.dci})</em>` : "") +
          (m.posologie ? ` &mdash; <span>${m.posologie}</span>` : " &mdash; Posologie&nbsp;: ________") +
          (m.days ? ` &mdash; pendant ${m.days} jour${String(m.days).trim() === "1" ? "" : "s"}` : "") +
          (m.instructions ? ` &mdash; ${m.instructions}` : "") +
          `</p>`
        ).join("") +
        `</div>`
      : "";
    // Standard ordonnance / body-only templates â€” wrap with 3-col header (A5)
    return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>${header.doctor_name || "Document"}</title><style>
@page{size:A5;margin:8mm 10mm}
*{box-sizing:border-box;margin:0;padding:0}
html,body{font-family:'Times New Roman',serif;font-size:11pt;color:#111;line-height:1.45}
${DOC_SHELL_PRINT_CSS}
${DOC_SIG_PRINT_CSS}
.hdr-tbl{width:100%;border-collapse:collapse;border-bottom:2px solid #000;padding-bottom:2px;margin-bottom:2px}
.hdr-tbl td{vertical-align:top;padding:0 3px}
.hdr-left{width:38%}.hdr-center{width:24%;text-align:center;vertical-align:middle}.hdr-right{width:38%;text-align:right}
.doc-name{font-size:12pt;font-weight:bold;margin-bottom:0px}
.doc-spec{font-size:10pt;font-weight:bold}
.doc-ordre{font-size:8.5pt;margin-top:0px;font-weight:normal}
.hdr-right .rl{font-size:10pt;margin:0px 0}
.sep{border:none;border-top:2px solid #000;margin:2px 0 8px}
.body{font-size:11pt;line-height:1.5}
.body p{margin:0 0 4pt;page-break-inside:avoid;break-inside:avoid}
.body h1,.body h2,.body h3{margin:6pt 0 4pt}
.body ul,.body ol{padding-left:18px;margin:4pt 0}
.body li{page-break-inside:avoid;break-inside:avoid}
.body table{width:100%;border-collapse:collapse;margin:4pt 0}
.body table td,.body table th{border:1px solid #ccc;padding:3px 5px;font-size:10pt}
.rx-block{margin-top:6pt;padding-top:4pt;border-top:1px dashed #888}
.rx-block p{page-break-inside:avoid;break-inside:avoid;margin:0 0 2pt;line-height:1.35}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}.no-print{display:none}}
</style></head><body>
<table class="doc-shell">
<thead><tr><td>
<table class="hdr-tbl"><tr>
  <td class="hdr-left">
    <div class="doc-name">${header.doctor_name || "Dr. Nom PrÃ©nom"}</div>
    <div class="doc-spec">${header.specialty || ""}</div>
    ${header.order_number ? `<div class="doc-ordre">N&deg; d'ordre des m&eacute;decins : ${header.order_number}</div>` : ""}
  </td>
  <td class="hdr-center">${logoHtml}</td>
  <td class="hdr-right">
    <div class="rl">Date&nbsp;: <strong>${fmtDate}</strong></div>
    ${withPatient && pNom ? `<div class="rl">Nom&nbsp;: <strong>${pNom}</strong></div>` : ""}
    ${withPatient && pPrenom ? `<div class="rl">Pr&eacute;nom&nbsp;: <strong>${pPrenom}</strong></div>` : ""}
    ${withPatient && pAge ? `<div class="rl">Age&nbsp;: <strong>${pAge}</strong></div>` : ""}
    ${withPatient && pDob && !pAge ? `<div class="rl">N&eacute;(e) le&nbsp;: <strong>${pDob}</strong></div>` : ""}
  </td>
</tr></table>
<hr class="sep"/>
</td></tr></thead>
<tfoot><tr><td class="doc-shell__ftr">${footerParts}</td></tr></tfoot>
<tbody><tr><td class="doc-shell__body">
<div class="body">${content}${rxHtml}</div>
${DOC_SIG_HTML}
</td></tr></tbody>
</table>
</body></html>`;
  }

  async function printDoc() {
    const id = await generateDoc();
    if (id) {
      printGeneratedDocument(id, "A5");
    }
  }
  async function generateDoc() {
    if (!patient?.id || !selected || !editorRef.current) return null;
    const body_html = buildPrintHtml(true);
    try {
      const result = await api.generateDocument({ patient_id: patient.id, template_id: selected.id, title: selected.name, variables: {}, body_html });
      loadGeneratedDocs(); setSaveMsg("Document gÃ©nÃ©rÃ© âœ“"); setTimeout(() => setSaveMsg(""), 2500);
      return result?.id || null;
    } catch (e) {
      setSaveMsg("Erreur: " + (e.message || "Ã‰chec gÃ©nÃ©ration"));
      return null;
    }
  }

  const CAT_CFG = {
    ordonnance:   { color: "#3b82f6", bg: "#eff6ff", icon: "ðŸ’Š", label: "Ordonnances" },
    bilan:        { color: "#8b5cf6", bg: "#f5f3ff", icon: "ðŸ”¬", label: "Bilans" },
    certificat:   { color: "#22c55e", bg: "#f0fdf4", icon: "ðŸ“‹", label: "Certificats" },
    courrier:     { color: "#f59e0b", bg: "#fffbeb", icon: "âœ‰",  label: "Courriers" },
    rapport:      { color: "#ec4899", bg: "#fdf2f8", icon: "ðŸ“Š", label: "Comptes rendus" },
    general:      { color: "#64748b", bg: "#f8fafc", icon: "ðŸ“„", label: "GÃ©nÃ©raux" },
  };
  const ALL_CATS = categoryScope?.length ? categoryScope.filter((cat) => CAT_CFG[cat]) : Object.keys(CAT_CFG);
  const categoryOptions = ALL_CATS.map((cat) => ({ value: cat, label: CAT_CFG[cat]?.label || cat }));
  const [filterCategory, setFilterCategory] = React.useState(normalizedDefaultCategory || "");
  React.useEffect(() => { if (defaultCategory) setFilterCategory(normalizeTemplateCategory(defaultCategory)); }, [defaultCategory]);
  const grouped = (templates || []).reduce((a, t) => { const c = t.category || "general"; (a[c] = a[c] || []).push(t); return a; }, {});
  const visibleTemplates = filterCategory ? templates.filter(t => t.category === filterCategory) : templates;
  const selectedIsFullPage = isFullPageTemplateHtml(selected?.body_html || "");
  const selectedCategory = normalizeTemplateCategory(selected?.category || editCategory || normalizedDefaultCategory);
  const showPrescriptionMedicineTool = Boolean(patient && selectedCategory === "ordonnance");

  return (
    <div style={{ display: "flex", height: "100%", background: "#fafbfc", overflow: "hidden" }}>

      {/* â•â•â•â•â•â•â•â•â•â• LEFT DOCUMENTS SIDEBAR â•â•â•â•â•â•â•â•â•â• */}
      <aside style={{ width: 200, flexShrink: 0, background: "#fff", borderRight: "1px solid #eef2f7", display: "flex", flexDirection: "column", overflowY: "auto" }}>
        <div style={{ padding: "11px 12px", borderBottom: "1px solid #eef2f7", fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: ".5px" }}>Documents</div>
        {templates.map(tmpl => {
          const cfg = CAT_CFG[tmpl.category] || CAT_CFG.general;
          const isSelected = selected?.id === tmpl.id;
          return (
            <button key={tmpl.id} onClick={() => selectTmpl(tmpl)}
              style={{ display: "flex", alignItems: "center", gap: 8, padding: "9px 12px", border: "none", background: isSelected ? cfg.bg : "transparent", color: isSelected ? cfg.color : "#475569", fontWeight: isSelected ? 600 : 500, fontSize: "calc(12px + var(--app-text-bump))", cursor: "pointer", borderLeft: `3px solid ${isSelected ? cfg.color : "transparent"}`, textAlign: "left", width: "100%" }}>
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tmpl.name}</span>
            </button>
          );
        })}
        <div style={{ marginTop: "auto", padding: "10px 12px", borderTop: "1px solid #eef2f7" }}>
          <button onClick={newTemplate} style={{ width: "100%", padding: "7px 10px", background: "#3b82f6", color: "#fff", border: "none", borderRadius: 7, fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 5 }}>
            <Plus size={13} /> Nouveau
          </button>
        </div>
      </aside>

      {/* â•â•â•â•â•â•â•â•â•â• MAIN AREA â•â•â•â•â•â•â•â•â•â• */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minWidth: 0 }}>

        {/* â”€â”€â”€ Top bar : template name + actions â”€â”€â”€ */}
        <div style={{
          flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
          padding: "12px 18px", background: "#fff",
          borderBottom: "1px solid #eef2f7",
        }}>
          {selected && (
            <input value={editName} onChange={e => { setEditName(e.target.value); markTemplateDirty(); }}
              placeholder="Nom du modÃ¨le"
              style={{ flex: 1, minWidth: 200, padding: "9px 12px", border: "1px solid #eef2f7", borderRadius: 9, fontSize: "calc(14px + var(--app-text-bump))", outline: "none" }} />
          )}
          
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {selected && (
              <>
                <button onClick={() => setEditMode(v => !v)}
                  title={editMode ? "Voir l'aperÃ§u PDF" : "Modifier le modÃ¨le"}
                  style={{
                    padding: "9px 14px", borderRadius: 9, border: "1px solid #eef2f7",
                    fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 500, cursor: "pointer",
                    background: editMode ? "#eff6ff" : "#fff",
                    color: editMode ? "#1d4ed8" : "#475569",
                    display: "inline-flex", alignItems: "center", gap: 6,
                  }}>
                  {editMode ? <><Eye size={13} /> AperÃ§u</> : <><Pencil size={13} /> Modifier</>}
                </button>

                <button onClick={saveTemplate}
                  style={{
                    padding: "9px 16px", borderRadius: 9,
                    border: "1px solid #eef2f7",
                    fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer",
                    background: "#fff", color: "#0f172a",
                    display: "inline-flex", alignItems: "center", gap: 6,
                  }}>
                  <Save size={13} /> {saveMsg || "Sauvegarder"}
                </button>

                <button onClick={printDoc}
                  style={{
                    padding: "9px 16px", borderRadius: 9, border: "1px solid #eef2f7",
                    fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 500, cursor: "pointer",
                    background: "#fff", color: "#475569",
                    display: "inline-flex", alignItems: "center", gap: 6,
                  }}>
                  <Printer size={13} /> Imprimer
                </button>

                {patient && (
                  <button onClick={generateDoc}
                    style={{
                      padding: "9px 18px", borderRadius: 9, border: "none",
                      fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer",
                      background: "#3b82f6", color: "#fff",
                      display: "inline-flex", alignItems: "center", gap: 6,
                    }}>
                    <FileText size={13} /> GÃ©nÃ©rer PDF
                  </button>
                )}

                <TemplateMoreMenu
                  onHeader={() => setShowHeaderEditor(true)}
                  onDuplicate={dupTemplate}
                  onDelete={delTemplate}
                  generatedDocs={generatedDocs}
                  category={editCategory}
                  setCategory={(value) => { setEditCategory(value); markTemplateDirty(); }}
                  categoryOptions={categoryOptions}
                />
              </>
            )}
          </div>
        </div>

        {/* â”€â”€â”€ Word-like formatting toolbar (only in edit mode) â”€â”€â”€ */}
        {selected && editMode && (
          <div style={{
            flexShrink: 0, display: "flex", alignItems: "center", gap: 3,
            padding: "6px 18px", background: "#fafbfc",
            borderBottom: "1px solid #eef2f7", flexWrap: "wrap",
          }}>
            {/* Font family */}
            <select title="Police" defaultValue="Times New Roman" onChange={e => exec("fontName", e.target.value)}
              style={{ padding: "4px 6px", border: "1px solid #eef2f7", borderRadius: 5, fontSize: "calc(11px + var(--app-text-bump))", background: "#fff", color: "#475569", cursor: "pointer", maxWidth: 115 }}>
              {["Times New Roman","Arial","Helvetica","Georgia","Courier New","Verdana","Tahoma","Calibri"].map(f => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
            </select>
            {/* Font size */}
            <select title="Taille" onChange={e => exec("fontSize", e.target.value)} defaultValue=""
              style={{ padding: "4px 6px", border: "1px solid #eef2f7", borderRadius: 5, fontSize: "calc(11px + var(--app-text-bump))", background: "#fff", color: "#475569", cursor: "pointer", width: 58 }}>
              <option value="" disabled>Taille</option>
              {[["1","8"],["2","10"],["3","12"],["4","14"],["5","18"],["6","24"],["7","36"]].map(([v,l]) => <option key={v} value={v}>{l}pt</option>)}
            </select>
            <span style={{ width: 1, height: 18, background: "#e5e7eb", margin: "0 3px" }} />
            {/* Bold, Italic, Underline, Strikethrough */}
            {[
              { ic: <Bold size={13} />, cmd: "bold", title: "Gras (Ctrl+B)" },
              { ic: <Italic size={13} />, cmd: "italic", title: "Italique (Ctrl+I)" },
              { ic: <Underline size={13} />, cmd: "underline", title: "SoulignÃ© (Ctrl+U)" },
              { ic: <Strikethrough size={13} />, cmd: "strikeThrough", title: "BarrÃ©" },
            ].map(b => (
              <button key={b.cmd} title={b.title} onMouseDown={e => { e.preventDefault(); exec(b.cmd); }}
                style={{ padding: "5px 7px", border: "none", background: "transparent", borderRadius: 5, cursor: "pointer", color: "#475569" }}
                onMouseEnter={e => e.currentTarget.style.background = "#eef2f7"}
                onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                {b.ic}
              </button>
            ))}
            <input type="color" title="Couleur du texte" onChange={e => exec("foreColor", e.target.value)} defaultValue="#000000"
              style={{ width: 24, height: 22, padding: 0, border: "1px solid #eef2f7", borderRadius: 5, cursor: "pointer" }} />
            <input type="color" title="Surbrillance" onChange={e => exec("hiliteColor", e.target.value)} defaultValue="#ffffff"
              style={{ width: 24, height: 22, padding: 0, border: "1px solid #eef2f7", borderRadius: 5, cursor: "pointer" }} />
            <span style={{ width: 1, height: 18, background: "#e5e7eb", margin: "0 3px" }} />
            {/* Alignment */}
            {[
              { ic: <AlignLeft size={13} />, cmd: "justifyLeft", title: "Aligner Ã  gauche" },
              { ic: <AlignCenter size={13} />, cmd: "justifyCenter", title: "Centrer" },
              { ic: <AlignRight size={13} />, cmd: "justifyRight", title: "Aligner Ã  droite" },
              { ic: <AlignJustify size={13} />, cmd: "justifyFull", title: "Justifier" },
            ].map(b => (
              <button key={b.cmd} title={b.title} onMouseDown={e => { e.preventDefault(); exec(b.cmd); }}
                style={{ padding: "5px 7px", border: "none", background: "transparent", borderRadius: 5, cursor: "pointer", color: "#475569" }}
                onMouseEnter={e => e.currentTarget.style.background = "#eef2f7"}
                onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                {b.ic}
              </button>
            ))}
            <span style={{ width: 1, height: 18, background: "#e5e7eb", margin: "0 3px" }} />
            {/* Lists */}
            {[
              { ic: <List size={13} />, cmd: "insertUnorderedList", title: "Liste Ã  puces" },
              { ic: <ListOrdered size={13} />, cmd: "insertOrderedList", title: "Liste numÃ©rotÃ©e" },
            ].map(b => (
              <button key={b.cmd} title={b.title} onMouseDown={e => { e.preventDefault(); exec(b.cmd); }}
                style={{ padding: "5px 7px", border: "none", background: "transparent", borderRadius: 5, cursor: "pointer", color: "#475569" }}
                onMouseEnter={e => e.currentTarget.style.background = "#eef2f7"}
                onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                {b.ic}
              </button>
            ))}
            <span style={{ width: 1, height: 18, background: "#e5e7eb", margin: "0 3px" }} />
            {/* Paragraph style */}
            <select title="Style de paragraphe" defaultValue="" onChange={(e) => { if (e.target.value) { exec("formatBlock", e.target.value); e.target.value = ""; } }}
              style={{ padding: "4px 6px", border: "1px solid #eef2f7", borderRadius: 5, fontSize: "calc(11px + var(--app-text-bump))", background: "#fff", color: "#475569", cursor: "pointer" }}>
              <option value="" disabled>Style</option>
              <option value="H1">Titre 1</option>
              <option value="H2">Titre 2</option>
              <option value="H3">Titre 3</option>
              <option value="P">Paragraphe</option>
              <option value="BLOCKQUOTE">Citation</option>
              <option value="PRE">Code</option>
            </select>
            <span style={{ width: 1, height: 18, background: "#e5e7eb", margin: "0 3px" }} />
            {/* Table insertion */}
            <button title="InsÃ©rer un tableau" onMouseDown={e => {
              e.preventDefault();
              const rows = prompt("Nombre de lignes :", "3"); if (!rows) return;
              const cols = prompt("Nombre de colonnes :", "3"); if (!cols) return;
              const r = parseInt(rows, 10) || 3; const c = parseInt(cols, 10) || 3;
              let html = '<table style="width:100%;border-collapse:collapse;margin:8px 0"><tbody>';
              for (let i = 0; i < r; i++) {
                html += "<tr>";
                for (let j = 0; j < c; j++) html += `<td style="border:1px solid #ccc;padding:6px 8px;min-width:40px">${i === 0 ? "<strong>&nbsp;</strong>" : "&nbsp;"}</td>`;
                html += "</tr>";
              }
              html += "</tbody></table><p></p>";
              exec("insertHTML", html);
            }}
              style={{ padding: "5px 7px", border: "none", background: "transparent", borderRadius: 5, cursor: "pointer", color: "#475569" }}
              onMouseEnter={e => e.currentTarget.style.background = "#eef2f7"}
              onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
              <Table2 size={13} />
            </button>
            {/* Horizontal rule */}
            <button title="Ligne horizontale" onMouseDown={e => { e.preventDefault(); exec("insertHTML", "<hr style='border:none;border-top:1px solid #999;margin:10px 0'/>"); }}
              style={{ padding: "5px 7px", border: "none", background: "transparent", borderRadius: 5, cursor: "pointer", color: "#475569" }}
              onMouseEnter={e => e.currentTarget.style.background = "#eef2f7"}
              onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
              <Minus size={13} />
            </button>
            {/* Image / Logo insertion */}
            <button title="InsÃ©rer une image / logo" onMouseDown={e => {
              e.preventDefault();
              const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
              inp.onchange = () => {
                const file = inp.files?.[0]; if (!file) return;
                const reader = new FileReader();
                reader.onload = ev => { exec("insertHTML", `<img src="${ev.target.result}" alt="image" style="max-width:100%;max-height:200px;display:block;margin:8px auto;"/>`); };
                reader.readAsDataURL(file);
              };
              inp.click();
            }}
              style={{ padding: "5px 7px", border: "none", background: "transparent", borderRadius: 5, cursor: "pointer", color: "#475569" }}
              onMouseEnter={e => e.currentTarget.style.background = "#eef2f7"}
              onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
              <Image size={13} />
            </button>
            <span style={{ width: 1, height: 18, background: "#e5e7eb", margin: "0 3px" }} />
            {/* Variables */}
            <select title="InsÃ©rer une variable" defaultValue="" onChange={(e) => { if (e.target.value) { insertVariable(e.target.value); e.target.value = ""; } }}
              style={{ padding: "4px 6px", border: "1px solid #93c5fd", borderRadius: 5, fontSize: "calc(11px + var(--app-text-bump))", background: "#eff6ff", color: "#1d4ed8", cursor: "pointer", fontWeight: 600 }}>
              <option value="" disabled>ï¼‹ Variable</option>
              <optgroup label="Patient">
                <option value="{{patient_full_name_upper}}">Nom complet (MAJ)</option>
                <option value="{{patient.nom}}">Nom</option>
                <option value="{{patient.prenom}}">PrÃ©nom</option>
                <option value="{{patient.age}}">Ã‚ge</option>
                <option value="{{patient.date_naissance}}">Date naissance</option>
                <option value="{{patient.sexe}}">Sexe</option>
                <option value="{{patient.telephone}}">TÃ©lÃ©phone</option>
                <option value="{{patient.adresse}}">Adresse</option>
                <option value="{{patient.code}}">NÂ° dossier</option>
                <option value="{{patient.groupe_sanguin}}">Gr. sanguin</option>
                <option value="{{patient.allergies}}">Allergies</option>
                <option value="{{patient.profession}}">Profession</option>
                <option value="{{patient_subject}}">Le/La patient(e)</option>
                <option value="{{patient_birth_label}}">NÃ©(e) le</option>
              </optgroup>
              <optgroup label="MÃ©decin">
                <option value="{{doctor.name}}">Nom mÃ©decin</option>
                <option value="{{doctor.specialty}}">SpÃ©cialitÃ©</option>
                <option value="{{doctor.order_number}}">NÂ° Ordre</option>
                <option value="{{doctor.city}}">Ville</option>
                <option value="{{doctor.phone}}">TÃ©lÃ©phone</option>
                <option value="{{doctor.address}}">Adresse</option>
                <option value="{{doctor.email}}">Email</option>
              </optgroup>
              <optgroup label="Date / Document">
                <option value="{{date}}">Date du jour</option>
                <option value="{{date_long}}">Date longue</option>
                <option value="{{heure}}">Heure</option>
                <option value="{{date_time_full}}">Date + Heure</option>
                <option value="{{school_year}}">AnnÃ©e scolaire</option>
              </optgroup>
              <optgroup label="Contenu mÃ©dical">
                <option value="{{diagnostic}}">Diagnostic</option>
                <option value="{{treatment}}">Traitement / Ordonnance</option>
                <option value="{{motif}}">Motif consultation</option>
                <option value="{{examen_clinique}}">Examen clinique</option>
                <option value="{{conclusion}}">Conclusion</option>
                <option value="{{observations}}">Observations</option>
                <option value="{{antecedents}}">AntÃ©cÃ©dents</option>
                <option value="{{allergies}}">Allergies</option>
                <option value="{{duration}}">DurÃ©e</option>
              </optgroup>
              <optgroup label="Logo">
                <option value="{{clinic_logo_img}}">Logo du cabinet</option>
              </optgroup>
            </select>
            <span style={{ width: 1, height: 18, background: "#e5e7eb", margin: "0 3px" }} />
            <button title="Annuler (Ctrl+Z)" onMouseDown={(e) => { e.preventDefault(); exec("undo"); }}
              style={{ padding: "5px 7px", border: "none", background: "transparent", borderRadius: 5, cursor: "pointer", color: "#475569", fontSize: "calc(13px + var(--app-text-bump))" }}>â†¶</button>
            <button title="RÃ©tablir (Ctrl+Y)" onMouseDown={(e) => { e.preventDefault(); exec("redo"); }}
              style={{ padding: "5px 7px", border: "none", background: "transparent", borderRadius: 5, cursor: "pointer", color: "#475569", fontSize: "calc(13px + var(--app-text-bump))" }}>â†·</button>
          </div>
        )}

        {/* â”€â”€â”€ Editor body (big A4) + side meds panel â”€â”€â”€ */}
        {selected ? (
          <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}>

            {/* A4 canvas */}
            <div className="word-editor-a4-wrap">
              <div className={`tmpl-a4-page${selectedIsFullPage ? " tmpl-a4-page--full" : ""}`}>
                {!selectedIsFullPage && (
                  <>
                    <div className="tmpl-a4-hdr">
                      <div className="tmpl-a4-hdr__left">
                        <div className="tmpl-a4-name">Dr. {header.doctor_name || "Nom PrÃ©nom"}</div>
                        <div className="tmpl-a4-spec">{header.specialty || "SpÃ©cialitÃ©"}</div>
                        {header.order_number && <div className="tmpl-a4-ordre">NÂ° d'ordre des mÃ©decins : {header.order_number}</div>}
                      </div>
                      <div className="tmpl-a4-hdr__center">
                        {header.logo
                          ? <img src={header.logo} alt="logo" style={{ maxHeight: 60, maxWidth: 72, objectFit: "contain" }} />
                          : <button type="button" onClick={() => setShowHeaderEditor(true)} className="tmpl-a4-logo-placeholder" title="Ajouter un logo" />}
                      </div>
                      <div className="tmpl-a4-hdr__right">
                        <div>Date : <strong>{new Date().toLocaleDateString("fr-DZ")}</strong></div>
                        {patient?.nom && <div>Nom : <strong>{(patient.nom || "").toUpperCase()}</strong></div>}
                        {patient?.prenom && <div>PrÃ©nom : <strong>{patient.prenom}</strong></div>}
                        {patient?.age != null && <div>Age : <strong>{patient.age} ans</strong></div>}
                      </div>
                    </div>
                    <div className="tmpl-a4-sep" />
                  </>
                )}
                <div ref={editorRef} className="word-editor-a4" contentEditable={editMode || Boolean(patient)} suppressContentEditableWarning spellCheck={false}
                  onMouseUp={saveEditorSelection}
                  onKeyUp={saveEditorSelection}
                  onFocus={saveEditorSelection}
                  onInput={() => {
                    saveEditorSelection();
                    if (editMode) {
                      setIsDirty(true);
                    } else if (editsKey && editorRef.current) {
                      // Persist manual preview-mode edits per patient + template
                      try { localStorage.setItem(editsKey, editorRef.current.innerHTML); } catch {}
                    }
                  }} />

                {/* â”€â”€ PRESCRIPTION MEDICINES (live, always visible) â”€â”€ */}
                {prescriptionMeds.length > 0 && (
                  <div style={{ marginTop: 14, paddingTop: 10, borderTop: "1px dashed #94a3b8" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                      <span style={{ fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#475569", textTransform: "uppercase", letterSpacing: 0.5 }}>
                        MÃ©dicaments prescrits
                      </span>
                      <button onClick={() => setPrescriptionMeds([])}
                        style={{ fontSize: "calc(10px + var(--app-text-bump))", color: "#94a3b8", background: "none", border: "none", cursor: "pointer" }}>
                        Effacer tout
                      </button>
                    </div>
                    {prescriptionMeds.map((m, i) => {
                      const _raw = aiMedChecks[m.name];
                      const aiObj = typeof _raw === "string" ? { level: _raw, reasons: [] } : (_raw || { level: "", reasons: [] });
                      const aiSt = aiObj.level;
                      const aiReasons = aiObj.reasons || [];
                      return (
                        <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 6, marginBottom: 8, padding: "7px 10px", background: aiSt === "danger" ? "#fef2f2" : aiSt === "warn" ? "#fffbeb" : "#f8fafc", border: `1px solid ${aiSt === "danger" ? "#fecaca" : aiSt === "warn" ? "#fde68a" : "#e2e8f0"}`, borderRadius: 8, fontFamily: "'Times New Roman', serif" }}>
                          <span style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, minWidth: 16, color: "#475569" }}>{i + 1}.</span>
                          <div style={{ flex: 1 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              <span style={{ fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>{m.name}{m.dosage ? " " + m.dosage : ""}</span>
                              {m.dci && <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", fontStyle: "italic" }}>({m.dci})</span>}
                              {aiSt === "checking" && <Loader2 size={11} style={{ color: "#7c3aed", animation: "spin 1s linear infinite" }} />}
                              {aiSt === "ok" && <span style={{ fontSize: "calc(10px + var(--app-text-bump))", background: "#d1fae5", color: "#065f46", borderRadius: 6, padding: "1px 6px", fontWeight: 700 }}>IA âœ“ Normal</span>}
                              {aiSt === "warn" && <span style={{ fontSize: "calc(10px + var(--app-text-bump))", background: "#fde68a", color: "#92400e", borderRadius: 6, padding: "1px 6px", fontWeight: 700 }}>âš  Attention</span>}
                              {aiSt === "danger" && <span style={{ fontSize: "calc(10px + var(--app-text-bump))", background: "#fecaca", color: "#991b1b", borderRadius: 6, padding: "1px 6px", fontWeight: 700 }}>â›” DANGER</span>}
                            </div>
                            {aiReasons.length > 0 && (
                              <ul style={{ margin: "4px 0 0", paddingLeft: 16, fontSize: "calc(10.5px + var(--app-text-bump))", color: aiSt === "danger" ? "#991b1b" : "#92400e", lineHeight: 1.45 }}>
                                {aiReasons.slice(0, 3).map((r, k) => <li key={k}>{r}</li>)}
                              </ul>
                            )}
                            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 2fr", gap: 6, marginTop: 5 }}>
                              <input value={m.posologie} onChange={e => setPrescriptionMeds(prev => prev.map((x, j) => j === i ? { ...x, posologie: e.target.value } : x))}
                                placeholder="Posologie (ex: 1 cp matin)" style={{ fontSize: "calc(11.5px + var(--app-text-bump))", padding: "4px 7px", border: "1px solid #e2e8f0", borderRadius: 5, fontFamily: "inherit", outline: "none" }} />
                              <input value={m.days || ""} onChange={e => setPrescriptionMeds(prev => prev.map((x, j) => j === i ? { ...x, days: e.target.value } : x))}
                                placeholder="DurÃ©e (j)" title="DurÃ©e en jours" style={{ fontSize: "calc(11.5px + var(--app-text-bump))", padding: "4px 7px", border: "1px solid #e2e8f0", borderRadius: 5, fontFamily: "inherit", outline: "none", textAlign: "center" }} />
                              <input value={m.instructions} onChange={e => setPrescriptionMeds(prev => prev.map((x, j) => j === i ? { ...x, instructions: e.target.value } : x))}
                                placeholder="Instructions (ex: avant repas)" style={{ fontSize: "calc(11.5px + var(--app-text-bump))", padding: "4px 7px", border: "1px solid #e2e8f0", borderRadius: 5, fontFamily: "inherit", outline: "none" }} />
                            </div>
                          </div>
                          <button onClick={() => setPrescriptionMeds(prev => prev.filter((_, j) => j !== i))}
                            style={{ background: "none", border: "none", cursor: "pointer", color: "#94a3b8", padding: "2px 4px", flexShrink: 0 }}>
                            <X size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <DocSignatureBlock />
              </div>
            </div>

            {/* â•â•â•â•â•â•â•â•â•â• RIGHT PANEL â€” MEDICAMENTS (only with patient context) â•â•â•â•â•â•â•â•â•â• */}
            {showPrescriptionMedicineTool && (
            <aside style={{ width: 280, flexShrink: 0, display: "flex", flexDirection: "column", background: "#fff", borderLeft: "1px solid #eef2f7", overflow: "hidden" }}>
              <div style={{ padding: "14px 16px 10px", borderBottom: "1px solid #eef2f7" }}>
                <div style={{ fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 600, color: "#0f172a", display: "flex", alignItems: "center", gap: 7 }}>
                  <Pill size={15} style={{ color: "#3b82f6" }} /> MÃ©dicaments
                </div>
                <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b", marginTop: 3 }}>
                  Cliquez pour ajouter Ã  l'ordonnance â€” l'IA vÃ©rifie automatiquement
                </div>
              </div>

              <div style={{ flex: 1, overflowY: "auto", padding: "12px 14px" }}>
                {/* Search */}
                <div style={{ position: "relative", marginBottom: 14 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "9px 11px", border: "1px solid #eef2f7", borderRadius: 9, background: "#fafbfc" }}>
                    <Search size={14} style={{ color: "#94a3b8", flexShrink: 0 }} />
                    <input value={medSearch} onChange={e => setMedSearch(e.target.value)} placeholder="Rechercher un mÃ©dicamentâ€¦"
                      style={{ flex: 1, border: "none", background: "transparent", fontSize: "calc(13px + var(--app-text-bump))", outline: "none" }} />
                    {medSearch && <button onClick={() => { setMedSearch(""); setMedResults([]); }} style={{ background: "none", border: "none", cursor: "pointer", color: "#94a3b8", padding: 0 }}><X size={12} /></button>}
                  </div>
                  {medResults.length > 0 && (
                    <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, background: "#fff", border: "1px solid #eef2f7", borderRadius: 9, boxShadow: "0 8px 24px rgba(15,23,42,.08)", zIndex: 50, maxHeight: 280, overflowY: "auto" }}>
                      {medResults.map(med => (
                        <button key={med.id} onClick={() => insertMedicine(med)}
                          style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "9px 11px", background: "none", border: "none", cursor: "pointer", textAlign: "left", borderBottom: "1px solid #f8fafc" }}
                          onMouseEnter={e => { e.currentTarget.style.background = "#f8fafc"; }}
                          onMouseLeave={e => e.currentTarget.style.background = "none"}>
                          <Plus size={13} style={{ color: "#3b82f6", flexShrink: 0 }} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 600, color: "#0f172a" }}>{med.brand_name}{med.dosage_strength ? " " + med.dosage_strength : ""}</div>
                            <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b" }}>{med.dci}{med.form ? " Â· " + med.form : ""}</div>
                            {med.default_posology && (
                              <div style={{ fontSize: "calc(10.5px + var(--app-text-bump))", color: "#059669", fontWeight: 500, marginTop: 2 }}>
                                â“˜ {med.default_posology}{med.default_quantity ? " Â· " + med.default_quantity : ""}
                              </div>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Frequent meds â€” calm chips */}
                <div>
                  <div style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, color: "#94a3b8", marginBottom: 8, textTransform: "uppercase", letterSpacing: ".4px" }}>FrÃ©quents</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                    {["ASPEGIC 100","CARDENSIEL","COVERSYL","TRIATEC","AMLOR","TAHOR","XARELTO","PREVISCAN","LASILIX","ALDACTONE","DOLIPRANE 1g","AUGMENTIN 1g","AMOXICILLINE","METFORMINE","ATORVASTATINE"].map(name => (
                      <button key={name}
                        onClick={() => insertMedicine({ brand_name: name, dci: "", dosage_strength: "" })}
                        style={{ padding: "5px 10px", background: "#fafbfc", border: "1px solid #eef2f7", borderRadius: 999, fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 500, color: "#475569", cursor: "pointer" }}
                        onMouseEnter={e => { e.currentTarget.style.background = "#eff6ff"; e.currentTarget.style.color = "#1d4ed8"; e.currentTarget.style.borderColor = "#bfdbfe"; }}
                        onMouseLeave={e => { e.currentTarget.style.background = "#fafbfc"; e.currentTarget.style.color = "#475569"; e.currentTarget.style.borderColor = "#eef2f7"; }}>
                        + {name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Patient context hint */}
                {patient && (patient.allergies || patient.maladies) && (
                  <div style={{ marginTop: 14, padding: "10px 12px", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 9, fontSize: "calc(11.5px + var(--app-text-bump))", color: "#92400e", lineHeight: 1.5 }}>
                    <strong style={{ display: "block", marginBottom: 3 }}>âš  Contexte patient</strong>
                    {patient.allergies && <div>Allergies : {patient.allergies}</div>}
                    {patient.maladies && <div>AntÃ©cÃ©dents : {patient.maladies}</div>}
                  </div>
                )}

                {generatedDocs.length > 0 && (
                  <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid #eef2f7" }}>
                    <div style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, color: "#94a3b8", marginBottom: 8, textTransform: "uppercase", letterSpacing: ".4px" }}>
                      Historique du patient
                    </div>
                    <div style={{ display: "grid", gap: 8 }}>
                      {generatedDocs.slice(0, 8).map((doc) => (
                        <a
                          key={doc.id}
                          href={api.generatedDocumentPdf(doc.id)}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 3,
                            padding: "9px 10px",
                            border: "1px solid #eef2f7",
                            borderRadius: 9,
                            background: "#fafbfc",
                            color: "#0f172a",
                            textDecoration: "none",
                          }}
                        >
                          <strong style={{ fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 600 }}>{doc.title || "Document"}</strong>
                          <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b" }}>{String(doc.created_at || "").slice(0, 16).replace("T", " ")}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </aside>
            )}

          </div>
        ) : (
          <div className="word-editor-empty">
            <FileCheck size={44} />
            <strong>SÃ©lectionnez un modÃ¨le</strong>
            <span>Choisissez un modÃ¨le dans la liste dÃ©roulante ou crÃ©ez-en un nouveau</span>
            <button className="word-tbtn--new-lg" onClick={newTemplate}><Plus size={15} /> Nouveau modÃ¨le</button>
          </div>
        )}
      </div>

      {/* â•â•â•â•â•â•â•â•â•â• HEADER EDITOR MODAL â•â•â•â•â•â•â•â•â•â• */}
      {showHeaderEditor && (
        <div onClick={() => setShowHeaderEditor(false)} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 999 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: "#fff", borderRadius: 14, padding: "22px 26px", width: 520, maxHeight: "86vh", overflowY: "auto", boxShadow: "0 14px 40px rgba(0,0,0,.25)" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, paddingBottom: 10, borderBottom: "1px solid #e2e8f0" }}>
              <h3 style={{ margin: 0, fontSize: "calc(16px + var(--app-text-bump))", color: "#1e293b", display: "flex", alignItems: "center", gap: 8 }}>
                <Edit3 size={16} /> En-tÃªte du cabinet
              </h3>
              <button onClick={() => setShowHeaderEditor(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "#64748b" }}><X size={18} /></button>
            </div>
            <div style={{ marginBottom: 16 }}>
              <label style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, color: "#334155", display: "block", marginBottom: 6 }}>Logo du cabinet</label>
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <div style={{ width: 90, height: 90, border: "2px dashed #cbd5e1", borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", background: "#f8fafc", overflow: "hidden" }}>
                  {header.logo ? <img src={header.logo} alt="logo" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} /> : null}
                </div>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
                  <label className="btn btn--secondary" style={{ cursor: "pointer", fontSize: "calc(12px + var(--app-text-bump))", justifyContent: "center" }}>
                    <Upload size={13} /> Choisir un logo
                    <input type="file" accept="image/*" onChange={handleLogo} style={{ display: "none" }} />
                  </label>
                  {header.logo && (
                    <button onClick={() => saveHeader({ ...header, logo: "" })} style={{ padding: "6px 10px", background: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca", borderRadius: 6, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
                      <Trash2 size={11} style={{ verticalAlign: "middle", marginRight: 4 }} /> Retirer
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {[["doctor_name","Nom du mÃ©decin","Dr. Jean Dupont"],["specialty","SpÃ©cialitÃ©","Cardiologue"],["order_number","NÂ° Ordre","22/620/13"],["clinic","Nom du cabinet","Cabinet..."],["phone","TÃ©lÃ©phone","0555 12 34 56"],["email","Email","contact@cabinet.dz"],["city","Ville","Ville du cabinet"],["address","Adresse",""]].map(([k, lbl, ph]) => (
                <div key={k} style={k === "address" ? { gridColumn: "1 / -1" } : {}}>
                  <label style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", display: "block", marginBottom: 3 }}>{lbl}</label>
                  <input value={header[k] || ""} onChange={e => saveHeader({ ...header, [k]: e.target.value })} placeholder={ph}
                    style={{ width: "100%", padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 7, fontSize: "calc(12px + var(--app-text-bump))", boxSizing: "border-box", fontFamily: "inherit" }} />
                </div>
              ))}
            </div>
            <div style={{ marginTop: 16, display: "flex", justifyContent: "flex-end" }}>
              <button onClick={() => setShowHeaderEditor(false)} style={{ padding: "8px 20px", background: "#1d4ed8", color: "#fff", border: "none", borderRadius: 8, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 6 }}>
                <CheckCircle size={13} /> TerminÃ©
              </button>
            </div>
            <p style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", marginTop: 10, fontStyle: "italic" }}>Ces informations sont utilisÃ©es dans tous les modÃ¨les et documents imprimÃ©s.</p>
          </div>
        </div>
      )}
    </div>
  );
}

// =====================================================================
// ENHANCED SETTINGS PANEL
// =====================================================================
function DoctorSettingsPanel() {
  const [settings, setSettings] = useState({});
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState("");
  const [secretInputs, setSecretInputs] = useState({ openrouter: "" });

  useEffect(() => {
    api.getSettings().then((d) => setSettings(d.settings || {})).catch(() => {});
  }, []);

  async function save(key, value) {
    setSaving(true);
    try {
      await api.updateSetting(key, value);
      setSettings((c) => ({ ...c, [key]: value }));
    } catch (e) { /* */ }
    setSaving(false);
  }

  async function saveSecret(key, field) {
    const value = secretInputs[field] || "";
    if (!value) return;
    await save(key, value);
    setSecretInputs((current) => ({ ...current, [field]: "" }));
    setSettings((current) => ({ ...current, [`${key}_CONFIGURED`]: "true", [key]: "" }));
  }

  async function clearSecret(key) {
    await save(key, "");
    setSettings((current) => ({ ...current, [`${key}_CONFIGURED`]: "false", [key]: "" }));
  }

  async function testUpload() {
    const result = await api.testUploadMode();
    setTestResult(result.ok ? `Connexion OK: ${result.url}` : `Connexion impossible: ${result.message || result.url || ""}`);
  }

  async function testAiProvider() {
    setTestResult("Test IA en cours...");
    try {
      const result = await api.testAiProvider();
      setTestResult(`IA OK: ${result.provider} / ${result.model} - ${result.message || "OK"}`);
    } catch (error) {
      setTestResult(`IA impossible: ${error.message}`);
    }
  }

  async function copyQrTestLink() {
    const base = settings.VERCEL_UPLOAD_URL || "https://clinic-upload.vercel.app";
    const target = encodeURIComponent(settings.PUBLIC_PC_UPLOAD_URL || "");
    await navigator.clipboard.writeText(`${base.replace(/\/+$/, "")}/upload/1?token=TEST_15_MINUTES&target=${target}`);
    setTestResult("Lien QR de test copie.");
  }

  return (
    <section className="tool-card">
      <h3><UserRound size={16} /> Profil Medecin & Cabinet</h3>
      <div className="compact-form-grid">
        <Field label="Nom du medecin" value={settings.DOCTOR_NAME || ""} onChange={(v) => save("DOCTOR_NAME", v)} />
        <Field label="Specialite" value={settings.DOCTOR_SPECIALTY || ""} onChange={(v) => save("DOCTOR_SPECIALTY", v)} />
        <Field label="NØ¢Â° Ordre" value={settings.DOCTOR_ORDER_NUMBER || ""} onChange={(v) => save("DOCTOR_ORDER_NUMBER", v)} />
        <Field label="Telephone" value={settings.DOCTOR_PHONE || ""} onChange={(v) => save("DOCTOR_PHONE", v)} />
        <Field label="Email" value={settings.DOCTOR_EMAIL || ""} onChange={(v) => save("DOCTOR_EMAIL", v)} />
        <Field label="Adresse cabinet" value={settings.DOCTOR_ADDRESS || ""} onChange={(v) => save("DOCTOR_ADDRESS", v)} />
        <Field label="Nom du cabinet" value={settings.CLINIC_NAME || ""} onChange={(v) => save("CLINIC_NAME", v)} />
      </div>
      <h3 style={{ marginTop: 16 }}><QrCode size={16} /> QR Upload permanent</h3>
      <div className="compact-form-grid">
        <Field label="Vercel upload URL" value={settings.VERCEL_UPLOAD_URL || ""} onChange={(v) => save("VERCEL_UPLOAD_URL", v)} />
        <Field label="Public PC upload URL" value={settings.PUBLIC_PC_UPLOAD_URL || ""} onChange={(v) => save("PUBLIC_PC_UPLOAD_URL", v)} />
        <Field label="Google Drive backup email" value={settings.GOOGLE_DRIVE_BACKUP_EMAIL || ""} onChange={(v) => save("GOOGLE_DRIVE_BACKUP_EMAIL", v)} />
        <Field label="Google Drive sync folder" value={settings.GOOGLE_DRIVE_BACKUP_DIR || ""} onChange={(v) => save("GOOGLE_DRIVE_BACKUP_DIR", v)} />
      </div>
      <div className="panel-actions panel-actions--tight" style={{ marginTop: 8 }}>
        <button className="btn btn--secondary" onClick={testUpload}><Wifi size={14} /> Test connection</button>
        <button className="btn btn--secondary" onClick={copyQrTestLink}><QrCode size={14} /> Copier QR test</button>
      </div>
      <p style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#92400e", background: "var(--warning-light)", padding: 10, borderRadius: "var(--radius-sm)", border: "1px solid #fcd34d", marginTop: 8 }}>
        Pour un QR upload permanent, configurez Cloudflare Tunnel une seule fois. Ne mettez jamais localhost dans le QR.
      </p>
      {testResult && <p style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "var(--text-muted)" }}>{testResult}</p>}
      <h3 style={{ marginTop: 16 }}><BookOpen size={16} /> Source Medicaments</h3>
      <div className="compact-form-grid">
        <SelectField label="Source prioritaire" value={settings.MEDICINE_SOURCE_PRIORITY || "bdpm"} onChange={(v) => save("MEDICINE_SOURCE_PRIORITY", v)}>
          <option value="bdpm">BDPM (gratuit)</option>
          <option value="vidal">VIDAL API (payant)</option>
          <option value="local">Local uniquement</option>
        </SelectField>
        <Field label="Cle API VIDAL" value={settings.VIDAL_API_KEY || ""} onChange={(v) => save("VIDAL_API_KEY", v)} />
      </div>
      {saving && <p style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "var(--text-muted)" }}>Enregistrement...</p>}
    </section>
  );
}
 

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// RÃ‰FÃ‰RENTIELS PANEL â€” Generic CRUD for all 8 reference entities
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

const REF_ENTITIES = [
  {
    key: "medicines", label: "MÃ©dicaments", icon: Pill, color: "#2563eb", serverPaginated: true,
    columns: [
      { key: "brand_name", label: "Nom commercial", required: true },
      { key: "cis_code", label: "CIS" },
      { key: "cip_code", label: "CIP" },
      { key: "dci", label: "DCI" },
      { key: "active_substance", label: "Principe actif" },
      { key: "dosage_strength", label: "Dosage" },
      { key: "form", label: "Forme" },
      { key: "route", label: "Voie" },
      { key: "marketing_status", label: "Statut" },
      { key: "laboratory", label: "Laboratoire" },
      { key: "specialty", label: "Specialite" },
      { key: "default_posology", label: "Posologie" },
      { key: "default_quantity", label: "Qte" },
      { key: "source", label: "Source" },
      { key: "indications", label: "Indications" },
      { key: "contraindications", label: "Contre-indications" },
      { key: "interactions", label: "Interactions" },
      { key: "pregnancy_warnings", label: "Grossesse" },
      { key: "breastfeeding_warnings", label: "Allaitement" },
      { key: "renal_precautions", label: "Rein" },
      { key: "hepatic_precautions", label: "Foie" },
      { key: "rcp_link", label: "RCP" },
    ],
    list: ({ search = "", page = 1, pageSize = 25 } = {}) => api.listMedicines({ q: search, page, page_size: pageSize }),
    listKey: "rows",
    create: (b) => api.addMedicine(b),
    update: (id, b) => api.updateMedicine(id, b),
    remove: (id) => api.deleteMedicine(id),
    searchFields: ["brand_name", "dci", "active_substance", "laboratory", "cis_code", "cip_code"],
  },
  {
    key: "visit_types", label: "Types de visite", icon: ClipboardList, color: "#0891b2",
    columns: [
      { key: "name", label: "Nom", required: true },
      { key: "price", label: "Prix (DA)", type: "number" },
    ],
    list: () => api.visitTypes(),
    listKey: "rows",
    create: (b) => api.createVisitType(b),
    update: (id, b) => api.updateVisitType(id, b),
    remove: (id) => api.deleteVisitType(id),
    searchFields: ["name"],
  },
  {
    key: "bilan_catalog", label: "Types bilan", icon: FlaskConical, color: "#d97706",
    columns: [
      { key: "name", label: "Nom", required: true },
      { key: "category", label: "CatÃ©gorie" },
    ],
    list: () => api.bilanCatalog(),
    listKey: "rows",
    create: (b) => api.addBilanCatalog(b),
    update: (id, b) => api.updateBilanCatalog(id, b),
    remove: (id) => api.deleteBilanCatalog(id),
    searchFields: ["name", "category"],
  },
  {
    key: "examens", label: "Examens", icon: TestTube, color: "#be123c",
    columns: [
      { key: "name", label: "Nom", required: true },
      { key: "category", label: "CatÃ©gorie" },
    ],
    list: () => api.bilanCatalog({ category: "Biologie" }),
    listKey: "rows",
    create: (b) => api.addBilanCatalog({ ...b, category: b.category || "Biologie" }),
    update: (id, b) => api.updateBilanCatalog(id, b),
    remove: (id) => api.deleteBilanCatalog(id),
    searchFields: ["name", "category"],
  },
  {
    key: "doctors", label: "MÃ©decins", icon: UserRound, color: "#0f766e",
    columns: [
      { key: "name", label: "Nom", required: true },
      { key: "speciality", label: "SpÃ©cialitÃ©" },
      { key: "phone", label: "TÃ©lÃ©phone" },
      { key: "email", label: "Email" },
      { key: "address", label: "Adresse" },
      { key: "order_number", label: "NÂ° Ordre" },
    ],
    list: () => api.doctors(0),
    listKey: "rows",
    create: (b) => api.createDoctor(b),
    update: (id, b) => api.updateDoctor(id, b),
    remove: (id) => api.deactivateDoctor(id),
    searchFields: ["name", "speciality", "phone"],
  },
];

function ReferentielsPanel() {
  const [activeEntity, setActiveEntity] = useState(REF_ENTITIES[0].key);
  const entity = REF_ENTITIES.find(e => e.key === activeEntity) || REF_ENTITIES[0];
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({});
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState("");
  const serverQuery = entity.serverPaginated ? debouncedSearch : "";
  const serverPage = entity.serverPaginated ? page : 1;
  const serverPageSize = entity.serverPaginated ? pageSize : 25;

  async function loadRows() {
    setLoading(true);
    try {
      const res = entity.serverPaginated
        ? await entity.list({ search: debouncedSearch, page, pageSize })
        : await entity.list();
      const nextRows = res[entity.listKey] || res.rows || [];
      setRows(nextRows);
      setTotal(entity.serverPaginated ? (res.total ?? nextRows.length) : nextRows.length);
      if (entity.serverPaginated && res.total_pages && page > res.total_pages) setPage(res.total_pages);
    } catch { setRows([]); setTotal(0); }
    setLoading(false);
  }

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => { setPage(1); }, [debouncedSearch, pageSize]);

  useEffect(() => { loadRows(); }, [activeEntity, serverQuery, serverPage, serverPageSize]);

  useEffect(() => {
    setSearch("");
    setDebouncedSearch("");
    setPage(1);
    setEditingId(null);
    setCreating(false);
  }, [activeEntity]);

  const filtered = rows.filter(r => {
    if (entity.serverPaginated) return true;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return entity.searchFields.some(f => String(r[f] || "").toLowerCase().includes(q));
  });
  const totalItems = entity.serverPaginated ? total : filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const pageRows = entity.serverPaginated ? filtered : filtered.slice((page - 1) * pageSize, page * pageSize);
  const firstItem = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastItem = Math.min(totalItems, page * pageSize);

  function startEdit(row) {
    setEditingId(row.id);
    const f = {};
    entity.columns.forEach(c => { f[c.key] = row[c.key] ?? ""; });
    setForm(f);
    setCreating(false);
  }

  function startCreate() {
    setCreating(true);
    setEditingId(null);
    const f = {};
    entity.columns.forEach(c => { f[c.key] = ""; });
    setForm(f);
  }

  async function saveEdit() {
    const required = entity.columns.filter(c => c.required);
    for (const c of required) {
      if (!String(form[c.key] || "").trim()) { setMsg(`${c.label} est requis`); setTimeout(() => setMsg(""), 2000); return; }
    }
    try {
      if (creating) { await entity.create(form); setMsg("AjoutÃ©"); }
      else { await entity.update(editingId, form); setMsg("Mis Ã  jour"); }
      setEditingId(null); setCreating(false); loadRows();
      setTimeout(() => setMsg(""), 2000);
    } catch (e) { setMsg(e.message || "Erreur"); setTimeout(() => setMsg(""), 3000); }
  }

  async function handleDelete(id) {
    if (!confirm("Supprimer cet Ã©lÃ©ment ?")) return;
    try {
      await entity.remove(id);
      setMsg("SupprimÃ©"); loadRows();
      if (editingId === id) { setEditingId(null); setCreating(false); }
      setTimeout(() => setMsg(""), 2000);
    } catch (e) { setMsg(e.message || "Erreur"); setTimeout(() => setMsg(""), 3000); }
  }

  const Icon = entity.icon;

  return (
    <div style={{ display: "flex", height: "100%", overflow: "hidden", background: "#f8fafc" }}>

      {/* â”€â”€â”€ Left sidebar: entity tabs â”€â”€â”€ */}
      <div style={{ width: 220, flexShrink: 0, background: "#fff", borderRight: "1px solid #eef2f7", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "18px 16px 12px", borderBottom: "1px solid #eef2f7" }}>
          <div style={{ fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: 8 }}>
            <Database size={17} style={{ color: "#3b82f6" }} /> RÃ©fÃ©rentiels
          </div>
          <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b", marginTop: 4 }}>GÃ©rez vos donnÃ©es de base</div>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "8px" }}>
          {REF_ENTITIES.map(ent => {
            const EIcon = ent.icon;
            const isActive = activeEntity === ent.key;
            return (
              <button key={ent.key} onClick={() => setActiveEntity(ent.key)}
                style={{
                  display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "10px 12px",
                  border: "none", borderRadius: 8, cursor: "pointer", textAlign: "left", marginBottom: 2,
                  background: isActive ? `${ent.color}10` : "transparent",
                  color: isActive ? ent.color : "#475569", fontWeight: isActive ? 600 : 500, fontSize: "calc(13px + var(--app-text-bump))",
                  transition: "all .15s",
                }}
                onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = "#f1f5f9"; }}
                onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = "transparent"; }}>
                <EIcon size={15} />
                {ent.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* â”€â”€â”€ Main content â”€â”€â”€ */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Header bar */}
        <div style={{
          padding: "14px 24px", borderBottom: "1px solid #eef2f7", background: "#fff",
          display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0,
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 34, height: 34, borderRadius: 9, background: `${entity.color}15`, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Icon size={17} style={{ color: entity.color }} />
            </div>
            <div>
              <div style={{ fontSize: "calc(16px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>{entity.label}</div>
              <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b" }}>{totalItems.toLocaleString("fr-FR")} Ã©lÃ©ment{totalItems !== 1 ? "s" : ""}{search ? " (filtrÃ©s)" : ""}</div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {msg && (
              <span style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, color: msg.includes("Erreur") || msg.includes("requis") ? "#dc2626" : "#059669", background: msg.includes("Erreur") || msg.includes("requis") ? "#fef2f2" : "#f0fdf4", padding: "5px 12px", borderRadius: 6 }}>
                {msg}
              </span>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 11px", border: "1px solid #eef2f7", borderRadius: 8, background: "#fafbfc" }}>
              <Search size={14} style={{ color: "#94a3b8" }} />
              <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Rechercherâ€¦"
                style={{ border: "none", background: "transparent", fontSize: "calc(13px + var(--app-text-bump))", outline: "none", width: 160 }} />
              {search && <button onClick={() => { setSearch(""); setPage(1); }} style={{ background: "none", border: "none", cursor: "pointer", color: "#94a3b8", padding: 0 }}><X size={12} /></button>}
            </div>
            <select value={pageSize} onChange={e => setPageSize(Number(e.target.value))}
              style={{ padding: "7px 10px", border: "1px solid #eef2f7", borderRadius: 8, background: "#fafbfc", color: "#475569", fontSize: "calc(12px + var(--app-text-bump))", outline: "none" }}>
              {[25, 50, 100].map(size => <option key={size} value={size}>{size} / page</option>)}
            </select>
            <button onClick={startCreate}
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 16px", border: "none", borderRadius: 8, background: entity.color, color: "#fff", fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
              <Plus size={14} /> Ajouter
            </button>
          </div>
        </div>

        {/* Inline form (create/edit) */}
        {(creating || editingId) && (
          <div style={{ padding: "14px 24px", background: "#fffbeb", borderBottom: "1px solid #fde68a", display: "flex", alignItems: "flex-end", gap: 10, flexWrap: "wrap", flexShrink: 0 }}>
            <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#92400e", marginRight: 6 }}>
              {creating ? "Nouveau" : "Modifier"} :
            </div>
            {entity.columns.map(col => (
              <div key={col.key} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <label style={{ fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 600, color: "#64748b" }}>{col.label}{col.required ? " *" : ""}</label>
                <input
                  value={form[col.key] || ""}
                  onChange={e => setForm({ ...form, [col.key]: col.type === "number" ? e.target.value : e.target.value })}
                  type={col.type === "number" ? "number" : "text"}
                  style={{ padding: "6px 10px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(12.5px + var(--app-text-bump))", width: col.type === "number" ? 100 : 160, outline: "none" }}
                />
              </div>
            ))}
            <button onClick={saveEdit}
              style={{ padding: "7px 16px", border: "none", borderRadius: 7, background: "#059669", color: "#fff", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 5 }}>
              <Save size={13} /> Enregistrer
            </button>
            <button onClick={() => { setEditingId(null); setCreating(false); }}
              style={{ padding: "7px 12px", border: "1px solid #e2e8f0", borderRadius: 7, background: "#fff", color: "#64748b", fontSize: "calc(12px + var(--app-text-bump))", cursor: "pointer" }}>
              Annuler
            </button>
          </div>
        )}

        {/* Table */}
        <div style={{ flex: 1, overflow: "auto", padding: "0" }}>
          {loading ? (
            <div style={{ textAlign: "center", padding: "60px 0", color: "#94a3b8" }}>
              <Loader2 size={28} style={{ animation: "spin 1s linear infinite", opacity: 0.4 }} />
              <div style={{ marginTop: 10, fontSize: "calc(13px + var(--app-text-bump))" }}>Chargementâ€¦</div>
            </div>
          ) : pageRows.length === 0 ? (
            <div style={{ textAlign: "center", padding: "60px 0", color: "#94a3b8" }}>
              <Database size={36} style={{ opacity: 0.2, marginBottom: 10 }} />
              <div style={{ fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 600 }}>Aucun Ã©lÃ©ment</div>
              <div style={{ fontSize: "calc(12px + var(--app-text-bump))", marginTop: 4 }}>{search ? "Essayez une autre recherche" : "Cliquez sur Ajouter pour crÃ©er"}</div>
            </div>
          ) : (
            <table style={{ width: "100%", minWidth: entity.key === "medicines" ? 1500 : 900, borderCollapse: "collapse", fontSize: "calc(13px + var(--app-text-bump))" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "2px solid #eef2f7" }}>
                  {entity.columns.map(col => (
                    <th key={col.key} style={{ padding: "10px 14px", textAlign: "left", fontWeight: 600, color: "#475569", fontSize: "calc(11.5px + var(--app-text-bump))", textTransform: "uppercase", letterSpacing: ".3px" }}>
                      {col.label}
                    </th>
                  ))}
                  <th style={{ padding: "10px 14px", textAlign: "right", fontWeight: 600, color: "#475569", fontSize: "calc(11.5px + var(--app-text-bump))", width: 100 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map(row => (
                  <tr key={row.id}
                    style={{ borderBottom: "1px solid #f1f5f9", background: editingId === row.id ? "#fffbeb" : "#fff", transition: "background .1s" }}
                    onMouseEnter={e => { if (editingId !== row.id) e.currentTarget.style.background = "#fafbfc"; }}
                    onMouseLeave={e => { if (editingId !== row.id) e.currentTarget.style.background = editingId === row.id ? "#fffbeb" : "#fff"; }}>
                    {entity.columns.map(col => (
                      <td key={col.key} style={{ padding: "10px 14px", color: "#1e293b", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {col.type === "number" ? (Number(row[col.key]) || 0).toLocaleString("fr-DZ") : (row[col.key] || "â€”")}
                      </td>
                    ))}
                    <td style={{ padding: "8px 14px", textAlign: "right" }}>
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 4 }}>
                        <button onClick={() => startEdit(row)} title="Modifier"
                          style={{ padding: "5px 8px", border: "1px solid #e2e8f0", borderRadius: 6, background: "#fff", cursor: "pointer", color: "#3b82f6", display: "flex", alignItems: "center" }}
                          onMouseEnter={e => e.currentTarget.style.background = "#eff6ff"}
                          onMouseLeave={e => e.currentTarget.style.background = "#fff"}>
                          <Pencil size={13} />
                        </button>
                        <button onClick={() => handleDelete(row.id)} title="Supprimer"
                          style={{ padding: "5px 8px", border: "1px solid #fecaca", borderRadius: 6, background: "#fff", cursor: "pointer", color: "#dc2626", display: "flex", alignItems: "center" }}
                          onMouseEnter={e => e.currentTarget.style.background = "#fef2f2"}
                          onMouseLeave={e => e.currentTarget.style.background = "#fff"}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div style={{ padding: "10px 24px", borderTop: "1px solid #eef2f7", background: "#fff", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0, fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b" }}>
          <span>{firstItem}-{lastItem} sur {totalItems.toLocaleString("fr-FR")} - page {page} / {totalPages}</span>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => setPage(1)} disabled={page <= 1 || loading}
              style={{ padding: "6px 10px", border: "1px solid #e2e8f0", borderRadius: 7, background: "#fff", color: "#475569", cursor: page <= 1 || loading ? "not-allowed" : "pointer", display: "flex", alignItems: "center", gap: 4 }}>
              <ChevronsLeft size={13} /> Debut
            </button>
            <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1 || loading}
              style={{ padding: "6px 10px", border: "1px solid #e2e8f0", borderRadius: 7, background: "#fff", color: "#475569", cursor: page <= 1 || loading ? "not-allowed" : "pointer", display: "flex", alignItems: "center", gap: 4 }}>
              <ChevronLeft size={13} /> Precedent
            </button>
            <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page >= totalPages || loading}
              style={{ padding: "6px 10px", border: "1px solid #e2e8f0", borderRadius: 7, background: "#fff", color: "#475569", cursor: page >= totalPages || loading ? "not-allowed" : "pointer", display: "flex", alignItems: "center", gap: 4 }}>
              Suivant <ChevronRight size={13} />
            </button>
            <button onClick={() => setPage(totalPages)} disabled={page >= totalPages || loading}
              style={{ padding: "6px 10px", border: "1px solid #e2e8f0", borderRadius: 7, background: "#fff", color: "#475569", cursor: page >= totalPages || loading ? "not-allowed" : "pointer", display: "flex", alignItems: "center", gap: 4 }}>
              Fin <ChevronsRight size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}


// â”€â”€â”€ Configuration Page: tabbed (ModÃ¨les + RÃ©fÃ©rentiels + ParamÃ¨tres) â”€â”€â”€â”€
function ConfigurationPage({ specialityId, setSpecialityId, uploadMode, refreshUploadMode }) {
  const [configTab, setConfigTab] = useState("templates");
  const tabs = [
    { key: "templates", label: "Modèles de documents", icon: FileText, color: "#3b82f6" },
    { key: "referentiels", label: "Référentiels", icon: Database, color: "#7c3aed" },
    { key: "parametres", label: "Paramètres", icon: Settings, color: "#0f766e" },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden", background: "#f1f5f9" }}>
      {/* Tab bar */}
      <div style={{ display: "flex", alignItems: "center", gap: 0, background: "#fff", borderBottom: "1px solid #eef2f7", flexShrink: 0, paddingLeft: 20 }}>
        {tabs.map(t => {
          const TIcon = t.icon;
          const active = configTab === t.key;
          return (
            <button key={t.key} onClick={() => setConfigTab(t.key)}
              style={{
                display: "flex", alignItems: "center", gap: 7, padding: "13px 20px",
                border: "none", background: "transparent", cursor: "pointer",
                fontSize: "calc(14px + var(--app-text-bump))", fontWeight: active ? 650 : 500,
                color: active ? t.color : "#64748b",
                borderBottom: active ? `2.5px solid ${t.color}` : "2.5px solid transparent",
                marginBottom: -1, transition: "all .15s",
              }}>
              <TIcon size={16} />
              {t.label}
            </button>
          );
        })}
      </div>
      {/* Content */}
      <div style={{ flex: 1, overflow: "hidden" }}>
        {configTab === "templates" && <DocumentTemplatesPanel patient={null} />}
        {configTab === "referentiels" && <ReferentielsPanel />}
        {configTab === "parametres" && <ParametresConfigPanel specialityId={specialityId} uploadMode={uploadMode} refreshUploadMode={refreshUploadMode} />}
      </div>
    </div>
  );
}

function DriveBackupSettingsCard() {
  const [status, setStatus] = useState(null);
  const [email, setEmail] = useState("");
  const [folderName, setFolderName] = useState("MediSmart Backups");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [oauthConfigFile, setOauthConfigFile] = useState(null);
  const pendingDriveBackupRef = useRef(false);
  const latestDriveFieldsRef = useRef({ email: "", folderName: "MediSmart Backups" });

  async function refreshStatus() {
    try {
      const data = await api.googleDriveStatus();
      setStatus(data);
      setEmail(data.expected_email || data.connected_email || "");
      setFolderName(data.folder_name || "MediSmart Backups");
    } catch (error) {
      setMessage(error.message || "Statut Google Drive indisponible.");
    }
  }

  useEffect(() => {
    refreshStatus();
  }, []);

  useEffect(() => {
    latestDriveFieldsRef.current = { email, folderName };
  }, [email, folderName]);

  useEffect(() => {
    function handleGoogleDriveMessage(event) {
      if (event?.data?.type === "medismart:google-drive-error") {
        pendingDriveBackupRef.current = false;
        refreshStatus();
        setMessage(event.data.message || "Google Drive non connecte. MediSmart reste accessible.");
        return;
      }
      if (event?.data?.type !== "medismart:google-drive-connected") return;
      refreshStatus();
      if (!pendingDriveBackupRef.current) {
        setMessage("Google Drive connecte.");
        return;
      }
      pendingDriveBackupRef.current = false;
      setMessage("Google Drive connecte. Envoi de la sauvegarde...");
      saveToDriveNow({ skipAuth: true });
    }
    window.addEventListener("message", handleGoogleDriveMessage);
    return () => window.removeEventListener("message", handleGoogleDriveMessage);
  }, []);

  async function connectDrive() {
    setBusy(true);
    setMessage("");
    try {
      const fields = latestDriveFieldsRef.current;
      await api.updateSetting("GOOGLE_DRIVE_FOLDER_NAME", fields.folderName || "MediSmart Backups");
      const result = await api.googleDriveConnect(fields.email);
      setStatus(result);
      if (result.auth_url) {
        window.open(result.auth_url, "medismart_google_drive_auth", "popup,width=560,height=720");
        setMessage("Autorisation Google ouverte. MediSmart detectera la validation automatiquement.");
      } else {
        setMessage(result.message || "Configuration Google Drive incomplete.");
      }
    } catch (error) {
      setMessage(error.message || "Connexion Google Drive impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnectDrive() {
    setBusy(true);
    setMessage("");
    try {
      await api.googleDriveDisconnect();
      await refreshStatus();
      setMessage("Google Drive deconnecte.");
    } catch (error) {
      setMessage(error.message || "Deconnexion impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function importOAuthConfig() {
    if (!oauthConfigFile) {
      setMessage("Selectionnez le fichier google_drive_oauth.json.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await api.googleDriveOAuthConfig(oauthConfigFile);
      setStatus(result.status || null);
      setOauthConfigFile(null);
      setMessage("Google Drive active pour cette installation. Le medecin peut maintenant utiliser Save to Drive.");
    } catch (error) {
      setMessage(error.message || "Configuration Google Drive invalide.");
    } finally {
      setBusy(false);
    }
  }

  async function saveToDriveNow(options = {}) {
    const skipAuth = Boolean(options.skipAuth);
    setBusy(true);
    setMessage("Sauvegarde en cours...");
    try {
      const fields = latestDriveFieldsRef.current;
      await Promise.all([
        api.updateSetting("GOOGLE_DRIVE_BACKUP_EMAIL", fields.email || ""),
        api.updateSetting("GOOGLE_DRIVE_FOLDER_NAME", fields.folderName || "MediSmart Backups"),
      ]);
      if (!skipAuth && status?.credentials_configured && !status?.connected) {
        const result = await api.googleDriveConnect(fields.email);
        setStatus(result);
        if (result.auth_url) {
          pendingDriveBackupRef.current = true;
          window.open(result.auth_url, "medismart_google_drive_auth", "popup,width=560,height=720");
          setMessage("Autorisation Google ouverte. La sauvegarde reprendra automatiquement apres validation.");
          return;
        }
      }
      const result = await api.backup();
      if (result.google_drive_uploaded) {
        setMessage(`Sauvegarde envoyee dans Google Drive: ${result.google_drive_file_name || result.google_drive_web_link || result.file_path}`);
      } else if (result.google_drive_copy) {
        setMessage(`Sauvegarde copiee dans le dossier Drive synchronise: ${result.google_drive_copy}`);
      } else if (result.google_drive_error) {
        setMessage(`Sauvegarde locale creee. Drive impossible: ${result.google_drive_error}`);
      } else {
        setMessage(`Sauvegarde locale creee: ${result.file_path}`);
      }
      await refreshStatus();
    } catch (error) {
      setMessage(error.message || "Sauvegarde impossible.");
    } finally {
      setBusy(false);
    }
  }

  const directReady = Boolean(status?.direct_upload_ready);
  const connected = Boolean(status?.connected);
  const syncReady = Boolean(status?.local_sync_dir);
  const statusText = directReady
    ? `Google Drive pret: ${status.connected_email || email} / ${status.folder_name || "MediSmart Backups"}`
    : connected
      ? "Compte Google connecte. Le dossier Drive est en preparation."
      : syncReady
        ? `Dossier Drive synchronise detecte: ${status.local_sync_dir}`
        : "Google Drive non connecte.";

  return (
    <section style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: "20px 24px", marginBottom: 20 }}>
      <h3 style={{ margin: "0 0 10px", fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: 8 }}>
        <DatabaseBackup size={16} style={{ color: "#2563eb" }} /> Sauvegarde Google Drive
      </h3>
      <div className="compact-form-grid" style={{ alignItems: "end" }}>
        <Field label="Adresse Gmail Drive" value={email} onChange={setEmail} />
        <Field label="Dossier Drive" value={folderName} onChange={setFolderName} />
      </div>
      <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button className="btn btn--secondary" disabled={busy} onClick={connectDrive}>
          {busy ? <Loader2 size={14} className="imp-spin" /> : <Link size={14} />} Connecter Gmail
        </button>
        <button className="btn btn--secondary" disabled={busy} onClick={refreshStatus}>
          <RefreshCw size={14} /> Rafraichir
        </button>
        <button className="btn btn--primary" disabled={busy} onClick={saveToDriveNow}>
          {busy ? <Loader2 size={14} className="imp-spin" /> : <DatabaseBackup size={14} />} Save to Drive
        </button>
        {connected && (
          <button className="btn btn--ghost" disabled={busy} onClick={disconnectDrive}>
            <XCircle size={14} /> Deconnecter
          </button>
        )}
      </div>
      <div style={{ marginTop: 10, display: "flex", alignItems: "flex-start", gap: 7, color: directReady || syncReady ? "#047857" : "#b45309", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 650 }}>
        {directReady || syncReady ? <CheckCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} /> : <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />}
        <span>{statusText}</span>
      </div>
      {status && !status.credentials_configured && (
        <div style={{ marginTop: 12, padding: 12, border: "1px solid #fed7aa", borderRadius: 8, background: "#fff7ed", color: "#9a3412", fontSize: "calc(11.5px + var(--app-text-bump))", lineHeight: 1.5 }}>
          <strong>Activation installateur requise.</strong> Importez une seule fois le fichier <code>google_drive_oauth.json</code>. Ensuite le medecin utilisera seulement le bouton Save to Drive et l'autorisation Google.
          <div style={{ marginTop: 10, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "7px 10px", background: "#fff", border: "1px solid #fdba74", borderRadius: 7, fontWeight: 650, cursor: "pointer" }}>
              <Upload size={13} /> Choisir OAuth JSON
              <input type="file" accept=".json,application/json" onChange={(event) => { setOauthConfigFile(event.target.files?.[0] || null); setMessage(""); }} style={{ display: "none" }} />
            </label>
            {oauthConfigFile && <span style={{ color: "#7c2d12" }}>{oauthConfigFile.name}</span>}
            <button className="btn btn--secondary" disabled={busy || !oauthConfigFile} onClick={importOAuthConfig}>
              {busy ? <Loader2 size={14} className="imp-spin" /> : <ShieldCheck size={14} />} Activer Google Drive
            </button>
          </div>
        </div>
      )}
      {message && <div style={{ marginTop: 10, fontSize: "calc(12px + var(--app-text-bump))", color: message.includes("impossible") ? "#b91c1c" : "#2563eb", fontWeight: 650 }}>{message}</div>}
    </section>
  );
}

function ParametresConfigPanel({ specialityId, uploadMode, refreshUploadMode }) {
  const [header, setHeader] = useState(() => { try { return JSON.parse(localStorage.getItem("ms_clinic_header") || "{}"); } catch { return {}; } });
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [msg, setMsg] = useState("");
  const [restoreFile, setRestoreFile] = useState(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState("");

  useEffect(() => {
    api.doctorProfile().then((profile) => {
      if (!profile) {
        setProfileLoaded(true);
        return;
      }
      setHeader((current) => {
        const merged = {
          doctor_name: profile.name || current.doctor_name || "",
          specialty: profile.specialty || current.specialty || "",
          order_number: profile.order_number || current.order_number || "",
          clinic: profile.clinic_name || current.clinic || "",
          city: profile.clinic_city || current.city || "",
          phone: profile.phone || current.phone || "",
          email: profile.email || current.email || "",
          address: profile.address || current.address || "",
          address_note: profile.address_note || current.address_note || "",
          logo: profile.logo_b64 ?? current.logo ?? "",
        };
        localStorage.setItem("ms_clinic_header", JSON.stringify(merged));
        return merged;
      });
      setProfileLoaded(true);
    }).catch(() => setProfileLoaded(true));
  }, []);

  useEffect(() => {
    if (!profileLoaded) return;
    const timer = setTimeout(async () => {
      try {
        await Promise.all([
          api.updateSetting("DOCTOR_NAME", header.doctor_name || ""),
          api.updateSetting("DOCTOR_SPECIALTY", header.specialty || ""),
          api.updateSetting("DOCTOR_ORDER_NUMBER", header.order_number || ""),
          api.updateSetting("CLINIC_NAME", header.clinic || ""),
          api.updateSetting("CLINIC_CITY", header.city || ""),
          api.updateSetting("DOCTOR_PHONE", header.phone || ""),
          api.updateSetting("DOCTOR_EMAIL", header.email || ""),
          api.updateSetting("DOCTOR_ADDRESS", header.address || ""),
          api.updateSetting("DOCTOR_ADDRESS_NOTE", header.address_note || ""),
          api.updateSetting("DOCTOR_LOGO_B64", header.logo || ""),
        ]);
        setMsg("Configuration synchronisÃ©e avec les documents.");
      } catch {
        setMsg("Configuration enregistrÃ©e localement. Synchronisation serveur en attente.");
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [header, profileLoaded]);

  function saveH(key, val) {
    const updated = { ...header, [key]: val };
    setHeader(updated);
    localStorage.setItem("ms_clinic_header", JSON.stringify(updated));
  }
  function handleLogo(e) {
    const file = e.target.files?.[0]; if (!file) return;
    const r = new FileReader(); r.onload = ev => { saveH("logo", ev.target.result); }; r.readAsDataURL(file);
  }
  async function restoreDatabaseBackup() {
    if (!restoreFile) {
      setRestoreMsg("Selectionnez une sauvegarde .sqlite3 avant de restaurer.");
      return;
    }
    const ok = window.confirm(
      "Restaurer cette sauvegarde va remplacer toute la base actuelle. Une copie de securite sera creee avant restauration. Continuer ?"
    );
    if (!ok) return;
    setRestoreBusy(true);
    setRestoreMsg("");
    try {
      await api.setupRestore(restoreFile);
      localStorage.removeItem("cardio-user");
      localStorage.removeItem("auth_token");
      localStorage.removeItem("current_user");
      setRestoreMsg("Sauvegarde restauree. Redemarrage de la session...");
      window.setTimeout(() => window.location.reload(), 800);
    } catch (error) {
      setRestoreMsg(error.message || "Restauration impossible.");
      setRestoreBusy(false);
    }
  }

  return (
    <div style={{ overflow: "auto", padding: "24px 32px", height: "100%" }}>
      <section style={{ marginBottom: 20 }}>
        <SettingsPanel uploadMode={uploadMode} onRefreshMode={refreshUploadMode} />
      </section>

      <section style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: "20px 24px", marginBottom: 20 }}>
        <h3 style={{ margin: "0 0 10px", fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: 8 }}>
          <RefreshCw size={16} style={{ color: "#b45309" }} /> Sauvegarde et restauration
        </h3>
        <p style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b", marginBottom: 14 }}>
          Restaurez uniquement une sauvegarde MediSmart complÃƒÂ¨te. Cette action remplace la base active et redemarre la session.
        </p>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "8px 12px", background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: 7, fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 650, color: "#334155", cursor: "pointer" }}>
            <Upload size={13} /> Choisir une sauvegarde .sqlite3
            <input type="file" accept=".sqlite3" onChange={e => { setRestoreFile(e.target.files?.[0] || null); setRestoreMsg(""); }} style={{ display: "none" }} />
          </label>
          {restoreFile && <span style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#475569" }}>{restoreFile.name}</span>}
          <button className="btn btn--secondary" disabled={restoreBusy || !restoreFile} onClick={restoreDatabaseBackup}>
            {restoreBusy ? <><Loader2 size={14} className="imp-spin" /> Restauration...</> : <><RefreshCw size={14} /> Restaurer</>}
          </button>
        </div>
        <div style={{ marginTop: 10, display: "flex", alignItems: "flex-start", gap: 7, color: "#b45309", fontSize: "calc(12px + var(--app-text-bump))" }}>
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          Si la sauvegarde restauree ne contient aucun compte utilisateur, MediSmart affichera la creation du compte avec configuration PIN.
        </div>
        {restoreMsg && <div style={{ marginTop: 10, fontSize: "calc(12px + var(--app-text-bump))", color: restoreMsg.includes("impossible") ? "#b91c1c" : "#059669", fontWeight: 650 }}>{restoreMsg}</div>}
      </section>

      <DriveBackupSettingsCard />

      {/* Header / Footer Configuration */}
      <section style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: "20px 24px", marginBottom: 20 }}>
        <h3 style={{ margin: "0 0 14px", fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: 8 }}>
          <Edit3 size={16} style={{ color: "#2563eb" }} /> En-tÃªte et pied de page (Header / Footer)
        </h3>
        <p style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b", marginBottom: 14 }}>Ces informations apparaissent sur toutes les ordonnances, bilans, courriers et documents imprimÃ©s.</p>

        <div style={{ display: "flex", gap: 16, marginBottom: 16, alignItems: "center" }}>
          <div style={{ width: 80, height: 80, border: "2px dashed #cbd5e1", borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", background: "#f8fafc", overflow: "hidden", flexShrink: 0 }}>
            {header.logo ? <img src={header.logo} alt="logo" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} /> : null}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 12px", background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 6, fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 600, color: "#1d4ed8", cursor: "pointer" }}>
              <Upload size={12} /> Choisir un logo
              <input type="file" accept="image/*" onChange={handleLogo} style={{ display: "none" }} />
            </label>
            {header.logo && <button onClick={() => saveH("logo", "")} style={{ padding: "5px 10px", background: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca", borderRadius: 5, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>Retirer</button>}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
          {[["doctor_name","Nom du mÃ©decin","Dr. Jean Dupont"],["specialty","SpÃ©cialitÃ©","Cardiologue"],["order_number","NÂ° Ordre","22/620/13"],["clinic","Nom du cabinet","Cabinet..."],["phone","TÃ©lÃ©phone","0555 12 34 56"],["email","Email","contact@cabinet.dz"],["city","Ville","Ville du cabinet"],["address","Adresse complÃ¨te","123 Rue..."]].map(([k, lbl, ph]) => (
            <div key={k} style={k === "address" ? { gridColumn: "1 / -1" } : {}}>
              <label style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", display: "block", marginBottom: 3, fontWeight: 600 }}>{lbl}</label>
              <input value={header[k] || ""} onChange={e => saveH(k, e.target.value)} placeholder={ph}
                style={{ width: "100%", padding: "8px 11px", border: "1px solid #e2e8f0", borderRadius: 7, fontSize: "calc(12.5px + var(--app-text-bump))", boxSizing: "border-box", fontFamily: "inherit", outline: "none" }}
                onFocus={e => { e.target.style.borderColor = "#2563eb"; }}
                onBlur={e => { e.target.style.borderColor = "#e2e8f0"; }} />
            </div>
          ))}
        </div>
        {msg && <div style={{ marginTop: 10, fontSize: "calc(12px + var(--app-text-bump))", color: "#059669", fontWeight: 600 }}>{msg}</div>}
      </section>

      {/* Footer info */}
      <section style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: "20px 24px", marginBottom: 20 }}>
        <h3 style={{ margin: "0 0 10px", fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Pied de page (Footer)</h3>
        <p style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b", marginBottom: 10 }}>Le footer est gÃ©nÃ©rÃ© automatiquement Ã  partir des champs ci-dessus : TÃ©lÃ©phone, Email, Adresse, Ville.</p>
        <div style={{ padding: "12px 16px", background: "#f8fafc", border: "1px solid #eef2f7", borderRadius: 8, fontSize: "calc(12px + var(--app-text-bump))", color: "#475569", lineHeight: 1.6 }}>
          {[header.phone && `â˜Ž ${header.phone}`, header.email && `âœ‰ ${header.email}`, (header.address || header.city) && `ðŸ“ ${[header.address, header.city].filter(Boolean).join(", ")}`].filter(Boolean).join("  |  ") || "Remplissez les champs ci-dessus pour gÃ©nÃ©rer le footer."}
        </div>
      </section>

      {/* Speciality (read-only) */}
      <SpecialitySettingsSection currentId={specialityId} />
    </div>
  );
}

function SpecialitySettingsSection({ currentId, onChange }) {
  // Speciality is locked after initial setup. Doctors choose during the
  // first-launch wizard; changing it later would corrupt speciality-specific
  // data. Display read-only info instead.
  const current = SPECIALITY_LIST.find(s => s.id === currentId) || SPECIALITY_LIST[0];

  return (
    <section className="settings-section">
      <h3>SpÃ©cialitÃ© mÃ©dicale</h3>
      <p style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "var(--text-muted)", marginBottom: 12 }}>
        Votre spÃ©cialitÃ© a Ã©tÃ© dÃ©finie lors de la configuration initiale.
        <strong> Elle ne peut pas Ãªtre modifiÃ©e</strong> afin de garantir l'intÃ©gritÃ© des dossiers et des modÃ¨les.
      </p>
      <div className="sw-spec-locked" style={{
        display: "flex", alignItems: "center", gap: 14, padding: "16px 18px",
        borderRadius: 10, background: `${current.color}12`, border: `1px solid ${current.color}55`,
      }}>
        <span style={{ fontSize: "calc(30px + var(--app-text-bump))" }}>{current.icon}</span>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: "calc(16px + var(--app-text-bump))", color: "var(--text-primary, #0f172a)" }}>{current.label}</div>
          <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "var(--text-muted)" }}>Configuration verrouillÃ©e</div>
        </div>
        <span style={{
          fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, padding: "4px 10px", borderRadius: 999,
          background: current.color, color: "#fff",
        }}>VERROUILLÃ‰E</span>
      </div>
    </section>
  );
}


function DoctorSettingsPanelV2() {
  const [settings, setSettings] = useState({});
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [secretInputs, setSecretInputs] = useState({ openrouter: "", openai: "" });

  useEffect(() => {
    api.getSettings().then((data) => setSettings(data.settings || {})).catch(() => {});
  }, []);

  async function save(key, value) {
    setSaving(true);
    try {
      await api.updateSetting(key, value);
      setSettings((current) => ({ ...current, [key]: value }));
    } finally {
      setSaving(false);
    }
  }

  async function saveSecret(key, field) {
    const value = secretInputs[field] || "";
    if (!value) return;
    await save(key, value);
    setSecretInputs((current) => ({ ...current, [field]: "" }));
    setSettings((current) => ({ ...current, [`${key}_CONFIGURED`]: "true", [key]: "" }));
  }

  async function clearSecret(key) {
    await save(key, "");
    setSettings((current) => ({ ...current, [`${key}_CONFIGURED`]: "false", [key]: "" }));
  }

  async function testUpload() {
    try {
      const result = await api.testUploadMode();
      setTestResult(result.ok ? `QR OK: ${result.url}` : `QR indisponible: ${result.message || result.url || ""}`);
    } catch (error) {
      setTestResult(`QR indisponible: ${error.message}`);
    }
  }

  async function testAiProvider() {
    setTestResult("Test IA en cours...");
    try {
      const result = await api.testAiProvider();
      setTestResult(`IA OK: ${result.provider} / ${result.model} - ${result.message || "OK"}`);
    } catch (error) {
      setTestResult(`IA impossible: ${error.message}`);
    }
  }

  async function copyQrTestLink() {
    try {
      const debug = await api.qrDebug();
      await navigator.clipboard.writeText(debug.qr_format || debug.active_url || "");
      setTestResult("Format QR actif copie.");
    } catch (error) {
      setTestResult(`QR debug indisponible: ${error.message}`);
    }
  }

  function openAdvanced() {
    const ok = window.confirm("Attention: ces paramÃ¨tres peuvent dÃ©sactiver certaines fonctions.");
    if (ok) setAdvancedOpen(true);
  }

  return (
    <div className="settings-safe-stack settings-safe-stack--modern">
      <section className="tool-card settings-card settings-card--identity">
        <header className="settings-card__header">
          <div>
            <span className="patient-card__eyebrow">ParamÃ¨tres simples</span>
            <h3><UserRound size={16} /> Cabinet et securite</h3>
          </div>
          {saving && <span className="mode-badge mode-badge--starting">Enregistrement...</span>}
        </header>

        <div className="compact-form-grid">
          <Field label="Nom du medecin" value={settings.DOCTOR_NAME || ""} onChange={(value) => save("DOCTOR_NAME", value)} />
          <Field label="Specialite" value={settings.DOCTOR_SPECIALTY || ""} onChange={(value) => save("DOCTOR_SPECIALTY", value)} />
          <Field label="N ordre" value={settings.DOCTOR_ORDER_NUMBER || ""} onChange={(value) => save("DOCTOR_ORDER_NUMBER", value)} />
          <Field label="Telephone" value={settings.DOCTOR_PHONE || ""} onChange={(value) => save("DOCTOR_PHONE", value)} />
          <Field label="Email" value={settings.DOCTOR_EMAIL || ""} onChange={(value) => save("DOCTOR_EMAIL", value)} />
          <Field label="Nom du cabinet" value={settings.CLINIC_NAME || ""} onChange={(value) => save("CLINIC_NAME", value)} />
          <Field label="Adresse cabinet" wide value={settings.DOCTOR_ADDRESS || ""} onChange={(value) => save("DOCTOR_ADDRESS", value)} />
        </div>

        <div className="settings-mini-grid">
          <div className="settings-mini-card settings-mini-card--checks">
            <span>VÃ©rification</span>
            <button className="btn btn--secondary" onClick={testUpload}><Wifi size={14} /> Tester QR</button>
            <button className="btn btn--secondary" onClick={copyQrTestLink}><QrCode size={14} /> Format QR</button>
          </div>
        </div>
      </section>

      <section className="tool-card settings-card settings-card--advanced">
        <header className="settings-card__header">
          <div>
            <span className="patient-card__eyebrow">Avance</span>
            <h3><Settings size={16} /> Technique et modeles</h3>
          </div>
          {!advancedOpen && <button className="btn btn--secondary" onClick={openAdvanced}><ShieldCheck size={14} /> Afficher</button>}
        </header>

        {!advancedOpen ? (
          <div className="settings-locked">
            <AlertTriangle size={20} />
            <strong>Protege pour eviter les erreurs de configuration.</strong>
            <span>Les API keys, URL backend/tunnel et les limites IA sont caches derriere une confirmation.</span>
          </div>
        ) : (
          <>
            <div className="settings-privacy-note">Attention: ces paramÃ¨tres peuvent dÃ©sactiver certaines fonctions.</div>
            <div className="compact-form-grid">
              <Field label="Public PC upload URL" value={settings.PUBLIC_PC_UPLOAD_URL || ""} onChange={(value) => save("PUBLIC_PC_UPLOAD_URL", value)} />
              <Field label="Google Drive email" value={settings.GOOGLE_DRIVE_BACKUP_EMAIL || ""} onChange={(value) => save("GOOGLE_DRIVE_BACKUP_EMAIL", value)} />
              <Field label="Google Drive dossier" value={settings.GOOGLE_DRIVE_BACKUP_DIR || ""} onChange={(value) => save("GOOGLE_DRIVE_BACKUP_DIR", value)} />
            </div>

            <div className="compact-form-grid">
              <SelectField label="Source medicaments" value={settings.MEDICINE_SOURCE_PRIORITY || "bdpm"} onChange={(value) => save("MEDICINE_SOURCE_PRIORITY", value)}>
                <option value="bdpm">BDPM gratuit</option>
                <option value="vidal">VIDAL API</option>
                <option value="local">Local uniquement</option>
              </SelectField>
              <Field label="Cle API VIDAL" value={settings.VIDAL_API_KEY || ""} onChange={(value) => save("VIDAL_API_KEY", value)} />
            </div>
          </>
        )}
      </section>
    </div>
  );
}


function MiniMetric({ label, value, tone = "neutral" }) {
  return (
    <div className={`mini-metric mini-metric--${tone}`}>
      <span>{label}</span>
      <strong>{displayValue(value, "--")}</strong>
    </div>
  );
}

function VisitPanelV2({ visit, setVisit, onSave, onDictate }) {
  const [visitTypes, setVisitTypes] = useState([]);
  const update = (key, value) => setVisit((current) => ({ ...current, [key]: value }));
  const remaining = (Number(visit.visit_fee) || 0) - (Number(visit.fee_paid) || 0);
  const paymentStatus = visit.payment_status || "pending";
  const paymentLabel = paymentStatus === "paid" ? "Paye" : paymentStatus === "partial" ? "Partiel" : "En attente";
  const visitImc = visitImcValue(visit.poids, visit.taille);
  const observationFields = [["motif", "Motif"], ["histoire", "Histoire"], ["examens", "Examen"], ["diagnostics", "Diagnostic"], ["traitements", "Conduite / traitement"]];

  useEffect(() => {
    api.visitTypes().then((data) => setVisitTypes(data.rows || [])).catch(() => {});
  }, []);

  function handleTypeChange(typeName) {
    update("visit_type", typeName);
    const found = visitTypes.find((item) => item.name === typeName);
    if (found) setVisit((current) => ({ ...current, visit_type: typeName, visit_fee: found.price }));
  }

  return (
    <div className="clinical-panel visit-panel">
      <section className="clinical-card clinical-card--span">
        <header className="clinical-card__header">
          <div>
            <h3><Stethoscope size={17} /> Nouvelle visite</h3>
            <p>Constantes, paiement et observation medicale au meme endroit.</p>
          </div>
          <div className={`payment-status payment-status--${paymentStatus}`}>{paymentLabel}</div>
        </header>

        <div className="clinical-section-title">Constantes rapides</div>
        <div className="clinical-form-grid clinical-form-grid--vitals">
          <Field label="Date" type="datetime-local" value={String(visit.date_visite || "").replace(" ", "T").slice(0, 16)} onChange={(value) => update("date_visite", value)} />
          <Field label="Poids" value={visit.poids || ""} onChange={(value) => update("poids", value)} />
          <Field label="Taille" value={visit.taille || ""} onChange={(value) => update("taille", value)} />
          <Field label="IMC" value={visitImc} readOnly onChange={() => {}} />
          <Field label="Tour de taille" value={visit.tour_de_taille || ""} onChange={(value) => update("tour_de_taille", value)} placeholder="cm" />
          <Field label="TAS / TAD" value={visit.tension} onChange={(value) => update("tension", value)} />
          <Field label="FC" value={visit.frequence_cardiaque} onChange={(value) => update("frequence_cardiaque", value)} />
          <Field label="Glycemie" value={visit.glycemie} onChange={(value) => update("glycemie", value)} />
          <Field label="HbA1c" value={visit.hba1c || ""} onChange={(value) => update("hba1c", value)} />
        </div>

        <div className={`visit-payment-row visit-payment-row--${paymentStatus}`}>
          <SelectField label="Type de visite" value={visit.visit_type || ""} onChange={handleTypeChange}>
            <option value="">Choisir</option>
            {visitTypes.map((item) => <option key={item.id} value={item.name}>{item.name} ({item.price} DA)</option>)}
          </SelectField>
          <Field label="Honoraire" type="number" value={visit.visit_fee || ""} onChange={(value) => update("visit_fee", Number(value))} />
          <Field label="Paye" type="number" value={visit.fee_paid || ""} onChange={(value) => update("fee_paid", Number(value))} />
          <SelectField label="Statut" value={paymentStatus} onChange={(value) => update("payment_status", value)}>
            <option value="pending">En attente</option>
            <option value="partial">Partiel</option>
            <option value="paid">Paye</option>
          </SelectField>
          <div className="payment-balance">
            <span>Solde</span>
            <strong>{remaining > 0 ? `${remaining} DA` : "Regle"}</strong>
          </div>
        </div>

        <div className="clinical-section-title">Observation clinique</div>
        <div className="clinical-note-grid">
          {observationFields.map(([key, label]) => (
            <TextArea key={key} label={label} value={visit[key]} onChange={(value) => update(key, value)} />
          ))}
        </div>

        <div className="clinical-actions">
          <button className="btn btn--secondary" onClick={() => onDictate("histoire")}><Mic size={14} /> Dictee</button>
          <button className="btn btn--primary" onClick={onSave}><Save size={14} /> Sauvegarder</button>
        </div>
      </section>
    </div>
  );
}

function VitalsPanelV2({ patient, cardio, onSave }) {
  const [form, setForm] = useState({ measured_at: new Date().toISOString().slice(0, 16), systolic_bp: "", diastolic_bp: "", heart_rate: "", oxygen_saturation: "", weight: "", height: "", notes: "" });
  const latest = (cardio?.vitals || [])[0] || {};
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  function submit() {
    onSave({
      ...form,
      measured_at: form.measured_at.replace("T", " "),
      systolic_bp: form.systolic_bp ? Number(form.systolic_bp) : null,
      diastolic_bp: form.diastolic_bp ? Number(form.diastolic_bp) : null,
      heart_rate: form.heart_rate ? Number(form.heart_rate) : null,
      oxygen_saturation: form.oxygen_saturation ? Number(form.oxygen_saturation) : null,
      weight: form.weight ? Number(form.weight) : null,
      height: form.height ? Number(form.height) : null
    });
  }

  return (
    <div className="clinical-split">
      <section className="clinical-card">
        <header className="clinical-card__header">
          <div>
            <h3><Activity size={17} /> Constantes</h3>
            <p>Saisie courte pour la consultation en cours.</p>
          </div>
        </header>
        <div className="clinical-form-grid">
          <Field label="Date" type="datetime-local" value={String(form.measured_at || "").replace(" ", "T").slice(0, 16)} onChange={(value) => update("measured_at", value)} />
          <Field label="PAS" value={form.systolic_bp} onChange={(value) => update("systolic_bp", value)} />
          <Field label="PAD" value={form.diastolic_bp} onChange={(value) => update("diastolic_bp", value)} />
          <Field label="FrÃ©quence cardiaque (FC)" value={form.heart_rate} onChange={(value) => update("heart_rate", value)} />
          <Field label="SpO2" value={form.oxygen_saturation} onChange={(value) => update("oxygen_saturation", value)} />
          <Field label="Poids" value={form.weight} onChange={(value) => update("weight", value)} />
          <Field label="Taille cm" value={form.height} onChange={(value) => update("height", value)} />
        </div>
        <div className="clinical-actions">
          <button className="btn btn--primary" disabled={!patient} onClick={submit}><Save size={14} /> Ajouter</button>
        </div>
      </section>

      <aside className="clinical-side-stack">
        <section className="clinical-card clinical-card--compact">
          <header className="clinical-card__header">
            <h3>Derniere mesure</h3>
          </header>
          <div className="mini-metric-grid">
            <MiniMetric label="TA" value={`${latest.systolic_bp || "--"}/${latest.diastolic_bp || "--"}`} tone={latest.systolic_bp >= 160 ? "danger" : "neutral"} />
            <MiniMetric label="FC" value={latest.heart_rate} />
            <MiniMetric label="SpO2" value={latest.oxygen_saturation} />
            <MiniMetric label="IMC" value={latest.bmi} />
          </div>
        </section>
        <section className="clinical-card clinical-card--compact">
          <header className="clinical-card__header"><h3>Evolution TA / FC</h3></header>
          <LineChart rows={cardio?.vitals || []} fields={[{ key: "systolic_bp", color: "#c74435" }, { key: "diastolic_bp", color: "#2b84bd" }, { key: "heart_rate", color: "#309b72" }]} />
        </section>
        <section className="clinical-card clinical-card--compact">
          <header className="clinical-card__header"><h3>Historique</h3></header>
          <div className="clinical-list">
            {(cardio?.vitals || []).slice(0, 8).map((vital) => (
              <div key={vital.id} className={`mini-row ${vital.systolic_bp >= 160 ? "is-urgent" : ""}`}>
                <strong>{String(vital.measured_at || "").slice(0, 16)} - {vital.systolic_bp || "--"}/{vital.diastolic_bp || "--"}</strong>
                <span>FC {vital.heart_rate || "--"} / SpO2 {vital.oxygen_saturation || "--"} / IMC {vital.bmi || "--"}</span>
              </div>
            ))}
            {!(cardio?.vitals || []).length && <p className="empty-note">Aucune constante</p>}
          </div>
        </section>
      </aside>
    </div>
  );
}

function ScoresPanelV2({ cardio }) {
  const scores = cardio?.scores || {};
  const inputs = Object.entries(scores.inputs || {});
  return (
    <div className="clinical-panel scores-panel">
      <section className="clinical-card clinical-card--span">
        <header className="clinical-card__header">
          <div>
            <h3><AlertTriangle size={17} /> Scores de risque</h3>
            <p>Calculs indicatifs construits depuis le profil cardio, les constantes et les bilans disponibles.</p>
          </div>
        </header>
        <div className="score-grid-v2">
          <ScoreBadge label="Framingham 10 ans" score={scores.framingham_10y} />
          <ScoreBadge label="CHA2DS2-VASc" score={scores.cha2ds2_vasc} />
          <ScoreBadge label="HAS-BLED" score={scores.has_bled} />
          <ScoreBadge label="ASCVD 10 ans" score={scores.ascvd_10y} />
        </div>
      </section>
      <section className="clinical-card">
        <header className="clinical-card__header"><h3>Donnees utilisees</h3></header>
        <div className="score-input-grid">
          {inputs.map(([key, value]) => <MiniMetric key={key} label={key.replaceAll("_", " ")} value={String(value)} />)}
          {!inputs.length && <p className="empty-note">Completez le profil cardio et les constantes.</p>}
        </div>
        {scores.disclaimer && <p className="disclaimer">{scores.disclaimer}</p>}
      </section>
    </div>
  );
}

function ImagingLabsPanelV2({ patient, cardio, onSaveImaging, onSaveLabs }) {
  const [imaging, setImaging] = useState({ imaging_type: "Echocardiographie", performed_at: new Date().toISOString().slice(0, 16), ejection_fraction: "", valve_status: "", wall_motion: "", report: "" });
  const [lab, setLab] = useState({ measured_at: new Date().toISOString().slice(0, 16), total_cholesterol: "", ldl: "", hdl: "", triglycerides: "", troponin: "", bnp: "", nt_probnp: "", creatinine: "" });
  const latestLab = (cardio?.labs || [])[0] || {};
  const latestImaging = (cardio?.imaging || [])[0] || {};
  const ui = (key, value) => setImaging((current) => ({ ...current, [key]: value }));
  const ul = (key, value) => setLab((current) => ({ ...current, [key]: value }));
  const numberOrNull = (value) => value === "" ? null : Number(value);

  return (
    <div className="clinical-panel labs-panel">
      <section className="clinical-card">
        <header className="clinical-card__header">
          <div>
            <h3><Stethoscope size={17} /> Imagerie</h3>
            <p>FEVG, valves, cinetique et conclusion courte.</p>
          </div>
        </header>
        <SelectField label="Type" value={imaging.imaging_type} onChange={(value) => ui("imaging_type", value)}>
          <option>Echocardiographie</option>
          <option>IRM cardiaque</option>
          <option>Scanner coronaire</option>
        </SelectField>
        <div className="clinical-form-grid">
          <Field label="Date" type="datetime-local" value={String(imaging.performed_at || "").replace(" ", "T").slice(0, 16)} onChange={(value) => ui("performed_at", value)} />
          <Field label="FEVG %" value={imaging.ejection_fraction} onChange={(value) => ui("ejection_fraction", value)} />
          <Field label="Valves" value={imaging.valve_status} onChange={(value) => ui("valve_status", value)} />
          <Field label="Cinetique" value={imaging.wall_motion} onChange={(value) => ui("wall_motion", value)} />
        </div>
        <TextArea compact label="Compte rendu" value={imaging.report} onChange={(value) => ui("report", value)} />
        <div className="clinical-actions">
          <button className="btn btn--primary" disabled={!patient} onClick={() => onSaveImaging({ ...imaging, performed_at: imaging.performed_at.replace("T", " "), ejection_fraction: numberOrNull(imaging.ejection_fraction) })}><Save size={14} /> Enregistrer</button>
        </div>
      </section>

      <section className="clinical-card">
        <header className="clinical-card__header">
          <div>
            <h3><FlaskConical size={17} /> Biologie</h3>
            <p>Lipides, troponine, BNP et creatinine.</p>
          </div>
        </header>
        <div className="clinical-form-grid clinical-form-grid--labs">
          <Field label="Date" type="datetime-local" value={String(lab.measured_at || "").replace(" ", "T").slice(0, 16)} onChange={(value) => ul("measured_at", value)} />
          <Field label="Chol total" value={lab.total_cholesterol} onChange={(value) => ul("total_cholesterol", value)} />
          <Field label="LDL" value={lab.ldl} onChange={(value) => ul("ldl", value)} />
          <Field label="HDL" value={lab.hdl} onChange={(value) => ul("hdl", value)} />
          <Field label="TG" value={lab.triglycerides} onChange={(value) => ul("triglycerides", value)} />
          <Field label="Troponine" value={lab.troponin} onChange={(value) => ul("troponin", value)} />
          <Field label="BNP" value={lab.bnp} onChange={(value) => ul("bnp", value)} />
          <Field label="NT-proBNP" value={lab.nt_probnp} onChange={(value) => ul("nt_probnp", value)} />
          <Field label="Creatinine" value={lab.creatinine} onChange={(value) => ul("creatinine", value)} />
        </div>
        <div className="clinical-actions">
          <button className="btn btn--primary" disabled={!patient} onClick={() => onSaveLabs(Object.fromEntries(Object.entries({ ...lab, measured_at: lab.measured_at.replace("T", " ") }).map(([key, value]) => [key, key === "measured_at" ? value : numberOrNull(value)])))}><Save size={14} /> Enregistrer</button>
        </div>
      </section>

      <section className="clinical-card clinical-card--span">
        <header className="clinical-card__header">
          <div>
            <h3>Synthese diagnostic</h3>
            <p>Graphes separes par familles biologiques pour garder des unites et des echelles coherentes.</p>
          </div>
        </header>
        <div className="mini-metric-grid mini-metric-grid--wide">
          <MiniMetric label="Derniere FEVG" value={latestImaging.ejection_fraction ? `${fmtClinicalNumber(latestImaging.ejection_fraction, 1)}%` : ""} tone={clinicalNumber(latestImaging.ejection_fraction) < 40 ? "danger" : "neutral"} />
          <MiniMetric label="LDL" value={latestLab.ldl ? fmtClinicalNumber(latestLab.ldl) : ""} />
          <MiniMetric label="HDL" value={latestLab.hdl ? fmtClinicalNumber(latestLab.hdl) : ""} />
          <MiniMetric label="Creatinine" value={latestLab.creatinine ? fmtClinicalNumber(latestLab.creatinine) : ""} />
          <MiniMetric label="Troponine" value={latestLab.troponin ? fmtClinicalNumber(latestLab.troponin) : ""} tone={latestLab.troponin ? "warning" : "neutral"} />
        </div>
        <div className="exploration-chart-grid">
          <ScientificTrendChart
            title="Fonction ventriculaire gauche"
            subtitle="Evolution de la FEVG issue des examens d'imagerie."
            rows={cardio?.imaging || []}
            dateKey="performed_at"
            unit="%"
            yMin={0}
            yMax={80}
            normalRange={[50, 70]}
            referenceLines={[{ value: 40, label: "seuil 40%", color: "#dc2626" }]}
            series={[{ key: "ejection_fraction", label: "FEVG", color: "#2563eb", decimals: 1 }]}
          />
          <ScientificTrendChart
            title="Bilan lipidique"
            subtitle="Parametres lipidiques groupes sur la meme echelle."
            rows={cardio?.labs || []}
            unit="g/L"
            yMin={0}
            referenceLines={[{ value: 1, label: "LDL 1,0", color: "#dc2626" }]}
            series={[
              { key: "total_cholesterol", label: "Chol total", color: "#7c3aed" },
              { key: "ldl", label: "LDL", color: "#dc2626" },
              { key: "hdl", label: "HDL", color: "#059669" },
              { key: "triglycerides", label: "TG", color: "#d97706" },
            ]}
          />
          <ScientificTrendChart
            title="Fonction renale"
            subtitle="Creatinine suivie seule pour eviter les fausses comparaisons avec les lipides."
            rows={cardio?.labs || []}
            unit="unite saisie"
            yMin={0}
            series={[{ key: "creatinine", label: "Creatinine", color: "#0f766e" }]}
          />
          <ScientificTrendChart
            title="Troponine"
            subtitle="Marqueur myocardique affiche sur sa propre echelle."
            rows={cardio?.labs || []}
            unit="unite saisie"
            yMin={0}
            series={[{ key: "troponin", label: "Troponine", color: "#be123c" }]}
          />
          <ScientificTrendChart
            title="Peptides natriuretiques"
            subtitle="BNP et NT-proBNP partagent une famille clinique comparable."
            rows={cardio?.labs || []}
            unit="pg/mL si renseigne"
            yMin={0}
            series={[
              { key: "bnp", label: "BNP", color: "#0284c7" },
              { key: "nt_probnp", label: "NT-proBNP", color: "#4f46e5" },
            ]}
          />
        </div>
      </section>
    </div>
  );
}

function BMIPanelV2({ patient }) {
  const [form, setForm] = useState({ measured_at: new Date().toISOString().slice(0, 16), weight_kg: "", height_cm: "", waist_circumference_cm: "", notes: "" });
  const [records, setRecords] = useState([]);
  const [result, setResult] = useState(null);
  const latest = result || records[0] || {};
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  useEffect(() => { if (patient?.id) loadRecords(); }, [patient?.id]);

  async function loadRecords() {
    try { const data = await api.getAnthropometry(patient.id); setRecords(data.rows || []); } catch (e) { /* */ }
  }

  async function submit() {
    if (!patient?.id) return;
    const payload = {
      measured_at: form.measured_at.replace("T", " "),
      weight_kg: form.weight_kg ? Number(form.weight_kg) : null,
      height_cm: form.height_cm ? Number(form.height_cm) : null,
      waist_circumference_cm: form.waist_circumference_cm ? Number(form.waist_circumference_cm) : null,
      notes: form.notes
    };
    const response = await api.addAnthropometry(patient.id, payload);
    setResult(response);
    await loadRecords();
    setForm((current) => ({ ...current, weight_kg: "", waist_circumference_cm: "", notes: "" }));
  }

  return (
    <div className="clinical-split">
      <section className="clinical-card">
        <header className="clinical-card__header">
          <div>
            <h3><Scale size={17} /> IMC et anthropometrie</h3>
            <p>Poids, taille et risque abdominal sans quitter le dossier.</p>
          </div>
        </header>
        <div className="clinical-form-grid">
          <Field label="Date" type="datetime-local" value={String(form.measured_at || "").replace(" ", "T").slice(0, 16)} onChange={(value) => update("measured_at", value)} />
          <Field label="Poids kg" value={form.weight_kg} onChange={(value) => update("weight_kg", value)} />
          <Field label="Taille cm" value={form.height_cm} onChange={(value) => update("height_cm", value)} />
          <Field label="Tour taille cm" value={form.waist_circumference_cm} onChange={(value) => update("waist_circumference_cm", value)} />
        </div>
        <TextArea compact label="Notes" value={form.notes} onChange={(value) => update("notes", value)} />
        <div className="clinical-actions">
          <button className="btn btn--primary" disabled={!patient} onClick={submit}><Save size={14} /> Enregistrer</button>
        </div>
      </section>

      <aside className="clinical-side-stack">
        <section className="clinical-card clinical-card--compact bmi-summary-card">
          <header className="clinical-card__header"><h3>Dernier resultat</h3></header>
          <div className="mini-metric-grid">
            <MiniMetric label="IMC" value={latest.bmi} tone={latest.bmi_category === "Obesite" ? "danger" : latest.bmi_category === "Surpoids" ? "warning" : "neutral"} />
            <MiniMetric label="Categorie" value={latest.bmi_category} />
            <MiniMetric label="Tour taille" value={latest.waist_circumference_cm ? `${latest.waist_circumference_cm} cm` : ""} />
            <MiniMetric label="Risque abdominal" value={latest.waist_risk} tone={latest.waist_risk === "Risque eleve" ? "danger" : "neutral"} />
          </div>
        </section>
        <section className="clinical-card clinical-card--compact">
          <header className="clinical-card__header"><h3>Evolution</h3></header>
          <LineChart rows={records} fields={[{ key: "bmi", color: "#2563eb" }, { key: "weight_kg", color: "#16a34a" }]} />
        </section>
        <section className="clinical-card clinical-card--compact">
          <header className="clinical-card__header"><h3>Historique</h3></header>
          <div className="clinical-list">
            {records.slice(0, 8).map((record) => (
              <div key={record.id} className={`mini-row ${record.bmi_category === "Obesite" ? "is-urgent" : ""}`}>
                <strong>{String(record.measured_at || "").slice(0, 16)} - IMC {record.bmi ?? "--"}</strong>
                <span>{record.weight_kg || "--"} kg / {record.height_cm || "--"} cm / taille {record.waist_circumference_cm || "--"} cm</span>
              </div>
            ))}
            {!records.length && <p className="empty-note">Aucune mesure</p>}
          </div>
        </section>
      </aside>
    </div>
  );
}

// =====================================================================
// BILAN PANEL â€” Word-like editor with real-time exam adding
// =====================================================================
function GrowthCurvesPanel({ patient, detail }) {
  const emptyForm = () => ({
    measured_at: new Date().toISOString().slice(0, 16),
    weight_kg: "",
    height_cm: "",
    waist_circumference_cm: "",
    head_circumference_cm: "",
    notes: "",
  });
  const [form, setForm] = useState(emptyForm);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [savingGrowth, setSavingGrowth] = useState(false);
  const [message, setMessage] = useState("");

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const numberOrNull = (value) => clinicalNumber(value);
  const bmiFor = (weight, height) => {
    const w = numberOrNull(weight);
    const h = numberOrNull(height);
    if (!w || !h) return null;
    return Number((w / Math.pow(h / 100, 2)).toFixed(1));
  };

  useEffect(() => {
    setForm(emptyForm());
    setMessage("");
  }, [patient?.id]);

  useEffect(() => {
    if (patient?.id) loadRecords();
  }, [patient?.id]);

  async function loadRecords() {
    if (!patient?.id) return;
    setLoading(true);
    try {
      const data = await api.getAnthropometry(patient.id);
      setRecords(data.rows || []);
    } catch (error) {
      setMessage("Chargement des mesures impossible.");
    } finally {
      setLoading(false);
    }
  }

  async function submit() {
    if (!patient?.id || savingGrowth) return;
    const payload = {
      measured_at: form.measured_at.replace("T", " "),
      weight_kg: numberOrNull(form.weight_kg),
      height_cm: numberOrNull(form.height_cm),
      waist_circumference_cm: numberOrNull(form.waist_circumference_cm),
      head_circumference_cm: numberOrNull(form.head_circumference_cm),
      notes: form.notes,
    };
    const hasMeasure = ["weight_kg", "height_cm", "waist_circumference_cm", "head_circumference_cm"]
      .some((key) => payload[key] !== null);
    if (!hasMeasure) {
      setMessage("Saisissez au moins une mesure.");
      return;
    }
    setSavingGrowth(true);
    setMessage("");
    try {
      await api.addAnthropometry(patient.id, payload);
      await loadRecords();
      setForm(emptyForm());
      setMessage("Mesure enregistree.");
    } catch (error) {
      setMessage(error.message || "Enregistrement impossible.");
    } finally {
      setSavingGrowth(false);
    }
  }

  const visitRows = useMemo(() => (detail?.visits || []).map((visitRow) => {
    const weight = numberOrNull(visitRow.poids);
    const height = numberOrNull(visitRow.taille);
    return {
      id: `visit-${visitRow.id || visitRow.date_visite}`,
      measured_at: visitRow.date_visite || visitRow.created_at,
      weight_kg: weight,
      height_cm: height,
      bmi: bmiFor(weight, height),
      waist_circumference_cm: null,
      head_circumference_cm: null,
      source: "Visite",
      notes: visitRow.motif || visitRow.diagnostics || "",
    };
  }).filter((row) => row.measured_at && [row.weight_kg, row.height_cm, row.bmi].some((value) => value !== null)), [detail?.visits]);

  const anthropometryRows = useMemo(() => records.map((record) => ({
    ...record,
    measured_at: record.measured_at || record.created_at,
    weight_kg: numberOrNull(record.weight_kg),
    height_cm: numberOrNull(record.height_cm),
    waist_circumference_cm: numberOrNull(record.waist_circumference_cm),
    head_circumference_cm: numberOrNull(record.head_circumference_cm),
    bmi: numberOrNull(record.bmi) ?? bmiFor(record.weight_kg, record.height_cm),
    source: "Mesure",
  })).filter((row) => row.measured_at), [records]);

  const chartRows = useMemo(() => [...anthropometryRows, ...visitRows]
    .filter((row) => ["weight_kg", "height_cm", "bmi", "waist_circumference_cm", "head_circumference_cm"].some((key) => row[key] !== null))
    .sort((a, b) => String(a.measured_at || "").localeCompare(String(b.measured_at || ""))), [anthropometryRows, visitRows]);

  const historyRows = [...chartRows].sort((a, b) => String(b.measured_at || "").localeCompare(String(a.measured_at || ""))).slice(0, 24);
  const latest = historyRows[0] || {};
  const ageText = calculateAgeFromBirthDate(patient?.date_naissance) || patient?.age;
  const age = Number(ageText);
  const isChild = Number.isFinite(age) && String(ageText ?? "") !== "" && age < 19;
  const bmiReferenceLines = isChild ? [] : [
    { value: 18.5, label: "18.5", color: "#64748b" },
    { value: 25, label: "25", color: "#d97706" },
    { value: 30, label: "30", color: "#dc2626" },
  ];
  const bmiNormalRange = isChild ? null : [18.5, 25];
  const formatted = (value, unit = "", decimals = 1) => {
    const n = clinicalNumber(value);
    if (n === null) return "--";
    return `${fmtClinicalNumber(n, decimals)}${unit ? ` ${unit}` : ""}`;
  };

  return (
    <div className="growth-shell">
      <section className="growth-header clinical-card">
        <div>
          <h3><TrendingUp size={17} /> Courbes de croissance</h3>
          <p>Suivi longitudinal du poids, de la taille, de l'IMC, du tour de taille et du perimetre cranien.</p>
        </div>
        <div className="growth-header__actions">
          <button className="btn btn--secondary" disabled={!patient || loading} onClick={loadRecords}><RefreshCw size={14} /> Actualiser</button>
        </div>
      </section>

      <section className="growth-summary">
        <MiniMetric label="Profil" value={isChild ? "Pediatrique" : "Adulte"} />
        <MiniMetric label="Dernier poids" value={formatted(latest.weight_kg, "kg")} />
        <MiniMetric label="Derniere taille" value={formatted(latest.height_cm, "cm")} />
        <MiniMetric label="IMC" value={formatted(latest.bmi, "", 1)} tone={latest.bmi >= 30 ? "danger" : latest.bmi >= 25 && !isChild ? "warning" : "neutral"} />
        <MiniMetric label="Tour taille" value={formatted(latest.waist_circumference_cm, "cm")} />
        <MiniMetric label="Perimetre cranien" value={formatted(latest.head_circumference_cm, "cm")} />
      </section>

      <div className="growth-layout">
        <section className="clinical-card growth-form-card">
          <header className="clinical-card__header">
            <div>
              <h3><Scale size={17} /> Nouvelle mesure</h3>
              <p>Ajoutez une mesure ponctuelle sans creer une visite.</p>
            </div>
          </header>
          <div className="clinical-form-grid growth-form-grid">
            <Field label="Date" type="datetime-local" value={String(form.measured_at || "").replace(" ", "T").slice(0, 16)} onChange={(value) => update("measured_at", value)} />
            <Field label="Poids kg" value={form.weight_kg} onChange={(value) => update("weight_kg", value)} />
            <Field label="Taille cm" value={form.height_cm} onChange={(value) => update("height_cm", value)} />
            <Field label="IMC calcule" value={formatted(bmiFor(form.weight_kg, form.height_cm), "", 1)} readOnly onChange={() => {}} />
            <Field label="Tour taille cm" value={form.waist_circumference_cm} onChange={(value) => update("waist_circumference_cm", value)} />
            <Field label="Perimetre cranien cm" value={form.head_circumference_cm} onChange={(value) => update("head_circumference_cm", value)} />
          </div>
          <TextArea compact label="Notes" value={form.notes} onChange={(value) => update("notes", value)} />
          <div className="clinical-actions growth-actions">
            {message && <span className="growth-message">{message}</span>}
            <button className="btn btn--primary" disabled={!patient || savingGrowth} onClick={submit}><Save size={14} /> {savingGrowth ? "Enregistrement..." : "Enregistrer"}</button>
          </div>
        </section>

        <section className="clinical-card growth-history-card">
          <header className="clinical-card__header">
            <div>
              <h3><ClipboardList size={17} /> Historique</h3>
              <p>Mesures manuelles et constantes issues des visites.</p>
            </div>
          </header>
          <div className="growth-history-table-wrap">
            <table className="growth-history-table">
              <thead>
                <tr>
                  {["Date", "Source", "Poids", "Taille", "IMC", "Tour taille", "PC", "Note"].map((heading) => <th key={heading}>{heading}</th>)}
                </tr>
              </thead>
              <tbody>
                {!historyRows.length && (
                  <tr><td colSpan={8} className="growth-history-empty">Aucune mesure exploitable.</td></tr>
                )}
                {historyRows.map((row) => (
                  <tr key={`${row.source}-${row.id}-${row.measured_at}`}>
                    <td>{String(row.measured_at || "").slice(0, 16).replace("T", " ")}</td>
                    <td><span className={`growth-source growth-source--${row.source === "Visite" ? "visit" : "manual"}`}>{row.source}</span></td>
                    <td>{formatted(row.weight_kg, "kg")}</td>
                    <td>{formatted(row.height_cm, "cm")}</td>
                    <td>{formatted(row.bmi, "", 1)}</td>
                    <td>{formatted(row.waist_circumference_cm, "cm")}</td>
                    <td>{formatted(row.head_circumference_cm, "cm")}</td>
                    <td title={row.notes || ""}>{displayValue(row.notes, "--")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="growth-charts">
        <ScientificTrendChart
          title="Poids"
          subtitle="Evolution du poids dans le temps."
          rows={chartRows}
          dateKey="measured_at"
          unit="kg"
          yMin={0}
          series={[{ key: "weight_kg", label: "Poids", color: "#2563eb", decimals: 1 }]}
        />
        <ScientificTrendChart
          title="Taille"
          subtitle="Croissance staturale ou evolution de la taille mesuree."
          rows={chartRows}
          dateKey="measured_at"
          unit="cm"
          yMin={0}
          series={[{ key: "height_cm", label: "Taille", color: "#059669", decimals: 1 }]}
        />
        <ScientificTrendChart
          title="IMC"
          subtitle={isChild ? "A interpreter avec les courbes pediatriques de reference." : "Zones adultes indicatives affichees en repere."}
          rows={chartRows}
          dateKey="measured_at"
          unit="kg/m2"
          yMin={0}
          normalRange={bmiNormalRange}
          referenceLines={bmiReferenceLines}
          series={[{ key: "bmi", label: "IMC", color: "#d97706", decimals: 1 }]}
        />
        <ScientificTrendChart
          title="Perimetre cranien"
          subtitle="Utile surtout chez le nourrisson et le jeune enfant."
          rows={chartRows}
          dateKey="measured_at"
          unit="cm"
          yMin={0}
          series={[{ key: "head_circumference_cm", label: "PC", color: "#7c3aed", decimals: 1 }]}
        />
        <ScientificTrendChart
          title="Tour de taille"
          subtitle="Suivi du risque abdominal quand la mesure est disponible."
          rows={chartRows}
          dateKey="measured_at"
          unit="cm"
          yMin={0}
          series={[{ key: "waist_circumference_cm", label: "Tour taille", color: "#be123c", decimals: 1 }]}
        />
      </section>
    </div>
  );
}

function BilanPanel({ patient }) {
  const [catalog, setCatalog] = useState([]);
  const [categories, setCategories] = useState([]);
  const [bilans, setBilans] = useState([]);
  const [selectedCat, setSelectedCat] = useState("Biologie");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState(new Set());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [tab, setTab] = useState("editor");
  const [docHeader, setDocHeader] = useState(() => {
    // Read template editor's saved header (logo, doctor info) from localStorage
    try { return JSON.parse(localStorage.getItem("ms_clinic_header") || "{}"); } catch { return {}; }
  });
  const [newExamName, setNewExamName] = useState("");
  const [newExamCat, setNewExamCat] = useState("Autre");
  const [addExamMsg, setAddExamMsg] = useState("");
  const editorRef = useRef(null);
  const catalogMap = useRef({});

  useEffect(() => {
    if (editorRef.current && !editorRef.current.innerHTML) {
      editorRef.current.innerHTML = "<p><strong>Demande d'examens complÃ©mentaires</strong></p><br/>";
    }
  }, []);

  useEffect(() => {
    if (!patient?.id) return;
    api.bilanCatalog().then(d => {
      const rows = d.rows || [];
      setCatalog(rows);
      setCategories(d.categories || []);
      const m = {}; rows.forEach(r => { m[r.id] = r; }); catalogMap.current = m;
    }).catch(() => {});
    api.patientBilans(patient.id).then(d => setBilans(d.rows || [])).catch(() => {});
    api.doctorProfile().then(prof => {
      if (!prof) return;
      // Merge with existing localStorage header: prefer localStorage (user edits) over backend
      setDocHeader(prev => {
        const merged = {
          doctor_name: prev.doctor_name || prof.name || "",
          specialty: prev.specialty || prof.specialty || "",
          phone: prev.phone || prof.phone || "",
          address: prev.address || prof.address || "",
          email: prev.email || prof.email || "",
          order_number: prev.order_number || prof.order_number || "",
          clinic: prev.clinic || prof.clinic_name || "",
          city: prev.city || prof.clinic_city || "",
          logo: prof.logo_b64 ?? prev.logo ?? "",
        };
        localStorage.setItem("ms_clinic_header", JSON.stringify(merged));
        return merged;
      });
    }).catch(() => {});
  }, [patient?.id]);

  // Live sync: when header is edited elsewhere (template editor), reflect it here
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === "ms_clinic_header" && e.newValue) {
        try { setDocHeader(JSON.parse(e.newValue)); } catch {}
      }
    };
    window.addEventListener("storage", onStorage);
    // Also poll on focus (same-tab changes don't fire storage event)
    const onFocus = () => {
      try {
        const v = JSON.parse(localStorage.getItem("ms_clinic_header") || "{}");
        setDocHeader(prev => JSON.stringify(prev) === JSON.stringify(v) ? prev : v);
      } catch {}
    };
    window.addEventListener("focus", onFocus);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("focus", onFocus); };
  }, []);

  const filtered = catalog.filter(c =>
    (!selectedCat || c.category === selectedCat) &&
    (!q || c.name.toLowerCase().includes(q.toLowerCase()))
  );

  const catColors = { Biologie: "#1d4ed8", Radiologie: "#7c3aed", Autre: "#059669" };
  const selectedBilanItems = [...selected].map(id => ({
    catalog_id: id,
    catalog_name: catalogMap.current[id]?.name || "",
    name: catalogMap.current[id]?.name || "",
    category: catalogMap.current[id]?.category || "Autre",
  }));

  function toggleExam(item) {
    // PURE state update (no side effects â€” React StrictMode runs updaters twice)
    const wasSelected = selected.has(item.id);
    const next = new Set(selected);
    if (wasSelected) next.delete(item.id); else next.add(item.id);
    setSelected(next);
    // DOM side-effects done exactly once here, guarded by existence check
    if (!editorRef.current) return;
    if (wasSelected) {
      editorRef.current.querySelector(`[data-exam-id="${item.id}"]`)?.remove();
    } else {
      // Guard: if node already exists (rare race), do NOT add again
      if (editorRef.current.querySelector(`[data-exam-id="${item.id}"]`)) return;
      const p = document.createElement("p");
      p.setAttribute("data-exam-id", String(item.id));
      p.style.cssText = "margin:3px 0;font-size:11.5pt;";
      const col = catColors[item.category] || "#374151";
      p.innerHTML = `<span style="color:${col};">&#9744;</span> <strong>${item.name}</strong>${item.category ? ` <span style="font-size:9pt;color:#9ca3af;">(${item.category})</span>` : ""}`;
      editorRef.current.appendChild(p);
      editorRef.current.scrollTop = editorRef.current.scrollHeight;
    }
  }

  async function handleAddExam() {
    if (!newExamName.trim()) return;
    try {
      const r = await api.addBilanCatalog({ name: newExamName.trim(), category: newExamCat });
      if (r.created) {
        const newItem = { id: r.id, name: r.name, category: r.category };
        setCatalog(prev => [...prev, newItem]);
        if (!categories.includes(r.category)) setCategories(prev => [...prev, r.category]);
        catalogMap.current[r.id] = newItem;
        setAddExamMsg(`âœ“ "${r.name}" ajoutÃ©`);
      } else {
        setAddExamMsg("DÃ©jÃ  en catalogue.");
      }
      setNewExamName(""); setTimeout(() => setAddExamMsg(""), 3000);
    } catch (e) { setAddExamMsg("Erreur: " + e.message); }
  }

  async function submit() {
    if (selected.size === 0) { setMsg("Choisissez au moins un examen."); return null; }
    setSaving(true); setMsg("");
    try {
      const result = await api.createBilan(patient.id, { items: selectedBilanItems, doctor_note: note });
      const d = await api.patientBilans(patient.id);
      setBilans(d.rows || []);
      setSelected(new Set());
      setNote("");
      if (editorRef.current) editorRef.current.innerHTML = "<p><strong>Demande d'examens complÃ©mentaires</strong></p><br/>";
      setMsg("Bilan crÃ©Ã© âœ“");
      setTimeout(() => setMsg(""), 3000);
      return result?.id || null;
    } catch (e) { setMsg("Erreur: " + e.message); return null; }
    finally { setSaving(false); }
  }

  async function handleDelete(bilanId) {
    if (!window.confirm("Supprimer ce bilan ?")) return;
    await api.deleteBilan(bilanId);
    setBilans(prev => prev.filter(b => b.id !== bilanId));
  }

  function printBilanId(bilanId) {
    printBilan(bilanId);
  }

  async function printCurrentEditor() {
    if (selected.size === 0) return;
    const id = await submit();
    if (id) {
      printBilan(id);
    }
  }

  function exec(cmd, val = null) { editorRef.current?.focus(); document.execCommand(cmd, false, val); }

  return (
    <div className="bilan-word-layout">
      {/* LEFT â€” catalog sidebar */}
      <aside className="bilan-sidebar">
        <div className="bilan-sidebar__title"><FlaskConical size={15} /> Examens {selected.size > 0 && <span className="bilan-count-badge">{selected.size}</span>}</div>
        <div className="bilan-cats">
          {categories.map(cat => (
            <button key={cat} className={`bilan-cat-btn${selectedCat === cat ? " is-active" : ""}`}
              style={selectedCat === cat ? { background: catColors[cat] || "#64748b", borderColor: catColors[cat] || "#64748b" } : {}}
              onClick={() => setSelectedCat(cat)}>{cat}</button>
          ))}
          <button className={`bilan-cat-btn${!selectedCat ? " is-active" : ""}`}
            style={!selectedCat ? { background: "#64748b", borderColor: "#64748b" } : {}}
            onClick={() => setSelectedCat("")}>Tous</button>
        </div>
        <div className="bilan-search">
          <Search size={13} style={{ color: "#94a3b8", flexShrink: 0 }} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Rechercher un examenâ€¦" />
        </div>
        <div className="bilan-exam-list">
          {filtered.map(item => (
            <label key={item.id} className={`bilan-exam-item${selected.has(item.id) ? " is-checked" : ""}`}
              style={selected.has(item.id) ? { borderColor: (catColors[item.category] || "#3b82f6") + "80", background: (catColors[item.category] || "#3b82f6") + "0d" } : {}}>
              <input type="checkbox" checked={selected.has(item.id)} onChange={() => toggleExam(item)} style={{ accentColor: catColors[item.category] || "#3b82f6", flexShrink: 0 }} />
              <span>{item.name}</span>
            </label>
          ))}
          {filtered.length === 0 && <p className="bilan-empty">Aucun examen trouvÃ©.</p>}
        </div>
        {/* â”€â”€ Add new exam to catalog â”€â”€ */}
        <div style={{ borderTop: "1px solid #e2e8f0", marginTop: 6, paddingTop: 8 }}>
          <div style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#374151", marginBottom: 5, display: "flex", alignItems: "center", gap: 5 }}>
            <PlusCircle size={12} /> Nouvel examen
          </div>
          <input value={newExamName} onChange={e => setNewExamName(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleAddExam()}
            placeholder="Nom de l'examenâ€¦"
            style={{ width: "100%", padding: "5px 7px", border: "1px solid #cbd5e1", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", marginBottom: 4, boxSizing: "border-box" }} />
          <div style={{ display: "flex", gap: 5 }}>
            <select value={newExamCat} onChange={e => setNewExamCat(e.target.value)}
              style={{ flex: 1, padding: "4px 6px", border: "1px solid #cbd5e1", borderRadius: 6, fontSize: "calc(11px + var(--app-text-bump))" }}>
              {[...new Set([...categories, "Biologie","Imagerie","Cardiologie","Autre"])].map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <button onClick={handleAddExam} disabled={!newExamName.trim()}
              style={{ padding: "4px 10px", background: "#1d4ed8", color: "#fff", border: "none", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, cursor: "pointer" }}>+</button>
          </div>
          {addExamMsg && <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: addExamMsg.startsWith("âœ“") ? "#059669" : "#ef4444", marginTop: 3 }}>{addExamMsg}</div>}
        </div>
        <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder="Note pour le laboâ€¦" className="bilan-note-input" />
        <button onClick={submit} disabled={saving || selected.size === 0} className="bilan-submit-btn">
          {saving ? "Enregistrementâ€¦" : `Enregistrer (${selected.size} examen${selected.size > 1 ? "s" : ""})`}
        </button>
        {msg && <div className={`bilan-msg${msg.startsWith("Erreur") ? " is-error" : ""}`}>{msg}</div>}
      </aside>

      {/* MAIN â€” Word editor */}
      <div className="bilan-editor-main">
        <div className="bilan-tabs">
          <button className={`bilan-tab-btn${tab === "editor" ? " is-active" : ""}`} onClick={() => setTab("editor")}><Edit3 size={13} /> RÃ©diger</button>
          <button className={`bilan-tab-btn${tab === "history" ? " is-active" : ""}`} onClick={() => setTab("history")}><ClipboardList size={13} /> Historique ({bilans.length})</button>
        </div>

        {tab === "editor" ? (
          <>
            <div className="bilan-toolbar">
              <button className="bilan-print-btn" onClick={submit} disabled={saving || selected.size === 0}><Save size={13} /> Enregistrer</button>
              <button className="bilan-print-btn" onClick={printCurrentEditor} disabled={selected.size === 0}><Printer size={13} /> Imprimer A5</button>
            </div>
            <TemplateRenderPreview patient={patient} category="bilan" bilanItems={selectedBilanItems} note={note} />
            {false && <>
            <div className="bilan-toolbar">
              <div className="bilan-toolbar__grp">
                <button title="Gras" onMouseDown={e => { e.preventDefault(); exec("bold"); }}><Bold size={13} /></button>
                <button title="Italique" onMouseDown={e => { e.preventDefault(); exec("italic"); }}><Italic size={13} /></button>
                <button title="SoulignÃ©" onMouseDown={e => { e.preventDefault(); exec("underline"); }}><Underline size={13} /></button>
              </div>
              <div className="bilan-toolbar__div" />
              <div className="bilan-toolbar__grp">
                <button title="Gauche" onMouseDown={e => { e.preventDefault(); exec("justifyLeft"); }}><AlignLeft size={13} /></button>
                <button title="Centrer" onMouseDown={e => { e.preventDefault(); exec("justifyCenter"); }}><AlignCenter size={13} /></button>
                <button title="Droite" onMouseDown={e => { e.preventDefault(); exec("justifyRight"); }}><AlignRight size={13} /></button>
              </div>
              <div className="bilan-toolbar__div" />
              <div className="bilan-toolbar__grp">
                <button title="Liste" onMouseDown={e => { e.preventDefault(); exec("insertUnorderedList"); }}><List size={13} /></button>
                <button title="Effacer tout" onMouseDown={e => { e.preventDefault(); if (window.confirm("Effacer tout le contenu ?")) { editorRef.current.innerHTML = "<p><strong>Demande d'examens complÃ©mentaires</strong></p><br/>"; setSelected(new Set()); }}} style={{ color: "#ef4444" }}><Trash2 size={13} /></button>
              </div>
              <div style={{ flex: 1 }} />
              <button className="bilan-print-btn" onClick={printCurrentEditor} disabled={selected.size === 0}><Printer size={13} /> Imprimer</button>
            </div>

            <div className="bilan-a4-wrap">
             <div className="bilan-a5-page">
              {/* Live A5 header preview */}
              <div className="bilan-a4-hdr">
                <div className="bilan-a4-hdr__left">
                  <div className="bilan-a4-name">{docHeader.doctor_name || "Dr. MÃ©decin"}</div>
                  <div className="bilan-a4-spec">{docHeader.specialty || ""}</div>
                  {docHeader.order_number && <div className="bilan-a4-ordre">NÂ° d'ordre : {docHeader.order_number}</div>}
                </div>
                {docHeader.logo && (
                  <div className="bilan-a4-hdr__center">
                    <img src={docHeader.logo} alt="logo" style={{ maxHeight: 55, maxWidth: 65, objectFit: "contain" }} />
                  </div>
                )}
                <div className="bilan-a4-hdr__right">
                  <div>Date : <strong>{new Date().toLocaleDateString("fr-DZ")}</strong></div>
                  {patient?.nom && <div>Nom : <strong>{(patient.nom || "").toUpperCase()}</strong></div>}
                  {patient?.prenom && <div>PrÃ©nom : <strong>{patient.prenom}</strong></div>}
                  {patient?.age != null && <div>Age : <strong>{patient.age} ans</strong></div>}
                </div>
              </div>
              <div className="bilan-a4-sep" />
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", margin: "6px 0 8px", fontFamily: "'Times New Roman', serif" }}>
                <div style={{ fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", padding: "4px 24px", border: "2px solid #000" }}>Demande d'examens complÃ©mentaires</div>
              </div>
              <div ref={editorRef} className="bilan-a4-body" contentEditable suppressContentEditableWarning spellCheck={false} />
              <DocSignatureBlock />
             </div>
            </div>
            </>}
          </>
        ) : (
          <div className="bilan-history">
            {bilans.length === 0 && <p style={{ color: "#94a3b8", fontSize: "calc(13px + var(--app-text-bump))", textAlign: "center", padding: 24 }}>Aucun bilan enregistrÃ©.</p>}
            {bilans.map(b => (
              <div key={b.id} className="bilan-history-item">
                <div className="bilan-history-item__hdr" onClick={() => setExpanded(expanded === b.id ? null : b.id)}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontWeight: 700, fontSize: "calc(13px + var(--app-text-bump))" }}>{new Date(b.requested_date).toLocaleDateString("fr-FR")}</span>
                    <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b" }}>{(b.items || []).length} examen(s)</span>
                    <span style={{ fontSize: "calc(11px + var(--app-text-bump))", padding: "2px 8px", borderRadius: 12, fontWeight: 600, background: b.status === "done" ? "#d1fae5" : "#eff6ff", color: b.status === "done" ? "#059669" : "#2563eb" }}>
                      {b.status === "done" ? "TerminÃ©" : "DemandÃ©"}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button onClick={e => { e.stopPropagation(); printBilanId(b.id); }} title="Imprimer" style={{ border: "none", background: "none", cursor: "pointer", color: "#3b82f6" }}><Printer size={15} /></button>
                    <button onClick={e => { e.stopPropagation(); handleDelete(b.id); }} title="Supprimer" style={{ border: "none", background: "none", cursor: "pointer", color: "#ef4444" }}><Trash2 size={15} /></button>
                  </div>
                </div>
                {expanded === b.id && (
                  <div style={{ padding: "8px 12px 10px" }}>
                    {b.doctor_note && <p style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b", marginBottom: 6 }}>Note: {b.doctor_note}</p>}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {(b.items || []).map(it => (
                        <span key={it.id} style={{ fontSize: "calc(12px + var(--app-text-bump))", padding: "2px 10px", borderRadius: 12, background: (catColors[it.category] || "#64748b") + "18", border: `1px solid ${(catColors[it.category] || "#64748b") + "40"}`, color: catColors[it.category] || "#475569" }}>
                          {it.catalog_name || it.custom_name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}


function PlusMenu({ activeTab, setActiveTab, groups, labelOf }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const isInPlus = groups.some(g => g.items.includes(activeTab));
  return (
    <div style={{ position: "relative", marginLeft: "auto" }} ref={ref}>
      <button onClick={() => setOpen(o => !o)}
        style={{
          padding: "14px 16px", border: "none", background: "transparent",
          fontSize: "calc(14px + var(--app-text-bump))", fontWeight: isInPlus ? 600 : 500,
          color: isInPlus ? "#0f172a" : "#64748b",
          borderBottom: isInPlus ? "2px solid #3b82f6" : "2px solid transparent",
          marginBottom: -1, cursor: "pointer",
          display: "inline-flex", alignItems: "center", gap: 5,
        }}>
        Plus <span style={{ fontSize: "calc(10px + var(--app-text-bump))", opacity: .7 }}>â–¾</span>
      </button>
      {open && (
        <div style={{
          position: "absolute", right: 0, top: "calc(100% + 4px)",
          background: "#fff", border: "1px solid #eef2f7",
          borderRadius: 12, boxShadow: "0 8px 28px rgba(15,23,42,.08)",
          minWidth: 240, padding: 6, zIndex: 50,
        }}>
          {groups.map((g, gi) => (
            <div key={g.title} style={gi > 0 ? { marginTop: 6, paddingTop: 6, borderTop: "1px solid #f1f5f9" } : {}}>
              <div style={{ padding: "4px 10px", fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: ".5px" }}>
                {g.title}
              </div>
              {g.items.map(id => {
                const isActive = activeTab === id;
                return (
                  <button key={id} onClick={() => { setActiveTab(id); setOpen(false); }}
                    style={{
                      display: "block", width: "100%", textAlign: "left",
                      padding: "8px 12px", border: "none", borderRadius: 6,
                      background: isActive ? "#eff6ff" : "transparent",
                      color: isActive ? "#1d4ed8" : "#0f172a",
                      fontSize: "calc(13px + var(--app-text-bump))", fontWeight: isActive ? 600 : 500,
                      cursor: "pointer",
                    }}
                    onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = "#f8fafc"; }}
                    onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = "transparent"; }}>
                    {labelOf(id)}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// ReglementPanel â€” patient payments / caisse view. Fetches real visits with
// fee/paid/mode_paiement from /api/patients/{id}/payments.
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function CaisseHistoryPanel({ patient }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!patient?.id) return;
    setLoading(true); setError("");
    api.patientPayments(patient.id)
      .then((d) => setData(d))
      .catch((e) => setError(`Impossible de charger les reglements: ${e.message}`))
      .finally(() => setLoading(false));
  }, [patient?.id]);

  if (!patient?.id) return (
    <div style={{ padding: 28, textAlign: "center", color: "#94a3b8", fontStyle: "italic", background: "#fff", borderRadius: 12, border: "1px solid #eef2f7" }}>
      Aucun patient selectionne.
    </div>
  );
  if (loading) return <div style={{ padding: 30, textAlign: "center", color: "#94a3b8" }}><Loader2 size={22} className="imp-spin" /></div>;
  if (error) return <div style={{ padding: "14px 18px", background: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b", borderRadius: 10 }}>{error}</div>;

  const rows = data?.rows || [];
  const totalFee = data?.total_fee || 0;
  const totalPaid = data?.total_paid || 0;
  const totalUnpaid = data?.total_unpaid || 0;

  const fmt = (n) => `${(n || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DA`;
  const statusBadge = (s) => {
    const map = {
      paid:    { label: "Paye",   color: "#065f46", bg: "#ecfdf5" },
      partial: { label: "Partiel", color: "#92400e", bg: "#fffbeb" },
      pending: { label: "Impaye", color: "#991b1b", bg: "#fef2f2" },
    }[s] || { label: s || "-", color: "#475569", bg: "#f1f5f9" };
    return <span style={{ fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, padding: "2px 8px", borderRadius: 20, color: map.color, background: map.bg }}>{map.label}</span>;
  };

  return (
    <div style={{ maxWidth: 1180, margin: "0 auto" }}>
      <div style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontSize: "calc(20px + var(--app-text-bump))", fontWeight: 600, color: "#0f172a" }}>Caisse â€” Historique des paiements</h2>
        <div style={{ marginTop: 3, fontSize: "calc(13px + var(--app-text-bump))", color: "#64748b" }}>
          {patient.nom} {patient.prenom} Â· {rows.length} consultation{rows.length > 1 ? "s" : ""}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12, marginBottom: 16 }}>
        <TotalCard label="Total honoraires" value={fmt(totalFee)} tone="blue" />
        <TotalCard label="Total paye" value={fmt(totalPaid)} tone="green" />
        <TotalCard label="Reste a payer" value={fmt(totalUnpaid)} tone={totalUnpaid > 0 ? "red" : "green"} />
      </div>

      {rows.length === 0 ? (
        <div style={{ background: "#fff", border: "1px dashed #cbd5e1", borderRadius: 12, padding: "40px 20px", textAlign: "center" }}>
          <CreditCard size={32} color="#cbd5e1" style={{ marginBottom: 10 }} />
          <div style={{ fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 600, color: "#475569" }}>Aucun reglement enregistre</div>
        </div>
      ) : (
        <div style={{ background: "#fff", border: "1px solid #eef2f7", borderRadius: 12, overflow: "hidden" }}>
          <div style={{ display: "grid", gridTemplateColumns: "100px 1fr 120px 100px 100px 100px 110px 100px", padding: "10px 16px", borderBottom: "1px solid #eef2f7", background: "#f8fafc", fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: ".4px" }}>
            <div>Date</div>
            <div>Motif / Acte</div>
            <div>Type</div>
            <div style={{ textAlign: "right" }}>Honoraires</div>
            <div style={{ textAlign: "right" }}>Paye</div>
            <div style={{ textAlign: "right" }}>Reste</div>
            <div>Mode</div>
            <div style={{ textAlign: "center" }}>Statut</div>
          </div>
          {rows.map((r) => {
            const fee = r.montant || r.visit_fee || 0;
            const paid = r.paye || r.fee_paid || 0;
            const remaining = Math.max(fee - paid, 0);
            return (
              <div key={r.id} style={{ display: "grid", gridTemplateColumns: "100px 1fr 120px 100px 100px 100px 110px 100px", padding: "11px 16px", borderBottom: "1px solid #f8fafc", fontSize: "calc(13px + var(--app-text-bump))", alignItems: "center" }}>
                <div style={{ color: "#475569" }}>{(r.date_visite || "").slice(0, 10)}</div>
                <div style={{ color: "#0f172a", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.motif || r.acte || "Consultation"}</div>
                <div style={{ color: "#64748b", fontSize: "calc(12px + var(--app-text-bump))" }}>{r.type_acte || r.visit_type || "-"}</div>
                <div style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{fmt(fee)}</div>
                <div style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: "#059669" }}>{fmt(paid)}</div>
                <div style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: remaining > 0 ? "#dc2626" : "#94a3b8", fontWeight: remaining > 0 ? 600 : 400 }}>{fmt(remaining)}</div>
                <div style={{ color: "#475569", fontSize: "calc(12px + var(--app-text-bump))" }}>{r.mode_paiement || "-"}</div>
                <div style={{ textAlign: "center" }}>{statusBadge(r.statut || r.payment_status)}</div>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ marginTop: 12, fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b", display: "flex", alignItems: "center", gap: 6 }}>
        <Info size={12} /> Historique complet de tous les paiements du patient.
      </div>
    </div>
  );
}

function ReglementPanelV2({ patient, onPaymentUpdated }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [visitTypes, setVisitTypes] = useState([]);
  const [editForm, setEditForm] = useState({ visit_type: "", visit_fee: "", fee_paid: "", mode_paiement: "" });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const lastSavedPaymentRef = useRef("");
  const paymentSaveInFlightRef = useRef(false);
  const lastSavedPastPaymentRef = useRef("");
  const pastPaymentSaveInFlightRef = useRef(false);
  const [editingPastId, setEditingPastId] = useState(null);
  const [pastEditForm, setPastEditForm] = useState(null);
  const [pastEditMsg, setPastEditMsg] = useState("");
  const [pastEditSaving, setPastEditSaving] = useState(false);
  const editFormRef = useRef(editForm);
  const pastEditFormRef = useRef(pastEditForm);
  const currentVisitIdRef = useRef(null);
  const editingPastIdRef = useRef(editingPastId);
  const emptyPaymentForm = { visit_type: "", visit_fee: "", fee_paid: "", mode_paiement: "" };
  const makeEmptyPaymentForm = () => ({ ...emptyPaymentForm });
  const paymentSnapshot = (form) => JSON.stringify(form || emptyPaymentForm);
  const paymentFormHasContent = (form) =>
    !!String(form?.visit_type || "").trim() ||
    Number(form?.visit_fee) > 0 ||
    Number(form?.fee_paid) > 0 ||
    !!String(form?.mode_paiement || "").trim();
  editFormRef.current = editForm;
  pastEditFormRef.current = pastEditForm;
  editingPastIdRef.current = editingPastId;
  const isVisitSettled = (row) => {
    const fee = Number(row?.montant ?? row?.visit_fee) || 0;
    const paid = Number(row?.paye ?? row?.fee_paid) || 0;
    return fee > 0 && paid >= fee;
  };
  const hasPayment = (row) => (Number(row?.paye ?? row?.fee_paid) || 0) > 0;
  const hasReglementData = (row) =>
    Number(row?.montant ?? row?.visit_fee) > 0 ||
    hasPayment(row) ||
    !!String(row?.mode_paiement || "").trim();
  const isCurrentPaymentCandidate = (row) => !hasReglementData(row);

  async function loadData({ quiet = false } = {}) {
    if (!patient?.id) return;
    if (!quiet) setLoading(true);
    setError("");
    try {
      const d = await api.patientPayments(patient.id);
      setData(d);
      return d;
    } catch (e) {
      setError(`Impossible de charger: ${e.message}`);
      return null;
    } finally {
      if (!quiet) setLoading(false);
    }
  }

  useEffect(() => {
    const empty = makeEmptyPaymentForm();
    setEditForm(empty);
    lastSavedPaymentRef.current = paymentSnapshot(empty);
    setMsg("");
    loadData();
  }, [patient?.id]);
  useEffect(() => { api.visitTypes().then(d => setVisitTypes(d.rows || [])).catch(() => {}); }, []);

  const rows = data?.rows || [];
  const currentVisit = rows.find(isCurrentPaymentCandidate) || null;
  const currentVisitId = currentVisit?.id ?? null;
  currentVisitIdRef.current = currentVisitId;
  const feeParsed = parseFloat(editForm.visit_fee) || 0;
  const paidParsed = parseFloat(editForm.fee_paid) || 0;

  async function saveCurrentPayment() {
    const visitId = currentVisitIdRef.current;
    const draft = editFormRef.current || emptyPaymentForm;
    if (paymentSaveInFlightRef.current) return;
    if (!paymentFormHasContent(draft)) {
      setMsg("Rien a enregistrer");
      setTimeout(() => setMsg(""), 2000);
      return;
    }
    const snapNow = paymentSnapshot(draft);
    if (snapNow === lastSavedPaymentRef.current) return;
    paymentSaveInFlightRef.current = true;
    setSaving(true);
    setMsg("");
    try {
      const visitFee = parseFloat(draft.visit_fee) || 0;
      const paidValue = parseFloat(draft.fee_paid) || 0;
      const paymentPayload = {
        visit_fee: visitFee,
        fee_paid: paidValue,
        mode_paiement: draft.mode_paiement || "",
        visit_type: draft.visit_type || "",
      };
      if (visitId) {
        await api.updateVisitPayment(visitId, paymentPayload);
      } else {
        await api.createVisit(patient.id, buildVisitPayload({
          ...makeBlankVisit(),
          motif: draft.visit_type || "Reglement",
          visit_type: draft.visit_type || "",
          visit_fee: visitFee,
          fee_paid: paidValue,
          mode_paiement: draft.mode_paiement || "",
          payment_status: "pending",
        }));
      }
      setMsg("Enregistre");
      const empty = makeEmptyPaymentForm();
      setEditForm(empty);
      editFormRef.current = empty;
      lastSavedPaymentRef.current = paymentSnapshot(empty);
      await loadData({ quiet: true });
      await onPaymentUpdated?.();
      setTimeout(() => setMsg(""), 3000);
    } catch (e) {
      setMsg(`Erreur: ${e.message}`);
    } finally {
      paymentSaveInFlightRef.current = false;
      setSaving(false);
    }
  }

  async function savePastPayment() {
    const visitId = editingPastIdRef.current;
    const draft = pastEditFormRef.current;
    if (!visitId || !draft) return;
    if (pastPaymentSaveInFlightRef.current) return;
    const snapNow = paymentSnapshot(draft);
    if (snapNow === lastSavedPastPaymentRef.current) return;
    pastPaymentSaveInFlightRef.current = true;
    setPastEditSaving(true);
    setPastEditMsg("");
    try {
      await api.updateVisitPayment(visitId, {
        visit_fee: parseFloat(draft.visit_fee) || 0,
        fee_paid: parseFloat(draft.fee_paid) || 0,
        visit_type: draft.visit_type,
        mode_paiement: draft.mode_paiement,
      });
      lastSavedPastPaymentRef.current = snapNow;
      setPastEditMsg("Enregistre");
      const draftStillMatchesSavedRequest = paymentSnapshot(pastEditFormRef.current) === snapNow;
      const refreshed = await loadData({ quiet: true });
      const updatedRow = refreshed?.rows?.find((r) => r.id === visitId);
      if (updatedRow && draftStillMatchesSavedRequest) {
        const synced = {
          visit_type: updatedRow.type_consultation || updatedRow.visit_type || "",
          visit_fee: String(updatedRow.montant ?? updatedRow.visit_fee ?? "0"),
          fee_paid: String(updatedRow.paye ?? updatedRow.fee_paid ?? "0"),
          mode_paiement: updatedRow.mode_paiement || "",
        };
        setPastEditForm(synced);
        lastSavedPastPaymentRef.current = paymentSnapshot(synced);
      }
      await onPaymentUpdated?.();
      setTimeout(() => setPastEditMsg(""), 3000);
    } catch (e) {
      setPastEditMsg(`Erreur: ${e.message}`);
    } finally {
      pastPaymentSaveInFlightRef.current = false;
      setPastEditSaving(false);
    }
  }

  function startPastEdit(row) {
    const initial = {
      visit_type: row.type_consultation || row.visit_type || "",
      visit_fee: String(row.montant ?? row.visit_fee ?? "0"),
      fee_paid: String(row.paye ?? row.fee_paid ?? "0"),
      mode_paiement: row.mode_paiement || "",
    };
    setEditingPastId(row.id);
    setPastEditForm(initial);
    lastSavedPastPaymentRef.current = paymentSnapshot(initial);
    setPastEditMsg("");
  }

  function cancelPastEdit() {
    setEditingPastId(null);
    setPastEditForm(null);
    setPastEditMsg("");
    lastSavedPastPaymentRef.current = "";
  }

  function onPastVisitTypeChange(val) {
    setPastEditForm((f) => {
      const vt = visitTypes.find((t) => t.name === val);
      return { ...f, visit_type: val, visit_fee: vt?.price != null ? String(vt.price) : f.visit_fee };
    });
  }

  if (!patient?.id) {
    return (
      <div style={{ padding: 28, textAlign: "center", color: "#94a3b8", fontStyle: "italic", background: "#fff", borderRadius: 12, border: "1px solid #eef2f7" }}>
        Aucun patient selectionne.
      </div>
    );
  }
  if (loading) return <div style={{ padding: 30, textAlign: "center", color: "#94a3b8" }}><Loader2 size={22} className="imp-spin" /></div>;
  if (error) return <div style={{ padding: "14px 18px", background: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b", borderRadius: 10 }}>{error}</div>;

  const pastReglements = rows.filter((row) => !currentVisit || row.id !== currentVisit.id);
  const fmt = (n) => `${(n || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DA`;
  const statusBadge = (s) => {
    const map = {
      paid: { label: "Paye", color: "#065f46", bg: "#ecfdf5" },
      partial: { label: "Partiel", color: "#92400e", bg: "#fffbeb" },
      pending: { label: "Impaye", color: "#991b1b", bg: "#fef2f2" },
    }[s] || { label: s || "-", color: "#475569", bg: "#f1f5f9" };
    return <span style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, padding: "3px 10px", borderRadius: 20, color: map.color, background: map.bg }}>{map.label}</span>;
  };

  const reste = Math.max(feeParsed - paidParsed, 0);
  const canSaveCurrentPayment = paymentFormHasContent(editForm) && !saving;

  function onVisitTypeChange(val) {
    setEditForm(f => {
      const vt = visitTypes.find(t => t.name === val);
      return { ...f, visit_type: val, visit_fee: vt?.price != null ? String(vt.price) : f.visit_fee };
    });
  }

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto" }}>
      <section style={{ background: "#fff", border: "1px solid #eef2f7", borderRadius: 10, padding: "16px 20px" }}>
          {/* All fields in a single row */}
          <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr 1fr 1fr", gap: 10, marginBottom: 12 }}>
            <div>
              <label style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: 4 }}>Type de visite</label>
              <select value={editForm.visit_type} onChange={(e) => onVisitTypeChange(e.target.value)}
                style={{ width: "100%", padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", background: "#fafbfc", outline: "none" }}>
                <option value="">-</option>
                {visitTypes.map(vt => <option key={vt.id} value={vt.name}>{vt.name} {vt.price ? `(${vt.price})` : ""}</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: 4 }}>Tarif (DA)</label>
              <input type="number" value={editForm.visit_fee} onChange={(e) => setEditForm(f => ({ ...f, visit_fee: e.target.value }))}
                style={{ width: "100%", padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", background: "#fafbfc", outline: "none" }} />
            </div>
            <div>
              <label style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: 4 }}>Paye (DA)</label>
              <input type="number" value={editForm.fee_paid} onChange={(e) => setEditForm(f => ({ ...f, fee_paid: e.target.value }))}
                style={{ width: "100%", padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", background: "#fafbfc", outline: "none" }} />
            </div>
            <div>
              <label style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: 4 }}>Reste</label>
              <div style={{ padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", background: "#f8fafc", fontWeight: 700, color: reste > 0 ? "#dc2626" : "#059669" }}>
                {fmt(reste)}
              </div>
            </div>
            <div>
              <label style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: 4 }}>Mode paiement</label>
              <select value={editForm.mode_paiement} onChange={(e) => setEditForm(f => ({ ...f, mode_paiement: e.target.value }))}
                style={{ width: "100%", padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", background: "#fafbfc", outline: "none" }}>
                <option value="">-</option>
                {["Especes", "Cheque", "Virement", "Carte", "Gratuit"].map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
          </div>
          {/* Actions: statut Ã  gauche, enregistrer Ã  droite */}
          <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%" }}>
            {currentVisit ? statusBadge(currentVisit.statut) : null}
            {msg && (
              <span style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, padding: "4px 10px", borderRadius: 5, color: msg.startsWith("Erreur") ? "#dc2626" : "#059669", background: msg.startsWith("Erreur") ? "#fef2f2" : "#f0fdf4" }}>
                {msg}
              </span>
            )}
            <button
              type="button"
              onClick={saveCurrentPayment}
              disabled={!canSaveCurrentPayment}
              style={{
                marginLeft: "auto",
                padding: "7px 14px",
                border: "1px solid #bfdbfe",
                borderRadius: 7,
                fontSize: "calc(12px + var(--app-text-bump))",
                fontWeight: 700,
                background: canSaveCurrentPayment ? "#2563eb" : "#f1f5f9",
                color: canSaveCurrentPayment ? "#fff" : "#94a3b8",
                cursor: canSaveCurrentPayment ? "pointer" : "not-allowed",
                display: "flex",
                alignItems: "center",
                gap: 5,
                flexShrink: 0,
              }}
            >
              <Save size={12} /> {saving ? "Enregistrement..." : "Enregistrer"}
            </button>
          </div>
        </section>
      <section style={{ background: "#fff", border: "1px solid #eef2f7", borderRadius: 10, marginTop: 14, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", borderBottom: "1px solid #eef2f7", background: "#f8fafc" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 800, color: "#0f172a" }}>Reglements enregistres</h3>
            <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b", marginTop: 2 }}>
              Historique des paiements. Utilisez Modifier pour corriger le type de visite ou le tarif deja enregistre.
            </div>
          </div>
          <span style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#475569", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 999, padding: "3px 9px" }}>
            {pastReglements.length}
          </span>
        </div>
        {pastReglements.length === 0 ? (
          <div style={{ padding: "22px 16px", textAlign: "center", color: "#94a3b8", fontSize: "calc(12.5px + var(--app-text-bump))" }}>
            Aucun reglement enregistre pour le moment.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "calc(12px + var(--app-text-bump))" }}>
              <thead>
                <tr style={{ background: "#fff" }}>
                  {["Date", "Visite", "Montant", "Paye", "Reste", "Mode", "Statut", ""].map((h) => (
                    <th key={h || "actions"} style={{ padding: "9px 12px", textAlign: h === "Montant" || h === "Paye" || h === "Reste" ? "right" : "left", color: "#64748b", fontSize: "calc(10px + var(--app-text-bump))", textTransform: "uppercase", borderBottom: "1px solid #eef2f7" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pastReglements.map((row) => {
                  const isEditing = editingPastId === row.id;
                  const pastFee = isEditing && pastEditForm
                    ? parseFloat(pastEditForm.visit_fee) || 0
                    : Number(row.montant ?? row.visit_fee) || 0;
                  const pastPaid = isEditing && pastEditForm
                    ? parseFloat(pastEditForm.fee_paid) || 0
                    : Number(row.paye ?? row.fee_paid) || 0;
                  const pastReste = Math.max(pastFee - pastPaid, 0);
                  return (
                    <React.Fragment key={row.id}>
                      <tr style={isEditing ? { background: "#f8fafc" } : undefined}>
                        <td style={{ padding: "10px 12px", borderBottom: "1px solid #f1f5f9", color: "#475569" }}>{String(row.date_visite || "").slice(0, 10)}</td>
                        <td style={{ padding: "10px 12px", borderBottom: "1px solid #f1f5f9", color: "#0f172a", fontWeight: 600 }}>{row.type_consultation || row.visit_type || "Consultation"}</td>
                        <td style={{ padding: "10px 12px", borderBottom: "1px solid #f1f5f9", textAlign: "right" }}>{fmt(row.montant || row.visit_fee)}</td>
                        <td style={{ padding: "10px 12px", borderBottom: "1px solid #f1f5f9", textAlign: "right", color: "#059669", fontWeight: 700 }}>{fmt(row.paye || row.fee_paid)}</td>
                        <td style={{ padding: "10px 12px", borderBottom: "1px solid #f1f5f9", textAlign: "right", color: (row.reste || 0) > 0 ? "#dc2626" : "#059669" }}>{fmt(row.reste || 0)}</td>
                        <td style={{ padding: "10px 12px", borderBottom: "1px solid #f1f5f9", color: "#475569" }}>{row.mode_paiement || "-"}</td>
                        <td style={{ padding: "10px 12px", borderBottom: "1px solid #f1f5f9" }}>{statusBadge(row.statut || row.payment_status)}</td>
                        <td style={{ padding: "10px 12px", borderBottom: "1px solid #f1f5f9", textAlign: "right", whiteSpace: "nowrap" }}>
                          {!isEditing ? (
                            <button
                              type="button"
                              onClick={() => startPastEdit(row)}
                              style={{
                                padding: "5px 10px",
                                border: "1px solid #e2e8f0",
                                borderRadius: 6,
                                fontSize: "calc(11px + var(--app-text-bump))",
                                fontWeight: 600,
                                background: "#fff",
                                color: "#2563eb",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                              }}
                            >
                              <Pencil size={11} /> Modifier
                            </button>
                          ) : null}
                        </td>
                      </tr>
                      {isEditing && pastEditForm && (
                        <tr>
                          <td colSpan={8} style={{ padding: "12px 14px", borderBottom: "2px solid #e2e8f0", background: "#f8fafc" }}>
                            <div style={{ fontSize: "calc(10.5px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", marginBottom: 8 }}>
                              Correction du reglement du {String(row.date_visite || "").slice(0, 10)}
                            </div>
                            <div style={{ display: "grid", gridTemplateColumns: "minmax(170px, 1.4fr) repeat(4, minmax(110px, 1fr)) auto", gap: 10, alignItems: "end" }}>
                              <div>
                                <label style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: 4 }}>Type de visite</label>
                                <select
                                  value={pastEditForm.visit_type}
                                  onChange={(e) => onPastVisitTypeChange(e.target.value)}
                                  style={{ width: "100%", padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", background: "#fff", outline: "none" }}
                                >
                                  <option value="">-</option>
                                  {visitTypes.map((vt) => (
                                    <option key={vt.id} value={vt.name}>{vt.name} {vt.price ? `(${vt.price})` : ""}</option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: 4 }}>Tarif (DA)</label>
                                <input
                                  type="number"
                                  value={pastEditForm.visit_fee}
                                  onChange={(e) => setPastEditForm((f) => ({ ...f, visit_fee: e.target.value }))}
                                  style={{ width: "100%", padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", background: "#fff", outline: "none" }}
                                />
                              </div>
                              <div>
                                <label style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: 4 }}>Paye (DA)</label>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={pastEditForm.fee_paid}
                                  onChange={(e) => setPastEditForm((f) => f ? ({ ...f, fee_paid: e.target.value }) : f)}
                                  style={{ width: "100%", padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", background: "#fff", outline: "none" }}
                                />
                              </div>
                              <div>
                                <label style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: 4 }}>Reste (DA)</label>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={pastReste}
                                  onChange={(e) => setPastEditForm((f) => {
                                    if (!f) return f;
                                    const nextFee = parseFloat(f.visit_fee) || 0;
                                    const nextRest = Math.max(parseFloat(e.target.value) || 0, 0);
                                    return { ...f, fee_paid: String(Math.max(nextFee - nextRest, 0)) };
                                  })}
                                  style={{ width: "100%", padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", background: "#fff", fontWeight: 700, color: pastReste > 0 ? "#dc2626" : "#059669", outline: "none" }}
                                />
                              </div>
                              <div>
                                <label style={{ fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", textTransform: "uppercase", display: "block", marginBottom: 4 }}>Mode paiement</label>
                                <select
                                  value={pastEditForm.mode_paiement}
                                  onChange={(e) => setPastEditForm((f) => f ? ({ ...f, mode_paiement: e.target.value }) : f)}
                                  style={{ width: "100%", padding: "7px 10px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", background: "#fff", outline: "none" }}
                                >
                                  <option value="">-</option>
                                  {["Especes", "Cheque", "Virement", "Carte", "Gratuit"].map((option) => <option key={option} value={option}>{option}</option>)}
                                </select>
                              </div>
                              <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
                                {pastEditMsg && (
                                  <span style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, color: pastEditMsg.startsWith("Erreur") ? "#dc2626" : "#059669" }}>
                                    {pastEditMsg}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={savePastPayment}
                                  disabled={pastEditSaving || paymentSnapshot(pastEditForm) === lastSavedPastPaymentRef.current}
                                  style={{
                                    padding: "7px 12px",
                                    border: "1px solid #bfdbfe",
                                    borderRadius: 6,
                                    fontSize: "calc(11px + var(--app-text-bump))",
                                    fontWeight: 700,
                                    background: pastEditSaving || paymentSnapshot(pastEditForm) === lastSavedPastPaymentRef.current ? "#f1f5f9" : "#2563eb",
                                    color: pastEditSaving || paymentSnapshot(pastEditForm) === lastSavedPastPaymentRef.current ? "#94a3b8" : "#fff",
                                    cursor: pastEditSaving || paymentSnapshot(pastEditForm) === lastSavedPastPaymentRef.current ? "not-allowed" : "pointer",
                                  }}
                                >
                                  {pastEditSaving ? "Enregistrement..." : "Enregistrer"}
                                </button>
                                <button
                                  type="button"
                                  onClick={cancelPastEdit}
                                  style={{ padding: "7px 12px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, background: "#fff", color: "#64748b", cursor: "pointer" }}
                                >
                                  Fermer
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function TotalCard({ label, value, tone }) {
  const tones = {
    blue:  { bg: "#eff6ff", color: "#1d4ed8", border: "#bfdbfe" },
    green: { bg: "#ecfdf5", color: "#065f46", border: "#a7f3d0" },
    red:   { bg: "#fef2f2", color: "#991b1b", border: "#fecaca" },
  }[tone] || { bg: "#f8fafc", color: "#0f172a", border: "#eef2f7" };
  return (
    <div style={{ background: tones.bg, border: `1px solid ${tones.border}`, borderRadius: 10, padding: "12px 14px" }}>
      <div style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: tones.color, textTransform: "uppercase", letterSpacing: ".4px" }}>{label}</div>
      <div style={{ fontSize: "calc(18px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", fontVariantNumeric: "tabular-nums", marginTop: 4 }}>{value}</div>
    </div>
  );
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// OrdonnancePreviewPanel â€” READ-ONLY view of all prescriptions for a patient.
// Editing happens in Configuration â†’ ModÃ¨les de documents.
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function OrdonnancePreviewPanel({ patient, detail, onNav }) {
  const [openId, setOpenId] = useState(null);
  const [itemsCache, setItemsCache] = useState({});
  const [loadingItems, setLoadingItems] = useState(false);

  if (!patient?.id) {
    return (
      <div style={{ padding: 28, textAlign: "center", color: "#94a3b8", fontStyle: "italic", background: "#fff", borderRadius: 12, border: "1px solid #eef2f7" }}>
        Aucun patient sÃ©lectionnÃ©.
      </div>
    );
  }

  const prescriptions = detail?.prescriptions || [];

  async function toggleOpen(id) {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    if (!itemsCache[id]) {
      setLoadingItems(true);
      try {
        const res = await fetch(`${apiBase}/api/prescriptions/${id}/items`);
        if (res.ok) {
          const data = await res.json();
          setItemsCache((cur) => ({ ...cur, [id]: data.items || [] }));
        }
      } catch { /* fall back to raw lines */ }
      setLoadingItems(false);
    }
  }

  function handlePrint(rxId) {
    if (!rxId) return;
    printPrescription(rxId);
  }

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18, gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "calc(20px + var(--app-text-bump))", fontWeight: 600, color: "#0f172a", letterSpacing: "-0.01em" }}>
            Ordonnances Â· AperÃ§u
          </h2>
          <div style={{ marginTop: 3, fontSize: "calc(13px + var(--app-text-bump))", color: "#64748b" }}>
            Historique des prescriptions Â· {patient.nom} {patient.prenom} Â· {prescriptions.length} ordonnance{prescriptions.length > 1 ? "s" : ""}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#0c4a6e", background: "#e0f2fe", padding: "6px 11px", borderRadius: 6, display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid #bae6fd" }}>
            <Eye size={12} /> AperÃ§u lecture seule
          </div>
          <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b" }} title="Modifier les modÃ¨les dans Configuration">
            Ã‰dition â†’ <strong>Quitter dossier</strong> â†’ <strong>Configuration</strong>
          </div>
        </div>
      </div>

      {prescriptions.length === 0 ? (
        <div style={{ padding: "40px 20px", textAlign: "center", background: "#fff", border: "1px dashed #cbd5e1", borderRadius: 12 }}>
          <Pill size={32} color="#cbd5e1" style={{ marginBottom: 10 }} />
          <div style={{ fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 600, color: "#475569", marginBottom: 4 }}>Aucune ordonnance enregistrÃ©e</div>
          <div style={{ fontSize: "calc(12.5px + var(--app-text-bump))", color: "#94a3b8" }}>Les ordonnances crÃ©Ã©es pendant les visites apparaÃ®tront ici.</div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {prescriptions.map((rx) => {
            const isOpen = openId === rx.id;
            const date = (rx.created_at || "").slice(0, 10);
            const time = (rx.created_at || "").slice(11, 16);
            const items = itemsCache[rx.id] || [];
            const rawLines = (rx.lines || "").split("\n").filter(Boolean);
            const previewCount = items.length || rawLines.length;
            return (
              <article key={rx.id} style={{ background: "#fff", border: "1px solid #eef2f7", borderRadius: 12, overflow: "hidden" }}>
                <header onClick={() => toggleOpen(rx.id)}
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 18px", cursor: "pointer", background: isOpen ? "#f8fafc" : "#fff", borderBottom: isOpen ? "1px solid #eef2f7" : "none" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <div style={{ width: 38, height: 38, borderRadius: 8, background: "#fef3c7", color: "#b45309", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Pill size={17} />
                    </div>
                    <div>
                      <div style={{ fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Ordonnance #{rx.id}</div>
                      <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b", marginTop: 2 }}>
                        {date} {time && `Â· ${time}`} Â· {previewCount} ligne{previewCount > 1 ? "s" : ""}
                        {rx.doctor_validated ? <span style={{ marginLeft: 8, color: "#059669", fontWeight: 600 }}>âœ“ ValidÃ©e</span> : null}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <button onClick={(e) => { e.stopPropagation(); handlePrint(rx.id); }}
                      style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 11px", background: "#2563eb", color: "#fff", border: "none", borderRadius: 6, fontWeight: 600, fontSize: "calc(11.5px + var(--app-text-bump))", cursor: "pointer" }}>
                      <FileText size={12} /> Imprimer
                    </button>
                    <ChevronRight size={16} style={{ color: "#94a3b8", transform: isOpen ? "rotate(90deg)" : "none", transition: "transform .15s" }} />
                  </div>
                </header>
                {isOpen && (
                  <div style={{ padding: "14px 18px" }}>
                    {loadingItems && !itemsCache[rx.id] ? (
                      <div style={{ fontSize: "calc(12.5px + var(--app-text-bump))", color: "#94a3b8" }}>Chargement des mÃ©dicamentsâ€¦</div>
                    ) : items.length > 0 ? (
                      <ol style={{ paddingLeft: 22, margin: 0, lineHeight: 1.7 }}>
                        {items.map((it) => (
                          <li key={it.id} style={{ marginBottom: 8 }}>
                            <strong style={{ color: "#0f172a" }}>{it.medicine_name}</strong>
                            {it.dosage ? <span style={{ color: "#475569" }}> Â· {it.dosage}</span> : null}
                            {it.frequency ? <span style={{ color: "#475569" }}> Â· {it.frequency}</span> : null}
                            {it.duration ? <span style={{ color: "#64748b" }}> Â· ({it.duration})</span> : null}
                            {it.dci ? <span style={{ color: "#94a3b8", fontSize: "calc(11.5px + var(--app-text-bump))" }}> â€” {it.dci}</span> : null}
                            {it.instructions ? <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b", fontStyle: "italic", marginTop: 2 }}>{it.instructions}</div> : null}
                          </li>
                        ))}
                      </ol>
                    ) : rawLines.length > 0 ? (
                      <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: "calc(13.5px + var(--app-text-bump))", color: "#0f172a", margin: 0, lineHeight: 1.6 }}>
                        {rx.lines}
                      </pre>
                    ) : (
                      <div style={{ fontSize: "calc(12.5px + var(--app-text-bump))", color: "#94a3b8", fontStyle: "italic" }}>Ordonnance vide.</div>
                    )}
                    {rx.consultation_summary && (
                      <div style={{ marginTop: 12, padding: "10px 12px", background: "#f8fafc", borderLeft: "3px solid #3b82f6", borderRadius: 6, fontSize: "calc(12.5px + var(--app-text-bump))", color: "#475569", lineHeight: 1.55 }}>
                        <strong style={{ color: "#0f172a", display: "block", marginBottom: 3 }}>RÃ©sumÃ© de consultation</strong>
                        {rx.consultation_summary}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// OrdonnanceWriterPanel â€” Prescription builder with DB med search, auto-fill,
// manual entry, live A4 preview, AI safety check, and print/PDF.
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function OrdonnanceWriterPanel({ patient, detail, onRefreshPatient }) {
  const [items, setItems] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [manual, setManual] = useState({ medicine_name: "", dosage: "", frequency: "", duration: "", instructions: "", quantity: "" });
  const [aiWarnings, setAiWarnings] = useState([]);
  const [aiChecking, setAiChecking] = useState(false);
  const searchRef = useRef(null);
  const debounceRef = useRef(null);
  const aiRef = useRef(null);

  useEffect(() => {
    if (searchTerm.length < 2) { setSearchResults([]); return; }
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await api.searchMedicines(searchTerm, 20);
        setSearchResults(res.rows || []);
      } catch { setSearchResults([]); }
      setSearching(false);
    }, 300);
    return () => clearTimeout(debounceRef.current);
  }, [searchTerm]);

  useEffect(() => {
    clearTimeout(aiRef.current);
    if (items.length === 0 || !patient?.id) { setAiWarnings([]); return; }
    aiRef.current = setTimeout(async () => {
      setAiChecking(true);
      try {
        const meds = items.map(i => i.medicine_name).filter(Boolean);
        const res = await api.safetyCheck({ patient_id: patient.id, medications: meds });
        setAiWarnings(res.warnings || []);
      } catch { setAiWarnings([]); }
      setAiChecking(false);
    }, 600);
    return () => clearTimeout(aiRef.current);
  }, [items, patient?.id]);

  function addMedicine(med) {
    setItems(prev => [...prev, {
      id: Date.now() + Math.random(),
      medicine_id: med.id,
      medicine_name: med.brand_name || med.dci || "",
      dci: med.dci || med.active_substance || "",
      dosage: med.dosage_strength || "",
      frequency: med.default_posology || "",
      duration: "",
      instructions: "",
      quantity: med.default_quantity || "1",
      is_free_text: false,
    }]);
    setSearchTerm("");
    setSearchResults([]);
    searchRef.current?.focus();
  }

  function addManualMed() {
    if (!manual.medicine_name.trim()) return;
    setItems(prev => [...prev, {
      id: Date.now() + Math.random(),
      medicine_id: null,
      medicine_name: manual.medicine_name.trim(),
      dci: "",
      dosage: manual.dosage,
      frequency: manual.frequency,
      duration: manual.duration,
      instructions: manual.instructions,
      quantity: manual.quantity || "1",
      is_free_text: false,
    }]);
    setManual({ medicine_name: "", dosage: "", frequency: "", duration: "", instructions: "", quantity: "" });
    setShowManual(false);
  }

  function removeItem(id) { setItems(prev => prev.filter(i => i.id !== id)); }
  function updateItem(id, key, val) { setItems(prev => prev.map(i => i.id === id ? { ...i, [key]: val } : i)); }

  async function saveOrdonnance() {
    if (!patient?.id || items.length === 0) return;
    setSaving(true); setMsg("");
    try {
      const payload = {
        patient_id: patient.id,
        items: items.map(({ medicine_id, medicine_name, dci, dosage, frequency, duration, instructions, quantity, is_free_text }) => ({
          medicine_id, medicine_name, dci, dosage, frequency, duration, instructions, quantity, is_free_text,
        })),
        doctor_validated: true,
      };
      const result = await api.createPrescriptionWorkflow(payload);
      setMsg("Ordonnance enregistree");
      setItems([]);
      onRefreshPatient?.();
      if (result.id) printPrescription(result.id);
      setTimeout(() => setMsg(""), 4000);
    } catch (e) { setMsg(`Erreur: ${e.message}`); }
    setSaving(false);
  }

  async function printPreview() {
    const win = window.open("", "_blank", "width=820,height=900");
    if (!win) return;
    const dateStr = new Date().toLocaleDateString("fr-FR");
    
    // Get doctor profile for order number
    let orderNumber = "";
    try {
      const prof = await api.doctorProfile();
      orderNumber = prof?.order_number || "";
    } catch (e) {
      console.error("Failed to fetch doctor profile:", e);
    }
    
    const linesHtml = items.map((it) => {
      const parts = [`<strong>${it.medicine_name}</strong>`];
      if (it.dosage) parts.push(it.dosage);
      if (it.frequency) parts.push(it.frequency);
      if (it.duration) parts.push(`pendant ${it.duration}`);
      if (it.quantity) parts.push(`Qte: ${it.quantity}`);
      let html = `<li style="margin-bottom:10px">${parts.join(" &mdash; ")}`;
      if (it.instructions) html += `<br/><em style="color:#555">${it.instructions}</em>`;
      html += `</li>`;
      return html;
    }).join("");
    
    // Build patient info lines with vertical stacking, right-aligned
    let patientInfoHtml = `<div style="text-align:right;font-size:13px;color:#333;font-weight:400;margin:0 0 20px;">`;
    patientInfoHtml += `<div>Date: <strong>${dateStr}</strong></div>`;
    if (patient.nom) patientInfoHtml += `<div>Nom: <strong>${(patient.nom || "").toUpperCase()}</strong></div>`;
    if (patient.prenom) patientInfoHtml += `<div>PrÃ©nom: <strong>${patient.prenom || ""}</strong></div>`;
    if (patient.age) patientInfoHtml += `<div>Age: <strong>${patient.age} ans</strong></div>`;
    patientInfoHtml += `</div>`;
    
    win.document.write(`<!doctype html><html><head><title>Ordonnance ${dateStr}</title><style>body{font-family:'Times New Roman',serif;padding:40px 50px;color:#000;max-width:700px;margin:auto}h1{font-size:20px;margin:0 0 4px;text-align:center}ol{padding-left:24px;line-height:2;font-size:14px}li{margin-bottom:8px}.footer{margin-top:50px;padding-top:14px;border-top:1px solid #999;font-size:11px;color:#666;display:flex;justify-content:space-between}.order-number{font-size:9pt;margin-top:2px;font-weight:normal;text-align:left}</style></head><body><h1>ORDONNANCE MEDICALE</h1>${orderNumber ? `<div class="order-number">NÂ° d'ordre des mÃ©decins : ${orderNumber}</div>` : ""}${patientInfoHtml}<ol>${linesHtml}</ol><div class="footer"><span>Signature du medecin</span><span>${dateStr}</span></div><script>window.print();<\/script></body></html>`);
    win.document.close();
  }

  if (!patient?.id) {
    return (
      <div style={{ padding: 28, textAlign: "center", color: "#94a3b8", fontStyle: "italic", background: "#fff", borderRadius: 12, border: "1px solid #eef2f7" }}>
        Aucun patient selectionne.
      </div>
    );
  }

  const dateStr = new Date().toLocaleDateString("fr-FR");
  const dangerWarns = aiWarnings.filter(w => w.level === "danger");
  const otherWarns = aiWarnings.filter(w => w.level !== "danger");

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 18, maxWidth: 1400, margin: "0 auto", alignItems: "start" }}>
      {/* â•â•â• LEFT: Editor â•â•â• */}
      <div>
        {/* Search bar */}
        <section style={{ background: "#fff", border: "1px solid #eef2f7", borderRadius: 12, padding: 14, marginBottom: 14, position: "relative" }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <div style={{ flex: 1, position: "relative" }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
              <input ref={searchRef} type="text" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Rechercher medicament (nom, DCI)..."
                style={{ width: "100%", padding: "9px 10px 9px 32px", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: "calc(12.5px + var(--app-text-bump))", outline: "none" }} />
              {searching && <Loader2 size={13} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} className="imp-spin" />}
            </div>
            <button type="button" onClick={() => setShowManual(!showManual)}
              style={{ padding: "8px 12px", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 600, background: showManual ? "#eff6ff" : "#fff", color: "#2563eb", cursor: "pointer", whiteSpace: "nowrap", display: "flex", alignItems: "center", gap: 4 }}>
              <Plus size={12} /> Manuel
            </button>
          </div>
          {searchResults.length > 0 && (
            <div style={{ position: "absolute", left: 14, right: 14, top: "100%", zIndex: 100, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,.12)", maxHeight: 280, overflow: "auto", marginTop: 4 }}>
              {searchResults.map((med) => (
                <button key={med.id} type="button" onClick={() => addMedicine(med)}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "9px 12px", border: "none", borderBottom: "1px solid #f8fafc", background: "transparent", cursor: "pointer", textAlign: "left" }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = "#f0f7ff"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                  <Pill size={13} style={{ color: "#2563eb", flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 600, color: "#0f172a" }}>{med.brand_name || med.dci}</div>
                    <div style={{ fontSize: "calc(10.5px + var(--app-text-bump))", color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {med.dci && med.dci !== med.brand_name ? `DCI: ${med.dci}` : ""}{med.dosage_strength ? ` Â· ${med.dosage_strength}` : ""}{med.form ? ` Â· ${med.form}` : ""}
                    </div>
                  </div>
                  <Plus size={13} style={{ color: "#2563eb", flexShrink: 0 }} />
                </button>
              ))}
            </div>
          )}
        </section>

        {showManual && (
          <section style={{ background: "#fefce8", border: "1px solid #fde68a", borderRadius: 10, padding: 14, marginBottom: 14 }}>
            <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 700, color: "#92400e", marginBottom: 8 }}>Ajout manuel</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
              <input placeholder="Nom du medicament *" value={manual.medicine_name} onChange={(e) => setManual(f => ({ ...f, medicine_name: e.target.value }))} style={{ padding: "7px 9px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(11.5px + var(--app-text-bump))", outline: "none" }} />
              <input placeholder="Dosage" value={manual.dosage} onChange={(e) => setManual(f => ({ ...f, dosage: e.target.value }))} style={{ padding: "7px 9px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(11.5px + var(--app-text-bump))", outline: "none" }} />
              <input placeholder="Posologie" value={manual.frequency} onChange={(e) => setManual(f => ({ ...f, frequency: e.target.value }))} style={{ padding: "7px 9px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(11.5px + var(--app-text-bump))", outline: "none" }} />
              <input placeholder="Duree" value={manual.duration} onChange={(e) => setManual(f => ({ ...f, duration: e.target.value }))} style={{ padding: "7px 9px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(11.5px + var(--app-text-bump))", outline: "none" }} />
              <input placeholder="Qte / Boite" value={manual.quantity} onChange={(e) => setManual(f => ({ ...f, quantity: e.target.value }))} style={{ padding: "7px 9px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(11.5px + var(--app-text-bump))", outline: "none" }} />
              <input placeholder="Instructions" value={manual.instructions} onChange={(e) => setManual(f => ({ ...f, instructions: e.target.value }))} style={{ padding: "7px 9px", border: "1px solid #e2e8f0", borderRadius: 6, fontSize: "calc(11.5px + var(--app-text-bump))", outline: "none" }} />
            </div>
            <button onClick={addManualMed} disabled={!manual.medicine_name.trim()} style={{ padding: "6px 12px", border: "none", borderRadius: 6, fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 600, background: "#2563eb", color: "#fff", cursor: "pointer" }}>
              Ajouter
            </button>
          </section>
        )}

        {/* Items list */}
        <section style={{ background: "#fff", border: "1px solid #eef2f7", borderRadius: 12, overflow: "hidden", marginBottom: 14 }}>
          <div style={{ padding: "10px 14px", borderBottom: "1px solid #eef2f7", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Medicaments ({items.length})</div>
            {items.length > 0 && <button onClick={() => setItems([])} style={{ fontSize: "calc(10.5px + var(--app-text-bump))", color: "#dc2626", background: "transparent", border: "none", cursor: "pointer", fontWeight: 600 }}>Tout supprimer</button>}
          </div>
          {items.length === 0 ? (
            <div style={{ padding: "30px 16px", textAlign: "center", color: "#94a3b8" }}>
              <Pill size={24} style={{ marginBottom: 6, color: "#cbd5e1" }} />
              <div style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 500 }}>Aucun medicament ajoute</div>
              <div style={{ fontSize: "calc(11px + var(--app-text-bump))", marginTop: 3 }}>Recherchez et cliquez pour ajouter</div>
            </div>
          ) : (
            <div>
              {items.map((item, idx) => (
                <div key={item.id} style={{ padding: "10px 14px", borderBottom: "1px solid #f8fafc", display: "grid", gridTemplateColumns: "26px 1fr auto", gap: 10, alignItems: "start" }}>
                  <div style={{ width: 24, height: 24, borderRadius: 6, background: "#eff6ff", color: "#2563eb", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700 }}>{idx + 1}</div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>{item.medicine_name}</div>
                    {item.dci && <div style={{ fontSize: "calc(10px + var(--app-text-bump))", color: "#64748b" }}>DCI: {item.dci}</div>}
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, marginTop: 6 }}>
                      <input placeholder="Dosage" value={item.dosage} onChange={(e) => updateItem(item.id, "dosage", e.target.value)} style={{ padding: "5px 7px", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(11px + var(--app-text-bump))", outline: "none" }} />
                      <input placeholder="Posologie" value={item.frequency} onChange={(e) => updateItem(item.id, "frequency", e.target.value)} style={{ padding: "5px 7px", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(11px + var(--app-text-bump))", outline: "none" }} />
                      <input placeholder="Duree" value={item.duration} onChange={(e) => updateItem(item.id, "duration", e.target.value)} style={{ padding: "5px 7px", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(11px + var(--app-text-bump))", outline: "none" }} />
                      <input placeholder="Qte" value={item.quantity} onChange={(e) => updateItem(item.id, "quantity", e.target.value)} style={{ padding: "5px 7px", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(11px + var(--app-text-bump))", outline: "none" }} />
                      <input placeholder="Instructions" value={item.instructions} onChange={(e) => updateItem(item.id, "instructions", e.target.value)} style={{ padding: "5px 7px", border: "1px solid #e2e8f0", borderRadius: 5, fontSize: "calc(11px + var(--app-text-bump))", outline: "none", gridColumn: "span 2" }} />
                    </div>
                  </div>
                  <button onClick={() => removeItem(item.id)} style={{ border: "none", background: "transparent", cursor: "pointer", color: "#dc2626", padding: 2 }}><XCircle size={15} /></button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* AI Safety Warnings */}
        {(aiWarnings.length > 0 || aiChecking) && (
          <section style={{ background: dangerWarns.length > 0 ? "#fef2f2" : "#fffbeb", border: `1px solid ${dangerWarns.length > 0 ? "#fecaca" : "#fde68a"}`, borderRadius: 10, padding: 14, marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
              <AlertTriangle size={14} style={{ color: dangerWarns.length > 0 ? "#dc2626" : "#d97706" }} />
              <span style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, color: dangerWarns.length > 0 ? "#991b1b" : "#92400e" }}>
                {aiChecking ? "Verification en cours..." : `AI Securite â€” ${aiWarnings.length} alerte${aiWarnings.length > 1 ? "s" : ""}`}
              </span>
            </div>
            {dangerWarns.map((w, i) => (
              <div key={i} style={{ display: "flex", alignItems: "start", gap: 6, padding: "5px 0", borderBottom: "1px solid #fecaca" }}>
                <XCircle size={13} style={{ color: "#dc2626", flexShrink: 0, marginTop: 1 }} />
                <span style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#991b1b", fontWeight: 600 }}>{w.message}</span>
              </div>
            ))}
            {otherWarns.map((w, i) => (
              <div key={i} style={{ display: "flex", alignItems: "start", gap: 6, padding: "5px 0" }}>
                <AlertTriangle size={12} style={{ color: "#d97706", flexShrink: 0, marginTop: 1 }} />
                <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#92400e" }}>{w.message}</span>
              </div>
            ))}
          </section>
        )}

        {/* Actions */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button onClick={saveOrdonnance} disabled={saving || items.length === 0}
            style={{ padding: "9px 18px", border: "none", borderRadius: 8, fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 700, background: saving || items.length === 0 ? "#94a3b8" : "#2563eb", color: "#fff", cursor: saving || items.length === 0 ? "not-allowed" : "pointer", display: "flex", alignItems: "center", gap: 6 }}>
            <Save size={13} /> {saving ? "Enregistrement..." : "Enregistrer & PDF"}
          </button>
          <button onClick={printPreview} disabled={items.length === 0}
            style={{ padding: "9px 14px", border: "1px solid #e2e8f0", borderRadius: 8, fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 600, background: "#fff", color: "#0f172a", cursor: items.length === 0 ? "not-allowed" : "pointer", display: "flex", alignItems: "center", gap: 5 }}>
            <Printer size={13} /> Imprimer
          </button>
          {msg && <span style={{ fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 600, padding: "4px 10px", borderRadius: 5, color: msg.startsWith("Erreur") ? "#dc2626" : "#059669", background: msg.startsWith("Erreur") ? "#fef2f2" : "#f0fdf4" }}>{msg}</span>}
        </div>
      </div>

      {/* â•â•â• RIGHT: Live A4 Preview â•â•â• */}
      <div style={{ background: "#e5e7eb", borderRadius: 12, padding: 20, minHeight: 500 }}>
        <div style={{ background: "#fff", borderRadius: 4, boxShadow: "0 2px 12px rgba(0,0,0,.08)", padding: "40px 36px", minHeight: 460, fontFamily: "'Times New Roman', 'Georgia', serif", color: "#000", position: "relative" }}>
          {/* A4 Header */}
          <div style={{ textAlign: "center", marginBottom: 24, borderBottom: "2px solid #000", paddingBottom: 14 }}>
            <div style={{ fontSize: "calc(18px + var(--app-text-bump))", fontWeight: 700, letterSpacing: 1 }}>ORDONNANCE MEDICALE</div>
            <div style={{ fontSize: "calc(12px + var(--app-text-bump))", marginTop: 6, color: "#333" }}>
              Patient : <strong>{patient.nom || ""} {patient.prenom || ""}</strong> Â· {patient.age || "?"} ans Â· {dateStr}
            </div>
          </div>

          {/* Prescription lines */}
          {items.length === 0 ? (
            <div style={{ textAlign: "center", padding: "60px 0", color: "#aaa", fontStyle: "italic", fontSize: "calc(14px + var(--app-text-bump))", fontFamily: "Arial, sans-serif" }}>
              Les medicaments ajoutes apparaitront ici en temps reel...
            </div>
          ) : (
            <ol style={{ paddingLeft: 22, margin: 0, lineHeight: 2, fontSize: "calc(13.5px + var(--app-text-bump))" }}>
              {items.map((it, idx) => (
                <li key={it.id} style={{ marginBottom: 8 }}>
                  <strong>{it.medicine_name}</strong>
                  {it.dosage ? ` ${it.dosage}` : ""}
                  {it.frequency ? ` â€” ${it.frequency}` : ""}
                  {it.duration ? ` (${it.duration})` : ""}
                  {it.quantity ? ` Â· Qte: ${it.quantity}` : ""}
                  {it.instructions ? <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#555", fontStyle: "italic", marginTop: 1 }}>{it.instructions}</div> : null}
                </li>
              ))}
            </ol>
          )}

          {/* A4 Footer */}
          <div style={{ position: "absolute", bottom: 36, left: 36, right: 36, borderTop: "1px solid #999", paddingTop: 10, display: "flex", justifyContent: "space-between", fontSize: "calc(11px + var(--app-text-bump))", color: "#666" }}>
            <span>Signature du medecin</span>
            <span>{dateStr}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// AntecedentsContentPanel â€” full antÃ©cÃ©dents view (medical history, allergies,
// chronic conditions, surgical/familial/gyneco, lifestyle). Inline editable.
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function AntecedentsContentPanel({ patient, form, setForm, saving, onSave }) {
  const [editing, setEditing] = useState(false);

  if (!patient?.id) {
    return (
      <div style={{ padding: 28, textAlign: "center", color: "#94a3b8", fontStyle: "italic", background: "#fff", borderRadius: 12, border: "1px solid #eef2f7" }}>
        Aucun patient sÃ©lectionnÃ©.
      </div>
    );
  }

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const v = (key) => (editing ? (form[key] ?? "") : (patient[key] ?? form[key] ?? ""));
  const display = (val) => {
    const s = String(val || "").trim();
    return s || <span style={{ color: "#cbd5e1", fontStyle: "italic", fontSize: "calc(13px + var(--app-text-bump))" }}>Non renseignÃ©</span>;
  };

  const sections = [
    {
      title: "Antecedents medicaux",
      color: "#3b82f6",
      cols: 2,
      fields: [
        { key: "antecedents", label: "Antecedents medicaux generaux", placeholder: "Pathologies passees, hospitalisations...", rows: 3 },
        { key: "antecedents_chirurgicaux", label: "Antecedents chirurgicaux", placeholder: "Interventions, dates, indications...", rows: 2 },
        { key: "antecedents_familiaux", label: "Antecedents familiaux", placeholder: "Maladies cardio, cancers, diabete familial...", rows: 2 },
        { key: "antecedents_gyneco", label: "Antecedents gyneco-obstetricaux", placeholder: "Grossesses, menopause, gestes...", rows: 2 },
        { key: "autres_antecedents", label: "Autres antecedents", placeholder: "Tout autre element pertinent", rows: 2 },
        { key: "notes_importantes", label: "Notes importantes / alertes", placeholder: "A signaler systematiquement avant prescription", rows: 2 },
      ],
    },
  ];

  return (
    <div style={{ maxWidth: 1180, margin: "0 auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "calc(20px + var(--app-text-bump))", fontWeight: 600, color: "#0f172a", letterSpacing: "-0.01em" }}>
            AntÃ©cÃ©dents du patient
          </h2>
          <div style={{ marginTop: 3, fontSize: "calc(13px + var(--app-text-bump))", color: "#64748b" }}>
            Historique mÃ©dical complet Â· {patient.prenom} {patient.nom}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {!editing ? (
            <button onClick={() => setEditing(true)}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 16px", background: "#2563eb", color: "#fff", border: "none", borderRadius: 8, fontWeight: 600, fontSize: "calc(13px + var(--app-text-bump))", cursor: "pointer" }}>
              <Edit3 size={14} /> Modifier
            </button>
          ) : (
            <>
              <button onClick={() => setEditing(false)} disabled={saving}
                style={{ padding: "9px 16px", background: "#fff", color: "#475569", border: "1px solid #cbd5e1", borderRadius: 8, fontWeight: 600, fontSize: "calc(13px + var(--app-text-bump))", cursor: "pointer" }}>
                Annuler
              </button>
              <button onClick={async () => { await onSave?.(); setEditing(false); }} disabled={saving}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 16px", background: "#059669", color: "#fff", border: "none", borderRadius: 8, fontWeight: 600, fontSize: "calc(13px + var(--app-text-bump))", cursor: "pointer" }}>
                <Save size={14} /> {saving ? "Enregistrementâ€¦" : "Enregistrer"}
              </button>
            </>
          )}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 16 }}>
        {sections.map((sec) => (
          <section key={sec.title} style={{ background: "#fff", border: "1px solid #eef2f7", borderRadius: 12, overflow: "hidden" }}>
            <header style={{ padding: "12px 18px", borderBottom: "1px solid #f1f5f9", display: "flex", alignItems: "center", gap: 10, background: `${sec.color}08` }}>
              <span style={{ width: 6, height: 18, background: sec.color, borderRadius: 3 }} />
              <h3 style={{ margin: 0, fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>{sec.title}</h3>
            </header>
            <div style={{ padding: "16px 18px", display: "grid", gridTemplateColumns: `repeat(${sec.cols || 1}, 1fr)`, gap: 14 }}>
              {sec.fields.map((f) => (
                <div key={f.key}>
                  <label style={{ display: "block", fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 600, color: "#64748b", textTransform: "uppercase", letterSpacing: ".4px", marginBottom: 6 }}>
                    {f.label}
                  </label>
                  {editing ? (
                    f.rows > 1 ? (
                      <ClinicalTextareaSuggest
                        value={v(f.key)}
                        onChange={(val) => update(f.key, val)}
                        placeholder={f.placeholder}
                        rows={f.rows}
                        accent={sec.color}
                        chipMode={f.key !== "notes_importantes"}
                        style={{
                          width: "100%",
                          padding: "9px 11px",
                          border: "1px solid #cbd5e1",
                          borderRadius: 8,
                          fontSize: "calc(13.5px + var(--app-text-bump))",
                          resize: "vertical",
                          minHeight: 72,
                        }}
                      />
                    ) : (
                      <input value={v(f.key)} placeholder={f.placeholder}
                        onChange={(e) => update(f.key, e.target.value)}
                        style={{ width: "100%", padding: "9px 11px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: "calc(13.5px + var(--app-text-bump))" }} />
                    )
                  ) : (
                    <div style={{ fontSize: "calc(13.5px + var(--app-text-bump))", color: "#0f172a", whiteSpace: "pre-wrap", lineHeight: 1.55, minHeight: 20 }}>
                      {display(v(f.key))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PrintableFichePanel â€” clean printable patient sheet (Ã©tat civil + rÃ©sumÃ©).
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function PrintableFichePanel({ patient, detail }) {
  if (!patient) {
    return <div style={{ padding: 24, color: "#94a3b8", fontStyle: "italic" }}>Aucun patient sÃ©lectionnÃ©.</div>;
  }
  const visits = detail?.visits || [];
  const prescriptions = detail?.prescriptions || [];
  const lastVisit = visits[0];

  const handlePrint = () => window.print();

  const COL = { ink: "#0f172a", muted: "#64748b", line: "#e5e7eb" };
  const labelStyle = { color: COL.muted, fontWeight: 500, fontSize: "calc(12.5px + var(--app-text-bump))" };
  const valueStyle = { color: COL.ink, fontWeight: 600, fontSize: "calc(13.5px + var(--app-text-bump))" };
  const fieldRow = (label, value) => (
    <div style={{ display: "grid", gridTemplateColumns: "150px 1fr", gap: 12, padding: "7px 0", borderBottom: `1px solid ${COL.line}` }}>
      <span style={labelStyle}>{label}</span>
      <span style={value ? valueStyle : { ...valueStyle, color: "#cbd5e1", fontStyle: "italic" }}>{value || "â€”"}</span>
    </div>
  );

  return (
    <div className="printable-fiche">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .printable-fiche, .printable-fiche * { visibility: visible !important; }
          .printable-fiche { position: absolute; left: 0; top: 0; width: 100%; padding: 24px !important; }
          .fiche-no-print { display: none !important; }
        }
      `}</style>

      <div className="fiche-no-print" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "calc(20px + var(--app-text-bump))", fontWeight: 600, color: COL.ink }}>Fiche Patient</h2>
          <div style={{ marginTop: 3, fontSize: "calc(13px + var(--app-text-bump))", color: COL.muted }}>RÃ©sumÃ© imprimable du dossier</div>
        </div>
        <button onClick={handlePrint} style={{ padding: "9px 18px", background: "#3b82f6", color: "#fff", border: "none", borderRadius: 9, fontSize: "calc(13.5px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer" }}>
          ðŸ–¨ Imprimer
        </button>
      </div>

      <div style={{ background: "#fff", border: `1px solid ${COL.line}`, borderRadius: 14, padding: 24 }}>
        <div style={{ borderBottom: `2px solid ${COL.ink}`, paddingBottom: 12, marginBottom: 18 }}>
          <div style={{ fontSize: "calc(22px + var(--app-text-bump))", fontWeight: 700, color: COL.ink }}>
            {[patient.nom, patient.prenom].filter(Boolean).join(" ") || "Patient"}
          </div>
          <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: COL.muted, marginTop: 4 }}>
            Code: {patient.code || "â€”"} Â· {patient.sexe || "â€”"} Â· {patient.age ? `${patient.age} ans` : "â€”"}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
          <div>
            <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 700, color: COL.muted, textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 8 }}>Ã‰tat civil</div>
            {fieldRow("Date naissance", patient.date_naissance)}
            {fieldRow("Sexe", patient.sexe)}
            {fieldRow("Groupe sanguin", patient.groupe_sanguin)}
            {fieldRow("Situation", patient.situation_familiale)}
            {fieldRow("Profession", patient.profession)}
          </div>
          <div>
            <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 700, color: COL.muted, textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 8 }}>CoordonnÃ©es</div>
            {fieldRow("TÃ©lÃ©phone", patient.telephone)}
            {fieldRow("Adresse", patient.adresse)}
            {fieldRow("OrientÃ© par", patient.oriente_par)}
          </div>
        </div>

        <div style={{ marginTop: 20 }}>
          <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 700, color: COL.muted, textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 8 }}>AntÃ©cÃ©dents mÃ©dicaux</div>
          <div style={{ padding: "10px 12px", background: "#f8fafc", borderRadius: 8, fontSize: "calc(13.5px + var(--app-text-bump))", color: COL.ink, whiteSpace: "pre-wrap", minHeight: 40 }}>
            {patient.antecedents || patient.maladies || "Aucun antÃ©cÃ©dent renseignÃ©"}
          </div>
        </div>

        {patient.notes_importantes && (
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 700, color: COL.muted, textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 8 }}>Notes importantes</div>
            <div style={{ padding: "10px 12px", background: "#fffbeb", borderRadius: 8, fontSize: "calc(13.5px + var(--app-text-bump))", color: COL.ink, whiteSpace: "pre-wrap", border: "1px solid #fde68a" }}>
              {patient.notes_importantes}
            </div>
          </div>
        )}

        <div style={{ marginTop: 20, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
          <div style={{ padding: "12px 14px", background: "#eff6ff", borderRadius: 10, textAlign: "center" }}>
            <div style={{ fontSize: "calc(22px + var(--app-text-bump))", fontWeight: 700, color: "#3b82f6" }}>{visits.length}</div>
            <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: COL.muted, fontWeight: 500 }}>Visites</div>
          </div>
          <div style={{ padding: "12px 14px", background: "#ecfdf5", borderRadius: 10, textAlign: "center" }}>
            <div style={{ fontSize: "calc(22px + var(--app-text-bump))", fontWeight: 700, color: "#10b981" }}>{prescriptions.length}</div>
            <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: COL.muted, fontWeight: 500 }}>Ordonnances</div>
          </div>
          <div style={{ padding: "12px 14px", background: "#f5f3ff", borderRadius: 10, textAlign: "center" }}>
            <div style={{ fontSize: "calc(22px + var(--app-text-bump))", fontWeight: 700, color: "#8b5cf6" }}>{(detail?.documents || []).length}</div>
            <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: COL.muted, fontWeight: 500 }}>Documents</div>
          </div>
        </div>

        {lastVisit && (
          <div style={{ marginTop: 18 }}>
            <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 700, color: COL.muted, textTransform: "uppercase", letterSpacing: ".5px", marginBottom: 8 }}>DerniÃ¨re visite</div>
            <div style={{ padding: "12px 14px", background: "#f8fafc", borderRadius: 8, fontSize: "calc(13px + var(--app-text-bump))" }}>
              <div style={{ fontWeight: 600, color: COL.ink, marginBottom: 4 }}>
                {lastVisit.date_visite ? String(lastVisit.date_visite).slice(0, 10) : "â€”"}
                {lastVisit.motif ? ` Â· ${lastVisit.motif}` : ""}
              </div>
              {lastVisit.diagnostics && <div style={{ color: COL.muted, lineHeight: 1.5 }}>{lastVisit.diagnostics}</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Small helper panels used by PatientWorkstation embeddedPanels
function VisitFeesSummary({ visits }) {
  const total = visits.reduce((s, v) => s + (Number(v.visit_fee) || 0), 0);
  const paid = visits.reduce((s, v) => s + (Number(v.fee_paid) || 0), 0);
  const due = Math.max(total - paid, 0);
  const fmt = (n) => Number(n || 0).toLocaleString();
  return (
    <div style={{ padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
      <h3 style={{ margin: 0, fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Caisse â€” Historique des rÃ¨glements</h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
        <div style={{ padding: 14, background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 10, textAlign: "center" }}>
          <div style={{ fontSize: "calc(22px + var(--app-text-bump))", fontWeight: 700, color: "#1e40af" }}>{fmt(total)} DA</div>
          <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", fontWeight: 600, textTransform: "uppercase", letterSpacing: .4 }}>Total facturÃ©</div>
        </div>
        <div style={{ padding: 14, background: "#ecfdf5", border: "1px solid #a7f3d0", borderRadius: 10, textAlign: "center" }}>
          <div style={{ fontSize: "calc(22px + var(--app-text-bump))", fontWeight: 700, color: "#059669" }}>{fmt(paid)} DA</div>
          <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", fontWeight: 600, textTransform: "uppercase", letterSpacing: .4 }}>Total payÃ©</div>
        </div>
        <div style={{ padding: 14, background: due > 0 ? "#fef2f2" : "#f8fafc", border: `1px solid ${due > 0 ? "#fecaca" : "#e5e7eb"}`, borderRadius: 10, textAlign: "center" }}>
          <div style={{ fontSize: "calc(22px + var(--app-text-bump))", fontWeight: 700, color: due > 0 ? "#dc2626" : "#64748b" }}>{fmt(due)} DA</div>
          <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", fontWeight: 600, textTransform: "uppercase", letterSpacing: .4 }}>Solde dÃ»</div>
        </div>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "calc(12.5px + var(--app-text-bump))", background: "#fff", border: "1px solid #e5e7eb", borderRadius: 10, overflow: "hidden" }}>
        <thead>
          <tr style={{ background: "#f1f5f9", color: "#64748b" }}>
            <th style={{ textAlign: "left", padding: "8px 12px", fontWeight: 600 }}>Date</th>
            <th style={{ textAlign: "left", padding: "8px 12px", fontWeight: 600 }}>Type</th>
            <th style={{ textAlign: "right", padding: "8px 12px", fontWeight: 600 }}>Honoraire</th>
            <th style={{ textAlign: "right", padding: "8px 12px", fontWeight: 600 }}>PayÃ©</th>
            <th style={{ textAlign: "right", padding: "8px 12px", fontWeight: 600 }}>Reste</th>
            <th style={{ textAlign: "center", padding: "8px 12px", fontWeight: 600 }}>Statut</th>
          </tr>
        </thead>
        <tbody>
          {visits.length === 0 && <tr><td colSpan={6} style={{ padding: 24, textAlign: "center", color: "#94a3b8", fontStyle: "italic" }}>Aucune visite</td></tr>}
          {visits.map((v) => {
            const reste = Math.max((Number(v.visit_fee) || 0) - (Number(v.fee_paid) || 0), 0);
            const status = v.payment_status || "pending";
            return (
              <tr key={v.id} style={{ borderTop: "1px solid #f1f5f9" }}>
                <td style={{ padding: "8px 12px" }}>{String(v.date_visite || "").slice(0, 10)}</td>
                <td style={{ padding: "8px 12px" }}>{v.visit_type || v.motif || "â€”"}</td>
                <td style={{ padding: "8px 12px", textAlign: "right" }}>{fmt(v.visit_fee)}</td>
                <td style={{ padding: "8px 12px", textAlign: "right", color: "#059669" }}>{fmt(v.fee_paid)}</td>
                <td style={{ padding: "8px 12px", textAlign: "right", fontWeight: reste > 0 ? 700 : 500, color: reste > 0 ? "#dc2626" : "#64748b" }}>{fmt(reste)}</td>
                <td style={{ padding: "8px 12px", textAlign: "center" }}>
                  <span style={{
                    display: "inline-block", padding: "2px 10px", borderRadius: 999, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600,
                    background: status === "paid" ? "#ecfdf5" : status === "partial" ? "#fffbeb" : "#fef2f2",
                    color: status === "paid" ? "#059669" : status === "partial" ? "#d97706" : "#dc2626",
                  }}>{status === "paid" ? "PayÃ©" : status === "partial" ? "Partiel" : "En attente"}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PatientQuickStats({ patient, detail }) {
  const visits = detail?.visits || [];
  const prescriptions = detail?.prescriptions || [];
  const documents = detail?.documents || [];
  const appointments = detail?.appointments || [];
  const firstVisit = visits[visits.length - 1]?.date_visite;
  const lastVisit = visits[0]?.date_visite;
  const totalFee = visits.reduce((s, v) => s + (Number(v.visit_fee) || 0), 0);
  const totalPaid = visits.reduce((s, v) => s + (Number(v.fee_paid) || 0), 0);
  const cards = [
    { label: "Visites", value: visits.length, color: "#2563eb", bg: "#eff6ff" },
    { label: "Ordonnances", value: prescriptions.length, color: "#059669", bg: "#ecfdf5" },
    { label: "Documents", value: documents.length, color: "#7c3aed", bg: "#f5f3ff" },
    { label: "Rendez-vous", value: appointments.length, color: "#d97706", bg: "#fffbeb" },
    { label: "Total facturÃ©", value: `${totalFee.toLocaleString()} DA`, color: "#1e40af", bg: "#eff6ff" },
    { label: "Total payÃ©", value: `${totalPaid.toLocaleString()} DA`, color: "#059669", bg: "#ecfdf5" },
  ];
  return (
    <div style={{ padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
      <h3 style={{ margin: 0, fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>Statistiques du patient</h3>
      <div style={{ fontSize: "calc(12.5px + var(--app-text-bump))", color: "#64748b" }}>
        PremiÃ¨re visite : <strong style={{ color: "#0f172a" }}>{firstVisit ? String(firstVisit).slice(0, 10) : "â€”"}</strong> Â·
        &nbsp;DerniÃ¨re visite : <strong style={{ color: "#0f172a" }}>{lastVisit ? String(lastVisit).slice(0, 10) : "â€”"}</strong>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
        {cards.map((c) => (
          <div key={c.label} style={{ padding: 16, background: c.bg, border: `1px solid ${c.color}20`, borderRadius: 10, textAlign: "center" }}>
            <div style={{ fontSize: "calc(22px + var(--app-text-bump))", fontWeight: 700, color: c.color }}>{c.value}</div>
            <div style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", fontWeight: 600, textTransform: "uppercase", letterSpacing: .4, marginTop: 4 }}>{c.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MedicalWorkspace({
  activeTab,
  setActiveTab,
  specialityConfig,
  patient,
  detail,
  onUpload,
  onSaveDocumentNotes,
  onSavePrescription,
  medications,
  aiWarnings,
  onAiCheck,
  appointments,
  onSaveAppointment,
  onSaveCardioProfile,
  onSaveVitals,
  onSaveLabs,
  onSaveEcg,
  onSaveImaging,
  onSaveDiagnosis,
  onDeleteDiagnosis,
  onAutoFollowup,
  uploadMode,
  onRefreshMode,
  visit,
  setVisit,
  onSaveVisit,
  onDictate,
  patientForm,
  setPatientForm,
  onNewPatient,
  onSavePatient,
  onDeletePatient,
  onDeleteVisit,
  saving,
  onRefreshPatient
}) {
  const cardio = detail?.cardio || {};

  // Icon lookup for tab registry
  const TAB_ICONS = {
    Stethoscope, Activity, Scale, FileImage, ShieldCheck,
    AlertTriangle, Sparkles, Pill, UserRound, Clock, CalendarDays,
    FileCheck, Bot, Settings, BookOpen, Upload, FlaskConical, ClipboardList
  };

  const rawTabs = buildTabList(specialityConfig);
  const allTabs = rawTabs.map(t => ({
    ...t,
    icon: TAB_ICONS[t.icon] || FileImage,
  }));

  // â•â•â• Simple 5-tab nav for doctors â•â•â•
  // Always visible: Ordonnance Â· Ã‰tat civil Â· AntÃ©cÃ©dents Â· Fiche Â· Visite
  const visiblePrimary = [
    { id: "templates",   label: "Ordonnance" },
    { id: "civil",       label: "Ã‰tat civil" },
    { id: "antecedents", label: "AntÃ©cÃ©dents" },
    { id: "fiche",       label: "Fiche Patient" },
    { id: "new-visit",   label: "Visite" },
  ];
  const plusItems = [];

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, flex: 1 }}>
      {/* Calm sticky tab bar */}
      <div style={{
        position: "sticky", top: 0, zIndex: 10,
        background: "#fff",
        borderBottom: "1px solid #eef2f7",
        padding: "0 16px",
        display: "flex", gap: 4, alignItems: "center",
      }}>
        {visiblePrimary.map(tab => {
          const isActive = activeTab === tab.id;
          return (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)}
              style={{
                position: "relative",
                padding: "14px 16px",
                fontSize: "calc(14px + var(--app-text-bump))", fontWeight: isActive ? 600 : 500,
                border: "none", background: "transparent",
                color: isActive ? "#0f172a" : "#64748b",
                cursor: "pointer",
                borderBottom: isActive ? "2px solid #3b82f6" : "2px solid transparent",
                marginBottom: -1,
              }}>
              {tab.label}
            </button>
          );
        })}
        {plusItems.length > 0 && (
          <PlusMenu activeTab={activeTab} setActiveTab={setActiveTab} groups={plusItems} labelOf={labelOf} />
        )}
      </div>

      {/* Content */}
      <div style={{ flex: 1, overflow: "auto", padding: "20px 24px", background: "#fafbfc" }}>
          {activeTab === "new-visit" && <VisitPanelV2 visit={visit} setVisit={setVisit} onSave={onSaveVisit} onDictate={onDictate} />}
          {activeTab === "profile" && <CardioProfilePanel patient={patient} cardio={cardio} onSave={onSaveCardioProfile} />}
          {activeTab === "vitals" && <VitalsPanelV2 patient={patient} cardio={cardio} onSave={onSaveVitals} />}
          {activeTab === "bmi" && <BMIPanelV2 patient={patient} />}
          {activeTab === "ecg" && <ECGPanel patient={patient} detail={detail} cardio={cardio} onSave={onSaveEcg} />}
          {activeTab === "scores" && <ScoresPanelV2 cardio={cardio} />}
          {activeTab === "imaging" && <ImagingLabsPanelV2 patient={patient} cardio={cardio} onSaveImaging={onSaveImaging} onSaveLabs={onSaveLabs} />}
          {activeTab === "diagnosis" && <DiagnosisTreatmentPanel patient={patient} cardio={cardio} medications={medications} onDiagnosis={onSaveDiagnosis} onDeleteDiagnosis={onDeleteDiagnosis} onSavePrescription={onSavePrescription} />}
          {activeTab === "followup" && <FollowupPanel patient={patient} cardio={cardio} appointments={appointments} onAutoFollowup={onAutoFollowup} onSaveAppointment={onSaveAppointment} />}
          {activeTab === "civil" && (
            <CivilPanelCard
              form={patientForm}
              setForm={setPatientForm}
              selected={patient}
              detail={detail}
              saving={saving}
              onNew={onNewPatient}
              onSave={onSavePatient}
              onDelete={onDeletePatient}
            />
          )}
          {activeTab === "antecedents" && (
            <AntecedentsContentPanel
              patient={patient}
              form={patientForm}
              setForm={setPatientForm}
              saving={saving}
              onSave={onSavePatient}
            />
          )}
          {activeTab === "fiche" && (
            <PrintableFichePanel patient={patient} detail={detail} />
          )}
          {activeTab === "historique" && <Timeline detail={detail} patient={patient} onDeleteVisit={onDeleteVisit} />}
          {activeTab === "docs" && <DocumentsPanel patient={patient} detail={detail} onUpload={onUpload} onSaveNotes={onSaveDocumentNotes} uploadMode={uploadMode} />}
          {activeTab === "templates" && <OrdonnancePreviewPanel patient={patient} />}
          {activeTab === "specialty" && <SpecialityFieldsPanel patient={patient} specialityConfig={specialityConfig} />}
          {activeTab === "medicines" && <MedicineDatabasePanel />}
          {activeTab === "bilan" && <BilanPanel patient={patient} />}
          {activeTab === "ai" && <AIPanel patient={patient} aiWarnings={aiWarnings} onCheck={onAiCheck} specialityConfig={specialityConfig} />}
          {activeTab === "reglement" && <ReglementPanelV2 patient={patient} onPaymentUpdated={onRefreshPatient} />}
          {activeTab === "settings" && (
            <div className="settings-workspace">
              <SpecialitySettingsSection
                currentId={specialityConfig?.id || "cardiologie"}
                onChange={() => {}}
              />
              <SettingsPanel uploadMode={uploadMode} onRefreshMode={onRefreshMode} />
              <DoctorSettingsPanelV2 />
            </div>
          )}
      </div>
    </div>
  );
}

function Timeline({ detail, patient, onDeleteVisit }) {
  const [expandedId, setExpandedId] = useState(null);
  const [expandAll, setExpandAll] = useState(false);
  const [timelineSortOrder, setTimelineSortOrder] = useState("newest");
  const [rxItemsCache, setRxItemsCache] = useState({});
  const [rxLoadingId, setRxLoadingId] = useState(null);
  const [deletingVisitId, setDeletingVisitId] = useState(null);
  // Build a metric chip when the value exists â€” avoids noisy empty fields
  const chip = (label, value, unit, color) => {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    return (
      <span key={label} style={{
        display: "inline-flex", alignItems: "center", gap: 4,
        padding: "3px 9px", borderRadius: 999, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600,
        background: `${color}18`, color: color, border: `1px solid ${color}40`,
      }}>
        <span style={{ opacity: .75, fontWeight: 500 }}>{label}:</span>
        {value}{unit ? <span style={{ opacity: .75, fontWeight: 500 }}>{unit}</span> : null}
      </span>
    );
  };
  // Detail row for expanded visit view
  const detailRow = (label, value) => {
    if (!value || String(value).trim() === "") return null;
    return (
      <div key={label} style={{ display: "flex", gap: 10, padding: "4px 0", borderBottom: "1px solid #f1f5f9" }}>
        <span style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 700, color: "#64748b", minWidth: 120, textTransform: "uppercase", letterSpacing: ".3px" }}>
          {label}
        </span>
        <span style={{ fontSize: "calc(13px + var(--app-text-bump))", color: "#0f172a", flex: 1, whiteSpace: "pre-wrap" }}>
          {String(value)}
        </span>
      </div>
    );
  };
  const paymentStatusLabel = (visitRow) => {
    const fee = Number(visitRow?.visit_fee) || 0;
    const paid = Number(visitRow?.fee_paid) || 0;
    const status = fee > 0 && paid >= fee
      ? "paid"
      : paid > 0
        ? "partial"
        : (visitRow?.payment_status || "pending");
    return status === "paid" ? "Paye" : status === "partial" ? "Partiel" : "En attente";
  };
  const handleDeleteVisit = async (event, visitRow) => {
    event.stopPropagation();
    const visitId = visitRow?.id;
    if (!visitId || deletingVisitId) return;
    const visitDate = String(visitRow?.date_visite || "").slice(0, 16).replace("T", " ");
    const ok = window.confirm(
      `Supprimer cette visite${visitDate ? ` du ${visitDate}` : ""} ? Cette action est definitive.`
    );
    if (!ok) return;
    setDeletingVisitId(visitId);
    try {
      if (onDeleteVisit) {
        await onDeleteVisit(visitId);
      } else {
        await api.deleteVisit(visitId);
      }
      setExpandedId((current) => (current === `v-${visitId}` ? null : current));
    } catch (error) {
      window.alert(`Impossible de supprimer la visite: ${error?.message || "Erreur inconnue"}`);
    } finally {
      setDeletingVisitId(null);
    }
  };

  const entries = useMemo(() => {
    const visits = (detail?.visits || []).map((item) => {
      const taille = item.taille ? Number(item.taille) : null;
      const poids = item.poids ? Number(item.poids) : null;
      const imc = (taille && poids && taille > 0)
        ? (poids / Math.pow(taille / 100, 2)).toFixed(1)
        : null;
      return {
        id: `v-${item.id}`, date: item.date_visite, type: "Visite",
        color: "#2563eb", bg: "#eff6ff", raw: item, imc,
        title: item.motif || item.diagnostics || "Consultation",
        body: [item.diagnostics, item.traitements, item.examens, item.histoire]
          .filter(Boolean).join(" â€” "),
      };
    });
    const docs = (detail?.documents || []).map((item) => ({
      id: `d-${item.id}`, date: item.uploaded_at, type: "Document",
      color: "#10b981", bg: "#ecfdf5",
      title: `${item.type_document || "Document"} â€” ${item.original_name || ""}`,
      body: item.notes || "",
    }));
    const rx = (detail?.prescriptions || []).map((item) => ({
      id: `p-${item.id}`, date: item.created_at, type: "Ordonnance",
      color: "#f59e0b", bg: "#fffbeb",
      title: "Ordonnance",
      body: item.consultation_summary || item.lines || "",
      raw: item,
    }));
    return [...visits, ...docs, ...rx].sort((a, b) => {
      const aDate = String(a.date || "");
      const bDate = String(b.date || "");
      return timelineSortOrder === "oldest"
        ? aDate.localeCompare(bDate)
        : bDate.localeCompare(aDate);
    });
  }, [detail, timelineSortOrder]);
  const timelineSortLabel = timelineSortOrder === "oldest"
    ? "Ancien -> nouveau"
    : "Nouveau -> ancien";

  const typeIcon = { Visite: Stethoscope, Document: FileImage, Ordonnance: ClipboardPlus };

  return (
    <aside style={{
      background: "linear-gradient(180deg,#fff 0%,#f8fafc 100%)",
      border: "1px solid #e5e7eb", borderRadius: 14, padding: 18,
      boxShadow: "0 1px 3px rgba(0,0,0,.04)",
      display: "block",
    }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, paddingBottom: 12, borderBottom: "1px solid #e5e7eb" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: "calc(18px + var(--app-text-bump))" }}>ðŸ•’</span>
          <h2 style={{ margin: 0, fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 800, color: "#0f172a" }}>Historique clinique complet</h2>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            onClick={() => setTimelineSortOrder((order) => order === "oldest" ? "newest" : "oldest")}
            style={{
              display: "inline-flex", alignItems: "center", gap: 6,
              padding: "4px 10px", fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600,
              borderRadius: 999, border: "1px solid #bfdbfe",
              background: "#fff", color: "#1d4ed8",
              cursor: "pointer", whiteSpace: "nowrap",
            }}
            title="Changer l'ordre des evenements"
          >
            <ArrowDownUp size={13} />
            Trier: {timelineSortLabel}
          </button>
          <button
            type="button"
            onClick={() => { setExpandAll(v => !v); setExpandedId(null); }}
            style={{
              padding: "4px 10px", fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600,
              borderRadius: 999, border: "1px solid #cbd5e1",
              background: expandAll ? "#2563eb" : "#fff",
              color: expandAll ? "#fff" : "#475569",
              cursor: "pointer",
            }}
            title="Afficher ou masquer tous les dÃ©tails"
          >
            {expandAll ? "Tout rÃ©duire" : "Tout dÃ©velopper"}
          </button>
          <span className="timeline-count">{entries.length} Ã©vÃ©nements</span>
        </div>
      </header>
      {entries.length === 0 && (
        <div style={{ textAlign: "center", padding: "36px 12px", color: "#64748b" }}>
          <div style={{ fontSize: "calc(32px + var(--app-text-bump))", marginBottom: 6 }}>ðŸ“­</div>
          <strong style={{ fontSize: "calc(13px + var(--app-text-bump))", color: "#0f172a" }}>Aucun Ã©vÃ©nement</strong>
          <p style={{ fontSize: "calc(12px + var(--app-text-bump))", margin: "4px 0 0" }}>Visites, documents et ordonnances apparaÃ®tront ici.</p>
        </div>
      )}
      <div className="timeline-container">
        {entries.slice(0, 60).map((item) => {
          const TypeIcon = typeIcon[item.type] || Clock;
          const v = item.raw || {};
          const chips = item.type === "Visite" ? [
            chip("Poids", v.poids, " kg", "#059669"),
            chip("Taille", v.taille, " cm", "#0891b2"),
            chip("IMC", item.imc, "", "#7c3aed"),
            chip("Tour taille", v.tour_de_taille, " cm", "#b45309"),
            chip("TA", v.tension, " mmHg", "#dc2626"),
            chip("FC", v.frequence_cardiaque, " bpm", "#db2777"),
            chip("GlycÃ©mie", v.glycemie, " g/L", "#ea580c"),
            chip("HbA1c", v.hba1c, " %", "#4f46e5"),
            chip("SpOâ‚‚", v.saturation, " %", "#0284c7"),
            chip("Temp", v.temperature, " Â°C", "#e11d48"),
          ].filter(Boolean) : [];
          const expandable = item.type === "Visite" || item.type === "Ordonnance";
          const isExpanded = expandable && (expandAll || expandedId === item.id);
          return (
            <div key={item.id} className="timeline-event">
              <div className="timeline-event__dot" style={{ borderColor: item.color }} />
              <time>{String(item.date || "").slice(0, 16).replace("T", " ")}</time>
              <div
                className="event-card"
                style={{
                  borderLeft: `3px solid ${item.color}`,
                  cursor: expandable ? "pointer" : "default",
                  transition: "box-shadow .15s",
                  boxShadow: isExpanded ? "0 4px 16px rgba(15,23,42,.12)" : "none",
                }}
                onClick={async () => {
                  if (!expandable) return;
                  if (isExpanded) { setExpandedId(null); return; }
                  setExpandedId(item.id);
                  if (item.type === "Ordonnance" && item.raw?.id && !rxItemsCache[item.raw.id]) {
                    setRxLoadingId(item.raw.id);
                    try {
                      const res = await fetch(`${apiBase}/api/prescriptions/${item.raw.id}/items`);
                      if (res.ok) {
                        const data = await res.json();
                        setRxItemsCache((cur) => ({ ...cur, [item.raw.id]: data.items || [] }));
                      }
                    } catch { /* ignore */ }
                    setRxLoadingId(null);
                  }
                }}
              >
                <div className="event-card__header">
                  <span className="event-card__badge" style={{ color: item.color, background: item.bg }}>
                    <TypeIcon size={11} /> {item.type}
                  </span>
                  <strong>{item.title}</strong>
                  {(expandable || item.type === "Visite") && (
                    <div className="event-card__actions">
                      {expandable && (
                        <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", fontWeight: 600 }}>
                          {isExpanded ? "â–² RÃ©duire" : "â–¼ Voir tout"}
                        </span>
                      )}
                      {item.type === "Visite" && v.id && (
                        <button
                          type="button"
                          className="timeline-delete-btn"
                          onClick={(event) => handleDeleteVisit(event, v)}
                          disabled={deletingVisitId === v.id}
                          title="Supprimer cette visite"
                          aria-label="Supprimer cette visite"
                        >
                          {deletingVisitId === v.id ? <Loader2 size={12} /> : <Trash2 size={12} />}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {chips.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                    {chips}
                  </div>
                )}
                {!isExpanded && item.body && (
                  <p style={{ marginTop: chips.length ? 8 : 4 }}>
                    {String(item.body).slice(0, 200)}{String(item.body).length > 200 ? "â€¦" : ""}
                  </p>
                )}
                {!isExpanded && item.type === "Visite" && v.notes && (
                  <p style={{ marginTop: 4, fontStyle: "italic", color: "#64748b", fontSize: "calc(12px + var(--app-text-bump))" }}>
                    {String(v.notes).slice(0, 150)}{String(v.notes).length > 150 ? "â€¦" : ""}
                  </p>
                )}
                {/* â•â•â• EXPANDED VISIT DETAIL â•â•â• */}
                {isExpanded && item.type === "Visite" && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      marginTop: 12, padding: "12px 14px", background: "#f8fafc",
                      borderRadius: 8, border: "1px solid #e2e8f0",
                    }}
                  >
                    <div style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 800, color: "#1e40af", marginBottom: 8, textTransform: "uppercase", letterSpacing: ".5px" }}>
                      DÃ©tails complets de la visite
                    </div>
                    {detailRow("Date", String(v.date_visite || "").slice(0, 16).replace("T", " "))}
                    {detailRow("Type de visite", v.visit_type)}
                    {detailRow("Motif", v.motif)}
                    {detailRow("Histoire de la maladie", v.histoire)}
                    {detailRow("Examens", v.examens)}
                    {detailRow("Diagnostic", v.diagnostics)}
                    {detailRow("Traitements prescrits", v.traitements)}
                    {detailRow("Poids", v.poids ? `${v.poids} kg` : null)}
                    {detailRow("Taille", v.taille ? `${v.taille} cm` : null)}
                    {detailRow("IMC calculÃ©", item.imc)}
                    {detailRow("Tour de taille", v.tour_de_taille ? `${v.tour_de_taille} cm` : null)}
                    {detailRow("Tension artÃ©rielle", v.tension ? `${v.tension} mmHg` : null)}
                    {detailRow("FrÃ©q. cardiaque", v.frequence_cardiaque ? `${v.frequence_cardiaque} bpm` : null)}
                    {detailRow("GlycÃ©mie", v.glycemie ? `${v.glycemie} g/L` : null)}
                    {detailRow("HbA1c", v.hba1c ? `${v.hba1c} %` : null)}
                    {detailRow("Honoraires", v.visit_fee ? `${v.visit_fee} DA` : null)}
                    {detailRow("PayÃ©", v.fee_paid ? `${v.fee_paid} DA` : null)}
                    {detailRow("Statut paiement", paymentStatusLabel(v))}
                  </div>
                )}
                {/* â•â•â• EXPANDED ORDONNANCE DETAIL â•â•â• */}
                {isExpanded && item.type === "Ordonnance" && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      marginTop: 12, padding: "12px 14px", background: "#fffbeb",
                      borderRadius: 8, border: "1px solid #fcd34d",
                    }}
                  >
                    <div style={{ fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 800, color: "#b45309", marginBottom: 8, textTransform: "uppercase", letterSpacing: ".5px" }}>
                      MÃ©dicaments prescrits
                    </div>
                    {rxLoadingId === item.raw?.id ? (
                      <div style={{ fontSize: "calc(12.5px + var(--app-text-bump))", color: "#94a3b8" }}>Chargement des mÃ©dicamentsâ€¦</div>
                    ) : (rxItemsCache[item.raw?.id] || []).length > 0 ? (
                      <ol style={{ paddingLeft: 22, margin: 0, lineHeight: 1.7 }}>
                        {(rxItemsCache[item.raw?.id] || []).map((it) => (
                          <li key={it.id} style={{ marginBottom: 8 }}>
                            <strong style={{ color: "#0f172a" }}>{it.medicine_name}</strong>
                            {it.dosage ? <span style={{ color: "#475569" }}> Â· {it.dosage}</span> : null}
                            {it.frequency ? <span style={{ color: "#475569" }}> Â· {it.frequency}</span> : null}
                            {it.duration ? <span style={{ color: "#64748b" }}> Â· ({it.duration})</span> : null}
                            {it.dci ? <span style={{ color: "#94a3b8", fontSize: "calc(11.5px + var(--app-text-bump))" }}> â€” {it.dci}</span> : null}
                            {it.instructions ? <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b", fontStyle: "italic", marginTop: 2 }}>{it.instructions}</div> : null}
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <div style={{ fontSize: "calc(13px + var(--app-text-bump))", color: "#0f172a", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                        {item.raw?.lines || "Aucun mÃ©dicament enregistrÃ©."}
                      </div>
                    )}
                    {item.raw?.consultation_summary && (
                      <div style={{ marginTop: 12, padding: "10px 12px", background: "#f8fafc", borderLeft: "3px solid #3b82f6", borderRadius: 6, fontSize: "calc(12.5px + var(--app-text-bump))", color: "#475569", lineHeight: 1.55 }}>
                        <strong style={{ color: "#0f172a", display: "block", marginBottom: 3 }}>RÃ©sumÃ© de consultation</strong>
                        {item.raw.consultation_summary}
                      </div>
                    )}
                    <div style={{ marginTop: 10, display: "flex", gap: 8, justifyContent: "flex-end" }}>
                      {item.raw?.id && (
                        <>
                          <button
                            onClick={(e) => { e.stopPropagation(); printPrescription(item.raw.id); }}
                            style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 10px", background: "#2563eb", color: "#fff", border: "none", borderRadius: 6, fontWeight: 600, fontSize: "calc(11px + var(--app-text-bump))", cursor: "pointer" }}
                          >
                            <FileText size={12} /> PDF
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); window.open(`${apiBase}/api/prescriptions/${item.raw.id}/preview`, "_blank"); }}
                            style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "5px 10px", background: "#fff", color: "#2563eb", border: "1px solid #bfdbfe", borderRadius: 6, fontWeight: 600, fontSize: "calc(11px + var(--app-text-bump))", cursor: "pointer" }}
                          >
                            <Eye size={12} /> AperÃ§u
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {!entries.length && (
          <div className="empty-state empty-state--subtle">
            <Clock size={24} />
            <p>Aucun historique pour ce patient</p>
          </div>
        )}
      </div>
    </aside>
  );
}

// =====================================================================
// AI & CRÃ‰DITS PAGE (uses cloud API for subscription/credits/HF chat)
// =====================================================================
function CloudConfigCard({ onConfigured }) {
  const cfg = getCloudConfig();
  const [serverUrl, setServerUrl] = useState(cfg.url || "");
  const [doctorId, setDoctorId] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  function saveServerUrl() {
    setMsg("");
    try {
      const url = setCloudBaseUrl(serverUrl);
      setServerUrl(url);
      setMsg("URL serveur IA enregistree.");
      if (isCloudConfigured() && onConfigured) setTimeout(() => onConfigured(), 250);
    } catch (e) {
      setMsg("Erreur: " + e.message);
    }
  }

  async function save() {
    setBusy(true); setMsg("");
    try {
      await cloudAi.login(doctorId, secret, serverUrl);
      const sub = await cloudAi.subscription();
      const limits = cloudLimitState(sub);
      setServerUrl(getCloudConfig().url || serverUrl);
      setDoctorId("");
      setSecret("");
      setMsg(`Connecte. Jour: ${formatLimitValue(limits.dailyRemaining)} restant(s), mois: ${sub.unlimited ? "Illimite" : formatLimitValue(limits.monthlyRemaining)} restant(s).`);
      setTimeout(() => onConfigured && onConfigured(), 800);
    } catch (e) {
      setMsg("Erreur: " + e.message);
    }
    setBusy(false);
  }

  return (
    <section className="card cloud-config-card">
      <header className="card__header"><h2>Configuration IA Cloud</h2></header>
      <p style={{ color: "var(--text-muted)", fontSize: "calc(13px + var(--app-text-bump))", marginBottom: 16 }}>
        L'IA medicale est geree par votre administrateur. Connectez-vous avec le Doctor ID et le secret fournis
        depuis le panneau admin. Le navigateur conserve uniquement le token de session.
      </p>
      <div className="form-grid">
        <label>URL serveur IA
          <input type="url" value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} placeholder={cfg.defaultUrl || "https://votre-serveur-ia.com"} />
        </label>
        <label>Doctor ID
          <input type="text" value={doctorId} onChange={(e) => setDoctorId(e.target.value)} placeholder="uuid fourni par l'admin" />
        </label>
        <label>Secret
          <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="secret fourni par l'admin" />
        </label>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button className="btn btn--secondary" onClick={saveServerUrl} disabled={busy || !serverUrl.trim()}>
          Enregistrer URL
        </button>
        <button className="btn btn--primary" onClick={save} disabled={busy || !serverUrl.trim() || !doctorId.trim() || !secret.trim()}>
          {busy ? "Connexion..." : "Connecter"}
        </button>
      </div>
      {msg && <div className={msg.startsWith("Erreur") ? "soft-error" : "soft-ok"} style={{ marginTop: 12 }}>{msg}</div>}
    </section>
  );
}

function AICreditsPage() {
  const [configured, setConfigured] = useState(isCloudConfigured());
  const [sub, setSub] = useState(null);
  const [logs, setLogs] = useState([]);
  const [stats, setStats] = useState({ total_used: 0, cache_hits: 0, daily: [] });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showConfig, setShowConfig] = useState(false);

  async function refresh() {
    let ready = isCloudConfigured();
    if (!ready) {
      try {
        ready = await hydrateCloudConfigFromBackend();
      } catch {}
    }
    if (!ready) { setConfigured(false); return; }
    setConfigured(true);
    setLoading(true);
    setError("");
    try {
      const [s, l] = await Promise.all([cloudAi.subscription(), cloudAi.logs()]);
      setSub(s);
      setLogs(l.rows || []);
      setStats({ total_used: l.total_used || 0, cache_hits: l.cache_hits || 0, daily: l.daily || [] });
    } catch (e) {
      setError(e.message || "Erreur de chargement");
    }
    setLoading(false);
  }

  useEffect(() => { refresh(); }, []);

  function handleConfigured() {
    setConfigured(true);
    setShowConfig(false);
    refresh();
  }

  async function disconnectCloud() {
    if (!confirm("DÃ©connecter l'IA cloud ? Les paramÃ¨tres seront effacÃ©s.")) return;
    clearCloudSession();
    setConfigured(false);
    setShowConfig(false);
    setSub(null);
    setLogs([]);
  }

  // Plan changes & toggle are admin-controlled in cloud mode; not exposed to doctor
  async function changePlan(plan_name) {
    alert("Le changement de plan est gÃ©rÃ© par votre administrateur. Contactez-le.");
  }
  async function toggleAI() {
    alert("L'activation/dÃ©sactivation de l'IA est gÃ©rÃ©e par votre administrateur. Contactez-le.");
  }

  // Not yet configured: show only the cloud config card
  if (!configured) {
    return (
      <div className="ai-credits-page">
        <header className="directory-header">
          <div className="directory-title">
            <h1>IA & limites</h1>
            <p>Connectez-vous avec le Doctor ID et le secret fournis par votre administrateur.</p>
          </div>
        </header>
        <CloudConfigCard onConfigured={handleConfigured} />
      </div>
    );
  }

  if (loading) return <div className="ai-credits-page"><div className="ai-credits-loading">Chargementâ€¦</div></div>;
  if (!sub) return (
    <div className="ai-credits-page">
      <div className="soft-error">{error || "Impossible de charger l'abonnement IA"}</div>
      <div style={{ marginTop: 12 }}>
        <button className="btn btn--secondary" onClick={refresh}>RÃ©essayer</button>
        <button className="btn btn--ghost" onClick={() => setShowConfig((value) => !value)} style={{ marginLeft: 8 }}>Reconfigurer</button>
        <button className="btn btn--ghost" onClick={disconnectCloud} style={{ marginLeft: 8 }}>Deconnecter</button>
      </div>
      {showConfig && <div style={{ marginTop: 16 }}><CloudConfigCard onConfigured={handleConfigured} /></div>}
    </div>
  );

  const limits = cloudLimitState(sub);
  const dailyRatio = limitRatio(limits.dailyUsed, limits.dailyLimit);
  const monthlyRatio = limitRatio(limits.monthlyUsed, limits.monthlyLimit);
  const statusMessages = cloudSubscriptionMessages(sub);
  let healthClass = statusMessages.length ? "is-danger" : "is-ok";
  let healthLabel = statusMessages.length ? "Action requise" : "IA disponible";
  if (!statusMessages.length && (dailyRatio >= 0.8 || monthlyRatio >= 0.8)) {
    healthClass = "is-warning";
    healthLabel = "Limite proche";
  }

  const costs = sub.credit_costs || sub.action_costs || {};
  const costRows = [
    { key: "chat", label: formatCloudActionType("chat"), cost: costs.chat ?? "--" },
    { key: "lab_analysis", label: formatCloudActionType("lab_analysis"), cost: costs.lab_analysis ?? "--" },
    { key: "pdf_analysis", label: formatCloudActionType("pdf_analysis"), cost: costs.pdf_analysis ?? "--" },
    { key: "ecg_analysis", label: formatCloudActionType("ecg_analysis"), cost: costs.ecg_analysis ?? "--" },
    { key: "image_analysis", label: formatCloudActionType("image_analysis"), cost: costs.image_analysis ?? "--" },
    { key: "multimodal_analysis", label: formatCloudActionType("multimodal_analysis"), cost: costs.multimodal_analysis ?? "--" },
    { key: "irm_analysis", label: formatCloudActionType("irm_analysis"), cost: costs.irm_analysis ?? "--" },
  ];

  const plans = sub.plans || {};
  const maxDaily = Math.max(1, ...stats.daily.map((d) => d.credits ?? d.used ?? d.count ?? 0));

  return (
    <div className="ai-credits-page">
      <header className="directory-header">
        <div className="directory-title">
          <h1>IA & limites</h1>
          <p>Suivez vos limites quotidiennes et mensuelles, le modele assigne et l'historique d'utilisation.</p>
        </div>
        <div className="ai-credits-toolbar">
          <button className="btn btn--secondary" onClick={refresh} disabled={busy}>Actualiser</button>
          <button className="btn btn--ghost" onClick={() => setShowConfig((value) => !value)}>
            {showConfig ? "Masquer" : "Reconfigurer"}
          </button>
        </div>
      </header>

      {error && <div className="soft-error">{error}</div>}
      {showConfig && <CloudConfigCard onConfigured={handleConfigured} />}

      {statusMessages.map((message) => (
        <div key={message} className="soft-error" style={{ marginBottom: 10 }}>{message}</div>
      ))}

      {/* === Top stat cards === */}
      <div className="ai-credits-stats">
        <div className={`ai-credit-card ${healthClass}`}>
          <div className="ai-credit-card__label">Etat IA</div>
          <div className="ai-credit-card__value">{sub.active === false || sub.ai_enabled === false ? "Bloquee" : "Active"}</div>
          <div className="ai-credit-card__sub">{healthLabel}</div>
        </div>
        <div className={`ai-credit-card ${healthClass}`}>
          <div className="ai-credit-card__label">Restant aujourd'hui</div>
          <div className="ai-credit-card__value">{formatLimitValue(limits.dailyRemaining)}</div>
          <div className="ai-credit-card__sub">{formatLimitValue(limits.dailyUsed)} / {formatLimitValue(limits.dailyLimit)} utilises</div>
        </div>
        <div className="ai-credit-card is-neutral">
          <div className="ai-credit-card__label">Restant ce mois</div>
          <div className="ai-credit-card__value">{sub.unlimited ? "Illimite" : formatLimitValue(limits.monthlyRemaining)}</div>
          <div className="ai-credit-card__sub">{formatLimitValue(limits.monthlyUsed)} / {sub.unlimited ? "Illimite" : formatLimitValue(limits.monthlyLimit)} utilises</div>
        </div>
        <div className="ai-credit-card is-neutral">
          <div className="ai-credit-card__label">Cle assignee</div>
          <div className="ai-credit-card__value">{sub.assigned_api_key_name || "Non assignee"}</div>
          <div className="ai-credit-card__sub">{[sub.ai_provider, sub.ai_model].filter(Boolean).join(" / ") || "Modele non renseigne"}</div>
        </div>
      </div>

      {limits.dailyLimit !== null && (
        <div className="ai-credit-progress">
          <div className="ai-credit-progress__bar">
            <div className={`ai-credit-progress__fill ${limits.dailyRemaining <= 0 ? "is-danger" : dailyRatio >= 0.8 ? "is-warning" : "is-ok"}`} style={{ width: `${dailyRatio * 100}%` }} />
          </div>
          <div className="ai-credit-progress__label">Aujourd'hui: {formatLimitValue(limits.dailyUsed)} / {formatLimitValue(limits.dailyLimit)} utilises</div>
        </div>
      )}

      {!sub.unlimited && limits.monthlyLimit !== null && (
        <div className="ai-credit-progress">
          <div className="ai-credit-progress__bar">
            <div className={`ai-credit-progress__fill ${limits.monthlyRemaining <= 0 ? "is-danger" : monthlyRatio >= 0.8 ? "is-warning" : "is-ok"}`} style={{ width: `${monthlyRatio * 100}%` }} />
          </div>
          <div className="ai-credit-progress__label">Ce mois: {formatLimitValue(limits.monthlyUsed)} / {formatLimitValue(limits.monthlyLimit)} utilises</div>
        </div>
      )}

      {/* === Plans === */}
      {Object.keys(plans).length > 0 && (
        <section className="ai-credits-section">
          <h2>Plans disponibles</h2>
          <div className="ai-credits-plans">
            {Object.entries(plans).map(([key, p]) => (
              <div key={key} className={`ai-credit-plan ${sub.plan_name === key ? "is-current" : ""}`}>
                <div className="ai-credit-plan__name">{p.label}</div>
                <div className="ai-credit-plan__credits">
                  {p.unlimited ? "Illimite" : (p.monthly_limit ?? p.monthly_credits)}
                  <span>{p.unlimited ? "illimites" : "requetes/mois"}</span>
                </div>
                {sub.plan_name === key ? (
                  <div className="ai-credit-plan__current">Plan actuel</div>
                ) : (
                  <button className="btn btn--primary ai-credit-plan__btn" onClick={() => changePlan(key)} disabled={busy}>
                    Choisir
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* === Costs === */}
      <section className="ai-credits-section">
        <h2>Actions IA</h2>
        <table className="ai-credits-table">
          <thead><tr><th>Action</th><th>Cout</th></tr></thead>
          <tbody>
            {costRows.map((r) => (
              <tr key={r.key}><td>{r.label}</td><td><strong>{r.cost}</strong></td></tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* === Daily usage chart === */}
      {stats.daily.length > 0 && (
        <section className="ai-credits-section">
          <h2>Utilisation (30 derniers jours)</h2>
          <div className="ai-credits-chart">
            {stats.daily.slice().reverse().map((d) => {
              const dayValue = d.credits ?? d.used ?? d.count ?? 0;
              return (
              <div key={d.day} className="ai-credits-chart__bar" title={`${d.day}: ${dayValue}`}>
                <div className="ai-credits-chart__fill" style={{ height: `${(dayValue / maxDaily) * 100}%` }} />
                <div className="ai-credits-chart__day">{d.day.slice(8)}</div>
              </div>
              );
            })}
          </div>
        </section>
      )}

      {/* === Recent actions === */}
      <section className="ai-credits-section">
        <h2>DerniÃ¨res actions ({logs.length})</h2>
        {logs.length === 0 ? (
          <div className="empty-state empty-state--subtle"><Bot size={20} /><p>Aucune action IA enregistrÃ©e pour le moment.</p></div>
        ) : (
          <table className="ai-credits-table">
            <thead><tr><th>Date</th><th>Action</th><th>Utilisation</th><th>Statut</th></tr></thead>
            <tbody>
              {logs.slice(0, 20).map((log) => (
                <tr key={log.id}>
                  <td>{String(log.created_at || "").slice(0, 16).replace("T", " ")}</td>
                  <td>{formatCloudActionType(log.action_type)}</td>
                  <td><strong>{log.credits_used ?? log.tokens_used ?? "-"}</strong></td>
                  <td>
                    {log.cached ? <span className="badge badge--info">Cache</span>
                    : log.success ? <span className="badge badge--ok">OK</span>
                    : <span className="badge badge--err">Ã‰chec</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="ai-safety-note">
        <AlertTriangle size={14} /> Analyse IA Ã  vÃ©rifier par le mÃ©decin. Aucun diagnostic ou prescription automatique.
      </div>
    </div>
  );
}

function BackendSplash({ ready, failed }) {
  return (
    <div className="backend-splash">
      <div className="backend-splash__card">
        <div className="backend-splash__logo">
          <img className="app-logo-img" src={APP_LOGO_SRC} alt="MediSmart logo" />
        </div>
        <h1 className="backend-splash__title">MediSmart Pro</h1>
        <p className="backend-splash__sub">Medical Intelligence</p>
        {failed ? (
          <>
            <div className="backend-splash__error">
              Impossible de dÃ©marrer le serveur. Relancez l'application.
            </div>
            <button className="backend-splash__retry" onClick={() => window.location.reload()}>
              RÃ©essayer
            </button>
          </>
        ) : (
          <div className="backend-splash__loader">
            <div className="backend-splash__bar" />
          </div>
        )}
        <p className="backend-splash__hint">
          {failed ? "Erreur de dÃ©marrage" : "DÃ©marrage du serveur mÃ©dicalâ€¦"}
        </p>
      </div>
    </div>
  );
}

// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// Patient Directory â€” compact 2-column layout, fast & doctor-friendly
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
function PatientDirectory({
  patients, total, displayedTotal, search, setSearch,
  offset, pageSize, hasMore, onNext, onPrev,
  onOpen, onOpenWithTab, onNewPatient, fullname,
}) {
  const [filter, setFilter] = useState("all");
  const [previewId, setPreviewId] = useState(null);
  const searchRef = useRef(null);

  // Keyboard shortcuts: "/" focus search, Escape clears, Enter opens first
  useEffect(() => {
    function onKey(e) {
      const tag = (e.target?.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "textarea" || e.target?.isContentEditable;
      if (e.key === "/" && !typing) { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === "Escape" && document.activeElement === searchRef.current) {
        setSearch(""); searchRef.current?.blur();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setSearch]);

  // Risk classification (client-side, no API change)
  function computeRisk(p) {
    if (!p) return null;
    const age = Number(p.age) || 0;
    const hasDisease = !!(p.maladies && String(p.maladies).trim());
    const hasAllergy = !!(p.allergies && String(p.allergies).trim());
    if (age >= 75 || (age >= 65 && hasDisease)) return { level: "high",   label: "ðŸ”´ Ã€ risque",  color: "#dc2626", bg: "#fef2f2" };
    if (age >= 60 || hasDisease)                  return { level: "medium", label: "ðŸŸ  Surveillance", color: "#d97706", bg: "#fffbeb" };
    if (hasAllergy)                                return { level: "low",    label: "ðŸŸ¡ Allergie",   color: "#ca8a04", bg: "#fefce8" };
    return null;
  }

  function isToday(iso) {
    if (!iso) return false;
    const d = new Date(iso);
    if (isNaN(d)) return false;
    const t = new Date();
    return d.getFullYear() === t.getFullYear() && d.getMonth() === t.getMonth() && d.getDate() === t.getDate();
  }
  function isOld(iso) {
    if (!iso) return true;
    const d = new Date(iso);
    if (isNaN(d)) return true;
    return (Date.now() - d.getTime()) > 365 * 24 * 3600 * 1000;
  }
  function fmtDate(iso) {
    if (!iso) return "â€”";
    const d = new Date(iso);
    if (isNaN(d)) return String(iso).slice(0, 10);
    return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
  }
  function initials(p) {
    return ((p.prenom?.[0] || "") + (p.nom?.[0] || "")).toUpperCase() || "?";
  }
  const AVATAR_PALETTE = ["#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4", "#84cc16", "#ef4444", "#6366f1", "#14b8a6"];
  function avatarColor(p) {
    const k = (p.id || 0) + ((p.nom || "").charCodeAt(0) || 0);
    return AVATAR_PALETTE[k % AVATAR_PALETTE.length];
  }

  const FILTERS = [
    { id: "all",      label: "Tous",                emoji: "ðŸ‘¥" },
    { id: "today",    label: "Aujourd'hui",         emoji: "ðŸ“…" },
    { id: "risk",     label: "Ã€ risque",            emoji: "âš ï¸" },
    { id: "no_phone", label: "Sans tÃ©lÃ©phone",      emoji: "ðŸ“µ" },
    { id: "old",      label: "Visite ancienne",     emoji: "â°" },
  ];

  const filtered = patients.filter(p => {
    if (filter === "today")    return isToday(p.last_visit);
    if (filter === "risk")     return !!computeRisk(p) && computeRisk(p).level !== "low";
    if (filter === "no_phone") return !p.telephone;
    if (filter === "old")      return isOld(p.last_visit);
    return true;
  });

  const preview = patients.find(p => p.id === previewId) || null;
  const currentPage = Math.floor(offset / pageSize) + 1;
  const totalPages = Math.max(1, Math.ceil((displayedTotal || 0) / pageSize));

  function handleSearchKey(e) {
    if (e.key === "Enter" && filtered[0]) onOpen(filtered[0].id);
  }

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", background: "#fafbfc" }}>
      {/* â”€â”€ Header â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      <div style={{ padding: "14px 20px 10px", background: "#fff", borderBottom: "1px solid #e5e7eb", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "calc(18px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: 8 }}>
              <span>ðŸ‘¥</span> Annuaire des Patients
            </h1>
            <p style={{ margin: "2px 0 0", fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b" }}>
              {total} dossiers Â· {filtered.length} affichÃ©s{search ? ` Â· "${search}"` : ""}
            </p>
          </div>
          <button onClick={onNewPatient}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 14px", background: "#3b82f6", color: "#fff", border: "none", borderRadius: 8, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", boxShadow: "0 1px 2px rgba(59,130,246,.2)" }}>
            <Plus size={15} /> Nouveau Patient
          </button>
        </div>

        {/* Search bar */}
        <div style={{ position: "relative", marginBottom: 10 }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
          <input
            ref={searchRef}
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={handleSearchKey}
            placeholder='Rechercher par nom, prÃ©nom, tÃ©lÃ©phone, codeâ€¦  (appuyez sur "/" pour focus)'
            style={{ width: "100%", padding: "9px 36px 9px 36px", fontSize: "calc(13px + var(--app-text-bump))", border: "1px solid #d1d5db", borderRadius: 8, outline: "none", background: "#fff", color: "#0f172a", boxSizing: "border-box" }}
            onFocus={e => e.target.style.borderColor = "#3b82f6"}
            onBlur={e => e.target.style.borderColor = "#d1d5db"}
          />
          {search && (
            <button onClick={() => setSearch("")} title="Effacer (Ã‰chap)"
              style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "#f1f5f9", border: "none", borderRadius: 6, padding: "3px 5px", cursor: "pointer", display: "flex", alignItems: "center", color: "#64748b" }}>
              <X size={12} />
            </button>
          )}
        </div>

        {/* Filter pills */}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {FILTERS.map(f => (
            <button key={f.id} onClick={() => setFilter(f.id)}
              style={{
                display: "inline-flex", alignItems: "center", gap: 4,
                padding: "5px 11px", fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 600,
                border: filter === f.id ? "1px solid #3b82f6" : "1px solid #e5e7eb",
                background: filter === f.id ? "#eff6ff" : "#fff",
                color: filter === f.id ? "#1d4ed8" : "#475569",
                borderRadius: 999, cursor: "pointer", transition: "all .12s",
              }}>
              <span>{f.emoji}</span>{f.label}
            </button>
          ))}
        </div>
      </div>

      {/* â”€â”€ 2-column body â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      <div style={{ flex: 1, display: "grid", gridTemplateColumns: preview ? "1fr 320px" : "1fr", gap: 0, overflow: "hidden", minHeight: 0 }}>
        {/* List */}
        <div style={{ overflowY: "auto", padding: "8px 16px 16px" }}>
          {filtered.length === 0 ? (
            <div style={{ textAlign: "center", padding: "60px 20px", color: "#64748b" }}>
              <div style={{ fontSize: "calc(36px + var(--app-text-bump))", marginBottom: 8 }}>ðŸ”</div>
              <div style={{ fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 600, marginBottom: 4 }}>Aucun patient trouvÃ©</div>
              <div style={{ fontSize: "calc(12px + var(--app-text-bump))", marginBottom: 14 }}>{search ? `Aucun rÃ©sultat pour "${search}"` : "La liste est vide"}</div>
              <button onClick={onNewPatient}
                style={{ padding: "8px 16px", background: "#3b82f6", color: "#fff", border: "none", borderRadius: 8, fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Plus size={14} /> Nouveau patient
              </button>
            </div>
          ) : (
            <>
              {filtered.map(p => {
                const risk = computeRisk(p);
                const isSelected = previewId === p.id;
                const color = avatarColor(p);
                return (
                  <div key={p.id}
                    onClick={() => setPreviewId(p.id)}
                    onDoubleClick={() => onOpen(p.id)}
                    style={{
                      display: "flex", alignItems: "center", gap: 10,
                      padding: "9px 12px", marginBottom: 4,
                      background: isSelected ? "#eff6ff" : "#fff",
                      border: `1px solid ${isSelected ? "#bfdbfe" : "#e5e7eb"}`,
                      borderRadius: 8, cursor: "pointer", transition: "all .1s",
                    }}
                    onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = "#f8fafc"; }}
                    onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = "#fff"; }}
                  >
                    {/* Avatar */}
                    <div style={{ width: 34, height: 34, borderRadius: "50%", background: color, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, flexShrink: 0 }}>
                      {initials(p)}
                    </div>
                    {/* Info */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 2 }}>
                        <span style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {p.sexe === "F" ? "ðŸ‘©" : p.sexe === "M" ? "ðŸ‘¨" : "ðŸ‘¤"} {correctName(p.nom, p.prenom).nom} {correctName(p.nom, p.prenom).prenom}
                        </span>
                        {risk && (
                          <span style={{ fontSize: "calc(9.5px + var(--app-text-bump))", fontWeight: 700, padding: "1px 6px", borderRadius: 4, background: risk.bg, color: risk.color, whiteSpace: "nowrap" }}>
                            {risk.label}
                          </span>
                        )}
                      </div>
                      <div style={{ display: "flex", gap: 10, fontSize: "calc(11px + var(--app-text-bump))", color: "#64748b", flexWrap: "wrap" }}>
                        <span>ðŸ†” {p.code || `#${p.id}`}</span>
                        <span>ðŸŽ‚ {p.age || "?"} ans</span>
                        {p.telephone ? <span>ðŸ“ž {p.telephone}</span> : <span style={{ color: "#cbd5e1" }}>ðŸ“µ Sans tÃ©l.</span>}
                        <span>ðŸ“… {fmtDate(p.last_visit)}</span>
                      </div>
                    </div>
                    {/* Actions */}
                    <div style={{ display: "flex", gap: 4, flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                      <button onClick={() => onOpen(p.id)} title="Voir le dossier"
                        style={{ padding: "5px 10px", background: "#eff6ff", color: "#1d4ed8", border: "1px solid #bfdbfe", borderRadius: 6, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 3 }}>
                        ðŸ‘ Voir
                      </button>
                      <button onClick={() => onOpenWithTab(p.id, "new-visit")} title="Nouvelle visite"
                        style={{ padding: "5px 10px", background: "#f0fdf4", color: "#15803d", border: "1px solid #bbf7d0", borderRadius: 6, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 3 }}>
                        âž• Visite
                      </button>
                      <button onClick={() => onOpenWithTab(p.id, "templates")} title="Ordonnance"
                        style={{ padding: "5px 10px", background: "#fef3c7", color: "#92400e", border: "1px solid #fde68a", borderRadius: 6, fontSize: "calc(11px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 3 }}>
                        ðŸ’Š Ordo.
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Pagination */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 4px", borderTop: "1px solid #e5e7eb", marginTop: 6 }}>
                <span style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b" }}>
                  Page {currentPage} / {totalPages} Â· {pageSize} par page
                </span>
                <div style={{ display: "flex", gap: 6 }}>
                  <button onClick={onPrev} disabled={offset === 0}
                    style={{ padding: "6px 12px", background: offset === 0 ? "#f1f5f9" : "#fff", color: offset === 0 ? "#cbd5e1" : "#475569", border: "1px solid #e5e7eb", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: offset === 0 ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <ChevronLeft size={13} /> PrÃ©cÃ©dent
                  </button>
                  <button onClick={onNext} disabled={!hasMore}
                    style={{ padding: "6px 12px", background: !hasMore ? "#f1f5f9" : "#fff", color: !hasMore ? "#cbd5e1" : "#475569", border: "1px solid #e5e7eb", borderRadius: 6, fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: !hasMore ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}>
                    Suivant <ChevronRight size={13} />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Preview panel */}
        {preview && (
          <aside style={{ background: "#fff", borderLeft: "1px solid #e5e7eb", padding: "14px 16px", overflowY: "auto" }}>
            <button onClick={() => setPreviewId(null)} title="Fermer"
              style={{ float: "right", background: "none", border: "none", color: "#94a3b8", cursor: "pointer", padding: 2 }}>
              <X size={14} />
            </button>
            <div style={{ width: 56, height: 56, borderRadius: "50%", background: avatarColor(preview), color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "calc(20px + var(--app-text-bump))", fontWeight: 700, marginBottom: 10 }}>
              {initials(preview)}
            </div>
            <h3 style={{ margin: "0 0 2px", fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>
              {preview.sexe === "F" ? "ðŸ‘©" : preview.sexe === "M" ? "ðŸ‘¨" : "ðŸ‘¤"} {fullname(preview)}
            </h3>
            <p style={{ margin: "0 0 10px", fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b" }}>
              ðŸ†” {preview.code || `#${preview.id}`}
            </p>

            {(() => { const r = computeRisk(preview); return r && (
              <div style={{ background: r.bg, color: r.color, padding: "5px 9px", borderRadius: 6, fontSize: "calc(11.5px + var(--app-text-bump))", fontWeight: 700, marginBottom: 10, display: "inline-block" }}>
                {r.label}
              </div>
            ); })()}

            <div style={{ display: "grid", gap: 6, marginBottom: 14, fontSize: "calc(12px + var(--app-text-bump))" }}>
              <div><span style={{ color: "#64748b" }}>ðŸŽ‚ Ã‚ge :</span> <strong>{preview.age || "?"} ans</strong></div>
              <div><span style={{ color: "#64748b" }}>ðŸ“ž TÃ©l. :</span> <strong>{preview.telephone || "â€”"}</strong></div>
              <div><span style={{ color: "#64748b" }}>ðŸ“… Dern. visite :</span> <strong>{fmtDate(preview.last_visit)}</strong></div>
              <div><span style={{ color: "#64748b" }}>ðŸ©º Visites :</span> <strong>{preview.visit_count || 0}</strong></div>
              {preview.adresse && <div><span style={{ color: "#64748b" }}>ðŸ  Adresse :</span> <strong>{preview.adresse}</strong></div>}
            </div>

            {preview.allergies && (
              <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 6, padding: "7px 10px", marginBottom: 8, fontSize: "calc(11.5px + var(--app-text-bump))" }}>
                <strong style={{ color: "#991b1b" }}>âš ï¸ Allergies :</strong> <span style={{ color: "#7f1d1d" }}>{preview.allergies}</span>
              </div>
            )}
            {preview.maladies && (
              <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 6, padding: "7px 10px", marginBottom: 8, fontSize: "calc(11.5px + var(--app-text-bump))" }}>
                <strong style={{ color: "#92400e" }}>ðŸ©¹ AntÃ©cÃ©dents :</strong> <span style={{ color: "#78350f" }}>{preview.maladies}</span>
              </div>
            )}
            {preview.notes && (
              <div style={{ background: "#f0f9ff", border: "1px solid #bae6fd", borderRadius: 6, padding: "7px 10px", marginBottom: 12, fontSize: "calc(11.5px + var(--app-text-bump))" }}>
                <strong style={{ color: "#075985" }}>ðŸ“ Notes :</strong> <span style={{ color: "#0c4a6e" }}>{preview.notes}</span>
              </div>
            )}

            <div style={{ display: "grid", gap: 6 }}>
              <button onClick={() => onOpen(preview.id)}
                style={{ padding: "9px 12px", background: "#3b82f6", color: "#fff", border: "none", borderRadius: 7, fontSize: "calc(12.5px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                ðŸ“‚ Ouvrir le dossier
              </button>
              <button onClick={() => onOpenWithTab(preview.id, "new-visit")}
                style={{ padding: "8px 12px", background: "#f0fdf4", color: "#15803d", border: "1px solid #bbf7d0", borderRadius: 7, fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                âž• Nouvelle visite
              </button>
              <button onClick={() => onOpenWithTab(preview.id, "templates")}
                style={{ padding: "8px 12px", background: "#fef3c7", color: "#92400e", border: "1px solid #fde68a", borderRadius: 7, fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                ðŸ’Š Ordonnance
              </button>
              <button onClick={() => onOpenWithTab(preview.id, "documents")}
                style={{ padding: "8px 12px", background: "#f5f3ff", color: "#6d28d9", border: "1px solid #ddd6fe", borderRadius: 7, fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                ðŸ“± QR Upload
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [backendReady, setBackendReady] = useState(false);
  const [backendFailed, setBackendFailed] = useState(false);
  const [setupDone, setSetupDone] = useState(true);   // assume done; corrected after backend check
  const [isInitialSetup, setIsInitialSetup] = useState(null);  // true if no users exist in DB
  const [specialityId, setSpecialityId] = useState("cardiologie");
  const [hijamaEnabled, setHijamaEnabled] = useState(false);
  const specialityConfig = getSpecialityConfig(specialityId);
  const [user, setUser] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [patients, setPatients] = useState([]);
  const [patientTotal, setPatientTotal] = useState(0);
  const [patientHasMore, setPatientHasMore] = useState(false);
  const [patientOffset, setPatientOffset] = useState(0);
  const [doctorProfile, setDoctorProfile] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [creatingPatient, setCreatingPatient] = useState(false);
  const [detail, setDetail] = useState(null);
  const [patientLoading, setPatientLoading] = useState(false);
  const [patientForm, setPatientForm] = useState(blankPatient);
  const [visit, setVisit] = useState(makeBlankVisit);
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [page, setPage] = useState("patients");
  const [legacySqlActive, setLegacySqlActive] = useState(null);
  const [legacySqlLocalImport, setLegacySqlLocalImport] = useState(null);
  const [patientSection, setPatientSection] = useState("dossier");
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState("new-visit");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [medications, setMedications] = useState([]);
  const [aiWarnings, setAiWarnings] = useState(null);
  const [uploadMode, setUploadMode] = useState(null);
  const [backupMessage, setBackupMessage] = useState("");
  const [patientConflict, setPatientConflict] = useState(null);
  const [patientAutosaveStatus, setPatientAutosaveStatus] = useState("");
  const [visitAutosaveStatus, setVisitAutosaveStatus] = useState("");
  const searchRef = useRef(null);
  const lastSavedPatientSnapshotRef = useRef("");
  const lastSavedVisitSnapshotRef = useRef("");
  const patientAutosaveTimerRef = useRef(null);
  const visitAutosaveTimerRef = useRef(null);
  const patientAutosaveInFlightRef = useRef(false);
  const visitAutosaveInFlightRef = useRef(false);
  const patientAutosavePendingRef = useRef(false);
  const visitAutosavePendingRef = useRef(false);
  const patientFormRef = useRef(blankPatient);
  const visitRef = useRef(makeBlankVisit());
  const selectedPatientIdRef = useRef(null);

  const selectedPatient = detail?.patient || null;
  patientFormRef.current = patientForm;
  visitRef.current = visit;
  selectedPatientIdRef.current = selectedPatient?.id || null;
  const legacySqlGuardImport = legacySqlActive || legacySqlLocalImport;
  const isLegacyImportRunning = isActiveLegacyImport(legacySqlGuardImport);
  const isCardiologyView = specialityConfig?.id === "cardiologie";
  const isGeneralistView = specialityConfig?.id === "generaliste";
  const duplicateMatches = useMemo(() => {
    const nom = (patientForm.nom || "").trim().toLowerCase();
    const prenom = (patientForm.prenom || "").trim().toLowerCase();
    if (nom.length < 2 || prenom.length < 2) return [];
    return patients.filter((patient) => {
      if (selectedPatient?.id && patient.id === selectedPatient.id) return false;
      return (patient.nom || "").trim().toLowerCase() === nom && (patient.prenom || "").trim().toLowerCase() === prenom;
    });
  }, [patients, patientForm.nom, patientForm.prenom, selectedPatient?.id]);
  const visibleSearchResults = useMemo(
    () => search.trim() ? patients.filter((patient) => patientMatchesSearch(patient, search)).slice(0, 8) : [],
    [patients, search]
  );

  useEffect(() => {
    if (
      (!isCardiologyView && ["explorations", "scores"].includes(patientSection)) ||
      (!isGeneralistView && patientSection === "growth")
    ) {
      setPatientSection("dossier");
    }
  }, [isCardiologyView, isGeneralistView, patientSection]);

  useEffect(() => {
    const calculated = calculateAgeFromBirthDate(patientForm.date_naissance);
    if (!calculated) return;
    setPatientForm((current) => {
      if (String(current.age || "") === calculated) return current;
      return { ...current, age: calculated };
    });
  }, [patientForm.date_naissance]);


  // â”€â”€ Visit session: resume same-day / recent visit, else local draft â”€â”€
  const visitInitPatientRef = useRef(null);
  useEffect(() => {
    if (!selectedPatient?.id) {
      visitInitPatientRef.current = null;
      return;
    }
    if (detail?.patient?.id !== selectedPatient.id) return;
    if (visitInitPatientRef.current === selectedPatient.id) return;
    visitInitPatientRef.current = selectedPatient.id;
    const sessionVisit = findSessionVisit(detail?.visits || []);
    if (sessionVisit) {
      const mapped = mapServerVisitToForm(sessionVisit);
      setVisit(mapped);
      lastSavedVisitSnapshotRef.current = visitAutosaveSnapshot(mapped);
      try { localStorage.removeItem(`ms_visit_draft_${selectedPatient.id}`); } catch (_) {}
      return;
    }
    try {
      const raw = localStorage.getItem(`ms_visit_draft_${selectedPatient.id}`);
      if (raw) {
        const draft = { ...makeBlankVisit(), ...JSON.parse(raw) };
        setVisit(draft);
        lastSavedVisitSnapshotRef.current = visitAutosaveSnapshot(draft);
        return;
      }
    } catch (_) {}
    const freshVisit = makeBlankVisit();
    setVisit(freshVisit);
    lastSavedVisitSnapshotRef.current = visitAutosaveSnapshot(freshVisit);
  }, [selectedPatient?.id, detail?.patient?.id, detail?.visits]);

  useEffect(() => {
    if (!selectedPatient?.id) return;
    if (visit.id) return;
    const isEmpty = !visitHasAutosaveContent(visit);
    try {
      if (isEmpty) localStorage.removeItem(`ms_visit_draft_${selectedPatient.id}`);
      else localStorage.setItem(`ms_visit_draft_${selectedPatient.id}`, JSON.stringify(visit));
    } catch (_) {}
  }, [visit, selectedPatient?.id]);

  useEffect(() => {
    if (selectedPatient?.id && detail?.patient) {
      lastSavedPatientSnapshotRef.current = patientAutosaveSnapshot(detail.patient);
    }
  }, [selectedPatient?.id, detail?.patient?.id, detail?.patient?.updated_at]);

  async function refreshPatient(patientId = selectedPatientIdRef.current, { syncForm = true, showLoading = false } = {}) {
    if (!patientId) return;
    if (showLoading) setPatientLoading(true);
    try {
      const data = await api.patient(patientId);
      setDetail(data);
      if (syncForm) setPatientForm(data.patient);
      lastSavedPatientSnapshotRef.current = patientAutosaveSnapshot(data.patient);
      return data;
    } finally {
      if (showLoading) setPatientLoading(false);
    }
  }

  const refreshDashboard = useCallback(async () => {
    try {
      setDashboard(await api.dashboard());
    } catch (_) { /* ignore */ }
  }, []);

  const refreshPatientAndFinance = useCallback(async (patientId) => {
    const id = patientId ?? selectedPatient?.id;
    if (id) await refreshPatient(id);
    await refreshDashboard();
  }, [selectedPatient?.id, refreshDashboard]);

  async function refreshUploadMode() {
    try {
      const m = await api.uploadMode();
      setUploadMode(m);
    } catch (e) { /* ignore */ }
  }

  async function load() {
    const [dashResult, patientRowsResult, medsResult, apptsResult] = await Promise.allSettled([
      api.dashboard(),
      api.patients(search),
      api.medications(),
      api.appointments(),
    ]);

    const issues = [];

    if (dashResult.status === "fulfilled") {
      setDashboard(dashResult.value);
    } else {
      issues.push(`Dashboard: ${dashResult.reason?.message || dashResult.reason}`);
    }

    if (patientRowsResult.status === "fulfilled") {
      const rows = patientRowsResult.value.rows || [];
      setPatients(rows);
      setPatientTotal(patientRowsResult.value.filtered_total ?? patientRowsResult.value.total ?? rows.length);
    } else {
      issues.push(`Patients: ${patientRowsResult.reason?.message || patientRowsResult.reason}`);
    }

    if (medsResult.status === "fulfilled") {
      setMedications(medsResult.value.rows || []);
    } else {
      issues.push(`Medicaments: ${medsResult.reason?.message || medsResult.reason}`);
    }

    if (apptsResult.status === "fulfilled") {
      setAppointments(apptsResult.value.rows || []);
    } else {
      issues.push(`RDV: ${apptsResult.reason?.message || apptsResult.reason}`);
    }

    setError(issues.length ? issues.join(" | ") : "");
    refreshUploadMode();
  }

  async function runBackup() {
    try {
      const result = await api.backup();
      const driveTextV2 = result.google_drive_uploaded
        ? `Backup cree et envoye dans Google Drive: ${result.google_drive_file_name || result.google_drive_web_link || result.file_path}`
        : result.google_drive_copy
          ? `Backup cree et copie Google Drive: ${result.google_drive_copy}`
          : result.google_drive_error
            ? `Backup local cree: ${result.file_path}. Google Drive impossible: ${result.google_drive_error}`
            : `Backup local cree dans Telechargements/MEDISMART: ${result.file_path}. Configurez Google Drive dans Parametres pour une copie cloud.`;
      setBackupMessage(driveTextV2);
      setError("");
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    let stopped = false;
    let attempts = 0;
    const MAX = 12;
    const markReady = () => {
      if (stopped) return;
      setBackendReady(true);
      setBackendFailed(false);
    };
    const check = async () => {
      attempts++;
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2500);
        const r = await fetch(`${apiBase}/api/health`, { signal: controller.signal });
        clearTimeout(timeout);
        if (r.ok || r.status < 500) {
          markReady();
          return true;
        }
      } catch (_) {
        if (attempts >= MAX) {
          markReady();
          return true;
        }
      }
      return false;
    };
    check();
    const id = setInterval(async () => {
      if (await check()) clearInterval(id);
    }, 500);
    return () => { stopped = true; clearInterval(id); };
  }, []);

  // Load setup status + speciality after backend is ready
  useEffect(() => {
    if (!backendReady) return;
    fetch(`${apiBase}/api/setup/status`)
      .then(r => r.json())
      .then(d => {
        setSetupDone(!!d.setup_complete);
        if (d.speciality) setSpecialityId(d.speciality);
        setHijamaEnabled(!!d.hijama_enabled);
      })
      .catch(() => setSetupDone(true)); // on error, don't block the app
  }, [backendReady]);

  // Check if database requires initial setup (no users exist)
  useEffect(() => {
    if (!backendReady) return;
    fetch(`${apiBase}/api/auth/check-setup`)
      .then(r => r.json())
      .then(d => {
        setIsInitialSetup(!!d.is_setup_required);
        if (d.is_setup_required) {
          localStorage.removeItem("cardio-user");
          localStorage.removeItem("auth_token");
          localStorage.removeItem("current_user");
          setUser(null);
        }
      })
      .catch(() => setIsInitialSetup(false)); // on error, assume setup done
  }, [backendReady]);

  useEffect(() => {
    if (user && backendReady) {
      load();
      api.doctorProfile().then((profile) => {
        setDoctorProfile(profile);
        if (typeof profile?.hijama_management_enabled === "boolean") {
          setHijamaEnabled(profile.hijama_management_enabled);
        }
      }).catch(() => {});
      api.hijamaSettings().then((settings) => setHijamaEnabled(!!settings.enabled)).catch(() => {});
    }
  }, [user, backendReady]);

  useEffect(() => {
    if (!user?.id) return;
    try {
      localStorage.setItem("current_user", JSON.stringify(user));
      localStorage.setItem("cardio-user", JSON.stringify(user));
      if (!localStorage.getItem("auth_token")) {
        const suffix = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        localStorage.setItem("auth_token", `local-${user.id}-${suffix}`);
      }
    } catch (_) {}
  }, [user]);

  useEffect(() => {
    if (!user || !backendReady) {
      setLegacySqlActive(null);
      return;
    }
    let stopped = false;
    const loadActiveImport = async () => {
      try {
        const data = await legacySqlApi.active();
        if (!stopped) setLegacySqlActive(data.active ? data : null);
      } catch {
        if (!stopped) setLegacySqlActive(null);
      }
    };
    loadActiveImport();
    const timer = window.setInterval(loadActiveImport, 1500);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [user, backendReady]);

  useEffect(() => {
    if (page !== "import-legacy" || !isLegacyImportRunning || !legacySqlGuardImport?.session_id) return;
    const sessionId = legacySqlGuardImport.session_id;
    let cancelSent = false;

    const handleBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = LEGACY_IMPORT_LEAVE_MESSAGE;
      return LEGACY_IMPORT_LEAVE_MESSAGE;
    };

    const cancelOnPageExit = () => {
      if (cancelSent) return;
      cancelSent = true;
      legacySqlApi.cancelOnUnload(sessionId);
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", cancelOnPageExit);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", cancelOnPageExit);
    };
  }, [page, isLegacyImportRunning, legacySqlGuardImport?.session_id]);

  useEffect(() => {
    if (!user) return;
    setPatientOffset(0);
    const timer = setTimeout(() => api.patients(search, DIRECTORY_PAGE_SIZE, 0).then((data) => {
      const rows = data.rows || [];
      setPatients(rows);
      setPatientTotal(data.filtered_total ?? data.total ?? rows.length);
      setPatientHasMore(data.has_more ?? false);
      setPatientOffset(0);
    }).catch((err) => setError(err.message)), 200);
    return () => clearTimeout(timer);
  }, [search, user]);

  async function loadMorePatients() {
    try {
      const data = await api.patients(search, DIRECTORY_PAGE_SIZE, patientOffset);
      const newRows = data.rows || [];
      setPatients(prev => {
        const ids = new Set(prev.map(p => p.id));
        return [...prev, ...newRows.filter(p => !ids.has(p.id))];
      });
      setPatientTotal(data.filtered_total ?? data.total ?? 0);
      setPatientHasMore(data.has_more ?? false);
      setPatientOffset(prev => prev + newRows.length);
    } catch (e) { setError(e.message); }
  }

  // Page-based navigation for the new directory (replaces the page entirely)
  async function loadPatientPage(newOffset) {
    try {
      const safe = Math.max(0, newOffset);
      const data = await api.patients(search, DIRECTORY_PAGE_SIZE, safe);
      const rows = data.rows || [];
      setPatients(rows);
      setPatientTotal(data.filtered_total ?? data.total ?? rows.length);
      setPatientHasMore(data.has_more ?? false);
      setPatientOffset(safe);
    } catch (e) { setError(e.message); }
  }
  function nextPatientPage() {
    if (patientHasMore) loadPatientPage(patientOffset + DIRECTORY_PAGE_SIZE);
  }
  function prevPatientPage() {
    if (patientOffset > 0) loadPatientPage(Math.max(0, patientOffset - DIRECTORY_PAGE_SIZE));
  }
  async function openPatientWithTab(patientId, tabId) {
    const opened = await openPatient(patientId);
    if (opened === false) return;
    if (!tabId) return;
    const sectionMap = {
      templates: "ordonnances",
      template: "ordonnances",
      ordonnance: "ordonnances",
      ordonnances: "ordonnances",
      explorations: isCardiologyView ? "explorations" : "bilans",
      imaging: isCardiologyView ? "explorations" : "bilans",
      rendezvous: "rendezvous",
      appointments: "rendezvous",
      followup: "rendezvous",
      hijama: "hijama",
      bilan: "bilans",
      bilans: "bilans",
      courrier: "courriers",
      courriers: "courriers",
      docs: "internet",
      growth: isGeneralistView ? "growth" : "dossier",
      courbes: isGeneralistView ? "growth" : "dossier",
      croissance: isGeneralistView ? "growth" : "dossier",
      analytics: "analytics",
      stats: "analytics",
      scores: isCardiologyView ? "scores" : "analytics",
      settings: "dossier",
      profile: "dossier",
      reglement: "caisse",
    };
    setActiveTab(tabId);
    if (sectionMap[tabId]) setPatientSection(sectionMap[tabId]);
  }

  useEffect(() => {
    if (!selectedId) return;
    visitInitPatientRef.current = null;
    refreshPatient(selectedId, { showLoading: true }).catch((err) => {
      setDetail(null);
      setPatientForm(blankPatient);
      setVisit(makeBlankVisit());
      setError(err.message);
    });
  }, [selectedId]);

  useEffect(() => {
    if (page === "analytics" || page === "dashboard") {
      refreshDashboard();
    }
  }, [page, refreshDashboard]);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.ctrlKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        startNewPatient();
      }
      if (event.ctrlKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        savePatient();
      }
      if (event.key === "/" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  useEffect(() => {
    anime({
      targets: ".tool-card, .stat-card, .widget-panel, .blue-panel, .patient-card-modern, .dashboard-card, .info-item, .patient-hero",
      opacity: [0, 1],
      translateY: [12, 0],
      delay: anime.stagger(30),
      duration: 350,
      easing: "easeOutQuad"
    });
  }, [selectedId, page, activeTab, dashboard]);


  useEffect(() => {
    const isDocsContext = activeTab === "docs" || patientSection === "internet" || patientSection === "qr" || patientSection === "photos";
    if (!selectedPatient?.id || !isDocsContext) return;
    const timer = window.setInterval(() => {
      refreshPatient(selectedPatient.id).catch((err) => setError(err.message));
    }, 5000);
    return () => window.clearInterval(timer);
  }, [selectedPatient?.id, activeTab, patientSection]);

  useEffect(() => {
    const tunnelStatus = uploadMode?.tunnel?.status;
    const shouldPoll =
      uploadMode?.mode === "remote" &&
      (tunnelStatus === "starting" || !String(uploadMode?.active_url || "").startsWith("https://"));
    if (!shouldPoll) return;
    const timer = window.setInterval(() => {
      refreshUploadMode();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [uploadMode?.mode, uploadMode?.tunnel?.status, uploadMode?.active_url]);

  const importantText = selectedPatient?.notes_importantes || selectedPatient?.allergies || "Aucune alerte patient selectionnee.";

  async function handleLogin(nextUser) {
    syncClinicHeaderFromUser(nextUser);
    if (nextUser?.speciality) setSpecialityId(nextUser.speciality);
    if (typeof nextUser?.hijama_management_enabled === "boolean") {
      setHijamaEnabled(nextUser.hijama_management_enabled);
    }
    setUser(nextUser);
  }

  async function confirmAndCancelLegacyImportIfLeaving(targetPage = "") {
    const leavingImportPage = page === "import-legacy" && targetPage !== "import-legacy";
    if (!leavingImportPage || !isLegacyImportRunning || !legacySqlGuardImport?.session_id) return true;
    const confirmed = window.confirm(LEGACY_IMPORT_LEAVE_CONFIRM);
    if (!confirmed) return false;
    try {
      await legacySqlApi.cancel(legacySqlGuardImport.session_id);
      setLegacySqlActive(null);
      setLegacySqlLocalImport(null);
      setError("");
      return true;
    } catch (e) {
      setError(`Impossible d'annuler l'import: ${e.message || "erreur inconnue"}`);
      return false;
    }
  }

  async function logout() {
    if (!(await confirmAndCancelLegacyImportIfLeaving())) return;
    localStorage.removeItem("cardio-user");
    localStorage.removeItem("auth_token");
    localStorage.removeItem("current_user");
    setUser(null);
  }

  async function startNewPatient() {
    if (!(await confirmAndCancelLegacyImportIfLeaving("patients"))) return false;
    setCreatingPatient(true);
    setPatientConflict(null);
    setSelectedId(null);
    setDetail(null);
    setPatientLoading(false);
    setPatientForm(blankPatient);
    setVisit(makeBlankVisit());
    setAiWarnings(null);
    setPatientSection("dossier");
    setActiveTab(isCardiologyView ? "profile" : "new-visit");
    setPage("patients");
    return true;
  }

  async function openPatient(patientId) {
    if (!(await confirmAndCancelLegacyImportIfLeaving("patients"))) return false;
    const normalizedId = Number.isFinite(Number(patientId)) ? Number(patientId) : patientId;
    if (!normalizedId) {
      setError("Impossible d'ouvrir ce dossier: identifiant patient manquant.");
      return false;
    }
    const isSameSelectedId = String(selectedId || "") === String(normalizedId);
    const isSamePatient = isSameSelectedId && String(selectedPatient?.id || "") === String(normalizedId);
    setCreatingPatient(false);
    setPatientConflict(null);
    if (!isSamePatient) {
      setDetail(null);
      setPatientForm(blankPatient);
      setVisit(makeBlankVisit());
      setPatientLoading(true);
    }
    setSelectedId(normalizedId);
    setPatientSection("dossier");
    setPage("patients");
    setActiveTab(isCardiologyView ? "profile" : "new-visit");
    if (isSameSelectedId) {
      refreshPatient(normalizedId, { showLoading: !isSamePatient }).catch((err) => {
        setDetail(null);
        setPatientForm(blankPatient);
        setVisit(makeBlankVisit());
        setError(err.message);
      });
    }
    return true;
  }

  async function openPatientDirectory() {
    if (!(await confirmAndCancelLegacyImportIfLeaving("patients-list"))) return false;
    setCreatingPatient(false);
    setPatientConflict(null);
    setSelectedId(null);
    setDetail(null);
    setPatientLoading(false);
    setPatientForm(blankPatient);
    setVisit(makeBlankVisit());
    setPatientSection("dossier");
    setPage("patients-list");
    return true;
  }

  async function handleNavClick(navId) {
    if (!(await confirmAndCancelLegacyImportIfLeaving(navId))) return false;
    setPage(navId);
    const tabMap = { "patients": "profile", "ecg-nav": "ecg", "imaging-nav": "imaging", "labs-nav": "imaging", "bmi-nav": "bmi", "medicines-nav": "medicines", "templates-nav": "templates", "settings-nav": "settings" };
    if (tabMap[navId]) setActiveTab(tabMap[navId]);
    return true;
  }

  function patientCanAutosave(form) {
    return !!String(form?.nom || "").trim() && !!String(form?.prenom || "").trim();
  }

  function patientNeedsAutosave(form = patientFormRef.current) {
    return patientCanAutosave(form) && patientAutosaveSnapshot(form) !== lastSavedPatientSnapshotRef.current;
  }

  function visitNeedsAutosave(draft = visitRef.current) {
    const snap = visitAutosaveSnapshot(draft);
    if (snap === lastSavedVisitSnapshotRef.current) return false;
    if (!draft?.id && !visitHasAutosaveContent(draft)) return false;
    return true;
  }

  function queuePatientAutosave(delay = AUTOSAVE_DEBOUNCE_MS) {
    clearTimeout(patientAutosaveTimerRef.current);
    patientAutosaveTimerRef.current = window.setTimeout(() => {
      autoSavePatient().catch(() => {});
    }, delay);
  }

  function queueVisitAutosave(delay = AUTOSAVE_DEBOUNCE_MS) {
    clearTimeout(visitAutosaveTimerRef.current);
    visitAutosaveTimerRef.current = window.setTimeout(() => {
      autoSaveVisit().catch(() => {});
    }, delay);
  }

  async function autoSavePatient() {
    const patientId = selectedPatientIdRef.current;
    const form = patientFormRef.current || {};
    if (!patientId) return;
    if (patientAutosaveInFlightRef.current) {
      patientAutosavePendingRef.current = true;
      return;
    }
    const snap = patientAutosaveSnapshot(form);
    if (snap === lastSavedPatientSnapshotRef.current) return;
    if (!patientCanAutosave(form)) return;
    patientAutosavePendingRef.current = false;
    patientAutosaveInFlightRef.current = true;
    setPatientAutosaveStatus("saving");
    setError("");
    let saveSucceeded = false;
    try {
      const calculatedAge = calculateAgeFromBirthDate(form.date_naissance);
      const payload = { ...form, age: calculatedAge ? Number(calculatedAge) : (form.age ? Number(form.age) : null) };
      await api.updatePatient(patientId, payload);
      saveSucceeded = true;
      lastSavedPatientSnapshotRef.current = snap;
      setPatientConflict(null);
      setPatientAutosaveStatus("saved");
      const formStillMatchesSavedRequest = patientAutosaveSnapshot(patientFormRef.current) === snap;
      await load();
      await refreshPatient(patientId, { syncForm: formStillMatchesSavedRequest });
      window.setTimeout(() => setPatientAutosaveStatus((s) => (s === "saved" ? "" : s)), 2000);
    } catch (saveError) {
      setPatientAutosaveStatus("error");
      if (saveError.details?.existing_patient_id) setPatientConflict(saveError.details);
      setError(saveError.message);
    } finally {
      patientAutosaveInFlightRef.current = false;
      const shouldSaveAgain =
        saveSucceeded &&
        selectedPatientIdRef.current === patientId &&
        (patientAutosavePendingRef.current || patientNeedsAutosave(patientFormRef.current));
      patientAutosavePendingRef.current = false;
      if (shouldSaveAgain) queuePatientAutosave();
    }
  }

  async function savePatient() {
    if (!String(patientForm.nom || "").trim() || !String(patientForm.prenom || "").trim()) {
      setError("Nom et prenom du patient sont obligatoires.");
      return;
    }
    if (selectedPatient?.id) {
      await autoSavePatient();
      return;
    }
    setSaving(true);
    setError("");
    try {
      const calculatedAge = calculateAgeFromBirthDate(patientForm.date_naissance);
      const payload = { ...patientForm, age: calculatedAge ? Number(calculatedAge) : (patientForm.age ? Number(patientForm.age) : null) };
      const created = await api.createPatient(payload);
      setCreatingPatient(false);
      setPatientConflict(null);
      setSelectedId(created.id);
      await load();
      await refreshPatient(created.id);
      setActiveTab(isCardiologyView ? "profile" : "new-visit");
    } catch (saveError) {
      if (saveError.details?.existing_patient_id) {
        setPatientConflict(saveError.details);
      }
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  async function deletePatient(patientIdOverride) {
    const patientId = patientIdOverride ?? selectedPatient?.id;
    if (!patientId) return;
    try {
      await api.deletePatient(patientId);
      if (selectedId === patientId || selectedPatient?.id === patientId) {
        setDetail(null);
        setSelectedId(null);
        setCreatingPatient(false);
        setPatientForm(blankPatient);
        setPatientConflict(null);
        setPage("patients");
        setActiveTab("new-visit");
      }
      setError("");
      await load();
    } catch (e) {
      setError(`Erreur suppression patient: ${e.message || "Erreur inconnue"}`);
      throw e;
    }
  }

  async function deleteVisit(visitId) {
    if (!visitId) return;
    try {
      await api.deleteVisit(visitId);
      if (String(visit?.id || "") === String(visitId)) {
        const nextVisit = makeBlankVisit();
        setVisit(nextVisit);
        lastSavedVisitSnapshotRef.current = visitAutosaveSnapshot(nextVisit);
        if (selectedPatient?.id) {
          try { localStorage.removeItem(`ms_visit_draft_${selectedPatient.id}`); } catch (_) {}
        }
      }
      setError("");
      if (selectedPatient?.id) {
        await refreshPatientAndFinance(selectedPatient.id);
      } else {
        await refreshDashboard();
      }
    } catch (e) {
      setError(`Erreur suppression visite: ${e.message || "Erreur inconnue"}`);
      throw e;
    }
  }

  async function autoSaveVisit() {
    const patientId = selectedPatientIdRef.current;
    const draft = visitRef.current || {};
    if (!patientId) return;
    if (visitAutosaveInFlightRef.current) {
      visitAutosavePendingRef.current = true;
      return;
    }
    const snap = visitAutosaveSnapshot(draft);
    if (snap === lastSavedVisitSnapshotRef.current) return;
    if (!draft.id && !visitHasAutosaveContent(draft)) return;
    visitAutosavePendingRef.current = false;
    visitAutosaveInFlightRef.current = true;
    setVisitAutosaveStatus("saving");
    setError("");
    let saveSucceeded = false;
    try {
      const payload = buildVisitPayload(draft);
      if (draft.id) {
        await api.updateVisit(draft.id, payload);
        lastSavedVisitSnapshotRef.current = snap;
      } else {
        const created = await api.createVisit(patientId, payload);
        const savedVisit = { ...draft, id: created.id };
        lastSavedVisitSnapshotRef.current = visitAutosaveSnapshot(savedVisit);
        setVisit((current) => {
          const next = { ...current, id: created.id };
          return next;
        });
        try { localStorage.removeItem(`ms_visit_draft_${patientId}`); } catch (_) {}
      }
      saveSucceeded = true;
      setVisitAutosaveStatus("saved");
      await refreshPatient(patientId, { syncForm: !patientNeedsAutosave(patientFormRef.current) });
      await refreshDashboard();
      window.setTimeout(() => setVisitAutosaveStatus((s) => (s === "saved" ? "" : s)), 2000);
    } catch (e) {
      setVisitAutosaveStatus("error");
      setError(`Erreur enregistrement consultation: ${e.message || "Erreur inconnue"}`);
    } finally {
      visitAutosaveInFlightRef.current = false;
      const shouldSaveAgain =
        saveSucceeded &&
        selectedPatientIdRef.current === patientId &&
        (visitAutosavePendingRef.current || visitNeedsAutosave(visitRef.current));
      visitAutosavePendingRef.current = false;
      if (shouldSaveAgain) queueVisitAutosave();
    }
  }

  async function saveVisit() {
    await autoSaveVisit();
  }

  useEffect(() => {
    if (!selectedPatient?.id) return;
    if (!patientNeedsAutosave(patientForm)) return;
    queuePatientAutosave();
    return () => clearTimeout(patientAutosaveTimerRef.current);
  }, [patientForm, selectedPatient?.id]);

  useEffect(() => {
    if (!selectedPatient?.id) return;
    if (!visitNeedsAutosave(visit)) return;
    queueVisitAutosave();
    return () => clearTimeout(visitAutosaveTimerRef.current);
  }, [visit, selectedPatient?.id]);

  async function uploadDocument(type, file, notes) {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    if (!file) { setError("Aucun fichier sÃ©lectionnÃ©."); return; }
    setError("");
    try {
      const form = new FormData();
      form.append("type_document", type);
      form.append("notes", notes || "");
      form.append("file", file);
      const result = await api.uploadDocument(patientId, form);
      await refreshPatient(patientId);
      setDashboard(await api.dashboard());
      return result;
    } catch (e) {
      setError(`Erreur upload document: ${e.message || "Erreur inconnue"}`);
      throw e;
    }
  }

  async function saveDocumentNotes(documentId, notes) {
    await api.updateDocumentNotes(documentId, { notes });
    setDetail((current) => ({
      ...current,
      documents: (current?.documents || []).map((doc) => doc.id === documentId ? { ...doc, notes } : doc)
    }));
  }

  async function savePrescription(lines) {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    if (!lines?.length) { setError("Ordonnance vide."); return; }
    setError("");
    try {
      const result = await api.savePrescription({ patient_id: patientId, lines, doctor_validated: false });
      setAiWarnings({ warnings: result.warnings });
      await refreshPatient(patientId);
      if (result.id) printPrescription(result.id);
    } catch (e) {
      setError(`Erreur ordonnance: ${e.message || "Erreur inconnue"}`);
    }
  }

  async function aiCheck(meds, analyses) {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    setError("");
    try {
      const result = isCardiologyView
        ? await api.aiCheck({ patient_id: patientId, medications: meds, analyses })
        : await api.safetyCheck({ patient_id: patientId, medications: meds });
      setAiWarnings(result);
    } catch (e) {
      setError(`Erreur analyse IA: ${e.message || "Erreur inconnue"}`);
    }
  }

  async function runRiskScan() {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    try {
      const result = await api.patientRiskScan(patientId);
      setAiWarnings(result);
      setActiveTab("ai");
    } catch (scanError) {
      setError(scanError.message);
    }
  }

  async function saveAppointment(payload) {
    await api.createAppointment(payload);
    const [appts, dash] = await Promise.all([api.appointments(), api.dashboard()]);
    setAppointments(appts.rows);
    setDashboard(dash);
    await refreshPatient(payload.patient_id);
  }

  async function saveCardioProfile(payload) {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    await api.updateCardioProfile(patientId, payload);
    await refreshPatient(patientId);
    setDashboard(await api.dashboard());
  }

  async function saveVitals(payload) {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    await api.addVitals(patientId, payload);
    await refreshPatient(patientId);
    setDashboard(await api.dashboard());
  }

  async function saveLabs(payload) {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    await api.addLabs(patientId, payload);
    await refreshPatient(patientId);
    setDashboard(await api.dashboard());
  }

  async function saveEcg(payload) {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    const result = await api.addEcg(patientId, payload);
    setAiWarnings({ warnings: result.findings });
    await refreshPatient(patientId);
    setDashboard(await api.dashboard());
  }

  async function saveImaging(payload) {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    await api.addImaging(patientId, payload);
    await refreshPatient(patientId);
    setDashboard(await api.dashboard());
  }

  async function saveDiagnosis(payload) {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    await api.addDiagnosis(patientId, payload);
    await refreshPatient(patientId);
    setDashboard(await api.dashboard());
  }

  async function removeDiagnosis(diagnosisId) {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    if (!window.confirm("Supprimer ce diagnostic ?")) return;
    try {
      await api.deleteDiagnosis(patientId, diagnosisId);
      await refreshPatient(patientId);
      setDashboard(await api.dashboard());
    } catch (e) {
      alert("Suppression \u00e9chou\u00e9e : " + e.message);
    }
  }

  async function autoFollowup() {
    const patientId = selectedPatient?.id || selectedId;
    if (!patientId) return;
    await api.autoFollowup(patientId);
    await refreshPatient(patientId);
    setDashboard(await api.dashboard());
  }

  function dictateToVisit(field) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError("Dictee vocale non disponible dans ce navigateur.");
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "fr-FR";
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      setVisit((current) => ({ ...current, [field]: `${current[field] || ""} ${transcript}`.trim() }));
    };
    recognition.start();
  }

  if (!backendReady && !backendFailed) return <BackendSplash />;
  if (backendFailed) return <BackendSplash failed />;

  // Show initial setup wizard if no users exist
  if (!user && isInitialSetup === null) return <BackendSplash />;

  if (isInitialSetup === true && !user) {
    return (
      <PinRegistration
        onSetupComplete={(result) => {
          if (result.token) {
            localStorage.setItem("auth_token", result.token);
          }
          if (result.user) {
            localStorage.setItem("current_user", JSON.stringify(result.user));
            localStorage.setItem("cardio-user", JSON.stringify(result.user));
          }
          setSpecialityId(result.user.speciality || "cardiologie");
          setHijamaEnabled(!!result.user.hijama_management_enabled);
          setSetupDone(true);
          setIsInitialSetup(false);
          handleLogin(result.user);
        }}
      />
    );
  }

  // Only show PIN login if users exist in database
  if (!user && isInitialSetup === false) return <PinLoginGate onLogin={handleLogin} />;

  // Show first-launch setup wizard
  if (backendReady && !setupDone) {
    return (
      <SetupWizardPanel
        onDone={(spec, dataMode) => {
          setSpecialityId(spec);
          setSetupDone(true);
          if (dataMode === "import") setTimeout(() => setPage("import-legacy"), 500);
        }}
      />
    );
  }

  const isRemote = uploadMode?.mode === "remote" && Boolean(uploadMode?.remote_url);
  const nonPatientWorkspacePages = new Set([
    "dashboard", "patients-list", "appointments-page", "patients-today", "finance-page",
    "hijama-page", "medicines-nav", "ai-credits", "import-legacy", "settings-nav",
    "analytics", "doctors-page", "diagnostic-page",
  ]);
  const isPatientWorkspaceVisible = page === "patients" || !nonPatientWorkspacePages.has(page);
  const patientIsPending = isPatientWorkspaceVisible && Boolean(selectedId) && !creatingPatient && !selectedPatient;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, overflow: "hidden", fontFamily: "inherit" }}>

      {/* â•â•â• TOP BAR â•â•â• */}
      <header className="ms-topbar" style={{ display: "flex", alignItems: "stretch", height: 58, flexShrink: 0, background: "#ffffff", borderBottom: "1px solid #dde3ef", boxShadow: "0 1px 4px rgba(0,0,0,.06)", zIndex: 200, position: "relative" }}>
        {/* Brand â€” MediSmart Pro + The Doctor Edition (matches screenshot) */}
        <div className="ms-topbar-brand" style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 18px", minWidth: 192, borderRight: "1px solid #dde3ef", flexShrink: 0 }}>
          <img src={APP_LOGO_SRC} alt="" style={{ width: 32, height: 32, borderRadius: 8, objectFit: "cover", display: "block", flexShrink: 0, boxShadow: "0 6px 14px rgba(37, 99, 235, .18)" }} />
          <div>
            <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 800, color: "#0f172a", letterSpacing: "-.01em", lineHeight: 1.2 }}>MediSmart Pro</div>
            <div style={{ fontSize: "calc(9.5px + var(--app-text-bump))", color: "#64748b", fontWeight: 500 }}>The Doctor Edition</div>
          </div>
        </div>
        {/* Page tabs */}
        <nav className="ms-topbar-nav" style={{ display: "flex", alignItems: "stretch", flex: 1, overflow: "hidden" }}>
          {[
            { id: "patients-list",     label: "LISTE DES PATIENTS",       sub: "Recherche & Gestion",   icon: Users,        accent: "#2563eb", activeText: "#1e40af", activeBg: "#eff6ff", hoverBg: "#f0f7ff" },
            { id: "patients-today",    label: "PATIENTS VUS AUJOURD'HUI", sub: "Liste & Encaissements", icon: Stethoscope,  accent: "#eab308", activeText: "#854d0e", activeBg: "#fefce8", hoverBg: "#fefce8" },
            { id: "appointments-page", label: "RENDEZ-VOUS",              sub: "Agenda & planning",     icon: CalendarDays, accent: "#16a34a", activeText: "#15803d", activeBg: "#f0fdf4", hoverBg: "#f0fdf4" },
          ].map(({ id, label, sub, icon: Icon, accent, activeText, activeBg, hoverBg }) => {
            const otherPages = ["patients-today","appointments-page","dashboard","analytics","finance-page","hijama-page","medicines-nav","ai-credits","import-legacy","patients-list","settings-nav"];
            const isActive = page === id || (id === "patients-list" && page === "patients-list");
            return (
              <button key={id} className="ms-topbar-tab" onClick={() => handleNavClick(id)}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 16px", border: "none", background: isActive ? activeBg : "transparent", borderBottom: `3px solid ${accent}`, borderRight: "1px solid #f1f5f9", color: activeText, cursor: "pointer", textAlign: "left", transition: "color .15s, background .15s", flexShrink: 0 }}
                onMouseEnter={e => { if (!isActive) { e.currentTarget.style.background = hoverBg; } }}
                onMouseLeave={e => { if (!isActive) { e.currentTarget.style.background = "transparent"; } }}
              >
                <Icon size={14} />
                <div>
                  <div style={{ fontSize: "calc(12px + var(--app-text-bump))", fontWeight: 700, letterSpacing: ".35px", whiteSpace: "nowrap" }}>{label}</div>
                  <div style={{ fontSize: "calc(10px + var(--app-text-bump))", opacity: .65 }}>{sub}</div>
                </div>
              </button>
            );
          })}
        </nav>
        {/* Right: backup + logout */}
        <div className="ms-topbar-actions" style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 14px", borderLeft: "1px solid #dde3ef", flexShrink: 0, position: "relative" }}>
          <button onClick={runBackup} title="Save to Drive" style={{ display: "inline-flex", alignItems: "center", padding: "5px 9px", background: "none", border: "1px solid #e2e8f0", borderRadius: 6, color: "#64748b", cursor: "pointer", flexShrink: 0 }}>
            <DatabaseBackup size={13} />
          </button>
          <button onClick={logout} title="Deconnexion" style={{ padding: "5px 7px", background: "none", border: "1px solid #e2e8f0", borderRadius: 6, color: "#94a3b8", cursor: "pointer", lineHeight: 0 }}>
            <LogOut size={13} />
          </button>
        </div>
      </header>

      {/* â•â•â• BODY â•â•â• */}
      <div style={{ flex: 1, display: "flex", minHeight: 0, overflow: "hidden" }}>
        {/* Dark sidebar */}
        <aside className="ms-shell-sidebar" style={{ width: 220, flexShrink: 0, background: "#152347", display: "flex", flexDirection: "column", overflowY: "auto", overflowX: "hidden" }}>

          {/* â”€â”€ Compact Quitter dossier button (only in patient mode) â”€â”€ */}
          {selectedPatient && (
            <div style={{ padding: "8px 10px", flexShrink: 0 }}>
              <button onClick={() => { openPatientDirectory(); }}
                style={{ width: "100%", padding: "6px 0", background: "rgba(239,68,68,.18)", border: "1px solid rgba(239,68,68,.35)", borderRadius: 6, color: "#fca5a5", fontSize: "calc(10px + var(--app-text-bump))", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 5 }}>
                <LogOut size={11} /> Quitter dossier
              </button>
            </div>
          )}

          {/* â”€â”€ Nav items â”€â”€ two distinct sidebars depending on context */}
          {(() => {
            const inPatientMode = Boolean(selectedId || creatingPatient);

            // GENERAL SIDEBAR â€” Finance removed (all data on Analytics); Dashboard removed too
            const generalNav = [
              { label: "STATISTIQUE",       sub: "Statistiques du cabinet", icon: BarChart3,       route: "analytics"     },
              ...(hijamaEnabled ? [{ label: "HIJAMA", sub: "Calendrier & reglements", icon: CalendarDays, route: "hijama-page", activeBg: "#0f766e", activeBorder: "#99f6e4", inactiveColor: "#99f6e4", hoverBg: "rgba(15,118,110,.24)" }] : []),
              { label: "BASE MÃ‰DICAMENTS",sub: "RÃ©fÃ©rentiel produits",   icon: BookOpen,        route: "medicines-nav" },
              { label: "IA & LIMITES",    sub: "Usage IA",              icon: Bot,             route: "ai-credits"    },
              { label: "IMPORT DATABASE", sub: "Ancienne base SQL",      icon: Upload,          route: "import-legacy" },
              { label: "CONFIGURATION",   sub: "Modèles & ordonnances",   icon: Settings,        route: "settings-nav",
                activeBg: "#dc2626", activeBorder: "#fca5a5", inactiveColor: "#fca5a5", hoverBg: "rgba(220,38,38,.18)" },
            ];

            // PATIENT SIDEBAR - Ordonnances, Bilans, Courriers open as full workspace pages
            const patientNav = [
              ...(hijamaEnabled ? [{ label: "HIJAMA", sub: "Calendrier & sessions", icon: CalendarDays, psec: "hijama" }] : []),
              { label: "DOSSIER",      sub: "Fiche patient",            icon: FolderOpen,   psec: "dossier"     },
              { label: "HISTORIQUE",   sub: "Antécédents & historique", icon: Clock,        psec: "historique"  },
              { label: "RENDEZ-VOUS",  sub: "Passés & à venir",         icon: CalendarDays, psec: "rendezvous"  },
              isGeneralistView ? { label: "COURBES", sub: "de croissance", icon: TrendingUp, psec: "growth" } : null,
              { label: "CAISSE",       sub: "Gestion financière",       icon: CreditCard,   psec: "caisse"      },
              { label: "INTERNET",     sub: "Ressources médicales",     icon: Globe,        psec: "internet"    },
              isCardiologyView ? { label: "EXPLORATIONS", sub: "Examens & analyses",       icon: FlaskConical, psec: "explorations"} : null,
              { label: "ORDONNANCES",  sub: "Historique & impression",  icon: Pill,         psec: "ordonnances" },
              { label: "BILANS",       sub: "Examens & résultats",      icon: FlaskConical, psec: "bilans"      },
              { label: "COURRIERS",    sub: "Documents & certificats",  icon: Send,         psec: "courriers"   },
              isCardiologyView ? { label: "SCORES",       sub: "Calculs & interprétation", icon: Calculator,   psec: "scores"      } : null,
              { label: "ANALYTICS",    sub: "Synthèse du dossier",      icon: BarChart3,    psec: "analytics"   },
            ].filter(Boolean);

            const items = inPatientMode ? patientNav : generalNav;

            return items.map((item, idx) => {
              if (item.section) {
                return (
                  <div key={`s-${idx}`} style={{ padding: "12px 12px 4px", fontSize: "calc(8.5px + var(--app-text-bump))", fontWeight: 800, letterSpacing: ".7px", color: "rgba(255,255,255,.4)" }}>
                    {item.section}
                  </div>
                );
              }
              const { label, sub, icon: Icon, route, psec, activeBg, activeBorder, inactiveColor, hoverBg } = item;
              const isAct = inPatientMode ? patientSection === psec : page === route;
              const _activeBg = activeBg || "#2563eb";
              const _activeBorder = activeBorder || "#60a5fa";
              const _inactiveColor = inactiveColor || "#a5b4d0";
              const _hoverBg = hoverBg || "rgba(255,255,255,.08)";
              // When this item has a custom color (e.g. CONFIGURATION = red), keep the
              // colored left border visible at all times so the color isn't only on hover/active.
              const hasCustomTint = Boolean(activeBg);
              const restingBorder = hasCustomTint ? _activeBorder : "transparent";
              return (
                <button key={`${idx}-${label}`} className="ms-shell-nav-item"
                  onClick={() => {
                    if (inPatientMode) {
                      setPatientSection(psec);
                      setPage("patients");
                    } else {
                      handleNavClick(route);
                    }
                  }}
                  style={{ display: "flex", alignItems: "center", gap: 9, padding: "10px 11px", width: "100%", border: "none", background: isAct ? _activeBg : "transparent", borderLeft: `3px solid ${isAct ? _activeBorder : restingBorder}`, color: isAct ? "#ffffff" : _inactiveColor, cursor: "pointer", textAlign: "left", transition: "background .15s, color .15s" }}
                  onMouseEnter={e => { if (!isAct) { e.currentTarget.style.background = _hoverBg; e.currentTarget.style.color = "#fff"; } }}
                  onMouseLeave={e => { if (!isAct) { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = _inactiveColor; } }}
                >
                  <Icon size={15} style={{ flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <div className="ms-shell-nav-item__title">{label}</div>
                    <div className="ms-shell-nav-item__sub">{sub}</div>
                  </div>
                </button>
              );
            });
          })()}

          <div style={{ marginTop: "auto", padding: "8px", borderTop: "1px solid rgba(255,255,255,.1)" }}>
            <button onClick={logout}
              style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "7px 8px", background: "none", border: "1px solid rgba(255,255,255,.15)", borderRadius: 6, color: "#a5b4d0", fontSize: "calc(10.5px + var(--app-text-bump))", cursor: "pointer", fontWeight: 600 }}>
              <LogOut size={12} /> DÃ©connexion
            </button>
          </div>
        </aside>

        {/* â”€â”€ MAIN â”€â”€ */}
        <main className="ms-shell-main" style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", background: "#f0f4f8", minWidth: 0 }}>
          {backupMessage && <div className="soft-ok topbar-feedback">{backupMessage}</div>}
          {error && <div className="soft-error topbar-feedback">{error}</div>}
        {(page === "dashboard" || page === "analytics") && (
          <AnalyticsHub
            dashboard={dashboard}
            onNav={handleNavClick}
            specialityConfig={specialityConfig}
            onRefreshDashboard={refreshDashboard}
          />
        )}
        {page === "appointments-page" && (
          <AppointmentsPageV2
            patients={patients}
            onSaveAppointment={saveAppointment}
            onOpenPatient={(id) => openPatient(id)}
          />
        )}
        {page === "hijama-page" && hijamaEnabled && (
          <HijamaPage
            patients={patients}
            onOpenPatient={(id) => openPatientWithTab(id, "hijama")}
          />
        )}
        {page === "patients-today" && (
          <TodayPatientsPage
            onOpenPatient={(id) => openPatient(id)}
            onOpenWithTab={openPatientWithTab}
          />
        )}
        {page === "finance-page" && <FinancePage />}

        {page === "medicines-nav" && (
          <div className="directory-page">
            <header className="directory-header">
              <div className="directory-title">
                <h1>Base des mÃ©dicaments</h1>
                <p>Consultez le rÃ©fÃ©rentiel thÃ©rapeutique du logiciel et maintenez les fiches Ã  jour.</p>
              </div>
            </header>
            <MedicineDatabasePanel />
          </div>
        )}

        {page === "ai-credits" && <AICreditsPage />}

        {page === "doctors-page" && <DoctorsPage />}
        {page === "diagnostic-page" && <DiagnosticPage />}

        {page === "import-legacy" && (
          <div className="directory-page" style={{ height: "100%", minHeight: 0, overflow: "hidden", position: "relative" }}>
            <LegacySqlImportWizardPanel
              importLocked={!!legacySqlActive}
              activeImport={legacySqlActive}
              onImportActivityChange={setLegacySqlLocalImport}
            />
          </div>
        )}

        {page === "settings-nav" && (
          <ConfigurationPage
            specialityId={specialityId}
            setSpecialityId={setSpecialityId}
            uploadMode={uploadMode}
            refreshUploadMode={refreshUploadMode}
          />
        )}
        
        {/* Patient Section: Toggle between Directory and Dossier */}
        {/* Patient List Page (separate page via top nav) */}
        {page === "patients-list" && (
          <PatientsListPage
            patients={patients}
            total={patientTotal}
            search={search}
            setSearch={setSearch}
            offset={patientOffset}
            pageSize={DIRECTORY_PAGE_SIZE}
            hasMore={patientHasMore}
            onNext={nextPatientPage}
            onPrev={prevPatientPage}
            onOpen={openPatient}
            onOpenWithTab={openPatientWithTab}
            onNewPatient={startNewPatient}
            onDeletePatient={deletePatient}
          />
        )}

        {/* Dossier / PatientWorkstation (default screen) */}
        {isPatientWorkspaceVisible && (
          patientIsPending ? (
            <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#eef2f8", color: "#475569" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", background: "#fff", border: "1px solid #dbe3ef", borderRadius: 10, boxShadow: "0 8px 22px rgba(15,23,42,.08)", fontWeight: 700 }}>
                {patientLoading && <Loader2 size={18} style={{ animation: "spin 1s linear infinite", color: "#2563eb" }} />}
                <span>{patientLoading ? "Ouverture du dossier patient..." : "Dossier patient introuvable."}</span>
              </div>
            </div>
          ) : (
            <PatientWorkstation
            patient={selectedPatient}
            detail={detail}
            patientForm={patientForm}
            setPatientForm={setPatientForm}
            saving={saving}
            patientAutosaveStatus={patientAutosaveStatus}
            visitAutosaveStatus={visitAutosaveStatus}
            onSavePatient={savePatient}
            onDeletePatient={deletePatient}
            onBackToDirectory={() => { openPatientDirectory(); }}
            visit={visit}
            setVisit={setVisit}
            onSaveVisit={saveVisit}
            onDictate={dictateToVisit}
            onRefreshPatient={() => selectedPatient?.id ? refreshPatient(selectedPatient.id) : null}
            onNewPatient={startNewPatient}
            uploadMode={uploadMode}
            specialityConfig={specialityConfig}
            hijamaEnabled={hijamaEnabled}
            hijamaPanel={<HijamaPage patients={patients} selectedPatient={selectedPatient} onOpenPatient={(id) => openPatientWithTab(id, "hijama")} />}
            medications={medications}
            appointments={appointments}
            onSaveAppointment={saveAppointment}
            onSavePrescription={savePrescription}
            onUpload={uploadDocument}
            onSaveDocumentNotes={saveDocumentNotes}
            onSaveCardioProfile={saveCardioProfile}
            onSaveVitals={saveVitals}
            onSaveLabs={saveLabs}
            onSaveEcg={saveEcg}
            onSaveImaging={saveImaging}
            onSaveDiagnosis={saveDiagnosis}
            onDeleteDiagnosis={removeDiagnosis}
            onAutoFollowup={autoFollowup}
            section={patientSection}
            onOpenSection={(sectionId) => setPatientSection(sectionId)}
            initialDossierTab={{
              "new-visit": "visite",
              templates: "ordonnances",
              template: "ordonnances",
              ordonnance: "ordonnances",
              ordonnances: "ordonnances",
              bilan: "bilans",
              bilans: "bilans",
              courrier: "courriers",
              courriers: "courriers",
              reglement: "reglement",
              hijama: "hijama",
            }[activeTab]}
            embeddedPanels={{
              ...(isCardiologyView ? {
                explorations: <ImagingLabsPanelV2 patient={selectedPatient} cardio={detail?.cardio} onSaveImaging={saveImaging} onSaveLabs={saveLabs} />,
              } : {}),
              comptes:      <DocumentTemplatesPanel patient={selectedPatient} defaultCategory="rapport" allowedCategories={["rapport"]} />,
              historique:   <Timeline detail={detail} patient={selectedPatient} onDeleteVisit={deleteVisit} />,
              ...(hijamaEnabled ? {
                hijama: <HijamaPage patients={patients} selectedPatient={selectedPatient} onOpenPatient={(id) => openPatientWithTab(id, "hijama")} />,
              } : {}),
              rendezvous:   isCardiologyView
                ? <FollowupPanel patient={selectedPatient} cardio={detail?.cardio} appointments={detail?.appointments || appointments} onAutoFollowup={autoFollowup} onSaveAppointment={saveAppointment} />
                : <AppointmentPanel patient={selectedPatient} appointments={detail?.appointments || appointments} onSave={saveAppointment} />,
              reglement:    <ReglementPanelV2 patient={selectedPatient} onPaymentUpdated={() => refreshPatientAndFinance(selectedPatient.id)} />,
              caisse:       <CaisseHistoryPanel patient={selectedPatient} />,
              ...(isGeneralistView ? {
                growth: <GrowthCurvesPanel patient={selectedPatient} detail={detail} />,
              } : {}),
              internet:     <InternetPanel patient={selectedPatient} detail={detail} onUpload={uploadDocument} uploadMode={uploadMode} onRefreshPatient={() => refreshPatient(selectedPatient.id)} specialityConfig={specialityConfig} />,
              qr:           <DocumentsPanel patient={selectedPatient} detail={detail} onUpload={uploadDocument} onSaveNotes={saveDocumentNotes} uploadMode={uploadMode} onFillVisit={(data) => setVisit(v => ({...v, ...data}))} onRefreshPatient={() => refreshPatient(selectedPatient.id)} />,
              photos:       <DocumentsPanel patient={selectedPatient} detail={detail} onUpload={uploadDocument} onSaveNotes={saveDocumentNotes} uploadMode={uploadMode} onFillVisit={(data) => setVisit(v => ({...v, ...data}))} onRefreshPatient={() => refreshPatient(selectedPatient.id)} mediaOnly />,
              antecedents:  <AntecedentsContentPanel patient={selectedPatient} form={patientForm} setForm={setPatientForm} saving={saving} onSave={savePatient} />,
              ai:           <AIPanel patient={selectedPatient} aiWarnings={aiWarnings} onCheck={aiCheck} specialityConfig={specialityConfig} />,
              stats:        <PatientQuickStats patient={selectedPatient} detail={detail} />,
              ordonnances:  <OrdonnancesHistoryPanel patient={selectedPatient} />,
              bilans:       <BilansHistoryPanel patient={selectedPatient} />,
              courriers:    <CourriersHistoryPanel patient={selectedPatient} />,
              ...(isCardiologyView ? {
                scores: <MedicalScoresPanel patient={selectedPatient} detail={detail} activeVisitId={visit?.id || null} />,
              } : {}),
              analytics:    <PatientQuickStats patient={selectedPatient} detail={detail} />,
            }}
            dossierPanels={{
              ordonnances: <OrdonnancesHistoryPanel patient={selectedPatient} />,
              bilans:      <BilansHistoryPanel patient={selectedPatient} />,
              courriers:   <CourriersHistoryPanel patient={selectedPatient} />,
            }}
            />
          )
        )}
        </main>
      </div>
    </div>
  );
}
