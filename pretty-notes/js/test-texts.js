import presets from "../samples/presets.json" with { type: "json" };

export const TEST_TEXT_PRESETS = Array.isArray(presets) ? presets : [];

export function getTestTextPreset(id) {
  return TEST_TEXT_PRESETS.find(p => p.id === id) || null;
}

/**
 * Classify raw or Markdown sample note lines into lightweight preview rows.
 * Pure helper with no DOM dependency so previews render safely and test cleanly.
 */
export function buildSamplePreviewLines(body, maxLines = 11) {
  const src = String(body || "").replace(/\r\n?/g, "\n");
  const rawLines = src.split("\n");
  const out = [];
  let inFence = false;
  let fenceLang = "";

  for (const raw of rawLines) {
    if (out.length >= maxLines) break;
    const trimmed = raw.trim();

    if (/^```/.test(trimmed)) {
      if (!inFence) {
        inFence = true;
        fenceLang = trimmed.slice(3).trim().toLowerCase();
        out.push({
          kind: fenceLang === "mermaid" ? "diagram" : "code-meta",
          text: fenceLang === "mermaid" ? "Mermaid diagram" : (fenceLang || "code")
        });
      } else {
        inFence = false;
        fenceLang = "";
      }
      continue;
    }

    if (inFence) {
      if (!trimmed) continue;
      out.push({ kind: "code", text: trimmed });
      continue;
    }

    if (!trimmed) continue;

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      out.push({ kind: "hr", text: "" });
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      out.push({
        kind: level === 1 ? "h1" : "h2",
        text: stripInlineMarkdown(headingMatch[2])
      });
      continue;
    }

    const taskMatch = trimmed.match(/^[-*+]\s+\[([ xX])\]\s+(.+)$/);
    if (taskMatch) {
      out.push({
        kind: taskMatch[1].toLowerCase() === "x" ? "task-done" : "task",
        text: stripInlineMarkdown(taskMatch[2])
      });
      continue;
    }

    const quoteMatch = trimmed.match(/^>\s*(.+)$/);
    if (quoteMatch) {
      out.push({ kind: "quote", text: stripInlineMarkdown(quoteMatch[1]) });
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    if (bulletMatch) {
      out.push({ kind: "bullet", text: stripInlineMarkdown(bulletMatch[1]) });
      continue;
    }

    const numMatch = trimmed.match(/^(\d+\.)\s+(.+)$/);
    if (numMatch) {
      out.push({ kind: "num", text: `${numMatch[1]} ${stripInlineMarkdown(numMatch[2])}` });
      continue;
    }

    if (/^\|.*\|$/.test(trimmed)) {
      if (/^\|[\s:|-]+\|$/.test(trimmed)) continue;
      const cells = trimmed.slice(1, -1).split("|").map(c => stripInlineMarkdown(c.trim()));
      out.push({ kind: "table", text: cells.join("  ·  ") });
      continue;
    }

    out.push({ kind: "p", text: stripInlineMarkdown(trimmed) });
  }

  return out;
}

function stripInlineMarkdown(text) {
  return String(text || "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .trim();
}
