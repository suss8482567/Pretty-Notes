/**
 * Pure Markdown <-> Rich Document segments & Undo/Redo history helpers.
 * Zero DOM dependency for parsing/splitting/history so all core logic is unit-tested in Node.
 */
import { esc } from "./diff-repair.js";
import { isMarkdownTableBlock } from "./rich-editing.js";

/**
 * Splits full note Markdown into continuous text segments interleaved with
 * interactive Table and Mermaid Diagram segments.
 */
export function splitDocumentSegments(md) {
  const lines = (md || "").replace(/\r\n/g, "\n").split("\n");
  const segments = [];
  let textBuf = [];

  const flushText = () => {
    const joined = textBuf.join("\n").replace(/^\n+|\n+$/g, "");
    if (joined) {
      segments.push({ type: "text", raw: joined });
    }
    textBuf = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Check Mermaid fenced block
    if (/^[ \t]*```mermaid[ \t]*$/i.test(line)) {
      let end = i + 1;
      while (end < lines.length && !/^[ \t]*```[ \t]*$/.test(lines[end])) {
        end++;
      }
      const def = lines.slice(i + 1, end).join("\n").trim();
      const raw = lines.slice(i, Math.min(end + 1, lines.length)).join("\n");
      flushText();
      segments.push({ type: "mermaid", raw, def });
      i = end + 1;
      continue;
    }

    // Preserve regular fenced code blocks inside text segments
    if (/^[ \t]*```/.test(line)) {
      textBuf.push(line);
      i++;
      while (i < lines.length) {
        textBuf.push(lines[i]);
        if (/^[ \t]*```[ \t]*$/.test(lines[i])) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    // Check GFM Markdown table block (header + divider + optional rows)
    if (i + 1 < lines.length && lines[i].includes("|") && lines[i + 1].includes("|")) {
      const candidate2 = `${lines[i]}\n${lines[i + 1]}`;
      if (isMarkdownTableBlock(candidate2)) {
        let end = i + 2;
        while (end < lines.length && lines[end].trim() && lines[end].includes("|")) {
          end++;
        }
        const raw = lines.slice(i, end).join("\n");
        flushText();
        segments.push({ type: "table", raw });
        i = end;
        continue;
      }
    }

    textBuf.push(line);
    i++;
  }

  flushText();

  if (!segments.length) {
    return [{ type: "text", raw: "" }];
  }
  if (segments[0].type !== "text") {
    segments.unshift({ type: "text", raw: "" });
  }
  if (segments[segments.length - 1].type !== "text") {
    segments.push({ type: "text", raw: "" });
  }
  return segments;
}

/**
 * Joins document segments back into clean Markdown.
 */
export function joinDocumentSegments(segments) {
  return (segments || [])
    .map(seg => (seg.raw || "").trim())
    .filter(Boolean)
    .join("\n\n");
}

function parseBlockAttributes(attrStr = "") {
  const alignMatch = attrStr.match(/\balign="(left|center|right)"/i);
  const indentMatch = attrStr.match(/\bdata-indent="(\d+)"/i);
  return {
    align: alignMatch ? alignMatch[1].toLowerCase() : "",
    indent: indentMatch ? Math.min(4, Math.max(0, Number(indentMatch[1]))) : 0
  };
}

function buildBlockAttrHtml({ align = "", indent = 0 } = {}) {
  const parts = [];
  if (align && align !== "left") parts.push(`align="${align}"`);
  if (indent > 0) parts.push(`data-indent="${Math.min(4, indent)}"`);
  return parts.length ? ` ${parts.join(" ")}` : "";
}

/**
 * Converts inline Markdown + safe inline HTML (<u>, <b>, <mark>, <s>) to rich editor HTML.
 */
