import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDiffReviewViewModel,
  computeTokenBudget,
  DIFF_REVIEW_ACTIONS,
  getReviewModeForAction,
  parsePercentFromStatus,
  resolveSystemPrompt,
  toggleRunModelDraft,
  updateRunFlagChoice
} from "../src/core/ai/prompts.ts";
import type { DiffRun } from "../src/core/diff/repair.ts";

describe("AI prompts & Diff Review view model", () => {
  it("resolves prompts and review modes accurately", () => {
    assert.equal(DIFF_REVIEW_ACTIONS.has("pretty"), true);
    assert.equal(DIFF_REVIEW_ACTIONS.has("proofread"), true);
    assert.equal(DIFF_REVIEW_ACTIONS.has("summary"), false);
    assert.equal(getReviewModeForAction("pretty"), "pretty");
    assert.equal(getReviewModeForAction("template"), "template");
    assert.equal(getReviewModeForAction("polishProfessional"), "polish");
    assert.match(resolveSystemPrompt("custom", "Extract risks"), /Extract risks/);
    assert.match(resolveSystemPrompt("template", "# Goal\n"), /# Goal/);
  });

  it("computes clamped token budgets and parses status percentages", () => {
    assert.equal(computeTokenBudget("short note", "diagram"), 1400);
    assert.equal(computeTokenBudget("short note", "summary"), 1024);
    assert.equal(computeTokenBudget("a", "pretty"), 768);
    assert.equal(computeTokenBudget("a".repeat(12000), "pretty"), 4096);
    assert.equal(parsePercentFromStatus("Downloading Qwen3.5 42%"), 42);
    assert.equal(parsePercentFromStatus("No percent here"), null);
    assert.equal(parsePercentFromStatus("150%"), 100);
  });

  it("builds plain-language diff review view models and toggles flag choices cleanly", () => {
    const runs: DiffRun[] = [
      {
        orig: "hello world we shipped fast",
        out: "# Heading\n\nhello world we shipped quickly",
        choices: {},
        defaultChoice: "orig"
      }
    ];

    const restoredVm = buildDiffReviewViewModel({
      runs,
      action: "pretty",
      reviewMode: "pretty",
      keepCase: true
    });
    assert.equal(restoredVm.totalFlags, 2);
    assert.equal(restoredVm.hasRestored, true);
    assert.match(restoredVm.summary.safety, /Every word kept/i);
    assert.match(restoredVm.finalText, /fast/);

    const acceptedRuns = updateRunFlagChoice(runs, 0, 1, "model");
    const keptVm = buildDiffReviewViewModel({
      runs: acceptedRuns,
      action: "pretty",
      reviewMode: "pretty",
      keepCase: true
    });
    assert.equal(keptVm.hasAdded, true);
    assert.match(keptVm.finalText, /quickly/);
    assert.match(keptVm.summary.safety, /1 wording edit kept/i);

    const toggled = toggleRunModelDraft(runs, 0);
    assert.equal(toggled[0].useModelDraft, true);
    assert.equal(runs[0].useModelDraft, undefined);
  });
});
