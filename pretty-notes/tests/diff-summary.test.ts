import test from "node:test";
import assert from "node:assert/strict";
import { describeEdit } from "../js/diff-summary.js";
import { buildFinal, repair } from "../js/diff-repair.js";
import { PROMPTS } from "../js/constants.js";

const NO_CAPS_RE = /capital|casing|case change/i;

test("PROMPTS contain the updated strict instructions", () => {
  assert.match(PROMPTS.pretty, /Keep every word exactly/i);
  assert.match(PROMPTS.pretty, /Never add, remove, reword, reorder, or correct/i);
  assert.match(PROMPTS.proofread, /Fix only spelling, punctuation, and obvious grammar/i);
  assert.match(PROMPTS.proofread, /Do not rewrite sentences/i);
  assert.match(PROMPTS.polishGeneral, /spelling, grammar, punctuation, and flow/i);
  assert.match(PROMPTS.polishProfessional, /crisp, professional tone/i);
  assert.match(PROMPTS.polishSimple, /plain, direct, easy-to-scan/i);
  assert.match(PROMPTS.polishFriendly, /warm, conversational tone/i);
  assert.match(PROMPTS.summary, /1-2 sentence overview/i);
  assert.match(PROMPTS.extend, /same topic/i);
});

test("describeEdit explains pretty layout changes with every word kept and no capitalisation mention", () => {
  const orig = "met with Ana and Tom tuesday about the new login page. ana wants it simpler, tom will test it friday. problem: people forget there password. we need to fix the reset email too. maybe add google sign in later";
  const finalText = "# Login page\n\n- met with Ana and Tom tuesday about the new login page.\n- ana wants it simpler, tom will test it friday.\n- problem: people forget there password.\n- we need to fix the reset email too.\n- maybe add google sign in later";

  const summary = describeEdit({
    action: "pretty",
    reviewMode: "pretty",
    origText: orig,
    finalText,
    flags: [],
    fallbackCount: 0,
    restructured: false
  });

  assert.equal(summary.description, "Added a heading and split the text into a list. Every word kept.");
  assert.doesNotMatch(summary.description, NO_CAPS_RE);
});

test("describeEdit explains proofread spelling and punctuation fixes without mentioning capitalisation", () => {
  const orig = "met with Ana and Tom tuesday about the new login page. ana wants it simpler, tom will test it friday. problem: people forget there password. we need to fix the reset email too. maybe add google sign in later";
  const out = "Met with Ana and Tom Tuesday about the new login page. Ana wants it simpler; Tom will test it Friday. Problem: people forget their password. We need to fix the reset email too. Maybe add Google sign in later.";
  const res = repair({ orig, out, choices: {}, defaultChoice: "model" }, 0, false, "polish");
  const finalText = buildFinal(res.parts);

  const summary = describeEdit({
    action: "proofread",
    reviewMode: "polish",
    origText: orig,
    finalText,
    flags: res.flags,
    fallbackCount: 0,
    restructured: false
  });

  assert.equal(summary.description, "Fixed spelling and punctuation. Voice unchanged.");
  assert.doesNotMatch(summary.description, NO_CAPS_RE);
});

test("describeEdit counts rewritten sentences in polish mode and keeps facts safety line", () => {
  const orig = "We met with Ana and Tom about the new login page on Tuesday. Ana wants the login page to feel much simpler for users. Tom will test the new reset email flow on Friday.";
  const out = "We met Ana and Tom on Tuesday to review the new login page. Ana asked to make the login page simpler for users. Tom plans to test the reset email flow on Friday.";
  const res = repair({ orig, out, choices: {}, defaultChoice: "model" }, 0, false, "polish");
  const finalText = buildFinal(res.parts);

  const summary = describeEdit({
    action: "polishGeneral",
    reviewMode: "polish",
    origText: orig,
    finalText,
    flags: res.flags,
    fallbackCount: res.fallback ? 1 : 0,
    restructured: false
  });

  assert.equal(res.fallback, false);
  assert.equal(summary.description, "Rewrote 3 sentences for clarity. All facts kept.");
  assert.doesNotMatch(summary.description, NO_CAPS_RE);
});

