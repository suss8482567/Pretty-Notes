import { buildBlocksFromTokens, splitFallbackBlocks } from "../core/editor/markdown-blocks.ts";
import type { MarkdownBlock } from "../core/editor/markdown-blocks.ts";
import { tokenizeMarkdown } from "../core/editor/preview.ts";
import type { SlashCommand } from "../core/editor/slash-commands.ts";

export interface ActiveEdit {
  mode: "block" | "append" | "empty";
  index: number;
  value: string;
}

export interface SlashState {
  open: boolean;
  query: string;
  start: number;
  end: number;
  items: SlashCommand[];
  activeIndex: number;
  position: { top: number; left: number };
}

export const CLOSED_SLASH: SlashState = {
  open: false,
  query: "",
  start: 0,
  end: 0,
  items: [],
  activeIndex: 0,
  position: { top: 0, left: 0 }
};

export function parseBlocks(md: string): MarkdownBlock[] {
  if (!md) return [];
  try {
    const tokens = tokenizeMarkdown(md);
    const built = buildBlocksFromTokens(tokens);
    if (built.length) return built;
  } catch {
    // Fallback to regex splitter below.
  }
  return splitFallbackBlocks(md);
}

export function autoSizeTextarea(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.max(44, el.scrollHeight)}px`;
}

export function computeSlashPosition(textarea: HTMLTextAreaElement): { top: number; left: number } {
  const rect = textarea.getBoundingClientRect();
  const menuW = 290;
  const menuH = 300;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = Math.max(12, Math.min(rect.left + 8, vw - menuW - 12));
  const preferBelow = rect.bottom + 6;
  const top =
    preferBelow + menuH > vh && rect.top - menuH - 6 > 12
      ? rect.top - menuH - 6
      : Math.max(12, Math.min(preferBelow, vh - menuH - 12));
  return { top, left };
}
