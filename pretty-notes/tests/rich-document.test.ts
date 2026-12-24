import test from "node:test";
import assert from "node:assert/strict";
import {
  createHistoryStack,
  inlineMarkdownToHtml,
  joinDocumentSegments,
  splitDocumentSegments,
  textMarkdownToEditorHtml
} from "../js/rich-document.js";
import { preprocessRichMarkdown } from "../js/preview.js";
import { buildExportMarkdown, deriveTitle, extractEditableTitle, formatDateTimeLabel } from "../js/storage.js";
import { words } from "../js/diff-repair.js";

test("splitDocumentSegments separates continuous text from interactive table and mermaid cards", () => {
  const md = [
    "# Intro",
    "",
    "Paragraph one with **bold**.",
    "",
    "| Col A | Col B |",
    "| --- | --- |",
    "| 1 | 2 |",
    "",
    "Middle text.",
    "",
    "```mermaid",
    "mindmap",
    "  root((A))",
    "```",
    "",
    "Closing text."
  ].join("\n");

  const segs = splitDocumentSegments(md);
  assert.deepEqual(segs.map(s => s.type), ["text", "table", "text", "mermaid", "text"]);
  assert.ok(segs[0].raw.includes("Paragraph one"));
  assert.ok(segs[1].raw.includes("| Col A | Col B |"));
  assert.equal(segs[2].raw, "Middle text.");
  assert.equal(segs[3].def, "mindmap\n  root((A))");
  assert.equal(segs[4].raw, "Closing text.");
  assert.equal(joinDocumentSegments(segs), md);
});

test("splitDocumentSegments keeps fenced code blocks inside continuous text", () => {
  const md = "```js\nconst a = '| not | a table |';\n```\n\nAfter code.";
  const segs = splitDocumentSegments(md);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].type, "text");
  assert.ok(segs[0].raw.includes("const a ="));
});

test("inlineMarkdownToHtml and textMarkdownToEditorHtml render highlight, underline, strike, align, and indent", () => {
  const inline = inlineMarkdownToHtml("Hello ==mark== <u>under</u> **bold** *ital* ~~gone~~ `code`");
  assert.equal(
    inline,
    "Hello <mark>mark</mark> <u>under</u> <b>bold</b> <i>ital</i> <s>gone</s> <code>code</code>"
  );

  const html = textMarkdownToEditorHtml([
    "# Heading One",
    '<p align="center" data-indent="2">Centered **rich** ==note==</p>',
    "- [x] Done task",
    "- [ ] Open task",
    "---",
    "> Quoted thought"
  ].join("\n"));

  assert.ok(html.includes("<h1>Heading One</h1>"));
  assert.ok(html.includes('<p align="center" data-indent="2">Centered <b>rich</b> <mark>note</mark></p>'));
  assert.ok(html.includes('data-checked="true"'));
  assert.ok(html.includes('data-checked="false"'));
  assert.ok(html.includes("<hr>"));
  assert.ok(html.includes("<blockquote>Quoted thought</blockquote>"));
});

test("preprocessRichMarkdown converts ==highlight== outside backticks", () => {
  const out = preprocessRichMarkdown("Keep ==this== and `==not this==`");
  assert.equal(out, "Keep <mark>this</mark> and `==not this==`");
});

test("words() in diff-repair ignores rich HTML formatting tags while preserving exact offsets", () => {
  const src = '<p align="center" data-indent="1"><u>Hello</u> <mark>world</mark></p>';
  const w = words(src);
  assert.deepEqual(
    w.map(x => x.t),
    ["Hello", "world"]
  );
  assert.equal(src.slice(w[0].s, w[0].e), "Hello");
  assert.equal(src.slice(w[1].s, w[1].e), "world");
});

test("createHistoryStack supports undo, redo, branch clearing, and deduplication", () => {
  const h = createHistoryStack(5);
  h.reset({ title: "T1", body: "A" });
  assert.equal(h.canUndo(), false);
  assert.equal(h.canRedo(), false);

  assert.equal(h.push({ title: "T1", body: "A" }), false);
  assert.equal(h.push({ title: "T1", body: "AB" }), true);
  assert.equal(h.push({ title: "T2", body: "ABC" }), true);
  assert.equal(h.canUndo(), true);

  assert.deepEqual(h.undo(), { title: "T1", body: "AB" });
  assert.equal(h.canRedo(), true);
  assert.deepEqual(h.redo(), { title: "T2", body: "ABC" });

  // Branch after undo clears redo stack
  h.undo();
  h.push({ title: "T1", body: "AX" });
  assert.equal(h.canRedo(), false);
});

test("title helpers support explicit title, heading fallback, export, and timestamp label", () => {
  assert.equal(deriveTitle("# Body Title\nText", "Custom Title"), "Custom Title");
  assert.equal(extractEditableTitle({ title: "Explicit", body: "# Other" }), "Explicit");
  assert.equal(extractEditableTitle({ body: "# First Heading\nBody" }), "First Heading");
  assert.equal(buildExportMarkdown({ title: "My Note", body: "Body line" }), "# My Note\n\nBody line");
  assert.equal(buildExportMarkdown({ title: "My Note", body: "# My Note\n\nBody line" }), "# My Note\n\nBody line");
  assert.match(formatDateTimeLabel(new Date(2026, 11, 15, 5, 42).getTime()), /^December 15 0?5:42(\s?[AP]M)?$/i);
});
