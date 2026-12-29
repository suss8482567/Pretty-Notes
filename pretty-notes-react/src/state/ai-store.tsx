import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { GLOBAL_KEYS } from "../core/storage/keys.ts";
import type { LayaConfig, ProviderConfig, ProvidersMap } from "../core/storage/keys.ts";
import {
  loadLayaConfigState,
  loadProvidersState,
  loadSelectedBackend,
  saveJSON
} from "../core/storage/adapter.ts";
import { DEFAULT_LAYA_CONFIG, normalizeLayaConfig } from "../core/ai/laya-config.ts";
import { sanitizeApiKey } from "../core/ai/ollama-config.ts";
import {
  ACTION_LABELS,
  buildDiffReviewViewModel,
  DIFF_REVIEW_ACTIONS,
  mergeAutoCleanupChoices,
  resolveReviewAcceptBody,
  SELECTION_SCOPED_ACTIONS,
  toggleRunModelDraft,
  updateRunFlagChoice
} from "../core/ai/prompts.ts";
import type { AiActionId, DiffReviewViewModel } from "../core/ai/prompts.ts";
import { formatAiError, getBackendDisplayLabel, getErrorDebugDetails } from "../core/ai/runtime.ts";
import { getLayoutConfig, isLayoutId } from "../core/layouts/config.ts";
import { reverifySelectionScope } from "../core/diff/selection-range.ts";
import type { SelectionScope } from "../core/diff/selection-range.ts";
import { INITIAL_REVIEW, INITIAL_TASK, runLayaAutoCleanup } from "./ai-diff-actions.ts";
import type { AiTaskState, DiffReviewState } from "./ai-diff-actions.ts";
import { executeAiAction, INITIAL_RESULT_PANEL } from "./ai-runner.ts";
import type { ResultPanelState } from "./ai-runner.ts";
import { useNotes } from "./notes-store.tsx";
import { useNotifications } from "./notifications-store.tsx";

export type { AiTaskState, DiffReviewState };

export interface RunAiInput {
  action: AiActionId;
  noteId?: string;
  noteBody?: string;
  extraParam?: string;
  scope?: SelectionScope | null;
}

export interface AiContextValue {
  providers: ProvidersMap;
  selectedBackend: string;
  backendLabel: string;
  layaConfig: LayaConfig;
  task: AiTaskState;
  review: DiffReviewState;
  reviewView: DiffReviewViewModel | null;
  resultPanel: ResultPanelState;
  isAiAvailable: boolean;
  setSelectedBackend: (backend: string) => void;
  updateProvider: (key: string, patch: Partial<ProviderConfig>) => void;
  updateLayaConfig: (patch: Partial<LayaConfig>) => void;
  resetLayaConfig: () => void;
  runAiAction: (input: RunAiInput) => Promise<boolean>;
  cancelTask: () => void;
  setFlagChoice: (runIdx: number, flagIdx: number, choice: "orig" | "model") => void;
  toggleFallbackDraft: (runIdx: number) => void;
  setKeepCase: (value: boolean) => void;
  toggleShowAllFlags: () => void;
  runAutoCleanup: () => Promise<void>;
  acceptReview: () => void;
  discardReview: () => void;
  undoLastAiEdit: () => void;
  closeResultPanel: () => void;
  insertResultIntoNote: () => void;
  replaceNoteWithResult: () => void;
  openSettings: (sectionId?: string) => void;
  reloadFromStorage: () => void;
}

const AiContext = createContext<AiContextValue | null>(null);

