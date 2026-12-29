import type { DiffRun } from "../core/diff/repair.ts";
import { chunk } from "../core/diff/repair.ts";
import type { SelectionScope } from "../core/diff/selection-range.ts";
import {
  ACTION_LABELS,
  computeTokenBudget,
  DIFF_REVIEW_ACTIONS,
  getReviewModeForAction,
  parsePercentFromStatus,
  resolveSystemPrompt
} from "../core/ai/prompts.ts";
import type { AiActionId } from "../core/ai/prompts.ts";
import { checkAborted, resolveRunner } from "../core/ai/runtime.ts";
import type { LayoutConfig } from "../core/layouts/config.ts";
import type { ProvidersMap } from "../core/storage/keys.ts";

export interface ResultPanelState {
  open: boolean;
  noteId: string | null;
  action: AiActionId | null;
  title: string;
  raw: string;
  streaming: boolean;
}

export const INITIAL_RESULT_PANEL: ResultPanelState = {
  open: false,
  noteId: null,
  action: null,
  title: "",
  raw: "",
  streaming: false
};

export interface ExecuteAiParams {
  action: AiActionId;
  noteBody: string;
  extraParam?: string;
  layout?: LayoutConfig | null;
  scope?: SelectionScope | null;
  selectedBackend: string;
  providers: ProvidersMap;
  signal: AbortSignal;
  onStatus: (status: string, progress: number | null) => void;
  onStreamText: (accumulated: string) => void;
  resolveRunnerFn?: typeof resolveRunner;
}

export type ExecuteAiResult =
  | {
      kind: "review";
      action: AiActionId;
      runs: DiffRun[];
      reviewMode: "pretty" | "polish" | "template";
      scope: SelectionScope | null;
    }
  | {
      kind: "panel";
      action: AiActionId;
      title: string;
      raw: string;
    };

export async function executeAiAction({
  action,
  noteBody,
  extraParam,
  layout = null,
  scope = null,
  selectedBackend,
  providers,
  signal,
  onStatus,
  onStreamText,
  resolveRunnerFn = resolveRunner
}: ExecuteAiParams): Promise<ExecuteAiResult> {
  const inputText = scope ? scope.text : noteBody;
  const sysPrompt = resolveSystemPrompt(action, extraParam, layout);

  onStatus("Preparing model…", null);
  const runner = await resolveRunnerFn({
    selectedBackend,
    providers,
    text: inputText,
    signal,
    appTitle: "Pretty notes",
    onStatus: msg => onStatus(msg, parsePercentFromStatus(msg))
  });
  checkAborted(signal);

  if (DIFF_REVIEW_ACTIONS.has(action)) {
    const reviewMode = getReviewModeForAction(action);
    const defaultChoice = action === "pretty" ? "orig" : "model";
    const chunks =
      action === "template"
        ? [inputText]
        : chunk(
            inputText,
            runner.isExternal ? 4500 : 1000,
            runner.isExternal ? 7000 : 2200
          );

    const runs: DiffRun[] = [];
    const completedOutputs: string[] = [];

    for (let i = 0; i < chunks.length; i++) {
      checkAborted(signal);
      const part = chunks[i];
      const prefix = chunks.length > 1 ? `Formatting part ${i + 1} of ${chunks.length}…` : "Drafting edit…";
      onStatus(prefix, chunks.length > 1 ? Math.round((i / chunks.length) * 100) : null);

      const budget = computeTokenBudget(part, action);
      const reply = await runner.run(sysPrompt, part, budget, (_delta, acc) => {
        const merged = [...completedOutputs, acc].filter(Boolean).join("\n\n");
        onStreamText(merged);
      });
      checkAborted(signal);

      completedOutputs.push(reply);
      runs.push({
        orig: part,
        out: reply,
        choices: {},
        defaultChoice
      });
    }

    onStatus("Ready to review", 100);
    return { kind: "review", action, runs, reviewMode, scope };
  }

  const maxChars = !runner.isExternal && inputText.length > 10_000 ? 6000 : inputText.length;
  const userText = inputText.slice(0, maxChars);
  const budget = computeTokenBudget(userText, action);
  onStatus(`Generating ${ACTION_LABELS[action].toLowerCase()}…`, null);

  const raw = await runner.run(sysPrompt, userText, budget, (_delta, acc) => {
    onStreamText(acc);
  });
  checkAborted(signal);

  onStatus("Done", 100);
  return {
    kind: "panel",
    action,
    title: ACTION_LABELS[action],
    raw
  };
}
