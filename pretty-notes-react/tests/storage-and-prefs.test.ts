import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createLruCache, escapeHtml } from "../src/core/data/html.ts";
import {
  computeRemainingMs,
  computeStackPositions,
  findDuplicateToastIndex,
  normalizeDedupeKey,
  shouldDismissToastBySwipe
} from "../src/core/data/toast-deck.ts";
import { createDebouncedSaver, saveJSON } from "../src/core/storage/adapter.ts";
import {
  buildStorageBackupJson,
  classifyLocalStorageKey,
  formatBytes,
  inspectLocalStorageEntries,
  summarizeValue
} from "../src/core/storage/inspector.ts";
import { GLOBAL_KEYS, NOTE_KEYS } from "../src/core/storage/keys.ts";
import {
  buildExportMarkdown,
  deriveTitle,
  extractEditableTitle,
  loadNotesState
} from "../src/core/storage/notes.ts";
import {
  computeNoteStats,
  deriveSnippet,
  getNextColorSchemeToggle,
  getToastDurationMs,
  normalizeAppearance,
  normalizeNotificationPrefs,
  resolveColorScheme
} from "../src/core/storage/preferences.ts";

describe("html + lru cache", () => {
  it("escapes all HTML metacharacters", () => {
    assert.equal(escapeHtml(`<a href="x" title='y'>&</a>`), "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  });

  it("evicts least recently used entry when exceeding capacity", () => {
    const cache = createLruCache<string, number>(2);
    cache.set("a", 1);
    cache.set("b", 2);
    assert.equal(cache.get("a"), 1);
    cache.set("c", 3);
    assert.equal(cache.has("b"), false);
    assert.equal(cache.get("a"), 1);
    assert.equal(cache.get("c"), 3);
  });
});

describe("storage adapter + notes helpers", () => {
  it("debounces writes and supports synchronous flush", () => {
    const calls: Array<[string, { count: number }]> = [];
    const saver = createDebouncedSaver<{ count: number }>("k", 10_000, (k, v) => {
      calls.push([k, v]);
    });
    saver.schedule({ count: 1 });
    saver.schedule({ count: 2 });
    assert.equal(saver.hasPending(), true);
    assert.equal(calls.length, 0);
    saver.flush();
    assert.equal(saver.hasPending(), false);
    assert.deepEqual(calls, [["k", { count: 2 }]]);
    saver.cancel();
    assert.equal(saver.hasPending(), false);
  });

  it("derives titles skipping code fences and slash lines", () => {
    assert.equal(deriveTitle("```js\nconst a = 1;\n```\n\n/table\n# Project Alpha"), "Project Alpha");
    assert.equal(deriveTitle("", "  Custom Title  "), "Custom Title");
    assert.equal(deriveTitle(""), "Untitled note");
  });

  it("extracts editable titles and builds export markdown", () => {
    assert.equal(extractEditableTitle({ title: "Explicit", body: "# Other" }), "Explicit");
    assert.equal(extractEditableTitle({ body: "# First Heading\nBody" }), "First Heading");
    assert.equal(buildExportMarkdown({ title: "Doc", body: "Hello" }), "# Doc\n\nHello");
    assert.equal(buildExportMarkdown({ title: "Doc", body: "# Doc\n\nHello" }), "# Doc\n\nHello");
  });

  it("reports storage write failures on saveJSON and debounced flushes, and deletes legacy draft after migration", t => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    const store = new Map<string, string>([[NOTE_KEYS.legacyDraft, "# Legacy Note\nMigrated body"]]);
    let failWrites = false;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        get length() {
          return store.size;
        },
        key: (i: number) => [...store.keys()][i] ?? null,
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          if (failWrites) throw new Error("QuotaExceededError");
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        }
      }
    });
    t.after(() => {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, "localStorage", originalDescriptor);
      } else {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      }
    });

    const migrated = loadNotesState();
    assert.equal(migrated.notes[0]?.body, "# Legacy Note\nMigrated body");
    assert.equal(store.has(NOTE_KEYS.legacyDraft), false);
    assert.equal(store.has(NOTE_KEYS.notes), true);

    failWrites = true;
    assert.equal(saveJSON(NOTE_KEYS.notes, []), false);

    const erroredKeys: string[] = [];
    const failingSaver = createDebouncedSaver<{ count: number }>(
      "pn_notes",
      10_000,
      saveJSON,
      k => erroredKeys.push(k)
    );
    failingSaver.schedule({ count: 3 });
    assert.equal(failingSaver.flush(), false);
    assert.deepEqual(erroredKeys, ["pn_notes"]);
  });
});

