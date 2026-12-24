import test from "node:test";
import assert from "node:assert/strict";
import {
  align,
  applyAutoCleanup,
  AUTO_CLEANUP_LABELS,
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

test("words masks task checkbox markers and br tags without shifting offsets", () => {
  const src = "- [x] Milk\n- [X] Eggs<br/>Toast";
  const w = words(src);
  assert.deepEqual(
    w.map(item => item.t),
    ["Milk", "Eggs", "Toast"]
  );
  for (const item of w) {
    assert.equal(src.slice(item.s, item.e), item.t);
  }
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

test("repair handles one added word in pretty mode as a flag instead of fallback", () => {
  const shortRun = {
    orig: "buy milk",
    out: "please buy milk",
    choices: {} as Record<number, string>,
    defaultChoice: "orig"
  };
  const res = repair(shortRun, 0, false, "pretty");
  assert.equal(res.fallback, false);
  assert.equal(res.flags.length, 1);
  assert.equal(res.flags[0].type, "added");
  assert.equal(res.flags[0].now, "please");
  assert.equal(buildFinal(res.parts), "buy milk");

  shortRun.choices[0] = "model";
  const kept = repair(shortRun, 0, false, "pretty");
  assert.equal(buildFinal(kept.parts), "please buy milk");
});

test("repair handles one removed word in pretty mode as a flag instead of fallback", () => {
  const shortRun = {
    orig: "the milk",
    out: "milk",
    choices: {} as Record<number, string>,
    defaultChoice: "orig"
  };
  const res = repair(shortRun, 0, false, "pretty");
  assert.equal(res.fallback, false);
  assert.equal(res.flags.length, 1);
  assert.equal(res.flags[0].type, "removed");
  assert.equal(res.flags[0].was, "the");
  assert.equal(buildFinal(res.parts), "the milk");

  shortRun.choices[0] = "model";
  const kept = repair(shortRun, 0, false, "pretty");
  assert.equal(buildFinal(kept.parts), "milk");
});

test("repair accepts plain text or bullets converted to a Markdown table with added headers", () => {
  const run = {
    orig: "- Frontend: Maya\n- Backend: Liam\n- Design: Sora",
    out: [
      "### Team Assignments",
      "",
      "| Role | Owner | Status |",
      "| --- | --- | --- |",
      "| Frontend | Maya | TBD |",
      "| Backend | Liam | TBD |",
      "| Design | Sora | TBD |"
    ].join("\n"),
    choices: {} as Record<number, string>,
    defaultChoice: "orig"
  };
  const res = repair(run, 0, false, "pretty");
  assert.equal(res.fallback, false);
  assert.ok(res.flags.length > 0);
  // Preserves valid Markdown table pipe columns even before keeping added headers.
  const defaultFinal = buildFinal(res.parts);
  assert.match(defaultFinal, /\| --- \| --- \| --- \|/);
  assert.match(defaultFinal, /\| \| \| \|/);
  assert.doesNotMatch(defaultFinal, /TBD/);

  // Keeping the header flag restores the table header text.
  const headerFlag = res.flags.find(f => f.now.includes("Role"));
  assert.ok(headerFlag);
  run.choices[headerFlag.flagIdx] = "model";
  const kept = repair(run, 0, false, "pretty");
  assert.match(buildFinal(kept.parts), /\| Role \| Owner \| Status \|/);
});

test("repair handles checklist conversion without counting [x] as extra words", () => {
  const run = {
    orig: "milk\neggs\nbread\ncheese",
    out: "- [x] milk\n- [x] eggs\n- [x] bread\n- [x] cheese",
    choices: {},
    defaultChoice: "orig"
  };
  const res = repair(run, 0, false, "pretty");
  assert.equal(res.fallback, false);
  assert.equal(res.flags.length, 0);
  assert.equal(buildFinal(res.parts), run.out);
});

test("repair handles reordered sections with original words preserved", () => {
  const run = {
    orig: "fix reset email\npeople forget password\nadd google login",
    out: "## Ideas\n- add google login\n\n## Problem\n- people forget password\n\n## Actions\n- fix reset email",
    choices: {},
    defaultChoice: "orig"
  };
  const res = repair(run, 0, false, "pretty");
  assert.equal(res.fallback, false);
  assert.ok(res.flags.length > 0);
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

test("repair falls back on gross rewrite or empty output, and supports explicit override", () => {
  const run = {
    orig: "alpha beta gamma delta epsilon",
    out: "completely different unrelated output words here now",
    choices: {},
    defaultChoice: "orig",
    useModelDraft: false
  };
  const prettyRes = repair(run, 0, false, "pretty");
  assert.equal(prettyRes.fallback, true);
  assert.equal(prettyRes.hasModelDraft, true);
  assert.equal(prettyRes.flags.length, 0);
  assert.equal(buildFinal(prettyRes.parts), run.orig);

  run.useModelDraft = true;
  const overridden = repair(run, 0, false, "pretty");
  assert.equal(overridden.fallback, false);
  assert.equal(overridden.fallbackOverridden, true);
  assert.equal(buildFinal(overridden.parts), run.out);

  const emptyRes = repair({ orig: "hello world", out: "   ", choices: {}, defaultChoice: "orig" }, 0, false, "pretty");
  assert.equal(emptyRes.fallback, true);
  assert.equal(emptyRes.hasModelDraft, false);

  const tplRes = repair({ ...run, useModelDraft: false }, 0, false, "template");
  assert.equal(tplRes.restructured, true);
  assert.equal(buildFinal(tplRes.parts), run.out);
});

test("applyAutoCleanup skips empty fallback flags and classifies real flagged changes", async () => {
  let calls = 0;
  const fallbackRun = {
    orig: "alpha beta gamma delta epsilon",
    out: "completely different unrelated output words here now",
    choices: {},
    defaultChoice: "orig"
  };
  const fbRes = repair(fallbackRun, 0, false, "pretty");
  assert.equal(fbRes.flags.length, 0);
  const skipped = await applyAutoCleanup({
    runs: [fallbackRun],
    flags: fbRes.flags,
    classify: async () => {
      calls++;
      return { labels: [AUTO_CLEANUP_LABELS[0]] };
    }
  });
  assert.equal(skipped, 0);
  assert.equal(calls, 0);

  const editRun = {
    orig: "Buy milk and fresh apples today.",
    out: "- Buy milk and crisp apples.",
    choices: {} as Record<number, string>,
    defaultChoice: "orig"
  };
  const editRes = repair(editRun, 0, false, "pretty");
  assert.equal(editRes.flags.length, 2);
  const processed = await applyAutoCleanup({
    runs: [editRun],
    flags: editRes.flags,
    classify: async (premise: string) => ({
      labels: premise.includes("[crisp]") ? [AUTO_CLEANUP_LABELS[0]] : [AUTO_CLEANUP_LABELS[1]]
    })
  });
  assert.equal(processed, 2);
  assert.equal(editRun.choices[0], "model");
  assert.equal(editRun.choices[1], "orig");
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
