import test from "node:test";
import assert from "node:assert/strict";
import {
  align,
  buildFinal,
  chunk,
  preserveCaseFromModel,
  repair,
  stripAccentsQuotes,
  words
} from "../js/diff-repair.js";
import { deriveTitle } from "../js/storage.js";

test("words masks code fence language tags and preserves word offsets", () => {
  const src = "```typescript\nconst x = 1;\n```";
  const w = words(src);
  assert.deepEqual(
    w.map(item => item.t),
    ["const", "x", "1"]
  );
});

test("stripAccentsQuotes normalizes diacritics and apostrophes", () => {
  assert.equal(stripAccentsQuotes("Café’s"), "Cafes");
});

test("repair restores dropped and altered words in pretty mode by default", () => {
  const run = {
    orig: "Buy milk and fresh apples today.",
    out: "- Buy milk and **crisp** apples.",
    choices: {},
    defaultChoice: "orig"
  };
  const res = repair(run, 0, false, "pretty");
  assert.equal(res.fallback, false);
  assert.equal(res.flags.length, 2);
  assert.equal(res.flags[0].type, "changed");
  assert.equal(res.flags[0].was, "fresh");
  assert.equal(res.flags[0].now, "crisp");
  assert.equal(res.flags[1].type, "removed");
  assert.equal(res.flags[1].was, "today");
  assert.equal(buildFinal(res.parts), "- Buy milk and **fresh** apples today.");
});

test("repair respects user choice to keep model edit", () => {
  const run = {
    orig: "Buy milk and fresh apples today.",
    out: "- Buy milk and crisp apples today.",
    choices: { 0: "model" },
    defaultChoice: "orig"
  };
  const res = repair(run, 0, false, "pretty");
  assert.equal(res.flags.length, 1);
  assert.equal(res.flags[0].choice, "model");
  assert.equal(buildFinal(res.parts), "- Buy milk and crisp apples today.");
});

test("repair preserves capitalisation when keepCase is true", () => {
  const run = {
    orig: "hello WORLD",
    out: "Hello world",
    choices: {},
    defaultChoice: "orig"
  };
  const reverted = repair(run, 0, true, "pretty");
  assert.equal(reverted.cases, 2);
  assert.equal(buildFinal(reverted.parts), "hello WORLD");

  const kept = repair(run, 0, false, "pretty");
  assert.equal(buildFinal(kept.parts), "Hello world");
});

test("repair falls back to original in pretty mode on heavy rewrite, but allows restructure in template mode", () => {
  const run = {
    orig: "alpha beta gamma delta epsilon",
    out: "completely different unrelated output words here now",
    choices: {},
    defaultChoice: "orig"
  };
  const prettyRes = repair(run, 0, false, "pretty");
  assert.equal(prettyRes.fallback, true);
  assert.equal(buildFinal(prettyRes.parts), run.orig);

  const tplRes = repair(run, 0, false, "template");
  assert.equal(tplRes.restructured, true);
  assert.equal(buildFinal(tplRes.parts), run.out);
});

test("buildFinal cleans extra spaces around deleted model additions", () => {
  const final = buildFinal([
    { t: "Hello " },
    { t: "extra", k: "del" },
    { t: " world." }
  ]);
  assert.equal(final, "Hello world.");
});

test("preserveCaseFromModel matches lower, upper, and title case", () => {
  assert.equal(preserveCaseFromModel("Café", "cafe"), "café");
  assert.equal(preserveCaseFromModel("Café", "CAFE"), "CAFÉ");
  assert.equal(preserveCaseFromModel("café", "Cafe"), "Café");
});

test("chunk splits long text into non-empty parts within bounds", () => {
  const para = "Word ".repeat(60).trim();
  const text = `${para}\n\n${para}\n\n${para}`;
  const parts = chunk(text, 350, 700);
  assert.ok(parts.length >= 2);
  assert.ok(parts.every(p => p.trim().length > 0 && p.length <= 700));
});

test("align matches identical sequences and deriveTitle strips markdown headings", () => {
  const a = words("one two three");
  const b = words("one extra two three");
  assert.deepEqual(align(a, b), [[0, 0], [1, 2], [2, 3]]);
  assert.equal(deriveTitle("##  Weekly Sync  \nNotes"), "Weekly Sync");
  assert.equal(deriveTitle("\n   \n"), "Untitled note");
});
