import React, { useEffect, useMemo, useState } from "react";
import {
  Calculator,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  Link as LinkIcon,
  Printer,
  Trash2,
  X,
} from "lucide-react";
import { CATALOG } from "./catalog.js";

// =====================================================================
// Color tokens (mirrors src/scores/ScoreResultBadge.jsx + design.md)
// =====================================================================
function riskTokens(risk_level) {
  switch (risk_level) {
    case "low":
      return { bg: "#d1fae5", fg: "#065f46" };
    case "moderate":
      return { bg: "#fef3c7", fg: "#92400e" };
    case "high":
      return { bg: "#fed7aa", fg: "#9a3412" };
    case "very_high":
      return { bg: "#fecaca", fg: "#991b1b" };
    default:
      return { bg: "#f1f5f9", fg: "#334155" };
  }
}

// =====================================================================
// Date helper — formats an ISO timestamp as `dd/MM/yyyy HH:mm`.
// Tolerates malformed values by returning the raw string.
// =====================================================================
function formatDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n) => String(n).padStart(2, "0");
  const dd = pad(d.getDate());
  const MM = pad(d.getMonth() + 1);
  const yyyy = d.getFullYear();
  const HH = pad(d.getHours());
  const mm = pad(d.getMinutes());
  return `${dd}/${MM}/${yyyy} ${HH}:${mm}`;
}

// =====================================================================
// Risk pill — same look as ScoreResultBadge's inverted pill.
// =====================================================================
function RiskPill({ risk_level, risk_label }) {
  if (!risk_level || !risk_label) return null;
  const { bg, fg } = riskTokens(risk_level);
  return (
    <span
      style={{
        display: "inline-block",
        padding: "3px 10px",
        borderRadius: 999,
        background: bg,
        color: fg,
        border: `1px solid ${fg}33`,
        fontSize: "calc(11px + var(--app-text-bump))",
        fontWeight: 700,
        letterSpacing: ".2px",
        whiteSpace: "nowrap",
      }}
    >
      {risk_label}
    </span>
  );
}

// =====================================================================
// "Lié à la visite" chip — only when visit_id is non-null.
// =====================================================================
function VisitChip() {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        padding: "3px 8px",
        borderRadius: 999,
        background: "#eff6ff",
        color: "#1d4ed8",
        border: "1px solid #bfdbfe",
        fontSize: "calc(10.5px + var(--app-text-bump))",
        fontWeight: 600,
      }}
    >
      <LinkIcon size={11} /> Lié à la visite
    </span>
  );
}

