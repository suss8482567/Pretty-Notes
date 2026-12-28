import { words } from "./repair.ts";

export interface TextRange {
  start: number;
  end: number;
}

export interface FoundRange extends TextRange {
  text: string;
  method: "exact" | "words";
}

export interface SelectionScope extends TextRange {
  text: string;
  prefix: string;
  suffix: string;
  wordCount: number;
}

export function trimSelectionBounds(text: string, start: number, end: number): TextRange {
  const src = String(text || "");
  let s = Math.max(0, Math.min(src.length, start));
  let e = Math.max(s, Math.min(src.length, end));
  while (s < e && /\s/.test(src[s])) s++;
  while (e > s && /\s/.test(src[e - 1])) e--;
  return { start: s, end: e };
}

function countScoreContext(
  haystack: string,
  start: number,
  end: number,
  contextBefore = "",
  contextAfter = ""
): number {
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

function pickBestCandidate(
  haystack: string,
  candidates: readonly TextRange[],
  {
    hintStart = 0,
    contextBefore = "",
    contextAfter = ""
  }: { hintStart?: number; contextBefore?: string; contextAfter?: string } = {}
): TextRange | null {
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];
  let best = candidates[0];
  let bestScore = -Infinity;
  for (const cand of candidates) {
    const ctx = countScoreContext(haystack, cand.start, cand.end, contextBefore, contextAfter);
    const prox = -Math.abs(cand.start - hintStart) / Math.max(100, haystack.length);
    const score = ctx + prox;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

export function expandMarkdownLinePrefix(haystack: string, start: number, end: number): TextRange {
  const src = String(haystack || "");
  let s = start;
  const e = end;
  const lineStart = src.lastIndexOf("\n", Math.max(0, s - 1)) + 1;
  const lead = src.slice(lineStart, s);
  const nextNl = src.indexOf("\n", e);
  const lineEnd = nextNl === -1 ? src.length : nextNl;
  const coversLineTail = !src.slice(e, lineEnd).trim();
  const multiLine = /\n/.test(src.slice(s, e));

  if (/^[ \t]{0,3}#{1,6}[ \t]+$/.test(lead) && coversLineTail) s = lineStart;
  else if (
    /^[ \t]*(?:[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+)$/.test(lead) &&
    (multiLine || coversLineTail)
  ) {
    s = lineStart;
  } else if (/^[ \t]*>[ \t]+$/.test(lead) && (multiLine || coversLineTail)) {
    s = lineStart;
  }
  return { start: s, end: e };
}

export function findRangeInText(
  haystack: string,
  needle: string,
  options: { hintStart?: number; contextBefore?: string; contextAfter?: string } = {}
): FoundRange | null {
  const src = String(haystack || "");
  const query = String(needle || "").trim();
  if (!src || !query) return null;

  const exactCandidates: TextRange[] = [];
  let idx = src.indexOf(query);
  while (idx !== -1) {
    exactCandidates.push({ start: idx, end: idx + query.length });
    idx = src.indexOf(query, idx + Math.max(1, query.length));
    if (exactCandidates.length > 40) break;
  }
  if (exactCandidates.length) {
    const picked = pickBestCandidate(src, exactCandidates, options)!;
    const trimmed = trimSelectionBounds(src, picked.start, picked.end);
    return { ...trimmed, text: src.slice(trimmed.start, trimmed.end), method: "exact" };
  }

  const hayWords = words(src);
  const needleWords = words(query);
  if (!needleWords.length || needleWords.length > hayWords.length) return null;

  const tokenCandidates: TextRange[] = [];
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

  const picked = pickBestCandidate(src, tokenCandidates, options)!;
  const expanded = expandMarkdownLinePrefix(src, picked.start, picked.end);
  const trimmed = trimSelectionBounds(src, expanded.start, expanded.end);
  if (trimmed.end <= trimmed.start) return null;
  return { ...trimmed, text: src.slice(trimmed.start, trimmed.end), method: "words" };
}

export function resolveSelectionScope({
  fullBody,
  selectedText,
  sourceStart = null,
  sourceEnd = null,
  blockStart = null,
  blockRaw = null,
  contextBefore = "",
  contextAfter = ""
}: {
  fullBody: string;
  selectedText: string;
  sourceStart?: number | null;
  sourceEnd?: number | null;
  blockStart?: number | null;
  blockRaw?: string | null;
  contextBefore?: string;
  contextAfter?: string;
}): SelectionScope | null {
  const body = String(fullBody || "");
  if (!body.trim()) return null;

  let start = -1;
  let end = -1;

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

  if (start === -1 && typeof blockStart === "number" && blockRaw) {
    const localMatch = findRangeInText(blockRaw, selectedText, {
      hintStart: 0,
      contextBefore,
      contextAfter
    });
    if (localMatch) {
      const absStart = blockStart + localMatch.start;
      const absEnd = blockStart + localMatch.end;
      if (
        absStart >= 0 &&
        absEnd <= body.length &&
        body.slice(absStart, absEnd) === localMatch.text
      ) {
        start = absStart;
        end = absEnd;
      }
    }
  }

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
  if (!text.trim()) return null;

  return {
    start,
    end,
    text,
    prefix: body.slice(0, start),
    suffix: body.slice(end),
    wordCount: words(text).length || 1
  };
}

export function applySelectionReplacement(
  scope: SelectionScope | null | undefined,
  replacement: string
): string {
  if (!scope) return String(replacement || "");
  return `${scope.prefix}${replacement}${scope.suffix}`;
}

export function formatSelectionSummaryLabel(wordCount: number): string {
  const n = Math.max(1, Number(wordCount) || 1);
  return `${n} word${n === 1 ? "" : "s"}`;
}

export function reverifySelectionScope(
  fullBody: string,
  candidate: SelectionScope | null | undefined
): SelectionScope | null {
  const body = String(fullBody || "");
  if (!candidate || !candidate.text?.trim() || !body.trim()) return null;

  if (
    candidate.start >= 0 &&
    candidate.end > candidate.start &&
    candidate.end <= body.length &&
    body.slice(candidate.start, candidate.end) === candidate.text
  ) {
    return {
      start: candidate.start,
      end: candidate.end,
      text: candidate.text,
      prefix: body.slice(0, candidate.start),
      suffix: body.slice(candidate.end),
      wordCount: candidate.wordCount || words(candidate.text).length || 1
    };
  }

  return resolveSelectionScope({
    fullBody: body,
    selectedText: candidate.text,
    blockStart: candidate.start,
    contextBefore: candidate.prefix.slice(-48),
    contextAfter: candidate.suffix.slice(0, 48)
  });
}
