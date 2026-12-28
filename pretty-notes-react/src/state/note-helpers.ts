import { deriveTitle } from "../core/storage/notes.ts";
import { deriveSnippet } from "../core/storage/preferences.ts";
import type { NoteRecord } from "../core/storage/keys.ts";
import { indentLines, toggleLinePrefix } from "../core/editor/list-editing.ts";

export function filterNotes(notes: readonly NoteRecord[], query: string): NoteRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...notes];
  return notes.filter(note => {
    const title = deriveTitle(note.body, note.title || "").toLowerCase();
    const snippet = deriveSnippet(note.body, 200).toLowerCase();
    return (
      title.includes(q) ||
      note.body.toLowerCase().includes(q) ||
      snippet.includes(q)
    );
  });
}

export function buildSafeExportFilename(note: Partial<NoteRecord> | null | undefined): string {
  const raw = deriveTitle(note?.body || "", note?.title || "");
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "note"}.md`;
}

export function stepNoteId(
  notes: readonly NoteRecord[],
  activeNoteId: string,
  delta: number
): string | null {
  if (notes.length <= 1) return notes[0]?.id ?? null;
  const idx = notes.findIndex(n => n.id === activeNoteId);
  const start = idx >= 0 ? idx : 0;
  const nextIdx = (start + delta + notes.length * 10) % notes.length;
  return notes[nextIdx].id;
}

export interface TextEditResult {
  value: string;
  selStart: number;
  selEnd: number;
}

export type SyntaxToolbarAction =
  | { kind: "wrap"; marker: string; placeholder?: string }
  | { kind: "prefix"; prefix: "h1" | "h2" | "h3" | "quote" | "bullet" | "task" | "numbered" }
  | { kind: "indent"; delta: 1 | -1 }
  | { kind: "divider" }
  | { kind: "codeblock" };

export function applySyntaxActionToText(
  value: string,
  selStart: number,
  selEnd: number,
  action: SyntaxToolbarAction
): TextEditResult {
  const safeStart = Math.max(0, Math.min(value.length, selStart));
  const safeEnd = Math.max(safeStart, Math.min(value.length, selEnd));

  if (action.kind === "prefix") {
    const res = toggleLinePrefix(value, safeStart, safeEnd, action.prefix);
    return { value: res.value, selStart: res.selectionStart, selEnd: res.selectionEnd };
  }

  if (action.kind === "indent") {
    const res = indentLines(value, safeStart, safeEnd, action.delta * 2);
    return { value: res.value, selStart: res.selectionStart, selEnd: res.selectionEnd };
  }

  if (action.kind === "divider") {
    const before = value.slice(0, safeStart);
    const after = value.slice(safeEnd);
    const lead = before && !before.endsWith("\n") ? "\n\n" : before && !before.endsWith("\n\n") ? "\n" : "";
    const trail = after && !after.startsWith("\n") ? "\n\n" : "";
    const insert = `${lead}---${trail}`;
    const caret = before.length + insert.length;
    return { value: before + insert + after, selStart: caret, selEnd: caret };
  }

  if (action.kind === "codeblock") {
    const selected = value.slice(safeStart, safeEnd);
    const before = value.slice(0, safeStart);
    const after = value.slice(safeEnd);
    const lead = before && !before.endsWith("\n") ? "\n" : "";
    const trail = after && !after.startsWith("\n") ? "\n" : "";
    const body = selected || "";
    const insert = `${lead}\`\`\`\n${body}\n\`\`\`${trail}`;
    const startCaret = before.length + lead.length + 4;
    return {
      value: before + insert + after,
      selStart: startCaret,
      selEnd: startCaret + body.length
    };
  }

  const marker = action.marker;
  const closeMarker =
    marker === "<u>" ? "</u>" : marker === "<s>" ? "</s>" : marker;
  const selected = value.slice(safeStart, safeEnd);
  const before = value.slice(0, safeStart);
  const after = value.slice(safeEnd);

  // Unwrap if selection is already wrapped with the same markers.
  if (
    before.endsWith(marker) &&
    after.startsWith(closeMarker) &&
    selected.length >= 0
  ) {
    const nextVal =
      before.slice(0, before.length - marker.length) +
      selected +
      after.slice(closeMarker.length);
    const nextStart = safeStart - marker.length;
    return { value: nextVal, selStart: nextStart, selEnd: nextStart + selected.length };
  }

  // Unwrap if selection itself includes the markers.
  if (
    selected.startsWith(marker) &&
    selected.endsWith(closeMarker) &&
    selected.length >= marker.length + closeMarker.length
  ) {
    const inner = selected.slice(marker.length, selected.length - closeMarker.length);
    return {
      value: before + inner + after,
      selStart: safeStart,
      selEnd: safeStart + inner.length
    };
  }

  const inner = selected || action.placeholder || "";
  const nextVal = before + marker + inner + closeMarker + after;
  const nextStart = safeStart + marker.length;
  return {
    value: nextVal,
    selStart: nextStart,
    selEnd: nextStart + inner.length
  };
}
