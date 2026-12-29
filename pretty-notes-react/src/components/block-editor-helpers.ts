import { buildBlocksFromTokens, replaceBlockRaw, splitFallbackBlocks } from "../core/editor/markdown-blocks.ts";
import type { MarkdownBlock } from "../core/editor/markdown-blocks.ts";
import { extractMermaidDef } from "../core/editor/mermaid-builder.ts";
import { tokenizeMarkdown } from "../core/editor/preview.ts";
import type { SlashCommand } from "../core/editor/slash-commands.ts";
import { parseMarkdownTable } from "../core/editor/table-editing.ts";
import type { MarkdownTableModel } from "../core/editor/table-editing.ts";

export interface TableFocusCell {
  row: number;
  col: number;
}

export interface ActiveEdit {
  mode: "block" | "append" | "empty";
  index: number;
  value: string;
  editorKind?: "text" | "table" | "mermaid";
  tableState?: MarkdownTableModel | null;
  tableRawMode?: boolean;
  focusCell?: TableFocusCell | null;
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

export function focusTextareaRange(
  el: HTMLTextAreaElement | null,
  start: number,
  end = start,
  onAfter?: (textarea: HTMLTextAreaElement) => void
): void {
  requestAnimationFrame(() => {
    if (!el) return;
    el.focus();
    el.setSelectionRange(start, end);
    autoSizeTextarea(el);
    onAfter?.(el);
  });
}

export function computeSlashInsert(value: string, selStart: number, selEnd: number): { nextValue: string; nextCaret: number } {
  const needSpace = selStart > 0 && !/\s/.test(value[selStart - 1]);
  const ins = needSpace ? " /" : "/";
  return {
    nextValue: value.slice(0, selStart) + ins + value.slice(selEnd),
    nextCaret: selStart + ins.length
  };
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

function isMatchingSpecialBlock(block: MarkdownBlock, kind: "table" | "mermaid"): boolean {
  if (kind === "table") return block.type === "table" || parseMarkdownTable(block.raw) !== null;
  return (block.type === "code" && block.lang === "mermaid") || extractMermaidDef(block.raw) !== null;
}

export function insertSpecialBlockIntoBody({
  blocks,
  edit,
  noteBody,
  snippetText,
  kind
}: {
  blocks: readonly MarkdownBlock[];
  edit: ActiveEdit | null;
  noteBody: string;
  snippetText: string;
  kind: "table" | "mermaid";
}): { nextBody: string; targetBlockIdx: number } {
  const cleanSnippet = snippetText.trim();

  if (!edit || edit.mode === "empty") {
    const currentVal = String((edit ? edit.value : noteBody) ?? "").trim();
    const nextBody = currentVal ? `${currentVal}\n\n${cleanSnippet}\n` : `${cleanSnippet}\n`;
    const nextBlocks = parseBlocks(nextBody);
    return { nextBody, targetBlockIdx: Math.max(0, nextBlocks.length - 1) };
  }

  if (edit.mode === "append") {
    const tailVal = edit.value.trim();
    const base = noteBody.trimEnd();
    const parts = [base, tailVal, cleanSnippet].filter(Boolean);
    const nextBody = `${parts.join("\n\n")}\n`;
    const nextBlocks = parseBlocks(nextBody);
    return { nextBody, targetBlockIdx: Math.max(0, nextBlocks.length - 1) };
  }

  const targetIdx = edit.index;
  const curVal = edit.value.trim();
  if (!curVal) {
    const nextBody = replaceBlockRaw(blocks, targetIdx, cleanSnippet);
    const nextBlocks = parseBlocks(nextBody);
    return { nextBody, targetBlockIdx: Math.min(targetIdx, Math.max(0, nextBlocks.length - 1)) };
  }

  const existingSpecialCount = parseBlocks(curVal).filter(b => isMatchingSpecialBlock(b, kind)).length;
  const combined = `${curVal}\n\n${cleanSnippet}`;
  const nextBody = replaceBlockRaw(blocks, targetIdx, combined);
  const nextBlocks = parseBlocks(nextBody);
  let seen = 0;
  let foundIdx = Math.max(0, nextBlocks.length - 1);
  for (let i = targetIdx; i < nextBlocks.length; i++) {
    if (isMatchingSpecialBlock(nextBlocks[i], kind)) {
      if (seen === existingSpecialCount) {
        foundIdx = i;
        break;
      }
      seen++;
    }
  }
  return { nextBody, targetBlockIdx: foundIdx };
}

export function createActiveEditForBlock(
  idx: number,
  target: MarkdownBlock,
  focusCell?: TableFocusCell | null
): ActiveEdit {
  const parsedTable = parseMarkdownTable(target.raw);
  if (parsedTable) {
    return {
      mode: "block",
      index: idx,
      value: target.raw.replace(/\n+$/, ""),
      editorKind: "table",
      tableState: parsedTable,
      tableRawMode: false,
      focusCell: focusCell ?? null
    };
  }

  const mermaidDef = extractMermaidDef(target.raw);
  if (mermaidDef !== null) {
    return {
      mode: "block",
      index: idx,
      value: mermaidDef,
      editorKind: "mermaid"
    };
  }

  return {
    mode: "block",
    index: idx,
    value: target.raw.replace(/\n+$/, ""),
    editorKind: "text"
  };
}
