import { NOTE_KEYS } from "../storage/keys.ts";
import { SLASH_COMMANDS, SLASH_GROUPS } from "./slash-registry.ts";
import type { SlashCommand, SlashGroupId } from "./slash-registry.ts";

export { SLASH_COMMANDS, SLASH_GROUPS } from "./slash-registry.ts";
export type { SlashCommand, SlashCommandKind, SlashGroup, SlashGroupId } from "./slash-registry.ts";

export const RECENT_SLASH_KEY = NOTE_KEYS.recentSlash;
const MAX_RECENT = 5;

export function formatTodayDate(date = new Date()): string {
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

function isSubsequence(needle: string, haystack: string): boolean {
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) ni++;
  }
  return ni === needle.length;
}

function scoreCommand(item: SlashCommand, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;

  const id = item.id.toLowerCase();
  const label = item.label.toLowerCase();
  const aliases = item.aliases.map(a => a.toLowerCase());
  const keywords = item.keywords.map(k => k.toLowerCase());
  const desc = item.desc.toLowerCase();

  if (id === q || aliases.includes(q)) return 100;
  if (label === q) return 96;
  if (label.startsWith(q)) return 88;
  if (id.startsWith(q) || aliases.some(a => a.startsWith(q))) return 84;
  if (keywords.some(k => k.startsWith(q))) return 72;
  if (label.includes(q)) return 62;
  if (aliases.some(a => a.includes(q))) return 58;
  if (keywords.some(k => k.includes(q))) return 48;
  if (desc.includes(q)) return 36;
  if (
    q.length >= 2 &&
    (isSubsequence(q, label.replace(/\s+/g, "")) || aliases.some(a => isSubsequence(q, a)))
  ) {
    return 20;
  }
  return 0;
}

export function filterSlashCommands(
  query = "",
  {
    context = "block",
    recentIds = [],
    aiAvailable = true
  }: { context?: "block" | "empty"; recentIds?: readonly string[]; aiAvailable?: boolean } = {}
): SlashCommand[] {
  const q = String(query || "").trim().toLowerCase();
  const recentSet = new Map<string, number>();
  recentIds.forEach((id, idx) => {
    if (!recentSet.has(id)) recentSet.set(id, idx);
  });

  const scored: Array<{ item: SlashCommand; score: number; index: number }> = [];
  SLASH_COMMANDS.forEach((cmd, index) => {
    const base = scoreCommand(cmd, q);
    if (base <= 0) return;
    const recentBoost = recentSet.has(cmd.id) ? (MAX_RECENT - (recentSet.get(cmd.id) ?? 0)) * 0.6 : 0;
    const emptyBonus = !q && context === "empty" ? (20 - cmd.emptyRank) * 0.1 : 0;
    const item =
      cmd.kind === "ai" && !aiAvailable ? { ...cmd, hint: "Setup", aiNeedsSetup: true } : cmd;
    scored.push({ item, score: base + recentBoost + emptyBonus, index });
  });

  scored.sort((a, b) => {
    if (q) return b.score !== a.score ? b.score - a.score : a.index - b.index;
    if (context === "empty") {
      const recA = recentSet.has(a.item.id) ? -10 + (recentSet.get(a.item.id) ?? 0) : 0;
      const recB = recentSet.has(b.item.id) ? -10 + (recentSet.get(b.item.id) ?? 0) : 0;
      const diff = a.item.emptyRank + recA - (b.item.emptyRank + recB);
      if (diff !== 0) return diff;
    }
    return a.index - b.index;
  });

  return scored.map(entry => entry.item);
}

export function groupSlashCommands(items: readonly SlashCommand[]) {
  const byGroup = new Map<SlashGroupId, SlashCommand[]>();
  for (const group of SLASH_GROUPS) byGroup.set(group.id, []);
  for (const item of items) {
    const bucket = byGroup.get(item.group) ?? [];
    bucket.push(item);
    byGroup.set(item.group, bucket);
  }
  return SLASH_GROUPS.map(group => ({
    id: group.id,
    label: group.label,
    items: byGroup.get(group.id) ?? []
  })).filter(g => g.items.length > 0);
}

export function stripSlashQuery(
  value: string,
  ctx: { start: number; end: number } | null | undefined
): string {
  const text = String(value ?? "");
  if (!ctx || typeof ctx.start !== "number" || typeof ctx.end !== "number") return text;
  if (ctx.start < 0 || ctx.end > text.length || ctx.start > ctx.end) return text;
  return text.slice(0, ctx.start) + text.slice(ctx.end);
}

export function loadRecentSlashCommands(): string[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(RECENT_SLASH_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string").slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

export function recordRecentSlashCommand(id: string): string[] {
  if (!id) return [];
  try {
    const next = [id, ...loadRecentSlashCommands().filter(x => x !== id)].slice(0, MAX_RECENT);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(RECENT_SLASH_KEY, JSON.stringify(next));
    }
    return next;
  } catch {
    return [];
  }
}

export interface SlashInsertionSnippet {
  text: string;
  caretOffset?: number;
  isBlock?: boolean;
  blockKind?: "table" | "mermaid";
}

export function getSlashInsertionSnippet(
  id: string,
  { today = formatTodayDate() }: { today?: string } = {}
): SlashInsertionSnippet | null {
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
    case "table":
      return {
        text: "| Column 1 | Column 2 |\n| --- | --- |\n|  |  |\n|  |  |",
        isBlock: true,
        blockKind: "table"
      };
    case "mindmap":
      return {
        text: "```mermaid\nmindmap\n  root((Main idea))\n    Topic A\n      Detail\n    Topic B\n```",
        isBlock: true,
        blockKind: "mermaid"
      };
    case "flowchart":
      return {
        text: "```mermaid\nflowchart TD\n  Start([Start]) --> Step1[First step]\n  Step1 --> Decide{Ready?}\n  Decide -->|Yes| Done([Finish])\n  Decide -->|No| Step1\n```",
        isBlock: true,
        blockKind: "mermaid"
      };
    case "chart":
      return {
        text: '```mermaid\npie showData\n  title Breakdown\n  "Category A" : 50\n  "Category B" : 30\n  "Category C" : 20\n```',
        isBlock: true,
        blockKind: "mermaid"
      };
    default:
      return null;
  }
}
