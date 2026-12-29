import type React from "react";
import { getClosestBlockElement } from "./phone-rich-selection.ts";

export type PhoneRichFormatCommand =
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "mark"
  | "h1"
  | "h2"
  | "h3"
  | "blockquote"
  | "ul"
  | "ol"
  | "task"
  | "indent"
  | "outdent"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "hr"
  | "code";

export function placeCaretAtEnd(el: HTMLElement): void {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

function ensureSelectionInsideZone(zone: HTMLElement): Range {
  const sel = window.getSelection();
  if (sel && sel.rangeCount && zone.contains(sel.anchorNode)) {
    return sel.getRangeAt(0);
  }
  zone.focus();
  const range = document.createRange();
  const target = (zone.lastElementChild as HTMLElement | null) || zone;
  range.selectNodeContents(target);
  range.collapse(false);
  sel?.removeAllRanges();
  sel?.addRange(range);
  return range;
}

function unwrapTagElement(el: HTMLElement): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}

function findAncestorTagElement(
  node: Node | null,
  zone: HTMLElement,
  tags: readonly string[]
): HTMLElement | null {
  const upper = new Set(tags.map(t => t.toUpperCase()));
  let cur: Node | null = node;
  while (cur && cur !== zone) {
    if (cur.nodeType === 1 && upper.has((cur as HTMLElement).tagName)) {
      return cur as HTMLElement;
    }
    cur = cur.parentNode;
  }
  return null;
}

export function toggleInlineTagOp(zone: HTMLElement, tag: "b" | "i" | "u" | "s" | "mark"): void {
  const range = ensureSelectionInsideZone(zone);
  const tagMap: Record<typeof tag, readonly string[]> = {
    b: ["B", "STRONG"],
    i: ["I", "EM"],
    u: ["U"],
    s: ["S", "DEL", "STRIKE"],
    mark: ["MARK"]
  };
  const existing = findAncestorTagElement(range.commonAncestorContainer, zone, tagMap[tag]);
  if (existing) {
    const bookmark = range.cloneRange();
    unwrapTagElement(existing);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(bookmark);
    return;
  }

  if (range.collapsed) {
    const el = document.createElement(tag);
    const zws = document.createTextNode("\u200B");
    el.appendChild(zws);
    range.insertNode(el);
    const nextRange = document.createRange();
    nextRange.setStart(zws, 1);
    nextRange.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(nextRange);
    return;
  }

  const wrapper = document.createElement(tag);
  wrapper.appendChild(range.extractContents());
  range.insertNode(wrapper);
  const nextRange = document.createRange();
  nextRange.selectNodeContents(wrapper);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(nextRange);
}

export function convertBlocksToTagOp(
  zone: HTMLElement,
  targetTag: "p" | "h1" | "h2" | "h3" | "blockquote"
): void {
  const range = ensureSelectionInsideZone(zone);
  const block = getClosestBlockElement(range.startContainer, zone);
  if (!block || block === zone) {
    const p = document.createElement(targetTag);
    p.innerHTML = "<br>";
    zone.appendChild(p);
    placeCaretAtEnd(p);
    return;
  }

  if (block.tagName === "LI") {
    const list = block.parentElement;
    const p = document.createElement(targetTag);
    const textSpan = block.querySelector(".task-text");
    p.innerHTML = textSpan ? textSpan.innerHTML : block.innerHTML;
    if (!p.innerHTML.trim()) p.innerHTML = "<br>";
    if (list && list.children.length === 1) list.replaceWith(p);
    else if (list) {
      list.after(p);
      block.remove();
    }
    placeCaretAtEnd(p);
    return;
  }

  const nextTag = block.tagName.toLowerCase() === targetTag ? "p" : targetTag;
  const replacement = document.createElement(nextTag);
  for (const attr of block.getAttributeNames()) {
    if (attr === "align" || attr === "data-indent") {
      replacement.setAttribute(attr, block.getAttribute(attr) || "");
    }
  }
  replacement.innerHTML = block.innerHTML || "<br>";
  block.replaceWith(replacement);
  placeCaretAtEnd(replacement);
}

export function convertToListOp(zone: HTMLElement, kind: "bullet" | "ordered" | "task"): void {
  const range = ensureSelectionInsideZone(zone);
  const block = getClosestBlockElement(range.startContainer, zone);
  const existingLi = block?.tagName === "LI" ? block : null;
  const existingList = existingLi?.parentElement || null;
  const currentKind: "bullet" | "ordered" | "task" | null = existingLi
    ? existingLi.classList.contains("task-list-item")
      ? "task"
      : existingList?.tagName === "OL"
        ? "ordered"
        : "bullet"
    : null;

  if (existingLi && existingList && currentKind === kind) {
    const p = document.createElement("p");
    const taskText = existingLi.querySelector(".task-text");
    p.innerHTML = taskText ? taskText.innerHTML : existingLi.innerHTML;
    if (!p.innerHTML.trim()) p.innerHTML = "<br>";
    if (existingList.children.length === 1) existingList.replaceWith(p);
    else {
      existingList.after(p);
      existingLi.remove();
    }
    placeCaretAtEnd(p);
    return;
  }

  const makeLi = (innerHtml: string): HTMLLIElement => {
    const li = document.createElement("li");
    if (kind === "task") {
      li.className = "task-list-item";
      li.dataset.checked = "false";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.setAttribute("contenteditable", "false");
      const span = document.createElement("span");
      span.className = "task-text";
      span.innerHTML = innerHtml || "<br>";
      li.append(cb, span);
    } else {
      li.innerHTML = innerHtml || "<br>";
    }
    return li;
  };

  if (existingLi && existingList) {
    const content = existingLi.querySelector(".task-text")?.innerHTML ?? existingLi.innerHTML;
    const newList = document.createElement(kind === "ordered" ? "ol" : "ul");
    if (kind === "task") newList.className = "contains-task-list";
    const li = makeLi(content);
    newList.appendChild(li);
    if (existingList.children.length === 1) existingList.replaceWith(newList);
    else {
      existingList.after(newList);
      existingLi.remove();
    }
    placeCaretAtEnd(li);
    return;
  }

  const newList = document.createElement(kind === "ordered" ? "ol" : "ul");
  if (kind === "task") newList.className = "contains-task-list";
  const li = makeLi(block ? block.innerHTML : "<br>");
  newList.appendChild(li);
  if (block && block !== zone) block.replaceWith(newList);
  else zone.appendChild(newList);
  placeCaretAtEnd(li);
}

