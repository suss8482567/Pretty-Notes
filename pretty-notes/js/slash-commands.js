/**
 * Pure slash-command registry, fuzzy filter, grouping, recent-usage helpers,
 * and ephemeral query stripping shared by desktop and mobile editors.
 */

export const RECENT_SLASH_KEY = "pn_recent_slash";
const MAX_RECENT = 5;

export const SLASH_GROUPS = [
  { id: "structure", label: "Structure" },
  { id: "visual", label: "Visual & Rich" },
  { id: "ai", label: "AI Actions" }
];

export const SLASH_COMMANDS = [
  // Structure
  {
    id: "h1",
    group: "structure",
    icon: "h1",
    label: "Heading 1",
    desc: "Large section title",
    hint: "#",
    keywords: ["title", "heading", "header", "h1", "big", "section"],
    aliases: ["h1", "title", "head"],
    kind: "insert",
    emptyRank: 1
  },
  {
    id: "h2",
    group: "structure",
    icon: "h2",
    label: "Heading 2",
    desc: "Medium subheading",
    hint: "##",
    keywords: ["heading", "header", "h2", "subheading", "subtitle", "section"],
    aliases: ["h2", "sub", "subtitle"],
    kind: "insert",
    emptyRank: 4
  },
  {
    id: "h3",
    group: "structure",
    icon: "h3",
    label: "Heading 3",
    desc: "Small topic heading",
    hint: "###",
    keywords: ["heading", "header", "h3", "small", "topic"],
    aliases: ["h3"],
    kind: "insert",
    emptyRank: 8
  },
  {
    id: "bullet",
    group: "structure",
    icon: "list",
    label: "Bullet list",
    desc: "Unordered list item",
    hint: "-",
    keywords: ["bullet", "list", "ul", "points", "dot"],
    aliases: ["bullet", "list", "ul", "bl"],
    kind: "insert",
    emptyRank: 2
  },
  {
    id: "task",
    group: "structure",
    icon: "checklist",
    label: "Task checklist",
    desc: "Checkable to-do item",
    hint: "[ ]",
    keywords: ["task", "todo", "check", "checklist", "checkbox", "done", "action"],
    aliases: ["todo", "task", "cb", "chk", "check", "checklist"],
    kind: "insert",
    emptyRank: 3
  },
  {
    id: "numbered",
    group: "structure",
    icon: "numbered",
    label: "Numbered list",
    desc: "Ordered step-by-step list",
    hint: "1.",
    keywords: ["numbered", "ordered", "list", "ol", "steps", "123"],
    aliases: ["num", "ol", "steps", "ordered"],
    kind: "insert",
    emptyRank: 6
  },
  {
    id: "quote",
    group: "structure",
    icon: "quote",
    label: "Quote",
    desc: "Callout or blockquote",
    hint: ">",
    keywords: ["quote", "blockquote", "callout", "note", "cite"],
    aliases: ["quote", "bq", "callout"],
    kind: "insert",
    emptyRank: 7
  },
  {
    id: "code",
    group: "structure",
    icon: "code",
    label: "Code block",
    desc: "Formatted snippet or formula",
    hint: "```",
    keywords: ["code", "snippet", "pre", "fence", "program", "script"],
    aliases: ["code", "cbk", "pre", "snippet"],
    kind: "insert",
    emptyRank: 9
  },
  {
    id: "divider",
    group: "structure",
    icon: "divider",
    label: "Divider",
    desc: "Horizontal section break",
    hint: "---",
    keywords: ["divider", "hr", "line", "rule", "break", "separator"],
    aliases: ["hr", "line", "divider", "div", "rule"],
    kind: "insert",
    emptyRank: 10
  },
  {
    id: "templates",
    group: "structure",
    icon: "layout",
    label: "Templates",
    desc: "Lecture, meeting, or brief layout",
    hint: "tpl",
    keywords: ["template", "templates", "cornell", "study", "lecture", "meeting", "brief", "layout"],
    aliases: ["tpl", "template", "templates", "study", "meeting"],
    kind: "dialog",
    emptyRank: 5
  },

  // Visual & Rich
  {
    id: "table",
    group: "visual",
    icon: "table",
    label: "Table",
    desc: "Editable 2×2 grid",
    hint: "grid",
    keywords: ["table", "grid", "columns", "rows", "matrix", "sheet"],
    aliases: ["tbl", "table", "grid", "matrix"],
    kind: "insert",
    emptyRank: 1
  },
  {
    id: "mindmap",
    group: "visual",
    icon: "mindmap",
    label: "Mindmap diagram",
    desc: "Visual concept map",
    hint: "mm",
    keywords: ["mindmap", "mind", "map", "diagram", "mermaid", "concept", "branches"],
    aliases: ["mm", "mindmap", "mind", "map"],
    kind: "insert",
    emptyRank: 2
  },
  {
    id: "flowchart",
    group: "visual",
    icon: "flowchart",
    label: "Flowchart",
    desc: "Process steps & decisions",
    hint: "flow",
    keywords: ["flowchart", "flow", "process", "steps", "diagram", "mermaid", "timeline"],
    aliases: ["flow", "fc", "time", "process", "diagram"],
    kind: "insert",
    emptyRank: 3
  },
  {
    id: "chart",
    group: "visual",
    icon: "chart",
    label: "Pie chart",
    desc: "Quick visual breakdown",
    hint: "pie",
    keywords: ["chart", "pie", "graph", "data", "stats", "mermaid", "percent"],
    aliases: ["chart", "pie", "graph"],
    kind: "insert",
    emptyRank: 4
  },
  {
    id: "date",
    group: "visual",
    icon: "calendar",
    label: "Today's date",
    desc: "Insert current date",
    hint: "date",
    keywords: ["date", "today", "day", "timestamp", "now", "calendar"],
    aliases: ["date", "today", "now"],
    kind: "insert",
    emptyRank: 5
  },

  // AI Actions
  {
    id: "ai-pretty",
    group: "ai",
    icon: "sparkles",
    label: "Pretty",
    desc: "Structure note keeping every word",
    hint: "AI",
    keywords: ["ai", "pretty", "format", "structure", "clean", "organize", "verbatim"],
    aliases: ["pretty", "ai", "format", "clean"],
    kind: "ai",
    aiAction: "pretty",
    emptyRank: 1
  },
  {
    id: "ai-polish",
    group: "ai",
    icon: "wand",
    label: "Polish",
    desc: "Refine grammar and flow",
    hint: "AI",
    keywords: ["ai", "polish", "rewrite", "grammar", "clarity", "edit"],
    aliases: ["polish", "edit", "refine", "proof"],
    kind: "ai",
    aiAction: "polish",
    emptyRank: 2
  },
  {
    id: "ai-summary",
    group: "ai",
    icon: "summary",
    label: "Summarize",
    desc: "Key takeaways & action items",
    hint: "AI",
    keywords: ["ai", "summary", "summarize", "tldr", "recap", "bullets"],
    aliases: ["summary", "sum", "tldr", "recap"],
    kind: "ai",
    aiAction: "summary",
    emptyRank: 3
  },
  {
    id: "ai-diagram",
    group: "ai",
    icon: "mindmap",
    label: "Generate diagram",
    desc: "Turn note into Mermaid visual",
    hint: "AI",
    keywords: ["ai", "diagram", "mermaid", "visual", "generate", "sketch", "map"],
    aliases: ["aidiagram", "gen", "sketch"],
    kind: "ai",
    aiAction: "diagram",
    emptyRank: 4
  }
];

