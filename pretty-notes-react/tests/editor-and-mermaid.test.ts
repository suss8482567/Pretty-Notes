import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildSamplePreviewLines, TEST_TEXT_PRESETS } from "../src/core/data/samples.ts";
import {
  getSlashCommandContext,
  handleListBackspace,
  handleListEnter,
  indentLines,
  toggleLinePrefix
} from "../src/core/editor/list-editing.ts";
import {
  buildBlocksFromTokens,
  toggleTaskCheckboxInMarkdown
} from "../src/core/editor/markdown-blocks.ts";
import {
  detectMermaidDiagramType,
  getPiePercentages,
  moveFlowchartStep,
  mutateMindmapAddChild,
  mutateMindmapAddSibling,
  parseMermaidBuilderModel,
  serializeMermaidBuilderModel
} from "../src/core/editor/mermaid-builder.ts";
import {
  createHistoryStack,
  joinDocumentSegments,
  splitDocumentSegments,
  textMarkdownToEditorHtml
} from "../src/core/editor/rich-document.ts";
import {
  filterSlashCommands,
  getSlashInsertionSnippet,
  groupSlashCommands,
  stripSlashQuery
} from "../src/core/editor/slash-commands.ts";
import {
  addTableColumn,
  addTableRow,
  createDefaultTable,
  cycleTableColumnAlignment,
  deleteTableColumn,
  deleteTableRow,
  isMarkdownTableBlock,
  parseMarkdownTable,
  serializeMarkdownTable,
  updateTableCell
} from "../src/core/editor/table-editing.ts";
import { tokenizeMarkdown } from "../src/core/editor/preview.ts";

describe("table editing", () => {
  it("parses, mutates, and serializes GFM tables", () => {
    let table = createDefaultTable(2, 1);
    table = updateTableCell(table, -1, 0, "Name");
    table = updateTableCell(table, 0, 0, "Alice|Bob");
    table = addTableRow(table);
    table = addTableColumn(table);
    table = cycleTableColumnAlignment(table, 0);
    table = deleteTableRow(table, 1);
    table = deleteTableColumn(table, 2);

    const md = serializeMarkdownTable(table);
    assert.equal(isMarkdownTableBlock(md), true);
    const parsed = parseMarkdownTable(md);
    assert.ok(parsed);
    assert.equal(parsed.headers[0], "Name");
    assert.equal(parsed.alignments[0], "left");
    assert.equal(parsed.rows[0][0], "Alice|Bob");
  });
});

describe("list editing and slash commands", () => {
  it("continues and outdents lists and toggles prefixes cleanly", () => {
    const enter = handleListEnter("1. first", 8);
    assert.equal(enter.handled, true);
    assert.equal(enter.value, "1. first\n2. ");

    const back = handleListBackspace("  - [ ] ", 8);
    assert.equal(back.handled, true);
    assert.equal(back.value, "- [ ] ");

    const indented = indentLines("alpha", 0, 5, 2);
    assert.equal(indented.value, "  alpha");

    const toggled = toggleLinePrefix("- alpha", 0, 7, "task");
    assert.equal(toggled.value, "- [ ] alpha");
  });

  it("detects valid slash context and suppresses URLs/paths", () => {
    assert.ok(getSlashCommandContext("/tab", 4));
    assert.equal(getSlashCommandContext("https://a.com/tab", 17), null);
    assert.equal(getSlashCommandContext("/usr", 4), null);

    const hits = filterSlashCommands("tbl");
    assert.equal(hits[0].id, "table");
    const grouped = groupSlashCommands(hits);
    assert.equal(grouped[0].id, "visual");
    assert.equal(stripSlashQuery("Hello /tab", { start: 6, end: 10 }), "Hello ");
    assert.equal(getSlashInsertionSnippet("table")?.blockKind, "table");
  });
});

describe("rich document + markdown blocks", () => {
  it("splits and rejoins segments and converts text markdown to HTML", () => {
    const md = "# Title\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```mermaid\nmindmap\n  root((R))\n```";
    const segs = splitDocumentSegments(md);
    assert.equal(segs.some(s => s.type === "table"), true);
    assert.equal(segs.some(s => s.type === "mermaid"), true);
    assert.equal(joinDocumentSegments(segs), md);
    assert.match(textMarkdownToEditorHtml("==hi== **bold**"), /<mark>hi<\/mark>/);
  });

  it("splits marked tokens losslessly and manages undo/redo stack", () => {
    const md = "# Title\n\n- [ ] Task one\n- [x] Task two\n";
    const blocks = buildBlocksFromTokens(tokenizeMarkdown(md));
    assert.equal(blocks.map(b => b.raw).join(""), md);
    assert.match(toggleTaskCheckboxInMarkdown(md, 0, true), /- \[x\] Task one/);

    const history = createHistoryStack(2);
    history.reset({ title: "A", body: "1" });
    history.push({ title: "A", body: "2" });
    assert.equal(history.undo()?.body, "1");
    assert.equal(history.redo()?.body, "2");
  });
});

describe("mermaid builder + sample presets", () => {
  it("round-trips pie, mindmap, and linear flowchart models", () => {
    const pie = parseMermaidBuilderModel('pie showData\n  title Demo\n  "A" : 75\n  "B" : 25');
    assert.equal(pie?.type, "pie");
    assert.deepEqual(getPiePercentages(pie?.type === "pie" ? pie.slices : []), [75, 25]);
    assert.match(serializeMermaidBuilderModel(pie), /"A" : 75/);

    const mm = parseMermaidBuilderModel("mindmap\n  root((Idea))\n    One\n    Two");
    assert.equal(mm?.type, "mindmap");
    if (mm?.type === "mindmap") {
      const withChild = mutateMindmapAddChild(mm.nodes, 0, "Sub");
      const withSib = mutateMindmapAddSibling(withChild.nodes, 0, "Three");
      assert.equal(withSib.nodes.length, 4);
      assert.match(serializeMermaidBuilderModel({ ...mm, nodes: withSib.nodes }), /Sub/);
    }

    const fc = parseMermaidBuilderModel("flowchart TD\n  A([Start]) --> B[Work]");
    assert.equal(fc?.type, "flowchart");
    assert.equal(detectMermaidDiagramType("flowchart TD\n  A --> B"), "flowchart");
    if (fc?.type === "flowchart") {
      const moved = moveFlowchartStep(fc.steps, 0, 1);
      assert.equal(moved[0].label, "Work");
    }
  });

  it("loads isolated sample presets and builds preview rows", () => {
    assert.ok(TEST_TEXT_PRESETS.length > 0);
    for (const preset of TEST_TEXT_PRESETS) {
      assert.ok(preset.id && preset.body);
    }
    const rows = buildSamplePreviewLines("# Title\n\n- [x] Done\n- item");
    assert.equal(rows[0].kind, "h1");
    assert.equal(rows[1].kind, "task-done");
    assert.equal(rows[2].kind, "bullet");
  });
});
