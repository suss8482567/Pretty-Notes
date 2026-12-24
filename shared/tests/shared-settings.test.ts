import test from "node:test";
import assert from "node:assert/strict";
import { checkAborted, getBackendDisplayLabel, raceWithAbort } from "../js/ai-runtime.js";
import { summarizeGlobalConfig, summarizeWorkspaceApps } from "../js/app-registry.js";
import { DEFAULT_APPEARANCE, normalizeAppearance } from "../js/preferences.js";
import {
  buildStorageBackupJson,
  classifyLocalStorageKey,
  formatBytes,
  getKnownModelCatalog,
  inspectLocalStorageEntries,
  summarizeValue
} from "../js/storage-inspector.js";

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
  return {
    get length() {
      return map.size;
    },
    key(idx) {
      return [...map.keys()][idx] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    }
  };
}

test("normalizeAppearance defaults transparency to system and accepts solid", () => {
  assert.equal(DEFAULT_APPEARANCE.transparency, "system");
  assert.equal(normalizeAppearance({}).transparency, "system");
  assert.equal(normalizeAppearance({ transparency: "solid" }).transparency, "solid");
  assert.equal(normalizeAppearance({ transparency: "invalid" }).transparency, "system");
});

test("raceWithAbort rejects immediately with AbortError when signal aborts a pending promise", async () => {
  const controller = new AbortController();
  const neverSettling = new Promise(() => {});

  const timer = setTimeout(() => controller.abort(), 15);
  try {
    await assert.rejects(
      () => raceWithAbort(neverSettling, controller.signal),
      (err: unknown) => err instanceof DOMException && err.name === "AbortError"
    );
  } finally {
    clearTimeout(timer);
  }

  assert.throws(
    () => checkAborted(controller.signal),
    (err: unknown) => err instanceof DOMException && err.name === "AbortError"
  );
});

test("summarizeWorkspaceApps and summarizeGlobalConfig read live localStorage state", () => {
  const store = {
    pn_notes: JSON.stringify([
      { id: "1", body: "# Sprint Plan\nOne two three four", updatedAt: 1_700_000_000_000 },
      { id: "2", body: "# Grocery List\nApples milk", updatedAt: 1_700_000_060_000 }
    ]),
    pn_active_id: JSON.stringify("2"),
    pn_appearance: JSON.stringify({ palette: "slate", colorScheme: "dark", fontSize: 17 }),
    pn_backend: JSON.stringify("ext:groq"),
    pn_providers: JSON.stringify({
      groq: { name: "Groq (Cloud)", baseUrl: "https://api.groq.com/openai/v1", apiKey: "gsk_test", model: "llama-3.3-70b-versatile", needsKey: true }
    }),
    pn_downloaded_models: JSON.stringify({
      "onnx-community/Qwen3.5-2B-ONNX-OPT": { id: "onnx-community/Qwen3.5-2B-ONNX-OPT", label: "Qwen3.5 2B" }
    })
  };

  const apps = summarizeWorkspaceApps(k => store[k] ?? null, 1_700_000_120_000);
  const notesApp = apps.find(a => a.id === "pretty-notes");
  assert.ok(notesApp);
  assert.match(notesApp.metaSummary, /2 notes · 12 words · Updated 1m ago/);
  assert.equal(notesApp.detailText, "Active note: Grocery List");

  const cfg = summarizeGlobalConfig(k => store[k] ?? null);
  assert.equal(cfg.backendLabel, "Groq (Cloud): llama-3.3-70b-versatile");
  assert.equal(cfg.themeLabel, "Slate · Dark · 17px");
  assert.equal(cfg.storageLabel, "1 model tracked");
  assert.equal(getBackendDisplayLabel("qwen2b"), "Qwen3.5 2B (WebGPU)");
});

test("storage inspector classifies keys across apps, calculates sizes, and builds clean backups", () => {
  const mem = createMemoryStorage({
    pn_appearance: JSON.stringify({ palette: "paper" }),
    pn_notes: JSON.stringify([{ id: "a", body: "Hello" }]),
    fc_decks: JSON.stringify([{ id: "d1", title: "Spanish" }]),
    custom_key: "plain"
  });

  assert.equal(classifyLocalStorageKey("pn_appearance").scope, "Global");
  assert.equal(classifyLocalStorageKey("pn_notes").scope, "Pretty notes");
  assert.equal(classifyLocalStorageKey("fc_decks").scope, "Flashcards");
  assert.equal(classifyLocalStorageKey("custom_key").scope, "Other");

  const report = inspectLocalStorageEntries(mem);
  assert.equal(report.totalKeys, 4);
  assert.ok(report.totalBytes > 40);
  assert.equal(report.entries[0].scope, "Global");
  assert.equal(summarizeValue("pn_notes", mem.getItem("pn_notes")), "1 note");
  assert.equal(formatBytes(1536), "1.5 KB");

  const backup = JSON.parse(buildStorageBackupJson(mem));
  assert.equal(backup.localStorage.custom_key, "plain");
  assert.equal(backup.localStorage.fc_decks[0].title, "Spanish");
  assert.ok(getKnownModelCatalog().length >= 4);
});
