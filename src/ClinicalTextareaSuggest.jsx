import React, { useMemo, useRef, useState } from "react";
import { Check, Pencil, X } from "lucide-react";
import { filterDiseaseSuggestions } from "./clinicalDiseaseSuggestions.js";

function getCaretWord(text, caret) {
  const before = String(text || "").slice(0, caret);
  const match = before.match(/(?:^|[,;\n\r\t])([^\s,;\n\r\t]*)$/);
  const word = match ? match[1] : "";
  const start = match ? before.length - word.length : caret;
  return { word, start, end: caret };
}

function normalizeSearch(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function splitChipItems(value) {
  return String(value || "")
    .split(/[,;\n\r]+/)
    .map((item) => item.trim().replace(/\s+/g, " "))
    .filter(Boolean);
}

function serializeChipItems(items) {
  return items.map((item) => String(item || "").trim()).filter(Boolean).join(", ");
}

function normalizeChip(text) {
  return normalizeSearch(text).replace(/\s+/g, " ").trim();
}

function ghostSuffixForWord(word, label) {
  if (!word || word.length < 2 || !label) return "";
  const w = normalizeSearch(word);
  const full = normalizeSearch(label);
  if (!full.startsWith(w) || full === w) return "";
  return label.slice(word.length);
}

export default function ClinicalTextareaSuggest({
  value,
  onChange,
  placeholder,
  style = {},
  rows,
  minHeight,
  accent = "#2563eb",
  disabled = false,
  chipMode = false,
}) {
  const textareaRef = useRef(null);
  const chipInputRef = useRef(null);
  const chipEditInputRef = useRef(null);
  const skipChipEditBlurRef = useRef(false);
  const [caret, setCaret] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [draft, setDraft] = useState("");
  const [editingChipIndex, setEditingChipIndex] = useState(null);
  const [editingChipDraft, setEditingChipDraft] = useState("");

  const text = value || "";
  const { word, start, end } = getCaretWord(text, caret);
  const atWordEnd = end === start + word.length;
  const chipItems = useMemo(() => splitChipItems(text), [text]);

  const best = useMemo(() => {
    if (chipMode) {
      const q = draft.trim();
      if (q.length < 2) return null;
      const list = filterDiseaseSuggestions(q, 1);
      return list[0] || null;
    }
    if (word.length < 2 || !atWordEnd) return null;
    const list = filterDiseaseSuggestions(word, 1);
    return list[0] || null;
  }, [chipMode, draft, word, atWordEnd]);

  const ghostSuffix = !chipMode && best ? ghostSuffixForWord(word, best.label) : "";
  const showGhost = !!ghostSuffix && !disabled && !chipMode;

  function syncCaret() {
    const ta = textareaRef.current;
    if (!ta) return;
    setCaret(ta.selectionStart);
    setScrollTop(ta.scrollTop);
  }

  function applyCompletion() {
    if (!showGhost || !best) return;
    const ta = textareaRef.current;
    if (!ta) return;
    const { start: wordStart, end: wordEnd } = getCaretWord(text, ta.selectionStart);
    const beforeChar = wordStart > 0 ? text[wordStart - 1] : "";
    const prefixSep = wordStart > 0 && !/[,;\n]/.test(beforeChar) ? ", " : "";
    const completed = `${prefixSep}${best.label}`;
    const nextText = `${text.slice(0, wordStart)}${completed}${text.slice(wordEnd)}`;
    const newCaret = wordStart + completed.length;
    onChange?.(nextText);
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(newCaret, newCaret);
      setCaret(newCaret);
    });
  }

  function handleChange(e) {
    onChange?.(e.target.value);
    setCaret(e.target.selectionStart);
    setScrollTop(e.target.scrollTop);
  }

  function handleKeyDown(e) {
    if (showGhost && e.key === "Tab") {
      e.preventDefault();
      applyCompletion();
    }
  }

  const pad = style.padding || "10px 12px";
  const fontSize = style.fontSize || 12.5;
  const lineHeight = style.lineHeight || 1.6;
  const fontFamily = style.fontFamily || "inherit";

  function commitChip(rawLabel) {
    const label = String(rawLabel || "").trim().replace(/\s+/g, " ");
    if (!label) return;
    const existing = new Set(chipItems.map(normalizeChip));
    const nextItems = existing.has(normalizeChip(label)) ? chipItems : [...chipItems, label];
    onChange?.(serializeChipItems(nextItems));
    setDraft("");
    requestAnimationFrame(() => chipInputRef.current?.focus());
  }

  function removeChip(index) {
    const nextItems = chipItems.filter((_, i) => i !== index);
    onChange?.(serializeChipItems(nextItems));
    if (editingChipIndex === index) {
      setEditingChipIndex(null);
      setEditingChipDraft("");
    }
    requestAnimationFrame(() => chipInputRef.current?.focus());
  }

  function beginEditChip(index) {
    if (disabled) return;
    skipChipEditBlurRef.current = false;
    setEditingChipIndex(index);
    setEditingChipDraft(chipItems[index] || "");
    requestAnimationFrame(() => {
      chipEditInputRef.current?.focus();
      chipEditInputRef.current?.select();
    });
  }

  function cancelEditChip(refocus = true, skipBlur = true) {
    if (skipBlur) {
      skipChipEditBlurRef.current = true;
    }
    setEditingChipIndex(null);
    setEditingChipDraft("");
    if (refocus) {
      requestAnimationFrame(() => chipInputRef.current?.focus());
    }
  }

  function saveEditedChip(index, refocus = true, skipBlur = true) {
    if (skipBlur) {
      skipChipEditBlurRef.current = true;
    }
    const label = String(editingChipDraft || "").trim().replace(/\s+/g, " ");
    if (!label || index < 0 || index >= chipItems.length) {
      cancelEditChip(refocus, skipBlur);
      return;
    }
    const editedKey = normalizeChip(label);
    const before = chipItems.slice(0, index).filter((item) => normalizeChip(item) !== editedKey);
    const after = chipItems.slice(index + 1).filter((item) => normalizeChip(item) !== editedKey);
    onChange?.(serializeChipItems([...before, label, ...after]));
    setEditingChipIndex(null);
    setEditingChipDraft("");
    if (refocus) {
      requestAnimationFrame(() => chipInputRef.current?.focus());
    }
  }

  function handleChipEditKeyDown(e, index) {
    if (e.key === "Enter") {
      e.preventDefault();
      saveEditedChip(index);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      cancelEditChip();
    }
  }

  function commitDraft(preferSuggestion = true) {
    const raw = draft.trim();
    if (!raw && !best) return;
    commitChip(preferSuggestion && best ? best.label : raw);
  }

  function handleChipKeyDown(e) {
    if (disabled) return;
    if (e.key === "Tab" && best) {
      e.preventDefault();
      commitDraft(true);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      commitDraft(!!best);
      return;
    }
    if ((e.key === "," || e.key === ";") && draft.trim()) {
      e.preventDefault();
      commitDraft(false);
      return;
    }
    if (e.key === "Backspace" && !draft && chipItems.length > 0) {
      e.preventDefault();
      removeChip(chipItems.length - 1);
    }
  }

  if (chipMode) {
    const suggestionExists = best && chipItems.some((item) => normalizeChip(item) === normalizeChip(best.label));
    const chipGhostSuffix = best ? ghostSuffixForWord(draft.trim(), best.label) : "";
    const showChipGhost = !!chipGhostSuffix && !!best && !suggestionExists && !disabled;

    return (
      <div
        style={{
          width: "100%",
          minHeight: minHeight || style.minHeight || 80,
          height: style.height,
          flex: style.flex,
          display: "flex",
          flexDirection: "column",
          gap: 6,
          padding: style.padding || 8,
          border: style.border ?? "1px solid #cbd5e1",
          borderRadius: style.borderRadius ?? 8,
          background: style.background || "#fff",
          boxSizing: "border-box",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            alignContent: "flex-start",
            alignItems: "flex-start",
            flexWrap: "wrap",
            gap: 6,
            overflow: "auto",
          }}
        >
          {chipItems.map((item, index) => (
            <span
              key={`${item}-${index}`}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                maxWidth: "100%",
                minHeight: 28,
                padding: editingChipIndex === index ? "2px 4px 2px 8px" : "4px 6px 4px 8px",
                borderRadius: 999,
                background: `${accent}14`,
                border: `1px solid ${accent}35`,
                color: "#0f172a",
                fontFamily,
                fontSize,
                fontWeight: 700,
                lineHeight: 1.2,
              }}
            >
              {editingChipIndex === index ? (
                <>
                  <input
                    ref={chipEditInputRef}
                    value={editingChipDraft}
                    disabled={disabled}
                    onChange={(e) => setEditingChipDraft(e.target.value)}
                    onKeyDown={(e) => handleChipEditKeyDown(e, index)}
                    onBlur={() => {
                      if (skipChipEditBlurRef.current) {
                        skipChipEditBlurRef.current = false;
                        return;
                      }
                      saveEditedChip(index, false, false);
                    }}
                    style={{
                      width: Math.max(72, Math.min(220, editingChipDraft.length * 8 + 28)),
                      maxWidth: "min(220px, 100%)",
                      minWidth: 72,
                      border: "none",
                      outline: "none",
                      background: "transparent",
                      color: "#0f172a",
                      fontFamily,
                      fontSize,
                      fontWeight: 700,
                      lineHeight: 1.2,
                      padding: "2px 0",
                    }}
                  />
                  <button
                    type="button"
                    aria-label={`Valider la modification de ${item}`}
                    title={`Valider la modification de ${item}`}
                    disabled={disabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => saveEditedChip(index)}
                    style={{
                      width: 18,
                      height: 18,
                      flex: "0 0 auto",
                      display: "inline-grid",
                      placeItems: "center",
                      borderRadius: 999,
                      border: "none",
                      background: "#ffffff",
                      color: "#059669",
                      cursor: disabled ? "not-allowed" : "pointer",
                    }}
                  >
                    <Check size={12} strokeWidth={3} aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={`Annuler la modification de ${item}`}
                    title={`Annuler la modification de ${item}`}
                    disabled={disabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={cancelEditChip}
                    style={{
                      width: 18,
                      height: 18,
                      flex: "0 0 auto",
                      display: "inline-grid",
                      placeItems: "center",
                      borderRadius: 999,
                      border: "none",
                      background: "#ffffff",
                      color: "#64748b",
                      cursor: disabled ? "not-allowed" : "pointer",
                    }}
                  >
                    <X size={12} strokeWidth={3} aria-hidden />
                  </button>
                </>
              ) : (
                <>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{item}</span>
                  <button
                    type="button"
                    aria-label={`Modifier ${item}`}
                    title={`Modifier ${item}`}
                    disabled={disabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => beginEditChip(index)}
                    style={{
                      width: 16,
                      height: 16,
                      flex: "0 0 auto",
                      display: "inline-grid",
                      placeItems: "center",
                      borderRadius: 999,
                      border: "none",
                      background: "#ffffff",
                      color: accent,
                      cursor: disabled ? "not-allowed" : "pointer",
                    }}
                  >
                    <Pencil size={10} strokeWidth={2.8} aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={`Retirer ${item}`}
                    title={`Retirer ${item}`}
                    disabled={disabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => removeChip(index)}
                    style={{
                      width: 16,
                      height: 16,
                      flex: "0 0 auto",
                      display: "inline-grid",
                      placeItems: "center",
                      borderRadius: 999,
                      border: "none",
                      background: "#ffffff",
                      color: accent,
                      cursor: disabled ? "not-allowed" : "pointer",
                    }}
                  >
                    <X size={11} strokeWidth={3} aria-hidden />
                  </button>
                </>
              )}
            </span>
          ))}
          <div
            style={{
              flex: "1 1 150px",
              minWidth: 120,
              position: "relative",
              fontFamily,
              fontSize,
              lineHeight,
            }}
          >
            <div
              aria-hidden
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                color: "transparent",
                fontFamily,
                fontSize,
                lineHeight,
                padding: "4px 2px",
                whiteSpace: "pre",
                overflow: "hidden",
              }}
            >
              <span>{draft}</span>
              {showChipGhost && (
                <span style={{ color: "#94a3b8", opacity: 0.9 }}>{chipGhostSuffix}</span>
              )}
            </div>
            <input
              ref={chipInputRef}
              value={draft}
              disabled={disabled}
              placeholder={chipItems.length ? "" : placeholder}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleChipKeyDown}
              onBlur={() => {
                if (draft.trim()) commitDraft(false);
              }}
              style={{
                position: "relative",
                zIndex: 1,
                width: "100%",
                border: "none",
                outline: "none",
                background: "transparent",
                color: "#0f172a",
                fontFamily,
                fontSize,
                lineHeight,
                padding: "4px 2px",
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  const sharedText = {
    fontFamily,
    fontSize,
    lineHeight,
    padding: pad,
    whiteSpace: "pre-wrap",
    wordWrap: "break-word",
    wordBreak: "break-word",
    boxSizing: "border-box",
    width: "100%",
    margin: 0,
    color: "transparent",
  };

  const textareaStyle = {
    ...style,
    width: "100%",
    resize: style.resize || "none",
    outline: "none",
    fontFamily,
    lineHeight,
    border: style.border ?? "none",
    color: "#0f172a",
    fontSize,
    padding: pad,
    minHeight: minHeight || style.minHeight || 80,
    position: "relative",
    zIndex: 1,
    display: "block",
    background: "transparent",
  };

  return (
    <div
      style={{
        position: "relative",
        flex: 1,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        background: style.background || "#fff",
        overflow: "hidden",
      }}
    >
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          pointerEvents: "none",
          zIndex: 0,
        }}
      >
        <div
          style={{
            ...sharedText,
            transform: `translateY(-${scrollTop}px)`,
            minHeight: minHeight || 80,
          }}
        >
          {text.slice(0, start)}
          <span style={{ color: "transparent" }}>{word}</span>
          {showGhost && (
            <span style={{ color: "#94a3b8", opacity: 0.85 }}>{ghostSuffix}</span>
          )}
        </div>
      </div>
      <textarea
        ref={textareaRef}
        value={text}
        disabled={disabled}
        rows={rows}
        placeholder={placeholder}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onScroll={(e) => setScrollTop(e.target.scrollTop)}
        onClick={syncCaret}
        onKeyUp={syncCaret}
        onSelect={syncCaret}
        onFocus={(e) => {
          e.target.style.boxShadow = `inset 0 0 0 1px ${accent}`;
          syncCaret();
        }}
        onBlur={(e) => {
          e.target.style.boxShadow = style.boxShadow || "none";
        }}
        style={textareaStyle}
        spellCheck
      />
    </div>
  );
}
