import test from "node:test";
import assert from "node:assert/strict";
import {
  applySelectionReplacement,
  expandMarkdownLinePrefix,
  findRangeInText,
  formatSelectionSummaryLabel,
  resolveSelectionScope,
  trimSelectionBounds
} from "../js/selection-range.js";

test("trimSelectionBounds trims outer whitespace without altering inner spaces", () => {
  const src = "  alpha beta  \n";
  assert.deepEqual(trimSelectionBounds(src, 0, src.length), { start: 2, end: 12 });
});

test("findRangeInText matches exact substring and disambiguates using context", () => {
  const doc = "First note buy milk today.\nSecond note buy milk tomorrow.";
  const match = findRangeInText(doc, "buy milk", {
    contextBefore: "Second note ",
    contextAfter: " tomorrow."
  });
  assert.ok(match);
  assert.equal(match.method, "exact");
  assert.equal(doc.slice(match.start, match.end), "buy milk");
  assert.equal(match.start, doc.lastIndexOf("buy milk"));
});

test("findRangeInText maps rendered plain-text selection onto Markdown formatting", () => {
  const md = "Intro text.\n\nCall **Alex** about the *roadmap* tomorrow.\n\nOutro.";
  const match = findRangeInText(md, "Call Alex about the roadmap tomorrow.");
  assert.ok(match);
  assert.equal(match.method, "words");
  assert.equal(match.text, "Call **Alex** about the *roadmap* tomorrow");
});

test("expandMarkdownLinePrefix includes heading and list markers for full-line selections", () => {
  const headingMd = "## Weekly Sync\nBody line";
  assert.deepEqual(expandMarkdownLinePrefix(headingMd, 3, 14), { start: 0, end: 14 });

  const listMd = "- item one\n- item two";
  assert.deepEqual(expandMarkdownLinePrefix(listMd, 2, 21), { start: 0, end: 21 });
});

test("resolveSelectionScope uses exact textarea offsets and splices cleanly", () => {
  const body = "# Title\n\nraw messy notes here\n\n## Footer\nKeep untouched.";
  const start = body.indexOf("raw messy notes here");
  const end = start + "raw messy notes here".length;
  const scope = resolveSelectionScope({
    fullBody: body,
    selectedText: "raw messy notes here",
    sourceStart: start,
    sourceEnd: end
  });
  assert.ok(scope);
  assert.equal(scope.text, "raw messy notes here");
  assert.equal(scope.wordCount, 4);
  const replaced = applySelectionReplacement(scope, "- raw\n- messy notes here");
  assert.equal(replaced, "# Title\n\n- raw\n- messy notes here\n\n## Footer\nKeep untouched.");
});

test("resolveSelectionScope resolves rendered block slice with surrounding whitespace preserved", () => {
  const body = "Alpha paragraph.\n\n  Beta **important** note.  \n\nGamma paragraph.";
  const blockStart = body.indexOf("  Beta");
  const blockRaw = "  Beta **important** note.  ";
  const scope = resolveSelectionScope({
    fullBody: body,
    selectedText: "Beta important note",
    blockStart,
    blockRaw
  });
  assert.ok(scope);
  assert.equal(scope.text, "Beta **important** note");
  assert.equal(scope.prefix, "Alpha paragraph.\n\n  ");
  assert.equal(scope.suffix, ".  \n\nGamma paragraph.");
});

test("resolveSelectionScope returns null when selection cannot be matched", () => {
  const scope = resolveSelectionScope({
    fullBody: "Simple plain note.",
    selectedText: "unrelated missing phrase"
  });
  assert.equal(scope, null);
});

test("formatSelectionSummaryLabel handles singular and plural word counts", () => {
  assert.equal(formatSelectionSummaryLabel(1), "1 word");
  assert.equal(formatSelectionSummaryLabel(12), "12 words");
});
