import type { ReviewMode } from "../diff/repair.ts";
import type { DiffRun, RepairResult } from "../diff/repair.ts";
import { buildFinal, repair } from "../diff/repair.ts";
import { describeEdit } from "../diff/summary.ts";
import type { EditSummaryResult } from "../diff/summary.ts";
import type { LayoutConfig } from "../layouts/config.ts";
import { buildLayoutPromptInstruction } from "../layouts/scaffold.ts";

export type AiActionId =
  | "pretty"
  | "polish"
  | "polishGeneral"
  | "polishProfessional"
  | "polishSimple"
  | "polishFriendly"
  | "proofread"
  | "extend"
  | "summary"
  | "suggest"
  | "diagram"
  | "template"
  | "custom";

export const DIFF_REVIEW_ACTIONS: ReadonlySet<AiActionId> = new Set<AiActionId>([
  "pretty",
  "polish",
  "polishGeneral",
  "polishProfessional",
  "polishSimple",
  "polishFriendly",
  "proofread",
  "template"
]);

export const SELECTION_SCOPED_ACTIONS: ReadonlySet<AiActionId> = new Set<AiActionId>([
  "pretty",
  "polish",
  "polishGeneral",
  "polishProfessional",
  "polishSimple",
  "polishFriendly",
  "proofread"
]);

export const ACTION_LABELS: Record<AiActionId, string> = {
  pretty: "Pretty",
  polish: "Polish",
  polishGeneral: "Polish (General)",
  polishProfessional: "Polish (Professional)",
  polishSimple: "Polish (Simple)",
  polishFriendly: "Polish (Friendly)",
  proofread: "Proofread",
  extend: "Extend",
  summary: "Summary",
  suggest: "Suggestions",
  diagram: "Diagram",
  template: "Template",
  custom: "Custom prompt"
};

export const PROMPTS = {
  pretty:
    "Format this note as clean Markdown. Keep every word exactly as written. Only add layout (headings, lists, bold, tables). Never add, remove, reword, reorder, or correct text, spelling, or accents. Keep the original language and casing untouched. Output only the formatted Markdown.",
  polish:
    "Fix spelling, grammar, punctuation, and flow for clarity while formatting the note in clean Markdown. Keep the original language, tone, meaning, and all facts. Never invent details or drop key information. Output only the revised Markdown.",
  proofread:
    "Fix only spelling, punctuation, and obvious grammar errors. Keep the author's exact voice, vocabulary, language, and Markdown formatting. Do not rewrite sentences or invent facts. Output only the corrected Markdown.",
  extend:
    "Add helpful detail, concrete examples, and clear Markdown structure on the same topic. Keep the same language and tone, and stay faithful to the author's note. Output only the expanded Markdown addition or continuation.",
  polishGeneral:
    "Fix spelling, grammar, punctuation, and flow for clarity in clean Markdown. Keep the original language, tone, meaning, and all facts. Never invent details or drop key information. Output only the revised Markdown.",
  polishProfessional:
    "Polish the note in a crisp, professional tone using clean Markdown structure. Keep the original language and every fact without inventing claims. Output only the revised Markdown.",
  polishSimple:
    "Rewrite the note in plain, direct, easy-to-scan language using clean Markdown. Keep the original language and all key facts intact. Output only the revised Markdown.",
  polishFriendly:
    "Polish the note in a warm, conversational tone using clean Markdown structure. Keep the original language and all facts intact. Output only the revised Markdown.",
  summary:
    "Summarize the note in the same language using Markdown. Give a 1-2 sentence overview, then key bullet points, then action items if any. Output only the summary.",
  suggest:
    "Review the note in its original language and give 3-5 concise, practical suggestions: gaps to fill, structural improvements, or concrete next steps. Output only Markdown bullet points.",
  diagram:
    "Convert the note into a single valid Mermaid diagram (prefer mindmap for concepts/topics, flowchart TD for processes, timeline for schedules, or pie/xychart-beta for numbers). Keep node labels concise and avoid unquoted parentheses or special characters inside labels. Output ONLY a single ```mermaid code block and nothing else.",
  template: (tpl: string, layout: LayoutConfig | null = null): string => {
    const layoutNote = buildLayoutPromptInstruction(layout);
    return `Reorganize the user's note into this Markdown template structure, keeping the note's original language and all facts intact. Keep empty sections brief or omit unused placeholders cleanly. Output only the organized Markdown.\n\nTemplate:\n${tpl}${layoutNote ? `\n\n${layoutNote}` : ""}`;
  },
  custom: (instruction: string): string =>
    `Follow the user's instruction for this note while preserving the note's original language and accuracy. Output clean Markdown only.\n\nInstruction:\n${instruction}`
};

