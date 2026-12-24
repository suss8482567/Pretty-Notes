import { getBackendDisplayLabel } from "./ai-runtime.js";
import { DEFAULT_PROVIDERS } from "./ai-constants.js";
import { DEFAULT_LAYA_CONFIG, getLayaDisplayLabel, normalizeLayaConfig } from "./laya-config.js";
import {
  DEFAULT_APPEARANCE,
  DEFAULT_NOTIFICATION_PREFS,
  PALETTE_SWATCHES,
  formatRelativeTime,
  normalizeAppearance,
  normalizeNotificationPrefs
} from "./preferences.js";

function readJsonFromGetter(getItem, key, fallback) {
  try {
    const raw = getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function defaultStorageGetter(key) {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function countWords(text) {
  const trimmed = (text || "").trim();
  if (!trimmed) return 0;
  const m = trimmed.match(/\S+/g);
  return m ? m.length : 0;
}

function deriveNoteTitle(body) {
  const line = (body || "").split("\n").find(l => l.trim());
  return line ? line.replace(/^#+\s*/, "").trim().slice(0, 42) || "Untitled note" : "Untitled note";
}

export const WORKSPACE_APPS = [
  {
    id: "pretty-notes",
    name: "Pretty notes",
    href: "./pretty-notes/",
    icon: "brand",
    status: "ready",
    description: "Block-based Markdown notes with inline visual tables, task checklists, Mermaid diagrams, templates, and word-fidelity AI diff review."
  },
  {
    id: "flashcards",
    name: "Flashcards",
    href: null,
    icon: "cards",
    status: "planned",
    description: "Spaced-repetition study decks built on the same WebGPU/external AI router, reading typography, palette tokens, and toast center."
  }
];

export function summarizeWorkspaceApps(getItem = defaultStorageGetter, now = Date.now()) {
  const notes = readJsonFromGetter(getItem, "pn_notes", null);
  const activeId = readJsonFromGetter(getItem, "pn_active_id", null);

  return WORKSPACE_APPS.map(app => {
    if (app.id === "pretty-notes") {
      if (!Array.isArray(notes) || !notes.length) {
        return {
          ...app,
          metaSummary: "Starter pack ready · Local browser storage",
          detailText: "2 starter notes included on first launch"
        };
      }
      const totalWords = notes.reduce((sum, n) => sum + countWords(n.body), 0);
      const latestTs = notes.reduce((max, n) => Math.max(max, Number(n.updatedAt) || 0), 0);
      const activeNote = notes.find(n => n.id === activeId) || notes[0];
      const activeTitle = deriveNoteTitle(activeNote?.body);
      const noteLabel = `${notes.length} note${notes.length === 1 ? "" : "s"}`;
      const wordLabel = `${totalWords.toLocaleString()} word${totalWords === 1 ? "" : "s"}`;
      const updatedLabel = latestTs ? `Updated ${formatRelativeTime(latestTs, now)}` : "Saved locally";

      return {
        ...app,
        metaSummary: `${noteLabel} · ${wordLabel} · ${updatedLabel}`,
        detailText: `Active note: ${activeTitle}`
      };
    }

    return {
      ...app,
      metaSummary: "Planned workspace app · Shared foundation ready",
      detailText: "Inherits AI backend, provider keys, theme, and notifications"
    };
  });
}

export function summarizeGlobalConfig(getItem = defaultStorageGetter) {
  const rawProviders = readJsonFromGetter(getItem, "pn_providers", {});
  const providers = {};
  for (const [k, def] of Object.entries(DEFAULT_PROVIDERS)) {
    providers[k] = { ...def, ...(rawProviders?.[k] || {}) };
  }
  const rawBackend = readJsonFromGetter(getItem, "pn_backend", "auto");
  const selectedBackend = typeof rawBackend === "string" && rawBackend.trim() ? rawBackend : "auto";
  const appearance = normalizeAppearance(readJsonFromGetter(getItem, "pn_appearance", DEFAULT_APPEARANCE));
  const notifPrefs = normalizeNotificationPrefs(readJsonFromGetter(getItem, "pn_notif_prefs", DEFAULT_NOTIFICATION_PREFS));
  const downloadedModels = readJsonFromGetter(getItem, "pn_downloaded_models", {});
  const modelCount = downloadedModels && typeof downloadedModels === "object"
    ? Object.keys(downloadedModels).length
    : 0;

  const configuredProviders = Object.values(providers).filter(p => (
    (!p.needsKey || Boolean(p.apiKey?.trim())) && Boolean(p.model?.trim())
  )).length;

  const paletteLabel = PALETTE_SWATCHES[appearance.palette]?.label || "Paper";
  const schemeLabel = appearance.colorScheme === "system"
    ? "System"
    : appearance.colorScheme === "dark"
      ? "Dark"
      : "Light";

  const layaCfg = normalizeLayaConfig(readJsonFromGetter(getItem, "pn_laya_config", DEFAULT_LAYA_CONFIG));

  return {
    backendLabel: getBackendDisplayLabel(selectedBackend, providers),
    layaLabel: getLayaDisplayLabel(layaCfg),
    themeLabel: `${paletteLabel} · ${schemeLabel} · ${appearance.fontSize}px`,
    providersLabel: `${configuredProviders} external ready`,
    notificationsLabel: notifPrefs.toastsEnabled ? `Toasts on (${notifPrefs.position})` : "Toasts muted",
    storageLabel: `${modelCount} model${modelCount === 1 ? "" : "s"} tracked`
  };
}
