import { generateId } from "./adapter.ts";
import { GLOBAL_KEYS, NOTE_KEYS } from "./keys.ts";
import type { CustomTemplate, NoteRecord, StorageLike } from "./keys.ts";
import { sanitizeNoteRecord } from "./notes.ts";

export interface NotesBackupPayload {
  app: "pretty-notes";
  version: 1;
  exportedAt: string;
  activeNoteId?: string;
  notes: NoteRecord[];
  customTemplates?: CustomTemplate[];
}

export type ParsedNotesBackup =
  | {
      ok: true;
      notes: NoteRecord[];
      activeNoteId: string | null;
      customTemplates: CustomTemplate[] | null;
    }
  | {
      ok: false;
      error: string;
    };

export function buildNotesBackupJson({
  notes,
  activeNoteId,
  customTemplates = []
}: {
  notes: readonly NoteRecord[];
  activeNoteId?: string;
  customTemplates?: readonly CustomTemplate[];
}): string {
  const payload: NotesBackupPayload = {
    app: "pretty-notes",
    version: 1,
    exportedAt: new Date().toISOString(),
    ...(activeNoteId ? { activeNoteId } : {}),
    notes: notes.map(n => sanitizeNoteRecord(n)),
    ...(customTemplates.length ? { customTemplates: [...customTemplates] } : {})
  };
  return JSON.stringify(payload, null, 2);
}

function sanitizeImportedTemplates(raw: unknown): CustomTemplate[] | null {
  if (!Array.isArray(raw)) return null;
  const out: CustomTemplate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.body !== "string") continue;
    out.push({
      id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `c-${generateId()}`,
      name: typeof rec.name === "string" && rec.name.trim() ? rec.name.trim().slice(0, 80) : "Imported template",
      ...(typeof rec.desc === "string" && rec.desc.trim() ? { desc: rec.desc.trim().slice(0, 140) } : {}),
      body: rec.body
    });
  }
  return out;
}

function isLikelyNoteObject(value: unknown): value is Partial<NoteRecord> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.body === "string" ||
    typeof rec.title === "string" ||
    typeof rec.id === "string"
  );
}

export function parseNotesBackupJson(rawText: string): ParsedNotesBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "This file is not valid JSON." };
  }

  let rawNotes: unknown = null;
  let activeNoteId: string | null = null;
  let rawTemplates: unknown = null;

  if (Array.isArray(parsed)) {
    rawNotes = parsed;
  } else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.notes)) {
      rawNotes = obj.notes;
      if (typeof obj.activeNoteId === "string" && obj.activeNoteId.trim()) {
        activeNoteId = obj.activeNoteId.trim();
      }
      if (Array.isArray(obj.customTemplates)) {
        rawTemplates = obj.customTemplates;
      }
    } else if (obj.localStorage && typeof obj.localStorage === "object" && !Array.isArray(obj.localStorage)) {
      const ls = obj.localStorage as Record<string, unknown>;
      if (Array.isArray(ls[NOTE_KEYS.notes])) {
        rawNotes = ls[NOTE_KEYS.notes];
        if (typeof ls[NOTE_KEYS.activeId] === "string") {
          activeNoteId = ls[NOTE_KEYS.activeId] as string;
        }
        if (Array.isArray(ls[NOTE_KEYS.customTemplates])) {
          rawTemplates = ls[NOTE_KEYS.customTemplates];
        }
      }
    }
  }

  if (!Array.isArray(rawNotes)) {
    return {
      ok: false,
      error: "No Pretty notes export found. Select a notes JSON backup file."
    };
  }

  const seenIds = new Set<string>();
  const notes: NoteRecord[] = [];
  for (const item of rawNotes) {
    if (!isLikelyNoteObject(item)) continue;
    const sanitized = sanitizeNoteRecord(item);
    while (seenIds.has(sanitized.id)) {
      sanitized.id = generateId();
    }
    seenIds.add(sanitized.id);
    notes.push(sanitized);
  }

  if (!notes.length) {
    return { ok: false, error: "This JSON backup contains zero notes to import." };
  }

  return {
    ok: true,
    notes,
    activeNoteId: activeNoteId && seenIds.has(activeNoteId) ? activeNoteId : notes[0].id,
    customTemplates: sanitizeImportedTemplates(rawTemplates)
  };
}

export type BackupImportMode = "merge" | "replace";

export function mergeImportedNotes({
  existingNotes,
  importedNotes,
  importedActiveId,
  mode
}: {
  existingNotes: readonly NoteRecord[];
  importedNotes: readonly NoteRecord[];
  importedActiveId?: string | null;
  mode: BackupImportMode;
}): { notes: NoteRecord[]; activeNoteId: string; importedCount: number } {
  const cleanImported = importedNotes.map(n => sanitizeNoteRecord(n));
  if (!cleanImported.length) {
    const fallbackId = existingNotes[0]?.id ?? "";
    return { notes: [...existingNotes], activeNoteId: fallbackId, importedCount: 0 };
  }

  if (mode === "replace") {
    const firstId =
      importedActiveId && cleanImported.some(n => n.id === importedActiveId)
        ? importedActiveId
        : cleanImported[0].id;
    return {
      notes: cleanImported,
      activeNoteId: firstId,
      importedCount: cleanImported.length
    };
  }

  const usedIds = new Set(existingNotes.map(n => n.id));
  const remapped: NoteRecord[] = cleanImported.map(n => {
    const copy = structuredClone(n);
    while (usedIds.has(copy.id)) {
      copy.id = generateId();
    }
    usedIds.add(copy.id);
    return copy;
  });

  const merged = [...remapped, ...existingNotes];
  return {
    notes: merged,
    activeNoteId: remapped[0].id,
    importedCount: remapped.length
  };
}

export function resolveImportedCustomTemplates({
  existingTemplates,
  importedTemplates,
  mode
}: {
  existingTemplates: readonly CustomTemplate[];
  importedTemplates: readonly CustomTemplate[] | null | undefined;
  mode: BackupImportMode;
}): CustomTemplate[] | null {
  if (mode === "replace") {
    return importedTemplates ? [...importedTemplates] : [];
  }
  if (!importedTemplates || importedTemplates.length === 0) {
    return null;
  }
  return [
    ...importedTemplates.filter(t => !existingTemplates.some(ex => ex.id === t.id)),
    ...existingTemplates
  ];
}

export function clearWorkspaceStorage(
  storage: StorageLike | undefined = globalThis.localStorage,
  scope: "notes" | "settings" | "all" = "all"
): string[] {
  if (!storage || typeof storage.removeItem !== "function") return [];
  const cleared: string[] = [];
  const remove = (key: string) => {
    try {
      if (storage.getItem(key) !== null) {
        storage.removeItem?.(key);
        cleared.push(key);
      }
    } catch {
      // Ignore storage removal errors.
    }
  };

  if (scope === "notes" || scope === "all") {
    for (const key of Object.values(NOTE_KEYS)) remove(key);
  }
  if (scope === "settings" || scope === "all") {
    for (const key of Object.values(GLOBAL_KEYS)) remove(key);
  }
  if (scope === "all") {
    const extraKeys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith("pn_")) extraKeys.push(k);
    }
    for (const k of extraKeys) remove(k);
  }

  return cleared;
}