export function inlineMarkdownToHtml(text) {
  if (!text) return "";
  const tokens = [];
  const stash = html => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000T${idx}\u0000`;
  };

  let s = String(text);

  // Stash inline code spans first so markers inside backticks aren't parsed
  s = s.replace(/`([^`\n]+)`/g, (_, code) => stash(`<code>${esc(code)}</code>`));

  // Stash existing safe inline HTML tags
  s = s.replace(/<(u|b|strong|i|em|mark|s|del)>([\s\S]*?)<\/\1>/gi, (_, tag, inner) => {
    const t = tag.toLowerCase();
    const norm = t === "strong" ? "b" : t === "em" ? "i" : t === "del" ? "s" : t;
    return stash(`<${norm}>${inlineMarkdownToHtml(inner)}</${norm}>`);
  });

  // Escape remaining raw HTML characters
  s = esc(s);

  // Links [label](url)
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)/g, (_, label, url) => {
    return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  // Highlight ==text==
  s = s.replace(/==([^\n=](?:[^\n]*?[^\n=])?)==/g, "<mark>$1</mark>");

  // Strikethrough ~~text~~
  s = s.replace(/~~([^\n~](?:[^\n]*?[^\n~])?)~~/g, "<s>$1</s>");

  // Bold **text** or __text__
  s = s.replace(/\*\*([^\n*](?:[^\n]*?[^\n*])?)\*\*/g, "<b>$1</b>");
  s = s.replace(/__([^\n_](?:[^\n]*?[^\n_])?)__/g, "<b>$1</b>");

  // Italic *text* or _text_
  s = s.replace(/(^|[^\w*])\*([^\n*](?:[^\n]*?[^\n*])?)\*(?=[^\w*]|$)/g, "$1<i>$2</i>");
  s = s.replace(/(^|[^\w_])_([^\n_](?:[^\n]*?[^\n_])?)_(?=[^\w_]|$)/g, "$1<i>$2</i>");

  // Unstash preserved tokens
  s = s.replace(/\u0000T(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] ?? "");
  return s;
}

/**
 * Converts a Markdown text segment into clean HTML for the continuous rich editor.
 */
export function textMarkdownToEditorHtml(md) {
  const raw = (md || "").replace(/\r\n/g, "\n");
  if (!raw.trim()) return "<p><br></p>";

  const lines = raw.split("\n");
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = line.match(/^[ \t]*```([^\n]*)$/);
    if (fenceMatch) {
      const lang = fenceMatch[1].trim();
      const codeLines = [];
      i++;
      while (i < lines.length && !/^[ \t]*```[ \t]*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      out.push(`<pre${lang ? ` data-lang="${esc(lang)}"` : ""}><code>${esc(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Horizontal divider
    if (/^[ \t]*(?:---+|___+|\*\*\*+)[ \t]*$/.test(line)) {
      out.push("<hr>");
      i++;
      continue;
    }

    // Explicit rich HTML block (<p align="..." data-indent="...">...</p>, <h1..3 ...>, <blockquote ...>)
    const htmlBlockMatch = line.match(/^<(p|h[1-3]|blockquote)([^>]*)>([\s\S]*)<\/\1>[ \t]*$/i);
    if (htmlBlockMatch) {
      const tag = htmlBlockMatch[1].toLowerCase();
      const attrs = parseBlockAttributes(htmlBlockMatch[2]);
      const inner = htmlBlockMatch[3];
      out.push(`<${tag}${buildBlockAttrHtml(attrs)}>${inlineMarkdownToHtml(inner) || "<br>"}</${tag}>`);
      i++;
      continue;
    }

    // Headings # / ## / ###
    const hMatch = line.match(/^(#{1,3})[ \t]+(.*)$/);
    if (hMatch) {
      const lvl = hMatch[1].length;
      out.push(`<h${lvl}>${inlineMarkdownToHtml(hMatch[2]) || "<br>"}</h${lvl}>`);
      i++;
      continue;
    }

    // Blockquote
    if (/^>[ \t]?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^>[ \t]?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>[ \t]?/, ""));
        i++;
      }
      out.push(`<blockquote>${inlineMarkdownToHtml(quoteLines.join("\n")).replace(/\n/g, "<br>") || "<br>"}</blockquote>`);
      continue;
    }

    // Lists (task, bullet, ordered)
    if (/^[ \t]*(?:[-*+][ \t]+(?:\[[ xX]\][ \t]*)?|\d+[.)][ \t]+)/.test(line)) {
      const listItems = [];
      while (i < lines.length && /^[ \t]*(?:[-*+][ \t]+(?:\[[ xX]\][ \t]*)?|\d+[.)][ \t]+)/.test(lines[i])) {
        const cur = lines[i];
        const taskM = cur.match(/^([ \t]*)[-*+][ \t]+\[([ xX])\][ \t]*(.*)$/);
        if (taskM) {
          const indentLvl = Math.min(4, Math.floor(taskM[1].replace(/\t/g, "  ").length / 2));
          listItems.push({ kind: "task", checked: taskM[2].toLowerCase() === "x", indent: indentLvl, text: taskM[3] });
        } else {
          const bulletM = cur.match(/^([ \t]*)[-*+][ \t]+(.*)$/);
          if (bulletM) {
            const indentLvl = Math.min(4, Math.floor(bulletM[1].replace(/\t/g, "  ").length / 2));
            listItems.push({ kind: "bullet", indent: indentLvl, text: bulletM[2] });
          } else {
            const ordM = cur.match(/^([ \t]*)\d+[.)][ \t]+(.*)$/);
            if (ordM) {
              const indentLvl = Math.min(4, Math.floor(ordM[1].replace(/\t/g, "  ").length / 2));
              listItems.push({ kind: "ordered", indent: indentLvl, text: ordM[2] });
            }
          }
        }
        i++;
      }

      // Group consecutive same-kind items cleanly
      let idx = 0;
      while (idx < listItems.length) {
        const kind = listItems[idx].kind;
        const tag = kind === "ordered" ? "ol" : "ul";
        const cls = kind === "task" ? ' class="contains-task-list"' : "";
        let html = `<${tag}${cls}>`;
        while (idx < listItems.length && listItems[idx].kind === kind) {
          const item = listItems[idx];
          const indentAttr = item.indent > 0 ? ` data-indent="${item.indent}"` : "";
          if (kind === "task") {
            const checkedAttr = item.checked ? " checked" : "";
            const liCls = ` class="task-list-item${item.checked ? " is-checked" : ""}"`;
            html += `<li${liCls}${indentAttr} data-checked="${item.checked ? "true" : "false"}"><input type="checkbox"${checkedAttr} contenteditable="false"><span class="task-text">${inlineMarkdownToHtml(item.text) || "<br>"}</span></li>`;
          } else {
            html += `<li${indentAttr}>${inlineMarkdownToHtml(item.text) || "<br>"}</li>`;
          }
          idx++;
        }
        html += `</${tag}>`;
        out.push(html);
      }
      continue;
    }

    // Standard paragraph (collect consecutive plain lines)
    const pLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^[ \t]*```/.test(lines[i]) &&
      !/^[ \t]*(?:---+|___+|\*\*\*+)[ \t]*$/.test(lines[i]) &&
      !/^<(p|h[1-3]|blockquote)[^>]*>/i.test(lines[i]) &&
      !/^#{1,3}[ \t]+/.test(lines[i]) &&
      !/^>[ \t]?/.test(lines[i]) &&
      !/^[ \t]*(?:[-*+][ \t]+(?:\[[ xX]\][ \t]*)?|\d+[.)][ \t]+)/.test(lines[i])
    ) {
      pLines.push(lines[i]);
      i++;
    }
    const content = pLines.map(l => inlineMarkdownToHtml(l)).join("<br>");
    out.push(`<p>${content || "<br>"}</p>`);
  }

  return out.join("") || "<p><br></p>";
}

