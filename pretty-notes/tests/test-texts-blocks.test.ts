import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBlocksFromTokens,
  replaceBlockRaw,
  splitFallbackBlocks,
  toggleTaskCheckboxInMarkdown
} from "../js/markdown-blocks.js";
import {
  buildSamplePreviewLines,
  getTestTextPreset,
  TEST_TEXT_PRESETS
} from "../js/test-texts.js";

test("buildBlocksFromTokens preserves lossless Markdown round-trip including spaces", () => {
  const tokens = [
    { type: "heading", raw: "# Title\n" },
    { type: "space", raw: "\n" },
    { type: "paragraph", raw: "Hello world.\n" },
    { type: "space", raw: "\n" },
    { type: "code", lang: "mermaid", raw: "```mermaid\nmindmap\n  root((A))\n```\n" }
  ];
  const blocks = buildBlocksFromTokens(tokens);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].raw, "# Title\n\n");
  assert.equal(blocks[1].raw, "Hello world.\n\n");
  assert.equal(blocks[2].lang, "mermaid");
  assert.equal(blocks.map(b => b.raw).join(""), tokens.map(t => t.raw).join(""));
});

test("toggleTaskCheckboxInMarkdown flips only the targeted task item", () => {
  const src = "- [ ] First task\n- [x] Second task\n- [ ] Third task";
  const step1 = toggleTaskCheckboxInMarkdown(src, 0, true);
  assert.equal(step1, "- [x] First task\n- [x] Second task\n- [ ] Third task");

  const step2 = toggleTaskCheckboxInMarkdown(step1, 1, false);
  assert.equal(step2, "- [x] First task\n- [ ] Second task\n- [ ] Third task");
});

test("replaceBlockRaw preserves block separators cleanly", () => {
  const blocks = [
    { raw: "# Title\n\n" },
    { raw: "Old paragraph.\n\n" },
    { raw: "- Item 1" }
  ];
  const merged = replaceBlockRaw(blocks, 1, "New paragraph.");
  assert.equal(merged, "# Title\n\nNew paragraph.\n\n- Item 1");
});

test("splitFallbackBlocks returns non-empty segments matching input", () => {
  const md = "# Head\n\nPara one.\n\nPara two.";
  const parts = splitFallbackBlocks(md);
  assert.ok(parts.length >= 2);
  assert.equal(parts.map((p: { raw: string }) => p.raw).join(""), md);
});

test("TEST_TEXT_PRESETS entries match the JSON preset schema with unique IDs", () => {
  assert.ok(Array.isArray(TEST_TEXT_PRESETS), "presets must be an array");
  assert.ok(TEST_TEXT_PRESETS.length > 0, "presets must not be empty");

  const seenIds = new Set<string>();
  for (const preset of TEST_TEXT_PRESETS) {
    assert.equal(typeof preset.id, "string");
    assert.match(preset.id, /^[a-z0-9][a-z0-9-]*$/, `invalid preset id "${preset.id}"`);
    assert.equal(seenIds.has(preset.id), false, `duplicate preset id "${preset.id}"`);
    seenIds.add(preset.id);

    assert.equal(typeof preset.name, "string");
    assert.ok(preset.name.trim().length > 0, `preset "${preset.id}" needs a name`);
    assert.equal(typeof preset.desc, "string");
    assert.ok(preset.desc.trim().length > 0, `preset "${preset.id}" needs a desc`);
    assert.equal(typeof preset.body, "string");
    assert.ok(preset.body.trim().length > 0, `preset "${preset.id}" needs a body`);
    if (preset.icon !== undefined) {
      assert.equal(typeof preset.icon, "string");
    }

    assert.equal(getTestTextPreset(preset.id), preset);
  }

  assert.equal(getTestTextPreset("does-not-exist"), null);
});

test("buildSamplePreviewLines extracts readable preview lines cleanly", () => {
  const lines = buildSamplePreviewLines(
    "# Title\n\n> A **quote**\n\n- [x] Done task\n- [ ] Open task\n\n```mermaid\nmindmap\n  root((A))\n```\n",
    8
  );
  assert.equal(lines[0].kind, "h1");
  assert.equal(lines[0].text, "Title");
  assert.equal(lines[1].kind, "quote");
  assert.equal(lines[1].text, "A quote");
  assert.equal(lines[2].kind, "task-done");
  assert.equal(lines[3].kind, "task");
  assert.equal(lines[4].kind, "diagram");
  assert.ok(lines.length <= 8);
});
