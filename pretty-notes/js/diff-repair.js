export const esc = s => s.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

export const mask = s => s
  .replace(/^([ \t]*```)([\w+#.-]+)/gm, (_, a, b) => a + " ".repeat(b.length))
  .replace(/^([ \t]*(?:[-*+]|\d+\.)[ \t]+\[)([xX])(\](?:[ \t]|$))/gm, (_, a, _x, c) => a + " " + c)
  .replace(/<\/?(?:u|b|strong|i|em|s|del|mark|p|div|h[1-6]|blockquote|hr|br)(?:\s+(?:align="(?:left|center|right)"|data-indent="\d+"))*\s*\/?>/gi, tag => " ".repeat(tag.length));

export const stripAccentsQuotes = s => s.normalize("NFD").replace(/\p{M}|['’]/gu, "");

export const words = s => [...mask(s).matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)].map(m => ({
  k: stripAccentsQuotes(m[0]).toLowerCase(),
  t: m[0],
  s: m.index,
  e: m.index + m[0].length
}));

export function countBagMatches(a, b) {
  const counts = new Map();
  for (const w of a) counts.set(w.k, (counts.get(w.k) || 0) + 1);
  let matched = 0;
  for (const w of b) {
    const c = counts.get(w.k);
    if (c > 0) {
      matched++;
      counts.set(w.k, c - 1);
    }
  }
  return matched;
}

export function countMarkdownTables(text) {
  return (String(text || "").match(/^\s*\|[\s:|-]+\|\s*$/gm) || [])
    .filter(line => line.includes("-")).length;
}

export function shouldFallbackToOriginal({ origWords, outWords, matchedCount, origText = "", outText = "", reviewMode = "pretty" }) {
  const aLen = origWords.length;
  const bLen = outWords.length;
  if (!aLen || !bLen) return true;

  if (reviewMode === "polish") {
    return matchedCount / aLen < 0.35 || matchedCount / bLen < 0.35;
  }

  // Pretty mode: allow small word edits, reordering, and added Markdown layout
  // (headings, lists, tables). Only fall back on truly unusable or rewritten output.
  const bagMatched = countBagMatches(origWords, outWords);
  const bagRecall = bagMatched / aLen;
  const bagPrecision = bagMatched / bLen;

  // Short notes/selections where every original word is kept with modest layout labels.
  if (aLen <= 6 && bagRecall === 1 && bLen <= aLen + 6) return false;
  // Single-word addition, removal, or change keeping at least one original word.
  if (bagMatched >= 1 && (aLen - bagMatched) <= 1 && (bLen - bagMatched) <= 1) return false;

  const addedTable = countMarkdownTables(outText) > countMarkdownTables(origText);
  if (addedTable && bagRecall >= 0.5 && bagPrecision >= 0.2) return false;

  return bagRecall < 0.35 || bagPrecision < 0.35;
}

export function align(a, b) {
  const n = a.length;
  const m = b.length;
  const w = m + 1;
  const d = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      d[i * w + j] = a[i].k === b[j].k
        ? d[(i + 1) * w + j + 1] + 1
        : Math.max(d[(i + 1) * w + j], d[i * w + j + 1]);
    }
  }
  const matches = [];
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

export function preserveCaseFromModel(orig, mod) {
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

function pushDeletionPreservingTablePipes(edits, out, start, end) {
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

export function repair(run, runIdx, keepCase, reviewMode = "pretty") {
  const out = String(run.out || "").trim().replace(/^```(?:markdown|md)?[ \t]*\r?\n([\s\S]*)\r?\n```$/i, "$1");
  const orig = run.orig;
  const choices = run.choices || (run.choices = {});
  const defChoice = run.defaultChoice || "orig";
  const A = words(orig);
  const B = words(out);
  const M = align(A, B);

  if (reviewMode === "template" && (!A.length || !B.length || M.length / A.length < 0.35 || M.length / B.length < 0.35)) {
    return { parts: [{ t: out, k: "mod" }], flags: [], cases: 0, fallback: false, restructured: true, runIdx };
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

  const edits = [];
  const flags = [];
  let cases = 0;
  let pi = -1;
  let pj = -1;
  let flagIdx = 0;

  for (const [i, j] of [...M, [A.length, B.length]]) {
    const ow = A.slice(pi + 1, i);
    const mw = B.slice(pj + 1, j);
    if (ow.length || mw.length) {
      const fIdx = flagIdx++;
      const choice = choices[fIdx] || defChoice;
      const type = !mw.length ? "removed" : !ow.length ? "added" : "changed";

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

      const src = ow.length ? orig.slice(ow[0].s, ow.at(-1).e) : "";
      if (choice === "orig") {
        if (mw.length) {
          if (ow.length) {
            edits.push({ s: mw[0].s, e: mw.at(-1).e, t: src.replace(/\s*\n\s*/g, " "), k: "fix" });
          } else {
            pushDeletionPreservingTablePipes(edits, out, mw[0].s, mw.at(-1).e);
          }
        } else {
          const at = pj >= 0 ? B[pj].e : (B[j] ? B[j].s : out.length);
          const beforeNl = /\n/.test(orig.slice(pi >= 0 ? A[pi].e : 0, ow[0].s));
          const afterNl = /\n/.test(orig.slice(ow.at(-1).e, i < A.length ? A[i].s : orig.length));
          edits.push({ s: at, e: at, t: pj >= 0 ? (beforeNl ? "\n" : " ") + src : src + (afterNl ? "\n" : " "), k: "fix" });
        }
      } else if (mw.length) {
        edits.push({ s: mw[0].s, e: mw.at(-1).e, t: out.slice(mw[0].s, mw.at(-1).e), k: "mod" });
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
  const parts = [];
  let pos = 0;
  for (const e of edits) {
    if (e.s > pos) parts.push({ t: out.slice(pos, e.s) });
    if (e.k === "del") parts.push({ t: out.slice(e.s, e.e), k: "del" });
    else if (e.k === "mod") parts.push({ t: e.t, k: "mod" });
    else parts.push({ t: e.t, k: e.k === "fix" ? "fix" : undefined });
    pos = e.e;
  }
  parts.push({ t: out.slice(pos) });
  return { parts, flags, cases, fallback: false, runIdx };
}

export const AUTO_CLEANUP_LABELS = [
  "a harmless formatting artifact or obvious spelling typo",
  "a changed, added, or missing word that alters the note"
];

export async function applyAutoCleanup({ runs, flags, classify, onProgress = undefined, checkAbort = undefined }) {
  if (!flags.length) return 0;
  for (let i = 0; i < flags.length; i++) {
    if (checkAbort) checkAbort();
    const f = flags[i];
    if (onProgress) onProgress(i, flags.length);
    const premise = `Original snippet: "${f.origCtx}" -> Edited snippet: "${f.modCtx}"`;
    const out = await classify(premise, AUTO_CLEANUP_LABELS, {
      question: "Which description best fits this edit?",
      hypothesis_template: "This edit is {}."
    });
    if (checkAbort) checkAbort();
    runs[f.runIdx].choices[f.flagIdx] = out.labels[0] === AUTO_CLEANUP_LABELS[0] ? "model" : "orig";
  }
  return flags.length;
}

export function buildFinal(parts) {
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

export function chunk(text, target = 1000, hard = 2200) {
  const out = [];
  let cur = [];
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
