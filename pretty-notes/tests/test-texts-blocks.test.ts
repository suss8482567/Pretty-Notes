import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBlocksFromTokens,
  replaceBlockRaw,
  splitFallbackBlocks,
  toggleTaskCheckboxInMarkdown
} from "../js/markdown-blocks.js";
import { getTestTextPreset, TEST_TEXT_PRESETS } from "../js/test-texts.js";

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

test("TEST_TEXT_PRESETS cover all four requested modes accurately", () => {
  assert.deepEqual(
    TEST_TEXT_PRESETS.map(p => p.id),
    ["unformatted-text", "unformatted-all", "formatted-text", "formatted-all"]
  );

  const unfText = getTestTextPreset("unformatted-text");
  assert.ok(unfText);
  assert.equal(/^#{1,6}\s|^[-*+]\s|^\|.*\|$/m.test(unfText.body), false);

  const unfAll = getTestTextPreset("unformatted-all");
  assert.ok(unfAll);
  assert.equal(/^#{1,6}\s|^[-*+]\s|^\|.*\|$/m.test(unfAll.body), false);

  const fmtText = getTestTextPreset("formatted-text");
  assert.ok(fmtText);
  assert.match(fmtText.body, /^#\s/m);
  assert.match(fmtText.body, /^>\s/m);
  assert.equal(/^[-*+]\s|^\d+\.\s|^\|.*\|$|^```/m.test(fmtText.body), false);

  const fmtAll = getTestTextPreset("formatted-all");
  assert.ok(fmtAll);
  assert.match(fmtAll.body, /^#\s/m);
  assert.match(fmtAll.body, /^- \[[ x]\] /m);
  assert.match(fmtAll.body, /^\| .+ \|$/m);
  assert.match(fmtAll.body, /```mermaid/);

  // Unformatted and formatted presets must represent the same underlying information.
  for (const term of ["onboarding friction", "sixty-five", "english", "french", "spanish", "tabular"]) {
    assert.ok(
      unfText.body.toLowerCase().includes(term.replace("-", " ")) || unfText.body.toLowerCase().includes(term),
      `unformatted-text missing "${term}"`
    );
    assert.ok(fmtText.body.toLowerCase().includes(term), `formatted-text missing "${term}"`);
  }

  for (const term of ["maya", "liam", "sora", "420ms", "85mb", "qwen3", "llama", "610ms", "sanitizeSvg", "45"]) {
    assert.ok(unfAll.body.toLowerCase().includes(term.toLowerCase()), `unformatted-all missing "${term}"`);
    assert.ok(fmtAll.body.toLowerCase().includes(term.toLowerCase()), `formatted-all missing "${term}"`);
  }
});
