import React from "react";

// Color tokens by risk_level (from the design's "Color tokens" section).
// `bg` is the panel background; `fg` is the foreground text/pill color.
// The risk pill inverts these to produce a clean contrast badge.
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
      // Defensive fallback — should never be reached because the parent
      // bails out (returns null) when risk_level is missing.
      return { bg: "#f1f5f9", fg: "#334155" };
  }
}

function ScoreResultBadge({ result, citation }) {
  // result: { result_value, result_label, risk_level, risk_label } | null
  // citation: string (e.g. "ESC 2020")
  if (!result || result.result_value == null || !result.risk_level) return null;

  const { bg, fg } = riskTokens(result.risk_level);

  return (
    <div
      style={{
        padding: 16,
        borderRadius: 12,
        background: bg,
        color: fg,
        textAlign: "center",
        marginTop: 12,
      }}
    >
      <div style={{ fontSize: "calc(28px + var(--app-text-bump))", fontWeight: 800, lineHeight: 1.1, marginBottom: 6 }}>
        {result.result_label}
      </div>
      {result.risk_label && (
        <div
          style={{
            display: "inline-block",
            padding: "4px 10px",
            borderRadius: 999,
            background: fg,
            color: bg,
            fontSize: "calc(12px + var(--app-text-bump))",
            fontWeight: 700,
            letterSpacing: ".3px",
          }}
        >
          {result.risk_label}
        </div>
      )}
      {citation && (
        <div style={{ fontSize: "calc(12px + var(--app-text-bump))", fontStyle: "italic", opacity: 0.7, marginTop: 8 }}>
          Source : {citation}
        </div>
      )}
    </div>
  );
}

export default ScoreResultBadge;
