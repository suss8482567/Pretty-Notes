import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { GLOBAL_KEYS } from "../core/storage/keys.ts";
import type {
  NotificationPrefs,
  NotificationRecord,
  ToastLevel
} from "../core/storage/keys.ts";
import {
  generateId,
  loadNotificationHistoryState,
  loadNotificationPrefsState,
  saveJSON
} from "../core/storage/adapter.ts";
import {
  getToastDurationMs,
  normalizeNotificationPrefs
} from "../core/storage/preferences.ts";
import {
  computeRemainingMs,
  findDuplicateToastIndex,
  normalizeDedupeKey
} from "../core/data/toast-deck.ts";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface NotifyPayload {
  level?: ToastLevel;
  title?: string;
  message: string;
  details?: string;
  source?: string;
  dedupeKey?: string;
  action?: ToastAction;
  silentToast?: boolean;
  sticky?: boolean;
}

export interface ActiveToast {
  id: string;
  level: ToastLevel;
  title: string;
  message: string;
  details?: string;
  dedupeKey: string;
  action?: ToastAction;
  createdAt: number;
  updatedAt: number;
  durationMs: number;
  remainingMs: number;
  startedAt: number;
  paused: boolean;
  count: number;
}

export interface NotificationsContextValue {
  prefs: NotificationPrefs;
  history: NotificationRecord[];
  toasts: ActiveToast[];
  announcement: string;
  notify: (payload: NotifyPayload) => void;
  dismissToast: (id: string) => void;
  pauseToast: (id: string) => void;
  resumeToast: (id: string) => void;
  updatePrefs: (patch: Partial<NotificationPrefs>) => void;
  clearHistory: () => void;
  setIsEditing: (editing: boolean) => void;
  reloadFromStorage: () => void;
}

const MAX_ACTIVE_TOASTS = 6;
const MAX_HISTORY = 40;

let sharedAudioContext: AudioContext | null = null;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioContext || sharedAudioContext.state === "closed") {
    sharedAudioContext = new AudioCtx();
  }
  if (sharedAudioContext.state === "suspended") {
    void sharedAudioContext.resume().catch(() => {});
  }
  return sharedAudioContext;
}