export function AiProvider({ children }: { children: ReactNode }) {
  const { activeNote, activeNoteId, notes, selectNote, updateNoteBody } = useNotes();
  const { notify } = useNotifications();

  const [providers, setProviders] = useState<ProvidersMap>(() => loadProvidersState());
  const [selectedBackend, setSelectedBackendState] = useState<string>(() => loadSelectedBackend());
  const [layaConfig, setLayaConfig] = useState<LayaConfig>(() => loadLayaConfigState());
  const [task, setTask] = useState<AiTaskState>(INITIAL_TASK);
  const [review, setReview] = useState<DiffReviewState>(INITIAL_REVIEW);
  const [resultPanel, setResultPanel] = useState<ResultPanelState>(INITIAL_RESULT_PANEL);

  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const autoCleanRunIdRef = useRef(0);
  const userTouchedFlagsRef = useRef<Set<string>>(new Set());
  const activeNoteIdRef = useRef(activeNoteId);
  activeNoteIdRef.current = activeNoteId;
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const reviewRef = useRef(review);
  reviewRef.current = review;
  const resultRef = useRef(resultPanel);
  resultRef.current = resultPanel;

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === GLOBAL_KEYS.providers || e.key === null) setProviders(loadProvidersState());
      if (e.key === GLOBAL_KEYS.backend || e.key === null) setSelectedBackendState(loadSelectedBackend());
      if (e.key === GLOBAL_KEYS.layaConfig || e.key === null) setLayaConfig(loadLayaConfigState());
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      abortRef.current?.abort();
    };
  }, []);

  const cancelTask = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    requestIdRef.current += 1;
    autoCleanRunIdRef.current = 0;
    userTouchedFlagsRef.current.clear();
    setTask(INITIAL_TASK);
    setResultPanel(prev => (prev.streaming ? INITIAL_RESULT_PANEL : prev));
  }, []);

  useEffect(() => {
    if (review.isReviewing && review.reviewNoteId && review.reviewNoteId !== activeNoteId) {
      if (autoCleanRunIdRef.current !== 0) cancelTask();
      setReview(prev => ({
        ...INITIAL_REVIEW,
        keepCase: prev.keepCase,
        lastUndoNoteId: prev.lastUndoNoteId,
        lastUndoText: prev.lastUndoText
      }));
    }
    if (resultPanel.open && resultPanel.noteId && resultPanel.noteId !== activeNoteId) {
      setResultPanel(INITIAL_RESULT_PANEL);
    }
  }, [activeNoteId, cancelTask, resultPanel.noteId, resultPanel.open, review.isReviewing, review.reviewNoteId]);

  const setSelectedBackend = useCallback((backend: string) => {
    const clean = backend.trim() || "auto";
    setSelectedBackendState(clean);
    saveJSON(GLOBAL_KEYS.backend, clean);
  }, []);

  const updateProvider = useCallback((key: string, patch: Partial<ProviderConfig>) => {
    setProviders(prev => {
      const current = prev[key];
      if (!current) return prev;
      const next = { ...prev, [key]: { ...current, ...patch } };
      saveJSON(GLOBAL_KEYS.providers, next);
      return next;
    });
  }, []);

  const updateLayaConfig = useCallback((patch: Partial<LayaConfig>) => {
    setLayaConfig(prev => {
      const next = normalizeLayaConfig({ ...prev, ...patch });
      saveJSON(GLOBAL_KEYS.layaConfig, next);
      return next;
    });
  }, []);

  const resetLayaConfig = useCallback(() => {
    const next = normalizeLayaConfig(DEFAULT_LAYA_CONFIG);
    setLayaConfig(next);
    saveJSON(GLOBAL_KEYS.layaConfig, next);
  }, []);

  const reloadFromStorage = useCallback(() => {
    setProviders(loadProvidersState());
    setSelectedBackendState(loadSelectedBackend());
    setLayaConfig(loadLayaConfigState());
  }, []);

  const openSettings = useCallback((sectionId?: string) => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("pnr:open-settings", { detail: { section: sectionId } }));
    }
  }, []);

  const applyWithUndo = useCallback(
    (targetId: string, prevBody: string, nextBody: string, title: string, message: string) => {
      updateNoteBody(targetId, nextBody, { immediate: true });
      setReview(prev => ({
        ...INITIAL_REVIEW,
        keepCase: prev.keepCase,
        lastUndoNoteId: targetId,
        lastUndoText: prevBody
      }));
      notify({
        title,
        message,
        level: "success",
        action: {
          label: "Undo",
          onClick: () => {
            updateNoteBody(targetId, prevBody, { immediate: true });
            selectNote(targetId);
            setReview(prev => ({ ...prev, lastUndoNoteId: null, lastUndoText: null }));
            notify({ title: "Reverted edit", message: "Restored the note to its prior state.", level: "info" });
          }
        }
      });
    },
    [notify, selectNote, updateNoteBody]
  );

  const runAiAction = useCallback(
    async ({ action, noteId, noteBody, extraParam, scope = null }: RunAiInput): Promise<boolean> => {
      const targetNoteId = noteId ?? activeNote.id;
      const latestNoteBody = notesRef.current.find(n => n.id === targetNoteId)?.body ?? activeNote.body;
      const targetBody = noteBody ?? latestNoteBody;
      if (!targetBody.trim()) {
        notify({ title: "Empty note", message: "Write text or load a sample note first", level: "warning", dedupeKey: "ai-empty-note" });
        return false;
      }

      const isScopedAction = SELECTION_SCOPED_ACTIONS.has(action);
      let verifiedScope: SelectionScope | null = null;
      if (isScopedAction && scope) {
        verifiedScope = reverifySelectionScope(targetBody, scope);
        if (!verifiedScope) {
          notify({
            level: "warning",
            title: "Could not match selection",
            message: "Select plain text inside a paragraph or edit the block to format only that text.",
            dedupeKey: "ai-selection-mismatch"
          });
          return false;
        }
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++requestIdRef.current;
      const isDiffAction = DIFF_REVIEW_ACTIONS.has(action);

      setTask({ busy: true, action, label: ACTION_LABELS[action], status: "Starting…", progress: null, noteId: targetNoteId, streamingText: "", streamingReview: isDiffAction, error: null, requestId: reqId });
      if (!isDiffAction) {
        setResultPanel({ open: true, noteId: targetNoteId, action, title: ACTION_LABELS[action], raw: "", streaming: true });
      }

      try {
        const targetNote = notesRef.current.find(n => n.id === targetNoteId);
        const activeLayout = targetNote && isLayoutId(targetNote.layout)
          ? getLayoutConfig(targetNote.layout)
          : null;
        const result = await executeAiAction({
          action,
          noteBody: targetBody,
          extraParam,
          layout: activeLayout,
          scope: verifiedScope,
          selectedBackend,
          providers,
          signal: controller.signal,
          onStatus: (status, progress) => {
            if (requestIdRef.current === reqId) setTask(prev => (prev.requestId === reqId ? { ...prev, status, progress } : prev));
          },
          onStreamText: accumulated => {
            if (requestIdRef.current !== reqId || controller.signal.aborted) return;
            setTask(prev => (prev.requestId === reqId ? { ...prev, streamingText: accumulated } : prev));
            if (!isDiffAction && activeNoteIdRef.current === targetNoteId) {
              setResultPanel({ open: true, noteId: targetNoteId, action, title: ACTION_LABELS[action], raw: accumulated, streaming: true });
            }
          }
        });
        if (requestIdRef.current !== reqId) return false;
        abortRef.current = null;
        setTask(INITIAL_TASK);

        if (result.kind === "review") {
          const openReview = () =>
            setReview(prev => ({
              ...prev,
              isReviewing: true,
              reviewNoteId: targetNoteId,
              reviewAction: result.action,
              reviewMode: result.reviewMode,
              prevText: targetBody,
              runs: result.runs,
              scope: result.scope,
              showAllFlags: false
            }));
          if (activeNoteIdRef.current === targetNoteId) openReview();
          else notify({ title: "Changes ready", message: `${ACTION_LABELS[result.action]} is ready to review.`, level: "success", dedupeKey: `ai-done:${targetNoteId}`, action: { label: "Review changes", onClick: () => { selectNote(targetNoteId); openReview(); } } });
        } else {
          const openPanel = () => setResultPanel({ open: true, noteId: targetNoteId, action: result.action, title: result.title, raw: result.raw, streaming: false });
          if (activeNoteIdRef.current === targetNoteId) openPanel();
          else {
            setResultPanel(INITIAL_RESULT_PANEL);
            notify({ title: `${result.title} ready`, message: `${result.title} is ready to view.`, level: "success", dedupeKey: `ai-result:${targetNoteId}`, action: { label: "View result", onClick: () => { selectNote(targetNoteId); openPanel(); } } });
          }
        }
        return true;
      } catch (err) {
        if (requestIdRef.current !== reqId) return false;
        abortRef.current = null;
        setTask(INITIAL_TASK);
        if (!isDiffAction) setResultPanel(prev => (prev.streaming ? INITIAL_RESULT_PANEL : prev));
        if ((err as { name?: string })?.name === "AbortError") return false;
        notify({
          message: formatAiError(err),
          level: "error",
          title: "AI unavailable",
          details: getErrorDebugDetails(err) ?? undefined,
          action: { label: "Open Settings", onClick: () => openSettings("sec-ai-backend") }
        });
        return false;
      }
    },
    [activeNote.body, activeNote.id, notify, openSettings, providers, selectNote, selectedBackend]
  );

  const reviewView = useMemo<DiffReviewViewModel | null>(() => {
    if (!review.isReviewing || !review.runs.length) return null;
    return buildDiffReviewViewModel({ runs: review.runs, action: review.reviewAction, reviewMode: review.reviewMode, keepCase: review.keepCase, scopeWordCount: review.scope?.wordCount ?? 0 });
  }, [review.isReviewing, review.keepCase, review.reviewAction, review.reviewMode, review.runs, review.scope]);

  const setFlagChoice = useCallback((runIdx: number, flagIdx: number, choice: "orig" | "model") => {
    if (autoCleanRunIdRef.current !== 0) {
      userTouchedFlagsRef.current.add(`${runIdx}:${flagIdx}`);
    }
    setReview(prev => ({ ...prev, runs: updateRunFlagChoice(prev.runs, runIdx, flagIdx, choice) }));
  }, []);

  const toggleFallbackDraft = useCallback((runIdx: number) => {
    setReview(prev => ({ ...prev, runs: toggleRunModelDraft(prev.runs, runIdx) }));
  }, []);

  const setKeepCase = useCallback((value: boolean) => setReview(prev => ({ ...prev, keepCase: value })), []);
  const toggleShowAllFlags = useCallback(() => setReview(prev => ({ ...prev, showAllFlags: !prev.showAllFlags })), []);

  const runAutoCleanup = useCallback(async () => {
    const current = reviewRef.current;
    if (!current.isReviewing || !current.runs.length) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++requestIdRef.current;
    const reviewNoteId = current.reviewNoteId;
    autoCleanRunIdRef.current = reqId;
    userTouchedFlagsRef.current = new Set();
    setTask({ busy: true, action: null, label: "Auto cleanup", status: "Loading decision model…", progress: null, noteId: reviewNoteId, streamingText: "", streamingReview: false, error: null, requestId: reqId });
    try {
      const { decisions, count } = await runLayaAutoCleanup({
        review: current,
        signal: controller.signal,
        onStatus: (status, progress) => {
          if (requestIdRef.current === reqId) setTask(prev => (prev.requestId === reqId ? { ...prev, status, progress } : prev));
        }
      });
      if (requestIdRef.current !== reqId) return;
      abortRef.current = null;
      setTask(INITIAL_TASK);
      const touched = new Set(userTouchedFlagsRef.current);
      if (count > 0) {
        setReview(prev => {
          if (!prev.isReviewing || prev.reviewNoteId !== reviewNoteId) return prev;
          return { ...prev, runs: mergeAutoCleanupChoices(prev.runs, decisions, touched) };
        });
        notify({ message: `Auto cleanup complete.`, level: "success" });
      }
    } catch (err) {
      if (requestIdRef.current !== reqId) return;
      abortRef.current = null;
      setTask(INITIAL_TASK);
      if ((err as { name?: string })?.name === "AbortError") return;
      notify({
        message: formatAiError(err),
        level: "error",
        title: "Auto cleanup unavailable",
        details: getErrorDebugDetails(err) ?? undefined,
        action: { label: "Open Settings", onClick: () => openSettings("sec-ai-backend") }
      });
    } finally {
      if (autoCleanRunIdRef.current === reqId) {
        autoCleanRunIdRef.current = 0;
        userTouchedFlagsRef.current.clear();
      }
    }
  }, [notify, openSettings]);

  const undoLastAiEdit = useCallback(() => {
    const { lastUndoNoteId, lastUndoText } = reviewRef.current;
    if (!lastUndoNoteId || lastUndoText === null) return;
    updateNoteBody(lastUndoNoteId, lastUndoText, { immediate: true });
    selectNote(lastUndoNoteId);
    setReview(prev => ({ ...prev, lastUndoNoteId: null, lastUndoText: null }));
    notify({ message: "Restored previous note version.", level: "info" });
  }, [notify, selectNote, updateNoteBody]);

  const acceptReview = useCallback(() => {
    const current = reviewRef.current;
    if (!current.isReviewing || !current.reviewNoteId) return;
    if (autoCleanRunIdRef.current !== 0) cancelTask();
    const target = notesRef.current.find(n => n.id === current.reviewNoteId);
    if (!target) {
      setReview(prev => ({ ...INITIAL_REVIEW, keepCase: prev.keepCase, lastUndoNoteId: prev.lastUndoNoteId, lastUndoText: prev.lastUndoText }));
      notify({ message: "This note is no longer available.", level: "warning" });
      return;
    }
    const vm = buildDiffReviewViewModel({ runs: current.runs, action: current.reviewAction, reviewMode: current.reviewMode, keepCase: current.keepCase, scopeWordCount: current.scope?.wordCount ?? 0 });
    const resolved = resolveReviewAcceptBody(target.body, current.scope, vm.finalText);
    if (!resolved.ok) {
      notify({ title: "Selection changed", message: resolved.reason, level: "warning", dedupeKey: `ai-scope-stale:${target.id}` });
      return;
    }
    const message = current.scope
      ? "Selected text updated and rendered in your note."
      : "Review accepted and rendered in your note.";
    applyWithUndo(target.id, target.body, resolved.nextBody, "Formatting applied", message);
  }, [applyWithUndo, cancelTask, notify]);

  const discardReview = useCallback(() => {
    if (autoCleanRunIdRef.current !== 0) cancelTask();
    setReview(prev => ({
      ...INITIAL_REVIEW,
      keepCase: prev.keepCase,
      lastUndoNoteId: prev.lastUndoNoteId,
      lastUndoText: prev.lastUndoText
    }));
  }, [cancelTask]);
  const closeResultPanel = useCallback(() => setResultPanel(INITIAL_RESULT_PANEL), []);

  const insertResultIntoNote = useCallback(() => {
    const current = resultRef.current;
    if (!current.noteId || !current.raw.trim()) return;
    const target = notesRef.current.find(n => n.id === current.noteId);
    if (!target) return;
    const base = target.body.trimEnd();
    updateNoteBody(target.id, base ? `${base}\n\n${current.raw.trim()}\n` : `${current.raw.trim()}\n`, { immediate: true });
    notify({ title: "Appended to note", message: "Inserted AI output at the bottom of the note.", level: "success" });
  }, [notify, updateNoteBody]);

  const replaceNoteWithResult = useCallback(() => {
    const current = resultRef.current;
    if (!current.noteId || !current.raw.trim()) return;
    const target = notesRef.current.find(n => n.id === current.noteId);
    if (!target) return;
    const prevBody = target.body || "";
    const nextBody = `${current.raw.trim()}\n`;
    setResultPanel(INITIAL_RESULT_PANEL);
    if (prevBody.trim()) {
      applyWithUndo(target.id, prevBody, nextBody, "Note replaced", "Updated the note with AI output.");
    } else {
      updateNoteBody(target.id, nextBody, { immediate: true });
      setReview(prev => ({ ...prev, lastUndoNoteId: null, lastUndoText: null }));
      notify({ title: "Note replaced", message: "Updated the note with AI output.", level: "success" });
    }
  }, [applyWithUndo, notify, updateNoteBody]);

  const backendLabel = useMemo(() => getBackendDisplayLabel(selectedBackend, providers), [selectedBackend, providers]);
  const isAiAvailable = useMemo(() => {
    if (selectedBackend.startsWith("ext:")) {
      const p = providers[selectedBackend.slice(4)];
      return Boolean(p?.baseUrl?.trim() && p?.model?.trim() && (!p.needsKey || sanitizeApiKey(p.apiKey)));
    }
    return typeof globalThis.navigator !== "undefined" && Boolean((globalThis.navigator as { gpu?: unknown }).gpu);
  }, [providers, selectedBackend]);

  const value = useMemo<AiContextValue>(
    () => ({ providers, selectedBackend, backendLabel, layaConfig, task, review, reviewView, resultPanel, isAiAvailable, setSelectedBackend, updateProvider, updateLayaConfig, resetLayaConfig, runAiAction, cancelTask, setFlagChoice, toggleFallbackDraft, setKeepCase, toggleShowAllFlags, runAutoCleanup, acceptReview, discardReview, undoLastAiEdit, closeResultPanel, insertResultIntoNote, replaceNoteWithResult, openSettings, reloadFromStorage }),
    [providers, selectedBackend, backendLabel, layaConfig, task, review, reviewView, resultPanel, isAiAvailable, setSelectedBackend, updateProvider, updateLayaConfig, resetLayaConfig, runAiAction, cancelTask, setFlagChoice, toggleFallbackDraft, setKeepCase, toggleShowAllFlags, runAutoCleanup, acceptReview, discardReview, undoLastAiEdit, closeResultPanel, insertResultIntoNote, replaceNoteWithResult, openSettings, reloadFromStorage]
  );

  return <AiContext.Provider value={value}>{children}</AiContext.Provider>;
}

export function useAi(): AiContextValue {
  const ctx = useContext(AiContext);
  if (!ctx) throw new Error("useAi must be used inside AiProvider");
  return ctx;
}
