export {
  COLOR_SCHEMES,
  DEFAULT_APPEARANCE,
  DEFAULT_NOTIFICATION_PREFS,
  DENSITIES,
  EDITOR_FONTS,
  FONT_SIZES,
  MEASURES,
  MOTION_MODES,
  PALETTES,
  PALETTE_META_COLORS,
  PALETTE_SWATCHES,
  PREVIEW_FONTS,
  TRANSPARENCY_MODES,
  TOAST_DURATIONS,
  TOAST_POSITIONS,
  formatRelativeTime,
  getMetaColorScheme,
  getNextColorSchemeToggle,
  getThemeBgColor,
  getToastDurationMs,
  normalizeAppearance,
  normalizeNotificationPrefs,
  resolveColorScheme
} from "../../shared/js/preferences.js";

function isSlashOnlyLine(line) {
  return /^\s*(?:(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+))?\/[a-z0-9_-]*\s*$/i.test(line || "");
}

function isTableSeparatorLine(line) {
  const t = (line || "").trim();
  return t.includes("|") && /^\|?[\s:|-]+\|?$/.test(t) && /-/.test(t);
}

function stripMarkdownForCounting(text) {
  const lines = (text || "").split("\n");
  let inFence = false;
  let inMermaid = false;
  const out = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) {
      if (!inFence) {
        inFence = true;
        inMermaid = /^```\s*mermaid\b/i.test(trimmed);
      } else {
        inFence = false;
        inMermaid = false;
      }
      continue;
    }
    if (inMermaid) continue;
    if (isSlashOnlyLine(trimmed) || isTableSeparatorLine(trimmed)) continue;
    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) continue;

    let line = rawLine;
    if (!inFence) {
      line = line
        .replace(/^\s*#{1,6}\s+/, "")
        .replace(/^\s*>\s?/, "")
        .replace(/^\s*[-*+]\s+\[[ xX]\]\s*/, "")
        .replace(/^\s*[-*+]\s+/, "")
        .replace(/^\s*\d+[.)]\s+/, "")
        .replace(/\|/g, " ");
    }
    // Remove pure symbol tokens like standalone punctuation/separators while keeping words/numbers
    const cleaned = line
      .replace(/[*_`~=]/g, "")
      .trim();
    if (cleaned) out.push(cleaned);
  }
  return out.join(" ");
}

export function computeNoteStats(body) {
  const text = body || "";
  const trimmed = text.trim();
  if (!trimmed) {
    return { words: 0, chars: 0, lines: 0, readingMinutes: 0, label: "0 words" };
  }
  const prose = stripMarkdownForCounting(text);
  const wordMatches = prose.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu);
  const wordCount = wordMatches ? wordMatches.length : 0;
  const charCount = text.length;
  const lines = text.split("\n").length;
  const readingMinutes = wordCount > 0 ? Math.max(1, Math.ceil(wordCount / 220)) : 0;
  return {
    words: wordCount,
    chars: charCount,
    lines,
    readingMinutes,
    label: wordCount > 0
      ? `${wordCount} word${wordCount === 1 ? "" : "s"} · ${readingMinutes} min read`
      : "0 words"
  };
}

export function deriveSnippet(body, maxLen = 78) {
  const rawLines = (body || "").split("\n").map(l => l.trim()).filter(Boolean);
  if (!rawLines.length) return "Empty body";

  const meaningful = [];
  let inFence = false;
  for (const line of rawLines) {
    if (/^```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (isSlashOnlyLine(line) || isTableSeparatorLine(line) || /^---+$/.test(line)) continue;
    let cleaned = line
      .replace(/^#{1,6}\s+/, "")
      .replace(/^>\s*/, "")
      .replace(/^[-*+]\s+\[[ xX]\]\s+/, "")
      .replace(/^[-*+]\s+/, "")
      .replace(/^\d+[.)]\s+/, "");
    if (cleaned.includes("|")) {
      cleaned = cleaned.split("|").map(c => c.trim()).filter(Boolean).join(" · ");
    }
    cleaned = cleaned.replace(/[*_`~=]+/g, "").trim();
    if (cleaned) meaningful.push(cleaned);
  }

  if (meaningful.length <= 1) return "Empty body";
  const rest = meaningful[1];
  return rest.length > maxLen ? `${rest.slice(0, maxLen - 1)}…` : rest;
}