/**
 * Serializes a rich editor DOM container back into clean Markdown + rich tags.
 */
export function serializeRichElementToMarkdown(rootEl) {
  if (!rootEl) return "";

  const serializeInline = node => {
    if (!node) return "";
    if (node.nodeType === 3) {
      return (node.nodeValue || "").replace(/\u00a0/g, " ").replace(/\u200B/g, "");
    }
    if (node.nodeType !== 1) return "";
    const tag = node.tagName.toLowerCase();
    if (tag === "br") return "\n";
    if (tag === "input") return "";
    const childrenText = [...node.childNodes].map(serializeInline).join("");
    if (tag === "b" || tag === "strong") {
      return childrenText ? `**${childrenText}**` : "";
    }
    if (tag === "i" || tag === "em") {
      return childrenText ? `*${childrenText}*` : "";
    }
    if (tag === "u") {
      return childrenText ? `<u>${childrenText}</u>` : "";
    }
    if (tag === "s" || tag === "del" || tag === "strike") {
      return childrenText ? `~~${childrenText}~~` : "";
    }
    if (tag === "mark") {
      return childrenText ? `==${childrenText}==` : "";
    }
    if (tag === "code") {
      return childrenText ? `\`${childrenText}\`` : "";
    }
    if (tag === "a") {
      const href = node.getAttribute("href") || "";
      return href ? `[${childrenText}](${href})` : childrenText;
    }
    if (tag === "span") {
      // Handle browser contenteditable inline styles (e.g. font-weight / text-decoration)
      let res = childrenText;
      const style = node.style;
      if (style?.backgroundColor) res = `==${res}==`;
      if (style?.textDecorationLine?.includes("underline") || style?.textDecoration?.includes("underline")) {
        res = `<u>${res}</u>`;
      }
      if (style?.textDecorationLine?.includes("line-through") || style?.textDecoration?.includes("line-through")) {
        res = `~~${res}~~`;
      }
      if (style?.fontStyle === "italic") res = `*${res}*`;
      if (style?.fontWeight === "bold" || Number(style?.fontWeight) >= 600) res = `**${res}**`;
      return res;
    }
    return childrenText;
  };

  const getBlockAttrs = el => {
    const align = el.getAttribute?.("align") || el.style?.textAlign || "";
    const normAlign = align === "center" || align === "right" ? align : "";
    const indent = Number(el.getAttribute?.("data-indent") || 0) || 0;
    return { align: normAlign, indent: Math.min(4, Math.max(0, indent)) };
  };

  const blocks = [];

  const serializeList = (listEl, ordered, depth = 0) => {
    let num = 1;
    for (const child of [...listEl.children]) {
      const cTag = child.tagName?.toLowerCase();
      if (cTag === "ul" || cTag === "ol") {
        serializeList(child, cTag === "ol", depth + 1);
        continue;
      }
      if (cTag !== "li") continue;
      const itemIndent = Number(child.getAttribute("data-indent") || 0);
      const effectiveDepth = Math.max(depth, itemIndent);
      const pad = "  ".repeat(effectiveDepth);
      const cb = child.querySelector('input[type="checkbox"]');
      const isTask = Boolean(cb) || child.classList.contains("task-list-item");

      // Collect direct text/inline nodes excluding nested sublists
      const inlineText = [...child.childNodes]
        .filter(n => n.nodeType !== 1 || !["ul", "ol"].includes(n.tagName.toLowerCase()))
        .map(serializeInline)
        .join("")
        .replace(/\n+$/, "");

      if (isTask) {
        const checked = cb ? cb.checked : child.dataset?.checked === "true";
        blocks.push(`${pad}- [${checked ? "x" : " "}] ${inlineText}`);
      } else if (ordered) {
        blocks.push(`${pad}${num++}. ${inlineText}`);
      } else {
        blocks.push(`${pad}- ${inlineText}`);
      }

      for (const nested of [...child.children]) {
        const nTag = nested.tagName?.toLowerCase();
        if (nTag === "ul" || nTag === "ol") {
          serializeList(nested, nTag === "ol", effectiveDepth + 1);
        }
      }
    }
  };

  const visitBlock = el => {
    if (el.nodeType === 3) {
      const txt = (el.nodeValue || "").replace(/\u00a0/g, " ").trim();
      if (txt) blocks.push(txt);
      return;
    }
    if (el.nodeType !== 1) return;
    const tag = el.tagName.toLowerCase();

    if (tag === "hr") {
      blocks.push("---");
      return;
    }
    if (tag === "pre") {
      const lang = el.getAttribute("data-lang") || "";
      const code = el.textContent || "";
      blocks.push(`\`\`\`${lang}\n${code.replace(/\n+$/, "")}\n\`\`\``);
      return;
    }
    if (tag === "ul" || tag === "ol") {
      const before = blocks.length;
      serializeList(el, tag === "ol", 0);
      if (blocks.length > before) {
        // Keep list items grouped without blank lines between items
        const grouped = blocks.splice(before).join("\n");
        blocks.push(grouped);
      }
      return;
    }

    const attrs = getBlockAttrs(el);
    const hasRichBlockAttrs = Boolean(attrs.align || attrs.indent > 0);
    const innerMd = [...el.childNodes].map(serializeInline).join("").replace(/\n+$/, "");

    if (tag === "h1" || tag === "h2" || tag === "h3") {
      const lvl = Number(tag[1]);
      if (hasRichBlockAttrs) {
        blocks.push(`<${tag}${buildBlockAttrHtml(attrs)}>${innerMd}</${tag}>`);
      } else if (innerMd.trim()) {
        blocks.push(`${"#".repeat(lvl)} ${innerMd.trim()}`);
      }
      return;
    }

    if (tag === "blockquote") {
      if (hasRichBlockAttrs) {
        blocks.push(`<blockquote${buildBlockAttrHtml(attrs)}>${innerMd}</blockquote>`);
      } else {
        const lines = innerMd.split("\n").map(l => `> ${l}`);
        blocks.push(lines.join("\n"));
      }
      return;
    }

    if (tag === "p" || tag === "div") {
      // If a div wraps block elements directly (e.g. from browser paste), recurse
      const hasBlockChild = [...el.children].some(c =>
        ["p", "div", "h1", "h2", "h3", "ul", "ol", "blockquote", "pre", "hr"].includes(c.tagName.toLowerCase())
      );
      if (tag === "div" && hasBlockChild) {
        for (const child of [...el.childNodes]) visitBlock(child);
        return;
      }
      const cleanInner = innerMd.replace(/^\n+|\n+$/g, "");
      if (!cleanInner.trim() && !hasRichBlockAttrs) return;
      if (hasRichBlockAttrs) {
        blocks.push(`<p${buildBlockAttrHtml(attrs)}>${cleanInner}</p>`);
      } else {
        blocks.push(cleanInner);
      }
      return;
    }

    if (innerMd.trim()) blocks.push(innerMd.trim());
  };

  for (const child of [...rootEl.childNodes]) {
    visitBlock(child);
  }

  return blocks.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Creates a bounded Undo/Redo snapshot history stack for whole-note edits.
 */
export function createHistoryStack(limit = 80) {
  let past = [];
  let future = [];
  let current = null;

  const same = (a, b) => a && b && a.title === b.title && a.body === b.body;

  return {
    reset(snapshot) {
      current = { title: snapshot?.title || "", body: snapshot?.body || "" };
      past = [];
      future = [];
    },
    push(snapshot) {
      const next = { title: snapshot?.title || "", body: snapshot?.body || "" };
      if (!current) {
        current = next;
        return false;
      }
      if (same(current, next)) return false;
      past.push(current);
      if (past.length > limit) past.shift();
      current = next;
      future = [];
      return true;
    },
    undo() {
      if (!past.length) return null;
      future.push(current);
      current = past.pop();
      return { ...current };
    },
    redo() {
      if (!future.length) return null;
      past.push(current);
      current = future.pop();
      return { ...current };
    },
    canUndo() {
      return past.length > 0;
    },
    canRedo() {
      return future.length > 0;
    },
    getCurrent() {
      return current ? { ...current } : null;
    }
  };
}
