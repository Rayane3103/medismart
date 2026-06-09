import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Calculator,
  Heart,
  Search,
  Stethoscope,
} from "lucide-react";
import { CATALOG } from "./catalog.js";

const ICONS = {
  cha2ds2_va: Heart,
  nyha: Heart,
  killip: Activity,
  grace: Activity,
  timi_stemi_nstemi: Activity,
  euroscore_ii: Stethoscope,
  score2: AlertTriangle,
  score2_op: AlertTriangle,
  score2_diabetes: AlertTriangle,
  stop_bang: AlertTriangle,
  dapt_score: Heart,
  precise_dapt: Heart,
  nihss: Activity,
  abcd2: Activity,
  rcri: Stethoscope,
};

const CATEGORY_ICONS = [
  ["Insuffisance cardiaque", Heart],
  ["Thrombo-embolie", Heart],
  ["Syndromes coronaires", Activity],
  ["Embolie pulmonaire", Activity],
  ["Chirurgie", Stethoscope],
  ["Syncope", Activity],
  ["Respiratoire", AlertTriangle],
  ["Risque cardiovasculaire", AlertTriangle],
];

const SUBTITLES = {
  cha2ds2_va: "FA - risque thrombo-embolique",
  nyha: "Classification fonctionnelle IC",
  killip: "SCA - insuffisance cardiaque",
  grace: "ACS - mortalite hospitaliere",
  timi_stemi_nstemi: "STEMI / NSTEMI",
  score2: "Risque CV a 10 ans (40-69 ans)",
  score2_op: "Risque CV a 10 ans (>= 70 ans)",
  score2_diabetes: "Risque CV chez patient diabetique",
  stop_bang: "Depistage apnee du sommeil",
  duke_score: "Score tapis roulant",
  prevent_2024: "Risque cardiovasculaire AHA 2024",
  dutch_lipid_clinic_network: "Hypercholesterolemie familiale",
  canadian_syncope_risk: "Syncope - evenements graves",
  pesi: "Embolie pulmonaire",
  spesi: "Embolie pulmonaire simplifie",
  wells_score: "Probabilite embolie pulmonaire",
  geneva_score: "Probabilite embolie pulmonaire",
  wells_tvp: "Probabilite TVP",
  villalta_score: "Syndrome post-thrombotique",
  euroscore_ii: "Mortalite chirurgie cardiaque",
  precise_dapt: "Risque hemorragique sous DAPT",
  dapt_score: "Benefice DAPT prolongee",
  nihss: "Deficit neurologique AVC",
  abcd2: "AIT - risque AVC precoce",
  rcri: "Risque cardiaque perioperatoire",
  ccs_angina_grade: "Classe fonctionnelle angor",
};

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function iconFor(definition) {
  if (ICONS[definition.score_code]) return ICONS[definition.score_code];
  const category = String(definition.category || "");
  const match = CATEGORY_ICONS.find(([needle]) => category.includes(needle));
  return match ? match[1] : Calculator;
}

