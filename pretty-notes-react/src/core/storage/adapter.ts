import { DEFAULT_PROVIDERS } from "../ai/constants.ts";
import { DEFAULT_LAYA_CONFIG, normalizeLayaConfig } from "../ai/laya-config.ts";
import { GLOBAL_KEYS } from "./keys.ts";
import type {
  AppearanceState,
  DownloadedModelRecord,
  LayaConfig,
  NotificationPrefs,
  NotificationRecord,
  ProvidersMap,
  WebGpuFailureRecord
} from "./keys.ts";
import {
  DEFAULT_APPEARANCE,
  DEFAULT_NOTIFICATION_PREFS,
  normalizeAppearance,
  normalizeNotificationPrefs
} from "./preferences.ts";

export function loadJSON<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === "undefined") return fallback;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON<T>(key: string, value: T): boolean {
  try {
    if (typeof localStorage === "undefined") return true;
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeKey(key: string): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(key);
  } catch {
    // Ignore storage removal errors.
  }
}

export function generateId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
}

export interface DebouncedSaver<T> {
  schedule(value: T): void;
  flush(): boolean;
  cancel(): void;
  hasPending(): boolean;
}

/**
 * Debounced JSON writer with synchronous flush() for blur/unload safety.
 */
export function createDebouncedSaver<T>(
  key: string,
  delayMs = 180,
  writer: (k: string, v: T) => boolean | void = saveJSON,
  onError?: (key: string) => void
): DebouncedSaver<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending = false;
  let lastValue: T | undefined;

  const flush = (): boolean => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (!pending) return true;
    const value = lastValue as T;
    pending = false;
    lastValue = undefined;
    const ok = writer(key, value) !== false;
    if (!ok) onError?.(key);
    return ok;
  };

  return {
    schedule(value) {
      pending = true;
      lastValue = value;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    flush,
    cancel() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      pending = false;
      lastValue = undefined;
    },
    hasPending() {
      return pending;
    }
  };
}

export function loadProvidersState(): ProvidersMap {
  const stored = loadJSON<Record<string, Partial<ProvidersMap[string]>>>(
    GLOBAL_KEYS.providers,
    {}
  );
  const providers: ProvidersMap = structuredClone(DEFAULT_PROVIDERS);
  if (stored && typeof stored === "object" && !Array.isArray(stored)) {
    for (const [k, value] of Object.entries(stored)) {
      if (providers[k]) {
        providers[k] = { ...providers[k], ...(value || {}) };
      } else if (value && typeof value === "object" && typeof value.name === "string") {
        providers[k] = {
          name: value.name,
          baseUrl: value.baseUrl ?? "",
          apiKey: value.apiKey ?? "",
          model: value.model ?? "",
          needsKey: value.needsKey,
          isOllama: value.isOllama
        };
      }
    }
  }
  return providers;
}

export function loadSelectedBackend(): string {
  const val = loadJSON<unknown>(GLOBAL_KEYS.backend, "auto");
  return typeof val === "string" && val.trim() ? val : "auto";
}

export function loadLayaConfigState(): LayaConfig {
  return normalizeLayaConfig(loadJSON<unknown>(GLOBAL_KEYS.layaConfig, DEFAULT_LAYA_CONFIG));
}

export function loadAppearanceState(): AppearanceState {
  return normalizeAppearance(loadJSON<unknown>(GLOBAL_KEYS.appearance, DEFAULT_APPEARANCE));
}

export function loadNotificationPrefsState(): NotificationPrefs {
  return normalizeNotificationPrefs(
    loadJSON<unknown>(GLOBAL_KEYS.notifPrefs, DEFAULT_NOTIFICATION_PREFS)
  );
}

export function loadNotificationHistoryState(): NotificationRecord[] {
  const items = loadJSON<unknown>(GLOBAL_KEYS.notifHistory, []);
  return Array.isArray(items) ? (items.slice(0, 40) as NotificationRecord[]) : [];
}

export function loadDownloadedModelsState(): Record<string, DownloadedModelRecord> {
  const map = loadJSON<unknown>(GLOBAL_KEYS.downloadedModels, {});
  return map && typeof map === "object" && !Array.isArray(map)
    ? (map as Record<string, DownloadedModelRecord>)
    : {};
}

export function recordDownloadedModel(
  entry: Partial<DownloadedModelRecord> & { id: string }
): void {
  if (!entry?.id) return;
  const current = loadDownloadedModelsState();
  const prev = current[entry.id];
  const now = Date.now();
  current[entry.id] = {
    id: entry.id,
    key: entry.key || prev?.key || "",
    label: entry.label || prev?.label || entry.id,
    kind: entry.kind || prev?.kind || "webgpu",
    dtype: entry.dtype || prev?.dtype || "",
    totalBytes: Math.max(Number(entry.totalBytes) || 0, Number(prev?.totalBytes) || 0),
    fileCount: Math.max(Number(entry.fileCount) || 0, Number(prev?.fileCount) || 0),
    downloadedAt: prev?.downloadedAt || now,
    lastUsedAt: now
  };
  saveJSON(GLOBAL_KEYS.downloadedModels, current);
}

export function removeDownloadedModelRecord(modelId: string): void {
  if (!modelId) return;
  const current = loadDownloadedModelsState();
  delete current[modelId];
  saveJSON(GLOBAL_KEYS.downloadedModels, current);
}

export function loadWebGpuLastError(): WebGpuFailureRecord | null {
  const val = loadJSON<unknown>(GLOBAL_KEYS.webgpuLastError, null);
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as WebGpuFailureRecord)
    : null;
}

export function saveWebGpuLastError(record: WebGpuFailureRecord): void {
  if (!record || typeof record !== "object") return;
  saveJSON(GLOBAL_KEYS.webgpuLastError, record);
}

export function clearWebGpuLastError(): void {
  removeKey(GLOBAL_KEYS.webgpuLastError);
}

export function downloadText(
  filename: string,
  content: string,
  mime = "text/markdown;charset=utf-8"
): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
