import assert from "node:assert/strict";
import test from "node:test";
import { hasLeadingMarkdownH1 } from "../src/core/editor/rich-html.ts";
import {
  computeIslandVisibility,
  evaluateEdgeBackSwipe,
  evaluateHeaderNoteSwipe,
  insertDocumentSegmentAfter,
  patchDocumentSegment,
  removeDocumentSegment,
  summarizeMermaidCard,
  summarizeTableCard
} from "../src/core/motion/phone-shell-math.ts";

test("summarizeTableCard formats column and row counts", () => {
  const valid = summarizeTableCard("| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |");
  assert.equal(valid.valid, true);
  assert.equal(valid.headersCount, 3);
  assert.equal(valid.rowsCount, 3);
  assert.equal(valid.label, "Table · 3 × 3");

  const invalid = summarizeTableCard("not a table");
  assert.equal(invalid.valid, false);
  assert.equal(invalid.label, "Table");
});

test("summarizeMermaidCard identifies supported diagram types", () => {
  assert.equal(summarizeMermaidCard("pie showData\n  \"A\" : 60\n  \"B\" : 40"), "Pie chart");
  assert.equal(summarizeMermaidCard("mindmap\n  root((Main))"), "Mindmap");
  assert.equal(summarizeMermaidCard("flowchart TD\n  A --> B"), "Flowchart");
  assert.equal(summarizeMermaidCard("timeline\n  title Plan"), "Timeline");
  assert.equal(summarizeMermaidCard("xychart-beta\n  title Sales"), "XY Chart");
  assert.equal(summarizeMermaidCard("sequenceDiagram\n  Alice->>Bob: Hi"), "Mermaid diagram");
});

test("patch, insert, and remove document segments preserve adjacent markdown blocks", () => {
  const doc = [
    "# Title",
    "",
    "| Col 1 | Col 2 |",
    "| --- | --- |",
    "| A | B |",
    "",
    "Trailing paragraph."
  ].join("\n");

  // Segment 0 = text ("# Title"), Segment 1 = table, Segment 2 = text ("Trailing paragraph.")
  const patchedTable = patchDocumentSegment(doc, 1, "| Col 1 | Col 2 |\n| --- | --- |\n| X | Y |");
  assert.match(patchedTable, /^# Title/m);
  assert.match(patchedTable, /\| X \| Y \|/);
  assert.match(patchedTable, /Trailing paragraph\.$/);

  const withDiagram = insertDocumentSegmentAfter(
    patchedTable,
    1,
    "```mermaid\nmindmap\n  root((Center))\n```",
    "mermaid"
  );
  assert.ok(withDiagram.insertedSegIdx >= 2);
  assert.match(withDiagram.markdown, /```mermaid\nmindmap/);
  assert.match(withDiagram.markdown, /Trailing paragraph\./);

  const strippedTable = removeDocumentSegment(doc, 1);
  assert.equal(strippedTable, "# Title\n\nTrailing paragraph.");
});

test("computeIslandVisibility hides both islands when actively typing and respects blockers", () => {
  const base = {
    typingHidden: true,
    readingIdle: false,
    scrolledDownTucked: false,
    editing: true,
    sheetOpen: false,
    popoverOpen: false,
    reviewing: false,
    dockMode: "primary" as const,
    notesScreen: false,
    settingsOpen: false,
    aiTaskActive: false
  };

  // Hide both top & bottom while actively typing in editor
  assert.deepEqual(computeIslandVisibility(base), { hideTop: true, hideBottom: true });

  // Reveal both immediately when typing pauses
  assert.deepEqual(computeIslandVisibility({ ...base, typingHidden: false }), {
    hideTop: false,
    hideBottom: false
  });

  // Never hide while sub-bar, sheet, menu, settings, notes screen, or diff review is active
  assert.deepEqual(computeIslandVisibility({ ...base, dockMode: "format" }), {
    hideTop: false,
    hideBottom: false
  });
  assert.deepEqual(computeIslandVisibility({ ...base, sheetOpen: true }), {
    hideTop: false,
    hideBottom: false
  });
  assert.deepEqual(computeIslandVisibility({ ...base, popoverOpen: true }), {
    hideTop: false,
    hideBottom: false
  });
  assert.deepEqual(computeIslandVisibility({ ...base, reviewing: true }), {
    hideTop: false,
    hideBottom: false
  });
  assert.deepEqual(computeIslandVisibility({ ...base, notesScreen: true }), {
    hideTop: false,
    hideBottom: false
  });

  // Reading mode scroll tucks only bottom dock; reading idle hides both unless AI busy
  assert.deepEqual(
    computeIslandVisibility({ ...base, editing: false, typingHidden: false, scrolledDownTucked: true }),
    { hideTop: false, hideBottom: true }
  );
  assert.deepEqual(
    computeIslandVisibility({ ...base, editing: false, typingHidden: false, readingIdle: true }),
    { hideTop: true, hideBottom: true }
  );
  assert.deepEqual(
    computeIslandVisibility({
      ...base,
      editing: false,
      typingHidden: false,
      readingIdle: true,
      aiTaskActive: true
    }),
    { hideTop: false, hideBottom: false }
  );
});

test("evaluateEdgeBackSwipe and evaluateHeaderNoteSwipe classify touch swipes safely", () => {
  assert.equal(evaluateEdgeBackSwipe({ startX: 14, dx: 140, dy: 8, viewportWidth: 390, elapsedMs: 180 }), true);
  assert.equal(evaluateEdgeBackSwipe({ startX: 90, dx: 160, dy: 4, viewportWidth: 390, elapsedMs: 180 }), false);
  assert.equal(evaluateEdgeBackSwipe({ startX: 12, dx: -120, dy: 0, viewportWidth: 390, elapsedMs: 180 }), false);
  assert.equal(evaluateEdgeBackSwipe({ startX: 12, dx: 40, dy: 90, viewportWidth: 390, elapsedMs: 180 }), false);

  assert.equal(evaluateHeaderNoteSwipe({ dx: -72, dy: 10 }), 1);
  assert.equal(evaluateHeaderNoteSwipe({ dx: 68, dy: -6 }), -1);
  assert.equal(evaluateHeaderNoteSwipe({ dx: 24, dy: 0 }), 0);
  assert.equal(evaluateHeaderNoteSwipe({ dx: 60, dy: 70 }), 0);
});

test("hasLeadingMarkdownH1 detects leading markdown H1 headings cleanly", () => {
  assert.equal(hasLeadingMarkdownH1("# Q4 Editorial Workspace Brief\n\nBody"), true);
  assert.equal(hasLeadingMarkdownH1("\n  \n# Leading Title\nBody"), true);
  assert.equal(hasLeadingMarkdownH1("## Second-level Heading\nBody"), false);
  assert.equal(hasLeadingMarkdownH1("Plain first line\n# Later Heading"), false);
  assert.equal(hasLeadingMarkdownH1("# "), false);
  assert.equal(hasLeadingMarkdownH1(""), false);
});
