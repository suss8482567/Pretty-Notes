import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { NOTE_KEYS } from "../core/storage/keys.ts";
import type { CustomTemplate, NoteRecord } from "../core/storage/keys.ts";
import {
  createDebouncedSaver,
  downloadText,
  generateId,
  loadJSON,
  saveJSON
} from "../core/storage/adapter.ts";
import {
  buildExportMarkdown,
  deriveTitle,
  loadCustomTemplatesState,
  loadNotesState
} from "../core/storage/notes.ts";
import {
  clearWorkspaceStorage,
  mergeImportedNotes,
  parseNotesBackupJson,
  resolveImportedCustomTemplates
} from "../core/storage/backup.ts";
import type { BackupImportMode } from "../core/storage/backup.ts";
import type { SamplePreset } from "../core/data/samples.ts";
import { isLayoutId } from "../core/layouts/config.ts";
import { useNotifications } from "./notifications-store.tsx";
import { buildSafeExportFilename } from "./note-helpers.ts";

interface DeletedNoteEntry {
  note: NoteRecord;
  index: number;
}

export interface LayoutPatch {
  layout?: string | null;
  layoutAssignments?: Record<string, string>;
  layoutHeaderLabels?: Record<string, string>;
  body?: string;
}

export interface NotesContextValue {
  notes: NoteRecord[];
  activeNoteId: string;
  activeNote: NoteRecord;
  customTemplates: CustomTemplate[];
  testTextNewNote: boolean;
  selectNote: (noteId: string) => void;
  createNote: (initial?: { title?: string; body?: string } & LayoutPatch) => NoteRecord;
  updateNoteBody: (noteId: string, body: string, opts?: { immediate?: boolean }) => void;
  updateNoteTitle: (noteId: string, title: string, opts?: { immediate?: boolean }) => void;
  updateNoteLayout: (noteId: string, patch: LayoutPatch, opts?: { immediate?: boolean }) => void;
  duplicateNote: (noteId: string) => NoteRecord | null;
  deleteNote: (noteId: string) => void;
  undoDelete: () => void;
  exportNote: (noteId: string) => void;
  applySamplePreset: (preset: SamplePreset, openInNew?: boolean) => void;
  setTestTextNewNote: (enabled: boolean) => void;
  saveCustomTemplate: (name: string, body: string, desc?: string) => CustomTemplate;
  deleteCustomTemplate: (templateId: string) => void;
  importNotesBackup: (rawText: string, mode: BackupImportMode) => boolean;
  clearNotesData: () => void;
  reloadFromStorage: () => void;
  flushSaves: () => void;
}

const NotesContext = createContext<NotesContextValue | null>(null);

