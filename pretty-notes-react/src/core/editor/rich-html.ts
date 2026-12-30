import { escapeHtml } from "../data/html.ts";
import { isMarkdownTableBlock } from "./table-editing.ts";

export interface TextSegment {
  type: "text";
  raw: string;
}

export interface TableSegment {
  type: "table";
  raw: string;
}

export interface MermaidSegment {
  type: "mermaid";
  raw: string;
  def: string;
}

export type DocumentSegment = TextSegment | TableSegment | MermaidSegment;

export function hasLeadingMarkdownH1(body: string): boolean {
  return /^\s*#\s+\S/.test(body || "");
}

export function splitDocumentSegments(md: string): DocumentSegment[] {
  const lines = (md || "").replace(/\r\n/g, "\n").split("\n");
  const segments: DocumentSegment[] = [];
  let textBuf: string[] = [];

  const flushText = () => {
    const joined = textBuf.join("\n").replace(/^\n+|\n+$/g, "");
    if (joined) segments.push({ type: "text", raw: joined });
    textBuf = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (/^[ \t]*```mermaid[ \t]*$/i.test(line)) {
      let end = i + 1;
      while (end < lines.length && !/^[ \t]*```[ \t]*$/.test(lines[end])) end++;
      const def = lines.slice(i + 1, end).join("\n").trim();
      const raw = lines.slice(i, Math.min(end + 1, lines.length)).join("\n");
      flushText();
      segments.push({ type: "mermaid", raw, def });
      i = end + 1;
      continue;
    }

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

    if (i + 1 < lines.length && lines[i].includes("|") && lines[i + 1].includes("|")) {
      if (isMarkdownTableBlock(`${lines[i]}\n${lines[i + 1]}`)) {
        let end = i + 2;
        while (end < lines.length && lines[end].trim() && lines[end].includes("|")) end++;
        flushText();
        segments.push({ type: "table", raw: lines.slice(i, end).join("\n") });
        i = end;
        continue;
      }
    }

    textBuf.push(line);
    i++;
  }

  flushText();

  if (!segments.length) return [{ type: "text", raw: "" }];
  if (segments[0].type !== "text") segments.unshift({ type: "text", raw: "" });
  if (segments[segments.length - 1].type !== "text") segments.push({ type: "text", raw: "" });
  return segments;
}

