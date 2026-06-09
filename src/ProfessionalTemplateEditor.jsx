import React, { useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Extension, Node as TiptapNode, mergeAttributes } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import UnderlineExtension from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import LinkExtension from "@tiptap/extension-link";
import ImageExtension from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { TextStyleKit } from "@tiptap/extension-text-style";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlertTriangle,
  Bold,
  CheckCircle,
  Columns3,
  Copy,
  Download,
  Edit3,
  Eye,
  FileCheck,
  FileText,
  FlaskConical,
  Heading1,
  Heading2,
  Highlighter,
  Image,
  Italic,
  Link,
  List,
  ListOrdered,
  Loader2,
  Minus,
  Palette,
  Pencil,
  Pill,
  Plus,
  Printer,
  Redo2,
  Rows3,
  Save,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Strikethrough,
  Table2,
  Trash2,
  Type,
  Underline,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { api, printGeneratedDocument } from "./api.js";
import { cloudAi, isCloudConfigured } from "./cloudAi.js";

const META_RE = /^\s*<!--\s*ms-template-meta:([\s\S]*?)\s*-->\s*/i;

const PAGE_PRESETS = {
  A5: { label: "A5", width: 148, height: 210, print: "A5" },
  A4: { label: "A4", width: 210, height: 297, print: "A4" },
};

const PAGE_MARGINS = {
  compact: { label: "Compact", css: "7mm 9mm", print: "7mm 9mm", padX: 9, padY: 7 },
  normal: { label: "Normal", css: "10mm 12mm", print: "10mm 12mm", padX: 12, padY: 10 },
  large: { label: "Large", css: "15mm 18mm", print: "15mm 18mm", padX: 18, padY: 15 },
};

const CATEGORY_CONFIG = {
  ordonnance: { label: "Ordonnances", color: "#2563eb", bg: "#eff6ff", icon: Pill },
  bilan: { label: "Bilans", color: "#7c3aed", bg: "#f5f3ff", icon: FlaskConical },
  certificat: { label: "Certificats", color: "#16a34a", bg: "#f0fdf4", icon: FileCheck },
  courrier: { label: "Courriers", color: "#d97706", bg: "#fffbeb", icon: Send },
  rapport: { label: "Comptes rendus", color: "#db2777", bg: "#fdf2f8", icon: FileText },
  general: { label: "Generaux", color: "#64748b", bg: "#f8fafc", icon: FileText },
};

const VARIABLE_GROUPS = [
  {
    label: "Patient",
    items: [
      ["{{patient_full_name_upper}}", "Nom complet"],
      ["{{patient.nom}}", "Nom"],
      ["{{patient.prenom}}", "Prenom"],
      ["{{patient.age}}", "Age"],
      ["{{patient.date_naissance}}", "Naissance"],
      ["{{patient.sexe}}", "Sexe"],
      ["{{patient.telephone}}", "Telephone"],
      ["{{patient.adresse}}", "Adresse"],
      ["{{patient.code}}", "N dossier"],
      ["{{patient.groupe_sanguin}}", "Groupe sang"],
      ["{{patient.allergies}}", "Allergies"],
      ["{{patient_subject}}", "Le patient"],
    ],
  },
  {
    label: "Medecin",
    items: [
      ["{{doctor.name}}", "Nom medecin"],
      ["{{doctor.specialty}}", "Specialite"],
      ["{{doctor.order_number}}", "N ordre"],
      ["{{doctor.phone}}", "Telephone"],
      ["{{doctor.address}}", "Adresse"],
      ["{{doctor.email}}", "Email"],
      ["{{clinic_logo_img}}", "Logo cabinet"],
    ],
  },
  {
    label: "Document",
    items: [
      ["{{date}}", "Date"],
      ["{{date_long}}", "Date longue"],
      ["{{heure}}", "Heure"],
      ["{{date_time_full}}", "Date + heure"],
      ["{{diagnostic}}", "Diagnostic"],
      ["{{treatment}}", "Traitement"],
      ["{{motif}}", "Motif"],
      ["{{examen_clinique}}", "Examen"],
      ["{{conclusion}}", "Conclusion"],
      ["{{duration}}", "Duree"],
    ],
  },
];

const LEGACY_VARIABLE_LABELS = {
  "{{doctor_name}}": "Nom medecin",
  "{{doctor_specialty}}": "Specialite",
  "{{doctor_specialty_lower}}": "Specialite",
  "{{doctor_order_number}}": "N ordre",
  "{{doctor_template_name}}": "Nom medecin",
  "{{doctor_specialty_template}}": "Specialite",
  "{{doctor_specialty_label}}": "Specialite",
  "{{doctor_phone_template}}": "Telephone",
  "{{doctor_email_template}}": "Email",
  "{{doctor_address_template}}": "Adresse",
  "{{doctor_address_note_template}}": "Adresse cabinet",
  "{{clinic_city_template}}": "Ville",
  "{{clinic_logo_data_url}}": "Logo cabinet",
  "{{clinic_logo_img}}": "Logo cabinet",
  "{{patient_name}}": "Nom patient",
  "{{patient_first_name}}": "Prenom patient",
  "{{patient_name_upper}}": "Nom patient",
  "{{patient_first_name_upper}}": "Prenom patient",
  "{{patient_full_name}}": "Patient",
  "{{patient_full_name_upper}}": "Patient",
  "{{patient_birth_date}}": "Naissance",
  "{{patient_birth_label}}": "Ne(e) le",
  "{{patient_age}}": "Age",
  "{{patient_subject}}": "Le/La patient(e)",
  "{{patient_request_label}}": "Interesse(e)",
  "{{date_today}}": "Date",
  "{{date_time_short}}": "Date",
  "{{date_time_long}}": "Date longue",
  "{{date_time_full}}": "Date + heure",
  "{{time_now}}": "Heure",
  "{{diagnosis}}": "Diagnostic",
  "{{diagnostic}}": "Diagnostic",
  "{{treatment}}": "Traitement",
  "{{medications}}": "Medicaments",
  "{{ordonnance}}": "Ordonnance",
  "{{duration}}": "Duree",
  "{{duree}}": "Duree",
  "{{school_year}}": "Annee scolaire",
};

const VARIABLE_LABELS = VARIABLE_GROUPS.reduce((acc, group) => {
  group.items.forEach(([token, label]) => {
    acc[token] = label;
  });
  return acc;
}, { ...LEGACY_VARIABLE_LABELS });

const VARIABLE_TOKEN_RE = /\{\{[^}]+\}\}/g;
const EDITOR_BLOCK_TAGS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DIV",
  "DL",
  "FIELDSET",
  "FIGURE",
  "FOOTER",
  "FORM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "UL",
]);

function preservedHtmlAttribute(name) {
  return {
    default: null,
    parseHTML: (element) => element.getAttribute(name) || null,
    renderHTML: (attributes) => (attributes[name] ? { [name]: attributes[name] } : {}),
  };
}

const StyledTemplateAttributes = Extension.create({
  name: "styledTemplateAttributes",

  addGlobalAttributes() {
    return [
      {
        types: [
          "paragraph",
          "heading",
          "bulletList",
          "orderedList",
          "listItem",
          "blockquote",
          "table",
          "tableRow",
          "tableHeader",
          "tableCell",
        ],
        attributes: {
          class: preservedHtmlAttribute("class"),
          style: preservedHtmlAttribute("style"),
        },
      },
    ];
  },
});

function variableLabelForToken(token) {
  if (!token) return "Champ";
  if (VARIABLE_LABELS[token]) return VARIABLE_LABELS[token];
  return String(token)
    .replace(/^\{\{|\}\}$/g, "")
    .replace(/[._-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

const TemplateVariable = TiptapNode.create({
  name: "templateVariable",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      token: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-token") || element.getAttribute("data-template-variable") || "",
        renderHTML: (attributes) => ({ "data-token": attributes.token || "" }),
      },
      label: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-label") || variableLabelForToken(element.getAttribute("data-token")),
        renderHTML: (attributes) => ({ "data-label": attributes.label || variableLabelForToken(attributes.token) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-template-variable]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const token = node.attrs.token || HTMLAttributes["data-token"] || "";
    const label = node.attrs.label || variableLabelForToken(token);
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        class: "pro-doc-var-field",
        "data-template-variable": "",
        "data-token": token,
        "data-label": label,
        title: token,
      }),
      label,
    ];
  },

  addCommands() {
    return {
      insertTemplateVariable:
        (token) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: { token, label: variableLabelForToken(token) },
          }),
    };
  },
});

const TemplateBlock = TiptapNode.create({
  name: "templateBlock",
  group: "block",
  content: "block*",
  defining: true,

  addAttributes() {
    return {
      class: preservedHtmlAttribute("class"),
      style: preservedHtmlAttribute("style"),
      templateLayout: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-template-layout") || null,
        renderHTML: (attributes) => (attributes.templateLayout ? { "data-template-layout": attributes.templateLayout } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div", priority: 70 }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes), 0];
  },
});

const DocumentImage = ImageExtension.extend({
  addAttributes() {
    return {
      ...(this.parent?.() || {}),
      align: {
        default: "center",
        parseHTML: (element) => element.getAttribute("data-align") || "center",
        renderHTML: (attributes) => ({ "data-align": attributes.align || "center" }),
      },
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute("width") || element.style.width?.replace("px", "") || null,
        renderHTML: (attributes) => (attributes.width ? { width: attributes.width } : {}),
      },
      height: {
        default: null,
        parseHTML: (element) => element.getAttribute("height") || element.style.height?.replace("px", "") || null,
        renderHTML: (attributes) => (attributes.height ? { height: attributes.height } : {}),
      },
      clinicLogo: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-clinic-logo") || null,
        renderHTML: (attributes) => (attributes.clinicLogo ? { "data-clinic-logo": attributes.clinicLogo } : {}),
      },
    };
  },
});

function normalizeTemplateCategory(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "general";
  if (raw === "compte_rendu" || raw === "compte-rendu" || raw === "compterendu" || raw === "report") return "rapport";
  if (raw === "rapports" || raw === "comptes rendus" || raw === "comptes-rendus") return "rapport";
  if (raw === "courriers" || raw === "lettre" || raw === "lettres") return "courrier";
  if (raw === "certificats") return "certificat";
  if (raw === "ordonnances" || raw === "prescription" || raw === "prescriptions") return "ordonnance";
  if (raw === "bilans") return "bilan";
  if (raw === "generaux" || raw === "généraux" || raw === "général") return "general";
  return raw;
}

