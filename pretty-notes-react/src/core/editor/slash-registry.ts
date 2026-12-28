export type SlashGroupId = "structure" | "visual" | "ai";
export type SlashCommandKind = "insert" | "dialog" | "ai";

export interface SlashGroup {
  id: SlashGroupId;
  label: string;
}

export interface SlashCommand {
  id: string;
  group: SlashGroupId;
  icon: string;
  label: string;
  desc: string;
  hint: string;
  keywords: readonly string[];
  aliases: readonly string[];
  kind: SlashCommandKind;
  aiAction?: "pretty" | "polish" | "summary" | "diagram";
  emptyRank: number;
  aiNeedsSetup?: boolean;
}

export const SLASH_GROUPS: readonly SlashGroup[] = [
  { id: "structure", label: "Structure" },
  { id: "visual", label: "Visual & Rich" },
  { id: "ai", label: "AI Actions" }
];

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  {
    id: "h1", group: "structure", icon: "h1", label: "Heading 1", desc: "Large section title", hint: "#",
    keywords: ["title", "heading", "header", "h1", "big", "section"], aliases: ["h1", "title", "head"],
    kind: "insert", emptyRank: 1
  },
  {
    id: "h2", group: "structure", icon: "h2", label: "Heading 2", desc: "Medium subheading", hint: "##",
    keywords: ["heading", "header", "h2", "subheading", "subtitle", "section"], aliases: ["h2", "sub", "subtitle"],
    kind: "insert", emptyRank: 4
  },
  {
    id: "h3", group: "structure", icon: "h3", label: "Heading 3", desc: "Small topic heading", hint: "###",
    keywords: ["heading", "header", "h3", "small", "topic"], aliases: ["h3"],
    kind: "insert", emptyRank: 8
  },
  {
    id: "bullet", group: "structure", icon: "list", label: "Bullet list", desc: "Unordered list item", hint: "-",
    keywords: ["bullet", "list", "ul", "points", "dot"], aliases: ["bullet", "list", "ul", "bl"],
    kind: "insert", emptyRank: 2
  },
  {
    id: "task", group: "structure", icon: "checklist", label: "Task checklist", desc: "Checkable to-do item", hint: "[ ]",
    keywords: ["task", "todo", "check", "checklist", "checkbox", "done", "action"],
    aliases: ["todo", "task", "cb", "chk", "check", "checklist"], kind: "insert", emptyRank: 3
  },
  {
    id: "numbered", group: "structure", icon: "numbered", label: "Numbered list", desc: "Ordered step-by-step list", hint: "1.",
    keywords: ["numbered", "ordered", "list", "ol", "steps", "123"], aliases: ["num", "ol", "steps", "ordered"],
    kind: "insert", emptyRank: 6
  },
  {
    id: "quote", group: "structure", icon: "quote", label: "Quote", desc: "Callout or blockquote", hint: ">",
    keywords: ["quote", "blockquote", "callout", "note", "cite"], aliases: ["quote", "bq", "callout"],
    kind: "insert", emptyRank: 7
  },
  {
    id: "code", group: "structure", icon: "code", label: "Code block", desc: "Formatted snippet or formula", hint: "```",
    keywords: ["code", "snippet", "pre", "fence", "program", "script"], aliases: ["code", "cbk", "pre", "snippet"],
    kind: "insert", emptyRank: 9
  },
  {
    id: "divider", group: "structure", icon: "divider", label: "Divider", desc: "Horizontal section break", hint: "---",
    keywords: ["divider", "hr", "line", "rule", "break", "separator"], aliases: ["hr", "line", "divider", "div", "rule"],
    kind: "insert", emptyRank: 10
  },
  {
    id: "templates", group: "structure", icon: "layout", label: "Templates", desc: "Lecture, meeting, or brief layout", hint: "tpl",
    keywords: ["template", "templates", "cornell", "study", "lecture", "meeting", "brief", "layout"],
    aliases: ["tpl", "template", "templates", "study", "meeting"], kind: "dialog", emptyRank: 5
  },
  {
    id: "table", group: "visual", icon: "table", label: "Table", desc: "Editable 2×2 grid", hint: "grid",
    keywords: ["table", "grid", "columns", "rows", "matrix", "sheet"], aliases: ["tbl", "table", "grid", "matrix"],
    kind: "insert", emptyRank: 1
  },
  {
    id: "mindmap", group: "visual", icon: "mindmap", label: "Mindmap diagram", desc: "Visual concept map", hint: "mm",
    keywords: ["mindmap", "mind", "map", "diagram", "mermaid", "concept", "branches"],
    aliases: ["mm", "mindmap", "mind", "map"], kind: "insert", emptyRank: 2
  },
  {
    id: "flowchart", group: "visual", icon: "flowchart", label: "Flowchart", desc: "Process steps & decisions", hint: "flow",
    keywords: ["flowchart", "flow", "process", "steps", "diagram", "mermaid", "timeline"],
    aliases: ["flow", "fc", "time", "process", "diagram"], kind: "insert", emptyRank: 3
  },
  {
    id: "chart", group: "visual", icon: "chart", label: "Pie chart", desc: "Quick visual breakdown", hint: "pie",
    keywords: ["chart", "pie", "graph", "data", "stats", "mermaid", "percent"],
    aliases: ["chart", "pie", "graph"], kind: "insert", emptyRank: 4
  },
  {
    id: "date", group: "visual", icon: "calendar", label: "Today's date", desc: "Insert current date", hint: "date",
    keywords: ["date", "today", "day", "timestamp", "now", "calendar"], aliases: ["date", "today", "now"],
    kind: "insert", emptyRank: 5
  },
  {
    id: "ai-pretty", group: "ai", icon: "sparkles", label: "Pretty", desc: "Structure note keeping every word", hint: "AI",
    keywords: ["ai", "pretty", "format", "structure", "clean", "organize", "verbatim"],
    aliases: ["pretty", "ai", "format", "clean"], kind: "ai", aiAction: "pretty", emptyRank: 1
  },
  {
    id: "ai-polish", group: "ai", icon: "wand", label: "Polish", desc: "Refine grammar and flow", hint: "AI",
    keywords: ["ai", "polish", "rewrite", "grammar", "clarity", "edit"],
    aliases: ["polish", "edit", "refine", "proof"], kind: "ai", aiAction: "polish", emptyRank: 2
  },
  {
    id: "ai-summary", group: "ai", icon: "summary", label: "Summarize", desc: "Key takeaways & action items", hint: "AI",
    keywords: ["ai", "summary", "summarize", "tldr", "recap", "bullets"],
    aliases: ["summary", "sum", "tldr", "recap"], kind: "ai", aiAction: "summary", emptyRank: 3
  },
  {
    id: "ai-diagram", group: "ai", icon: "mindmap", label: "Generate diagram", desc: "Turn note into Mermaid visual", hint: "AI",
    keywords: ["ai", "diagram", "mermaid", "visual", "generate", "sketch", "map"],
    aliases: ["aidiagram", "gen", "sketch"], kind: "ai", aiAction: "diagram", emptyRank: 4
  }
];
