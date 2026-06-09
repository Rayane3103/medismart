// Doctor-side Cloud AI client.
// The frontend stores only the doctor session token returned by /api/auth/doctor.

const LEGACY_STORAGE_KEY = "medismart-cloud-ai-v1";
const TOKEN_KEY = "medismart-cloud-ai-token";
const BASE_URL_KEY = "medismart-cloud-ai-base-url";

export const CLOUD_AI_BASE_URL =
  normalizeCloudBaseUrl(import.meta.env.VITE_AI_CLOUD_URL || "https://medismart-backend-626z.onrender.com");

const SUPPORTED_ACTION_TYPES = new Set([
  "chat",
  "lab_analysis",
  "pdf_analysis",
  "ecg_analysis",
  "image_analysis",
  "multimodal_analysis",
  "irm_analysis",
]);

const ACTION_TYPE_ALIASES = {
  document: "pdf_analysis",
  document_analysis: "pdf_analysis",
  labs: "lab_analysis",
  laboratory_analysis: "lab_analysis",
  biology_analysis: "lab_analysis",
  mri_analysis: "irm_analysis",
  imaging_analysis: "image_analysis",
  image: "image_analysis",
};

function clearLegacyConfig() {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {}
}

function normalizeCloudBaseUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(withScheme);
    parsed.hash = "";
    parsed.search = "";
    if (!["http:", "https:"].includes(parsed.protocol)) return "";
    return parsed.href.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function storedBaseUrl() {
  try {
    return normalizeCloudBaseUrl(localStorage.getItem(BASE_URL_KEY)) || CLOUD_AI_BASE_URL;
  } catch {
    return CLOUD_AI_BASE_URL;
  }
}

function storeBaseUrl(url) {
  const normalized = normalizeCloudBaseUrl(url);
  if (!normalized) {
    throw cloudError("Saisissez une URL serveur IA valide.", 0);
  }
  clearLegacyConfig();
  try {
    if (normalized === CLOUD_AI_BASE_URL) localStorage.removeItem(BASE_URL_KEY);
    else localStorage.setItem(BASE_URL_KEY, normalized);
  } catch {}
  return normalized;
}

function storedToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

function storeToken(token) {
  clearLegacyConfig();
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {}
}

export function getCloudBaseUrl() {
  return storedBaseUrl();
}

export function setCloudBaseUrl(url) {
  return storeBaseUrl(url);
}

export function getCloudConfig() {
  return {
    url: getCloudBaseUrl(),
    defaultUrl: CLOUD_AI_BASE_URL,
    configured: Boolean(storedToken()),
  };
}

export function getCloudBackendSession() {
  return {
    url: getCloudBaseUrl(),
    token: storedToken(),
  };
}

// Kept for existing imports. This intentionally never stores doctor_id or secret.
export function saveCloudConfig({ token, url } = {}) {
  if (url !== undefined) storeBaseUrl(url);
  storeToken(token || "");
  return getCloudConfig();
}

export function clearCloudSession() {
  storeToken("");
}

export function isCloudConfigured() {
  return Boolean(storedToken());
}

export function normalizeCloudActionType(actionType = "chat") {
  const normalized = String(actionType || "chat").trim().toLowerCase();
  const mapped = ACTION_TYPE_ALIASES[normalized] || normalized;
  return SUPPORTED_ACTION_TYPES.has(mapped) ? mapped : "chat";
}

function cloudError(message, status = 0, details = null) {
  const error = new Error(message);
  error.status = status;
  if (details) error.details = details;
  return error;
}

function friendlyStatusMessage(status, data = {}, context = {}) {
  const backendMessage = data?.error || data?.detail || data?.message || "";
  if (context.login && status === 401) {
    return "Doctor ID ou secret incorrect. Verifiez les identifiants fournis par votre administrateur.";
  }
  switch (status) {
    case 401:
      return "Votre session IA a expire ou n'est plus valide. Connectez-vous a nouveau avec votre Doctor ID et votre secret.";
    case 402:
      return "La limite mensuelle IA est atteinte. Contactez votre administrateur pour augmenter ou renouveler votre quota.";
    case 403:
      return "Votre compte medecin est inactif ou l'IA est desactivee. Contactez votre administrateur MediSmart.";
    case 409:
      if (backendMessage && /image|fichier|pdf|modele|mod.le|vision/i.test(backendMessage)) return backendMessage;
      return "Aucune cle IA active n'est assignee a votre compte. Contactez votre administrateur pour configurer l'acces IA.";
    case 429:
      return "La limite quotidienne IA est atteinte. Vous pourrez reessayer apres le prochain renouvellement quotidien.";
    case 502:
      return "Le fournisseur IA rencontre un probleme temporaire. Reessayez dans quelques instants.";
    default:
      return backendMessage || `Service IA indisponible (erreur ${status}).`;
  }
}