function playGentleTone(level: ToastLevel): void {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = level === "error" ? 260 : level === "warning" ? 392 : 523.25;
    gain.gain.value = 0.03;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.16);
    osc.stop(ctx.currentTime + 0.17);
  } catch {
    // Ignore blocked audio contexts.
  }
}

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefsState());
  const [history, setHistory] = useState<NotificationRecord[]>(() => loadNotificationHistoryState());
  const [toasts, setToasts] = useState<ActiveToast[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const isEditingRef = useRef(false);
  const historyDirtyRef = useRef(false);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    if (!historyDirtyRef.current) return;
    historyDirtyRef.current = false;
    saveJSON(GLOBAL_KEYS.notifHistory, history);
  }, [history]);

  const clearTimer = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing) {
      clearTimeout(existing);
      timersRef.current.delete(id);
    }
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearTimer(id);
      setToasts(prev => prev.filter(t => t.id !== id));
    },
    [clearTimer]
  );

  const scheduleTimer = useCallback(
    (id: string, delayMs: number) => {
      clearTimer(id);
      if (delayMs <= 0) return;
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setToasts(prev => prev.filter(t => t.id !== id));
      }, delayMs);
      timersRef.current.set(id, timer);
    },
    [clearTimer]
  );

  const pauseToast = useCallback(
    (id: string) => {
      clearTimer(id);
      const now = Date.now();
      setToasts(prev =>
        prev.map(t =>
          t.id === id && !t.paused
            ? {
                ...t,
                paused: true,
                remainingMs: t.durationMs > 0 ? computeRemainingMs(t.remainingMs, t.startedAt, now) : 0
              }
            : t
        )
      );
    },
    [clearTimer]
  );

  const resumeToast = useCallback(
    (id: string) => {
      const now = Date.now();
      setToasts(prev =>
        prev.map(t => {
          if (t.id !== id || !t.paused) return t;
          if (t.remainingMs > 0) scheduleTimer(id, t.remainingMs);
          return { ...t, paused: false, startedAt: now };
        })
      );
    },
    [scheduleTimer]
  );

  const notify = useCallback(
    (payload: NotifyPayload) => {
      const level: ToastLevel = payload.level ?? "info";
      const title = (payload.title || "").trim();
      const message = String(payload.message || "").trim();
      if (!message) return;
      const now = Date.now();
      const currentPrefs = prefsRef.current;

      const record: NotificationRecord = {
        id: generateId(),
        level,
        title,
        message,
        ...(payload.details ? { details: payload.details } : {}),
        ...(payload.source ? { source: payload.source } : {}),
        ts: now
      };
      historyDirtyRef.current = true;
      setHistory(prev => [record, ...prev].slice(0, MAX_HISTORY));

      setAnnouncement(title ? `${title}: ${message}` : message);
      if (currentPrefs.soundEnabled) playGentleTone(level);

      const suppress =
        payload.silentToast ||
        !currentPrefs.toastsEnabled ||
        (currentPrefs.suppressInWriteMode && isEditingRef.current && level !== "error");
      if (suppress) return;

      const durationMs = payload.sticky ? 0 : getToastDurationMs(level, currentPrefs.duration);
      const dedupeKey = normalizeDedupeKey({ dedupeKey: payload.dedupeKey, level, title, message });

      setToasts(prev => {
        const dupIdx = findDuplicateToastIndex(prev, { dedupeKey: payload.dedupeKey, level, title, message }, now);
        if (dupIdx >= 0) {
          const existing = prev[dupIdx];
          const refreshed: ActiveToast = {
            ...existing,
            title,
            message,
            action: payload.action ?? existing.action,
            updatedAt: now,
            durationMs,
            remainingMs: durationMs,
            startedAt: now,
            paused: false,
            count: existing.count + 1
          };
          const without = prev.filter((_, i) => i !== dupIdx);
          if (durationMs > 0) scheduleTimer(refreshed.id, durationMs);
          else clearTimer(refreshed.id);
          return [...without, refreshed].slice(-MAX_ACTIVE_TOASTS);
        }

        const nextToast: ActiveToast = {
          id: record.id,
          level,
          title,
          message,
          details: payload.details,
          dedupeKey,
          action: payload.action,
          createdAt: now,
          updatedAt: now,
          durationMs,
          remainingMs: durationMs,
          startedAt: now,
          paused: false,
          count: 1
        };
        if (durationMs > 0) scheduleTimer(nextToast.id, durationMs);
        const merged = [...prev, nextToast];
        if (merged.length > MAX_ACTIVE_TOASTS) {
          const dropped = merged.slice(0, merged.length - MAX_ACTIVE_TOASTS);
          dropped.forEach(d => clearTimer(d.id));
          return merged.slice(-MAX_ACTIVE_TOASTS);
        }
        return merged;
      });
    },
    [clearTimer, scheduleTimer]
  );

  const updatePrefs = useCallback((patch: Partial<NotificationPrefs>) => {
    setPrefs(prev => {
      const next = normalizeNotificationPrefs({ ...prev, ...patch });
      saveJSON(GLOBAL_KEYS.notifPrefs, next);
      return next;
    });
  }, []);

  const clearHistory = useCallback(() => {
    historyDirtyRef.current = true;
    setHistory([]);
  }, []);

  const setIsEditing = useCallback((editing: boolean) => {
    isEditingRef.current = editing;
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === GLOBAL_KEYS.notifPrefs || e.key === null) {
        setPrefs(loadNotificationPrefsState());
      }
      if (e.key === GLOBAL_KEYS.notifHistory || e.key === null) {
        setHistory(loadNotificationHistoryState());
      }
    };
    const onPageShow = () => {
      setPrefs(loadNotificationPrefsState());
      setHistory(loadNotificationHistoryState());
    };
    const onVisibilityChange = () => {
      const hidden = document.visibilityState === "hidden";
      const now = Date.now();
      if (hidden) {
        setToasts(prev =>
          prev.map(t => {
            if (t.paused || t.durationMs <= 0) return t;
            clearTimer(t.id);
            return { ...t, paused: true, remainingMs: computeRemainingMs(t.remainingMs, t.startedAt, now) };
          })
        );
      } else {
        setToasts(prev =>
          prev.map(t => {
            if (!t.paused || t.remainingMs <= 0) return t;
            scheduleTimer(t.id, t.remainingMs);
            return { ...t, paused: false, startedAt: now };
          })
        );
      }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      timersRef.current.forEach(t => clearTimeout(t));
      timersRef.current.clear();
    };
  }, [clearTimer, scheduleTimer]);

  const reloadFromStorage = useCallback(() => {
    setPrefs(loadNotificationPrefsState());
    setHistory(loadNotificationHistoryState());
  }, []);

  const value = useMemo<NotificationsContextValue>(
    () => ({
      prefs,
      history,
      toasts,
      announcement,
      notify,
      dismissToast,
      pauseToast,
      resumeToast,
      updatePrefs,
      clearHistory,
      setIsEditing,
      reloadFromStorage
    }),
    [prefs, history, toasts, announcement, notify, dismissToast, pauseToast, resumeToast, updatePrefs, clearHistory, setIsEditing, reloadFromStorage]
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsContextValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error("useNotifications must be used inside NotificationsProvider");
  return ctx;
}
