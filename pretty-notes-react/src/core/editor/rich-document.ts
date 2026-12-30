import { buildBlockAttrHtml } from "./rich-html.ts";
export {
  hasLeadingMarkdownH1,
  joinDocumentSegments,
  inlineMarkdownToHtml,
  splitDocumentSegments,
  textMarkdownToEditorHtml
} from "./rich-html.ts";
export type { DocumentSegment, MermaidSegment, TableSegment, TextSegment } from "./rich-html.ts";

/**
 * Serializes a rich editor DOM container back into clean Markdown + rich tags.
 */
export function serializeRichElementToMarkdown(rootEl: Element | null | undefined): string {
  if (!rootEl) return "";

  const serializeInline = (node: ChildNode): string => {
    if (!node) return "";
    if (node.nodeType === 3) {
      return (node.nodeValue || "").replace(/\u00a0/g, " ").replace(/\u200B/g, "");
    }
    if (node.nodeType !== 1) return "";
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") return "\n";
    if (tag === "input") return "";
    const childrenText = [...el.childNodes].map(serializeInline).join("");
    if (tag === "b" || tag === "strong") return childrenText ? `**${childrenText}**` : "";
    if (tag === "i" || tag === "em") return childrenText ? `*${childrenText}*` : "";
    if (tag === "u") return childrenText ? `<u>${childrenText}</u>` : "";
    if (tag === "s" || tag === "del" || tag === "strike") return childrenText ? `~~${childrenText}~~` : "";
    if (tag === "mark") return childrenText ? `==${childrenText}==` : "";
    if (tag === "code") return childrenText ? `\`${childrenText}\`` : "";
    if (tag === "a") {
      const href = el.getAttribute("href") || "";
      return href ? `[${childrenText}](${href})` : childrenText;
    }
    if (tag === "span") {
      let res = childrenText;
      const style = el.style;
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

  const getBlockAttrs = (el: HTMLElement) => {
    const align = el.getAttribute("align") || el.style?.textAlign || "";
    const normAlign = align === "center" || align === "right" ? align : "";
    const indent = Number(el.getAttribute("data-indent") || 0) || 0;
    return { align: normAlign, indent: Math.min(4, Math.max(0, indent)) };
  };

  const blocks: string[] = [];

  const serializeList = (listEl: Element, ordered: boolean, depth = 0) => {
    let num = 1;
    for (const child of [...listEl.children]) {
      const cTag = child.tagName?.toLowerCase();
      if (cTag === "ul" || cTag === "ol") {
        serializeList(child, cTag === "ol", depth + 1);
        continue;
      }
      if (cTag !== "li") continue;
      const li = child as HTMLElement;
      const effectiveDepth = Math.max(depth, Number(li.getAttribute("data-indent") || 0));
      const pad = "  ".repeat(effectiveDepth);
      const cb = li.querySelector<HTMLInputElement>('input[type="checkbox"]');
      const isTask = Boolean(cb) || li.classList.contains("task-list-item");

      const inlineText = [...li.childNodes]
        .filter(n => n.nodeType !== 1 || !["ul", "ol"].includes((n as Element).tagName.toLowerCase()))
        .map(serializeInline)
        .join("")
        .replace(/\n+$/, "");

      if (isTask) {
        const checked = cb ? cb.checked : li.dataset?.checked === "true";
        blocks.push(`${pad}- [${checked ? "x" : " "}] ${inlineText}`);
      } else if (ordered) {
        blocks.push(`${pad}${num++}. ${inlineText}`);
      } else {
        blocks.push(`${pad}- ${inlineText}`);
      }

      for (const nested of [...li.children]) {
        const nTag = nested.tagName?.toLowerCase();
        if (nTag === "ul" || nTag === "ol") serializeList(nested, nTag === "ol", effectiveDepth + 1);
      }
    }
  };

  const visitBlock = (node: ChildNode) => {
    if (node.nodeType === 3) {
      const txt = (node.nodeValue || "").replace(/\u00a0/g, " ").trim();
      if (txt) blocks.push(txt);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === "hr") {
      blocks.push("---");
      return;
    }
    if (tag === "pre") {
      const lang = el.getAttribute("data-lang") || "";
      blocks.push(`\`\`\`${lang}\n${(el.textContent || "").replace(/\n+$/, "")}\n\`\`\``);
      return;
    }
    if (tag === "ul" || tag === "ol") {
      const before = blocks.length;
      serializeList(el, tag === "ol", 0);
      if (blocks.length > before) blocks.push(blocks.splice(before).join("\n"));
      return;
    }

    const attrs = getBlockAttrs(el);
    const hasRichBlockAttrs = Boolean(attrs.align || attrs.indent > 0);
    const innerMd = [...el.childNodes].map(serializeInline).join("").replace(/\n+$/, "");

    if (tag === "h1" || tag === "h2" || tag === "h3") {
      const lvl = Number(tag[1]);
      if (hasRichBlockAttrs) blocks.push(`<${tag}${buildBlockAttrHtml(attrs)}>${innerMd}</${tag}>`);
      else if (innerMd.trim()) blocks.push(`${"#".repeat(lvl)} ${innerMd.trim()}`);
      return;
    }

    if (tag === "blockquote") {
      if (hasRichBlockAttrs) blocks.push(`<blockquote${buildBlockAttrHtml(attrs)}>${innerMd}</blockquote>`);
      else blocks.push(innerMd.split("\n").map(l => `> ${l}`).join("\n"));
      return;
    }

    if (tag === "p" || tag === "div") {
      const hasBlockChild = [...el.children].some(c =>
        ["p", "div", "h1", "h2", "h3", "ul", "ol", "blockquote", "pre", "hr"].includes(
          c.tagName.toLowerCase()
        )
      );
      if (tag === "div" && hasBlockChild) {
        for (const child of [...el.childNodes]) visitBlock(child);
        return;
      }
      const cleanInner = innerMd.replace(/^\n+|\n+$/g, "");
      if (!cleanInner.trim() && !hasRichBlockAttrs) return;
      blocks.push(hasRichBlockAttrs ? `<p${buildBlockAttrHtml(attrs)}>${cleanInner}</p>` : cleanInner);
      return;
    }

    if (innerMd.trim()) blocks.push(innerMd.trim());
  };

  for (const child of [...rootEl.childNodes]) visitBlock(child);
  return blocks.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

export interface HistorySnapshot {
  title: string;
  body: string;
}

export function createHistoryStack(limit = 80) {
  let past: HistorySnapshot[] = [];
  let future: HistorySnapshot[] = [];
  let current: HistorySnapshot | null = null;

  const same = (a: HistorySnapshot | null, b: HistorySnapshot) =>
    Boolean(a && a.title === b.title && a.body === b.body);

  return {
    reset(snapshot?: Partial<HistorySnapshot>) {
      current = { title: snapshot?.title || "", body: snapshot?.body || "" };
      past = [];
      future = [];
    },
    push(snapshot?: Partial<HistorySnapshot>): boolean {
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
    undo(): HistorySnapshot | null {
      if (!past.length || !current) return null;
      future.push(current);
      current = past.pop()!;
      return { ...current };
    },
    redo(): HistorySnapshot | null {
      if (!future.length || !current) return null;
      past.push(current);
      current = future.pop()!;
      return { ...current };
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    getCurrent: (): HistorySnapshot | null => (current ? { ...current } : null)
  };
}
