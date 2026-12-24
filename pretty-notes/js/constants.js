import { buildLayoutPromptInstruction } from "./layout-scaffold.js";

export {
  CLASSIFIER_ID,
  DEFAULT_PROVIDERS,
  MARKED_CDN,
  MERMAID_CDN,
  PURIFY_CDN,
  TF,
  WEBGPU_BACKEND_OPTIONS,
  WEBGPU_MODELS
} from "../../shared/js/ai-constants.js";

export const BUILTIN_TEMPLATES = [
  { id: "meeting", name: "Meeting Notes", desc: "meetings, attendees, agenda, decisions, and action items", body: "# Meeting: \n**Date:** \n**Attendees:** \n\n## Agenda\n- \n\n## Discussion\n- \n\n## Decisions\n- \n\n## Action Items\n| Owner | Task | Due |\n| --- | --- | --- |\n|  |  |  |\n" },
  { id: "study", name: "Study / Cornell Notes", desc: "lectures, studying, learning concepts, definitions, and summaries", body: "# Topic: \n\n## Key Concepts & Questions\n- \n\n## Detailed Notes\n- \n\n## Summary\n> \n" },
  { id: "project", name: "Project Brief", desc: "project planning, goals, milestones, scope, and risks", body: "# Project: \n\n## Goal\n\n## Scope\n- In scope: \n- Out of scope: \n\n## Milestones\n- [ ] \n\n## Risks & Open Questions\n- \n" },
  { id: "bug", name: "Bug / Issue Report", desc: "software bugs, errors, troubleshooting, steps to reproduce", body: "# Issue: \n\n## Summary\n\n## Steps to Reproduce\n1. \n2. \n\n## Expected vs Actual\n- **Expected:** \n- **Actual:** \n\n## Environment\n- \n" },
  { id: "decision", name: "Decision Matrix", desc: "comparing options, pros and cons, choosing between alternatives", body: "# Decision: \n\n## Context\n\n## Options\n### Option A\n- **Pros:** \n- **Cons:** \n\n### Option B\n- **Pros:** \n- **Cons:** \n\n## Final Choice\n\n" },
  { id: "journal", name: "Daily Log", desc: "daily reflection, personal tasks, ideas, and reminders", body: "# Daily Log\n\n## Highlights\n- \n\n## Tasks\n- [ ] \n\n## Ideas & Scratchpad\n- \n" }
];

export const PROMPTS = {
  pretty: "You turn raw notes into clean Markdown. Use headings, lists, code blocks, bold, and tables (when data is tabular) where the structure calls for it. Copy every word of the note exactly: never add, remove, reword, reorder, or correct anything. Keep the exact original language, spelling, and all accents or diacritics as written. Output only the formatted Markdown.",
  polish: "You are a careful copy editor. Fix spelling, grammar, punctuation, and clarity while formatting the note in clean Markdown. Preserve the original language, tone, and meaning—never invent facts or remove key details. Output only the revised Markdown.",
  proofread: "Proofread the note carefully. Fix spelling, punctuation, and obvious grammar errors while preserving the author's exact voice, vocabulary, language, and Markdown formatting. Do not rewrite sentences unnecessarily or invent facts. Output only the corrected Markdown.",
  extend: "Expand and elaborate on the note thoughtfully in its original language, adding helpful detail, concrete examples, and clear structure in Markdown while staying faithful to the author's topic and tone. Output only the expanded Markdown addition or continuation.",
  polishGeneral: "Polish the note for clear flow, clean grammar, and readable Markdown structure while preserving the original language and all facts. Output only the revised Markdown.",
  polishProfessional: "Rewrite and polish the note in a crisp, professional, executive tone using clean Markdown structure. Preserve the original language and every factual detail without inventing claims. Output only the revised Markdown.",
  polishSimple: "Simplify the note into plain, direct, easy-to-scan language and clean Markdown while keeping the original language and all key facts intact. Output only the revised Markdown.",
  polishFriendly: "Polish the note into a warm, approachable, conversational tone with clean Markdown structure while keeping the original language and all facts intact. Output only the revised Markdown.",
  summary: "Summarize the note concisely in Markdown using the same language as the note. Start with a 1-2 sentence overview, followed by key bullet points and action items (if any). Output only the summary.",
  suggest: "Review the note in its original language and give 3-5 concise, practical suggestions: gaps to fill, structural improvements, or concrete next steps. Output only Markdown bullet points.",
  diagram: "Convert the note into a single valid Mermaid diagram (prefer mindmap for concepts/topics, flowchart TD for processes, timeline for schedules, or pie/xychart-beta for numbers). Keep node labels concise and avoid unquoted parentheses or special characters inside labels. Output ONLY a single ```mermaid code block and nothing else.",
  template: (tpl, layout = null) => {
    const layoutNote = buildLayoutPromptInstruction(layout);
    return `Reorganize the user's note into this Markdown template structure, keeping the note's original language and all facts intact. Keep empty sections brief or omit unused placeholders cleanly. Output only the organized Markdown.\n\nTemplate:\n${tpl}${layoutNote ? `\n\n${layoutNote}` : ""}`;
  },
  custom: instruction => `Follow the user's instruction for this note while preserving the note's original language and accuracy. Output clean Markdown only.\n\nInstruction:\n${instruction}`
};
