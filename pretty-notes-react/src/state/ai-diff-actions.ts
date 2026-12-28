import { buildDiffReviewViewModel } from "../core/ai/prompts.ts";
import type { AiActionId } from "../core/ai/prompts.ts";
import { checkAborted, loadClassifier } from "../core/ai/runtime.ts";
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
  keepCase: true,
  showAllFlags: false,
  lastUndoNoteId: null,
  lastUndoText: null
};

export async function runLayaAutoCleanup({
  review,
  signal,
  onStatus
}: {
  review: DiffReviewState;
  signal: AbortSignal;
  onStatus: (status: string, progress: number | null) => void;
}): Promise<{ runs: DiffRun[]; count: number }> {
  const vm = buildDiffReviewViewModel({
    runs: review.runs,
    action: review.reviewAction,
    reviewMode: review.reviewMode,
    keepCase: review.keepCase,
    scopeWordCount: review.scope?.wordCount ?? 0
  });
  const allFlags = vm.results.flatMap(r => r.flags);
  if (!allFlags.length) return { runs: review.runs, count: 0 };

  const clf = await loadClassifier(msg => onStatus(msg, null), signal);
  const clonedRuns = review.runs.map(r => ({ ...r, choices: { ...(r.choices || {}) } }));

  await applyAutoCleanup({
    runs: clonedRuns,
    flags: allFlags,
    classify: (text, labels, opts) => clf(text, labels, opts),
    onProgress: (i, total) => {
      onStatus(`Checking change ${i + 1} of ${total}…`, Math.round(((i + 1) / total) * 100));
    },
    checkAbort: () => checkAborted(signal)
  });

  return { runs: clonedRuns, count: allFlags.length };
}