export function applyAlignmentOp(zone: HTMLElement, align: "left" | "center" | "right"): void {
  const range = ensureSelectionInsideZone(zone);
  const block = getClosestBlockElement(range.startContainer, zone);
  if (!block || block === zone) return;
  if (align === "left") block.removeAttribute("align");
  else block.setAttribute("align", align);
}

export function shiftParagraphIndentOp(zone: HTMLElement, delta: 1 | -1): void {
  const range = ensureSelectionInsideZone(zone);
  const block = getClosestBlockElement(range.startContainer, zone);
  if (!block || block === zone) return;
  const cur = Number(block.getAttribute("data-indent") || 0) || 0;
  const next = Math.max(0, Math.min(4, cur + delta));
  if (next === 0) block.removeAttribute("data-indent");
  else block.setAttribute("data-indent", String(next));
}

export function insertHorizontalDividerOp(zone: HTMLElement): void {
  const range = ensureSelectionInsideZone(zone);
  const block = getClosestBlockElement(range.startContainer, zone);
  const hr = document.createElement("hr");
  const nextP = document.createElement("p");
  nextP.innerHTML = "<br>";
  if (block && block !== zone && block.parentNode) block.after(hr, nextP);
  else zone.append(hr, nextP);
  placeCaretAtEnd(nextP);
}

export function insertCodeBlockOp(zone: HTMLElement): void {
  const range = ensureSelectionInsideZone(zone);
  const block = getClosestBlockElement(range.startContainer, zone);
  const pre = document.createElement("pre");
  const code = document.createElement("code");
  code.innerHTML = "<br>";
  pre.appendChild(code);
  const nextP = document.createElement("p");
  nextP.innerHTML = "<br>";
  if (block && block !== zone && block.parentNode) block.after(pre, nextP);
  else zone.append(pre, nextP);
  placeCaretAtEnd(code);
}

export function runRichFormatCommand(zone: HTMLElement, cmd: PhoneRichFormatCommand): void {
  switch (cmd) {
    case "bold": toggleInlineTagOp(zone, "b"); break;
    case "italic": toggleInlineTagOp(zone, "i"); break;
    case "underline": toggleInlineTagOp(zone, "u"); break;
    case "strike": toggleInlineTagOp(zone, "s"); break;
    case "mark": toggleInlineTagOp(zone, "mark"); break;
    case "h1":
    case "h2":
    case "h3":
    case "blockquote":
      convertBlocksToTagOp(zone, cmd);
      break;
    case "ul": convertToListOp(zone, "bullet"); break;
    case "ol": convertToListOp(zone, "ordered"); break;
    case "task": convertToListOp(zone, "task"); break;
    case "indent": shiftParagraphIndentOp(zone, 1); break;
    case "outdent": shiftParagraphIndentOp(zone, -1); break;
    case "alignLeft": applyAlignmentOp(zone, "left"); break;
    case "alignCenter": applyAlignmentOp(zone, "center"); break;
    case "alignRight": applyAlignmentOp(zone, "right"); break;
    case "hr": insertHorizontalDividerOp(zone); break;
    case "code": insertCodeBlockOp(zone); break;
  }
}

export function handleRichZoneKeyDown(
  e: React.KeyboardEvent<HTMLDivElement>,
  zone: HTMLElement
): boolean {
  const sel = window.getSelection();
  const anchor = sel?.anchorNode ?? null;
  const block = getClosestBlockElement(anchor, zone);

  if (e.key === "Enter" && !e.shiftKey && block?.tagName === "LI") {
    const isTask = block.classList.contains("task-list-item");
    const taskText = block.querySelector<HTMLElement>(".task-text");
    const emptyText = ((isTask ? taskText?.textContent : block.textContent) || "")
      .replace(/\u200B/g, "")
      .trim();
    if (!emptyText) {
      e.preventDefault();
      const list = block.parentElement;
      const p = document.createElement("p");
      p.innerHTML = "<br>";
      if (list && list.children.length === 1) list.replaceWith(p);
      else if (list) {
        list.after(p);
        block.remove();
      }
      placeCaretAtEnd(p);
      return true;
    }
    if (isTask) {
      e.preventDefault();
      const li = document.createElement("li");
      li.className = "task-list-item";
      li.dataset.checked = "false";
      const indent = block.getAttribute("data-indent");
      if (indent) li.setAttribute("data-indent", indent);
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.setAttribute("contenteditable", "false");
      const span = document.createElement("span");
      span.className = "task-text";
      span.innerHTML = "<br>";
      li.append(cb, span);
      block.after(li);
      placeCaretAtEnd(span);
      return true;
    }
  }

  if (e.key === "Backspace" && sel?.isCollapsed && block) {
    const range = sel.getRangeAt(0);
    if (range.startOffset === 0) {
      const curIndent = Number(block.getAttribute("data-indent") || 0) || 0;
      if (curIndent > 0) {
        e.preventDefault();
        shiftParagraphIndentOp(zone, -1);
        return true;
      }
    }
  }
  return false;
}
