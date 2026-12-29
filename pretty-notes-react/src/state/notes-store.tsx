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
    Boolean(loadJSON<boolean>(NOTE_KEYS.testTextNewNote, true))
  );

  const notesRef = useRef(notes);
  notesRef.current = notes;
  const lastDeletedRef = useRef<DeletedNoteEntry | null>(null);
  const saverRef = useRef(createDebouncedSaver<NoteRecord[]>(NOTE_KEYS.notes, 200));

  const persistNotesNow = useCallback((next: NoteRecord[]) => {
    saverRef.current.cancel();
    saveJSON(NOTE_KEYS.notes, next);
  }, []);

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
        setTestTextNewNoteState(Boolean(loadJSON<boolean>(NOTE_KEYS.testTextNewNote, true)));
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
      saveJSON(NOTE_KEYS.activeId, noteId);
    },
    [flushSaves]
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
      saveJSON(NOTE_KEYS.activeId, created.id);
      return created;
    },
    [flushSaves, persistNotesNow]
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
      setNotes(next);
      setActiveNoteId(copy.id);
      persistNotesNow(next);
      saveJSON(NOTE_KEYS.activeId, copy.id);
      notify({ level: "success", message: "Note duplicated." });
      return copy;
    },
    [flushSaves, notify, persistNotesNow]
  );

  const undoDelete = useCallback(() => {
    const entry = lastDeletedRef.current;
    if (!entry) return;
    lastDeletedRef.current = null;
    const current = notesRef.current.filter(n => n.id !== entry.note.id);
    const insertAt = Math.max(0, Math.min(entry.index, current.length));
    const next = [...current.slice(0, insertAt), entry.note, ...current.slice(insertAt)];
    setNotes(next);
    setActiveNoteId(entry.note.id);
    persistNotesNow(next);
    saveJSON(NOTE_KEYS.activeId, entry.note.id);
    notify({ level: "info", message: "Note restored." });
  }, [notify, persistNotesNow]);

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
        setNotes(next);
        setActiveNoteId(cleared.id);
        persistNotesNow(next);
        saveJSON(NOTE_KEYS.activeId, cleared.id);
      } else {
        const next = notesRef.current.filter(n => n.id !== noteId);
        const fallback = next[Math.min(idx, next.length - 1)].id;
        setNotes(next);
        setActiveNoteId(prev => (prev === noteId ? fallback : prev));
        persistNotesNow(next);
        saveJSON(NOTE_KEYS.activeId, fallback);
      }

      notify({
        level: "warning",
        message: `Deleted "${label}".`,
        dedupeKey: "note-delete-undo",
        action: { label: "Undo Delete", onClick: undoDelete }
      });
    },
    [flushSaves, notify, persistNotesNow, undoDelete]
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

  const setTestTextNewNote = useCallback((enabled: boolean) => {
    setTestTextNewNoteState(enabled);
    saveJSON(NOTE_KEYS.testTextNewNote, enabled);
  }, []);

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
        saveJSON(NOTE_KEYS.customTemplates, next);
        return next;
      });
      notify({ level: "success", message: `Saved template "${tpl.name}".` });
      return tpl;
    },
    [notify]
  );

  const deleteCustomTemplate = useCallback(
    (templateId: string) => {
      setCustomTemplates(prev => {
        const next = prev.filter(t => t.id !== templateId);
        saveJSON(NOTE_KEYS.customTemplates, next);
        return next;
      });
      notify({ level: "info", message: "Template removed." });
    },
    [notify]
  );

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