async function fetchJson(path, options = {}, context = {}) {
  const {
    authenticated = true,
    timeoutMs = 45000,
    login = false,
  } = context;

  const token = authenticated ? storedToken() : "";
  if (authenticated && !token) {
    throw cloudError("Connectez-vous a l'IA avec votre Doctor ID et votre secret.", 401);
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  const headers = {
    "Content-Type": "application/json",
    ...(authenticated ? { "X-Doctor-Token": token } : {}),
    ...(options.headers || {}),
  };

  try {
    const baseUrl = getCloudBaseUrl();
    if (!baseUrl) throw cloudError("Saisissez l'URL du serveur IA dans IA & limites.", 0);
    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && authenticated) storeToken("");
      throw cloudError(friendlyStatusMessage(response.status, data, { login }), response.status, data);
    }
    return data;
  } catch (error) {
    if (error.status) throw error;
    if (error.name === "AbortError") {
      throw cloudError("Le serveur IA ne repond pas. Verifiez votre connexion puis reessayez.", 0, error);
    }
    throw cloudError("Impossible de joindre le serveur IA. Verifiez Internet ou reessayez dans un moment.", 0, error);
  } finally {
    window.clearTimeout(timeout);
  }
}

function contentToText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (typeof part === "string") return part;
      if (part?.text) return part.text;
      if (part?.type === "image_url") return "[image jointe]";
      if (part?.type === "input_file" || part?.type === "file") return `[fichier joint: ${part.file?.filename || "document"}]`;
      return "";
    }).filter(Boolean).join("\n");
  }
  if (content && typeof content === "object") return JSON.stringify(content);
  return "";
}

function normalizeCloudContentPart(part) {
  if (typeof part === "string") return { type: "text", text: part };
  if (!part || typeof part !== "object") return null;
  if (part.type === "text") {
    const text = String(part.text || part.input_text || "").trim();
    return text ? { type: "text", text } : null;
  }
  if (part.type === "image_url") {
    const rawImage = part.image_url;
    const url = typeof rawImage === "string" ? rawImage : rawImage?.url;
    if (!url) return null;
    return {
      type: "image_url",
      image_url: {
        url,
        detail: rawImage?.detail || part.detail || "high",
      },
    };
  }
  if (part.type === "input_file" || part.type === "file") {
    const rawFile = part.file || part.input_file || {};
    const url = rawFile.url || rawFile.data_url || rawFile.dataUrl || part.url;
    const filename = rawFile.filename || part.filename || "document";
    if (!url) return null;
    return {
      type: "input_file",
      file: {
        filename,
        url,
      },
    };
  }
  const text = String(part.text || part.input_text || part.content || "").trim();
  return text ? { type: "text", text } : null;
}

function normalizeCloudMessageContent(content) {
  if (Array.isArray(content)) {
    const parts = content.map(normalizeCloudContentPart).filter(Boolean);
    return parts.length ? parts : "";
  }
  if (content && typeof content === "object") {
    const part = normalizeCloudContentPart(content);
    return part ? [part] : "";
  }
  return String(content || "").trim();
}

function normalizeCloudMessages(messageOrMessages) {
  if (!Array.isArray(messageOrMessages)) return null;
  const messages = messageOrMessages.map((message) => {
    if (!message || typeof message !== "object") return null;
    const cleanRole = String(message.role || "user").toLowerCase();
    const role = ["system", "assistant", "user"].includes(cleanRole) ? cleanRole : "user";
    const content = normalizeCloudMessageContent(message.content ?? message.text ?? "");
    if (Array.isArray(content) ? !content.length : !content) return null;
    return { role, content };
  }).filter(Boolean);
  return messages.length ? messages : null;
}

function messageToText(messageOrMessages) {
  if (Array.isArray(messageOrMessages)) {
    return messageOrMessages.map((message) => {
      const role = message?.role ? `${message.role}: ` : "";
      return `${role}${contentToText(message?.content ?? message)}`.trim();
    }).filter(Boolean).join("\n\n");
  }
  return String(messageOrMessages || "");
}

async function loginDoctor(doctor_id, secret, baseUrl) {
  if (baseUrl !== undefined) storeBaseUrl(baseUrl);
  const body = {
    doctor_id: String(doctor_id || "").trim(),
    secret: String(secret || "").trim(),
  };
  if (!body.doctor_id || !body.secret) {
    throw cloudError("Saisissez le Doctor ID et le secret fournis par votre administrateur.", 0);
  }
  const data = await fetchJson("/api/auth/doctor", {
    method: "POST",
    body: JSON.stringify(body),
  }, { authenticated: false, timeoutMs: 30000, login: true });
  if (!data?.token) {
    throw cloudError("Connexion IA impossible: le serveur n'a pas renvoye de session.", 0, data);
  }
  storeToken(data.token);
  return data;
}

function cloudFetch(path, options = {}, timeoutMs = 45000) {
  return fetchJson(path, options, { authenticated: true, timeoutMs });
}

export const cloudAi = {
  login: loginDoctor,
  logout: clearCloudSession,
  test: () => fetchJson("/api/health", {}, { authenticated: false, timeoutMs: 15000 }),
  subscription: () => cloudFetch("/api/me/subscription"),
  logs: () => cloudFetch("/api/me/logs"),
  chat: (messageOrMessages, action_type = "chat", max_tokens = 512) => {
    const body = {
      action_type: normalizeCloudActionType(action_type),
      max_tokens,
    };
    const messages = normalizeCloudMessages(messageOrMessages);
    if (messages) body.messages = messages;
    else body.message = messageToText(messageOrMessages);
    return cloudFetch("/api/me/ai/chat", {
      method: "POST",
      body: JSON.stringify(body),
    }, 90000);
  },
  analyzeDocument: (documentId, messages, action_type = "pdf_analysis", max_tokens = 512) =>
    cloudAi.chat(messages || `Analyse le document medical ${documentId}.`, action_type, max_tokens),
};
