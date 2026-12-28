export { escapeHtml } from "../data/html.ts";

export type ReviewMode = "pretty" | "polish" | "template";
export type DiffChoice = "orig" | "model";

export interface WordToken {
  k: string;
  t: string;
  s: number;
  e: number;
}

export interface DiffFlag {
  runIdx: number;
  flagIdx: number;
  was: string;
  now: string;
  type: "removed" | "added" | "changed";
  choice: DiffChoice;
  origCtx: string;
  modCtx: string;
}

export interface DiffPart {
  t: string;
  k?: "del" | "mod" | "fix";
}

export interface DiffRun {
  orig: string;
  out: string;
  choices?: Record<number, DiffChoice>;
  defaultChoice?: DiffChoice;
  useModelDraft?: boolean;
}

export interface RepairResult {
  parts: DiffPart[];
  flags: DiffFlag[];
  cases: number;
  fallback: boolean;
  fallbackOverridden?: boolean;
  hasModelDraft?: boolean;
  restructured?: boolean;
  runIdx: number;
}

export const mask = (s: string): string =>
  s
    .replace(/^([ \t]*```)([\w+#.-]+)/gm, (_, a: string, b: string) => a + " ".repeat(b.length))
    .replace(
      /^([ \t]*(?:[-*+]|\d+\.)[ \t]+\[)([xX])(\](?:[ \t]|$))/gm,
      (_, a: string, _x: string, c: string) => `${a} ${c}`
    )
    .replace(
      /<\/?(?:u|b|strong|i|em|s|del|mark|p|div|h[1-6]|blockquote|hr|br)(?:\s+(?:align="(?:left|center|right)"|data-indent="\d+"))*\s*\/?>/gi,
      tag => " ".repeat(tag.length)
    );

export const stripAccentsQuotes = (s: string): string => s.normalize("NFD").replace(/\p{M}|['’]/gu, "");

export const words = (s: string): WordToken[] =>
  [...mask(s).matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)].map(m => ({
    k: stripAccentsQuotes(m[0]).toLowerCase(),
    t: m[0],
    s: m.index ?? 0,
    e: (m.index ?? 0) + m[0].length
  }));

export function countBagMatches(a: readonly WordToken[], b: readonly WordToken[]): number {
  const counts = new Map<string, number>();
  for (const w of a) counts.set(w.k, (counts.get(w.k) || 0) + 1);
  let matched = 0;
  for (const w of b) {
    const c = counts.get(w.k) || 0;
    if (c > 0) {
      matched++;
      counts.set(w.k, c - 1);
    }
  }
  return matched;
}

export function countMarkdownTables(text: string): number {
  return (String(text || "").match(/^\s*\|[\s:|-]+\|\s*$/gm) || []).filter(line =>
    line.includes("-")
  ).length;
}

export function shouldFallbackToOriginal({
  origWords,
  outWords,
  matchedCount,
  origText = "",
  outText = "",
  reviewMode = "pretty"
}: {
  origWords: readonly WordToken[];
  outWords: readonly WordToken[];
  matchedCount: number;
  origText?: string;
  outText?: string;
  reviewMode?: ReviewMode;
}): boolean {
  const aLen = origWords.length;
  const bLen = outWords.length;
  if (!aLen || !bLen) return true;

  if (reviewMode === "polish") {
    return matchedCount / aLen < 0.35 || matchedCount / bLen < 0.35;
  }

  const bagMatched = countBagMatches(origWords, outWords);
  const bagRecall = bagMatched / aLen;
  const bagPrecision = bagMatched / bLen;

  if (aLen <= 6 && bagRecall === 1 && bLen <= aLen + 6) return false;
  if (bagMatched >= 1 && aLen - bagMatched <= 1 && bLen - bagMatched <= 1) return false;

  const addedTable = countMarkdownTables(outText) > countMarkdownTables(origText);
  if (addedTable && bagRecall >= 0.5 && bagPrecision >= 0.2) return false;

  return bagRecall < 0.35 || bagPrecision < 0.35;
}

/**
 * Word-level LCS alignment backed by Uint32Array so large unchunked template runs
 * never overflow 16-bit counters.
 */
export function align(a: readonly WordToken[], b: readonly WordToken[]): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  const w = m + 1;
  const d = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      d[i * w + j] =
        a[i].k === b[j].k
          ? d[(i + 1) * w + j + 1] + 1
          : Math.max(d[(i + 1) * w + j], d[i * w + j + 1]);
    }
  }
  const matches: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i].k === b[j].k) {
      matches.push([i, j]);
      i++;
      j++;
    } else if (d[(i + 1) * w + j] >= d[i * w + j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return matches;
}

export function preserveCaseFromModel(orig: string, mod: string): string {
  if (mod === mod.toLocaleLowerCase() && mod !== mod.toLocaleUpperCase()) {
    return orig.toLocaleLowerCase();
  }
  if (mod === mod.toLocaleUpperCase() && mod !== mod.toLocaleLowerCase()) {
    return orig.toLocaleUpperCase();
  }
  const mc = [...mod];
  if (
    mc.length > 1 &&
    mc[0] === mc[0].toLocaleUpperCase() &&
    mc.slice(1).join("") === mc.slice(1).join("").toLocaleLowerCase()
  ) {
    const oc = [...orig];
    return oc[0].toLocaleUpperCase() + oc.slice(1).join("").toLocaleLowerCase();
  }
  return orig;
}

interface RawEdit {
  s: number;
  e: number;
  t: string;
  k: "del" | "mod" | "fix" | "case";
}

function pushDeletionPreservingTablePipes(edits: RawEdit[], out: string, start: number, end: number): void {
  const raw = out.slice(start, end);
  if (!raw.includes("|")) {
    edits.push({ s: start, e: end, t: raw, k: "del" });
    return;
  }
  let offset = 0;
  for (const segment of raw.split(/([ \t]*\|[ \t]*|\r?\n+)/)) {
    if (!segment) continue;
    if (!/^(?:[ \t]*\|[ \t]*|\r?\n+)$/.test(segment)) {
      edits.push({ s: start + offset, e: start + offset + segment.length, t: segment, k: "del" });
    }
    offset += segment.length;
  }
}

export function repair(
  run: DiffRun,
  runIdx: number,
  keepCase: boolean,
  reviewMode: ReviewMode = "pretty"
): RepairResult {
  const out = String(run.out || "")
    .trim()
    .replace(/^```(?:markdown|md)?[ \t]*\r?\n([\s\S]*)\r?\n```$/i, "$1");
  const orig = run.orig;
  const choices = run.choices || (run.choices = {});
  const defChoice: DiffChoice = run.defaultChoice || "orig";
  const A = words(orig);
  const B = words(out);
  const M = align(A, B);

  if (
    reviewMode === "template" &&
    (!A.length || !B.length || M.length / A.length < 0.35 || M.length / B.length < 0.35)
  ) {
    return {
      parts: [{ t: out, k: "mod" }],
      flags: [],
      cases: 0,
      fallback: false,
      restructured: true,
      runIdx
    };
  }

  const wouldFallback = shouldFallbackToOriginal({
    origWords: A,
    outWords: B,
    matchedCount: M.length,
    origText: orig,
    outText: out,
    reviewMode
  });
  if (wouldFallback) {
    if (run.useModelDraft && out.trim()) {
      return {
        parts: [{ t: out, k: "mod" }],
        flags: [],
        cases: 0,
        fallback: false,
        fallbackOverridden: true,
        hasModelDraft: true,
        runIdx
      };
    }
    return {
      parts: [{ t: orig }],
      flags: [],
      cases: 0,
      fallback: true,
      hasModelDraft: Boolean(out.trim()),
      runIdx
    };
  }

  const edits: RawEdit[] = [];
  const flags: DiffFlag[] = [];
  let cases = 0;
  let pi = -1;
  let pj = -1;
  let flagIdx = 0;

  for (const [i, j] of [...M, [A.length, B.length] as [number, number]]) {
    const ow = A.slice(pi + 1, i);
    const mw = B.slice(pj + 1, j);
    if (ow.length || mw.length) {
      const fIdx = flagIdx++;
      const choice: DiffChoice = choices[fIdx] || defChoice;
      const type: DiffFlag["type"] = !mw.length ? "removed" : !ow.length ? "added" : "changed";
      const wasStr = ow.map(w => w.t).join(" ");
      const nowStr = mw.map(w => w.t).join(" ");
      flags.push({
        runIdx,
        flagIdx: fIdx,
        was: wasStr,
        now: nowStr,
        type,
        choice,
        origCtx: `${A.slice(Math.max(0, pi - 4), pi + 1).map(w => w.t).join(" ")} [${wasStr || "∅"}] ${A.slice(i, Math.min(A.length, i + 5)).map(w => w.t).join(" ")}`.trim(),
        modCtx: `${B.slice(Math.max(0, pj - 4), pj + 1).map(w => w.t).join(" ")} [${nowStr || "∅"}] ${B.slice(j, Math.min(B.length, j + 5)).map(w => w.t).join(" ")}`.trim()
      });

      const src = ow.length ? orig.slice(ow[0].s, ow[ow.length - 1].e) : "";
      if (choice === "orig") {
        if (mw.length) {
          if (ow.length) {
            edits.push({ s: mw[0].s, e: mw[mw.length - 1].e, t: src.replace(/\s*\n\s*/g, " "), k: "fix" });
          } else {
            pushDeletionPreservingTablePipes(edits, out, mw[0].s, mw[mw.length - 1].e);
          }
        } else {
          const at = pj >= 0 ? B[pj].e : B[j] ? B[j].s : out.length;
          const beforeNl = /\n/.test(orig.slice(pi >= 0 ? A[pi].e : 0, ow[0].s));
          const afterNl = /\n/.test(orig.slice(ow[ow.length - 1].e, i < A.length ? A[i].s : orig.length));
          edits.push({
            s: at,
            e: at,
            t: pj >= 0 ? `${beforeNl ? "\n" : " "}${src}` : `${src}${afterNl ? "\n" : " "}`,
            k: "fix"
          });
        }
      } else if (mw.length) {
        edits.push({ s: mw[0].s, e: mw[mw.length - 1].e, t: out.slice(mw[0].s, mw[mw.length - 1].e), k: "mod" });
      }
    }

    if (i < A.length) {
      const origRaw = A[i].t;
      const modRaw = B[j].t;
      const hasPureCaseDiff = stripAccentsQuotes(origRaw) !== stripAccentsQuotes(modRaw);
      const hasAccentOrQuoteDiff = origRaw.toLowerCase() !== modRaw.toLowerCase();
      if (hasPureCaseDiff) cases++;
      if (keepCase && (hasPureCaseDiff || hasAccentOrQuoteDiff)) {
        edits.push({ s: B[j].s, e: B[j].e, t: origRaw, k: "case" });
      } else if (!keepCase && hasAccentOrQuoteDiff && reviewMode === "pretty") {
        const restored = preserveCaseFromModel(origRaw, modRaw);
        if (restored !== modRaw) {
          edits.push({ s: B[j].s, e: B[j].e, t: restored, k: "case" });
        }
      }
    }
    pi = i;
    pj = j;
  }

  edits.sort((x, y) => x.s - y.s);
  const parts: DiffPart[] = [];
  let pos = 0;
  for (const e of edits) {
    if (e.s > pos) parts.push({ t: out.slice(pos, e.s) });
    if (e.k === "del") parts.push({ t: out.slice(e.s, e.e), k: "del" });
    else if (e.k === "mod") parts.push({ t: e.t, k: "mod" });
    else parts.push({ t: e.t, ...(e.k === "fix" ? { k: "fix" as const } : {}) });
    pos = e.e;
  }
  parts.push({ t: out.slice(pos) });
  return { parts, flags, cases, fallback: false, runIdx };
}

export const AUTO_CLEANUP_LABELS = [
  "a harmless formatting artifact or obvious spelling typo",
  "a changed, added, or missing word that alters the note"
] as const;

export async function applyAutoCleanup({
  runs,
  flags,
  classify,
  onProgress,
  checkAbort
}: {
  runs: DiffRun[];
  flags: readonly DiffFlag[];
  classify: (
    text: string,
    labels: readonly string[],
    opts?: { question?: string; hypothesis_template?: string }
  ) => Promise<{ labels: string[]; scores: number[] }>;
  onProgress?: (index: number, total: number) => void;
  checkAbort?: () => void;
}): Promise<number> {
  if (!flags.length) return 0;
  for (let i = 0; i < flags.length; i++) {
    checkAbort?.();
    const f = flags[i];
    onProgress?.(i, flags.length);
    const premise = `Original snippet: "${f.origCtx}" -> Edited snippet: "${f.modCtx}"`;
    const out = await classify(premise, AUTO_CLEANUP_LABELS, {
      question: "Which description best fits this edit?",
      hypothesis_template: "This edit is {}."
    });
    checkAbort?.();
    const targetChoices = runs[f.runIdx].choices || (runs[f.runIdx].choices = {});
    targetChoices[f.flagIdx] = out.labels[0] === AUTO_CLEANUP_LABELS[0] ? "model" : "orig";
  }
  return flags.length;
}

export function buildFinal(parts: readonly DiffPart[]): string {
  let out = "";
  let pendingTrimLeft = false;
  let hadDel = false;
  for (const p of parts) {
    if (p.k === "del") {
      hadDel = true;
      if (!out || /\n$/.test(out)) pendingTrimLeft = true;
      continue;
    }
    let t = p.t;
    if (!t) continue;
    if (hadDel) {
      if (pendingTrimLeft) {
        t = t.replace(/^[ \t]+/, "");
        pendingTrimLeft = false;
      } else if (/[ \t]$/.test(out) && /^[ \t\n.,;:!?]/.test(t)) {
        out = out.replace(/[ \t]+$/, "");
      }
      hadDel = false;
    }
    out += t;
  }
  if (hadDel) out = out.replace(/[ \t]+$/, "");
  return out;
}

export function chunk(text: string, target = 1000, hard = 2200): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let len = 0;
  for (const l of text.split("\n")) {
    cur.push(l);
    len += l.length + 1;
    if ((len > target && !l.trim()) || len > hard) {
      out.push(cur.join("\n"));
      cur = [];
      len = 0;
    }
  }
  if (cur.length) out.push(cur.join("\n"));
  return out.filter(c => c.trim());
}
