import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDiffReviewViewModel,
  computeTokenBudget,
  DIFF_REVIEW_ACTIONS,
  getReviewModeForAction,
  mergeAutoCleanupChoices,
  parsePercentFromStatus,
  resolveReviewAcceptBody,
  resolveSystemPrompt,
  toggleRunModelDraft,
  updateRunFlagChoice
} from "../src/core/ai/prompts.ts";
import { DEFAULT_PROVIDERS } from "../src/core/ai/constants.ts";
import type { DiffRun } from "../src/core/diff/repair.ts";
import { resolveSelectionScope, reverifySelectionScope } from "../src/core/diff/selection-range.ts";
import { executeAiAction } from "../src/state/ai-runner.ts";
import { INITIAL_REVIEW, runLayaAutoCleanup } from "../src/state/ai-diff-actions.ts";
import { computeTextareaSelectionOffsets, parseBlocks } from "../src/components/block-editor-helpers.ts";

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

  it("matches vanilla token budget (length + 512, clamped 768..4096) and parses status percentages", () => {
    assert.equal(computeTokenBudget("short note", "diagram"), 1400);
    assert.equal(computeTokenBudget("short note", "summary"), 1024);
    assert.equal(computeTokenBudget("a", "pretty"), 768);
    assert.equal(computeTokenBudget("a".repeat(1000), "pretty"), 1512);
    assert.equal(computeTokenBudget("a".repeat(5000), "pretty"), 4096);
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
      keepCase: false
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
      keepCase: false
    });
    assert.equal(keptVm.hasAdded, true);
    assert.match(keptVm.finalText, /quickly/);
    assert.match(keptVm.summary.safety, /1 wording edit kept/i);

    const toggled = toggleRunModelDraft(runs, 0);
    assert.equal(toggled[0].useModelDraft, true);
    assert.equal(runs[0].useModelDraft, undefined);
  });

  it("merges Auto cleanup decisions without overwriting user toggles or model draft overrides", () => {
    const prevRuns: DiffRun[] = [
      {
        orig: "one two three",
        out: "one too tree",
        choices: { 0: "orig" },
        defaultChoice: "orig",
        useModelDraft: true
      }
    ];
    const merged = mergeAutoCleanupChoices(
      prevRuns,
      [
        { runIdx: 0, flagIdx: 0, choice: "model" },
        { runIdx: 0, flagIdx: 1, choice: "model" }
      ],
      new Set(["0:0"])
    );
    assert.equal(merged[0].choices?.[0], "orig");
    assert.equal(merged[0].choices?.[1], "model");
    assert.equal(merged[0].useModelDraft, true);
  });

  it("re-checks selection text against the committed note before Accept", () => {
    const ok = resolveReviewAcceptBody(
      "Header\n\nTarget phrase\n\nFooter updated",
      { start: 8, end: 21, text: "Target phrase" },
      "**Target phrase**"
    );
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.nextBody, "Header\n\n**Target phrase**\n\nFooter updated");
    }

    const stale = resolveReviewAcceptBody(
      "Header\n\nChanged phrase\n\nFooter",
      { start: 8, end: 21, text: "Target phrase" },
      "**Target phrase**"
    );
    assert.equal(stale.ok, false);
  });

  it("computes exact sourceStart/sourceEnd offsets for repeated textarea selections", () => {
    const body = "# Intro\n\nRepeat repeat here.\n";
    const blocks = parseBlocks(body);
    const secondBlockIdx = blocks.findIndex(b => b.raw.includes("Repeat repeat"));
    const localStart = blocks[secondBlockIdx].raw.indexOf("repeat");
    const offsets = computeTextareaSelectionOffsets(
      { mode: "block", index: secondBlockIdx, value: blocks[secondBlockIdx].raw.replace(/\n+$/, "") },
      blocks,
      body,
      localStart,
      localStart + "repeat".length
    );
    const scope = resolveSelectionScope({
      fullBody: body,
      selectedText: "repeat",
      sourceStart: offsets.sourceStart,
      sourceEnd: offsets.sourceEnd
    });
    assert.ok(scope);
    assert.equal(scope.start, offsets.sourceStart);
    assert.equal(scope.end, offsets.sourceEnd);
    assert.equal(body.slice(scope.start, scope.end), "repeat");
  });
});

