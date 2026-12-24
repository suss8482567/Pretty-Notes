import test from "node:test";
import assert from "node:assert/strict";
import {
  addTableColumn,
  addTableRow,
  createDefaultTable,
  cycleTableColumnAlignment,
  deleteTableColumn,
  deleteTableRow,
  getSlashCommandContext,
  handleListBackspace,
  handleListEnter,
  indentLines,
  isMarkdownTableBlock,
  parseMarkdownTable,
  serializeMarkdownTable,
  toggleLinePrefix,
  updateTableCell
} from "../js/rich-editing.js";

test("handleListEnter continues bullets, tasks, and numbered lists while preserving indent", () => {
  const b1 = handleListEnter("- First item", 12, 12);
  assert.equal(b1.handled, true);
  assert.equal(b1.value, "- First item\n- ");
  assert.equal(b1.selectionStart, b1.value.length);

  // Checked tasks always continue as unchecked tasks
  const t1 = handleListEnter("  - [x] Done step", 17, 17);
  assert.equal(t1.handled, true);
  assert.equal(t1.value, "  - [x] Done step\n  - [ ] ");

  // Ordered lists increment number automatically
  const n1 = handleListEnter("2. Second step", 14, 14);
  assert.equal(n1.handled, true);
  assert.equal(n1.value, "2. Second step\n3. ");

  // Plain prose is not intercepted
  const p1 = handleListEnter("Just a paragraph", 16, 16);
  assert.equal(p1.handled, false);
});

test("handleListEnter on an empty list item outdents or exits list cleanly", () => {
  const nested = handleListEnter("- Parent\n  - ", 13, 13);
  assert.equal(nested.handled, true);
  assert.equal(nested.value, "- Parent\n- ");

  const root = handleListEnter("- Parent\n- ", 11, 11);
  assert.equal(root.handled, true);
  assert.equal(root.value, "- Parent\n");
  assert.equal(root.selectionStart, 9);
});

test("handleListBackspace outdents or removes empty list prefix in one step", () => {
  const indented = handleListBackspace("  - [ ] ", 8, 8);
  assert.equal(indented.handled, true);
  assert.equal(indented.value, "- [ ] ");

  const root = handleListBackspace("- [ ] ", 6, 6);
  assert.equal(root.handled, true);
  assert.equal(root.value, "");
  assert.equal(root.selectionStart, 0);
});

test("indentLines indents and outdents multi-line selections accurately", () => {
  const src = "- Alpha\n- Beta\nPlain";
  const indented = indentLines(src, 2, 11, 2);
  assert.equal(indented.value, "  - Alpha\n  - Beta\nPlain");
  assert.equal(indented.selectionStart, 4);
  assert.equal(indented.selectionEnd, 15);

  const outdented = indentLines(indented.value, indented.selectionStart, indented.selectionEnd, -2);
  assert.equal(outdented.value, src);
  assert.equal(outdented.selectionStart, 2);
  assert.equal(outdented.selectionEnd, 11);
});

test("toggleLinePrefix cleanly converts between bullet, task, numbered, and plain without stacking", () => {
  const bulletToTask = toggleLinePrefix("  - Buy milk", 12, 12, "task");
  assert.equal(bulletToTask.value, "  - [ ] Buy milk");

  const taskOff = toggleLinePrefix(bulletToTask.value, bulletToTask.selectionStart, bulletToTask.selectionEnd, "task");
  assert.equal(taskOff.value, "  Buy milk");

  const multiNumber = toggleLinePrefix("One\nTwo\nThree", 0, 13, "numbered");
  assert.equal(multiNumber.value, "1. One\n2. Two\n3. Three");
});

test("getSlashCommandContext detects slash triggers at line start, indent, list prefix, and inline after whitespace", () => {
  assert.deepEqual(getSlashCommandContext("/", 1, 1), {
    start: 0,
    end: 1,
    query: "",
    hasListPrefix: false,
    inline: false
  });
  assert.deepEqual(getSlashCommandContext("- /tab", 6, 6), {
    start: 2,
    end: 6,
    query: "tab",
    hasListPrefix: true,
    inline: false
  });
  assert.deepEqual(getSlashCommandContext("Meet tomorrow /tab", 18, 18), {
    start: 14,
    end: 18,
    query: "tab",
    hasListPrefix: false,
    inline: true
  });
  assert.equal(getSlashCommandContext("Meet tomorrow /tab", 18, 18, { allowInline: false }), null);

  // Suppressed URLs, domains, dates, fractions/ratios, units, paths, mid-word slashes, and code spans
  assert.equal(getSlashCommandContext("https://example.com", 19, 19), null);
  assert.equal(getSlashCommandContext("example.com/path", 16, 16), null);
  assert.equal(getSlashCommandContext("Due 12/19", 9, 9), null);
  assert.equal(getSlashCommandContext("Date 2026/12/19", 15, 15), null);
  assert.equal(getSlashCommandContext("Add 1/2", 7, 7), null);
  assert.equal(getSlashCommandContext("Open 24/7", 9, 9), null);
  assert.equal(getSlashCommandContext("Speed km/h", 10, 10), null);
  assert.equal(getSlashCommandContext("/usr", 4, 4), null);
  assert.equal(getSlashCommandContext("Check /etc", 10, 10), null);
  assert.equal(getSlashCommandContext("./notes", 7, 7), null);
  assert.equal(getSlashCommandContext("../docs", 7, 7), null);
  assert.equal(getSlashCommandContext("and/or", 6, 6), null);
  assert.equal(getSlashCommandContext("Meet /2026", 10, 10), null);
  assert.equal(getSlashCommandContext("`use /tab", 9, 9), null);
  assert.deepEqual(getSlashCommandContext("`code` /tab", 11, 11), {
    start: 7,
    end: 11,
    query: "tab",
    hasListPrefix: false,
    inline: true
  });
});

test("Markdown table parsing, mutations, alignment, escaping, and serialization round-trip cleanly", () => {
  const md = [
    "| Feature | Status | Notes |",
    "| --- | :---: | ---: |",
    "| Tables | Ready | Escaped \\| pipe |"
  ].join("\n");

  assert.equal(isMarkdownTableBlock(md), true);
  const parsed = parseMarkdownTable(md);
  assert.ok(parsed);
  assert.deepEqual(parsed.headers, ["Feature", "Status", "Notes"]);
  assert.deepEqual(parsed.alignments, ["none", "center", "right"]);
  assert.deepEqual(parsed.rows, [["Tables", "Ready", "Escaped | pipe"]]);

  let next = updateTableCell(parsed, 0, 1, "Shipped | Verified");
  next = addTableRow(next);
  next = updateTableCell(next, 1, 0, "Bullets");
  next = addTableColumn(next);
  next = cycleTableColumnAlignment(next, 3);
  assert.equal(next.headers.length, 4);
  assert.equal(next.rows.length, 2);
  assert.equal(next.alignments[3], "left");

  const serialized = serializeMarkdownTable(next);
  const reparsed = parseMarkdownTable(serialized);
  assert.ok(reparsed);
  assert.equal(reparsed.rows[0][1], "Shipped | Verified");
  assert.equal(reparsed.rows[1][0], "Bullets");
  assert.equal(reparsed.alignments[3], "left");

  const trimmedRow = deleteTableRow(reparsed, 1);
  assert.equal(trimmedRow.rows.length, 1);
  const trimmedCol = deleteTableColumn(trimmedRow, 3);
  assert.equal(trimmedCol.headers.length, 3);

  const def = createDefaultTable(2, 2);
  assert.equal(def.headers.length, 2);
  assert.equal(def.rows.length, 2);
});
