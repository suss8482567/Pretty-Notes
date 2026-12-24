import { isMarkdownTableBlock } from "./rich-editing.js";

/**
 * Splits a marked.lexer token array into lossless Markdown blocks.
 * Leading/trailing whitespace ("space" tokens) stay attached to adjacent blocks
 * so blocks.map(b => b.raw).join("") === originalMarkdown always holds.
 */
export function buildBlocksFromTokens(tokens) {
  if (!Array.isArray(tokens) || !tokens.length) return [];
  const blocks = [];
  let pendingLeading = "";

  for (const tok of tokens) {
    if (!tok || typeof tok.raw !== "string") continue;
    if (tok.type === "space") {
      if (blocks.length > 0) {
        blocks[blocks.length - 1].raw += tok.raw;
      } else {
        pendingLeading += tok.raw;
      }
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

/**
 * Fallback block splitter when marked has not loaded yet.
 */
export function splitFallbackBlocks(md) {
  const text = md || "";
  if (!text) return [];
  const rawParts = text.match(/[^\n]*(?:\n(?!\n)[^\n]*)*\n*/g)?.filter(Boolean) || [text];
  const refined = [];
  for (const part of rawParts) {
    const m = part.match(/^(#{1,6}[ \t]+[^\n]*\n)([\s\S]+)$/);
    if (m && m[2].trim()) {
      refined.push(m[1], m[2]);
    } else {
      refined.push(part);
    }
  }
  return refined.map((raw, idx) => ({
    id: `fb-${idx}`,
    type: isMarkdownTableBlock(raw) ? "table" : "paragraph",
    lang: "",
    raw,
    token: null
  }));
}

/**
 * Toggles the N-th Markdown task list checkbox (- [ ] / - [x]) inside a raw block string.
 */
export function toggleTaskCheckboxInMarkdown(rawBlock, checkboxIndex, checked) {
  let seen = 0;
  return (rawBlock || "").replace(/^([ \t]*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\])/gm, (full, pre, _mark, post) => {
    const matchIdx = seen++;
    if (matchIdx !== checkboxIndex) return full;
    return `${pre}${checked ? "x" : " "}${post}`;
  });
}

/**
 * Updates a block's raw text while preserving trailing block separation when editing inline.
 */
export function replaceBlockRaw(blocks, idx, editedText) {
  const prevRaw = blocks[idx]?.raw || "";
  const trailingMatch = prevRaw.match(/\n+$/);
  const trailing = trailingMatch ? trailingMatch[0] : (idx < blocks.length - 1 ? "\n\n" : "");
  const cleanEdited = (editedText || "").replace(/\n+$/, "");

  const next = blocks.map((b, i) => (i === idx ? cleanEdited + (cleanEdited ? trailing : "") : b.raw));
  return next.join("").replace(/\n{3,}/g, "\n\n");
}
