const API = import.meta.env.VITE_API_URL || (window.__TAURI__ ? "" : "http://127.0.0.1:8000");

function authHeaders(extra = {}) {
  const token = localStorage.getItem("auth_token") || "";
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

function fireAndForgetCancel(sessionId) {
  const path = `/api/import/legacy-sql/cancel/${encodeURIComponent(sessionId)}`;
  const url = `${API}${path}`;
  try {
    fetch(url, {
      method: "POST",
      headers: authHeaders(),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // The page is closing; the normal in-app cancel path handles visible errors.
  }
}

async function request(path, options = {}) {
  const { timeoutMs, ...fetchOptions } = options;
  const controller = timeoutMs ? new AbortController() : null;
  const timer = timeoutMs ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  const headers = options.body instanceof FormData
    ? authHeaders(options.headers || {})
    : authHeaders({ "Content-Type": "application/json", ...(options.headers || {}) });
  try {
    const res = await fetch(`${API}${path}`, { ...fetchOptions, headers, signal: controller?.signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || "Erreur API");
    return data;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Le suivi de progression prend trop de temps.");
    throw error;
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

export const legacySqlApi = {
  scan(file) {
    const body = new FormData();
    body.append("file", file);
    return request("/api/import/legacy-sql/scan", { method: "POST", body });
  },
  detectConflicts(session_id, selected_categories) {
    return request("/api/import/legacy-sql/detect-conflicts", {
      method: "POST",
      body: JSON.stringify({ session_id, selected_categories }),
    });
  },
  start(payload) {
    return request("/api/import/legacy-sql/start", { method: "POST", body: JSON.stringify(payload) });
  },
  active() {
    return request("/api/import/legacy-sql/active", { timeoutMs: 10000 });
  },
  status(sessionId) {
    return request(`/api/import/legacy-sql/status/${sessionId}`, { timeoutMs: 10000 });
  },
  cancel(sessionId) {
    return request(`/api/import/legacy-sql/cancel/${sessionId}`, { method: "POST" });
  },
  cancelOnUnload(sessionId) {
    fireAndForgetCancel(sessionId);
  },
  report(jobId) {
    return request(`/api/import/legacy-sql/report/${jobId}`);
  },
  errors(jobId, page = 1, size = 50) {
    return request(`/api/import/legacy-sql/errors/${jobId}?page=${page}&size=${size}`);
  },
};
