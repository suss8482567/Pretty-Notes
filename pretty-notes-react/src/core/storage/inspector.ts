import { CLASSIFIER_ID, CLASSIFIER_LABEL, WEBGPU_MODELS } from "../ai/constants.ts";
import { getLayaDisplayLabel, isCustomLayaModel } from "../ai/laya-config.ts";
import {
  loadDownloadedModelsState,
  loadLayaConfigState,
  removeDownloadedModelRecord
} from "./adapter.ts";
import { GLOBAL_KEYS, NOTE_KEYS } from "./keys.ts";
import type { StorageLike } from "./keys.ts";

export interface KeyMeta {
  scope: "Global" | "Pretty notes" | "Flashcards" | "Workspace" | "Other";
  label: string;
}

const KEY_CATALOG: Record<string, KeyMeta> = {
  [GLOBAL_KEYS.appearance]: { scope: "Global", label: "Appearance & Typography" },
  [GLOBAL_KEYS.providers]: { scope: "Global", label: "External AI Providers" },
  [GLOBAL_KEYS.backend]: { scope: "Global", label: "Default AI Backend" },
  [GLOBAL_KEYS.layaConfig]: { scope: "Global", label: "Laya Router Settings" },
  [GLOBAL_KEYS.notifPrefs]: { scope: "Global", label: "Notification Preferences" },
  [GLOBAL_KEYS.notifHistory]: { scope: "Global", label: "Activity Log" },
  [GLOBAL_KEYS.downloadedModels]: { scope: "Global", label: "Downloaded AI Models Registry" },
  [GLOBAL_KEYS.webgpuLastError]: { scope: "Global", label: "Last WebGPU Diagnostic" },
  [NOTE_KEYS.notes]: { scope: "Pretty notes", label: "Notes Library" },
  [NOTE_KEYS.activeId]: { scope: "Pretty notes", label: "Active Note ID" },
  [NOTE_KEYS.customTemplates]: { scope: "Pretty notes", label: "Custom Templates" },
  [NOTE_KEYS.testTextNewNote]: { scope: "Pretty notes", label: "Test Text Target" },
  [NOTE_KEYS.recentSlash]: { scope: "Pretty notes", label: "Recent Slash Commands" },
  [NOTE_KEYS.mobileFontSize]: { scope: "Pretty notes", label: "Mobile Font Size" },
  [NOTE_KEYS.legacyDraft]: { scope: "Pretty notes", label: "Legacy Draft" }
};

export function classifyLocalStorageKey(key: string): KeyMeta {
  if (KEY_CATALOG[key]) return KEY_CATALOG[key];
  if (key.startsWith("fc_")) return { scope: "Flashcards", label: key };
  if (key.startsWith("pn_")) return { scope: "Workspace", label: key };
  return { scope: "Other", label: key };
}

export function formatBytes(bytes: number): string {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function summarizeValue(key: string, raw: string | null | undefined): string {
  if (typeof raw !== "string") return "Empty";
  try {
    const parsed: unknown = JSON.parse(raw);
    if (key === NOTE_KEYS.notes && Array.isArray(parsed)) {
      return `${parsed.length} note${parsed.length === 1 ? "" : "s"}`;
    }
    if (key === NOTE_KEYS.customTemplates && Array.isArray(parsed)) {
      return `${parsed.length} custom template${parsed.length === 1 ? "" : "s"}`;
    }
    if (key === GLOBAL_KEYS.notifHistory && Array.isArray(parsed)) {
      return `${parsed.length} event${parsed.length === 1 ? "" : "s"}`;
    }
    if (key === GLOBAL_KEYS.downloadedModels && parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const count = Object.keys(parsed).length;
      return `${count} tracked model${count === 1 ? "" : "s"}`;
    }
    if (key === GLOBAL_KEYS.webgpuLastError && parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const stage = (parsed as { stage?: string }).stage;
      return stage ? `Stage: ${stage}` : "Diagnostic snapshot";
    }
    if (Array.isArray(parsed)) return `Array (${parsed.length} items)`;
    if (parsed && typeof parsed === "object") return `${Object.keys(parsed).length} field(s)`;
    return String(parsed);
  } catch {
    return `${raw.length} chars`;
  }
}

export interface StorageInspectorEntry {
  key: string;
  scope: KeyMeta["scope"];
  label: string;
  bytes: number;
  summary: string;
  raw: string;
}

export function inspectLocalStorageEntries(
  storage: StorageLike | undefined = globalThis.localStorage
): { entries: StorageInspectorEntry[]; totalBytes: number; totalKeys: number } {
  if (!storage) return { entries: [], totalBytes: 0, totalKeys: 0 };
  const entries: StorageInspectorEntry[] = [];
  let totalBytes = 0;

  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key) continue;
    const raw = storage.getItem(key) ?? "";
    const bytes = (key.length + raw.length) * 2;
    totalBytes += bytes;
    const meta = classifyLocalStorageKey(key);
    entries.push({
      key,
      scope: meta.scope,
      label: meta.label,
      bytes,
      summary: summarizeValue(key, raw),
      raw
    });
  }

  const scopeOrder: Record<KeyMeta["scope"], number> = {
    Global: 0,
    "Pretty notes": 1,
    Flashcards: 2,
    Workspace: 3,
    Other: 4
  };
  entries.sort(
    (a, b) => (scopeOrder[a.scope] ?? 9) - (scopeOrder[b.scope] ?? 9) || a.key.localeCompare(b.key)
  );

  return { entries, totalBytes, totalKeys: entries.length };
}

