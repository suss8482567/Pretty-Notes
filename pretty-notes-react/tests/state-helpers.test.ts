import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applySyntaxActionToText,
  buildSafeExportFilename,
  filterNotes,
  stepNoteId
} from "../src/state/note-helpers.ts";
import type { NoteRecord } from "../src/core/storage/keys.ts";

const SAMPLE_NOTES: NoteRecord[] = [
  { id: "n1", body: "# Launch Brief\n\nPrepare Q4 roadmap and metrics.", updatedAt: 1000 },
  { id: "n2", title: "Kitchen List", body: "- Milk\n- Eggs\n- Coffee beans", updatedAt: 2000 },
  { id: "n3", body: "# Mermaid Notes\n\n```mermaid\npie\n```", updatedAt: 3000 }
];

describe("state note helpers", () => {
  it("filterNotes matches title, body, and snippet case-insensitively", () => {
    assert.equal(filterNotes(SAMPLE_NOTES, "").length, 3);
    assert.deepEqual(filterNotes(SAMPLE_NOTES, "roadmap").map(n => n.id), ["n1"]);
    assert.deepEqual(filterNotes(SAMPLE_NOTES, "kitchen").map(n => n.id), ["n2"]);
    assert.deepEqual(filterNotes(SAMPLE_NOTES, "coffee").map(n => n.id), ["n2"]);
    assert.deepEqual(filterNotes(SAMPLE_NOTES, "missing-term"), []);
  });

  it("buildSafeExportFilename creates clean kebab-case .md filenames", () => {
    assert.equal(buildSafeExportFilename({ body: "# Q4 Release: Plan & Notes!" }), "q4-release-plan-notes.md");
    assert.equal(buildSafeExportFilename({ title: "My / Draft?", body: "" }), "my-draft.md");
    assert.equal(buildSafeExportFilename({ body: "" }), "untitled-note.md");
  });

  it("stepNoteId wraps forward and backward across notes", () => {
    assert.equal(stepNoteId(SAMPLE_NOTES, "n1", 1), "n2");
    assert.equal(stepNoteId(SAMPLE_NOTES, "n3", 1), "n1");
    assert.equal(stepNoteId(SAMPLE_NOTES, "n1", -1), "n3");
    assert.equal(stepNoteId([SAMPLE_NOTES[0]], "n1", 1), "n1");
    assert.equal(stepNoteId([], "n1", 1), null);
  });

  it("applySyntaxActionToText wraps, unwraps, and handles placeholders", () => {
    const wrapped = applySyntaxActionToText("hello world", 6, 11, { kind: "wrap", marker: "**" });
    assert.equal(wrapped.value, "hello **world**");
    assert.equal(wrapped.selStart, 8);
    assert.equal(wrapped.selEnd, 13);

    const unwrapped = applySyntaxActionToText(wrapped.value, wrapped.selStart, wrapped.selEnd, {
      kind: "wrap",
      marker: "**"
    });
    assert.equal(unwrapped.value, "hello world");

    const placeholder = applySyntaxActionToText("", 0, 0, {
      kind: "wrap",
      marker: "==",
      placeholder: "highlight"
    });
    assert.equal(placeholder.value, "==highlight==");
    assert.equal(placeholder.selStart, 2);
    assert.equal(placeholder.selEnd, 11);

    const htmlWrap = applySyntaxActionToText("note", 0, 4, { kind: "wrap", marker: "<u>" });
    assert.equal(htmlWrap.value, "<u>note</u>");
    const htmlUnwrap = applySyntaxActionToText("<u>note</u>", 3, 7, { kind: "wrap", marker: "<u>" });
    assert.equal(htmlUnwrap.value, "note");
  });

  it("applySyntaxActionToText supports prefix, indent, divider, and codeblock", () => {
    const h2 = applySyntaxActionToText("Title", 0, 5, { kind: "prefix", prefix: "h2" });
    assert.equal(h2.value, "## Title");

    const ind = applySyntaxActionToText("- item", 0, 6, { kind: "indent", delta: 1 });
    assert.equal(ind.value, "  - item");

    const div = applySyntaxActionToText("Above", 5, 5, { kind: "divider" });
    assert.equal(div.value, "Above\n\n---");

    const code = applySyntaxActionToText("const x = 1;", 0, 12, { kind: "codeblock" });
    assert.equal(code.value, "```\nconst x = 1;\n```");
    assert.equal(code.selStart, 4);
    assert.equal(code.selEnd, 16);
  });
});
