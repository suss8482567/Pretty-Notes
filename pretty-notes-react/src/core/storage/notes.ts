import { generateId, loadJSON, saveJSON } from "./adapter.ts";
import { NOTE_KEYS } from "./keys.ts";
import type { CustomTemplate, NoteRecord } from "./keys.ts";

export const STARTER_NOTES: readonly NoteRecord[] = [
  {
    id: "starter-launch-brief",
    body: `# Q4 Editorial Workspace Brief

Capture rough drafts quickly, keep every original word intact with **Pretty**, or click any block to edit Markdown with live preview and Mermaid diagrams baked directly into the note.

## Key Capabilities
- [x] Multi-note workspace with local browser persistence
- [x] Word-fidelity LCS diff review before accepting AI edits
- [ ] Configure Groq, OpenRouter, Ollama, or use local WebGPU

## Format Comparison
| Action | Preserves Words | Best For |
| --- | --- | --- |
| Pretty | Exact match | Turning raw dumps into structure |
| Polish | Light copy edit | Fixing typos and grammar |
| Summarize | Condenses text | Executive overview and action items |

\`\`\`mermaid
mindmap
  root((Pretty notes))
    Capture
      Quick Markdown
      Templates
    Refine
      WebGPU Router
      Diff Review
    Visualize
      Mermaid SVG
      Baked Preview
\`\`\`
`,
    updatedAt: Date.now() - 180_000
  },
  {
    id: "starter-scratchpad",
    body: `# Meeting Scratchpad

met with design and eng today need to tighten up the mobile drawer spacing check contrast in paper dark mode and test mermaid svg export before release friday
`,
    updatedAt: Date.now() - 3_600_000
  }
];

function isSlashOnlyLine(line: string): boolean {
  return /^\s*(?:(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+))?\/[a-z0-9_-]*\s*$/i.test(line || "");
}

function isTableSeparatorLine(line: string): boolean {
  const t = (line || "").trim();
  return t.includes("|") && /^\|?[\s:|-]+\|?$/.test(t) && /-/.test(t);
}

function cleanLineForTitle(line: string): string {
  let s = (line || "").trim();
  if (!s || /^```/.test(s) || /^---+$/.test(s) || isSlashOnlyLine(s) || isTableSeparatorLine(s)) {
    return "";
  }
  s = s
    .replace(/^#{1,6}\s+/, "")
    .replace(/^>\s*/, "")
    .replace(/^[-*+]\s+\[[ xX]\]\s+/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/^\d+[.)]\s+/, "");
  if (s.includes("|")) {
    s = s
      .split("|")
      .map(c => c.trim())
      .filter(Boolean)
      .join(" · ");
  }
  return s.replace(/[*_`~=]+/g, "").trim();
}

export function deriveTitle(body: string, explicitTitle = ""): string {
  const cleanTitle = (explicitTitle || "").trim();
  if (cleanTitle) return cleanTitle.slice(0, 60);
  const lines = (body || "").split("\n");
  let inFence = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const candidate = cleanLineForTitle(line);
    if (candidate) {
      return candidate.length > 34 ? `${candidate.slice(0, 33).trimEnd()}…` : candidate;
    }
  }
  return "Untitled note";
}

export function extractEditableTitle(note: Partial<NoteRecord> | null | undefined): string {
  if (typeof note?.title === "string") return note.title;
  const firstLine = (note?.body || "").split("\n")[0] || "";
  const headingMatch = firstLine.match(/^#\s+(.+)$/);
  return headingMatch ? headingMatch[1].trim() : "";
}

export function buildExportMarkdown(note: Partial<NoteRecord> | null | undefined): string {
  const body = note?.body || "";
  const title = (note?.title || "").trim();
  if (!title) return body;
  const firstLine = body.split("\n").find(l => l.trim()) || "";
  if (firstLine.replace(/^#+\s*/, "").trim().toLowerCase() === title.toLowerCase()) {
    return body;
  }
  return body.trim() ? `# ${title}\n\n${body}` : `# ${title}\n`;
}

export function formatDateTimeLabel(ts: number): string {
  if (!ts) return "Just now";
  const d = new Date(ts);
  try {
    const datePart = new Intl.DateTimeFormat(undefined, {
      month: "long",
      day: "numeric"
    }).format(d);
    const timePart = new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit"
    }).format(d);
    return `${datePart} ${timePart}`;
  } catch {
    const months = [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December"
    ];
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${months[d.getMonth()]} ${d.getDate()} ${hh}:${mm}`;
  }
}

export function loadCustomTemplatesState(): CustomTemplate[] {
  const templates = loadJSON<unknown>(NOTE_KEYS.customTemplates, []);
  return Array.isArray(templates)
    ? (templates.filter(
        t => t && typeof t === "object" && typeof (t as CustomTemplate).id === "string"
      ) as CustomTemplate[])
    : [];
}

export function loadNotesState(): { notes: NoteRecord[]; activeNoteId: string } {
  let notes = loadJSON<NoteRecord[] | null>(NOTE_KEYS.notes, null);
  if (!Array.isArray(notes) || !notes.length) {
    let legacy = "";
    try {
      legacy = typeof localStorage !== "undefined" ? localStorage.getItem(NOTE_KEYS.legacyDraft) || "" : "";
    } catch {
      legacy = "";
    }
    if (legacy.trim()) {
      notes = [{ id: generateId(), body: legacy, updatedAt: Date.now() }];
    } else {
      notes = structuredClone([...STARTER_NOTES]);
    }
    saveJSON(NOTE_KEYS.notes, notes);
  }
  let activeNoteId = loadJSON<string>(NOTE_KEYS.activeId, notes[0].id);
  if (!notes.some(n => n.id === activeNoteId)) {
    activeNoteId = notes[0].id;
  }
  return { notes, activeNoteId };
}