export interface KnownModelEntry {
  id: string;
  key: string;
  label: string;
  kind: "webgpu" | "classifier";
}

export function getKnownModelCatalog(): KnownModelEntry[] {
  const list: KnownModelEntry[] = [
    ...Object.entries(WEBGPU_MODELS).map(([key, m]) => ({
      id: m.id,
      key,
      label: m.label,
      kind: "webgpu" as const
    })),
    {
      id: CLASSIFIER_ID,
      key: "classifier",
      label: CLASSIFIER_LABEL,
      kind: "classifier" as const
    }
  ];
  const layaCfg = loadLayaConfigState();
  if (isCustomLayaModel(layaCfg)) {
    list.push({
      id: layaCfg.modelId,
      key: "classifier",
      label: getLayaDisplayLabel(layaCfg),
      kind: "classifier"
    });
  }
  return list;
}

export interface ModelCacheSnapshot {
  id: string;
  key: string;
  label: string;
  kind: string;
  dtype: string;
  isDownloaded: boolean;
  cachedFiles: number;
  bytes: number;
  lastUsedAt: number;
  urls: Array<{ cacheName: string; url: string }>;
}

export async function inspectModelCaches(): Promise<{
  cacheAvailable: boolean;
  cacheTotalBytes: number;
  storageEstimate: { usage: number; quota: number } | null;
  models: ModelCacheSnapshot[];
}> {
  const tracked = loadDownloadedModelsState();
  const catalog = getKnownModelCatalog();
  const cacheEntriesByModel = new Map<
    string,
    {
      cacheNames: Set<string>;
      cachedFiles: number;
      cachedBytes: number;
      urls: Array<{ cacheName: string; url: string }>;
    }
  >();
  let cacheTotalBytes = 0;
  let cacheAvailable = false;

  if (typeof globalThis.caches !== "undefined") {
    try {
      cacheAvailable = true;
      const cacheNames = await caches.keys();
      for (const cacheName of cacheNames) {
        const cache = await caches.open(cacheName);
        const requests = await cache.keys();
        for (const req of requests) {
          const url = req.url || "";
          const matched = catalog.find(m => url.includes(m.id));
          if (!matched && !cacheName.includes("transformers")) continue;

          let size = 0;
          try {
            const resp = await cache.match(req);
            const cl = Number(resp?.headers?.get("content-length") || 0);
            if (cl > 0) size = cl;
          } catch {
            // Ignore opaque response header errors.
          }

          const targetId = matched?.id || cacheName;
          const bucket = cacheEntriesByModel.get(targetId) || {
            cacheNames: new Set<string>(),
            cachedFiles: 0,
            cachedBytes: 0,
            urls: []
          };
          bucket.cacheNames.add(cacheName);
          bucket.cachedFiles += 1;
          bucket.cachedBytes += size;
          bucket.urls.push({ cacheName, url });
          cacheEntriesByModel.set(targetId, bucket);
          cacheTotalBytes += size;
        }
      }
    } catch {
      cacheAvailable = false;
    }
  }

  let storageEstimate: { usage: number; quota: number } | null = null;
  if (typeof globalThis.navigator?.storage?.estimate === "function") {
    try {
      const est = await navigator.storage.estimate();
      storageEstimate = {
        usage: Number(est.usage) || 0,
        quota: Number(est.quota) || 0
      };
    } catch {
      storageEstimate = null;
    }
  }

  const allIds = new Set([...catalog.map(c => c.id), ...Object.keys(tracked)]);
  const models: ModelCacheSnapshot[] = [...allIds].map(id => {
    const cat = catalog.find(c => c.id === id);
    const rec = tracked[id] ?? null;
    const cached = cacheEntriesByModel.get(id) ?? null;
    const isDownloaded = Boolean(rec || (cached && cached.cachedFiles > 0));
    const displayBytes = Math.max(Number(cached?.cachedBytes) || 0, Number(rec?.totalBytes) || 0);
    return {
      id,
      key: cat?.key || rec?.key || "",
      label: cat?.label || rec?.label || id,
      kind: cat?.kind || rec?.kind || "webgpu",
      dtype: rec?.dtype || "",
      isDownloaded,
      cachedFiles: cached?.cachedFiles || rec?.fileCount || 0,
      bytes: displayBytes,
      lastUsedAt: rec?.lastUsedAt || 0,
      urls: cached?.urls || []
    };
  });

  return { cacheAvailable, cacheTotalBytes, storageEstimate, models };
}

export async function purgeModelFromStorage(modelId: string): Promise<number> {
  removeDownloadedModelRecord(modelId);
  if (typeof globalThis.caches === "undefined") return 0;
  let removed = 0;
  const cacheNames = await caches.keys();
  for (const cacheName of cacheNames) {
    const cache = await caches.open(cacheName);
    const requests = await cache.keys();
    for (const req of requests) {
      if ((req.url || "").includes(modelId)) {
        const ok = await cache.delete(req);
        if (ok) removed += 1;
      }
    }
  }
  return removed;
}

export function buildStorageBackupJson(
  storage: StorageLike | undefined = globalThis.localStorage
): string {
  const data: Record<string, unknown> = {};
  if (storage) {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key) continue;
      const raw = storage.getItem(key);
      try {
        data[key] = raw ? JSON.parse(raw) : raw;
      } catch {
        data[key] = raw;
      }
    }
  }
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      origin: globalThis.location?.origin || "",
      localStorage: data
    },
    null,
    2
  );
}
