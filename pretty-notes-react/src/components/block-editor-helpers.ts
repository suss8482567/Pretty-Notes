import { buildBlocksFromTokens, replaceBlockRaw, splitFallbackBlocks } from "../core/editor/markdown-blocks.ts";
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

export function computeNextBodyForEdit(
  edit: ActiveEdit,
  cleanedValue: string,
  blocks: readonly MarkdownBlock[],
  currentBody: string
): string {
  if (edit.mode === "block") {
    return replaceBlockRaw(blocks, edit.index, cleanedValue);
  }
  if (edit.mode === "append") {
    const trimmed = cleanedValue.trimEnd();
    if (!trimmed) return currentBody;
    const base = currentBody.trimEnd();
    return base ? `${base}\n\n${trimmed}\n` : `${trimmed}\n`;
  }
  return cleanedValue;
}

export function computeTextareaSelectionOffsets(
  edit: ActiveEdit,
  blocks: readonly MarkdownBlock[],
  currentBody: string,
  selStart: number,
  selEnd: number
): { sourceStart: number; sourceEnd: number; blockStart: number | null; blockRaw: string | null } {
  if (edit.mode === "block") {
    let blockStart = 0;
    for (let i = 0; i < edit.index; i++) blockStart += blocks[i]?.raw.length ?? 0;
    return {
      sourceStart: blockStart + selStart,
      sourceEnd: blockStart + selEnd,
      blockStart,
      blockRaw: blocks[edit.index]?.raw ?? null
    };
  }
  if (edit.mode === "append") {
    const base = currentBody.trimEnd();
    const sepLen = base ? base.length + 2 : 0;
    return {
      sourceStart: sepLen + selStart,
      sourceEnd: sepLen + selEnd,
      blockStart: null,
      blockRaw: null
    };
  }
  return {
    sourceStart: selStart,
    sourceEnd: selEnd,
    blockStart: null,
    blockRaw: null
  };
}
