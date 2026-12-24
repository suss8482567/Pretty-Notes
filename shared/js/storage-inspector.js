import { CLASSIFIER_ID, CLASSIFIER_LABEL, WEBGPU_MODELS } from "./ai-constants.js";
import { getLayaDisplayLabel, isCustomLayaModel } from "./laya-config.js";
import { GLOBAL_KEYS, loadDownloadedModelsState, loadLayaConfigState, removeDownloadedModelRecord } from "./storage.js";

const KEY_CATALOG = {
  [GLOBAL_KEYS.appearance]: { scope: "Global", label: "Appearance & Typography" },
  [GLOBAL_KEYS.providers]: { scope: "Global", label: "External AI Providers" },
  [GLOBAL_KEYS.backend]: { scope: "Global", label: "Default AI Backend" },
  [GLOBAL_KEYS.layaConfig]: { scope: "Global", label: "Laya Router Settings" },
  [GLOBAL_KEYS.notifPrefs]: { scope: "Global", label: "Notification Preferences" },
  [GLOBAL_KEYS.notifHistory]: { scope: "Global", label: "Activity Log" },
  [GLOBAL_KEYS.downloadedModels]: { scope: "Global", label: "Downloaded AI Models Registry" },
  [GLOBAL_KEYS.webgpuLastError]: { scope: "Global", label: "Last WebGPU Diagnostic" },
  pn_notes: { scope: "Pretty notes", label: "Notes Library" },
  pn_active_id: { scope: "Pretty notes", label: "Active Note ID" },
  pn_custom_templates: { scope: "Pretty notes", label: "Custom Templates" },
  pn_test_text_new_note: { scope: "Pretty notes", label: "Test Text Target" },
  note: { scope: "Pretty notes", label: "Legacy Draft" }
};

export function classifyLocalStorageKey(key) {
  if (KEY_CATALOG[key]) return KEY_CATALOG[key];
  if (key.startsWith("fc_")) return { scope: "Flashcards", label: key };
  if (key.startsWith("pn_")) return { scope: "Workspace", label: key };
  return { scope: "Other", label: key };
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function summarizeValue(key, raw) {
  if (typeof raw !== "string") return "Empty";
  try {
    const parsed = JSON.parse(raw);
    if (key === "pn_notes" && Array.isArray(parsed)) {
      return `${parsed.length} note${parsed.length === 1 ? "" : "s"}`;
    }
    if (key === "pn_custom_templates" && Array.isArray(parsed)) {
      return `${parsed.length} custom template${parsed.length === 1 ? "" : "s"}`;
    }
    if (key === GLOBAL_KEYS.notifHistory && Array.isArray(parsed)) {
      return `${parsed.length} event${parsed.length === 1 ? "" : "s"}`;
    }
    if (key === GLOBAL_KEYS.downloadedModels && parsed && typeof parsed === "object") {
      const count = Object.keys(parsed).length;
      return `${count} tracked model${count === 1 ? "" : "s"}`;
    }
    if (key === GLOBAL_KEYS.webgpuLastError && parsed && typeof parsed === "object") {
      return parsed.stage ? `Stage: ${parsed.stage}` : "Diagnostic snapshot";
    }
    if (Array.isArray(parsed)) return `Array (${parsed.length} items)`;
    if (parsed && typeof parsed === "object") return `${Object.keys(parsed).length} field(s)`;
    return String(parsed);
  } catch {
    return `${raw.length} chars`;
  }
}

export function inspectLocalStorageEntries(storage = globalThis.localStorage) {
  if (!storage) return { entries: [], totalBytes: 0, totalKeys: 0 };
  const entries = [];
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

  const scopeOrder = { Global: 0, "Pretty notes": 1, Flashcards: 2, Workspace: 3, Other: 4 };
  entries.sort((a, b) => (scopeOrder[a.scope] ?? 9) - (scopeOrder[b.scope] ?? 9) || a.key.localeCompare(b.key));

  return {
    entries,
    totalBytes,
    totalKeys: entries.length
  };
}

export function getKnownModelCatalog() {
  const list = [
    ...Object.entries(WEBGPU_MODELS).map(([key, m]) => ({
      id: m.id,
      key,
      label: m.label,
      kind: "webgpu"
    })),
    {
      id: CLASSIFIER_ID,
      key: "classifier",
      label: CLASSIFIER_LABEL,
      kind: "classifier"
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

export async function inspectModelCaches() {
  const tracked = loadDownloadedModelsState();
  const catalog = getKnownModelCatalog();
  const cacheEntriesByModel = new Map();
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
            cacheNames: new Set(),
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

  let storageEstimate = null;
  if (globalThis.navigator?.storage?.estimate) {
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

  const allIds = new Set([
    ...catalog.map(c => c.id),
    ...Object.keys(tracked)
  ]);

  const models = [...allIds].map(id => {
    const cat = catalog.find(c => c.id === id);
    const rec = tracked[id] || null;
    const cached = cacheEntriesByModel.get(id) || null;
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

  return {
    cacheAvailable,
    cacheTotalBytes,
    storageEstimate,
    models
  };
}

export async function purgeModelFromStorage(modelId) {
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

export function buildStorageBackupJson(storage = globalThis.localStorage) {
  const data = {};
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
  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    origin: globalThis.location?.origin || "",
    localStorage: data
  }, null, 2);
}
