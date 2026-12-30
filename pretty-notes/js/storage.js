import {
  downloadText,
  generateId,
  loadAppearanceState,
  loadJSON,
  loadNotificationHistoryState,
  loadNotificationPrefsState,
  loadProvidersState,
  loadSelectedBackend,
  saveJSON
} from "../../shared/js/storage.js";

export {
  downloadText,
  generateId,
  loadAppearanceState,
  loadJSON,
  loadNotificationHistoryState,
  loadNotificationPrefsState,
  loadProvidersState,
  loadSelectedBackend,
  saveJSON
};

const STARTER_NOTES = [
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

function isSlashOnlyLine(line) {
  return /^\s*(?:(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+))?\/[a-z0-9_-]*\s*$/i.test(line || "");
}

function isTableSeparatorLine(line) {
  const t = (line || "").trim();
  return t.includes("|") && /^\|?[\s:|-]+\|?$/.test(t) && /-/.test(t);
}

function cleanLineForTitle(line) {
  let s = (line || "").trim();
  if (!s || /^```/.test(s) || /^---+$/.test(s) || isSlashOnlyLine(s) || isTableSeparatorLine(s)) {
    return "";
  }
  // Strip heading, quote, checklist, bullet, ordered-list prefixes
  s = s.replace(/^#{1,6}\s+/, "")
    .replace(/^>\s*/, "")
    .replace(/^[-*+]\s+\[[ xX]\]\s+/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/^\d+[.)]\s+/, "");
  // If line is a Markdown table row, extract meaningful cell text instead of raw pipes
  if (s.includes("|")) {
    const cells = s.split("|").map(c => c.trim()).filter(Boolean);
    s = cells.join(" · ");
  }
  // Strip inline emphasis/code/highlight markers
  s = s.replace(/[*_`~=]+/g, "").trim();
  return s;
}

export function deriveTitle(body, explicitTitle = "") {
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

export function extractEditableTitle(note) {
  if (typeof note?.title === "string") return note.title;
  const firstLine = (note?.body || "").split("\n")[0] || "";
  const headingMatch = firstLine.match(/^#\s+(.+)$/);
  return headingMatch ? headingMatch[1].trim() : "";
}

export function buildExportMarkdown(note) {
  const body = note?.body || "";
  const title = (note?.title || "").trim();
  if (!title) return body;
  const firstLine = body.split("\n").find(l => l.trim()) || "";
  if (firstLine.replace(/^#+\s*/, "").trim().toLowerCase() === title.toLowerCase()) {
    return body;
  }
  return body.trim() ? `# ${title}\n\n${body}` : `# ${title}\n`;
}

export function formatDateTimeLabel(ts) {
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
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${months[d.getMonth()]} ${d.getDate()} ${hh}:${mm}`;
  }
}

export function loadCustomTemplatesState() {
  const templates = loadJSON("pn_custom_templates", []);
  return Array.isArray(templates)
    ? templates.filter(t => t && typeof t === "object" && typeof t.id === "string")
    : [];
}

export function loadNotesState() {
  let notes = loadJSON("pn_notes", null);
  if (!Array.isArray(notes) || !notes.length) {
    let legacy = "";
    try {
      legacy = localStorage.getItem("note") || "";
    } catch {
      legacy = "";
    }
    const migratedLegacy = Boolean(legacy.trim());
    if (migratedLegacy) {
      notes = [{ id: generateId(), body: legacy, updatedAt: Date.now() }];
    } else {
      notes = structuredClone(STARTER_NOTES);
    }
    saveJSON("pn_notes", notes);
    if (migratedLegacy) {
      try {
        if (localStorage.getItem("pn_notes") !== null) {
          localStorage.removeItem("note");
        }
      } catch {
        // Ignore storage errors.
      }
    }
  }
  let activeNoteId = loadJSON("pn_active_id", notes[0].id);
  if (!notes.some(n => n.id === activeNoteId)) {
    activeNoteId = notes[0].id;
  }
  return { notes, activeNoteId };
}
