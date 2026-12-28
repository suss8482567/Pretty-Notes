import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  align,
  buildFinal,
  chunk,
  repair,
  shouldFallbackToOriginal,
  words
} from "../src/core/diff/repair.ts";
import { describeEdit } from "../src/core/diff/summary.ts";
import {
  applySelectionReplacement,
  formatSelectionSummaryLabel,
  resolveSelectionScope
} from "../src/core/diff/selection-range.ts";

describe("diff repair (Uint32Array LCS)", () => {
  it("aligns matching words and preserves exact original words in pretty mode", () => {
    const res = repair(
      { orig: "hello world today", out: "# hello earth today\n- extra" },
      0,
      true,
      "pretty"
    );
    assert.equal(res.fallback, false);
    assert.equal(res.flags.length, 2);
    const finalText = buildFinal(res.parts);
    assert.match(finalText, /hello world today/);
    assert.doesNotMatch(finalText, /earth/);
    assert.doesNotMatch(finalText, /extra/);
  });

  it("handles model draft override and polish fallback guard", () => {
    const orig = words("one two three four five six");
    const out = words("alpha beta gamma delta epsilon zeta");
    assert.equal(shouldFallbackToOriginal({ origWords: orig, outWords: out, matchedCount: 0, reviewMode: "polish" }), true);

    const overridden = repair(
      { orig: "one two three four five", out: "totally different draft output", useModelDraft: true },
      0,
      false,
      "pretty"
    );
    assert.equal(overridden.fallback, false);
    assert.equal(overridden.fallbackOverridden, true);
  });

  it("splits long text into bounded chunks and aligns tokens cleanly", () => {
    const a = words("alpha beta gamma delta");
    const b = words("alpha gamma delta");
    assert.deepEqual(align(a, b), [[0, 0], [2, 1], [3, 2]]);

    const big = Array.from({ length: 10 }, (_, i) => `Paragraph ${i} ` + "x".repeat(240)).join("\n\n");
    const parts = chunk(big, 500, 900);
    assert.ok(parts.length >= 2);
  });
});

describe("diff summary", () => {
  it("produces plain-language summary without mentioning casing", () => {
    const summary = describeEdit({
      action: "pretty",
      reviewMode: "pretty",
      origText: "alpha beta gamma",
      finalText: "# Alpha\n\n- beta\n- gamma",
      flags: []
    });
    assert.match(summary.description, /added a heading/i);
    assert.match(summary.safety, /Every word kept/i);
  });
});

describe("selection range resolution", () => {
  it("resolves rendered selection back onto raw Markdown and splices cleanly", () => {
    const body = "# Title\n\nKeep **bold words** right here.";
    const scope = resolveSelectionScope({
      fullBody: body,
      selectedText: "bold words",
      contextBefore: "Keep ",
      contextAfter: " right"
    });
    assert.ok(scope);
    assert.equal(scope.text, "bold words");
    assert.equal(applySelectionReplacement(scope, "italic words"), "# Title\n\nKeep **italic words** right here.");
    assert.equal(formatSelectionSummaryLabel(scope.wordCount), "2 words");
  });
});