// =====================================================================
// Read-only details modal.
// =====================================================================
function DetailsModal({ row, onClose }) {
  // Close on Esc.
  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!row) return null;

  const def = CATALOG[row.score_code];
  const displayName = def?.display_name || row.score_code;

  // Inputs object — falls back to raw string when JSON was malformed.
  let inputs = row.inputs;
  if ((inputs == null || typeof inputs !== "object") && row.inputs_raw) {
    inputs = null;
  }

  // Helper to render input rows in catalog order when possible, otherwise
  // by Object.keys order. Falls back to a generic stringification.
  function inputRows() {
    if (!inputs || typeof inputs !== "object") return [];
    const orderedKeys = def?.inputs?.length
      ? def.inputs.map((i) => i.key).filter((k) =>
          Object.prototype.hasOwnProperty.call(inputs, k)
        )
      : Object.keys(inputs);
    // Append any keys present in inputs but not in the catalog (e.g. when the
    // catalog evolved after the row was stored).
    Object.keys(inputs).forEach((k) => {
      if (!orderedKeys.includes(k)) orderedKeys.push(k);
    });
    return orderedKeys.map((k) => {
      const labelDef = def?.inputs?.find((i) => i.key === k);
      const label = labelDef?.label || k;
      const v = inputs[k];
      let rendered;
      if (v === null || v === undefined) rendered = "—";
      else if (typeof v === "boolean") rendered = v ? "Oui" : "Non";
      else rendered = String(v);
      return { key: k, label, value: rendered };
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,.4)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff",
          borderRadius: 12,
          maxWidth: 640,
          width: "100%",
          maxHeight: "90vh",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 12px 40px rgba(0,0,0,.25)",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 18px",
            borderBottom: "1px solid #eef2f7",
            flexShrink: 0,
          }}
        >
          <div>
            <div style={{ fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>
              {displayName}
            </div>
            <div style={{ fontSize: "calc(12px + var(--app-text-bump))", color: "#64748b", marginTop: 2 }}>
              Détails du score (lecture seule)
            </div>
          </div>
          <button
            onClick={onClose}
            title="Fermer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 32,
              height: 32,
              border: "1px solid #e2e8f0",
              borderRadius: 8,
              background: "#fff",
              color: "#475569",
              cursor: "pointer",
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: "16px 18px", overflowY: "auto" }}>
          {/* Result block */}
          <div style={{ marginBottom: 16 }}>
            <SectionLabel>Résultat</SectionLabel>
            <KV label="Valeur" value={row.result_value == null ? "—" : String(row.result_value)} />
            <KV label="Libellé" value={row.result_label || "—"} />
            <KV
              label="Niveau de risque"
              value={
                <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                  <RiskPill risk_level={row.risk_level} risk_label={row.risk_label} />
                  {row.risk_level && (
                    <span style={{ fontSize: "calc(11px + var(--app-text-bump))", color: "#94a3b8" }}>({row.risk_level})</span>
                  )}
                </span>
              }
            />
            <KV label="Calculé le" value={formatDateTime(row.computed_at)} />
            {row.visit_id != null && (
              <KV label="Visite liée" value={`#${row.visit_id}`} />
            )}
          </div>

          {/* Inputs */}
          <div style={{ marginBottom: 16 }}>
            <SectionLabel>Données saisies</SectionLabel>
            {inputs && inputRows().length > 0 ? (
              <div
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  overflow: "hidden",
                }}
              >
                {inputRows().map((r, idx) => (
                  <div
                    key={r.key}
                    style={{
                      display: "flex",
                      gap: 12,
                      padding: "8px 12px",
                      background: idx % 2 === 0 ? "#f8fafc" : "#fff",
                      fontSize: "calc(12.5px + var(--app-text-bump))",
                    }}
                  >
                    <div style={{ flex: 1, color: "#475569" }}>{r.label}</div>
                    <div style={{ color: "#0f172a", fontWeight: 600 }}>{r.value}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div
                style={{
                  fontSize: "calc(12px + var(--app-text-bump))",
                  color: "#64748b",
                  fontFamily: "monospace",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  padding: 10,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-all",
                }}
              >
                {row.inputs_raw || "Aucune donnée"}
              </div>
            )}
          </div>

          {/* Notes */}
          {row.notes && (
            <div style={{ marginBottom: 4 }}>
              <SectionLabel>Notes</SectionLabel>
              <div
                style={{
                  fontSize: "calc(13px + var(--app-text-bump))",
                  color: "#0f172a",
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderLeft: "3px solid #2563eb",
                  borderRadius: 6,
                  padding: "8px 10px",
                  whiteSpace: "pre-wrap",
                }}
              >
                {row.notes}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SectionLabel({ children }) {
  return (
    <div
      style={{
        fontSize: "calc(11px + var(--app-text-bump))",
        fontWeight: 700,
        textTransform: "uppercase",
        letterSpacing: ".5px",
        color: "#64748b",
        marginBottom: 6,
      }}
    >
      {children}
    </div>
  );
}

function KV({ label, value }) {
  return (
    <div style={{ display: "flex", gap: 12, padding: "5px 0", fontSize: "calc(13px + var(--app-text-bump))" }}>
      <div style={{ width: 140, color: "#64748b" }}>{label}</div>
      <div style={{ flex: 1, color: "#0f172a", fontWeight: 600 }}>{value}</div>
    </div>
  );
}

// =====================================================================
// Group rows by score_code while preserving the input ordering (DESC).
// =====================================================================
function groupByScoreCode(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = r.score_code;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  }
  return map;
}

// =====================================================================
// Empty state
// =====================================================================
function EmptyState() {
  return (
    <div
      style={{
        textAlign: "center",
        padding: "60px 20px",
        color: "#94a3b8",
      }}
    >
      <Calculator size={42} style={{ opacity: 0.25, marginBottom: 12 }} />
      <div style={{ fontSize: "calc(15px + var(--app-text-bump))", fontWeight: 600, color: "#475569", marginBottom: 6 }}>
        Aucun score enregistré pour ce patient
      </div>
      <div style={{ fontSize: "calc(13px + var(--app-text-bump))" }}>
        Choisissez un score dans le catalogue pour démarrer
      </div>
    </div>
  );
}

// =====================================================================
// Main component
// =====================================================================
function ScoresHistory({ rows, onDelete, onPrint, onExportAll }) {
  const safeRows = Array.isArray(rows) ? rows : [];

  const groups = useMemo(() => groupByScoreCode(safeRows), [safeRows]);
  const groupKeys = useMemo(() => Array.from(groups.keys()), [groups]);

  // Track expanded state per group. Default: only the first group is expanded.
  const [expanded, setExpanded] = useState(() => {
    const init = {};
    groupKeys.forEach((k, i) => {
      init[k] = i === 0;
    });
    return init;
  });

  // When the set of groups changes (e.g. after a save/delete), make sure the
  // first group stays expanded by default while preserving the user's existing
  // toggle choices for groups that were already present.
  useEffect(() => {
    setExpanded((prev) => {
      const next = { ...prev };
      groupKeys.forEach((k, i) => {
        if (!(k in next)) next[k] = i === 0;
      });
      // Drop entries for groups that no longer exist.
      Object.keys(next).forEach((k) => {
        if (!groupKeys.includes(k)) delete next[k];
      });
      return next;
    });
  }, [groupKeys.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  const [detailRow, setDetailRow] = useState(null);

  function toggle(key) {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function handleDelete(row) {
    const ok = window.confirm("Supprimer ce score ? Cette action est définitive.");
    if (!ok) return;
    try {
      await onDelete?.(row.id);
    } catch {
      // The parent is expected to surface error toasts; we swallow here so the
      // history component never crashes the workstation.
    }
  }

  if (safeRows.length === 0) {
    return (
      <div style={{ background: "#fff", borderRadius: 12, border: "1px solid #e2e8f0" }}>
        <EmptyState />
      </div>
    );
  }

  return (
    <div
      style={{
        background: "#fff",
        borderRadius: 12,
        border: "1px solid #e2e8f0",
        overflow: "hidden",
      }}
    >
      {/* Panel header with "Exporter tout" */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 16px",
          borderBottom: "1px solid #eef2f7",
          background: "#f8fafc",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              background: "#eff6ff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Calculator size={16} style={{ color: "#2563eb" }} />
          </div>
          <div>
            <div style={{ fontSize: "calc(14px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>
              Historique des scores
            </div>
            <div style={{ fontSize: "calc(11.5px + var(--app-text-bump))", color: "#64748b" }}>
              {safeRows.length} score{safeRows.length !== 1 ? "s" : ""} enregistré
              {safeRows.length !== 1 ? "s" : ""}
            </div>
          </div>
        </div>
        <button
          onClick={() => onExportAll?.()}
          title="Exporter tous les scores en PDF"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 14px",
            border: "1px solid #2563eb",
            borderRadius: 8,
            background: "#2563eb",
            color: "#fff",
            fontSize: "calc(12.5px + var(--app-text-bump))",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <Download size={13} /> Exporter tout
        </button>
      </div>

      {/* Groups */}
      <div style={{ padding: "8px 0" }}>
        {groupKeys.map((scoreCode) => {
          const list = groups.get(scoreCode) || [];
          const def = CATALOG[scoreCode];
          const isObsolete = !def;
          // Use the catalog's display_name when present, otherwise the raw
          // `score_code` per the "Définition obsolète" guidance.
          const headerName = def?.display_name || scoreCode;
          const isOpen = !!expanded[scoreCode];
          return (
            <div key={scoreCode} style={{ borderBottom: "1px solid #f1f5f9" }}>
              {/* Section header */}
              <div
                onClick={() => toggle(scoreCode)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "10px 16px",
                  cursor: "pointer",
                  userSelect: "none",
                  background: isOpen ? "#fafbfc" : "#fff",
                }}
              >
                <span style={{ color: "#64748b", display: "inline-flex" }}>
                  {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </span>
                <div style={{ fontSize: "calc(13px + var(--app-text-bump))", fontWeight: 700, color: "#0f172a" }}>
                  {headerName}
                </div>
                {isObsolete && (
                  <span
                    style={{
                      fontSize: "calc(11px + var(--app-text-bump))",
                      fontStyle: "italic",
                      color: "#94a3b8",
                    }}
                  >
                    Définition obsolète
                  </span>
                )}
                <span
                  style={{
                    marginLeft: "auto",
                    fontSize: "calc(11px + var(--app-text-bump))",
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: 999,
                    background: "#eff6ff",
                    color: "#1d4ed8",
                    border: "1px solid #bfdbfe",
                  }}
                >
                  {list.length}
                </span>
              </div>

              {/* Section rows */}
              {isOpen && (
                <div style={{ padding: "4px 16px 12px" }}>
                  {list.map((row) => (
                    <div
                      key={row.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        padding: "10px 12px",
                        borderRadius: 9,
                        border: "1px solid #e2e8f0",
                        background: "#fff",
                        marginBottom: 6,
                      }}
                    >
                      <div
                        style={{
                          width: 140,
                          fontSize: "calc(12px + var(--app-text-bump))",
                          color: "#475569",
                          fontVariantNumeric: "tabular-nums",
                          flexShrink: 0,
                        }}
                      >
                        {formatDateTime(row.computed_at)}
                      </div>
                      <div
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: "calc(13px + var(--app-text-bump))",
                          fontWeight: 600,
                          color: "#0f172a",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {row.result_label || "—"}
                      </div>
                      <RiskPill risk_level={row.risk_level} risk_label={row.risk_label} />
                      {row.visit_id != null && <VisitChip />}
                      <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                        <button
                          onClick={() => setDetailRow(row)}
                          title="Voir les détails"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "6px 10px",
                            border: "1px solid #e2e8f0",
                            borderRadius: 7,
                            background: "#f8fafc",
                            color: "#475569",
                            fontSize: "calc(11.5px + var(--app-text-bump))",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          <Eye size={12} /> Détails
                        </button>
                        <button
                          onClick={() => onPrint?.(row)}
                          title="Imprimer"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "6px 10px",
                            border: "1px solid #bfdbfe",
                            borderRadius: 7,
                            background: "#eff6ff",
                            color: "#1d4ed8",
                            fontSize: "calc(11.5px + var(--app-text-bump))",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          <Printer size={12} /> Imprimer
                        </button>
                        <button
                          onClick={() => handleDelete(row)}
                          title="Supprimer"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            padding: "6px 8px",
                            border: "1px solid #fecaca",
                            borderRadius: 7,
                            background: "#fff",
                            color: "#dc2626",
                            cursor: "pointer",
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {detailRow && <DetailsModal row={detailRow} onClose={() => setDetailRow(null)} />}
    </div>
  );
}

export default ScoresHistory;
