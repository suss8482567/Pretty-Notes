import { countBagMatches, stripAccentsQuotes, words } from "./diff-repair.js";

function countStructure(text) {
  const src = String(text || "");
  const lines = src.split("\n");
  let headings = 0;
  let listItems = 0;
  let tableRows = 0;
  let codeBlocks = 0;
  let quotes = 0;
  let inFence = false;

  for (const line of lines) {
    if (/^[ \t]*```/.test(line)) {
      if (!inFence) codeBlocks++;
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^\s*#{1,6}\s+\S/.test(line)) headings++;
    else if (/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?\S/.test(line)) listItems++;
    else if (/^\s*>/.test(line)) quotes++;
    if (/^\s*\|.*\|\s*$/.test(line) && !/^\s*\|[\s:|-]+\|\s*$/.test(line)) tableRows++;
  }

  const tables = (src.match(/^\s*\|[\s:|-]+\|\s*$/gm) || []).filter(line => line.includes("-")).length;
  const bold = (src.replace(/```[\s\S]*?```/g, "").match(/\*\*[^*\n]+\*\*/g) || []).length;
  return { headings, listItems, tableRows, tables, bold, codeBlocks, quotes };
}

function stripMarkdownSyntax(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/\|/g, " ")
    .replace(/\*\*|__|~~|`|\*/g, "");
}

function countPunctuationMarks(text) {
  const cleaned = stripMarkdownSyntax(text);
  return {
    total: (cleaned.match(/[.,;:!?—–-]/g) || []).length,
    sig: cleaned.replace(/[\p{L}\p{N}\s]+/gu, "")
  };
}

function editDistance(a, b) {
  const x = stripAccentsQuotes(String(a || "")).toLowerCase();
  const y = stripAccentsQuotes(String(b || "")).toLowerCase();
  if (x === y) return 0;
  if (Math.abs(x.length - y.length) > 3) return Math.abs(x.length - y.length);
  const dp = new Uint16Array(y.length + 1);
  for (let j = 0; j <= y.length; j++) dp[j] = j;
  for (let i = 1; i <= x.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= y.length; j++) {
      const temp = dp[j];
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[y.length];
}

function splitSentences(text) {
  const cleaned = stripMarkdownSyntax(text).replace(/\n+/g, ". ");
  return cleaned
    .split(/(?<=[.!?])\s+|\.\s+/)
    .map(s => stripAccentsQuotes(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim())
    .filter(s => s.split(/\s+/).filter(Boolean).length >= 2);
}

function countRewrittenSentences(origText, finalText) {
  const orig = splitSentences(origText);
  const next = splitSentences(finalText);
  if (!orig.length) return 0;
  const remaining = [...orig];
  let matched = 0;
  for (const s of next) {
    const idx = remaining.indexOf(s);
    if (idx >= 0) {
      matched++;
      remaining.splice(idx, 1);
    }
  }
  const changed = Math.max(0, orig.length - matched);
  if (changed === 0 && next.length !== orig.length) {
    return Math.abs(next.length - orig.length);
  }
  return changed;
}

function formatListJoin(items) {
  if (!items.length) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

function buildStructurePhrases(origText, finalText) {
  const before = countStructure(origText);
  const after = countStructure(finalText);
  const phrases = [];

  const headingDelta = after.headings - before.headings;
  if (headingDelta === 1) phrases.push("added a heading");
  else if (headingDelta > 1) phrases.push(`added ${headingDelta} headings`);

  const listDelta = after.listItems - before.listItems;
  if (listDelta > 0) {
    phrases.push(before.listItems === 0 ? "split the text into a list" : `added ${listDelta} list item${listDelta === 1 ? "" : "s"}`);
  }

  const tableDelta = after.tables - before.tables;
  if (tableDelta === 1) phrases.push("organized data into a table");
  else if (tableDelta > 1) phrases.push(`added ${tableDelta} tables`);

  const boldDelta = after.bold - before.bold;
  if (boldDelta > 0 && phrases.length < 3) {
    phrases.push(boldDelta === 1 ? "added bold emphasis" : "highlighted key terms in bold");
  }

  const codeDelta = after.codeBlocks - before.codeBlocks;
  if (codeDelta > 0 && phrases.length < 3) {
    phrases.push(codeDelta === 1 ? "formatted a code block" : `formatted ${codeDelta} code blocks`);
  }

  const quoteDelta = after.quotes - before.quotes;
  if (quoteDelta > 0 && phrases.length < 3) {
    phrases.push(quoteDelta === 1 ? "added a blockquote" : "added blockquotes");
  }

  return phrases;
}

function classifyKeptFlags(keptFlags) {
  let spelling = 0;
  let reworded = 0;
  for (const f of keptFlags) {
    if (f.type === "changed") {
      const ow = String(f.was || "").trim().split(/\s+/).filter(Boolean);
      const nw = String(f.now || "").trim().split(/\s+/).filter(Boolean);
      if (ow.length === 1 && nw.length === 1 && editDistance(ow[0], nw[0]) <= 2) {
        spelling++;
      } else {
        reworded++;
      }
    } else {
      reworded++;
    }
  }
  return { spelling, reworded };
}

function capFirst(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : "";
}

function tonePhrase(action) {
  switch (action) {
    case "polishProfessional": return "in a professional tone";
    case "polishSimple": return "for simpler reading";
    case "polishFriendly": return "in a friendly tone";
    default: return "for clarity";
  }
}

/**
 * Builds a plain-language edit description for the Diff Review header.
 * Never counts or mentions capitalisation changes.
 * @param {{
 *   action?: string,
 *   reviewMode?: string,
 *   origText?: string,
 *   finalText?: string,
 *   flags?: Array<{ type?: string, was?: string, now?: string, choice?: string }>,
 *   fallbackCount?: number,
 *   fallbackOverriddenCount?: number,
 *   restructured?: boolean,
 *   scopeWordCount?: number
 * }} [opts]
 */
export function describeEdit({
  action = "",
  reviewMode = "pretty",
  origText = "",
  finalText = "",
  flags = [],
  fallbackCount = 0,
  fallbackOverriddenCount = 0,
  restructured = false,
  scopeWordCount = 0
} = {}) {
  const effectiveAction = action || (reviewMode === "template" ? "template" : reviewMode === "polish" ? "polish" : "pretty");
  const keptFlags = flags.filter(f => f.choice === "model");
  const restoredFlags = flags.filter(f => f.choice === "orig");
  const structPhrases = buildStructurePhrases(origText, finalText);
  const punctBefore = countPunctuationMarks(origText);
  const punctAfter = countPunctuationMarks(finalText);
  const punctChanged = punctBefore.sig !== punctAfter.sig;
  const sentencesChanged = countRewrittenSentences(origText, finalText);
  const { spelling, reworded } = classifyKeptFlags(keptFlags);
  const origWords = words(origText);
  const finalWords = words(finalText);
  const matchedWords = countBagMatches(origWords, finalWords);
  const everyWordKept = origWords.length > 0
    && matchedWords === origWords.length
    && keptFlags.length === 0
    && fallbackOverriddenCount === 0;

  let lead = "";
  let safety = "";

  if (fallbackCount > 0 && keptFlags.length === 0 && !structPhrases.length && !fallbackOverriddenCount) {
    lead = fallbackCount === 1
      ? "Left 1 section unchanged because the draft drifted too far"
      : `Left ${fallbackCount} sections unchanged because the draft drifted too far`;
    safety = "Original wording kept.";
  } else if (reviewMode === "template" || effectiveAction === "template") {
    lead = restructured
      ? "Reorganized into the template"
      : structPhrases.length
        ? capFirst(formatListJoin(structPhrases))
        : "Organized into the template";
    safety = restructured ? "Review before accepting." : "All facts kept.";
  } else if (effectiveAction === "pretty" || reviewMode === "pretty") {
    if (structPhrases.length) {
      lead = capFirst(formatListJoin(structPhrases));
    } else if (fallbackOverriddenCount > 0 && keptFlags.length === 0) {
      lead = fallbackOverriddenCount === 1
        ? "Using model draft"
        : `Using ${fallbackOverriddenCount} model drafts`;
    } else if (keptFlags.length > 0) {
      lead = "Adjusted layout and phrasing";
    } else if (origText.trim() !== finalText.trim()) {
      lead = "Cleaned up spacing and line breaks";
    } else {
      lead = "No layout changes needed";
    }

    if (fallbackOverriddenCount > 0 && !everyWordKept) {
      safety = "Review wording before accepting.";
    } else if (keptFlags.length > 0) {
      safety = `${keptFlags.length} wording edit${keptFlags.length === 1 ? "" : "s"} kept.`;
    } else if (everyWordKept || origWords.length === 0) {
      safety = "Every word kept.";
    } else {
      safety = "Review wording before accepting.";
    }
  } else if (effectiveAction === "proofread") {
    const fixes = [];
    if (spelling > 0) fixes.push("spelling");
    if (reworded > 0) fixes.push("grammar");
    if (punctChanged) fixes.push("punctuation");

    if (fixes.length) {
      lead = `Fixed ${formatListJoin(fixes)}`;
      safety = reworded > 2 ? "Check wording before accepting." : "Voice unchanged.";
    } else if (structPhrases.length) {
      lead = capFirst(formatListJoin(structPhrases));
      safety = "Voice unchanged.";
    } else {
      lead = "No spelling or punctuation issues found";
      safety = "Voice unchanged.";
    }
  } else {
    // polish / polishGeneral / polishProfessional / polishSimple / polishFriendly
    const tone = tonePhrase(effectiveAction);
    if (keptFlags.length > 0 && reworded > 0 && sentencesChanged > 0) {
      const n = sentencesChanged;
      lead = `Rewrote ${n} sentence${n === 1 ? "" : "s"} ${tone}`;
      if (structPhrases.length) {
        lead += ` and ${formatListJoin(structPhrases)}`;
      }
      safety = "All facts kept.";
    } else if (keptFlags.length > 0) {
      const fixes = [];
      if (spelling > 0) fixes.push("spelling");
      if (reworded > 0) fixes.push("wording");
      if (punctChanged) fixes.push("punctuation");
      lead = fixes.length
        ? `Fixed ${formatListJoin(fixes)}`
        : `Refined wording ${tone}`;
      safety = "All facts kept.";
    } else if (structPhrases.length) {
      lead = capFirst(formatListJoin(structPhrases));
      safety = "All facts kept.";
    } else if (punctChanged) {
      lead = "Fixed punctuation and spacing";
      safety = "All facts kept.";
    } else {
      lead = "No changes needed";
      safety = "All facts kept.";
    }
  }

  const notes = [];
  if (fallbackCount > 0 && (keptFlags.length > 0 || structPhrases.length || fallbackOverriddenCount > 0)) {
    notes.push(`${fallbackCount} part${fallbackCount === 1 ? "" : "s"} left unchanged`);
  }

  const description = `${lead.replace(/\.$/, "")}. ${safety}`;
  const scopeLabel = scopeWordCount > 0
    ? `Selection only · ${scopeWordCount} word${scopeWordCount === 1 ? "" : "s"}`
    : "";

  return {
    description,
    lead: `${lead.replace(/\.$/, "")}.`,
    safety,
    scopeLabel,
    extraNote: notes.join(" · "),
    keptCount: keptFlags.length,
    restoredCount: restoredFlags.length
  };
}
