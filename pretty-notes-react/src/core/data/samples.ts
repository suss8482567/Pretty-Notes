import presets from "../samples/presets.json" with { type: "json" };

export interface SamplePreset {
  id: string;
  name: string;
  desc: string;
  icon: string;
  body: string;
}

export const TEST_TEXT_PRESETS: SamplePreset[] = Array.isArray(presets)
  ? (presets as SamplePreset[])
  : [];

export function getTestTextPreset(id: string): SamplePreset | null {
  return TEST_TEXT_PRESETS.find(p => p.id === id) ?? null;
}

export type SamplePreviewKind =
  | "h1"
  | "h2"
  | "p"
  | "bullet"
  | "num"
  | "task"
  | "task-done"
  | "quote"
  | "table"
  | "diagram"
  | "code-meta"
  | "code"
  | "hr";

export interface SamplePreviewLine {
  kind: SamplePreviewKind;
  text: string;
}

function stripInlineMarkdown(text: string): string {
  return String(text || "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .trim();
}

/**
 * Classify raw or Markdown sample note lines into lightweight preview rows.
 */
export function buildSamplePreviewLines(body: string, maxLines = 11): SamplePreviewLine[] {
  const src = String(body || "").replace(/\r\n?/g, "\n");
  const rawLines = src.split("\n");
  const out: SamplePreviewLine[] = [];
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
          text: fenceLang === "mermaid" ? "Mermaid diagram" : fenceLang || "code"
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
      out.push({
        kind: headingMatch[1].length === 1 ? "h1" : "h2",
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
      const cells = trimmed
        .slice(1, -1)
        .split("|")
        .map(c => stripInlineMarkdown(c.trim()));
      out.push({ kind: "table", text: cells.join("  ·  ") });
      continue;
    }

    out.push({ kind: "p", text: stripInlineMarkdown(trimmed) });
  }

  return out;
}