function ScoresCatalog({ selectedCode, onSelect }) {
  const [query, setQuery] = useState("");

  const sections = useMemo(() => {
    const needle = normalize(query.trim());
    const definitions = Object.values(CATALOG);

    const filtered = needle
      ? definitions.filter((definition) => {
          const subtitle = SUBTITLES[definition.score_code] || "";
          const haystack = normalize(
            [
              definition.display_name,
              definition.score_code,
              definition.category,
              definition.citation,
              subtitle,
            ].join(" "),
          );
          return haystack.includes(needle);
        })
      : definitions;

    const grouped = new Map();
    for (const definition of filtered) {
      const category = definition.category || "Autres";
      if (!grouped.has(category)) grouped.set(category, []);
      grouped.get(category).push(definition);
    }

    return Array.from(grouped.entries()).map(([category, items]) => ({
      category,
      items,
    }));
  }, [query]);

  const visibleCount = sections.reduce((sum, section) => sum + section.items.length, 0);
  const totalCount = Object.keys(CATALOG).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 2,
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "9px 12px",
          border: "1.5px solid #bfdbfe",
          borderRadius: 10,
          background: "#eff6ff",
        }}
      >
        <Search size={14} style={{ color: "#2563eb", flexShrink: 0 }} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Rechercher un score..."
          aria-label="Rechercher un score"
          style={{
            flex: 1,
            minWidth: 0,
            border: "none",
            outline: "none",
            background: "transparent",
            fontSize: "calc(13px + var(--app-text-bump))",
            fontFamily: "inherit",
            color: "#0f172a",
          }}
        />
        <span
          style={{
            flexShrink: 0,
            color: "#1d4ed8",
            fontSize: "calc(11px + var(--app-text-bump))",
            fontWeight: 700,
            whiteSpace: "nowrap",
          }}
        >
          {visibleCount}/{totalCount}
        </span>
      </div>

      {sections.length === 0 && (
        <div
          style={{
            padding: "12px 14px",
            border: "1px dashed #e2e8f0",
            borderRadius: 10,
            background: "#f8fafc",
            color: "#64748b",
            fontSize: "calc(12.5px + var(--app-text-bump))",
            textAlign: "center",
          }}
        >
          Aucun score ne correspond a "{query}".
        </div>
      )}

      {sections.map(({ category, items }) => (
        <div key={category} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div
            style={{
              fontSize: "calc(11px + var(--app-text-bump))",
              fontWeight: 700,
              color: "#64748b",
              textTransform: "uppercase",
              letterSpacing: ".5px",
              padding: "0 2px",
            }}
          >
            {category}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {items.map((definition) => {
              const Icon = iconFor(definition);
              const isSelected = selectedCode === definition.score_code;
              const subtitle = SUBTITLES[definition.score_code] || null;

              return (
                <button
                  key={definition.score_code}
                  type="button"
                  onClick={() => onSelect && onSelect(definition)}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 10,
                    padding: 12,
                    border: "1px solid #e2e8f0",
                    borderLeft: isSelected ? "3px solid #2563eb" : "1px solid #e2e8f0",
                    borderRadius: 10,
                    background: isSelected ? "#eff6ff" : "#fff",
                    cursor: "pointer",
                    textAlign: "left",
                    fontFamily: "inherit",
                    transition: "background .15s, border-color .15s",
                  }}
                  onMouseEnter={(event) => {
                    if (!isSelected) event.currentTarget.style.background = "#f8fafc";
                  }}
                  onMouseLeave={(event) => {
                    if (!isSelected) event.currentTarget.style.background = "#fff";
                  }}
                >
                  <Icon
                    size={18}
                    style={{
                      color: isSelected ? "#1d4ed8" : "#2563eb",
                      flexShrink: 0,
                      marginTop: 2,
                    }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "calc(14px + var(--app-text-bump))",
                        fontWeight: 700,
                        color: isSelected ? "#1d4ed8" : "#0f172a",
                        lineHeight: 1.2,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {definition.display_name}
                    </div>
                    {subtitle && (
                      <div
                        style={{
                          fontSize: "calc(11.5px + var(--app-text-bump))",
                          color: "#64748b",
                          marginTop: 3,
                          lineHeight: 1.35,
                        }}
                      >
                        {subtitle}
                      </div>
                    )}
                  </div>
                  {definition.citation && (
                    <span
                      style={{
                        alignSelf: "flex-start",
                        padding: "2px 8px",
                        borderRadius: 999,
                        background: "#dbeafe",
                        color: "#1e40af",
                        fontSize: "calc(10.5px + var(--app-text-bump))",
                        fontWeight: 700,
                        letterSpacing: ".2px",
                        whiteSpace: "nowrap",
                        maxWidth: 116,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                      title={definition.citation}
                    >
                      {definition.citation}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export default ScoresCatalog;
