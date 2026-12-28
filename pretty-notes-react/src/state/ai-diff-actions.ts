import { buildDiffReviewViewModel } from "../core/ai/prompts.ts";
import type { AiActionId, AutoCleanupDecision } from "../core/ai/prompts.ts";
import { checkAborted, loadClassifier, raceWithAbort } from "../core/ai/runtime.ts";
import { applyAutoCleanup } from "../core/diff/repair.ts";
import type { DiffRun, ReviewMode } from "../core/diff/repair.ts";
import type { SelectionScope } from "../core/diff/selection-range.ts";

export interface AiTaskState {
  busy: boolean;
  action: AiActionId | null;
  label: string;
  status: string;
  progress: number | null;
  noteId: string | null;
  streamingText: string;
  streamingReview: boolean;
  error: string | null;
  requestId: number;
}

export interface DiffReviewState {
  isReviewing: boolean;
  reviewNoteId: string | null;
  reviewAction: AiActionId;
  reviewMode: ReviewMode;
  prevText: string;
  runs: DiffRun[];
  scope: SelectionScope | null;
  keepCase: boolean;
  showAllFlags: boolean;
  lastUndoNoteId: string | null;
  lastUndoText: string | null;
}

export const INITIAL_TASK: AiTaskState = {
  busy: false,
  action: null,
  label: "",
  status: "",
  progress: null,
  noteId: null,
  streamingText: "",
  streamingReview: false,
  error: null,
  requestId: 0
};

export const INITIAL_REVIEW: DiffReviewState = {
  isReviewing: false,
  reviewNoteId: null,
  reviewAction: "pretty",
  reviewMode: "pretty",
  prevText: "",
  runs: [],
  scope: null,
  keepCase: false,
  showAllFlags: false,
  lastUndoNoteId: null,
  lastUndoText: null
};

export async function runLayaAutoCleanup({
  review,
  signal,
  onStatus,
  loadClassifierFn = loadClassifier
}: {
  review: DiffReviewState;
  signal: AbortSignal;
  onStatus: (status: string, progress: number | null) => void;
  loadClassifierFn?: typeof loadClassifier;
}): Promise<{ decisions: AutoCleanupDecision[]; count: number }> {
  const vm = buildDiffReviewViewModel({
    runs: review.runs,
    action: review.reviewAction,
    reviewMode: review.reviewMode,
    keepCase: review.keepCase,
    scopeWordCount: review.scope?.wordCount ?? 0
  });
  const allFlags = vm.results.flatMap(r => r.flags);
  if (!allFlags.length) return { decisions: [], count: 0 };

  const clf = await loadClassifierFn(msg => onStatus(msg, null), signal);
  const clonedRuns = review.runs.map(r => ({ ...r, choices: { ...(r.choices || {}) } }));

  await applyAutoCleanup({
    runs: clonedRuns,
    flags: allFlags,
    classify: (text, labels, opts) => raceWithAbort(clf(text, labels, opts), signal),
    onProgress: (i, total) => {
      onStatus(`Auto cleanup: ${i + 1} / ${total}…`, Math.round(((i + 1) / total) * 100));
    },
    checkAbort: () => checkAborted(signal)
  });

  const decisions: AutoCleanupDecision[] = [];
  for (const f of allFlags) {
    const choice = clonedRuns[f.runIdx]?.choices?.[f.flagIdx];
    if (choice === "orig" || choice === "model") {
      decisions.push({ runIdx: f.runIdx, flagIdx: f.flagIdx, choice });
    }
  }

  return { decisions, count: allFlags.length };
}
