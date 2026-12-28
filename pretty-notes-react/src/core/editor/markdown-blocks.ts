import { isMarkdownTableBlock } from "./table-editing.ts";

export interface MarkdownTokenLike {
  type?: string;
  raw?: string;
  lang?: string;
}

export interface MarkdownBlock {
  id: string;
  type: string;
  lang: string;
  raw: string;
  token: MarkdownTokenLike | null;
}

/**
 * Splits a marked.lexer token array into lossless Markdown blocks.
 * blocks.map(b => b.raw).join("") === originalMarkdown always holds.
 */
export function buildBlocksFromTokens(tokens: readonly MarkdownTokenLike[]): MarkdownBlock[] {
  if (!Array.isArray(tokens) || !tokens.length) return [];
  const blocks: MarkdownBlock[] = [];
  let pendingLeading = "";

  for (const tok of tokens) {
    if (!tok || typeof tok.raw !== "string") continue;
    if (tok.type === "space") {
      if (blocks.length > 0) blocks[blocks.length - 1].raw += tok.raw;
      else pendingLeading += tok.raw;
      continue;
    }

    const raw = pendingLeading + tok.raw;
    pendingLeading = "";
    blocks.push({
      id: `b-${blocks.length}`,
      type: tok.type || "paragraph",
      lang: tok.lang || "",
      raw,
      token: tok
    });
  }

  if (pendingLeading && blocks.length > 0) {
    blocks[blocks.length - 1].raw += pendingLeading;
  } else if (pendingLeading) {
    blocks.push({
      id: "b-0",
      type: "space",
      lang: "",
      raw: pendingLeading,
      token: { type: "space", raw: pendingLeading }
    });
  }

  return blocks;
}

export function splitFallbackBlocks(md: string): MarkdownBlock[] {
  const text = md || "";
  if (!text) return [];
  const rawParts = text.match(/[^\n]*(?:\n(?!\n)[^\n]*)*\n*/g)?.filter(Boolean) || [text];
  const refined: string[] = [];
  for (const part of rawParts) {
    const m = part.match(/^(#{1,6}[ \t]+[^\n]*\n)([\s\S]+)$/);
    if (m && m[2].trim()) refined.push(m[1], m[2]);
    else refined.push(part);
  }
  return refined.map((raw, idx) => ({
    id: `fb-${idx}`,
    type: isMarkdownTableBlock(raw) ? "table" : "paragraph",
    lang: "",
    raw,
    token: null
  }));
}

export function toggleTaskCheckboxInMarkdown(
  rawBlock: string,
  checkboxIndex: number,
  checked: boolean
): string {
  let seen = 0;
  return (rawBlock || "").replace(
    /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\])/gm,
    (full, pre: string, _mark: string, post: string) => {
      const matchIdx = seen++;
      if (matchIdx !== checkboxIndex) return full;
      return `${pre}${checked ? "x" : " "}${post}`;
    }
  );
}

export function replaceBlockRaw(blocks: readonly MarkdownBlock[], idx: number, editedText: string): string {
  const prevRaw = blocks[idx]?.raw || "";
  const trailingMatch = prevRaw.match(/\n+$/);
  const trailing = trailingMatch ? trailingMatch[0] : idx < blocks.length - 1 ? "\n\n" : "";
  const cleanEdited = (editedText || "").replace(/\n+$/, "");
  const next = blocks.map((b, i) => (i === idx ? cleanEdited + (cleanEdited ? trailing : "") : b.raw));
  return next.join("").replace(/\n{3,}/g, "\n\n");
}