export function joinDocumentSegments(segments: readonly DocumentSegment[]): string {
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

export function buildBlockAttrHtml({ align = "", indent = 0 }: { align?: string; indent?: number } = {}): string {
  const parts: string[] = [];
  if (align && align !== "left") parts.push(`align="${align}"`);
  if (indent > 0) parts.push(`data-indent="${Math.min(4, indent)}"`);
  return parts.length ? ` ${parts.join(" ")}` : "";
}

export function inlineMarkdownToHtml(text: string): string {
  if (!text) return "";
  const tokens: string[] = [];
  const stash = (html: string) => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000T${idx}\u0000`;
  };

  let s = String(text);
  s = s.replace(/`([^`\n]+)`/g, (_, code: string) => stash(`<code>${escapeHtml(code)}</code>`));
  s = s.replace(/<(u|b|strong|i|em|mark|s|del)>([\s\S]*?)<\/\1>/gi, (_, tag: string, inner: string) => {
    const t = tag.toLowerCase();
    const norm = t === "strong" ? "b" : t === "em" ? "i" : t === "del" ? "s" : t;
    return stash(`<${norm}>${inlineMarkdownToHtml(inner)}</${norm}>`);
  });

  s = escapeHtml(s);
  s = s.replace(
    /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)/g,
    (_, label: string, url: string) =>
      `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`
  );
  s = s.replace(/==([^\n=](?:[^\n]*?[^\n=])?)==/g, "<mark>$1</mark>");
  s = s.replace(/~~([^\n~](?:[^\n]*?[^\n~])?)~~/g, "<s>$1</s>");
  s = s.replace(/\*\*([^\n*](?:[^\n]*?[^\n*])?)\*\*/g, "<b>$1</b>");
  s = s.replace(/__([^\n_](?:[^\n]*?[^\n_])?)__/g, "<b>$1</b>");
  s = s.replace(/(^|[^\w*])\*([^\n*](?:[^\n]*?[^\n*])?)\*(?=[^\w*]|$)/g, "$1<i>$2</i>");
  s = s.replace(/(^|[^\w_])_([^\n_](?:[^\n]*?[^\n_])?)_(?=[^\w_]|$)/g, "$1<i>$2</i>");
  return s.replace(/\u0000T(\d+)\u0000/g, (_, idx: string) => tokens[Number(idx)] ?? "");
}

export function textMarkdownToEditorHtml(md: string): string {
  const raw = (md || "").replace(/\r\n/g, "\n");
  if (!raw.trim()) return "<p><br></p>";

  const lines = raw.split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    const fenceMatch = line.match(/^[ \t]*```([^\n]*)$/);
    if (fenceMatch) {
      const lang = fenceMatch[1].trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^[ \t]*```[ \t]*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      out.push(
        `<pre${lang ? ` data-lang="${escapeHtml(lang)}"` : ""}><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`
      );
      continue;
    }

    if (/^[ \t]*(?:---+|___+|\*\*\*+)[ \t]*$/.test(line)) {
      out.push("<hr>");
      i++;
      continue;
    }

    const htmlBlockMatch = line.match(/^<(p|h[1-3]|blockquote)([^>]*)>([\s\S]*)<\/\1>[ \t]*$/i);
    if (htmlBlockMatch) {
      const tag = htmlBlockMatch[1].toLowerCase();
      const attrs = parseBlockAttributes(htmlBlockMatch[2]);
      out.push(`<${tag}${buildBlockAttrHtml(attrs)}>${inlineMarkdownToHtml(htmlBlockMatch[3]) || "<br>"}</${tag}>`);
      i++;
      continue;
    }

    const hMatch = line.match(/^(#{1,3})[ \t]+(.*)$/);
    if (hMatch) {
      const lvl = hMatch[1].length;
      out.push(`<h${lvl}>${inlineMarkdownToHtml(hMatch[2]) || "<br>"}</h${lvl}>`);
      i++;
      continue;
    }

    if (/^>[ \t]?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>[ \t]?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>[ \t]?/, ""));
        i++;
      }
      out.push(`<blockquote>${inlineMarkdownToHtml(quoteLines.join("\n")).replace(/\n/g, "<br>") || "<br>"}</blockquote>`);
      continue;
    }

    if (/^[ \t]*(?:[-*+][ \t]+(?:\[[ xX]\][ \t]*)?|\d+[.)][ \t]+)/.test(line)) {
      const listItems: Array<{ kind: "task" | "bullet" | "ordered"; checked?: boolean; indent: number; text: string }> = [];
      while (i < lines.length && /^[ \t]*(?:[-*+][ \t]+(?:\[[ xX]\][ \t]*)?|\d+[.)][ \t]+)/.test(lines[i])) {
        const cur = lines[i];
        const taskM = cur.match(/^([ \t]*)[-*+][ \t]+\[([ xX])\][ \t]*(.*)$/);
        if (taskM) {
          listItems.push({
            kind: "task",
            checked: taskM[2].toLowerCase() === "x",
            indent: Math.min(4, Math.floor(taskM[1].replace(/\t/g, "  ").length / 2)),
            text: taskM[3]
          });
        } else {
          const bulletM = cur.match(/^([ \t]*)[-*+][ \t]+(.*)$/);
          if (bulletM) {
            listItems.push({
              kind: "bullet",
              indent: Math.min(4, Math.floor(bulletM[1].replace(/\t/g, "  ").length / 2)),
              text: bulletM[2]
            });
          } else {
            const ordM = cur.match(/^([ \t]*)\d+[.)][ \t]+(.*)$/);
            if (ordM) {
              listItems.push({
                kind: "ordered",
                indent: Math.min(4, Math.floor(ordM[1].replace(/\t/g, "  ").length / 2)),
                text: ordM[2]
              });
            }
          }
        }
        i++;
      }

      let idx = 0;
      while (idx < listItems.length) {
        const kind = listItems[idx].kind;
        const tag = kind === "ordered" ? "ol" : "ul";
        let html = `<${tag}${kind === "task" ? ' class="contains-task-list"' : ""}>`;
        while (idx < listItems.length && listItems[idx].kind === kind) {
          const item = listItems[idx];
          const indentAttr = item.indent > 0 ? ` data-indent="${item.indent}"` : "";
          if (kind === "task") {
            const checkedAttr = item.checked ? " checked" : "";
            html += `<li class="task-list-item${item.checked ? " is-checked" : ""}"${indentAttr} data-checked="${item.checked ? "true" : "false"}"><input type="checkbox"${checkedAttr} contenteditable="false"><span class="task-text">${inlineMarkdownToHtml(item.text) || "<br>"}</span></li>`;
          } else {
            html += `<li${indentAttr}>${inlineMarkdownToHtml(item.text) || "<br>"}</li>`;
          }
          idx++;
        }
        out.push(`${html}</${tag}>`);
      }
      continue;
    }

    const pLines: string[] = [];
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
    out.push(`<p>${pLines.map(inlineMarkdownToHtml).join("<br>") || "<br>"}</p>`);
  }

  return out.join("") || "<p><br></p>";
}