export function formatTodayDate(date = new Date()) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "long",
      day: "numeric"
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function isSubsequence(needle, haystack) {
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) ni++;
  }
  return ni === needle.length;
}

function scoreCommand(item, query) {
  if (!query) return 1;
  const q = query.trim().toLowerCase();
  if (!q) return 1;

  const id = item.id.toLowerCase();
  const label = item.label.toLowerCase();
  const aliases = (item.aliases || []).map(a => a.toLowerCase());
  const keywords = (item.keywords || []).map(k => k.toLowerCase());
  const desc = (item.desc || "").toLowerCase();

  if (id === q || aliases.includes(q)) return 100;
  if (label === q) return 96;
  if (label.startsWith(q)) return 88;
  if (id.startsWith(q) || aliases.some(a => a.startsWith(q))) return 84;
  if (keywords.some(k => k.startsWith(q))) return 72;
  if (label.includes(q)) return 62;
  if (aliases.some(a => a.includes(q))) return 58;
  if (keywords.some(k => k.includes(q))) return 48;
  if (desc.includes(q)) return 36;
  if (q.length >= 2 && (isSubsequence(q, label.replace(/\s+/g, "")) || aliases.some(a => isSubsequence(q, a)))) {
    return 20;
  }
  return 0;
}

/**
 * Filter and rank slash commands for the given query, context, and recent usage.
 */