describe("executeAiAction", () => {
  it("chunks long diff-review runs with vanilla token budgets and merges streamed text", async () => {
    const para = "Word ".repeat(300).trim();
    const longNote = `${para}\n\n${para}`;
    const calls: Array<{ userLen: number; maxTokens: number }> = [];
    const streamed: string[] = [];
    const ac = new AbortController();

    const result = await executeAiAction({
      action: "pretty",
      noteBody: longNote,
      selectedBackend: "auto",
      providers: structuredClone(DEFAULT_PROVIDERS),
      signal: ac.signal,
      onStatus: () => {},
      onStreamText: acc => streamed.push(acc),
      resolveRunnerFn: async () => ({
        label: "Mock local",
        isExternal: false,
        run: async (_sys, user, maxTokens, onToken) => {
          calls.push({ userLen: user.length, maxTokens });
          const out = `Formatted(${calls.length})`;
          onToken?.(out, out);
          return out;
        }
      })
    });

    assert.equal(result.kind, "review");
    if (result.kind === "review") {
      assert.equal(result.runs.length, 2);
      assert.equal(result.runs[0].defaultChoice, "orig");
      assert.equal(result.reviewMode, "pretty");
    }
    assert.equal(calls[0].maxTokens, Math.min(4096, Math.max(768, calls[0].userLen + 512)));
    assert.equal(streamed.at(-1), "Formatted(1)\n\nFormatted(2)");
  });

  it("keeps template actions as a single run with model defaultChoice for polish/template", async () => {
    const longNote = `${"Alpha ".repeat(400)}\n\n${"Beta ".repeat(400)}`;
    let runCount = 0;
    const ac = new AbortController();

    const result = await executeAiAction({
      action: "template",
      noteBody: longNote,
      extraParam: "# Summary\n",
      selectedBackend: "auto",
      providers: structuredClone(DEFAULT_PROVIDERS),
      signal: ac.signal,
      onStatus: () => {},
      onStreamText: () => {},
      resolveRunnerFn: async () => ({
        label: "Mock local",
        isExternal: false,
        run: async () => {
          runCount += 1;
          return "# Summary\n\nAll content";
        }
      })
    });

    assert.equal(runCount, 1);
    assert.equal(result.kind, "review");
    if (result.kind === "review") {
      assert.equal(result.reviewMode, "template");
      assert.equal(result.runs[0].defaultChoice, "model");
    }
  });

  it("caps local panel inputs >10k chars to 6000, uses diagram/summary budgets, and streams output", async () => {
    const bigNote = "x".repeat(12_000);
    const seen: Array<{ len: number; maxTokens: number }> = [];
    const streamed: string[] = [];
    const ac = new AbortController();

    const summary = await executeAiAction({
      action: "summary",
      noteBody: bigNote,
      selectedBackend: "auto",
      providers: structuredClone(DEFAULT_PROVIDERS),
      signal: ac.signal,
      onStatus: () => {},
      onStreamText: acc => streamed.push(acc),
      resolveRunnerFn: async () => ({
        label: "Mock local",
        isExternal: false,
        run: async (_sys, user, maxTokens, onToken) => {
          seen.push({ len: user.length, maxTokens });
          onToken?.("Hel", "Hel");
          onToken?.("lo", "Hello");
          return "Hello";
        }
      })
    });

    assert.equal(summary.kind, "panel");
    assert.deepEqual(seen[0], { len: 6000, maxTokens: 1024 });
    assert.deepEqual(streamed, ["Hel", "Hello"]);

    await executeAiAction({
      action: "diagram",
      noteBody: "A -> B",
      selectedBackend: "ext:ollama",
      providers: structuredClone(DEFAULT_PROVIDERS),
      signal: ac.signal,
      onStatus: () => {},
      onStreamText: () => {},
      resolveRunnerFn: async () => ({
        label: "Mock ext",
        isExternal: true,
        run: async (_sys, user, maxTokens) => {
          seen.push({ len: user.length, maxTokens });
          return "```mermaid\ngraph TD\nA-->B\n```";
        }
      })
    });
    assert.deepEqual(seen[1], { len: 6, maxTokens: 1400 });
  });

  it("throws AbortError and stops remaining chunks when cancelled mid-run", async () => {
    const para = "Paragraph ".repeat(200).trim();
    const longNote = `${para}\n\n${para}`;
    const ac = new AbortController();
    let runCount = 0;

    await assert.rejects(
      executeAiAction({
        action: "polishGeneral",
        noteBody: longNote,
        selectedBackend: "auto",
        providers: structuredClone(DEFAULT_PROVIDERS),
        signal: ac.signal,
        onStatus: () => {},
        onStreamText: () => {},
        resolveRunnerFn: async () => ({
          label: "Mock local",
          isExternal: false,
          run: async () => {
            runCount += 1;
            ac.abort();
            return "partial";
          }
        })
      }),
      (err: unknown) => (err as { name?: string })?.name === "AbortError"
    );
    assert.equal(runCount, 1);
  });

  it("re-verifies candidate selection against a fresh body and returns null on mismatch", () => {
    const scope = resolveSelectionScope({
      fullBody: "Intro text\n\nFormat only this line.\n\nOutro",
      selectedText: "Format only this line."
    });
    assert.ok(scope);

    // Exact match still valid
    const verified = reverifySelectionScope("Intro text\n\nFormat only this line.\n\nOutro", scope);
    assert.equal(verified?.text, "Format only this line.");

    // Relocated after prefix edit
    const relocated = reverifySelectionScope("Longer intro text\n\nFormat only this line.\n\nOutro", scope);
    assert.ok(relocated);
    assert.equal(relocated.text, "Format only this line.");
    assert.equal(relocated.prefix, "Longer intro text\n\n");

    // Deleted/edited selection fails cleanly
    const missing = reverifySelectionScope("Intro text\n\nCompletely different content.\n\nOutro", scope);
    assert.equal(missing, null);
  });

  it("aborts runLayaAutoCleanup immediately mid-classification when signal aborts", async () => {
    const ac = new AbortController();
    const review = {
      ...INITIAL_REVIEW,
      isReviewing: true,
      reviewNoteId: "n1",
      runs: [
        {
          orig: "hello world we shipped fast",
          out: "hello world we shipped quickly",
          choices: {},
          defaultChoice: "orig" as const
        }
      ]
    };

    await assert.rejects(
      runLayaAutoCleanup({
        review,
        signal: ac.signal,
        onStatus: () => {},
        loadClassifierFn: async () =>
          Object.assign(
            async () => {
              ac.abort();
              return new Promise<never>(() => {});
            },
            {
              decide: async () => [],
              dispose: () => {}
            }
          )
      }),
      (err: unknown) => (err as { name?: string })?.name === "AbortError"
    );
  });
});
