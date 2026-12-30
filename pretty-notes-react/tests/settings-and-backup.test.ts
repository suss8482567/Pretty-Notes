import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isSettingsSectionId,
  resolveSettingsHashRoute
} from "../src/components/settings/settings-nav.ts";
import {
  buildNotesBackupJson,
  clearWorkspaceStorage,
  mergeImportedNotes,
  parseNotesBackupJson,
  resolveImportedCustomTemplates
} from "../src/core/storage/backup.ts";
import { buildStorageBackupJson } from "../src/core/storage/inspector.ts";
import { GLOBAL_KEYS, NOTE_KEYS } from "../src/core/storage/keys.ts";
import type { CustomTemplate, NoteRecord } from "../src/core/storage/keys.ts";

describe("notes backup & restore", () => {
  const sampleNotes: NoteRecord[] = [
    {
      id: "note-a",
      title: "Architecture",
      body: "# Architecture\nNotes body",
      updatedAt: 1700000000000,
      layout: "science",
      layoutAssignments: { "sec-0": "box-concepts" },
      layoutHeaderLabels: { "sec-0": "concepts" }
    },
    {
      id: "note-b",
      body: "Quick scratch",
      updatedAt: 1700000001000
    }
  ];
  const sampleTemplates: CustomTemplate[] = [
    { id: "c-1", name: "Standup", desc: "Daily check-in", body: "## Yesterday\n" }
  ];

  it("exports and parses Pretty notes JSON backups cleanly", () => {
    const json = buildNotesBackupJson({
      notes: sampleNotes,
      activeNoteId: "note-b",
      customTemplates: sampleTemplates
    });
    const parsed = parseNotesBackupJson(json);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.notes.length, 2);
    assert.equal(parsed.activeNoteId, "note-b");
    assert.equal(parsed.notes[0].layout, "science");
    assert.deepEqual(parsed.notes[0].layoutAssignments, { "sec-0": "box-concepts" });
    assert.equal(parsed.customTemplates?.length, 1);
    assert.equal(parsed.customTemplates?.[0].name, "Standup");
  });

  it("accepts raw NoteRecord arrays and full storage backup files", () => {
    const rawArray = parseNotesBackupJson(JSON.stringify([{ id: "x", body: "Hello" }]));
    assert.equal(rawArray.ok, true);
    if (rawArray.ok) {
      assert.equal(rawArray.notes[0].id, "x");
      assert.equal(rawArray.notes[0].body, "Hello");
    }

    const storageMap = new Map<string, string>([
      [NOTE_KEYS.notes, JSON.stringify(sampleNotes)],
      [NOTE_KEYS.activeId, JSON.stringify("note-a")],
      [NOTE_KEYS.customTemplates, JSON.stringify(sampleTemplates)]
    ]);
    const fakeStorage = {
      get length() {
        return storageMap.size;
      },
      key: (i: number) => [...storageMap.keys()][i] ?? null,
      getItem: (k: string) => storageMap.get(k) ?? null
    };
    const fullBackup = buildStorageBackupJson(fakeStorage);
    const fromFull = parseNotesBackupJson(fullBackup);
    assert.equal(fromFull.ok, true);
    if (fromFull.ok) {
      assert.equal(fromFull.notes.length, 2);
      assert.equal(fromFull.activeNoteId, "note-a");
      assert.equal(fromFull.customTemplates?.length, 1);
    }
  });

  it("sanitizes invalid layouts and rejects malformed or empty backups", () => {
    const badJson = parseNotesBackupJson("{not valid json");
    assert.equal(badJson.ok, false);

    const unknownObj = parseNotesBackupJson(JSON.stringify({ hello: "world" }));
    assert.equal(unknownObj.ok, false);

    const emptyNotes = parseNotesBackupJson(JSON.stringify({ notes: [] }));
    assert.equal(emptyNotes.ok, false);

    const dupIds = parseNotesBackupJson(
      JSON.stringify([
        { id: "dup", body: "First", layout: "not-a-layout" },
        { id: "dup", body: "Second" }
      ])
    );
    assert.equal(dupIds.ok, true);
    if (dupIds.ok) {
      assert.equal(dupIds.notes.length, 2);
      assert.notEqual(dupIds.notes[0].id, dupIds.notes[1].id);
      assert.equal(dupIds.notes[0].layout, undefined);
    }
  });

  it("merges and replaces notes without dropping existing records on ID collision", () => {
    const merged = mergeImportedNotes({
      existingNotes: sampleNotes,
      importedNotes: [{ id: "note-a", body: "Imported copy", updatedAt: 1700000005000 }],
      importedActiveId: "note-a",
      mode: "merge"
    });
    assert.equal(merged.notes.length, 3);
    assert.equal(merged.importedCount, 1);
    assert.notEqual(merged.notes[0].id, "note-a");
    assert.equal(merged.activeNoteId, merged.notes[0].id);

    const replaced = mergeImportedNotes({
      existingNotes: sampleNotes,
      importedNotes: [{ id: "new-1", body: "Fresh", updatedAt: 1700000009000 }],
      importedActiveId: "new-1",
      mode: "replace"
    });
    assert.equal(replaced.notes.length, 1);
    assert.equal(replaced.activeNoteId, "new-1");
  });

  it("clears or replaces custom templates in replace mode and deduplicates in merge mode", () => {
    assert.deepEqual(
      resolveImportedCustomTemplates({
        existingTemplates: sampleTemplates,
        importedTemplates: undefined,
        mode: "replace"
      }),
      []
    );
    assert.deepEqual(
      resolveImportedCustomTemplates({
        existingTemplates: sampleTemplates,
        importedTemplates: [],
        mode: "replace"
      }),
      []
    );
    assert.equal(
      resolveImportedCustomTemplates({
        existingTemplates: sampleTemplates,
        importedTemplates: undefined,
        mode: "merge"
      }),
      null
    );
    const mergedTemplates = resolveImportedCustomTemplates({
      existingTemplates: sampleTemplates,
      importedTemplates: [
        sampleTemplates[0],
        { id: "c-2", name: "Retro", desc: "Sprint retro", body: "## Went well\n" }
      ],
      mode: "merge"
    });
    assert.equal(mergedTemplates?.length, 2);
    assert.equal(mergedTemplates?.[0].id, "c-2");
    assert.equal(mergedTemplates?.[1].id, "c-1");
  });
});