export function filterSlashCommands(query = "", { context = "block", recentIds = [], aiAvailable = true } = {}) {
  const q = String(query || "").trim().toLowerCase();
  const recentSet = new Map();
  (Array.isArray(recentIds) ? recentIds : []).forEach((id, idx) => {
    if (!recentSet.has(id)) recentSet.set(id, idx);
  });

  const scored = [];
  for (let i = 0; i < SLASH_COMMANDS.length; i++) {
    const cmd = SLASH_COMMANDS[i];
    const base = scoreCommand(cmd, q);
    if (base <= 0) continue;
    const recentBoost = recentSet.has(cmd.id) ? (MAX_RECENT - recentSet.get(cmd.id)) * 0.6 : 0;
    const emptyBonus = !q && context === "empty" ? (20 - (cmd.emptyRank ?? 15)) * 0.1 : 0;
    const aiHint = cmd.kind === "ai" && !aiAvailable ? "Setup" : cmd.hint;
    const item = aiHint === cmd.hint ? cmd : { ...cmd, hint: aiHint, aiNeedsSetup: true };
    scored.push({
      item,
      score: base + recentBoost + emptyBonus,
      index: i
    });
  }

  scored.sort((a, b) => {
    if (q) {
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    }
    if (context === "empty") {
      const ra = a.item.emptyRank ?? 99;
      const rb = b.item.emptyRank ?? 99;
      const recA = recentSet.has(a.item.id) ? -10 + recentSet.get(a.item.id) : 0;
      const recB = recentSet.has(b.item.id) ? -10 + recentSet.get(b.item.id) : 0;
      if (ra + recA !== rb + recB) return (ra + recA) - (rb + recB);
    }
    return a.index - b.index;
  });

  return scored.map(entry => entry.item);
}

/**
 * Group a list of slash commands by SLASH_GROUPS while keeping empty groups omitted.
 */
export function groupSlashCommands(items) {
  const byGroup = new Map();
  for (const group of SLASH_GROUPS) {
    byGroup.set(group.id, []);
  }
  for (const item of items || []) {
    if (!byGroup.has(item.group)) byGroup.set(item.group, []);
    byGroup.get(item.group).push(item);
  }
  const result = [];
  for (const group of SLASH_GROUPS) {
    const groupItems = byGroup.get(group.id) || [];
    if (groupItems.length) {
      result.push({ id: group.id, label: group.label, items: groupItems });
    }
  }
  return result;
}

/**
 * Remove an active ephemeral slash token (e.g. `/`, `/tab`) from text before syncing
 * so typing a command never pollutes saved note titles, snippets, or word counts.
 */
export function stripSlashQuery(value, ctx) {
  const text = String(value ?? "");
  if (!ctx || typeof ctx.start !== "number" || typeof ctx.end !== "number") return text;
  if (ctx.start < 0 || ctx.end > text.length || ctx.start > ctx.end) return text;
  return text.slice(0, ctx.start) + text.slice(ctx.end);
}

export function loadRecentSlashCommands() {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(RECENT_SLASH_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(id => typeof id === "string").slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export function recordRecentSlashCommand(id) {
  if (!id) return [];
  try {
    const existing = loadRecentSlashCommands().filter(x => x !== id);
    const next = [id, ...existing].slice(0, MAX_RECENT);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(RECENT_SLASH_KEY, JSON.stringify(next));
    }
    return next;
  } catch {
    return [];
  }
}

export function getSlashInsertionSnippet(id, { today = formatTodayDate() } = {}) {
  switch (id) {
    case "h1": return { text: "# ", caretOffset: 2 };
    case "h2": return { text: "## ", caretOffset: 3 };
    case "h3": return { text: "### ", caretOffset: 4 };
    case "bullet": return { text: "- ", caretOffset: 2 };
    case "task": return { text: "- [ ] ", caretOffset: 6 };
    case "numbered": return { text: "1. ", caretOffset: 3 };
    case "quote": return { text: "> ", caretOffset: 2 };
    case "code": return { text: "```\n\n```", caretOffset: 4 };
    case "divider": return { text: "---", caretOffset: 3 };
    case "date": return { text: today, caretOffset: today.length };
    case "table": return {
      text: "| Column 1 | Column 2 |\n| --- | --- |\n|  |  |\n|  |  |",
      isBlock: true,
      blockKind: "table"
    };
    case "mindmap": return {
      text: "```mermaid\nmindmap\n  root((Main idea))\n    Topic A\n      Detail\n    Topic B\n```",
      isBlock: true,
      blockKind: "mermaid"
    };
    case "flowchart": return {
      text: "```mermaid\nflowchart TD\n  Start([Start]) --> Step1[First step]\n  Step1 --> Decide{Ready?}\n  Decide -->|Yes| Done([Finish])\n  Decide -->|No| Step1\n```",
      isBlock: true,
      blockKind: "mermaid"
    };
    case "chart": return {
      text: "```mermaid\npie showData\n  title Breakdown\n  \"Category A\" : 50\n  \"Category B\" : 30\n  \"Category C\" : 20\n```",
      isBlock: true,
      blockKind: "mermaid"
    };
    default: return null;
  }
}
