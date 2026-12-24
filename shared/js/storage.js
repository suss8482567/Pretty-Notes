import { DEFAULT_PROVIDERS } from "./ai-constants.js";
import { DEFAULT_LAYA_CONFIG, normalizeLayaConfig } from "./laya-config.js";
import {
  DEFAULT_APPEARANCE,
  DEFAULT_NOTIFICATION_PREFS,
  normalizeAppearance,
  normalizeNotificationPrefs
} from "./preferences.js";

export const GLOBAL_KEYS = {
  appearance: "pn_appearance",
  providers: "pn_providers",
  backend: "pn_backend",
  layaConfig: "pn_laya_config",
  notifPrefs: "pn_notif_prefs",
  notifHistory: "pn_notif_history",
  downloadedModels: "pn_downloaded_models",
  webgpuLastError: "pn_webgpu_last_error"
};

export function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota or private-browsing storage errors.
  }
}

export function generateId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadProvidersState() {
  const providers = loadJSON(GLOBAL_KEYS.providers, structuredClone(DEFAULT_PROVIDERS));
  for (const [k, def] of Object.entries(DEFAULT_PROVIDERS)) {
    providers[k] = { ...def, ...(providers[k] || {}) };
  }
  return providers;
}

export function loadSelectedBackend() {
  const val = loadJSON(GLOBAL_KEYS.backend, "auto");
  return typeof val === "string" && val.trim() ? val : "auto";
}

export function loadLayaConfigState() {
  return normalizeLayaConfig(loadJSON(GLOBAL_KEYS.layaConfig, DEFAULT_LAYA_CONFIG));
}

export function loadAppearanceState() {
  return normalizeAppearance(loadJSON(GLOBAL_KEYS.appearance, DEFAULT_APPEARANCE));
}

export function loadNotificationPrefsState() {
  return normalizeNotificationPrefs(loadJSON(GLOBAL_KEYS.notifPrefs, DEFAULT_NOTIFICATION_PREFS));
}

export function loadNotificationHistoryState() {
  const items = loadJSON(GLOBAL_KEYS.notifHistory, []);
  return Array.isArray(items) ? items.slice(0, 40) : [];
}

export function loadDownloadedModelsState() {
  const map = loadJSON(GLOBAL_KEYS.downloadedModels, {});
  return map && typeof map === "object" && !Array.isArray(map) ? map : {};
}

export function recordDownloadedModel(entry) {
  if (!entry?.id) return;
  const current = loadDownloadedModelsState();
  const prev = current[entry.id] || {};
  const now = Date.now();
  current[entry.id] = {
    id: entry.id,
    key: entry.key || prev.key || "",
    label: entry.label || prev.label || entry.id,
    kind: entry.kind || prev.kind || "webgpu",
    dtype: entry.dtype || prev.dtype || "",
    totalBytes: Math.max(Number(entry.totalBytes) || 0, Number(prev.totalBytes) || 0),
    fileCount: Math.max(Number(entry.fileCount) || 0, Number(prev.fileCount) || 0),
    downloadedAt: prev.downloadedAt || now,
    lastUsedAt: now
  };
  saveJSON(GLOBAL_KEYS.downloadedModels, current);
}

export function removeDownloadedModelRecord(modelId) {
  if (!modelId) return;
  const current = loadDownloadedModelsState();
  delete current[modelId];
  saveJSON(GLOBAL_KEYS.downloadedModels, current);
}

export function loadWebGpuLastError() {
  const val = loadJSON(GLOBAL_KEYS.webgpuLastError, null);
  return val && typeof val === "object" && !Array.isArray(val) ? val : null;
}

export function saveWebGpuLastError(record) {
  if (!record || typeof record !== "object") return;
  saveJSON(GLOBAL_KEYS.webgpuLastError, record);
}

export function clearWebGpuLastError() {
  try {
    localStorage.removeItem(GLOBAL_KEYS.webgpuLastError);
  } catch {
    // Ignore storage removal errors.
  }
}

export function downloadText(filename, content, mime = "text/markdown;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
