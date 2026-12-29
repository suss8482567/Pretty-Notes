import type { LayoutConfig } from "../layouts/config.ts";
import { buildLayoutPromptInstruction } from "../layouts/scaffold.ts";
import type { CustomTemplate } from "../storage/keys.ts";

export interface BuiltinTemplate {
  id: string;
  name: string;
  desc: string;
  body: string;
}

export interface TemplateItem {
  id: string;
  name: string;
  desc?: string;
  body: string;
  isCustom: boolean;
}

export const BUILTIN_TEMPLATES: readonly BuiltinTemplate[] = [
  {
    id: "meeting",
    name: "Meeting Notes",
    desc: "meetings, attendees, agenda, decisions, and action items",
    body: "# Meeting: \n**Date:** \n**Attendees:** \n\n## Agenda\n- \n\n## Discussion\n- \n\n## Decisions\n- \n\n## Action Items\n| Owner | Task | Due |\n| --- | --- | --- |\n|  |  |  |\n"
  },
  {
    id: "study",
    name: "Study / Cornell Notes",
    desc: "lectures, studying, learning concepts, definitions, and summaries",
    body: "# Topic: \n\n## Key Concepts & Questions\n- \n\n## Detailed Notes\n- \n\n## Summary\n> \n"
  },
  {
    id: "project",
    name: "Project Brief",
    desc: "project planning, goals, milestones, scope, and risks",
    body: "# Project: \n\n## Goal\n\n## Scope\n- In scope: \n- Out of scope: \n\n## Milestones\n- [ ] \n\n## Risks & Open Questions\n- \n"
  },
  {
    id: "bug",
    name: "Bug / Issue Report",
    desc: "software bugs, errors, troubleshooting, steps to reproduce",
    body: "# Issue: \n\n## Summary\n\n## Steps to Reproduce\n1. \n2. \n\n## Expected vs Actual\n- **Expected:** \n- **Actual:** \n\n## Environment\n- \n"
  },
  {
    id: "decision",
    name: "Decision Matrix",
    desc: "comparing options, pros and cons, choosing between alternatives",
    body: "# Decision: \n\n## Context\n\n## Options\n### Option A\n- **Pros:** \n- **Cons:** \n\n### Option B\n- **Pros:** \n- **Cons:** \n\n## Final Choice\n\n"
  },
  {
    id: "journal",
    name: "Daily Log",
    desc: "daily reflection, personal tasks, ideas, and reminders",
    body: "# Daily Log\n\n## Highlights\n- \n\n## Tasks\n- [ ] \n\n## Ideas & Scratchpad\n- \n"
  }
];

export const DIFF_REVIEW_ACTIONS = new Set([
  "pretty",
  "polish",
  "proofread",
  "polishGeneral",
  "polishProfessional",
  "polishSimple",
  "polishFriendly",
  "template"
]);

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
  template: (tpl: string, layout: Partial<LayoutConfig> | null = null): string => {
    const layoutNote = buildLayoutPromptInstruction(layout);
    return `Reorganize the user's note into this Markdown template structure, keeping the note's original language and all facts intact. Keep empty sections brief or omit unused placeholders cleanly. Output only the organized Markdown.\n\nTemplate:\n${tpl}${layoutNote ? `\n\n${layoutNote}` : ""}`;
  },
  custom: (instruction: string): string =>
    `Follow the user's instruction for this note while preserving the note's original language and accuracy. Output clean Markdown only.\n\nInstruction:\n${instruction}`
};

export function combineTemplates(
  builtin: readonly BuiltinTemplate[],
  custom: readonly CustomTemplate[] = []
): TemplateItem[] {
  const builtins: TemplateItem[] = builtin.map(b => ({
    id: b.id,
    name: b.name,
    desc: b.desc,
    body: b.body,
    isCustom: false
  }));
  const customs: TemplateItem[] = custom.map(c => ({
    id: c.id,
    name: c.name,
    desc: c.desc || "Custom template",
    body: c.body,
    isCustom: true
  }));
  return [...builtins, ...customs];
}

export function filterTemplates(
  templates: readonly TemplateItem[],
  query: string
): TemplateItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...templates];
  return templates.filter(
    t =>
      t.name.toLowerCase().includes(q) ||
      (t.desc && t.desc.toLowerCase().includes(q)) ||
      t.body.toLowerCase().includes(q)
  );
}

export function buildTemplatePreviewSnippet(body: string, maxLines = 4): string[] {
  const lines = String(body || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map(l => l.trim())
    .filter(Boolean);
  return lines.slice(0, maxLines);
}