describe("clearWorkspaceStorage", () => {
  function createFakeStorage(initial: Record<string, string>) {
    const store = new Map<string, string>(Object.entries(initial));
    return {
      store,
      get length() {
        return store.size;
      },
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      }
    };
  }

  it("clears scoped notes or settings keys cleanly without touching unrelated keys", () => {
    const notesOnly = createFakeStorage({
      [NOTE_KEYS.notes]: "[]",
      [NOTE_KEYS.customTemplates]: "[]",
      [GLOBAL_KEYS.providers]: "{}",
      unrelated: "keep"
    });
    clearWorkspaceStorage(notesOnly, "notes");
    assert.equal(notesOnly.getItem(NOTE_KEYS.notes), null);
    assert.equal(notesOnly.getItem(NOTE_KEYS.customTemplates), null);
    assert.equal(notesOnly.getItem(GLOBAL_KEYS.providers), "{}");
    assert.equal(notesOnly.getItem("unrelated"), "keep");

    const settingsOnly = createFakeStorage({
      [NOTE_KEYS.notes]: "[1]",
      [GLOBAL_KEYS.providers]: "{}",
      [GLOBAL_KEYS.appearance]: "{}",
      unrelated: "keep"
    });
    clearWorkspaceStorage(settingsOnly, "settings");
    assert.equal(settingsOnly.getItem(NOTE_KEYS.notes), "[1]");
    assert.equal(settingsOnly.getItem(GLOBAL_KEYS.providers), null);
    assert.equal(settingsOnly.getItem(GLOBAL_KEYS.appearance), null);
    assert.equal(settingsOnly.getItem("unrelated"), "keep");

    const all = createFakeStorage({
      [NOTE_KEYS.notes]: "[1]",
      [GLOBAL_KEYS.backend]: "\"auto\"",
      pn_custom_extra: "123",
      unrelated: "keep"
    });
    clearWorkspaceStorage(all, "all");
    assert.equal(all.getItem(NOTE_KEYS.notes), null);
    assert.equal(all.getItem(GLOBAL_KEYS.backend), null);
    assert.equal(all.getItem("pn_custom_extra"), null);
    assert.equal(all.getItem("unrelated"), "keep");
  });
});

describe("settings hash routes", () => {
  it("resolves section IDs and legacy settings anchors cleanly", () => {
    assert.deepEqual(resolveSettingsHashRoute("#settings"), { open: true, section: "sec-appearance" });
    assert.deepEqual(resolveSettingsHashRoute("#sec-providers"), { open: true, section: "sec-providers" });
    assert.deepEqual(resolveSettingsHashRoute("#sec-backup"), { open: true, section: "sec-backup" });
    assert.deepEqual(resolveSettingsHashRoute("#sec-backend"), { open: true, section: "sec-ai-backend" });
    assert.deepEqual(resolveSettingsHashRoute("#sec-ai"), { open: true, section: "sec-providers" });
    assert.deepEqual(resolveSettingsHashRoute("#other"), { open: false, section: "sec-appearance" });
    assert.equal(isSettingsSectionId("sec-storage"), true);
    assert.equal(isSettingsSectionId("nope"), false);
  });
});
