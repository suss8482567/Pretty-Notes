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
import { getBackendDisplayLabel } from "../core/ai/routing.ts";
import { sanitizeApiKey } from "../core/ai/ollama-config.ts";

export interface AiTaskState {
  busy: boolean;
  label: string;
  status: string;
  progress: number | null;
  noteId: string | null;
  streamingText: string;
  error: string | null;
  requestId: number;
}

export type DiffReviewMode = "pretty" | "polish" | "proofread" | "template" | "selection";

export interface DiffReviewState {
  isReviewing: boolean;
  reviewNoteId: string | null;
  prevText: string;
  finalText: string;
  rawModelOutput: string;
  reviewMode: DiffReviewMode;
  showAllFlags: boolean;
  lastUndoNoteId: string | null;
  lastUndoText: string | null;
}

const INITIAL_TASK: AiTaskState = {
  busy: false,
  label: "",
  status: "",
  progress: null,
  noteId: null,
  streamingText: "",
  error: null,
  requestId: 0
};

const INITIAL_REVIEW: DiffReviewState = {
  isReviewing: false,
  reviewNoteId: null,
  prevText: "",
  finalText: "",
  rawModelOutput: "",
  reviewMode: "pretty",
  showAllFlags: false,
  lastUndoNoteId: null,
  lastUndoText: null
};

export interface AiContextValue {
  providers: ProvidersMap;
  selectedBackend: string;
  backendLabel: string;
  layaConfig: LayaConfig;
  task: AiTaskState;
  review: DiffReviewState;
  isAiAvailable: boolean;
  setSelectedBackend: (backend: string) => void;
  updateProvider: (key: string, patch: Partial<ProviderConfig>) => void;
  updateLayaConfig: (patch: Partial<LayaConfig>) => void;
  resetLayaConfig: () => void;
  beginTask: (label: string, noteId: string | null) => { requestId: number; signal: AbortSignal };
  updateTaskProgress: (requestId: number, patch: Partial<Pick<AiTaskState, "status" | "progress" | "streamingText">>) => void;
  finishTask: (requestId: number, error?: string | null) => void;
  cancelTask: () => void;
  startReview: (input: { noteId: string; prevText: string; finalText: string; rawModelOutput?: string; mode: DiffReviewMode }) => void;
  setReviewMode: (mode: DiffReviewMode) => void;
  toggleShowAllFlags: () => void;
  recordUndoSnapshot: (noteId: string, prevText: string) => void;
  clearReview: () => void;
}

const AiContext = createContext<AiContextValue | null>(null);

export function AiProvider({ children }: { children: ReactNode }) {
  const [providers, setProviders] = useState<ProvidersMap>(() => loadProvidersState());
  const [selectedBackend, setSelectedBackendState] = useState<string>(() => loadSelectedBackend());
  const [layaConfig, setLayaConfig] = useState<LayaConfig>(() => loadLayaConfigState());
  const [task, setTask] = useState<AiTaskState>(INITIAL_TASK);
  const [review, setReview] = useState<DiffReviewState>(INITIAL_REVIEW);

  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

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

  const beginTask = useCallback((label: string, noteId: string | null) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = ++requestIdRef.current;
    setTask({
      busy: true,
      label,
      status: "Starting…",
      progress: null,
      noteId,
      streamingText: "",
      error: null,
      requestId
    });
    return { requestId, signal: controller.signal };
  }, []);

  const updateTaskProgress = useCallback(
    (requestId: number, patch: Partial<Pick<AiTaskState, "status" | "progress" | "streamingText">>) => {
      setTask(prev => (prev.requestId === requestId ? { ...prev, ...patch } : prev));
    },
    []
  );

  const finishTask = useCallback((requestId: number, error: string | null = null) => {
    setTask(prev =>
      prev.requestId === requestId
        ? { ...prev, busy: false, error, status: error ? "" : prev.status }
        : prev
    );
    if (requestIdRef.current === requestId) abortRef.current = null;
  }, []);

  const cancelTask = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    requestIdRef.current += 1;
    setTask(INITIAL_TASK);
  }, []);

  const startReview = useCallback(
    (input: {
      noteId: string;
      prevText: string;
      finalText: string;
      rawModelOutput?: string;
      mode: DiffReviewMode;
    }) => {
      setReview(prev => ({
        ...prev,
        isReviewing: true,
        reviewNoteId: input.noteId,
        prevText: input.prevText,
        finalText: input.finalText,
        rawModelOutput: input.rawModelOutput ?? "",
        reviewMode: input.mode,
        showAllFlags: false
      }));
    },
    []
  );

  const setReviewMode = useCallback((mode: DiffReviewMode) => {
    setReview(prev => ({ ...prev, reviewMode: mode }));
  }, []);

  const toggleShowAllFlags = useCallback(() => {
    setReview(prev => ({ ...prev, showAllFlags: !prev.showAllFlags }));
  }, []);

  const recordUndoSnapshot = useCallback((noteId: string, prevText: string) => {
    setReview(prev => ({ ...prev, lastUndoNoteId: noteId, lastUndoText: prevText }));
  }, []);

  const clearReview = useCallback(() => {
    setReview(prev => ({
      ...INITIAL_REVIEW,
      lastUndoNoteId: prev.lastUndoNoteId,
      lastUndoText: prev.lastUndoText
    }));
  }, []);

  const backendLabel = useMemo(
    () => getBackendDisplayLabel(selectedBackend, providers),
    [selectedBackend, providers]
  );

  const isAiAvailable = useMemo(() => {
    if (selectedBackend.startsWith("ext:")) {
      const p = providers[selectedBackend.slice(4)];
      if (!p || !p.baseUrl?.trim() || !p.model?.trim()) return false;
      if (p.needsKey && !sanitizeApiKey(p.apiKey)) return false;
      return true;
    }
    return typeof globalThis.navigator !== "undefined" && Boolean((globalThis.navigator as { gpu?: unknown }).gpu);
  }, [providers, selectedBackend]);

  const value = useMemo<AiContextValue>(
    () => ({
      providers,
      selectedBackend,
      backendLabel,
      layaConfig,
      task,
      review,
      isAiAvailable,
      setSelectedBackend,
      updateProvider,
      updateLayaConfig,
      resetLayaConfig,
      beginTask,
      updateTaskProgress,
      finishTask,
      cancelTask,
      startReview,
      setReviewMode,
      toggleShowAllFlags,
      recordUndoSnapshot,
      clearReview
    }),
    [
      providers,
      selectedBackend,
      backendLabel,
      layaConfig,
      task,
      review,
      isAiAvailable,
      setSelectedBackend,
      updateProvider,
      updateLayaConfig,
      resetLayaConfig,
      beginTask,
      updateTaskProgress,
      finishTask,
      cancelTask,
      startReview,
      setReviewMode,
      toggleShowAllFlags,
      recordUndoSnapshot,
      clearReview
    ]
  );

  return <AiContext.Provider value={value}>{children}</AiContext.Provider>;
}

export function useAi(): AiContextValue {
  const ctx = useContext(AiContext);
  if (!ctx) throw new Error("useAi must be used inside AiProvider");
  return ctx;
}