export function resolveSystemPrompt(
  action: AiActionId,
  extraParam?: string,
  layout: LayoutConfig | null = null
): string {
  switch (action) {
    case "template":
      return PROMPTS.template(extraParam || "", layout);
    case "custom":
      return PROMPTS.custom(extraParam || "");
    default:
      return PROMPTS[action];
  }
}

export function getReviewModeForAction(action: AiActionId): ReviewMode {
  if (action === "pretty") return "pretty";
  if (action === "template") return "template";
  return "polish";
}

export function computeTokenBudget(text: string, action: AiActionId): number {
  if (action === "diagram") return 1400;
  if (!DIFF_REVIEW_ACTIONS.has(action)) return 1024;
  return Math.min(4096, Math.max(768, text.length + 512));
}

export function parsePercentFromStatus(message: string): number | null {
  const m = String(message || "").match(/(\d{1,3})\s*%/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, n));
}

export function updateRunFlagChoice(
  runs: readonly DiffRun[],
  runIdx: number,
  flagIdx: number,
  choice: "orig" | "model"
): DiffRun[] {
  return runs.map((run, idx) =>
    idx === runIdx
      ? {
          ...run,
          choices: { ...(run.choices || {}), [flagIdx]: choice }
        }
      : run
  );
}

export function toggleRunModelDraft(runs: readonly DiffRun[], runIdx: number): DiffRun[] {
  return runs.map((run, idx) =>
    idx === runIdx ? { ...run, useModelDraft: !run.useModelDraft } : run
  );
}

export interface AutoCleanupDecision {
  runIdx: number;
  flagIdx: number;
  choice: "orig" | "model";
}

export function mergeAutoCleanupChoices(
  prevRuns: readonly DiffRun[],
  decisions: readonly AutoCleanupDecision[],
  userTouchedKeys: ReadonlySet<string>
): DiffRun[] {
  if (!decisions.length) return [...prevRuns];
  const byRun = new Map<number, AutoCleanupDecision[]>();
  for (const d of decisions) {
    if (userTouchedKeys.has(`${d.runIdx}:${d.flagIdx}`)) continue;
    const list = byRun.get(d.runIdx) ?? [];
    list.push(d);
    byRun.set(d.runIdx, list);
  }
  if (!byRun.size) return [...prevRuns];
  return prevRuns.map((run, idx) => {
    const list = byRun.get(idx);
    if (!list) return run;
    const nextChoices = { ...(run.choices || {}) };
    for (const d of list) nextChoices[d.flagIdx] = d.choice;
    return { ...run, choices: nextChoices };
  });
}

export function resolveReviewAcceptBody(
  currentBody: string,
  scope: { start: number; end: number; text: string } | null,
  finalText: string
): { ok: true; nextBody: string } | { ok: false; reason: string } {
  if (!scope) return { ok: true, nextBody: finalText };
  if (
    scope.start < 0 ||
    scope.end > currentBody.length ||
    currentBody.slice(scope.start, scope.end) !== scope.text
  ) {
    return {
      ok: false,
      reason: "The selected text changed since this review started. Discard and run again on the latest note."
    };
  }
  return {
    ok: true,
    nextBody: `${currentBody.slice(0, scope.start)}${finalText}${currentBody.slice(scope.end)}`
  };
}

export interface DiffReviewViewModel {
  results: RepairResult[];
  finalText: string;
  summary: EditSummaryResult;
  hasRemoved: boolean;
  hasAdded: boolean;
  hasRestored: boolean;
  totalFlags: number;
  fallbackCount: number;
  fallbackOverriddenCount: number;
}

export function buildDiffReviewViewModel({
  runs,
  action,
  reviewMode,
  keepCase,
  scopeWordCount = 0
}: {
  runs: readonly DiffRun[];
  action: AiActionId;
  reviewMode: ReviewMode;
  keepCase: boolean;
  scopeWordCount?: number;
}): DiffReviewViewModel {
  const results = runs.map((run, idx) => repair(run, idx, keepCase, reviewMode));
  const finalText = results.map(r => buildFinal(r.parts)).join("\n\n");
  const origText = runs.map(r => r.orig).join("\n\n");
  const allFlags = results.flatMap(r => r.flags);
  const allParts = results.flatMap(r => r.parts);
  const fallbackCount = results.filter(r => r.fallback).length;
  const fallbackOverriddenCount = results.filter(r => r.fallbackOverridden).length;
  const restructured = results.some(r => r.restructured);

  const summary = describeEdit({
    action,
    reviewMode,
    origText,
    finalText,
    flags: allFlags,
    fallbackCount,
    fallbackOverriddenCount,
    restructured,
    scopeWordCount
  });

  return {
    results,
    finalText,
    summary,
    hasRemoved: allParts.some(p => p.k === "del"),
    hasAdded: allParts.some(p => p.k === "mod"),
    hasRestored: allParts.some(p => p.k === "fix"),
    totalFlags: allFlags.length,
    fallbackCount,
    fallbackOverriddenCount
  };
}
