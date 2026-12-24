import { words } from "./diff-repair.js";

/**
 * Trim leading and trailing whitespace from a [start, end] range inside `text`
 * so prefixes and suffixes preserve surrounding newlines and spacing verbatim.
 */
export function trimSelectionBounds(text, start, end) {
  const src = String(text || "");
  let s = Math.max(0, Math.min(src.length, start));
  let e = Math.max(s, Math.min(src.length, end));
  while (s < e && /\s/.test(src[s])) s++;
  while (e > s && /\s/.test(src[e - 1])) e--;
  return { start: s, end: e };
}

function countScoreContext(haystack, start, end, contextBefore = "", contextAfter = "") {
  let score = 0;
  const beforeNeed = String(contextBefore || "").trim().slice(-24).toLowerCase();
  const afterNeed = String(contextAfter || "").trim().slice(0, 24).toLowerCase();
  if (beforeNeed) {
    const actualBefore = haystack.slice(Math.max(0, start - 48), start).toLowerCase();
    if (actualBefore.endsWith(beforeNeed)) score += 6;
    else if (actualBefore.includes(beforeNeed.slice(-10))) score += 3;
  }
  if (afterNeed) {
    const actualAfter = haystack.slice(end, Math.min(haystack.length, end + 48)).toLowerCase();
    if (actualAfter.startsWith(afterNeed)) score += 6;
    else if (actualAfter.includes(afterNeed.slice(0, 10))) score += 3;
  }
  return score;
}