export function NotesProvider({ children }: { children: ReactNode }) {
  const { notify } = useNotifications();
  const initialRef = useRef<{ notes: NoteRecord[]; activeNoteId: string } | null>(null);
  if (!initialRef.current) initialRef.current = loadNotesState();

  const [notes, setNotes] = useState<NoteRecord[]>(initialRef.current.notes);
  const [activeNoteId, setActiveNoteId] = useState<string>(initialRef.current.activeNoteId);
  const [customTemplates, setCustomTemplates] = useState<CustomTemplate[]>(() =>
    loadCustomTemplatesState()
  );
  const [testTextNewNote, setTestTextNewNoteState] = useState<boolean>(() =>
    Boolean(loadJSON<boolean>(NOTE_KEYS.testTextNewNote, false))
  );

  const notesRef = useRef(notes);
  notesRef.current = notes;
  const lastDeletedRef = useRef<DeletedNoteEntry | null>(null);

  const notifyStorageError = useCallback(() => {
    notify({
      level: "error",
      title: "Could not save notes",
      message: "Browser storage is full or unavailable. Export a backup so you don't lose edits.",
      dedupeKey: "storage-quota-error",
      sticky: true
    });
  }, [notify]);

  const notifyStorageErrorRef = useRef(notifyStorageError);
  notifyStorageErrorRef.current = notifyStorageError;

  const saverRef = useRef(
    createDebouncedSaver<NoteRecord[]>(NOTE_KEYS.notes, 200, saveJSON, () =>
      notifyStorageErrorRef.current()
    )
  );

  const saveOrWarn = useCallback(
    <T,>(key: string, value: T): boolean => {
      const ok = saveJSON(key, value);
      if (!ok) notifyStorageError();
      return ok;
    },
    [notifyStorageError]
  );

  const persistNotesNow = useCallback(
    (next: NoteRecord[]) => {
      saverRef.current.cancel();
      saveOrWarn(NOTE_KEYS.notes, next);
    },
    [saveOrWarn]
  );

  const flushSaves = useCallback(() => {
    saverRef.current.flush();
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") saverRef.current.flush();
    };
    const onPageHide = () => saverRef.current.flush();
    const onStorage = (e: StorageEvent) => {
      if (e.key === NOTE_KEYS.notes) {
        const reloaded = loadNotesState();
        setNotes(reloaded.notes);
        setActiveNoteId(prev =>
          reloaded.notes.some(n => n.id === prev) ? prev : reloaded.activeNoteId
        );
      } else if (e.key === NOTE_KEYS.customTemplates) {
        setCustomTemplates(loadCustomTemplatesState());
      } else if (e.key === NOTE_KEYS.testTextNewNote) {
        setTestTextNewNoteState(Boolean(loadJSON<boolean>(NOTE_KEYS.testTextNewNote, false)));
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("storage", onStorage);
    return () => {
      saverRef.current.flush();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const selectNote = useCallback(
    (noteId: string) => {
      flushSaves();
      if (!notesRef.current.some(n => n.id === noteId)) return;
      setActiveNoteId(noteId);
      saveOrWarn(NOTE_KEYS.activeId, noteId);
    },
    [flushSaves, saveOrWarn]
  );

  const createNote = useCallback(
    (initial?: { title?: string; body?: string } & LayoutPatch): NoteRecord => {
      flushSaves();
      const layoutId = initial?.layout && isLayoutId(initial.layout) ? initial.layout : undefined;
      const created: NoteRecord = {
        id: generateId(),
        ...(initial?.title ? { title: initial.title } : {}),
        body: initial?.body ?? "",
        updatedAt: Date.now(),
        ...(layoutId
          ? {
              layout: layoutId,
              layoutAssignments: { ...(initial?.layoutAssignments || {}) },
              layoutHeaderLabels: { ...(initial?.layoutHeaderLabels || {}) }
            }
          : {})
      };
      const next = [created, ...notesRef.current];
      notesRef.current = next;
      setNotes(next);
      setActiveNoteId(created.id);
      persistNotesNow(next);
      saveOrWarn(NOTE_KEYS.activeId, created.id);
      return created;
    },
    [flushSaves, persistNotesNow, saveOrWarn]
  );

  const updateNoteBody = useCallback(
    (noteId: string, body: string, opts?: { immediate?: boolean }) => {
      const next = notesRef.current.map(n =>
        n.id === noteId ? { ...n, body, updatedAt: Date.now() } : n
      );
      notesRef.current = next;
      setNotes(next);
      if (opts?.immediate) persistNotesNow(next);
      else saverRef.current.schedule(next);
    },
    [persistNotesNow]
  );

  const updateNoteTitle = useCallback(
    (noteId: string, title: string, opts?: { immediate?: boolean }) => {
      const clean = title.replace(/\r?\n/g, " ").trim();
      const next = notesRef.current.map(n => {
        if (n.id !== noteId) return n;
        if (!clean) {
          const rest = { ...n, updatedAt: Date.now() };
          delete rest.title;
          return rest;
        }
        return { ...n, title: clean, updatedAt: Date.now() };
      });
      notesRef.current = next;
      setNotes(next);
      if (opts?.immediate) persistNotesNow(next);
      else saverRef.current.schedule(next);
    },
    [persistNotesNow]
  );

  const updateNoteLayout = useCallback(
    (noteId: string, patch: LayoutPatch, opts?: { immediate?: boolean }) => {
      const next = notesRef.current.map(n => {
        if (n.id !== noteId) return n;
        const updated: NoteRecord = {
          ...n,
          ...(patch.body !== undefined ? { body: patch.body } : {}),
          updatedAt: Date.now()
        };
        if (patch.layout === "plain" || patch.layout === null) {
          delete updated.layout;
          delete updated.layoutAssignments;
          delete updated.layoutHeaderLabels;
          return updated;
        }
        if (patch.layout !== undefined) {
          if (isLayoutId(patch.layout)) {
            updated.layout = patch.layout;
          } else {
            delete updated.layout;
            delete updated.layoutAssignments;
            delete updated.layoutHeaderLabels;
            return updated;
          }
        }
        if (patch.layoutAssignments !== undefined) {
          updated.layoutAssignments = { ...patch.layoutAssignments };
        }
        if (patch.layoutHeaderLabels !== undefined) {
          updated.layoutHeaderLabels = { ...patch.layoutHeaderLabels };
        }
        return updated;
      });
      notesRef.current = next;
      setNotes(next);
      if (opts?.immediate ?? true) persistNotesNow(next);
      else saverRef.current.schedule(next);
    },
    [persistNotesNow]
  );

  const duplicateNote = useCallback(
    (noteId: string): NoteRecord | null => {
      flushSaves();
      const source = notesRef.current.find(n => n.id === noteId);
      if (!source) return null;
      const baseTitle = deriveTitle(source.body, source.title || "");
      const copy: NoteRecord = {
        ...structuredClone(source),
        id: generateId(),
        title: `${baseTitle} copy`.slice(0, 60),
        updatedAt: Date.now()
      };
      const next = [copy, ...notesRef.current];
      notesRef.current = next;
      setNotes(next);
      setActiveNoteId(copy.id);
      persistNotesNow(next);
      saveOrWarn(NOTE_KEYS.activeId, copy.id);
      notify({ level: "success", message: "Note duplicated." });
      return copy;
    },
    [flushSaves, notify, persistNotesNow, saveOrWarn]
  );

  const undoDelete = useCallback(() => {
    const entry = lastDeletedRef.current;
    if (!entry) return;
    lastDeletedRef.current = null;
    const current = notesRef.current.filter(n => n.id !== entry.note.id);
    const insertAt = Math.max(0, Math.min(entry.index, current.length));
    const next = [...current.slice(0, insertAt), entry.note, ...current.slice(insertAt)];
    notesRef.current = next;
    setNotes(next);
    setActiveNoteId(entry.note.id);
    persistNotesNow(next);
    saveOrWarn(NOTE_KEYS.activeId, entry.note.id);
    notify({ level: "info", message: "Note restored." });
  }, [notify, persistNotesNow, saveOrWarn]);

  const deleteNote = useCallback(
    (noteId: string) => {
      flushSaves();
      const idx = notesRef.current.findIndex(n => n.id === noteId);
      if (idx < 0) return;
      const target = notesRef.current[idx];
      lastDeletedRef.current = { note: structuredClone(target), index: idx };
      const label = deriveTitle(target.body, target.title || "");

      if (notesRef.current.length <= 1) {
        const cleared: NoteRecord = { id: target.id, body: "", updatedAt: Date.now() };
        const next = [cleared];
        notesRef.current = next;
        setNotes(next);
        setActiveNoteId(cleared.id);
        persistNotesNow(next);
        saveOrWarn(NOTE_KEYS.activeId, cleared.id);
      } else {
        const next = notesRef.current.filter(n => n.id !== noteId);
        const fallback = next[Math.min(idx, next.length - 1)].id;
        notesRef.current = next;
        setNotes(next);
        setActiveNoteId(prev => (prev === noteId ? fallback : prev));
        persistNotesNow(next);
        saveOrWarn(NOTE_KEYS.activeId, fallback);
      }

      notify({
        level: "warning",
        message: `Deleted "${label}".`,
        dedupeKey: "note-delete-undo",
        action: { label: "Undo Delete", onClick: undoDelete }
      });
    },
    [flushSaves, notify, persistNotesNow, saveOrWarn, undoDelete]
  );

  const exportNote = useCallback(
    (noteId: string) => {
      flushSaves();
      const target = notesRef.current.find(n => n.id === noteId);
      if (!target) return;
      const md = buildExportMarkdown(target);
      const filename = buildSafeExportFilename(target);
      downloadText(filename, md);
      notify({ level: "success", message: `Exported ${filename}.` });
    },
    [flushSaves, notify]
  );

  const applySamplePreset = useCallback(
    (preset: SamplePreset, openInNew?: boolean) => {
      const shouldOpenNew = openInNew ?? testTextNewNote;
      if (shouldOpenNew) {
        createNote({ body: preset.body });
      } else {
        updateNoteLayout(activeNoteId, { layout: "plain", body: preset.body }, { immediate: true });
      }
      notify({ level: "info", message: `Loaded sample "${preset.name}".` });
    },
    [activeNoteId, createNote, notify, testTextNewNote, updateNoteLayout]
  );

  const setTestTextNewNote = useCallback(
    (enabled: boolean) => {
      setTestTextNewNoteState(enabled);
      saveOrWarn(NOTE_KEYS.testTextNewNote, enabled);
    },
    [saveOrWarn]
  );

  const saveCustomTemplate = useCallback(
    (name: string, body: string, desc = "Saved custom template"): CustomTemplate => {
      const tpl: CustomTemplate = {
        id: `c-${Date.now()}`,
        name: name.trim() || "Untitled template",
        desc,
        body
      };
      setCustomTemplates(prev => {
        const next = [tpl, ...prev];
        saveOrWarn(NOTE_KEYS.customTemplates, next);
        return next;
      });
      notify({ level: "success", message: `Saved template "${tpl.name}".` });
      return tpl;
    },
    [notify, saveOrWarn]
  );

  const deleteCustomTemplate = useCallback(
    (templateId: string) => {
      setCustomTemplates(prev => {
        const next = prev.filter(t => t.id !== templateId);
        saveOrWarn(NOTE_KEYS.customTemplates, next);
        return next;
      });
      notify({ level: "info", message: "Template removed." });
    },
    [notify, saveOrWarn]
  );

  const reloadFromStorage = useCallback(() => {
    saverRef.current.cancel();
    const reloaded = loadNotesState();
    notesRef.current = reloaded.notes;
    setNotes(reloaded.notes);
    setActiveNoteId(reloaded.activeNoteId);
    setCustomTemplates(loadCustomTemplatesState());
    setTestTextNewNoteState(Boolean(loadJSON<boolean>(NOTE_KEYS.testTextNewNote, false)));
  }, []);

  const importNotesBackup = useCallback(
    (rawText: string, mode: BackupImportMode): boolean => {
      flushSaves();
      const parsed = parseNotesBackupJson(rawText);
      if (!parsed.ok) {
        notify({ level: "error", title: "Import failed", message: parsed.error });
        return false;
      }

      const prevSnapshot = {
        notes: structuredClone(notesRef.current),
        activeId: activeNoteId,
        templates: structuredClone(customTemplates)
      };

      const merged = mergeImportedNotes({
        existingNotes: notesRef.current,
        importedNotes: parsed.notes,
        importedActiveId: parsed.activeNoteId,
        mode
      });

      notesRef.current = merged.notes;
      setNotes(merged.notes);
      setActiveNoteId(merged.activeNoteId);
      persistNotesNow(merged.notes);
      saveOrWarn(NOTE_KEYS.activeId, merged.activeNoteId);

      const nextTemplates = resolveImportedCustomTemplates({
        existingTemplates: customTemplates,
        importedTemplates: parsed.customTemplates,
        mode
      });
      if (nextTemplates !== null) {
        setCustomTemplates(nextTemplates);
        saveOrWarn(NOTE_KEYS.customTemplates, nextTemplates);
      }

      notify({
        level: "success",
        title: "Notes imported",
        message: `${mode === "replace" ? "Restored" : "Imported"} ${merged.importedCount} note${merged.importedCount === 1 ? "" : "s"}.`,
        action: {
          label: "Undo",
          onClick: () => {
            notesRef.current = prevSnapshot.notes;
            setNotes(prevSnapshot.notes);
            setActiveNoteId(prevSnapshot.activeId);
            persistNotesNow(prevSnapshot.notes);
            saveOrWarn(NOTE_KEYS.activeId, prevSnapshot.activeId);
            setCustomTemplates(prevSnapshot.templates);
            saveOrWarn(NOTE_KEYS.customTemplates, prevSnapshot.templates);
            notify({ level: "info", message: "Restored previous notes library." });
          }
        }
      });
      return true;
    },
    [activeNoteId, customTemplates, flushSaves, notify, persistNotesNow, saveOrWarn]
  );

  const clearNotesData = useCallback(() => {
    flushSaves();
    const prevSnapshot = {
      notes: structuredClone(notesRef.current),
      activeId: activeNoteId,
      templates: structuredClone(customTemplates),
      testTextNewNote
    };
    clearWorkspaceStorage(typeof localStorage !== "undefined" ? localStorage : undefined, "notes");
    const blankNote: NoteRecord = { id: generateId(), body: "", updatedAt: Date.now() };
    const nextNotes = [blankNote];
    notesRef.current = nextNotes;
    setNotes(nextNotes);
    setActiveNoteId(blankNote.id);
    setCustomTemplates([]);
    setTestTextNewNoteState(false);
    persistNotesNow(nextNotes);
    saveOrWarn(NOTE_KEYS.activeId, blankNote.id);

    notify({
      level: "warning",
      title: "Notes cleared",
      message: "Removed saved notes and custom templates from this browser.",
      action: {
        label: "Undo",
        onClick: () => {
          notesRef.current = prevSnapshot.notes;
          setNotes(prevSnapshot.notes);
          setActiveNoteId(prevSnapshot.activeId);
          setCustomTemplates(prevSnapshot.templates);
          setTestTextNewNoteState(prevSnapshot.testTextNewNote);
          persistNotesNow(prevSnapshot.notes);
          saveOrWarn(NOTE_KEYS.activeId, prevSnapshot.activeId);
          saveOrWarn(NOTE_KEYS.customTemplates, prevSnapshot.templates);
          saveOrWarn(NOTE_KEYS.testTextNewNote, prevSnapshot.testTextNewNote);
          notify({ level: "info", message: "Restored cleared notes and templates." });
        }
      }
    });
  }, [activeNoteId, customTemplates, flushSaves, notify, persistNotesNow, saveOrWarn, testTextNewNote]);

  const activeNote = useMemo(
    () => notes.find(n => n.id === activeNoteId) ?? notes[0],
    [notes, activeNoteId]
  );

  const value = useMemo<NotesContextValue>(
    () => ({
      notes,
      activeNoteId: activeNote.id,
      activeNote,
      customTemplates,
      testTextNewNote,
      selectNote,
      createNote,
      updateNoteBody,
      updateNoteTitle,
      updateNoteLayout,
      duplicateNote,
      deleteNote,
      undoDelete,
      exportNote,
      applySamplePreset,
      setTestTextNewNote,
      saveCustomTemplate,
      deleteCustomTemplate,
      importNotesBackup,
      clearNotesData,
      reloadFromStorage,
      flushSaves
    }),
    [
      notes,
      activeNote,
      customTemplates,
      testTextNewNote,
      selectNote,
      createNote,
      updateNoteBody,
      updateNoteTitle,
      updateNoteLayout,
      duplicateNote,
      deleteNote,
      undoDelete,
      exportNote,
      applySamplePreset,
      setTestTextNewNote,
      saveCustomTemplate,
      deleteCustomTemplate,
      importNotesBackup,
      clearNotesData,
      reloadFromStorage,
      flushSaves
    ]
  );

  return <NotesContext.Provider value={value}>{children}</NotesContext.Provider>;
}

export function useNotes(): NotesContextValue {
  const ctx = useContext(NotesContext);
  if (!ctx) throw new Error("useNotes must be used inside NotesProvider");
  return ctx;
}