function templateTimestamp(template) {
  const parsed = Date.parse(template?.updated_at || template?.created_at || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

function preferredTemplate(rows, category, preferNewest = false) {
  const matches = rows.filter((row) => row.category === category);
  if (!matches.length) return null;
  if (!preferNewest) return matches[0];
  return [...matches].sort((a, b) => (
    templateTimestamp(b) - templateTimestamp(a)
    || Number(b.is_default || 0) - Number(a.is_default || 0)
    || Number(b.id || 0) - Number(a.id || 0)
  ))[0];
}

function defaultPaperForCategory(category) {
  return ["courrier", "rapport", "certificat"].includes(normalizeTemplateCategory(category)) ? "A4" : "A5";
}

function parseTemplateMeta(html) {
  const match = String(html || "").match(META_RE);
  if (!match) return {};
  try {
    return JSON.parse(match[1]);
  } catch {
    return {};
  }
}

function stripTemplateMeta(html) {
  return String(html || "").replace(META_RE, "");
}

function withTemplateMeta(html, meta) {
  return `<!-- ms-template-meta:${JSON.stringify(meta)} -->\n${stripTemplateMeta(html)}`;
}

function templateHtmlToEditorHtml(html, labelResolver = variableLabelForToken) {
  const value = stripTemplateMeta(html || "<p></p>");
  if (typeof document === "undefined" || typeof window === "undefined") {
    return value.replace(VARIABLE_TOKEN_RE, (token) => {
      const label = labelResolver(token);
      return `<span data-template-variable data-token="${token}" data-label="${label}">${label}</span>`;
    });
  }
  const template = document.createElement("template");
  template.innerHTML = value;
  const walker = document.createTreeWalker(template.content, window.NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  textNodes.forEach((textNode) => {
    const source = textNode.nodeValue || "";
    VARIABLE_TOKEN_RE.lastIndex = 0;
    if (!VARIABLE_TOKEN_RE.test(source)) return;
    VARIABLE_TOKEN_RE.lastIndex = 0;
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    source.replace(VARIABLE_TOKEN_RE, (token, offset) => {
      if (offset > cursor) fragment.appendChild(document.createTextNode(source.slice(cursor, offset)));
      const label = labelResolver(token);
      const span = document.createElement("span");
      span.setAttribute("data-template-variable", "");
      span.setAttribute("data-token", token);
      span.setAttribute("data-label", label);
      span.className = "pro-doc-var-field";
      span.textContent = label;
      fragment.appendChild(span);
      cursor = offset + token.length;
      return token;
    });
    if (cursor < source.length) fragment.appendChild(document.createTextNode(source.slice(cursor)));
    textNode.parentNode?.replaceChild(fragment, textNode);
  });
  template.content.querySelectorAll("div").forEach((div) => {
    const childNodes = Array.from(div.childNodes);
    const hasInlineContent = childNodes.some((node) => (
      node.nodeType === 3 ? Boolean((node.nodeValue || "").trim()) : node.nodeType === 1 && !EDITOR_BLOCK_TAGS.has(node.tagName)
    ));
    const hasBlockChild = childNodes.some((node) => node.nodeType === 1 && EDITOR_BLOCK_TAGS.has(node.tagName));
    if (!hasInlineContent || hasBlockChild) return;
    const paragraph = document.createElement("p");
    paragraph.setAttribute("style", "margin:0");
    while (div.firstChild) paragraph.appendChild(div.firstChild);
    div.appendChild(paragraph);
  });
  return template.innerHTML || "<p></p>";
}

function editorHtmlToTemplateHtml(html) {
  const value = stripTemplateMeta(html || "");
  if (typeof document === "undefined") {
    return value.replace(/<span\b(?=[^>]*data-template-variable)[^>]*data-token=["']([^"']+)["'][^>]*>[\s\S]*?<\/span>/gi, "$1");
  }
  const template = document.createElement("template");
  template.innerHTML = value;
  template.content.querySelectorAll("span[data-template-variable]").forEach((node) => {
    const token = node.getAttribute("data-token") || "";
    node.replaceWith(document.createTextNode(token));
  });
  return template.innerHTML || "<p></p>";
}

function isEmptyEditorDraft(html) {
  const value = stripTemplateMeta(html || "")
    .replace(/<br\s*\/?>/gi, "")
    .replace(/&nbsp;|\u00a0/gi, "")
    .replace(/\s+/g, "");
  if (!value) return true;
  if (/^(?:<p(?:\s[^>]*)?><\/p>)+$/i.test(value)) return true;
  if (/^(?:<p(?:\s[^>]*)?><span[^>]*data-template-variable[^>]*><\/span><\/p>)+$/i.test(value)) return true;
  if (typeof document === "undefined") {
    return value.replace(/<[^>]+>/g, "").trim() === "";
  }
  const template = document.createElement("template");
  template.innerHTML = html || "";
  const text = (template.content.textContent || "").replace(/\u00a0/g, " ").trim();
  const meaningfulMedia = template.content.querySelector("img, table, ul, ol, hr, [data-template-variable]");
  return !text && !meaningfulMedia;
}

function editorDraftPlainText(html) {
  const value = stripTemplateMeta(html || "");
  if (typeof document === "undefined") {
    return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
  const template = document.createElement("template");
  template.innerHTML = value;
  return (template.content.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function normalizedText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isStandardCourrierDraft(html) {
  const text = normalizedText(editorDraftPlainText(html));
  return (
    text.includes("confraternellement") &&
    text.includes("je vous adresse") &&
    text.includes("avis et prise en charge")
  );
}

function shouldDiscardDraftForTemplate(html, template) {
  if (!isStandardCourrierDraft(html)) return false;
  const category = normalizeTemplateCategory(template?.category);
  const name = normalizedText(template?.name || "");
  return category !== "courrier" || !name.includes("courrier medical");
}

function isLegacyHeaderElement(element) {
  const html = element.innerHTML || "";
  const text = (element.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!text && !html.includes("{{clinic_logo_img}}")) return true;
  const headerTokens = /\{\{(doctor\.name|doctor\.specialty|doctor\.order_number|doctor_template_name|doctor_specialty_template|doctor_order_number|clinic_logo_img|clinic_logo_data_url|date|date_time_short|patient\.nom|patient\.prenom|patient_name_upper|patient_first_name_upper|patient_age|patient_birth_date)\}\}/i.test(html);
  const headerLabels = /^(dr\.?|date\s*:|nom\s*:|prenom\s*:|age\s*:|specialite|spécialité|logo cabinet|nom medecin|nom médecin|n ordre)\b/i.test(text);
  if (headerTokens || headerLabels) return true;
  return (
    /\{\{(doctor_template_name|doctor_specialty_template|doctor_order_number|clinic_logo_img|date_time_short|patient_name_upper|patient_first_name_upper|patient_age|patient_birth_date)\}\}/i.test(html) ||
    /^(dr\.?|date\s*:|nom\s*:|prenom\s*:|age\s*:|n[°ºâa-z\s]*ordre)/i.test(text)
  );
}

function isLegacyFooterElement(element) {
  const html = element.innerHTML || "";
  const text = (element.textContent || "").replace(/\s+/g, " ").trim();
  const footerTokens = /\{\{(doctor\.phone|doctor\.email|doctor\.address|doctor\.city|doctor_phone_template|doctor_email_template|doctor_address_template|doctor_address_note_template|clinic_city_template)\}\}/i.test(html);
  const footerLabels = /^(telephone|téléphone|email|e-mail|adresse|adresse cabinet|ville)\b/i.test(text);
  if (footerTokens || footerLabels) return true;
  return (
    /\{\{(doctor_phone_template|doctor_email_template|doctor_address_template|doctor_address_note_template|clinic_city_template)\}\}/i.test(html) ||
    /^\*{2,}.*\*{2,}\.?$/.test(text)
  );
}

function cleanBodyOnlyTemplateHtml(html) {
  const value = stripTemplateMeta(html || "<p></p>");
  if (typeof document === "undefined") return value;
  const template = document.createElement("template");
  template.innerHTML = value;
  const fullPageRoot = template.content.querySelector("[data-template-layout='full-page'], [data-template-layout=\"full-page\"]");
  if (fullPageRoot) {
    const unwrapped = document.createElement("template");
    unwrapped.innerHTML = fullPageRoot.innerHTML;
    template.innerHTML = unwrapped.innerHTML;
  }

  let guard = 0;
  while (template.content.firstElementChild && guard < 12) {
    const first = template.content.firstElementChild;
    if (/^h[1-6]$/i.test(first.tagName) || !isLegacyHeaderElement(first)) break;
    first.remove();
    guard += 1;
  }

  guard = 0;
  while (template.content.lastElementChild && guard < 8) {
    const last = template.content.lastElementChild;
    if (/^h[1-6]$/i.test(last.tagName) || !isLegacyFooterElement(last)) break;
    last.remove();
    guard += 1;
  }

  return template.innerHTML.trim() || "<p></p>";
}

function isFullPageTemplateHtml(html) {
  return /^\s*(?:<!doctype|<html\b|<head\b)/i.test(stripTemplateMeta(String(html || "")));
}

function clinicLogoImgHtml(logo, size = "template") {
  if (!logo) return "";
  const maxHeight = size === "small" ? 64 : 76;
  const maxWidth = size === "small" ? 86 : 100;
  return `<img src="${logo}" alt="logo" data-clinic-logo="true" width="${maxWidth}" height="${maxHeight}" style="max-height:${maxHeight}px;max-width:${maxWidth}px;object-fit:contain;display:block;margin:0 auto;"/>`;
}

function replaceLegacyTemplateLogoMarkup(html, replacement) {
  return String(html || "").replace(/<svg\b[^>]*viewBox=["']0 0 96 96["'][\s\S]*?<\/svg>/gi, replacement);
}

function doctorDisplayName(value) {
  const cleaned = String(value || "").replace(/^dr\.?\s*/i, "").trim();
  return cleaned ? `Dr. ${cleaned}` : "Dr. Nom Prenom";
}

function templateVariablePreviewLabel(token, header = {}, patient = {}) {
  const today = new Date();
  const dateShort = today.toLocaleDateString("fr-DZ");
  const timeShort = today.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const patientLast = (patient?.nom || "").toUpperCase();
  const patientFirst = patient?.prenom || "";
  const fullPatient = `${patientFirst} ${patientLast}`.trim();
  const values = {
    "{{doctor.name}}": header.doctor_name,
    "{{doctor_name}}": header.doctor_name,
    "{{doctor_template_name}}": header.doctor_name,
    "{{doctor.specialty}}": header.specialty,
    "{{doctor_specialty}}": header.specialty,
    "{{doctor_specialty_template}}": header.specialty,
    "{{doctor_specialty_label}}": header.specialty,
    "{{doctor.order_number}}": header.order_number,
    "{{doctor_order_number}}": header.order_number,
    "{{doctor.phone}}": header.phone,
    "{{doctor_phone}}": header.phone,
    "{{doctor_phone_template}}": header.phone,
    "{{doctor.email}}": header.email,
    "{{doctor_email}}": header.email,
    "{{doctor_email_template}}": header.email,
    "{{doctor.address}}": header.address,
    "{{doctor_address}}": header.address,
    "{{doctor_address_template}}": header.address,
    "{{doctor_address_note_template}}": header.address_note || header.address,
    "{{doctor.city}}": header.city,
    "{{clinic_city_template}}": header.city,
    "{{date}}": dateShort,
    "{{date_today}}": dateShort,
    "{{date_time_short}}": dateShort,
    "{{date_time_long}}": dateShort,
    "{{heure}}": timeShort,
    "{{time_now}}": timeShort,
    "{{date_time_full}}": `${dateShort} ${timeShort}`,
    "{{patient.nom}}": patientLast,
    "{{patient_name}}": patientLast,
    "{{patient_name_upper}}": patientLast,
    "{{patient.prenom}}": patientFirst,
    "{{patient_first_name}}": patientFirst,
    "{{patient_first_name_upper}}": patientFirst.toUpperCase(),
    "{{patient.fullname}}": fullPatient,
    "{{patient_full_name}}": fullPatient,
    "{{patient_full_name_upper}}": fullPatient.toUpperCase(),
    "{{patient.age}}": patient?.age != null ? String(patient.age) : "",
    "{{patient_age}}": patient?.age != null ? String(patient.age) : "",
    "{{patient.date_naissance}}": patient?.date_naissance ? String(patient.date_naissance).slice(0, 10) : "",
    "{{patient_birth_date}}": patient?.date_naissance ? String(patient.date_naissance).slice(0, 10) : "",
  };
  return values[token] || variableLabelForToken(token);
}

function doctorCloudRequiredMessage() {
  return "Connectez l'IA Cloud pour generer un modele.";
}

function cloudResponseText(response) {
  if (typeof response === "string") return response;
  return response?.text || response?.message || response?.content || response?.choices?.[0]?.message?.content || "";
}

function normalizeMedicationSafetyLevel(level) {
  const value = String(level || "").toLowerCase();
  if (["danger", "red", "rouge", "risky", "risque"].includes(value)) return "danger";
  if (["warning", "warn", "yellow", "jaune", "caution", "prudence"].includes(value)) return "warning";
  if (["info", "notice", "note"].includes(value)) return "info";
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
  if (level === "ok" || level === "info") return null;
  return {
    level,
    source: "ia",
    message: `${verdict.medication || "Medicament"}: ${verdict.remark || "A verifier cliniquement."}`,
  };
}

function safetyAiErrorMessage(ai) {
  if (!ai?.error) return "";
  if (/configuration ia cloud incomplete|ia cloud incomplete|aucune cle|cle api|api key/i.test(String(ai.error))) {
    return "Connectez l'IA Cloud ou demandez a l'administrateur d'activer une cle IA pour ce compte.";
  }
  if (/ia non connectee|connectez l'ia cloud/i.test(String(ai.error))) {
    return "Connectez l'IA Cloud dans la configuration IA pour obtenir les verdicts intelligents.";
  }
  const label = ai.provider === "cloud" ? "IA Cloud" : "IA";
  return `${label}: ${ai.error}`;
}

function isCloudConfigurationNotice(message) {
  return /connectez l'ia cloud|administrateur|cle ia|configuration/i.test(String(message || ""));
}

function ToolbarButton({ title, active, disabled, onClick, children, tone = "default" }) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      className={`pro-doc-tool ${active ? "is-active" : ""} ${tone === "danger" ? "is-danger" : ""}`}
      onMouseDown={(event) => {
        event.preventDefault();
        if (!disabled) onClick?.();
      }}
    >
      {children}
    </button>
  );
}

function SegmentedButton({ active, onClick, children, title }) {
  return (
    <button type="button" title={title} className={`pro-doc-segment ${active ? "is-active" : ""}`} onClick={onClick}>
      {children}
    </button>
  );
}

function ProfessionalTemplateEditor({ patient, defaultCategory, allowedCategories }) {
  const normalizedDefaultCategory = normalizeTemplateCategory(defaultCategory || "ordonnance");
  const categoryScope = useMemo(() => {
    if (!allowedCategories?.length) return null;
    return [...new Set(allowedCategories.map((item) => normalizeTemplateCategory(item)))];
  }, [allowedCategories]);

  const allowedCategoryKeys = useMemo(
    () => categoryScope?.length ? categoryScope.filter((cat) => CATEGORY_CONFIG[cat]) : Object.keys(CATEGORY_CONFIG),
    [categoryScope],
  );

  const [header, setHeader] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("ms_clinic_header") || "{}");
    } catch {
      return {};
    }
  });
  const [showHeaderEditor, setShowHeaderEditor] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [selected, setSelected] = useState(null);
  const [editName, setEditName] = useState("");
  const [editCategory, setEditCategory] = useState(
    categoryScope?.includes(normalizedDefaultCategory) ? normalizedDefaultCategory : (categoryScope?.[0] || normalizedDefaultCategory),
  );
  const [templateSearch, setTemplateSearch] = useState("");
  const [generatedDocs, setGeneratedDocs] = useState([]);
  const [saveMsg, setSaveMsg] = useState("");
  const [editMode, setEditMode] = useState(!patient);
  const [isDirty, setIsDirty] = useState(false);
  const [paperSize, setPaperSize] = useState(defaultPaperForCategory(normalizedDefaultCategory));
  const [orientation, setOrientation] = useState("portrait");
  const [pageMargin, setPageMargin] = useState("normal");
  const [zoom, setZoom] = useState(95);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [medSearch, setMedSearch] = useState("");
  const [medResults, setMedResults] = useState([]);
  const [prescriptionMeds, setPrescriptionMeds] = useState([]);
  const [medSafety, setMedSafety] = useState({ checking: false, warnings: [], verdicts: [], ai: null, error: "" });
  const [editorTick, setEditorTick] = useState(0);

  const imageInputRef = useRef(null);
  const imageReplaceInputRef = useRef(null);
  const logoInputRef = useRef(null);
  const headerSyncTimerRef = useRef(null);
  const programmaticRef = useRef(false);
  const loadedTemplateIdRef = useRef(null);
  const dirtyVersionRef = useRef(0);
  const editorStateRef = useRef({ editMode: !patient, editsKey: null, selectedId: null, loadedTemplateId: null });

  const editsKey = selected && patient ? `ms_tmpl_edits_${patient.id}_${selected.id}` : null;
  const selectedIsFullPage = isFullPageTemplateHtml(selected?.body_html || "");
  const selectedCategoryConfig = CATEGORY_CONFIG[editCategory] || CATEGORY_CONFIG.general;
  const effectivePaperSize = patient ? "A5" : paperSize;
  const selectedPaper = PAGE_PRESETS[effectivePaperSize] || PAGE_PRESETS.A5;
  const marginCfg = PAGE_MARGINS[pageMargin] || PAGE_MARGINS.normal;
  const pageWidth = orientation === "landscape" ? selectedPaper.height : selectedPaper.width;
  const pageHeight = orientation === "landscape" ? selectedPaper.width : selectedPaper.height;
  const canEditTemplate = Boolean(selected && editMode);
  const isPatientOrdonnance = Boolean(patient && normalizeTemplateCategory(editCategory) === "ordonnance");
  const medicationNames = useMemo(
    () => prescriptionMeds.map((med) => String(med.name || "").trim()).filter(Boolean),
    [prescriptionMeds],
  );
  const medicationNamesKey = medicationNames.join("|");

  function markTemplateDirty() {
    dirtyVersionRef.current += 1;
    setIsDirty(true);
  }

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      UnderlineExtension,
      TextStyleKit,
      StyledTemplateAttributes,
      TemplateBlock,
      TemplateVariable,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      LinkExtension.configure({ openOnClick: false, autolink: true, linkOnPaste: true }),
      DocumentImage.configure({
        allowBase64: true,
        HTMLAttributes: { class: "pro-doc-image" },
        resize: {
          enabled: true,
          directions: ["top-left", "top-right", "bottom-left", "bottom-right", "left", "right"],
          minWidth: 40,
          minHeight: 32,
          alwaysPreserveAspectRatio: true,
        },
      }),
      Table.configure({ resizable: true, lastColumnResizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({ placeholder: "Ecrivez le modele ici..." }),
    ],
    content: "<p></p>",
    editable: true,
    editorProps: {
      attributes: {
        class: "pro-doc-editor",
        spellcheck: "false",
        autocomplete: "off",
        autocorrect: "off",
        autocapitalize: "off",
        "data-gramm": "false",
      },
      handleDrop: (_view, event) => {
        const files = Array.from(event.dataTransfer?.files || []).filter((file) => file.type.startsWith("image/"));
        if (!files.length) return false;
        event.preventDefault();
        files.forEach((file) => insertImageFile(file));
        return true;
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files || []).filter((file) => file.type.startsWith("image/"));
        if (!files.length) return false;
        event.preventDefault();
        files.forEach((file) => insertImageFile(file));
        return true;
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      if (programmaticRef.current) return;
      const state = editorStateRef.current;
      if (state.editMode) {
        markTemplateDirty();
      } else if (state.editsKey) {
        if (state.selectedId !== state.loadedTemplateId) {
          setEditorTick((value) => value + 1);
          return;
        }
        try {
          const html = currentEditor.getHTML();
          if (isEmptyEditorDraft(html)) {
            localStorage.removeItem(state.editsKey);
          } else {
            localStorage.setItem(state.editsKey, html);
          }
        } catch {
          // Local draft persistence is best-effort.
        }
      }
      setEditorTick((value) => value + 1);
    },
    onSelectionUpdate: () => setEditorTick((value) => value + 1),
  });

  const selectedImage = useMemo(() => {
    if (!editor) return null;
    const node = editor.state.selection?.node;
    if (node?.type?.name !== "image") return null;
    return {
      width: Number(node.attrs.width) || 180,
      height: Number(node.attrs.height) || null,
      align: node.attrs.align || "center",
      alt: node.attrs.alt || "",
    };
  }, [editor, editorTick]);

  const imageMaxWidth = Math.max(140, Math.round((pageWidth - (selectedIsFullPage ? 0 : marginCfg.padX * 2)) * 3.78));

  useEffect(() => {
    editorStateRef.current = {
      editMode,
      editsKey,
      selectedId: selected?.id || null,
      loadedTemplateId: loadedTemplateIdRef.current,
    };
    editor?.setEditable(editMode || Boolean(patient));
  }, [editor, editMode, editsKey, patient, selected?.id]);

  useEffect(() => {
    api.doctorProfile().then((prof) => {
      if (!prof) return;
      setHeader((prev) => {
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

  useEffect(() => {
    if (patient?.id) loadGeneratedDocs();
  }, [patient?.id]);

  useEffect(() => {
    if (!categoryScope?.length) return;
    setEditCategory((current) => (categoryScope.includes(current) ? current : categoryScope[0]));
  }, [categoryScope]);

  useEffect(() => {
    if (!selected) return;
    setEditName(selected.name || "");
    const nextCategory = normalizeTemplateCategory(selected.category);
    setEditCategory(nextCategory);
    const meta = parseTemplateMeta(selected.body_html || "");
    setPaperSize(meta.paper || defaultPaperForCategory(nextCategory));
    setOrientation(meta.orientation || "portrait");
    setPageMargin(meta.margin || "normal");
    dirtyVersionRef.current = 0;
    setIsDirty(false);
  }, [selected?.id]);

  useEffect(() => {
    if (!editor || !selected) return;
    const selectedId = selected.id || null;
    const rawHtml = replaceLegacyTemplateLogoMarkup(stripTemplateMeta(selected.body_html || "<p></p>"), "{{clinic_logo_img}}");
    const bodyHtml = selectedIsFullPage ? rawHtml : cleanBodyOnlyTemplateHtml(rawHtml);
    const labelForToken = (token) => templateVariablePreviewLabel(token, header, patient || {});
    let content = templateHtmlToEditorHtml(bodyHtml, labelForToken);
    if (!editMode) {
      let manual = null;
      if (editsKey) {
        try {
          manual = localStorage.getItem(editsKey);
          if (isEmptyEditorDraft(manual)) {
            localStorage.removeItem(editsKey);
            manual = null;
          } else if (shouldDiscardDraftForTemplate(manual, selected)) {
            localStorage.removeItem(editsKey);
            manual = null;
          }
        } catch {
          manual = null;
        }
      }
      content = manual || substituteVariables(bodyHtml);
    }
    loadedTemplateIdRef.current = null;
    editorStateRef.current = {
      ...editorStateRef.current,
      selectedId,
      loadedTemplateId: null,
    };
    programmaticRef.current = true;
    editor.commands.setContent(content || "<p></p>", { emitUpdate: false });
    loadedTemplateIdRef.current = selectedId;
    editorStateRef.current = {
      ...editorStateRef.current,
      selectedId,
      loadedTemplateId: selectedId,
    };
    queueMicrotask(() => {
      programmaticRef.current = false;
      setEditorTick((value) => value + 1);
    });
  }, [
    editor,
    selected?.id,
    editMode,
    patient?.id,
    header.doctor_name,
    header.specialty,
    header.order_number,
    header.logo,
    header.phone,
    header.address,
    header.email,
    header.clinic,
    header.city,
    header.address_note,
    prescriptionMeds,
  ]);

  useEffect(() => {
    setPrescriptionMeds([]);
    setMedSafety({ checking: false, warnings: [], verdicts: [], ai: null, error: "" });
    setMedSearch("");
    setMedResults([]);
  }, [selected?.id, patient?.id]);

  useEffect(() => {
    if (!selected?.id || !editMode || !isDirty || !editor) return;
    const timer = setTimeout(() => {
      saveTemplate(true);
    }, 1800);
    return () => clearTimeout(timer);
  }, [editName, editCategory, paperSize, orientation, pageMargin, selected?.id, editMode, isDirty, editorTick]);

  useEffect(() => {
    if (medSearch.length < 2) {
      setMedResults([]);
      return;
    }
    const timer = setTimeout(() => {
      api.searchMedicines(medSearch).then((data) => setMedResults(data.rows || [])).catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [medSearch]);

  useEffect(() => {
    if (!isPatientOrdonnance || !patient?.id || medicationNames.length === 0) {
      setMedSafety({ checking: false, warnings: [], verdicts: [], ai: null, error: "" });
      return;
    }

    let alive = true;
    const names = [...medicationNames];
    setMedSafety((state) => ({ ...state, checking: true, error: "" }));
    const timer = setTimeout(async () => {
      try {
        const result = await api.safetyCheck({ patient_id: patient.id, medications: names });
        if (!alive) return;
        setMedSafety({
          checking: false,
          warnings: result.warnings || [],
          verdicts: result.ai_verdicts || [],
          ai: result.ai || null,
          error: safetyAiErrorMessage(result.ai),
        });
      } catch (error) {
        if (!alive) return;
        setMedSafety({
          checking: false,
          warnings: [],
          verdicts: [],
          ai: null,
          error: `Analyse IA indisponible: ${error.message || "erreur inconnue"}`,
        });
      }
    }, 650);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [isPatientOrdonnance, patient?.id, medicationNamesKey]);

  async function loadTemplates() {
    try {
      const data = await api.documentTemplates();
      const rows = (data.rows || []).map((row) => ({ ...row, category: normalizeTemplateCategory(row.category) }));
      const filtered = categoryScope?.length ? rows.filter((row) => categoryScope.includes(row.category)) : rows;
      setTemplates(filtered);
      setSelected((current) => {
        if (current) {
          const match = filtered.find((row) => row.id === current.id);
          if (match) return match;
        }
        return preferredTemplate(filtered, normalizedDefaultCategory, Boolean(patient)) || filtered[0] || null;
      });
      return filtered;
    } catch {
      setTemplates([]);
      return [];
    }
  }

  async function loadGeneratedDocs() {
    if (!patient?.id) return;
    try {
      const data = await api.patientGeneratedDocuments(patient.id);
      setGeneratedDocs(data.rows || []);
    } catch {
      setGeneratedDocs([]);
    }
  }

  function syncHeaderSettings(nextHeader) {
    Promise.all([
      api.updateSetting("DOCTOR_NAME", nextHeader.doctor_name || ""),
      api.updateSetting("DOCTOR_SPECIALTY", nextHeader.specialty || ""),
      api.updateSetting("DOCTOR_ORDER_NUMBER", nextHeader.order_number || ""),
      api.updateSetting("CLINIC_NAME", nextHeader.clinic || ""),
      api.updateSetting("CLINIC_CITY", nextHeader.city || ""),
      api.updateSetting("DOCTOR_PHONE", nextHeader.phone || ""),
      api.updateSetting("DOCTOR_EMAIL", nextHeader.email || ""),
      api.updateSetting("DOCTOR_ADDRESS", nextHeader.address || ""),
      api.updateSetting("DOCTOR_ADDRESS_NOTE", nextHeader.address_note || ""),
      api.updateSetting("DOCTOR_LOGO_B64", nextHeader.logo || ""),
    ]).catch(() => {});
  }

  function saveHeader(nextHeader) {
    setHeader(nextHeader);
    localStorage.setItem("ms_clinic_header", JSON.stringify(nextHeader));
    window.dispatchEvent(new StorageEvent("storage", { key: "ms_clinic_header", newValue: JSON.stringify(nextHeader) }));
    if (headerSyncTimerRef.current) window.clearTimeout(headerSyncTimerRef.current);
    headerSyncTimerRef.current = window.setTimeout(() => syncHeaderSettings(nextHeader), 450);
  }

  function handleLogo(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => saveHeader({ ...header, logo: event.target.result });
    reader.readAsDataURL(file);
  }

  function setTemplateCategory(value) {
    setEditCategory(normalizeTemplateCategory(value));
    markTemplateDirty();
  }

  function setTemplatePaper(value) {
    setPaperSize(value);
    markTemplateDirty();
  }

  function setTemplateOrientation(value) {
    setOrientation(value);
    markTemplateDirty();
  }

  function setTemplateMargin(value) {
    setPageMargin(value);
    markTemplateDirty();
  }

  function updateName(value) {
    setEditName(value);
    markTemplateDirty();
  }

  function templateHtmlForSave() {
    return withTemplateMeta(editorHtmlToTemplateHtml(editor?.getHTML() || "<p></p>"), {
      paper: paperSize,
      orientation,
      margin: pageMargin,
    });
  }

  async function saveTemplate(silent = false) {
    if (!selected || !editor) return;
    if (!editMode) {
      setSaveMsg("Activez Modifier pour sauvegarder le modele.");
      setTimeout(() => setSaveMsg(""), 2400);
      return;
    }
    const category = normalizeTemplateCategory(editCategory);
    const body_html = templateHtmlForSave();
    const versionAtSaveStart = dirtyVersionRef.current;
    try {
      await api.updateDocumentTemplate(selected.id, { name: editName, category, body_html });
      const updated = { ...selected, name: editName, category, body_html };
      setSelected(updated);
      setTemplates((current) => current.map((row) => row.id === selected.id ? updated : row));
      if (dirtyVersionRef.current === versionAtSaveStart) {
        setIsDirty(false);
      } else {
        setIsDirty(true);
      }
      if (!silent) {
        setSaveMsg("Modele enregistre");
        setTimeout(() => setSaveMsg(""), 1800);
      } else {
        setSaveMsg("Autosauvegarde");
        setTimeout(() => setSaveMsg(""), 1000);
      }
    } catch (error) {
      setSaveMsg(error.message || "Sauvegarde impossible");
      setTimeout(() => setSaveMsg(""), 2600);
    }
  }

  async function duplicateTemplate() {
    if (!selected) return;
    try {
      const result = await api.duplicateDocumentTemplate(selected.id);
      const rows = await loadTemplates();
      const next = rows.find((row) => row.id === result?.id);
      if (next) setSelected(next);
      setSaveMsg("Modele duplique");
      setTimeout(() => setSaveMsg(""), 1600);
    } catch (error) {
      setSaveMsg(error.message || "Duplication impossible");
      setTimeout(() => setSaveMsg(""), 2600);
    }
  }

  async function deleteTemplate() {
    if (!selected) return;
    if (!window.confirm(`Supprimer le modele "${selected.name}" ?`)) return;
    try {
      await api.deleteDocumentTemplate(selected.id);
      setSelected(null);
      await loadTemplates();
      setSaveMsg("Modele supprime");
      setTimeout(() => setSaveMsg(""), 1600);
    } catch (error) {
      setSaveMsg(error.message || "Suppression impossible");
      setTimeout(() => setSaveMsg(""), 2600);
    }
  }

  function substituteVariables(html) {
    const today = new Date();
    const fmtDate = today.toLocaleDateString("fr-DZ");
    const fmtDateLong = today.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
    const fmtTime = today.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    const p = patient || {};
    const fullName = `${p.prenom || ""} ${(p.nom || "").toUpperCase()}`.trim();
    const ageStr = p.age != null ? `${p.age} ans` : (p.date_naissance ? `ne(e) le ${String(p.date_naissance).slice(0, 10)}` : "");
    const documentCategory = normalizeTemplateCategory(selected?.category || editCategory || normalizedDefaultCategory);
    const hideDocumentCity = documentCategory === "ordonnance" || documentCategory === "bilan";
    const documentCity = hideDocumentCity ? "" : (header.city || "");
    const treatmentHtml = prescriptionMeds.length === 0
      ? "<p style=\"color:#94a3b8;font-style:italic\">Aucun medicament prescrit</p>"
      : prescriptionMeds.map((med, index) => (
        `<p style="margin:0 0 2pt;padding-left:10pt;font-family:'Times New Roman',serif;font-size:11pt;line-height:1.4;page-break-inside:avoid">` +
        `<strong>${index + 1}. ${med.name}${med.dosage ? " " + med.dosage : ""}</strong>` +
        (med.dci ? ` <em>(${med.dci})</em>` : "") +
        " - " + (med.posologie || "Posologie : ________") +
        (med.days ? ` - pendant ${med.days} jour${String(med.days).trim() === "1" ? "" : "s"}` : "") +
        (med.instructions ? ` - ${med.instructions}` : "") +
        "</p>"
      )).join("");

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
      "{{doctor_name}}": header.doctor_name || "",
      "{{doctor_specialty}}": header.specialty || "",
      "{{doctor_specialty_lower}}": (header.specialty || "").toLowerCase(),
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
      "{{patient_subject}}": String(p.sexe || "").toLowerCase().startsWith("f") ? "La patiente" : "Le patient",
      "{{patient_birth_label}}": String(p.sexe || "").toLowerCase().startsWith("f") ? "Nee le" : "Ne le",
      "{{clinic_logo_data_url}}": header.logo || "",
      "{{clinic_logo_img}}": clinicLogoImgHtml(header.logo),
      "{{school_year}}": (() => {
        const y = today.getFullYear();
        return today.getMonth() >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
      })(),
      "{{doctor_phone_template}}": header.phone || "",
      "{{doctor_email_template}}": header.email || "",
      "{{doctor_address_template}}": header.address || "",
      "{{doctor_address_note_template}}": header.address_note || header.address || "",
      "{{clinic_city_template}}": documentCity,
      "{{patient_request_label}}": String(p.sexe || "").toLowerCase().startsWith("f") ? "l'interessee" : "l'interesse",
      "{{treatment}}": treatmentHtml,
      "{{medications}}": treatmentHtml,
      "{{ordonnance}}": treatmentHtml,
      "{{diagnosis}}": "_______________________________________",
      "{{diagnostic}}": "_______________________________________",
      "{{duration}}": "_____________",
      "{{duree}}": "_____________",
      "{{motif}}": "_______________________________________",
      "{{motif_consultation}}": "_______________________________________",
      "{{examen_clinique}}": "_______________________________________",
      "{{conclusion}}": "_______________________________________",
      "{{observations}}": "_______________________________________",
      "{{antecedents}}": p.antecedents || p.maladies || "_______________________________________",
      "{{allergies}}": p.allergies || "Aucune connue",
    };
    let out = editorHtmlToTemplateHtml(stripTemplateMeta(html));
    for (const [key, value] of Object.entries(map)) out = out.split(key).join(value);
    if (hideDocumentCity && header.city) {
      const escapedCity = String(header.city).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out
        .replace(new RegExp(`\\s*\\*{2,}\\s*${escapedCity}\\s*\\*{2,}\\.?`, "gi"), "")
        .replace(new RegExp(`\\s*(?:,|—|-|&mdash;|/)\\s*${escapedCity}`, "gi"), "");
    }
    out = out.replace(/\{\{[^}]+\}\}/g, "_______________");
    out = header.logo ? replaceLegacyTemplateLogoMarkup(out, clinicLogoImgHtml(header.logo, "small")) : replaceLegacyTemplateLogoMarkup(out, "");
    return out;
  }

  function insertVariable(token) {
    editor?.chain().focus().insertTemplateVariable(token).run();
    if (editMode) markTemplateDirty();
  }

  function updateSelectedImage(attrs) {
    if (!editor || !selectedImage) return;
    editor.chain().focus().updateAttributes("image", attrs).run();
    if (editMode) markTemplateDirty();
  }

  function deleteSelectedImage() {
    if (!editor || !selectedImage) return;
    editor.chain().focus().deleteSelection().run();
    if (editMode) markTemplateDirty();
  }

  function insertImageFile(file, { replaceSelected = false } = {}) {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const attrs = {
        src: event.target.result,
        alt: file.name || "image",
        width: replaceSelected && selectedImage ? selectedImage.width : Math.min(220, imageMaxWidth),
        align: replaceSelected && selectedImage ? selectedImage.align : "center",
      };
      if (replaceSelected && selectedImage) {
        editor?.chain().focus().updateAttributes("image", attrs).run();
      } else {
        editor?.chain().focus().setImage(attrs).run();
      }
      if (editMode) markTemplateDirty();
    };
    reader.readAsDataURL(file);
  }

  function setLink() {
    if (!editor) return;
    const previousUrl = editor.getAttributes("link").href;
    const url = window.prompt("Lien", previousUrl || "https://");
    if (url === null) return;
    if (url === "") {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
  }

  function insertTable() {
    const rows = Number(window.prompt("Nombre de lignes", "3")) || 3;
    const cols = Number(window.prompt("Nombre de colonnes", "3")) || 3;
    editor?.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
  }

  async function generateWithAI() {
    if (!aiPrompt.trim()) return;
    setAiBusy(true);
    try {
      if (!isCloudConfigured()) {
        setSaveMsg(doctorCloudRequiredMessage());
        setAiBusy(false);
        return;
      }
      const context = patient ? `Patient: ${patient.nom || ""} ${patient.prenom || ""}, ${patient.age ?? ""} ans, ${patient.sexe || ""}. ` : "";
      const instruction = `${context}Genere uniquement le HTML du corps d'un modele medical "${editCategory}" pour: ${aiPrompt.trim()}.
Utilise des balises HTML simples, garde les variables utiles comme {{patient_full_name_upper}}, {{date_time_short}}, {{doctor_template_name}}, et ne renvoie aucun texte hors HTML.`;
      const response = await cloudAi.chat(instruction, "chat", 900);
      const answer = cloudResponseText(response);
      const htmlMatch = answer.match(/<[a-z]/i);
      const htmlContent = htmlMatch ? answer.slice(answer.indexOf(htmlMatch[0])) : `<p>${answer}</p>`;
      editor?.commands.setContent(templateHtmlToEditorHtml(htmlContent), { emitUpdate: true });
      setAiOpen(false);
      setAiPrompt("");
      markTemplateDirty();
    } catch (error) {
      setSaveMsg("Erreur IA: " + (error.message || "indisponible"));
      setTimeout(() => setSaveMsg(""), 2600);
    } finally {
      setAiBusy(false);
    }
  }

  function insertMedicine(med) {
    const name = String(med.brand_name || med.name || med.dci || "").trim();
    if (!name) return;
    const dosage = med.dosage_strength || "";
    const dci = med.dci || "";
    const posologie = med.default_posology || med.posologie || "";
    const qty = med.default_quantity || "1";
    const days = med.default_duration || med.days || "";
    setPrescriptionMeds((prev) => [...prev, { name, dosage, dci, posologie, instructions: "", qty, days }]);
    setMedSearch("");
    setMedResults([]);
  }

  function addCustomMedicine() {
    const name = medSearch.trim();
    if (!name) return;
    insertMedicine({ brand_name: name });
  }

  function buildPrintHtml(withPatient = false) {
    if (!editor) return "";
    const templateSource = editorHtmlToTemplateHtml(editor.getHTML());
    let content = substituteVariables(templateSource);
    content = content.replace(/min-height\s*:\s*[^;"]+;?/gi, "");
    const today = new Date();
    const fmtDate = today.toLocaleDateString("fr-DZ");
    const p = patient || {};
    const pNom = (p.nom || "").toUpperCase();
    const pPrenom = p.prenom || "";
    const pAge = p.age != null ? `${p.age} ans` : "";
    const pDob = p.date_naissance ? String(p.date_naissance).slice(0, 10) : "";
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
    const pageCss = `${selectedPaper.print}${orientation === "landscape" ? " landscape" : ""}`;
    const pageDimensions = `width:${pageWidth}mm;min-height:${pageHeight}mm;`;
    const hasRxSlot = stripTemplateMeta(templateSource || selected?.body_html || "").includes("{{treatment}}");
    const rxHtml = (!hasRxSlot && prescriptionMeds.length > 0)
      ? `<div class="rx-block">${prescriptionMeds.map((med, index) => (
        `<p style="padding-left:10pt"><strong>${index + 1}. ${med.name}${med.dosage ? " " + med.dosage : ""}</strong>` +
        (med.dci ? ` <em>(${med.dci})</em>` : "") +
        (med.posologie ? ` &mdash; <span>${med.posologie}</span>` : " &mdash; Posologie&nbsp;: ________") +
        (med.days ? ` &mdash; pendant ${med.days} jour${String(med.days).trim() === "1" ? "" : "s"}` : "") +
        (med.instructions ? ` &mdash; ${med.instructions}` : "") +
        "</p>"
      )).join("")}</div>`
      : "";

    if (isFullPageTemplateHtml(content)) {
      return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>${header.doctor_name || "Document"}</title><style>
@page{size:${pageCss};margin:0}*{box-sizing:border-box}body{margin:0;padding:0;font-family:'Times New Roman',serif}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>${content}</body></html>`;
    }

    return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>${header.doctor_name || "Document"}</title><style>
@page{size:${pageCss};margin:${marginCfg.print}}
*{box-sizing:border-box;margin:0;padding:0}
html,body{font-family:'Times New Roman',serif;font-size:11pt;color:#111;line-height:1.45;background:#fff}
.doc-shell{width:100%;border-collapse:collapse;border-spacing:0}
.doc-shell thead{display:table-header-group}.doc-shell tfoot{display:table-footer-group}.doc-shell tbody{display:table-row-group}
.doc-shell td{padding:0;vertical-align:top}.doc-shell__body{vertical-align:top}
.doc-shell__ftr{border-top:1px solid #000;padding-top:5px;font-size:8pt;text-align:center;color:#374151;background:#fff}
.hdr-tbl{width:100%;border-collapse:collapse;border-bottom:2px solid #000;padding-bottom:2px;margin-bottom:2px}
.hdr-tbl td{vertical-align:top;padding:0 3px}.hdr-left{width:38%}.hdr-center{width:24%;text-align:center;vertical-align:middle}.hdr-right{width:38%;text-align:right}
.doc-name{font-size:12pt;font-weight:bold}.doc-spec{font-size:10pt;font-weight:bold}.doc-ordre{font-size:8.5pt}.hdr-right .rl{font-size:10pt;margin:0}
.sep{border:none;border-top:2px solid #000;margin:2px 0 8px}.body{font-size:11pt;line-height:1.5}
.body p{margin:0 0 4pt;page-break-inside:avoid;break-inside:avoid}.body h1,.body h2,.body h3{margin:6pt 0 4pt}
.body ul,.body ol{padding-left:18px;margin:4pt 0}.body table{width:100%;border-collapse:collapse;margin:4pt 0}
.body table td,.body table th{border:1px solid #ccc;padding:3px 5px;font-size:10pt}.body img{max-width:100%}
.rx-block{margin-top:6pt;padding-top:4pt;border-top:1px dashed #888}.rx-block p{page-break-inside:avoid;break-inside:avoid;margin:0 0 2pt;line-height:1.35}
.sig-block{margin-top:10mm;text-align:right;font-size:9pt;color:#374151;page-break-inside:avoid;break-inside:avoid}.sig-line{height:1px;background:#cbd5e1;width:140px;margin-left:auto;margin-bottom:5px}
@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}.no-print{display:none}}
</style></head><body><table class="doc-shell">
<thead><tr><td><table class="hdr-tbl"><tr>
<td class="hdr-left"><div class="doc-name">${doctorDisplayName(header.doctor_name)}</div><div class="doc-spec">${header.specialty || ""}</div>${header.order_number ? `<div class="doc-ordre">N&deg; d'ordre des m&eacute;decins : ${header.order_number}</div>` : ""}</td>
<td class="hdr-center">${logoHtml}</td>
<td class="hdr-right"><div class="rl">Date&nbsp;: <strong>${fmtDate}</strong></div>${withPatient && pNom ? `<div class="rl">Nom&nbsp;: <strong>${pNom}</strong></div>` : ""}${withPatient && pPrenom ? `<div class="rl">Pr&eacute;nom&nbsp;: <strong>${pPrenom}</strong></div>` : ""}${withPatient && pAge ? `<div class="rl">Age&nbsp;: <strong>${pAge}</strong></div>` : ""}${withPatient && pDob && !pAge ? `<div class="rl">N&eacute;(e) le&nbsp;: <strong>${pDob}</strong></div>` : ""}</td>
</tr></table><hr class="sep"/></td></tr></thead>
<tfoot><tr><td class="doc-shell__ftr">${footerParts}</td></tr></tfoot>
<tbody><tr><td class="doc-shell__body"><div class="body" style="${pageDimensions}">${content}${rxHtml}</div><div class="sig-block"><div class="sig-line"></div><div style="font-style:italic">Signature et Cachet du Medecin</div></div></td></tr></tbody>
</table></body></html>`;
  }

  async function generateDoc() {
    if (!patient?.id || !selected || !editor) return null;
    try {
      const body_html = buildPrintHtml(true);
      const result = await api.generateDocument({ patient_id: patient.id, template_id: selected.id, title: selected.name, variables: {}, body_html });
      loadGeneratedDocs();
      setSaveMsg("Document genere");
      setTimeout(() => setSaveMsg(""), 1800);
      return result?.id || null;
    } catch (error) {
      setSaveMsg("Erreur: " + (error.message || "generation impossible"));
      setTimeout(() => setSaveMsg(""), 2600);
      return null;
    }
  }

  async function printDoc() {
    const id = await generateDoc();
    if (id) await printGeneratedDocument(id, "A5");
  }

  const visibleTemplates = templates
    .filter((tmpl) => !templateSearch.trim() || String(tmpl.name || "").toLowerCase().includes(templateSearch.trim().toLowerCase()));

  const groupedTemplates = visibleTemplates.reduce((acc, tmpl) => {
    const category = tmpl.category || "general";
    (acc[category] = acc[category] || []).push(tmpl);
    return acc;
  }, {});
  const todayLabel = new Date().toLocaleDateString("fr-DZ");
  const previewPatientNom = (patient?.nom || "").toUpperCase();
  const previewPatientPrenom = patient?.prenom || "";
  const previewPatientAge = patient?.age != null ? String(patient.age) : "";
  const previewPatientBirth = patient?.date_naissance ? String(patient.date_naissance).slice(0, 10) : "";
  const previewAddress = [header.address || "", header.city || ""].filter(Boolean).join(", ");
  const previewFooter = [
    header.phone ? `\u260e ${header.phone}` : "",
    header.email ? `\u2709 ${header.email}` : "",
    previewAddress ? `\u2514 ${previewAddress}` : "",
  ].filter(Boolean).join("  |  ");
  const headerValue = (value, fallbackLabel) => (
    value ? <strong>{value}</strong> : <strong><span className="pro-doc-var-field is-header-var">{fallbackLabel}</span></strong>
  );
  const localMedicationAlerts = (medSafety.warnings || [])
    .map((alert) => ({
      level: normalizeMedicationSafetyLevel(alert.level),
      source: "local",
      message: alert.message || "",
    }))
    .filter((alert) => alert.message);
  const aiMedicationAlerts = (medSafety.verdicts || []).map(alertFromAiVerdict).filter(Boolean);
  const visibleMedicationAlerts = [...localMedicationAlerts, ...aiMedicationAlerts]
    .filter((alert) => alert.level !== "ok" && alert.level !== "info");
  const medicationDangerCount = visibleMedicationAlerts.filter((alert) => alert.level === "danger").length;
  const medicationWarningCount = visibleMedicationAlerts.filter((alert) => alert.level === "warning").length;
  const medicationSafetyTone = medSafety.checking
    ? "checking"
    : medicationDangerCount
      ? "danger"
      : medicationWarningCount
        ? "warning"
        : "ok";
  const cloudConfigurationNotice = isCloudConfigurationNotice(medSafety.error);
  const patientSafetyDetails = [
    patient?.age != null ? `${patient.age} ans` : "",
    patient?.sexe || "",
    patient?.groupe_sanguin ? `GS ${patient.groupe_sanguin}` : "",
    patient?.allergies ? `Allergies: ${patient.allergies}` : "",
  ].filter(Boolean).join(" | ");

  function medicationSafetyFor(name) {
    const verdict = verdictForMedication(medSafety.verdicts, name);
    if (verdict) {
      const level = normalizeMedicationSafetyLevel(verdict.level);
      if (level === "danger") return { level: "danger", label: "Danger" };
      if (level === "warning") return { level: "warn", label: "Prudence" };
      if (level === "info") return { level: "info", label: "Info" };
      return { level: "ok", label: "OK" };
    }

    const localAlert = localMedicationAlerts.find((alert) => medicationNameMatch(alert.message, name));
    if (localAlert) {
      if (localAlert.level === "danger") return { level: "danger", label: "Danger" };
      if (localAlert.level === "warning") return { level: "warn", label: "Prudence" };
      if (localAlert.level === "info") return { level: "info", label: "Info" };
    }

    if (medSafety.checking) return { level: "checking", label: "Analyse" };
    return name ? { level: "ok", label: "OK" } : { level: "idle", label: "" };
  }

  return (
    <div className="pro-template-editor">
      <aside className="pro-template-sidebar">
        <div className="pro-template-sidebar__head">
          <div>
            <span>Bibliotheque</span>
            <strong>Modeles</strong>
          </div>
        </div>

        <div className="pro-template-search">
          <Search size={14} />
          <input value={templateSearch} onChange={(event) => setTemplateSearch(event.target.value)} placeholder="Rechercher" />
        </div>

        <div className="pro-template-list">
          {allowedCategoryKeys.map((category) => {
            const items = groupedTemplates[category] || [];
            if (!items.length) return null;
            const cfg = CATEGORY_CONFIG[category] || CATEGORY_CONFIG.general;
            const Icon = cfg.icon;
            return (
              <div key={category} className="pro-template-group">
                <div className="pro-template-group__label" style={{ color: cfg.color }}>
                  <Icon size={12} /> {cfg.label}
                </div>
                {items.map((tmpl) => {
                  const active = selected?.id === tmpl.id;
                  return (
                    <button
                      key={tmpl.id}
                      type="button"
                      className={`pro-template-item ${active ? "is-active" : ""}`}
                      style={active ? { borderLeftColor: cfg.color, background: cfg.bg, color: cfg.color } : undefined}
                      onClick={() => { setSelected(tmpl); setEditMode(!patient); }}
                    >
                      <span>{tmpl.name}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
          {!visibleTemplates.length && (
            <div className="pro-template-empty">
              <FileText size={28} />
              <span>Aucun modele</span>
            </div>
          )}
        </div>

        {isPatientOrdonnance && (
          <div className="pro-template-sidebar-meds">
            <div className="pro-template-sidebar-meds__head">
              <span>Medicaments</span>
              <strong>{prescriptionMeds.length} ligne{prescriptionMeds.length > 1 ? "s" : ""}</strong>
            </div>
            <div className="pro-template-med-search">
              <Search size={13} />
              <input value={medSearch} onChange={(event) => setMedSearch(event.target.value)} placeholder="Rechercher ou ecrire" />
              {medSearch && <button type="button" onClick={() => { setMedSearch(""); setMedResults([]); }}><X size={12} /></button>}
            </div>
            {medResults.length > 0 && (
              <div className="pro-template-med-results">
                {medResults.map((med) => (
                  <button type="button" key={med.id || med.brand_name || med.name} onClick={() => insertMedicine(med)}>
                    <strong>{med.brand_name || med.name}{med.dosage_strength ? " " + med.dosage_strength : ""}</strong>
                    <span>{[med.dci, med.form].filter(Boolean).join(" - ")}</span>
                  </button>
                ))}
              </div>
            )}
            {medSearch.trim().length >= 2 && (
              <button type="button" className="pro-template-med-add" onClick={addCustomMedicine}>
                <Plus size={13} /> Ajouter "{medSearch.trim()}"
              </button>
            )}
            <div className="pro-template-med-lines">
              {!prescriptionMeds.length && (
                <div className="pro-template-med-empty">
                  <Pill size={18} />
                  <span>Ajoutez les medicaments ici.</span>
                </div>
              )}
              {prescriptionMeds.map((med, index) => {
                const medState = medicationSafetyFor(med.name);
                return (
                  <div key={`${med.name || "med"}-${index}`} className={`pro-template-med-line is-${medState.level}`}>
                    <div className="pro-template-med-line__top">
                      <strong>{index + 1}. {med.name || "Medicament"}</strong>
                      {medState.label && (
                        <span className="pro-template-med-status">
                          {medState.level === "checking" && <Loader2 size={10} className="imp-spin" />}
                          {medState.label}
                        </span>
                      )}
                      <button type="button" onClick={() => setPrescriptionMeds((rows) => rows.filter((_, rowIndex) => rowIndex !== index))}><X size={12} /></button>
                    </div>
                    <input value={med.name} onChange={(event) => setPrescriptionMeds((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, name: event.target.value } : row))} placeholder="Medicament" />
                    <input value={med.posologie} onChange={(event) => setPrescriptionMeds((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, posologie: event.target.value } : row))} placeholder="Posologie" />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {patient && !isPatientOrdonnance && generatedDocs.length > 0 && (
          <div className="pro-template-generated">
            <span>Documents</span>
            {generatedDocs.slice(0, 5).map((doc) => (
              <a key={doc.id} href={api.generatedDocumentPdf(doc.id)} target="_blank" rel="noreferrer">
                <Download size={12} />
                <span>{doc.title || "Document"}</span>
              </a>
            ))}
          </div>
        )}
      </aside>

      <main className="pro-template-main">
        <header className="pro-template-topbar">
          {selected ? (
            <>
              <div className="pro-template-title">
                <span style={{ background: selectedCategoryConfig.bg, color: selectedCategoryConfig.color }}>
                  {selectedCategoryConfig.label}
                </span>
                <input value={editName} onChange={(event) => updateName(event.target.value)} />
              </div>
              <div className="pro-template-actions">
                {saveMsg && <span className={`pro-template-status ${saveMsg.toLowerCase().includes("impossible") || saveMsg.toLowerCase().includes("erreur") ? "is-error" : ""}`}>{saveMsg}</span>}
                <button type="button" className="pro-template-action" onClick={() => setEditMode((value) => !value)}>
                  {editMode ? <><Eye size={14} /> Apercu</> : <><Pencil size={14} /> Modifier</>}
                </button>
                <button type="button" className="pro-template-action is-primary" disabled={!canEditTemplate} onClick={() => saveTemplate(false)}>
                  <Save size={14} /> Sauvegarder
                </button>
                {patient && (
                  <>
                    <button type="button" className="pro-template-action" onClick={generateDoc}>
                      <FileText size={14} /> PDF
                    </button>
                    <button type="button" className="pro-template-action" onClick={printDoc}>
                      <Printer size={14} /> Imprimer
                    </button>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="pro-template-title">
              <span>Modeles</span>
              <strong>Selectionnez un modele</strong>
            </div>
          )}
        </header>

        {selected && (editMode || patient) && (
          <section className="pro-doc-ribbon">
            <div className="pro-doc-ribbon-row">
              <select title="Police" value={editor?.getAttributes("textStyle")?.fontFamily || "Times New Roman"} onChange={(event) => editor?.chain().focus().setFontFamily(event.target.value).run()}>
                {["Times New Roman", "Arial", "Georgia", "Calibri", "Verdana", "Courier New"].map((font) => <option key={font} value={font}>{font}</option>)}
              </select>
              <select title="Taille" value={editor?.getAttributes("textStyle")?.fontSize || "12pt"} onChange={(event) => editor?.chain().focus().setFontSize(event.target.value).run()}>
                {["8pt", "9pt", "10pt", "11pt", "12pt", "14pt", "16pt", "18pt", "24pt", "32pt"].map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
              <div className="pro-doc-toolgroup">
                <ToolbarButton title="Gras" active={editor?.isActive("bold")} onClick={() => editor?.chain().focus().toggleBold().run()}><Bold size={15} /></ToolbarButton>
                <ToolbarButton title="Italique" active={editor?.isActive("italic")} onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic size={15} /></ToolbarButton>
                <ToolbarButton title="Souligne" active={editor?.isActive("underline")} onClick={() => editor?.chain().focus().toggleUnderline().run()}><Underline size={15} /></ToolbarButton>
                <ToolbarButton title="Barre" active={editor?.isActive("strike")} onClick={() => editor?.chain().focus().toggleStrike().run()}><Strikethrough size={15} /></ToolbarButton>
              </div>
              <label className="pro-doc-color" title="Couleur du texte">
                <Palette size={14} />
                <input type="color" defaultValue="#111111" onChange={(event) => editor?.chain().focus().setColor(event.target.value).run()} />
              </label>
              <label className="pro-doc-color" title="Surlignage">
                <Highlighter size={14} />
                <input type="color" defaultValue="#fff3bf" onChange={(event) => editor?.chain().focus().setBackgroundColor(event.target.value).run()} />
              </label>
              <div className="pro-doc-toolgroup">
                <ToolbarButton title="Titre 1" active={editor?.isActive("heading", { level: 1 })} onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}><Heading1 size={15} /></ToolbarButton>
                <ToolbarButton title="Titre 2" active={editor?.isActive("heading", { level: 2 })} onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 size={15} /></ToolbarButton>
                <ToolbarButton title="Paragraphe" active={editor?.isActive("paragraph")} onClick={() => editor?.chain().focus().setParagraph().run()}><Type size={15} /></ToolbarButton>
              </div>
              <div className="pro-doc-toolgroup">
                <ToolbarButton title="Gauche" active={editor?.isActive({ textAlign: "left" })} onClick={() => editor?.chain().focus().setTextAlign("left").run()}><AlignLeft size={15} /></ToolbarButton>
                <ToolbarButton title="Centre" active={editor?.isActive({ textAlign: "center" })} onClick={() => editor?.chain().focus().setTextAlign("center").run()}><AlignCenter size={15} /></ToolbarButton>
                <ToolbarButton title="Droite" active={editor?.isActive({ textAlign: "right" })} onClick={() => editor?.chain().focus().setTextAlign("right").run()}><AlignRight size={15} /></ToolbarButton>
                <ToolbarButton title="Justifie" active={editor?.isActive({ textAlign: "justify" })} onClick={() => editor?.chain().focus().setTextAlign("justify").run()}><AlignJustify size={15} /></ToolbarButton>
              </div>
            </div>
            <div className="pro-doc-ribbon-row">
              <div className="pro-doc-toolgroup">
                <ToolbarButton title="Liste" active={editor?.isActive("bulletList")} onClick={() => editor?.chain().focus().toggleBulletList().run()}><List size={15} /></ToolbarButton>
                <ToolbarButton title="Liste numerotee" active={editor?.isActive("orderedList")} onClick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered size={15} /></ToolbarButton>
                <ToolbarButton title="Ligne" onClick={() => editor?.chain().focus().setHorizontalRule().run()}><Minus size={15} /></ToolbarButton>
              </div>
              <div className="pro-doc-toolgroup">
                <ToolbarButton title="Tableau" onClick={insertTable}><Table2 size={15} /></ToolbarButton>
                <ToolbarButton title="Ajouter une colonne" disabled={!editor?.can()?.addColumnAfter?.()} onClick={() => editor?.chain().focus().addColumnAfter().run()}><Columns3 size={14} /></ToolbarButton>
                <ToolbarButton title="Ajouter une ligne" disabled={!editor?.can()?.addRowAfter?.()} onClick={() => editor?.chain().focus().addRowAfter().run()}><Rows3 size={14} /></ToolbarButton>
                <ToolbarButton title="Supprimer tableau" disabled={!editor?.can()?.deleteTable?.()} tone="danger" onClick={() => editor?.chain().focus().deleteTable().run()}><Trash2 size={14} /></ToolbarButton>
              </div>
              <div className="pro-doc-toolgroup">
                <ToolbarButton title="Image" onClick={() => imageInputRef.current?.click()}><Image size={15} /></ToolbarButton>
                <ToolbarButton title="Lien" active={editor?.isActive("link")} onClick={setLink}><Link size={15} /></ToolbarButton>
              </div>
              <select title="Variable" defaultValue="" onChange={(event) => { if (event.target.value) { insertVariable(event.target.value); event.target.value = ""; } }}>
                <option value="" disabled>Variable</option>
                {VARIABLE_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.items.map(([token, label]) => <option key={token} value={token}>{label}</option>)}
                  </optgroup>
                ))}
              </select>
              <div className="pro-doc-toolgroup">
                <ToolbarButton title="Annuler" onClick={() => editor?.chain().focus().undo().run()}><Undo2 size={15} /></ToolbarButton>
                <ToolbarButton title="Retablir" onClick={() => editor?.chain().focus().redo().run()}><Redo2 size={15} /></ToolbarButton>
              </div>
              <button type="button" className="pro-doc-ai-btn" onClick={() => setAiOpen((value) => !value)}>
                <Edit3 size={14} /> IA
              </button>
              <input ref={imageInputRef} type="file" accept="image/*" hidden onChange={(event) => { insertImageFile(event.target.files?.[0]); event.target.value = ""; }} />
            </div>
            {aiOpen && (
              <div className="pro-doc-ai-row">
                <input value={aiPrompt} onChange={(event) => setAiPrompt(event.target.value)} placeholder="Ex: certificat de repos de 5 jours" />
                <button type="button" onClick={generateWithAI} disabled={aiBusy || !aiPrompt.trim()}>
                  {aiBusy ? <Loader2 size={14} className="imp-spin" /> : <Edit3 size={14} />} Generer
                </button>
              </div>
            )}
          </section>
        )}

        {selected && selectedImage && (editMode || patient) && (
          <section className="pro-doc-object-bar" aria-label="Outils image">
            <div className="pro-doc-object-bar__title">
              <Image size={15} />
              <span>Image selectionnee</span>
            </div>
            <div className="pro-doc-object-bar__group">
              <ToolbarButton title="Aligner a gauche" active={selectedImage.align === "left"} onClick={() => updateSelectedImage({ align: "left" })}><AlignLeft size={14} /></ToolbarButton>
              <ToolbarButton title="Centrer" active={selectedImage.align === "center"} onClick={() => updateSelectedImage({ align: "center" })}><AlignCenter size={14} /></ToolbarButton>
              <ToolbarButton title="Aligner a droite" active={selectedImage.align === "right"} onClick={() => updateSelectedImage({ align: "right" })}><AlignRight size={14} /></ToolbarButton>
            </div>
            <label className="pro-doc-image-width">
              <span>Largeur</span>
              <input
                type="range"
                min="40"
                max={imageMaxWidth}
                step="5"
                value={Math.min(selectedImage.width, imageMaxWidth)}
                onChange={(event) => updateSelectedImage({ width: Number(event.target.value), height: null })}
              />
              <input
                type="number"
                min="40"
                max={imageMaxWidth}
                value={Math.min(selectedImage.width, imageMaxWidth)}
                onChange={(event) => updateSelectedImage({ width: Number(event.target.value) || 40, height: null })}
              />
            </label>
            <button type="button" className="pro-doc-object-action" onClick={() => imageReplaceInputRef.current?.click()}>
              <Upload size={14} /> Remplacer
            </button>
            <button type="button" className="pro-doc-object-action is-danger" onClick={deleteSelectedImage}>
              <Trash2 size={14} /> Supprimer
            </button>
            <input
              ref={imageReplaceInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                insertImageFile(event.target.files?.[0], { replaceSelected: true });
                event.target.value = "";
              }}
            />
          </section>
        )}

        <div className="pro-template-workspace">
          {selected ? (
            <div className="pro-doc-canvas">
              <div className="pro-doc-page-shell" style={{ zoom: `${zoom}%` }}>
                <div
                  className={`doc-page pro-doc-page ${selectedIsFullPage ? "is-full-page" : ""}`}
                  style={{
                    width: `${pageWidth}mm`,
                    minHeight: `${pageHeight}mm`,
                    padding: selectedIsFullPage ? 0 : marginCfg.css,
                  }}
                >
                  {selectedIsFullPage ? (
                    <div className="pro-doc-editor-frame">
                      <EditorContent editor={editor} spellCheck={false} />
                    </div>
                  ) : (
                    <table className="doc-shell pro-doc-print-shell">
                      <thead>
                        <tr>
                          <td>
                            <table className="hdr-tbl">
                              <tbody>
                                <tr>
                                  <td className="hdr-left">
                                    <div className="doc-name">{doctorDisplayName(header.doctor_name)}</div>
                                    <div className="doc-spec">{header.specialty || "Specialite"}</div>
                                    {header.order_number && <div className="doc-ordre">N&deg; d&apos;ordre des medecins : {header.order_number}</div>}
                                  </td>
                                  <td className="hdr-center">
                                    <button type="button" className={`pro-doc-logo-slot ${header.logo ? "has-logo" : "is-empty"}`} onClick={() => logoInputRef.current?.click()} title="Logo du cabinet">
                                      {header.logo ? <img src={header.logo} alt="logo" /> : <Upload size={18} />}
                                    </button>
                                  </td>
                                  <td className="hdr-right">
                                    <div className="rl">Date&nbsp;: {headerValue(patient ? todayLabel : "", "Date")}</div>
                                    <div className="rl">Nom&nbsp;: {headerValue(previewPatientNom, "Nom patient")}</div>
                                    <div className="rl">Prenom&nbsp;: {headerValue(previewPatientPrenom, "Prenom patient")}</div>
                                    <div className="rl">Age&nbsp;: {previewPatientAge ? <strong>{previewPatientAge} ans</strong> : <strong><span className="pro-doc-var-field is-header-var">Age</span> ans</strong>}</div>
                                    {previewPatientBirth && !previewPatientAge && <div className="rl">Ne(e) le&nbsp;: <strong>{previewPatientBirth}</strong></div>}
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      </thead>
                      <tfoot>
                        <tr><td className="doc-shell__ftr">{previewFooter}</td></tr>
                      </tfoot>
                      <tbody>
                        <tr>
                          <td>
                            <div className="body pro-doc-editor-frame">
                              <EditorContent editor={editor} spellCheck={false} />
                            </div>
                            <div className="sig-block">
                              <div className="sig-line" />
                              <div style={{ fontStyle: "italic" }}>Signature et Cachet du Medecin</div>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
              <input ref={logoInputRef} type="file" accept="image/*" hidden onChange={(event) => { handleLogo(event.target.files?.[0]); event.target.value = ""; }} />
            </div>
          ) : (
            <div className="pro-doc-empty">
              <FileText size={46} />
              <strong>Aucun modele selectionne</strong>
            </div>
          )}

          {selected && (
            isPatientOrdonnance ? (
              <aside className={`pro-template-inspector pro-template-inspector--ai is-${medicationSafetyTone}`}>
                <section className="pro-ai-med-panel">
                  <div className="pro-ai-med-panel__head">
                    <div className="pro-ai-med-panel__icon">
                      {medSafety.checking
                        ? <Loader2 size={18} className="imp-spin" />
                        : medicationSafetyTone === "ok"
                          ? <ShieldCheck size={18} />
                          : <AlertTriangle size={18} />}
                    </div>
                    <div>
                      <h3>Alertes IA medicaments</h3>
                      <p>{medicationNames.length ? `${medicationNames.length} medicament${medicationNames.length > 1 ? "s" : ""} surveille${medicationNames.length > 1 ? "s" : ""}` : "Aucun medicament selectionne"}</p>
                    </div>
                  </div>

                  <div className="pro-ai-med-context">
                    <strong>{[patient?.prenom, patient?.nom ? String(patient.nom).toUpperCase() : ""].filter(Boolean).join(" ") || "Patient"}</strong>
                    {patientSafetyDetails && <span>{patientSafetyDetails}</span>}
                  </div>

                  {medSafety.checking && (
                    <div className="pro-ai-med-card is-muted">
                      <strong>Analyse en cours</strong>
                      <span>Verification avec les donnees du patient, la base medicaments et l'IA configuree.</span>
                    </div>
                  )}

                  {!medSafety.checking && medSafety.error && (
                    <div className={`pro-ai-med-card ${cloudConfigurationNotice ? "is-muted" : "is-warning"}`}>
                      <strong>{cloudConfigurationNotice ? "IA Cloud a configurer" : "IA indisponible"}</strong>
                      <span>{medSafety.error}</span>
                    </div>
                  )}

                  {!medSafety.checking && visibleMedicationAlerts.map((alert, index) => (
                    <div key={`${alert.source}-${index}`} className={`pro-ai-med-card is-${alert.level === "danger" ? "danger" : "warning"}`}>
                      <strong>{alert.level === "danger" ? "Danger" : "Prudence"} {alert.source === "ia" ? "IA" : "locale"}</strong>
                      <span>{alert.message}</span>
                    </div>
                  ))}

                  {!medSafety.checking && !medSafety.error && !visibleMedicationAlerts.length && medicationNames.length > 0 && (
                    <div className="pro-ai-med-card is-ok">
                      <strong>Aucune alerte critique</strong>
                      <span>La verification locale et IA ne signale pas de probleme majeur. Validation medicale requise.</span>
                    </div>
                  )}

                  {!medSafety.checking && !medicationNames.length && (
                    <div className="pro-ai-med-card is-muted">
                      <strong>En attente</strong>
                      <span>Ajoutez un medicament depuis la barre gauche pour lancer les alertes.</span>
                    </div>
                  )}

                  <div className="pro-ai-med-footnote">
                    Aide a la decision uniquement. Le medecin valide toujours l'ordonnance.
                  </div>
                </section>
              </aside>
            ) : (
              <aside className="pro-template-inspector">
                <section>
                  <h3><Settings size={15} /> Page</h3>
                  <label>
                    <span>Format</span>
                    <div className="pro-doc-segments">
                      {Object.keys(PAGE_PRESETS).map((key) => (
                        <SegmentedButton key={key} active={effectivePaperSize === key} onClick={() => { if (!patient) setTemplatePaper(key); }}>{key}</SegmentedButton>
                      ))}
                    </div>
                  </label>
                  <label>
                    <span>Orientation</span>
                    <div className="pro-doc-segments">
                      <SegmentedButton active={orientation === "portrait"} onClick={() => setTemplateOrientation("portrait")}>Portrait</SegmentedButton>
                      <SegmentedButton active={orientation === "landscape"} onClick={() => setTemplateOrientation("landscape")}>Paysage</SegmentedButton>
                    </div>
                  </label>
                  <label>
                    <span>Marges</span>
                    <select value={pageMargin} onChange={(event) => setTemplateMargin(event.target.value)}>
                      {Object.entries(PAGE_MARGINS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Zoom</span>
                    <input type="range" min="60" max="130" step="5" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
                  </label>
                </section>

                <section>
                  <h3><FileText size={15} /> Modele</h3>
                  <label>
                    <span>Categorie</span>
                    <select value={editCategory} onChange={(event) => setTemplateCategory(event.target.value)}>
                      {allowedCategoryKeys.map((category) => {
                        const cfg = CATEGORY_CONFIG[category] || CATEGORY_CONFIG.general;
                        return <option key={category} value={category}>{cfg.label}</option>;
                      })}
                    </select>
                  </label>
                  <div className="pro-template-inspector-actions">
                    <button type="button" onClick={() => setShowHeaderEditor(true)}><Edit3 size={14} /> En-tete</button>
                    <button type="button" onClick={duplicateTemplate}><Copy size={14} /> Dupliquer</button>
                    <button type="button" className="is-danger" onClick={deleteTemplate}><Trash2 size={14} /> Supprimer</button>
                  </div>
                </section>

                <section>
                  <h3><Type size={15} /> Variables</h3>
                  <div className="pro-template-vars">
                    {VARIABLE_GROUPS.flatMap((group) => group.items).slice(0, 18).map(([token, label]) => (
                      <button type="button" key={token} onClick={() => insertVariable(token)}>{label}</button>
                    ))}
                  </div>
                </section>
              </aside>
            )
          )}
        </div>
      </main>

      {showHeaderEditor && (
        <div className="pro-doc-modal" onClick={() => setShowHeaderEditor(false)}>
          <div className="pro-doc-modal__panel" onClick={(event) => event.stopPropagation()}>
            <header>
              <h3><Edit3 size={16} /> En-tete du cabinet</h3>
              <button type="button" onClick={() => setShowHeaderEditor(false)}><X size={18} /></button>
            </header>
            <div className="pro-doc-header-logo">
              <button type="button" onClick={() => logoInputRef.current?.click()}>
                {header.logo ? <img src={header.logo} alt="logo" /> : <Upload size={24} />}
              </button>
              <div>
                <button type="button" className="pro-template-action" onClick={() => logoInputRef.current?.click()}><Upload size={13} /> Choisir logo</button>
                {header.logo && <button type="button" className="pro-template-action is-danger-soft" onClick={() => saveHeader({ ...header, logo: "" })}><Trash2 size={13} /> Retirer</button>}
              </div>
            </div>
            <div className="pro-doc-header-grid">
              {[
                ["doctor_name", "Nom du medecin", "Dr. Jean Dupont"],
                ["specialty", "Specialite", "Cardiologue"],
                ["order_number", "N ordre", "22/620/13"],
                ["clinic", "Nom du cabinet", "Cabinet"],
                ["phone", "Telephone", "0555 12 34 56"],
                ["email", "Email", "contact@cabinet.dz"],
                ["city", "Ville", "Ville du cabinet"],
                ["address", "Adresse", ""],
              ].map(([key, label, placeholder]) => (
                <label key={key} className={key === "address" ? "is-wide" : ""}>
                  <span>{label}</span>
                  <input value={header[key] || ""} onChange={(event) => saveHeader({ ...header, [key]: event.target.value })} placeholder={placeholder} />
                </label>
              ))}
            </div>
            <footer>
              <button type="button" className="pro-template-action is-primary" onClick={() => setShowHeaderEditor(false)}>
                <CheckCircle size={14} /> Termine
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProfessionalTemplateEditor;