function pickBestCandidate(haystack, candidates, { hintStart = 0, contextBefore = "", contextAfter = "" } = {}) {
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];
  let best = candidates[0];
  let bestScore = -Infinity;
  for (const cand of candidates) {
    const ctx = countScoreContext(haystack, cand.start, cand.end, contextBefore, contextAfter);
    const dist = Math.abs(cand.start - hintStart);
    const prox = -dist / Math.max(100, haystack.length);
    const score = ctx + prox;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

/**
 * If a rendered selection starts right after a Markdown heading prefix (`## `)
 * or list marker (`- `, `1. `, `- [ ] `) and covers the rest of that line (or
 * spans multiple lines), include the marker so formatting keeps block semantics.
 */
export function expandMarkdownLinePrefix(haystack, start, end) {
  const src = String(haystack || "");
  let s = start;
  const e = end;
  const lineStart = src.lastIndexOf("\n", Math.max(0, s - 1)) + 1;
  const lead = src.slice(lineStart, s);
  const nextNl = src.indexOf("\n", e);
  const lineEnd = nextNl === -1 ? src.length : nextNl;
  const coversLineTail = !src.slice(e, lineEnd).trim();
  const multiLine = /\n/.test(src.slice(s, e));

  if (/^[ \t]{0,3}#{1,6}[ \t]+$/.test(lead) && coversLineTail) {
    s = lineStart;
  } else if (/^[ \t]*(?:[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+)$/.test(lead) && (multiLine || coversLineTail)) {
    s = lineStart;
  } else if (/^[ \t]*>[ \t]+$/.test(lead) && (multiLine || coversLineTail)) {
    s = lineStart;
  }
  return { start: s, end: e };
}

/**
 * Locate `needle` inside `haystack`. Tries exact substring first, then falls back
 * to normalized word-token sequence matching so rendered HTML selections map back
 * onto raw Markdown containing `**bold**`, `*italic*`, `` `code` ``, or links.
 */
export function findRangeInText(haystack, needle, options = {}) {
  const src = String(haystack || "");
  const query = String(needle || "").trim();
  if (!src || !query) return null;

  // 1. Exact substring candidates
  const exactCandidates = [];
  let idx = src.indexOf(query);
  while (idx !== -1) {
    exactCandidates.push({ start: idx, end: idx + query.length });
    idx = src.indexOf(query, idx + Math.max(1, query.length));
    if (exactCandidates.length > 40) break;
  }
  if (exactCandidates.length) {
    const picked = pickBestCandidate(src, exactCandidates, options);
    const trimmed = trimSelectionBounds(src, picked.start, picked.end);
    return { ...trimmed, text: src.slice(trimmed.start, trimmed.end), method: "exact" };
  }

  // 2. Normalized word-sequence match (bridges rendered DOM vs raw Markdown)
  const hayWords = words(src);
  const needleWords = words(query);
  if (!needleWords.length || needleWords.length > hayWords.length) return null;

  const tokenCandidates = [];
  const firstKey = needleWords[0].k;
  const maxStart = hayWords.length - needleWords.length;
  for (let i = 0; i <= maxStart; i++) {
    if (hayWords[i].k !== firstKey) continue;
    let ok = true;
    for (let j = 1; j < needleWords.length; j++) {
      if (hayWords[i + j].k !== needleWords[j].k) {
        ok = false;
        break;
      }
    }
    if (ok) {
      tokenCandidates.push({
        start: hayWords[i].s,
        end: hayWords[i + needleWords.length - 1].e
      });
      if (tokenCandidates.length > 40) break;
    }
  }
  if (!tokenCandidates.length) return null;

  const picked = pickBestCandidate(src, tokenCandidates, options);
  const expanded = expandMarkdownLinePrefix(src, picked.start, picked.end);
  const trimmed = trimSelectionBounds(src, expanded.start, expanded.end);
  if (trimmed.end <= trimmed.start) return null;
  return { ...trimmed, text: src.slice(trimmed.start, trimmed.end), method: "words" };
}

/**
 * Resolve an editor selection into a byte-exact splice scope over `fullBody`.
 * Returns `{ start, end, text, prefix, suffix, wordCount }` or `null`.
 * @param {{
 *   fullBody: string,
 *   selectedText: string,
 *   sourceStart?: number | null,
 *   sourceEnd?: number | null,
 *   blockStart?: number | null,
 *   blockRaw?: string | null,
 *   contextBefore?: string,
 *   contextAfter?: string
 * }} params
 */
export function resolveSelectionScope({
  fullBody,
  selectedText,
  sourceStart = null,
  sourceEnd = null,
  blockStart = null,
  blockRaw = null,
  contextBefore = "",
  contextAfter = ""
}) {
  const body = String(fullBody || "");
  if (!body.trim()) return null;

  let start = -1;
  let end = -1;

  // Exact textarea / offset path
  if (
    typeof sourceStart === "number" &&
    typeof sourceEnd === "number" &&
    sourceEnd > sourceStart &&
    sourceStart >= 0 &&
    sourceEnd <= body.length
  ) {
    const trimmed = trimSelectionBounds(body, sourceStart, sourceEnd);
    if (trimmed.end > trimmed.start) {
      start = trimmed.start;
      end = trimmed.end;
    }
  }

  // Scoped rendered block / section / mobile segment path
  if (start === -1 && typeof blockStart === "number" && blockRaw) {
    const localMatch = findRangeInText(blockRaw, selectedText, {
      hintStart: 0,
      contextBefore,
      contextAfter
    });
    if (localMatch) {
      const absStart = blockStart + localMatch.start;
      const absEnd = blockStart + localMatch.end;
      if (absStart >= 0 && absEnd <= body.length && body.slice(absStart, absEnd) === localMatch.text) {
        start = absStart;
        end = absEnd;
      }
    }
  }

  // Full-document fallback (handles cross-block selections or stale offsets)
  if (start === -1) {
    const fullMatch = findRangeInText(body, selectedText, {
      hintStart: typeof blockStart === "number" ? Math.max(0, blockStart) : 0,
      contextBefore,
      contextAfter
    });
    if (fullMatch) {
      start = fullMatch.start;
      end = fullMatch.end;
    }
  }

  if (start === -1 || end <= start) return null;
  const text = body.slice(start, end);
  const wordCount = words(text).length;
  if (!text.trim()) return null;

  return {
    start,
    end,
    text,
    prefix: body.slice(0, start),
    suffix: body.slice(end),
    wordCount: wordCount || 1
  };
}

export function applySelectionReplacement(scope, replacement) {
  if (!scope) return String(replacement || "");
  return `${scope.prefix}${replacement}${scope.suffix}`;
}

export function formatSelectionSummaryLabel(wordCount) {
  const n = Math.max(1, Number(wordCount) || 1);
  return `${n} word${n === 1 ? "" : "s"}`;
}