test("describeEdit handles fallback, template restructure, and selection scope cleanly", () => {
  const fb = describeEdit({
    action: "pretty",
    reviewMode: "pretty",
    origText: "alpha beta gamma delta",
    finalText: "alpha beta gamma delta",
    flags: [],
    fallbackCount: 1,
    restructured: false,
    scopeWordCount: 4
  });
  assert.equal(fb.scopeLabel, "Selection only · 4 words");
  assert.match(fb.description, /left 1 section unchanged/i);
  assert.doesNotMatch(fb.description, NO_CAPS_RE);

  const tpl = describeEdit({
    action: "template",
    reviewMode: "template",
    origText: "alpha beta",
    finalText: "# Meeting\n- Notes",
    flags: [],
    fallbackCount: 0,
    restructured: true
  });
  assert.equal(tpl.description, "Reorganized into the template. Review before accepting.");
  assert.doesNotMatch(tpl.description, NO_CAPS_RE);
});

test("describeEdit reports spelling and punctuation (not rewritten sentences) for spelling-only polish edits", () => {
  const orig = "problem: people forget there password. we need to fix the reset email too";
  const out = "Problem: people forget their password. We need to fix the reset email too.";
  const res = repair({ orig, out, choices: {}, defaultChoice: "model" }, 0, false, "polish");
  const finalText = buildFinal(res.parts);

  const summary = describeEdit({
    action: "polish",
    reviewMode: "polish",
    origText: orig,
    finalText,
    flags: res.flags,
    fallbackCount: 0,
    restructured: false
  });
  assert.equal(summary.description, "Fixed spelling and punctuation. All facts kept.");
  assert.doesNotMatch(summary.description, NO_CAPS_RE);
});

test("describeEdit describes Markdown table conversion and only says Every word kept when true", () => {
  const orig = "- Frontend: Maya\n- Backend: Liam\n- Design: Sora";
  const out = [
    "### Team Assignments",
    "",
    "| Role | Owner | Status |",
    "| --- | --- | --- |",
    "| Frontend | Maya | TBD |",
    "| Backend | Liam | TBD |",
    "| Design | Sora | TBD |"
  ].join("\n");
  const run = { orig, out, choices: {} as Record<number, string>, defaultChoice: "orig" };
  const res = repair(run, 0, false, "pretty");
  const finalText = buildFinal(res.parts);

  const summary = describeEdit({
    action: "pretty",
    reviewMode: "pretty",
    origText: orig,
    finalText,
    flags: res.flags,
    fallbackCount: res.fallback ? 1 : 0,
    restructured: false
  });
  assert.equal(res.fallback, false);
  assert.match(summary.description, /organized data into a table/i);
  assert.match(summary.description, /Every word kept\./);

  const headerFlag = res.flags.find(f => f.now.includes("Role"));
  assert.ok(headerFlag);
  run.choices[headerFlag.flagIdx] = "model";
  const keptRes = repair(run, 0, false, "pretty");
  const keptSummary = describeEdit({
    action: "pretty",
    reviewMode: "pretty",
    origText: orig,
    finalText: buildFinal(keptRes.parts),
    flags: keptRes.flags,
    fallbackCount: 0,
    restructured: false
  });
  assert.match(keptSummary.description, /organized data into a table/i);
  assert.match(keptSummary.description, /1 wording edit kept\./);
  assert.doesNotMatch(keptSummary.description, /Every word kept\./);
});

test("describeEdit never claims Every word kept on fallback-overridden drafts or missing words", () => {
  const overridden = describeEdit({
    action: "pretty",
    reviewMode: "pretty",
    origText: "alpha beta gamma delta epsilon",
    finalText: "completely different unrelated output words here now",
    flags: [],
    fallbackCount: 0,
    fallbackOverriddenCount: 1,
    restructured: false
  });
  assert.equal(overridden.description, "Using model draft. Review wording before accepting.");
  assert.doesNotMatch(overridden.description, /Every word kept/i);

  const missingWord = describeEdit({
    action: "pretty",
    reviewMode: "pretty",
    origText: "alpha beta gamma",
    finalText: "alpha gamma",
    flags: [],
    fallbackCount: 0,
    restructured: false
  });
  assert.doesNotMatch(missingWord.description, /Every word kept/i);
});
