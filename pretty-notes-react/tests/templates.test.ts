import test from "node:test";
import assert from "node:assert/strict";
import {
  BUILTIN_TEMPLATES,
  buildTemplatePreviewSnippet,
  combineTemplates,
  filterTemplates
} from "../src/core/data/templates.ts";
import type { CustomTemplate } from "../src/core/storage/keys.ts";
import { loadCustomTemplatesState } from "../src/core/storage/notes.ts";
import { NOTE_KEYS } from "../src/core/storage/keys.ts";

test("BUILTIN_TEMPLATES contains standard editorial Markdown templates", () => {
  assert.ok(BUILTIN_TEMPLATES.length >= 6);
  const ids = BUILTIN_TEMPLATES.map(t => t.id);
  assert.ok(ids.includes("meeting"));
  assert.ok(ids.includes("study"));
  assert.ok(ids.includes("project"));
  assert.ok(ids.includes("bug"));
  assert.ok(ids.includes("decision"));
  assert.ok(ids.includes("journal"));

  for (const tpl of BUILTIN_TEMPLATES) {
    assert.ok(tpl.id.length > 0);
    assert.ok(tpl.name.length > 0);
    assert.ok(tpl.desc.length > 0);
    assert.ok(tpl.body.includes("#"), `Template ${tpl.id} should contain a Markdown heading`);
  }
});

test("combineTemplates merges built-in and custom templates with isCustom flags", () => {
  const customTemplates: CustomTemplate[] = [
    {
      id: "c-1",
      name: "Sprint Retrospective",
      desc: "What went well, what could be improved",
      body: "# Retro\n\n## What went well\n- "
    },
    {
      id: "c-2",
      name: "Weekly 1:1",
      body: "# 1:1 Meeting\n\n## Updates\n- "
    }
  ];

  const combined = combineTemplates(BUILTIN_TEMPLATES, customTemplates);
  assert.equal(combined.length, BUILTIN_TEMPLATES.length + 2);

  const retro = combined.find(t => t.id === "c-1");
  assert.ok(retro);
  assert.equal(retro.name, "Sprint Retrospective");
  assert.equal(retro.isCustom, true);
  assert.equal(retro.desc, "What went well, what could be improved");

  const weekly = combined.find(t => t.id === "c-2");
  assert.ok(weekly);
  assert.equal(weekly.isCustom, true);
  assert.equal(weekly.desc, "Custom template");

  const meeting = combined.find(t => t.id === "meeting");
  assert.ok(meeting);
  assert.equal(meeting.isCustom, false);
});

test("filterTemplates filters by name, description, and body case-insensitively", () => {
  const custom: CustomTemplate[] = [
    {
      id: "c-lab",
      name: "Chemistry Lab Notebook",
      desc: "Apparatus, chemicals, observations, calculations",
      body: "# Experiment:\n## Reagents & Equipment\n- "
    }
  ];

  const all = combineTemplates(BUILTIN_TEMPLATES, custom);

  // Empty query returns everything
  assert.equal(filterTemplates(all, "").length, all.length);
  assert.equal(filterTemplates(all, "   ").length, all.length);

  // Match by name
  const cornell = filterTemplates(all, "cornell");
  assert.equal(cornell.length, 1);
  assert.equal(cornell[0].id, "study");

  // Match by description
  const attendees = filterTemplates(all, "attendees");
  assert.ok(attendees.some(t => t.id === "meeting"));

  // Match by body content
  const reagents = filterTemplates(all, "reagents");
  assert.equal(reagents.length, 1);
  assert.equal(reagents[0].id, "c-lab");

  // Non-matching query returns empty array
  assert.equal(filterTemplates(all, "xyznonexistenttemplatequery123").length, 0);
});

test("buildTemplatePreviewSnippet extracts concise non-empty lines", () => {
  const body = `
# Meeting Notes

**Date:** 2026-12-28
**Attendees:** Alice, Bob

## Agenda
- Project kickoff
`;

  const preview = buildTemplatePreviewSnippet(body, 3);
  assert.equal(preview.length, 3);
  assert.equal(preview[0], "# Meeting Notes");
  assert.equal(preview[1], "**Date:** 2026-12-28");
  assert.equal(preview[2], "**Attendees:** Alice, Bob");

  const empty = buildTemplatePreviewSnippet("", 4);
  assert.deepEqual(empty, []);
});

test("loadCustomTemplatesState reads from localStorage safely and filters corrupt items", () => {
  const store = new Map<string, string>();
  const originalLocalStorage = globalThis.localStorage;

  globalThis.localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, String(value)),
    removeItem: (key: string) => store.delete(key),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    length: store.size
  } as Storage;

  try {
    // When unset, returns empty array
    assert.deepEqual(loadCustomTemplatesState(), []);

    // Valid items and corrupt items mixed
    store.set(
      NOTE_KEYS.customTemplates,
      JSON.stringify([
        { id: "valid-1", name: "Custom A", body: "# Custom A" },
        null,
        "not-an-object",
        { noId: true },
        { id: "valid-2", name: "Custom B", body: "# Custom B", desc: "My B" }
      ])
    );

    const loaded = loadCustomTemplatesState();
    assert.equal(loaded.length, 2);
    assert.equal(loaded[0].id, "valid-1");
    assert.equal(loaded[1].id, "valid-2");
  } finally {
    globalThis.localStorage = originalLocalStorage;
  }
});