describe("preferences + note stats", () => {
  it("normalizes invalid appearance and notification preferences", () => {
    const app = normalizeAppearance({ palette: "neon", fontSize: "99", sidebarOpen: false });
    assert.equal(app.palette, "paper");
    assert.equal(app.fontSize, 15);
    assert.equal(app.sidebarOpen, false);

    const notif = normalizeNotificationPrefs({ duration: "forever", toastsEnabled: false });
    assert.equal(notif.duration, "standard");
    assert.equal(notif.toastsEnabled, false);
  });

  it("resolves color schemes and toggles cleanly", () => {
    assert.equal(resolveColorScheme("system", true), "dark");
    assert.equal(getNextColorSchemeToggle("system", true), "light");
    assert.equal(getNextColorSchemeToggle("light", true), "system");
    assert.equal(getToastDurationMs("error", "short"), 0);
    assert.equal(getToastDurationMs("info", "short"), 2800);
  });

  it("computes note stats and snippet ignoring mermaid and table separators", () => {
    const body = "# Heading\n\nHello world from notes.\n\n```mermaid\nmindmap\n  root((Skip me))\n```";
    const stats = computeNoteStats(body);
    assert.equal(stats.words, 5);
    assert.equal(deriveSnippet(body), "Hello world from notes.");
  });
});

describe("storage inspector", () => {
  it("classifies, summarizes, inspects, and backs up keys", () => {
    const map = new Map<string, string>([
      [GLOBAL_KEYS.appearance, JSON.stringify({ palette: "paper" })],
      [NOTE_KEYS.notes, JSON.stringify([{ id: "1", body: "hi" }])],
      ["custom_key", "plain"]
    ]);
    const fakeStorage = {
      get length() { return map.size; },
      key: (i: number) => [...map.keys()][i] ?? null,
      getItem: (k: string) => map.get(k) ?? null
    };
    assert.equal(classifyLocalStorageKey(GLOBAL_KEYS.appearance).scope, "Global");
    assert.equal(classifyLocalStorageKey(NOTE_KEYS.recentSlash).scope, "Pretty notes");
    assert.equal(summarizeValue(NOTE_KEYS.notes, map.get(NOTE_KEYS.notes)), "1 note");
    assert.equal(formatBytes(2048), "2.0 KB");

    const inspected = inspectLocalStorageEntries(fakeStorage);
    assert.equal(inspected.totalKeys, 3);
    assert.equal(inspected.entries[0].scope, "Global");
    const backup = JSON.parse(buildStorageBackupJson(fakeStorage));
    assert.equal(backup.localStorage.pn_notes.length, 1);
  });
});

describe("toast deck", () => {
  it("deduplicates, computes stack layers, and detects swipe dismissal", () => {
    const key = normalizeDedupeKey({ level: "info", title: "Saved", message: "Done" });
    const idx = findDuplicateToastIndex([{ dedupeKey: key, updatedAt: 1000 }], { level: "info", title: "saved", message: "done" }, 3000);
    assert.equal(idx, 0);
    assert.equal(computeRemainingMs(4000, 1000, 2500), 2500);
    assert.deepEqual(computeStackPositions(4, 3), [-1, 2, 1, 0]);
    assert.equal(shouldDismissToastBySwipe({ dx: 120, dy: 0, elapsedMs: 200 }).dismiss, true);
    assert.equal(shouldDismissToastBySwipe({ dx: 10, dy: 60, elapsedMs: 400, expanded: true }).dismiss, false);
  });
});
