import DOMPurify from "dompurify";
import { RICH_SANITIZE_OPTIONS } from "../../core/editor/preview.ts";
import { resolveSelectionScope } from "../../core/diff/selection-range.ts";
import type { SelectionScope } from "../../core/diff/selection-range.ts";

export interface MobileFormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  highlight: boolean;
  h1: boolean;
  h2: boolean;
  h3: boolean;
  quote: boolean;
  bullet: boolean;
  ordered: boolean;
  task: boolean;
  align: "left" | "center" | "right";
}

export const EMPTY_MOBILE_FORMAT_STATE: MobileFormatState = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  highlight: false,
  h1: false,
  h2: false,
  h3: false,
  quote: false,
  bullet: false,
  ordered: false,
  task: false,
  align: "left"
};

export interface SlashTriggerContext {
  segIdx: number;
  query: string;
  tokenLen: number;
  node: Text;
  offset: number;
}

const BLOCK_TAGS = new Set(["P", "H1", "H2", "H3", "BLOCKQUOTE", "PRE", "LI", "DIV"]);

export function getClosestBlockElement(node: Node | null, zone: HTMLElement): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== zone) {
    if (cur.nodeType === 1) {
      const el = cur as HTMLElement;
      if (BLOCK_TAGS.has(el.tagName)) return el;
    }
    cur = cur.parentNode;
  }
  return null;
}

function hasAncestorTag(node: Node | null, zone: HTMLElement, tags: readonly string[]): boolean {
  const upper = new Set(tags.map(t => t.toUpperCase()));
  let cur: Node | null = node;
  while (cur && cur !== zone) {
    if (cur.nodeType === 1 && upper.has((cur as HTMLElement).tagName)) return true;
    cur = cur.parentNode;
  }
  return false;
}

export function getActiveFormatsFromZone(zone: HTMLElement | null): MobileFormatState {
  if (!zone) return EMPTY_MOBILE_FORMAT_STATE;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !zone.contains(sel.anchorNode)) {
    return EMPTY_MOBILE_FORMAT_STATE;
  }
  const anchor = sel.anchorNode;
  const block = getClosestBlockElement(anchor, zone);
  const tag = block?.tagName || "";
  const listEl = block?.tagName === "LI" ? block.parentElement : null;
  const isTask = block?.tagName === "LI" && block.classList.contains("task-list-item");
  const rawAlign = block?.getAttribute("align") || block?.style?.textAlign || "";
  const align: "left" | "center" | "right" =
    rawAlign === "center" || rawAlign === "right" ? rawAlign : "left";

  return {
    bold: hasAncestorTag(anchor, zone, ["B", "STRONG"]),
    italic: hasAncestorTag(anchor, zone, ["I", "EM"]),
    underline: hasAncestorTag(anchor, zone, ["U"]),
    strike: hasAncestorTag(anchor, zone, ["S", "DEL", "STRIKE"]),
    highlight: hasAncestorTag(anchor, zone, ["MARK"]),
    h1: tag === "H1",
    h2: tag === "H2",
    h3: tag === "H3",
    quote: tag === "BLOCKQUOTE",
    bullet: listEl?.tagName === "UL" && !isTask,
    ordered: listEl?.tagName === "OL",
    task: Boolean(isTask),
    align
  };
}

export function getSlashContextBeforeCaret(
  zone: HTMLElement,
  segIdx: number
): SlashTriggerContext | null {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || !sel.rangeCount || !zone.contains(sel.anchorNode)) return null;
  if (sel.anchorNode?.nodeType !== 3) return null;
  const textNode = sel.anchorNode as Text;
  const offset = sel.anchorOffset;
  const before = (textNode.nodeValue || "").slice(0, offset);
  const match = before.match(/(?:^|\s)\/([a-z0-9_-]*)$/i);
  if (!match) return null;
  return {
    segIdx,
    query: match[1] || "",
    tokenLen: match[1].length + 1,
    node: textNode,
    offset
  };
}

export function removeTrailingSlashToken(ctx: SlashTriggerContext): void {
  const { node, offset, tokenLen } = ctx;
  const raw = node.nodeValue || "";
  const removeStart = Math.max(0, offset - tokenLen);
  if (raw.slice(removeStart, offset).startsWith("/")) {
    node.nodeValue = raw.slice(0, removeStart) + raw.slice(offset);
    const range = document.createRange();
    range.setStart(node, removeStart);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }
}

export function sanitizePastedHtml(rawHtml: string): string {
  return DOMPurify.sanitize(rawHtml, {
    ...RICH_SANITIZE_OPTIONS,
    FORBID_TAGS: ["style", "script", "iframe", "object", "embed", "table", "img"]
  });
}

export function getRichSelectionScope(
  fullBody: string,
  zones: readonly HTMLElement[]
): SelectionScope | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) return null;
  const selectedText = sel.toString().trim();
  if (!selectedText) return null;
  const anchor = sel.anchorNode;
  const matchingZone = zones.find(z => anchor && z.contains(anchor));
  if (!matchingZone) return null;
  return resolveSelectionScope({
    fullBody,
    selectedText
  });
}
