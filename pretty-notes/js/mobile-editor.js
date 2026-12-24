/**
 * Mobile continuous hybrid rich editor (Xiaomi Notes style).
 * Renders a borderless Title input, timestamp/character metadata row,
 * continuous contenteditable rich-text zones, and interactive Table & Mermaid cards.
 */
import { esc } from "./diff-repair.js";
import { getIconSvg } from "./icons.js";
import {
  exportStandaloneMermaidSvg,
  getPreviewLibs,
  getShortMermaidError,
  renderMermaidSvgSafe,
  validateMermaidSyntax
} from "./preview.js";
import {
  getPiePercentages,
  moveFlowchartStep,
  mutateMindmapAddChild,
  mutateMindmapAddSibling,
  mutateMindmapIndent,
  parseMermaidBuilderModel,
  serializeMermaidBuilderModel
} from "./mermaid-builder.js";
import {
  createHistoryStack,
  joinDocumentSegments,
  serializeRichElementToMarkdown,
  splitDocumentSegments,
  textMarkdownToEditorHtml
} from "./rich-document.js";
import {
  addTableColumn,
  addTableRow,
  createDefaultTable,
  cycleTableColumnAlignment,
  deleteTableColumn,
  deleteTableRow,
  getSlashCommandContext,
  parseMarkdownTable,
  serializeMarkdownTable,
  updateTableCell
} from "./rich-editing.js";
import { formatDateTimeLabel } from "./storage.js";
import { computeNoteStats } from "./preferences.js";
import {
  animateCheckboxPulse,
  animateHeightDelta,
  animateRowEnter
} from "./motion.js";
import {
  setupPinchZoomSurface,
  setupTextPinchResize
} from "./mobile-gestures.js";
import {
  filterSlashCommands,
  formatTodayDate,
  getSlashInsertionSnippet,
  groupSlashCommands,
  loadRecentSlashCommands,
  recordRecentSlashCommand
} from "./slash-commands.js";

const BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "blockquote", "pre", "hr", "ul", "ol", "div"]);

function getThemeKey() {
  const palette = document.documentElement?.dataset?.palette || "paper";
  const meta = document.querySelector('meta[name="color-scheme"]')?.content;
  const scheme = meta === "dark" ? "dark"
    : meta === "light" ? "light"
      : (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  return `${palette}:${scheme}`;
}

function autoSizeTableCell(el) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.max(36, el.scrollHeight)}px`;
}

function computeColWidthCh(headers, rows, colIdx) {
  let maxLen = (headers[colIdx] || "").length;
  for (const r of rows) {
    const len = (r[colIdx] || "").length;
    if (len > maxLen) maxLen = len;
  }
  return Math.min(18, Math.max(9, maxLen + 1));
}

function hasLeadingMarkdownH1(body) {
  return /^\s*#\s+\S/.test(body || "");
}

function closestBlockInZone(node, zone) {
  let cur = node?.nodeType === 3 ? node.parentElement : node;
  while (cur && cur !== zone) {
    if (cur.parentElement === zone && BLOCK_TAGS.has(cur.tagName.toLowerCase())) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

function closestTag(node, tagNames, stopAt) {
  let cur = node?.nodeType === 3 ? node.parentElement : node;
  const set = new Set(tagNames.map(t => t.toLowerCase()));
  while (cur && cur !== stopAt) {
    if (cur.nodeType === 1 && set.has(cur.tagName.toLowerCase())) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

function placeCaretAtEnd(el) {
  if (!el) return;
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

function placeCaretAtStart(el) {
  if (!el) return;
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

function isRangeAtStartOf(range, containerEl) {
  if (!range || !range.collapsed || !containerEl) return false;
  const probe = document.createRange();
  probe.selectNodeContents(containerEl);
  probe.setEnd(range.startContainer, range.startOffset);
  return probe.toString().replace(/\u200B/g, "").length === 0;
}

function isRangeAtEndOf(range, containerEl) {
  if (!range || !range.collapsed || !containerEl) return false;
  const probe = document.createRange();
  probe.selectNodeContents(containerEl);
  probe.setStart(range.endContainer, range.endOffset);
  return probe.toString().replace(/\u200B/g, "").length === 0;
}

function copyBlockAttrs(fromEl, toEl) {
  const align = fromEl.getAttribute("align");
  const indent = fromEl.getAttribute("data-indent");
  if (align) toEl.setAttribute("align", align);
  if (indent) toEl.setAttribute("data-indent", indent);
}

function ensureZoneHasEditableParagraph(zone) {
  if (!zone.children.length || !zone.textContent.replace(/\u200B/g, "").trim() && !zone.querySelector("hr, pre, li")) {
    if (!zone.querySelector("p, h1, h2, h3, blockquote, ul, ol, pre")) {
      zone.innerHTML = "<p><br></p>";
    }
  }
}

function renderFallbackTableHtml(table) {
  const ths = table.headers.map((h, i) => {
    const align = table.alignments[i];
    const styleAttr = align && align !== "none" ? ` style="text-align:${align}"` : "";
    return `<th${styleAttr}>${esc(h)}</th>`;
  }).join("");
  const trs = table.rows.map(row => {
    const tds = row.map((cell, i) => {
      const align = table.alignments[i];
      const styleAttr = align && align !== "none" ? ` style="text-align:${align}"` : "";
      return `<td${styleAttr}>${esc(cell)}</td>`;
    }).join("");
    return `<tr>${tds}</tr>`;
  }).join("");
  return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
}

export function createMobileEditor({
  container,
  onChange,
  onOpenTemplates,
  onRunAiAction,
  isAiAvailable = () => true,
  onHistoryChange,
  onEditingStateChange,
  onFormatStateChange
}) {
  let activeNote = { id: "", title: "", body: "", updatedAt: Date.now() };
  let segments = [{ type: "text", raw: "" }];
  let libs = null;
  let activeZoneIndex = 0;
  let lastSavedRange = null;
  let editingTableSegIdx = null;
  let editingTableState = null;
  let editingTableRaw = false;
  let editingMermaidSegIdx = null;
  let editingMermaidDraft = null; // { origDef, rawDef, model, rawMode, errorMsg }
  let isComposing = false;
  let editingActive = false;
  let typingTimer = null;
  let renderSeq = 0;
  let fontPreviewTimer = null;
  const diagramPinchCleanups = [];
  const svgCache = new Map();
  const history = createHistoryStack(80);

  let mobileFontSize = (() => {
    try {
      const saved = Number(localStorage.getItem("pn_mobile_font_size"));
      return Number.isFinite(saved) && saved >= 13 && saved <= 24 ? saved : 16;
    } catch {
      return 16;
    }
  })();
  if (mobileFontSize !== 16) {
    container.style.setProperty("--mobile-editor-size", `${mobileFontSize}px`);
  }

  // Build static outer structure once so focus isn't blown away unnecessarily
  container.innerHTML = "";
  const titleInput = document.createElement("input");
  titleInput.type = "text";
  titleInput.id = "mobileTitleInput";
  titleInput.className = "mobile-title-input";
  titleInput.placeholder = "Title";
  titleInput.setAttribute("aria-label", "Note title");
  titleInput.setAttribute("enterkeyhint", "next");

  const metaRow = document.createElement("div");
  metaRow.id = "mobileMetaRow";
  metaRow.className = "mobile-note-meta tabular";

  const docFlow = document.createElement("div");
  docFlow.id = "mobileDocFlow";
  docFlow.className = "mobile-doc-flow";

  container.append(titleInput, metaRow, docFlow);

  function updateMetaRow(body, updatedAt = activeNote.updatedAt) {
    const stats = computeNoteStats(body);
    const label = formatDateTimeLabel(updatedAt || Date.now());
    metaRow.textContent = `${label}  ·  ${stats.words} word${stats.words === 1 ? "" : "s"}`;
  }

  setupTextPinchResize({
    container,
    getSize: () => mobileFontSize,
    onPreviewSize: nextSize => {
      mobileFontSize = nextSize;
      clearTimeout(fontPreviewTimer);
      metaRow.textContent = `Text size  ·  ${nextSize}px`;
    },
    onCommitSize: finalSize => {
      mobileFontSize = finalSize;
      try {
        localStorage.setItem("pn_mobile_font_size", String(finalSize));
      } catch {
        // Ignore unavailable localStorage.
      }
      clearTimeout(fontPreviewTimer);
      fontPreviewTimer = setTimeout(() => updateMetaRow(activeNote.body, activeNote.updatedAt), 1200);
    }
  });

  function emitHistoryState() {
    onHistoryChange?.({
      canUndo: history.canUndo(),
      canRedo: history.canRedo()
    });
  }

  function setEditingActive(next, kind = "text") {
    if (editingActive === next && !next) return;
    editingActive = next;
    onEditingStateChange?.({ active: next, kind });
  }

  function captureZonesIntoSegments() {
    docFlow.querySelectorAll(".mobile-rich-zone[data-seg-idx]").forEach(zone => {
      const idx = Number(zone.dataset.segIdx);
      if (segments[idx]?.type === "text") {
        segments[idx].raw = serializeRichElementToMarkdown(zone);
      }
    });
  }

  function getCurrentSnapshot() {
    captureZonesIntoSegments();
    return {
      title: titleInput.value,
      body: joinDocumentSegments(segments)
    };
  }

  function flushHistoryAndEmit({ recordHistory = true } = {}) {
    clearTimeout(typingTimer);
    typingTimer = null;
    const snap = getCurrentSnapshot();
    activeNote.title = snap.title;
    activeNote.body = snap.body;
    activeNote.updatedAt = Date.now();
    if (recordHistory) {
      history.push(snap);
      emitHistoryState();
    }
    updateMetaRow(snap.body, activeNote.updatedAt);
    onChange?.(snap);
  }

  function scheduleInputSync() {
    const snap = getCurrentSnapshot();
    activeNote.title = snap.title;
    activeNote.body = snap.body;
    activeNote.updatedAt = Date.now();
    updateMetaRow(snap.body, activeNote.updatedAt);
    onChange?.(snap);
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => {
      history.push({ title: activeNote.title, body: activeNote.body });
      emitHistoryState();
    }, 350);
  }

  function saveSelectionIfInsideZone() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const anchorEl = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
    const zone = anchorEl?.closest?.(".mobile-rich-zone");
    if (zone && docFlow.contains(zone)) {
      activeZoneIndex = Number(zone.dataset.segIdx || 0);
      lastSavedRange = range.cloneRange();
      return { zone, range };
    }
    return null;
  }

  function getActiveZoneAndRange() {
    const current = saveSelectionIfInsideZone();
    if (current) return current;

    const zone = docFlow.querySelector(`.mobile-rich-zone[data-seg-idx="${activeZoneIndex}"]`) ||
      docFlow.querySelector(".mobile-rich-zone");
    if (!zone) return null;
    ensureZoneHasEditableParagraph(zone);
    zone.focus();
    const sel = window.getSelection();
    if (lastSavedRange && zone.contains(lastSavedRange.startContainer)) {
      sel?.removeAllRanges();
      sel?.addRange(lastSavedRange);
      return { zone, range: lastSavedRange };
    }
    const targetBlock = zone.lastElementChild || zone;
    placeCaretAtEnd(targetBlock);
    const range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : document.createRange();
    lastSavedRange = range.cloneRange();
    return { zone, range };
  }

  function getActiveFormats() {
    const empty = {
      highlight: false,
      h1: false,
      h2: false,
      h3: false,
      bold: false,
      italic: false,
      underline: false,
      strike: false,
      bullet: false,
      numbered: false,
      task: false,
      quote: false,
      alignLeft: true,
      alignCenter: false,
      alignRight: false,
      indent: 0
    };
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return empty;
    const node = sel.anchorNode;
    const el = node?.nodeType === 3 ? node.parentElement : node;
    const zone = el?.closest?.(".mobile-rich-zone");
    if (!zone || !docFlow.contains(zone)) return empty;

    const block = closestBlockInZone(el, zone);
    const li = closestTag(el, ["li"], zone);
    const listEl = li?.parentElement;
    const tag = block?.tagName?.toLowerCase() || "";
    const alignEl = li || block;
    const align = alignEl?.getAttribute?.("align") || "left";
    const indent = Number(alignEl?.getAttribute?.("data-indent") || 0) || 0;

    return {
      highlight: Boolean(closestTag(el, ["mark"], zone)),
      h1: tag === "h1",
      h2: tag === "h2",
      h3: tag === "h3",
      bold: Boolean(closestTag(el, ["b", "strong"], zone)),
      italic: Boolean(closestTag(el, ["i", "em"], zone)),
      underline: Boolean(closestTag(el, ["u"], zone)),
      strike: Boolean(closestTag(el, ["s", "del", "strike"], zone)),
      bullet: Boolean(listEl?.tagName?.toLowerCase() === "ul" && !listEl.classList.contains("contains-task-list")),
      numbered: Boolean(listEl?.tagName?.toLowerCase() === "ol"),
      task: Boolean(listEl?.classList?.contains("contains-task-list")),
      quote: tag === "blockquote",
      alignLeft: align === "left" || !align,
      alignCenter: align === "center",
      alignRight: align === "right",
      indent
    };
  }

  function emitFormatState() {
    onFormatStateChange?.(getActiveFormats());
  }

  function getSelectedBlocks(zone, range) {
    ensureZoneHasEditableParagraph(zone);
    const allBlocks = [...zone.children].filter(el => BLOCK_TAGS.has(el.tagName.toLowerCase()));
    if (!allBlocks.length) return [];
    const matched = allBlocks.filter(b => range.intersectsNode?.(b));
    if (matched.length) return matched;
    const one = closestBlockInZone(range.startContainer, zone);
    return one ? [one] : [allBlocks[allBlocks.length - 1]];
  }

  function unwrapTagElement(el) {
    const parent = el.parentNode;
    if (!parent) return;
    const frag = document.createDocumentFragment();
    while (el.firstChild) {
      frag.appendChild(el.firstChild);
    }
    parent.replaceChild(frag, el);
  }

  function stripNestedTag(root, tagName) {
    root.querySelectorAll(tagName).forEach(el => unwrapTagElement(el));
  }

  function toggleInlineTag(tagName) {
    const ctx = getActiveZoneAndRange();
    if (!ctx) return;
    const { zone, range } = ctx;
    const sel = window.getSelection();
    const normTag = tagName.toLowerCase();
    const aliases = normTag === "b" ? ["b", "strong"]
      : normTag === "i" ? ["i", "em"]
        : normTag === "s" ? ["s", "del", "strike"]
          : [normTag];

    if (range.collapsed) {
      const existing = closestTag(range.startContainer, aliases, zone);
      if (existing) {
        // Exit wrapper cleanly by inserting a space-caret after it if at end, or use execCommand
        if (normTag !== "mark" && ["b", "i", "u", "s"].includes(normTag)) {
          const cmd = normTag === "b" ? "bold" : normTag === "i" ? "italic" : normTag === "u" ? "underline" : "strikeThrough";
          try {
            document.execCommand("styleWithCSS", false, false);
            document.execCommand(cmd, false, null);
          } catch {
            placeCaretAtEnd(existing.nextSibling || existing.parentElement);
          }
        } else {
          const zw = document.createTextNode("\u200B");
          existing.after(zw);
          const nextRange = document.createRange();
          nextRange.setStart(zw, 1);
          nextRange.collapse(true);
          sel.removeAllRanges();
          sel.addRange(nextRange);
        }
      } else {
        const wrapper = document.createElement(normTag);
        const zw = document.createTextNode("\u200B");
        wrapper.appendChild(zw);
        range.insertNode(wrapper);
        const nextRange = document.createRange();
        nextRange.setStart(zw, 1);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }
    } else {
      const ancestor = closestTag(range.commonAncestorContainer, aliases, zone);
      if (ancestor) {
        // Check if selection covers all meaningful text of ancestor
        const selectedText = range.toString().trim();
        const fullText = (ancestor.textContent || "").trim();
        if (selectedText && selectedText === fullText) {
          const replacement = document.createRange();
          const firstChild = ancestor.firstChild;
          const lastChild = ancestor.lastChild;
          unwrapTagElement(ancestor);
          if (firstChild && lastChild) {
            replacement.setStartBefore(firstChild);
            replacement.setEndAfter(lastChild);
            sel.removeAllRanges();
            sel.addRange(replacement);
          }
        } else {
          // Toggle off by unwrapping inner matches inside ancestor if any, or unwrapping ancestor
          unwrapTagElement(ancestor);
        }
      } else {
        const frag = range.extractContents();
        aliases.forEach(a => stripNestedTag(frag, a));
        const wrapper = document.createElement(normTag);
        wrapper.appendChild(frag);
        range.insertNode(wrapper);
        const nextRange = document.createRange();
        nextRange.selectNodeContents(wrapper);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }
    }

    lastSavedRange = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    flushHistoryAndEmit();
    emitFormatState();
  }

  function convertBlocksToTag(targetTag) {
    const ctx = getActiveZoneAndRange();
    if (!ctx) return;
    const { zone, range } = ctx;

    // If inside an <li>, extract that <li> out of the list first
    const li = closestTag(range.startContainer, ["li"], zone);
    if (li && li.parentElement) {
      const list = li.parentElement;
      const newEl = document.createElement(targetTag);
      const taskText = li.querySelector(".task-text");
      if (taskText) {
        newEl.innerHTML = taskText.innerHTML || "<br>";
      } else {
        newEl.innerHTML = [...li.childNodes]
          .filter(n => n.nodeType !== 1 || n.tagName.toLowerCase() !== "input")
          .map(n => n.outerHTML || esc(n.nodeValue || ""))
          .join("") || "<br>";
      }
      copyBlockAttrs(li, newEl);
      const items = [...list.children];
      const idx = items.indexOf(li);
      const afterItems = items.slice(idx + 1);
      li.remove();
      list.after(newEl);
      if (afterItems.length) {
        const tailList = document.createElement(list.tagName.toLowerCase());
        if (list.className) tailList.className = list.className;
        afterItems.forEach(x => tailList.appendChild(x));
        newEl.after(tailList);
      }
      if (!list.children.length) list.remove();
      placeCaretAtEnd(newEl);
      lastSavedRange = window.getSelection()?.getRangeAt(0).cloneRange() || null;
      flushHistoryAndEmit();
      emitFormatState();
      return;
    }

    const targets = getSelectedBlocks(zone, range).filter(b => b.tagName.toLowerCase() !== "hr");
    if (!targets.length) return;
    const allMatch = targets.every(b => b.tagName.toLowerCase() === targetTag);
    const nextTag = allMatch ? "p" : targetTag;
    let lastConverted = null;

    for (const blk of targets) {
      const blkTag = blk.tagName.toLowerCase();
      if (blkTag === "ul" || blkTag === "ol") continue;
      const replacement = document.createElement(nextTag);
      copyBlockAttrs(blk, replacement);
      replacement.innerHTML = blk.innerHTML || "<br>";
      blk.replaceWith(replacement);
      lastConverted = replacement;
    }

    if (lastConverted) {
      placeCaretAtEnd(lastConverted);
      lastSavedRange = window.getSelection()?.getRangeAt(0).cloneRange() || null;
    }
    flushHistoryAndEmit();
    emitFormatState();
  }

  function convertToList(kind) {
    // kind: "bullet" | "numbered" | "task"
    const ctx = getActiveZoneAndRange();
    if (!ctx) return;
    const { zone, range } = ctx;

    const currentLi = closestTag(range.startContainer, ["li"], zone);
    if (currentLi && currentLi.parentElement) {
      const list = currentLi.parentElement;
      const curKind = list.tagName.toLowerCase() === "ol"
        ? "numbered"
        : list.classList.contains("contains-task-list")
          ? "task"
          : "bullet";

      const items = [...list.children];
      if (curKind === kind) {
        // Toggle back to <p>
        const ps = items.map(liEl => {
          const p = document.createElement("p");
          copyBlockAttrs(liEl, p);
          const span = liEl.querySelector(".task-text");
          p.innerHTML = span
            ? span.innerHTML
            : [...liEl.childNodes].filter(n => n.nodeType !== 1 || n.tagName.toLowerCase() !== "input").map(n => n.outerHTML || esc(n.nodeValue || "")).join("") || "<br>";
          return p;
        });
        const idx = items.indexOf(currentLi);
        list.replaceWith(...ps);
        placeCaretAtEnd(ps[Math.max(0, idx)]);
      } else {
        // Convert list type cleanly
        const newList = document.createElement(kind === "numbered" ? "ol" : "ul");
        if (kind === "task") newList.className = "contains-task-list";
        let targetFocusLi = null;
        items.forEach(liEl => {
          const nextLi = document.createElement("li");
          copyBlockAttrs(liEl, nextLi);
          const span = liEl.querySelector(".task-text");
          const innerHtml = span
            ? span.innerHTML
            : [...liEl.childNodes].filter(n => n.nodeType !== 1 || n.tagName.toLowerCase() !== "input").map(n => n.outerHTML || esc(n.nodeValue || "")).join("") || "<br>";
          if (kind === "task") {
            const wasChecked = liEl.dataset.checked === "true";
            nextLi.className = `task-list-item${wasChecked ? " is-checked" : ""}`;
            nextLi.dataset.checked = wasChecked ? "true" : "false";
            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.checked = wasChecked;
            cb.setAttribute("contenteditable", "false");
            const txtSpan = document.createElement("span");
            txtSpan.className = "task-text";
            txtSpan.innerHTML = innerHtml;
            nextLi.append(cb, txtSpan);
            if (liEl === currentLi) targetFocusLi = txtSpan;
          } else {
            nextLi.innerHTML = innerHtml;
            if (liEl === currentLi) targetFocusLi = nextLi;
          }
          newList.appendChild(nextLi);
        });
        list.replaceWith(newList);
        placeCaretAtEnd(targetFocusLi || newList.lastElementChild);
      }
      lastSavedRange = window.getSelection()?.getRangeAt(0).cloneRange() || null;
      flushHistoryAndEmit();
      emitFormatState();
      return;
    }

    const targets = getSelectedBlocks(zone, range).filter(b => b.tagName.toLowerCase() !== "hr");
    if (!targets.length) return;
    const newList = document.createElement(kind === "numbered" ? "ol" : "ul");
    if (kind === "task") newList.className = "contains-task-list";
    let lastTarget = null;

    targets.forEach((blk, idx) => {
      const li = document.createElement("li");
      if (blk.getAttribute("data-indent")) li.setAttribute("data-indent", blk.getAttribute("data-indent"));
      const inner = blk.innerHTML || "<br>";
      if (kind === "task") {
        li.className = "task-list-item";
        li.dataset.checked = "false";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.setAttribute("contenteditable", "false");
        const span = document.createElement("span");
        span.className = "task-text";
        span.innerHTML = inner;
        li.append(cb, span);
        lastTarget = span;
      } else {
        li.innerHTML = inner;
        lastTarget = li;
      }
      newList.appendChild(li);
      if (idx === 0) {
        blk.replaceWith(newList);
      } else {
        blk.remove();
      }
    });

    if (lastTarget) {
      placeCaretAtEnd(lastTarget);
      lastSavedRange = window.getSelection()?.getRangeAt(0).cloneRange() || null;
    }
    flushHistoryAndEmit();
    emitFormatState();
  }

  function applyAlignment(alignTarget) {
    const ctx = getActiveZoneAndRange();
    if (!ctx) return;
    const { zone, range } = ctx;
    const li = closestTag(range.startContainer, ["li"], zone);
    const targets = li ? [li] : getSelectedBlocks(zone, range).filter(b => b.tagName.toLowerCase() !== "hr");
    if (!targets.length) return;

    for (const el of targets) {
      if (alignTarget === "left") {
        el.removeAttribute("align");
      } else if (el.getAttribute("align") === alignTarget) {
        el.removeAttribute("align");
      } else {
        el.setAttribute("align", alignTarget);
      }
    }
    flushHistoryAndEmit();
    emitFormatState();
  }

  function shiftParagraph(delta) {
    const ctx = getActiveZoneAndRange();
    if (!ctx) return;
    const { zone, range } = ctx;
    const li = closestTag(range.startContainer, ["li"], zone);
    const targets = li ? [li] : getSelectedBlocks(zone, range).filter(b => b.tagName.toLowerCase() !== "hr");
    if (!targets.length) return;

    for (const el of targets) {
      const cur = Number(el.getAttribute("data-indent") || 0) || 0;
      const next = Math.min(4, Math.max(0, cur + delta));
      if (next === 0) {
        el.removeAttribute("data-indent");
      } else {
        el.setAttribute("data-indent", String(next));
      }
    }
    flushHistoryAndEmit();
    emitFormatState();
  }

  function insertHorizontalDivider() {
    const ctx = getActiveZoneAndRange();
    if (!ctx) return;
    const { zone, range } = ctx;
    const block = closestBlockInZone(range.startContainer, zone) || zone.lastElementChild;
    const hr = document.createElement("hr");
    const nextP = document.createElement("p");
    nextP.innerHTML = "<br>";

    if (block && block.parentElement === zone) {
      block.after(hr);
      hr.after(nextP);
    } else {
      zone.append(hr, nextP);
    }
    placeCaretAtStart(nextP);
    lastSavedRange = window.getSelection()?.getRangeAt(0).cloneRange() || null;
    flushHistoryAndEmit();
    emitFormatState();
  }

  function insertInteractiveCard(kind, rawContent = null) {
    captureZonesIntoSegments();
    const targetIdx = Math.max(0, Math.min(activeZoneIndex, segments.length - 1));
    const cardMd = kind === "table"
      ? serializeMarkdownTable(createDefaultTable(2, 2))
      : rawContent || "```mermaid\nmindmap\n  root((Topic))\n    Branch A\n      Detail 1\n    Branch B\n```";

    const nextSeg = kind === "table"
      ? { type: "table", raw: cardMd }
      : { type: "mermaid", raw: cardMd, def: cardMd.replace(/^```mermaid\s*|\s*```$/g, "").trim() };

    const nextSegs = [...segments];
    nextSegs.splice(targetIdx + 1, 0, nextSeg, { type: "text", raw: "" });
    const mergedMd = joinDocumentSegments(nextSegs);
    segments = splitDocumentSegments(mergedMd);

    // Find newly created card index
    const newCardIdx = segments.findIndex((s, i) => i > targetIdx && s.type === nextSeg.type);
    if (kind === "table" && newCardIdx >= 0) {
      editingTableSegIdx = newCardIdx;
      editingTableState = parseMarkdownTable(segments[newCardIdx].raw);
      editingTableRaw = false;
      editingMermaidSegIdx = null;
    } else if (kind === "mermaid" && newCardIdx >= 0) {
      editingMermaidSegIdx = null;
      editingTableSegIdx = null;
    }

    const snap = { title: titleInput.value, body: mergedMd };
    activeNote.title = snap.title;
    activeNote.body = snap.body;
    activeNote.updatedAt = Date.now();
    history.push(snap);
    emitHistoryState();
    updateMetaRow(snap.body, activeNote.updatedAt);
    onChange?.(snap);
    renderFlow();
  }

  function handleZoneKeyDown(e, zone) {
    const composing = e.isComposing || e.keyCode === 229;
    if (composing) return;

    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);

    // Tab / Shift+Tab indents paragraph or list item
    if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      shiftParagraph(e.shiftKey ? -1 : 1);
      return;
    }

    // Enter handling for task checklists & headings
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const taskLi = closestTag(range.startContainer, ["li"], zone);
      if (taskLi && taskLi.classList.contains("task-list-item")) {
        e.preventDefault();
        const span = taskLi.querySelector(".task-text") || taskLi;
        const cleanText = (span.textContent || "").replace(/\u200B/g, "").trim();
        const list = taskLi.parentElement;

        if (!cleanText) {
          // Empty checklist item -> exit checklist cleanly into a normal <p>
          const p = document.createElement("p");
          p.innerHTML = "<br>";
          const items = [...list.children];
          const idx = items.indexOf(taskLi);
          const trailing = items.slice(idx + 1);
          taskLi.remove();
          list.after(p);
          if (trailing.length) {
            const tailList = document.createElement("ul");
            tailList.className = "contains-task-list";
            trailing.forEach(x => tailList.appendChild(x));
            p.after(tailList);
          }
          if (!list.children.length) list.remove();
          placeCaretAtStart(p);
        } else {
          // Split text after caret into next task item
          const tailRange = document.createRange();
          tailRange.setStart(range.endContainer, range.endOffset);
          const endTarget = span;
          tailRange.setEnd(endTarget, endTarget.childNodes.length);
          const tailFrag = tailRange.extractContents();

          const newLi = document.createElement("li");
          newLi.className = "task-list-item";
          newLi.dataset.checked = "false";
          if (taskLi.getAttribute("data-indent")) {
            newLi.setAttribute("data-indent", taskLi.getAttribute("data-indent"));
          }
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.setAttribute("contenteditable", "false");
          const newSpan = document.createElement("span");
          newSpan.className = "task-text";
          newSpan.appendChild(tailFrag);
          if (!newSpan.textContent && !newSpan.querySelector("br")) {
            newSpan.innerHTML = "<br>";
          }
          newLi.append(cb, newSpan);
          taskLi.after(newLi);
          placeCaretAtStart(newSpan);
        }
        lastSavedRange = window.getSelection()?.getRangeAt(0).cloneRange() || null;
        scheduleInputSync();
        emitFormatState();
        return;
      }

      // Pressing Enter at the end of a Heading creates a normal paragraph below
      const heading = closestTag(range.startContainer, ["h1", "h2", "h3"], zone);
      if (heading && isRangeAtEndOf(range, heading)) {
        e.preventDefault();
        const p = document.createElement("p");
        p.innerHTML = "<br>";
        heading.after(p);
        placeCaretAtStart(p);
        lastSavedRange = window.getSelection()?.getRangeAt(0).cloneRange() || null;
        scheduleInputSync();
        emitFormatState();
        return;
      }
    }

    // Smart Backspace at start of indented block, quote, or empty task item
    if (e.key === "Backspace" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const taskLi = closestTag(range.startContainer, ["li"], zone);
      if (taskLi && taskLi.classList.contains("task-list-item")) {
        const span = taskLi.querySelector(".task-text") || taskLi;
        if (isRangeAtStartOf(range, span)) {
          e.preventDefault();
          const curIndent = Number(taskLi.getAttribute("data-indent") || 0) || 0;
          if (curIndent > 0) {
            if (curIndent === 1) taskLi.removeAttribute("data-indent");
            else taskLi.setAttribute("data-indent", String(curIndent - 1));
          } else {
            const p = document.createElement("p");
            p.innerHTML = span.innerHTML || "<br>";
            const list = taskLi.parentElement;
            const items = [...list.children];
            const idx = items.indexOf(taskLi);
            const trailing = items.slice(idx + 1);
            taskLi.remove();
            list.after(p);
            if (trailing.length) {
              const tailList = document.createElement("ul");
              tailList.className = "contains-task-list";
              trailing.forEach(x => tailList.appendChild(x));
              p.after(tailList);
            }
            if (!list.children.length) list.remove();
            placeCaretAtStart(p);
          }
          scheduleInputSync();
          emitFormatState();
          return;
        }
      }

      const blk = closestBlockInZone(range.startContainer, zone);
      if (blk && isRangeAtStartOf(range, blk)) {
        const curIndent = Number(blk.getAttribute("data-indent") || 0) || 0;
        if (curIndent > 0) {
          e.preventDefault();
          if (curIndent === 1) blk.removeAttribute("data-indent");
          else blk.setAttribute("data-indent", String(curIndent - 1));
          scheduleInputSync();
          emitFormatState();
          return;
        }
        if (blk.tagName.toLowerCase() === "blockquote") {
          e.preventDefault();
          const p = document.createElement("p");
          copyBlockAttrs(blk, p);
          p.innerHTML = blk.innerHTML || "<br>";
          blk.replaceWith(p);
          placeCaretAtStart(p);
          scheduleInputSync();
          emitFormatState();
        }
      }
    }
  }

  function buildInteractiveTableCard(segIdx) {
    const card = document.createElement("div");
    const isEditing = editingTableSegIdx === segIdx;
    card.className = `mobile-card-block mobile-table-card${isEditing ? " is-card-editing" : ""}`;
    card.dataset.segIdx = String(segIdx);

    const parsed = isEditing && editingTableState ? editingTableState : parseMarkdownTable(segments[segIdx].raw);
    if (!parsed) {
      card.innerHTML = `<pre><code>${esc(segments[segIdx].raw)}</code></pre>`;
      return card;
    }

    if (!isEditing) {
      const scroll = document.createElement("div");
      scroll.className = "table-scroll";
      scroll.tabIndex = 0;
      scroll.setAttribute("role", "region");
      scroll.setAttribute("aria-label", "Interactive table card");
      scroll.innerHTML = renderFallbackTableHtml(parsed);

      const bar = document.createElement("div");
      bar.className = "mobile-card-bar";
      bar.innerHTML = `
        <span class="muted tabular">Table · ${parsed.headers.length} × ${parsed.rows.length + 1}</span>
        <button type="button" class="ghost sm mobile-card-action">
          <span class="btn-icon">${getIconSvg("edit")}</span><span>Edit table</span>
        </button>
      `;
      bar.querySelector(".mobile-card-action").onclick = () => {
        const beforeH = card.getBoundingClientRect().height || 0;
        captureZonesIntoSegments();
        editingTableSegIdx = segIdx;
        editingTableState = parseMarkdownTable(segments[segIdx].raw);
        editingTableRaw = false;
        editingMermaidSegIdx = null;
        setEditingActive(true, "table");
        renderFlow().then(() => {
          animateHeightDelta(docFlow.querySelector(`.mobile-card-block[data-seg-idx="${segIdx}"]`), beforeH);
        });
      };

      card.addEventListener("click", e => {
        if (e.target.closest("button")) return;
        bar.querySelector(".mobile-card-action").click();
      });

      card.append(scroll, bar);
      return card;
    }

    // Active interactive table editor card
    const syncTableNow = () => {
      segments[segIdx].raw = serializeMarkdownTable(editingTableState);
      const snap = {
        title: titleInput.value,
        body: joinDocumentSegments(segments)
      };
      activeNote.title = snap.title;
      activeNote.body = snap.body;
      activeNote.updatedAt = Date.now();
      updateMetaRow(snap.body, activeNote.updatedAt);
      onChange?.(snap);
    };

    const shell = document.createElement("div");
    shell.className = "table-editor-shell";

    if (editingTableRaw) {
      const ta = document.createElement("textarea");
      ta.className = "block-textarea";
      ta.value = segments[segIdx].raw;
      ta.rows = Math.max(4, segments[segIdx].raw.split("\n").length + 1);
      ta.setAttribute("aria-label", "Raw Markdown table");
      ta.addEventListener("input", () => {
        segments[segIdx].raw = ta.value;
        scheduleInputSync();
      });

      const bar = document.createElement("div");
      bar.className = "tbl-editor-bar";
      bar.innerHTML = `
        <span class="tbl-editor-meta">Markdown Table</span>
        <div class="tbl-editor-actions">
          <button type="button" class="ghost sm tbl-visual-btn"><span class="btn-icon">${getIconSvg("table")}</span><span>Grid</span></button>
          <button type="button" class="sm tbl-done-btn"><span class="btn-icon">${getIconSvg("check")}</span><span>Done</span></button>
        </div>
      `;
      bar.querySelector(".tbl-visual-btn").onclick = () => {
        const nextParsed = parseMarkdownTable(ta.value);
        if (nextParsed) {
          const beforeH = card.getBoundingClientRect().height || 0;
          editingTableState = nextParsed;
          editingTableRaw = false;
          flushHistoryAndEmit();
          renderFlow().then(() => {
            animateHeightDelta(docFlow.querySelector(`.mobile-card-block[data-seg-idx="${segIdx}"]`), beforeH);
          });
        }
      };
      bar.querySelector(".tbl-done-btn").onclick = () => commit();
      shell.append(bar, ta);
      card.appendChild(shell);
      requestAnimationFrame(() => ta.focus());
      return card;
    }

    const rebuildGrid = (focusCell = null) => {
      const t = editingTableState;
      shell.innerHTML = "";

      const bar = document.createElement("div");
      bar.className = "tbl-editor-bar";
      bar.innerHTML = `
        <span class="tbl-editor-meta tabular">Table · ${t.headers.length} × ${t.rows.length + 1}</span>
        <div class="tbl-editor-actions">
          <button type="button" class="ghost sm danger-ghost tbl-del-card" aria-label="Remove table"><span class="btn-icon">${getIconSvg("trash")}</span></button>
          <button type="button" class="ghost sm tbl-raw-toggle"><span class="btn-icon">${getIconSvg("code")}</span><span>Markdown</span></button>
          <button type="button" class="sm tbl-done-btn"><span class="btn-icon">${getIconSvg("check")}</span><span>Done</span></button>
        </div>
      `;
      bar.querySelector(".tbl-del-card").onclick = () => {
        segments.splice(segIdx, 1);
        segments = splitDocumentSegments(joinDocumentSegments(segments));
        editingTableSegIdx = null;
        editingTableState = null;
        flushHistoryAndEmit();
        renderFlow();
      };
      bar.querySelector(".tbl-raw-toggle").onclick = () => {
        const beforeH = card.getBoundingClientRect().height || 0;
        syncTableNow();
        editingTableRaw = true;
        renderFlow().then(() => {
          animateHeightDelta(docFlow.querySelector(`.mobile-card-block[data-seg-idx="${segIdx}"]`), beforeH);
        });
      };
      bar.querySelector(".tbl-done-btn").onclick = () => commit();

      const scrollWrap = document.createElement("div");
      scrollWrap.className = "table-scroll tbl-editor-scroll";
      scrollWrap.tabIndex = 0;

      const tableEl = document.createElement("table");
      tableEl.className = "tbl-editor-grid";
      const thead = document.createElement("thead");
      const headTr = document.createElement("tr");

      const gutterTh = document.createElement("th");
      gutterTh.className = "tbl-gutter-col";
      headTr.appendChild(gutterTh);

      t.headers.forEach((hVal, c) => {
        const th = document.createElement("th");
        th.className = "tbl-head-cell";
        th.style.setProperty("--col-w", `${computeColWidthCh(t.headers, t.rows, c)}ch`);
        const align = t.alignments[c] || "none";
        const alignIcon = align === "center" ? "alignCenter" : align === "right" ? "alignRight" : "alignLeft";

        const wrap = document.createElement("div");
        wrap.className = "tbl-col-head-wrap";

        const input = document.createElement("textarea");
        input.rows = 1;
        input.className = "tbl-cell tbl-head-input";
        input.value = hVal;
        input.placeholder = `Col ${c + 1}`;
        input.setAttribute("aria-label", `Column ${c + 1} header`);
        input.dataset.row = "-1";
        input.dataset.col = String(c);
        if (align !== "none") input.style.textAlign = align;

        const tools = document.createElement("div");
        tools.className = "tbl-col-tools";

        const alignBtn = document.createElement("button");
        alignBtn.type = "button";
        alignBtn.className = `ghost sm icon-btn tbl-mini-btn${align !== "none" ? " is-active" : ""}`;
        alignBtn.setAttribute("aria-label", `Cycle column ${c + 1} alignment`);
        alignBtn.innerHTML = `<span class="btn-icon">${getIconSvg(alignIcon)}</span>`;
        alignBtn.onclick = () => {
          editingTableState = cycleTableColumnAlignment(editingTableState, c);
          syncTableNow();
          history.push({ title: activeNote.title, body: activeNote.body });
          emitHistoryState();
          rebuildGrid({ row: -1, col: c });
        };
        tools.appendChild(alignBtn);

        if (t.headers.length > 1) {
          const delColBtn = document.createElement("button");
          delColBtn.type = "button";
          delColBtn.className = "ghost sm icon-btn tbl-mini-btn danger-ghost";
          delColBtn.setAttribute("aria-label", `Delete column ${c + 1}`);
          delColBtn.innerHTML = `<span class="btn-icon">${getIconSvg("x")}</span>`;
          delColBtn.onclick = () => {
            editingTableState = deleteTableColumn(editingTableState, c);
            syncTableNow();
            rebuildGrid({ row: -1, col: Math.max(0, c - 1) });
          };
          tools.appendChild(delColBtn);
        }

        wrap.append(input, tools);
        th.appendChild(wrap);
        headTr.appendChild(th);
      });
      thead.appendChild(headTr);

      const tbody = document.createElement("tbody");
      t.rows.forEach((rowVals, r) => {
        const tr = document.createElement("tr");
        const gutterTd = document.createElement("td");
        gutterTd.className = "tbl-gutter-col";
        const delRowBtn = document.createElement("button");
        delRowBtn.type = "button";
        delRowBtn.className = "ghost sm icon-btn tbl-mini-btn danger-ghost";
        delRowBtn.setAttribute("aria-label", `Delete row ${r + 1}`);
        delRowBtn.innerHTML = `<span class="btn-icon">${getIconSvg("x")}</span>`;
        delRowBtn.onclick = () => {
          editingTableState = deleteTableRow(editingTableState, r);
          syncTableNow();
          rebuildGrid({ row: Math.max(-1, r - 1), col: 0 });
        };
        gutterTd.appendChild(delRowBtn);
        tr.appendChild(gutterTd);

        rowVals.forEach((cellVal, c) => {
          const td = document.createElement("td");
          td.className = "tbl-body-cell";
          td.style.setProperty("--col-w", `${computeColWidthCh(t.headers, t.rows, c)}ch`);
          const align = t.alignments[c] || "none";
          const input = document.createElement("textarea");
          input.rows = 1;
          input.className = "tbl-cell tbl-body-input";
          input.value = cellVal;
          input.placeholder = "…";
          input.setAttribute("aria-label", `${t.headers[c] || `Column ${c + 1}`}, row ${r + 1}`);
          input.dataset.row = String(r);
          input.dataset.col = String(c);
          if (align !== "none") input.style.textAlign = align;
          td.appendChild(input);
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });

      tableEl.append(thead, tbody);
      scrollWrap.appendChild(tableEl);

      scrollWrap.addEventListener("input", e => {
        const inp = e.target;
        if (!(inp instanceof HTMLTextAreaElement) || !inp.classList.contains("tbl-cell")) return;
        const cleanVal = inp.value.replace(/\r?\n/g, " ");
        if (cleanVal !== inp.value) inp.value = cleanVal;
        autoSizeTableCell(inp);
        editingTableState = updateTableCell(editingTableState, Number(inp.dataset.row), Number(inp.dataset.col), cleanVal);
        syncTableNow();
        clearTimeout(typingTimer);
        typingTimer = setTimeout(() => {
          history.push({ title: activeNote.title, body: activeNote.body });
          emitHistoryState();
        }, 350);
      });

      scrollWrap.addEventListener("keydown", e => {
        const inp = e.target;
        if (!(inp instanceof HTMLTextAreaElement) || !inp.classList.contains("tbl-cell")) return;
        const composing = e.isComposing || e.keyCode === 229;
        if (!composing && e.key === "Enter") {
          e.preventDefault();
          const r = Number(inp.dataset.row);
          const c = Number(inp.dataset.col);
          if (r + 1 < editingTableState.rows.length) {
            shell.querySelector(`.tbl-cell[data-row="${r + 1}"][data-col="${c}"]`)?.focus();
          } else {
            editingTableState = addTableRow(editingTableState);
            syncTableNow();
            rebuildGrid({ row: editingTableState.rows.length - 1, col: c });
            animateRowEnter(shell.querySelector("tbody tr:last-child"));
          }
        }
      });

      const foot = document.createElement("div");
      foot.className = "tbl-editor-foot";
      foot.innerHTML = `
        <button type="button" class="ghost sm tbl-foot-add-row"><span class="btn-icon">${getIconSvg("plus")}</span><span>Add row</span></button>
        <button type="button" class="ghost sm tbl-foot-add-col"><span class="btn-icon">${getIconSvg("plus")}</span><span>Add column</span></button>
      `;
      foot.querySelector(".tbl-foot-add-row").onclick = () => {
        editingTableState = addTableRow(editingTableState);
        syncTableNow();
        rebuildGrid({ row: editingTableState.rows.length - 1, col: 0 });
        animateRowEnter(shell.querySelector("tbody tr:last-child"));
      };
      foot.querySelector(".tbl-foot-add-col").onclick = () => {
        editingTableState = addTableColumn(editingTableState);
        syncTableNow();
        rebuildGrid({ row: -1, col: editingTableState.headers.length - 1 });
      };

      shell.append(bar, scrollWrap, foot);

      requestAnimationFrame(() => {
        shell.querySelectorAll(".tbl-cell").forEach(autoSizeTableCell);
        if (focusCell) {
          const target = shell.querySelector(`.tbl-cell[data-row="${focusCell.row}"][data-col="${focusCell.col}"]`);
          target?.focus();
        }
      });
    };

    rebuildGrid({ row: -1, col: 0 });
    card.appendChild(shell);
    return card;
  }

  function getMermaidDraftDef() {
    if (!editingMermaidDraft) return "";
    if (editingMermaidDraft.rawMode || !editingMermaidDraft.model) {
      return editingMermaidDraft.rawDef;
    }
    return serializeMermaidBuilderModel(editingMermaidDraft.model);
  }

  function renderVisualBuilderBody(bodyEl, errEl, refreshBuilder) {
    bodyEl.innerHTML = "";
    if (!editingMermaidDraft) return;
    const setErr = msg => {
      editingMermaidDraft.errorMsg = msg || "";
      if (errEl) {
        errEl.textContent = editingMermaidDraft.errorMsg;
        errEl.hidden = !editingMermaidDraft.errorMsg;
      }
    };

    if (editingMermaidDraft.rawMode || !editingMermaidDraft.model) {
      const ta = document.createElement("textarea");
      ta.className = "block-textarea mmd-raw-textarea";
      ta.value = editingMermaidDraft.rawDef;
      ta.rows = Math.max(5, editingMermaidDraft.rawDef.split("\n").length + 1);
      ta.setAttribute("aria-label", "Mermaid diagram code");
      ta.addEventListener("input", () => {
        editingMermaidDraft.rawDef = ta.value;
        setErr("");
      });
      bodyEl.appendChild(ta);
      requestAnimationFrame(() => ta.focus());
      return;
    }

    const model = editingMermaidDraft.model;

    if (model.type === "pie") {
      const titleRow = document.createElement("label");
      titleRow.className = "mmd-b-row";
      titleRow.innerHTML = `<span class="mmd-b-label">Title</span>`;
      const titleInp = document.createElement("input");
      titleInp.type = "text";
      titleInp.className = "mmd-b-input";
      titleInp.placeholder = "Breakdown";
      titleInp.value = model.title || "";
      titleInp.addEventListener("input", () => {
        model.title = titleInp.value;
        setErr("");
      });
      titleRow.appendChild(titleInp);
      bodyEl.appendChild(titleRow);

      const listEl = document.createElement("div");
      listEl.className = "mmd-b-list";
      const pcts = getPiePercentages(model.slices);

      model.slices.forEach((slice, sIdx) => {
        const row = document.createElement("div");
        row.className = "mmd-b-slice";

        const labelInp = document.createElement("input");
        labelInp.type = "text";
        labelInp.className = "mmd-b-input";
        labelInp.value = slice.label;
        labelInp.placeholder = "Label";
        labelInp.setAttribute("aria-label", `Slice ${sIdx + 1} label`);

        const valInp = document.createElement("input");
        valInp.type = "number";
        valInp.min = "0";
        valInp.step = "any";
        valInp.className = "mmd-b-input mmd-b-num tabular";
        valInp.value = String(slice.value);
        valInp.setAttribute("aria-label", `Slice ${sIdx + 1} value`);

        const pctEl = document.createElement("span");
        pctEl.className = "mmd-b-pct muted tabular";
        pctEl.textContent = `${pcts[sIdx]}%`;

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "ghost icon-btn mmd-b-mini";
        delBtn.setAttribute("aria-label", `Remove slice ${sIdx + 1}`);
        delBtn.innerHTML = `<span class="btn-icon">${getIconSvg("trash")}</span>`;
        delBtn.disabled = model.slices.length <= 1;

        const updatePcts = () => {
          const nextPcts = getPiePercentages(model.slices);
          listEl.querySelectorAll(".mmd-b-pct").forEach((el, i) => {
            el.textContent = `${nextPcts[i] ?? 0}%`;
          });
        };

        labelInp.addEventListener("input", () => {
          slice.label = labelInp.value;
          setErr("");
        });
        valInp.addEventListener("input", () => {
          const n = Number(valInp.value);
          slice.value = Number.isFinite(n) && n >= 0 ? n : 0;
          updatePcts();
          setErr("");
        });
        delBtn.onclick = () => {
          model.slices.splice(sIdx, 1);
          refreshBuilder();
        };

        row.append(labelInp, valInp, pctEl, delBtn);
        listEl.appendChild(row);
      });

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "ghost sm mmd-b-add";
      addBtn.innerHTML = `<span class="btn-icon">${getIconSvg("plus")}</span><span>Add slice</span>`;
      addBtn.onclick = () => {
        model.slices.push({ id: `p_${Date.now()}`, label: "New slice", value: 20 });
        refreshBuilder();
      };

      bodyEl.append(listEl, addBtn);
      return;
    }

    if (model.type === "mindmap") {
      const rootRow = document.createElement("label");
      rootRow.className = "mmd-b-row";
      rootRow.innerHTML = `<span class="mmd-b-label">Center</span>`;
      const rootInp = document.createElement("input");
      rootInp.type = "text";
      rootInp.className = "mmd-b-input mmd-b-root";
      rootInp.value = model.root || "";
      rootInp.placeholder = "Main idea";
      rootInp.addEventListener("input", () => {
        model.root = rootInp.value;
        setErr("");
      });
      rootRow.appendChild(rootInp);
      bodyEl.appendChild(rootRow);

      const listEl = document.createElement("div");
      listEl.className = "mmd-b-list";

      model.nodes.forEach((node, nIdx) => {
        const row = document.createElement("div");
        row.className = "mmd-b-branch";
        row.style.setProperty("--mm-depth", String(Math.max(0, node.depth - 1)));

        const inp = document.createElement("input");
        inp.type = "text";
        inp.className = "mmd-b-input";
        inp.value = node.label;
        inp.placeholder = "Topic";
        inp.setAttribute("aria-label", `Branch ${nIdx + 1}`);
        inp.addEventListener("input", () => {
          node.label = inp.value;
          setErr("");
        });

        const outBtn = document.createElement("button");
        outBtn.type = "button";
        outBtn.className = "ghost icon-btn mmd-b-mini";
        outBtn.setAttribute("aria-label", "Outdent branch");
        outBtn.disabled = node.depth <= 1;
        outBtn.innerHTML = `<span class="btn-icon">${getIconSvg("outdent")}</span>`;
        outBtn.onclick = () => {
          model.nodes = mutateMindmapIndent(model.nodes, nIdx, -1);
          refreshBuilder();
        };

        const inBtn = document.createElement("button");
        inBtn.type = "button";
        inBtn.className = "ghost icon-btn mmd-b-mini";
        inBtn.setAttribute("aria-label", "Indent branch");
        inBtn.disabled = nIdx === 0 || node.depth >= Math.min(4, (model.nodes[nIdx - 1]?.depth || 1) + 1);
        inBtn.innerHTML = `<span class="btn-icon">${getIconSvg("indent")}</span>`;
        inBtn.onclick = () => {
          model.nodes = mutateMindmapIndent(model.nodes, nIdx, 1);
          refreshBuilder();
        };

        const childBtn = document.createElement("button");
        childBtn.type = "button";
        childBtn.className = "ghost icon-btn mmd-b-mini";
        childBtn.setAttribute("aria-label", "Add subtopic");
        childBtn.innerHTML = `<span class="btn-icon">${getIconSvg("plus")}</span>`;
        childBtn.onclick = () => {
          const res = mutateMindmapAddChild(model.nodes, nIdx, "Subtopic");
          model.nodes = res.nodes;
          refreshBuilder();
        };

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "ghost icon-btn mmd-b-mini";
        delBtn.setAttribute("aria-label", "Remove branch");
        delBtn.disabled = model.nodes.length <= 1;
        delBtn.innerHTML = `<span class="btn-icon">${getIconSvg("trash")}</span>`;
        delBtn.onclick = () => {
          model.nodes.splice(nIdx, 1);
          refreshBuilder();
        };

        row.append(inp, outBtn, inBtn, childBtn, delBtn);
        listEl.appendChild(row);
      });

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "ghost sm mmd-b-add";
      addBtn.innerHTML = `<span class="btn-icon">${getIconSvg("plus")}</span><span>Add topic</span>`;
      addBtn.onclick = () => {
        const res = mutateMindmapAddSibling(model.nodes, model.nodes.length - 1, "New topic");
        model.nodes = res.nodes;
        refreshBuilder();
      };

      bodyEl.append(listEl, addBtn);
      return;
    }

    if (model.type === "flowchart") {
      const dirRow = document.createElement("div");
      dirRow.className = "mmd-b-row";
      dirRow.innerHTML = `<span class="mmd-b-label">Flow</span>`;
      const tdBtn = document.createElement("button");
      tdBtn.type = "button";
      tdBtn.className = "ghost sm mmd-b-seg";
      tdBtn.textContent = "Top–Down";
      tdBtn.setAttribute("aria-pressed", model.direction === "TD" ? "true" : "false");
      tdBtn.onclick = () => {
        model.direction = "TD";
        refreshBuilder();
      };
      const lrBtn = document.createElement("button");
      lrBtn.type = "button";
      lrBtn.className = "ghost sm mmd-b-seg";
      lrBtn.textContent = "Left–Right";
      lrBtn.setAttribute("aria-pressed", model.direction === "LR" ? "true" : "false");
      lrBtn.onclick = () => {
        model.direction = "LR";
        refreshBuilder();
      };
      dirRow.append(tdBtn, lrBtn);
      bodyEl.appendChild(dirRow);

      const listEl = document.createElement("div");
      listEl.className = "mmd-b-list";

      model.steps.forEach((step, sIdx) => {
        const wrap = document.createElement("div");
        wrap.className = "mmd-b-step";

        const top = document.createElement("div");
        top.className = "mmd-b-step-top";

        const shapeSel = document.createElement("select");
        shapeSel.className = "mmd-b-select";
        shapeSel.setAttribute("aria-label", `Step ${sIdx + 1} shape`);
        shapeSel.innerHTML = `
          <option value="rect"${step.shape === "rect" ? " selected" : ""}>Step</option>
          <option value="diamond"${step.shape === "diamond" ? " selected" : ""}>Decision</option>
          <option value="stadium"${step.shape === "stadium" ? " selected" : ""}>Start/End</option>
        `;
        shapeSel.onchange = () => {
          step.shape = shapeSel.value;
          setErr("");
        };

        const lblInp = document.createElement("input");
        lblInp.type = "text";
        lblInp.className = "mmd-b-input";
        lblInp.value = step.label;
        lblInp.placeholder = "Label";
        lblInp.setAttribute("aria-label", `Step ${sIdx + 1} label`);
        lblInp.addEventListener("input", () => {
          step.label = lblInp.value;
          setErr("");
        });

        const upBtn = document.createElement("button");
        upBtn.type = "button";
        upBtn.className = "ghost icon-btn mmd-b-mini";
        upBtn.setAttribute("aria-label", "Move step up");
        upBtn.disabled = sIdx === 0;
        upBtn.innerHTML = `<span class="btn-icon">${getIconSvg("arrowUp")}</span>`;
        upBtn.onclick = () => {
          model.steps = moveFlowchartStep(model.steps, sIdx, -1);
          refreshBuilder();
        };

        const downBtn = document.createElement("button");
        downBtn.type = "button";
        downBtn.className = "ghost icon-btn mmd-b-mini";
        downBtn.setAttribute("aria-label", "Move step down");
        downBtn.disabled = sIdx === model.steps.length - 1;
        downBtn.innerHTML = `<span class="btn-icon">${getIconSvg("arrowDown")}</span>`;
        downBtn.onclick = () => {
          model.steps = moveFlowchartStep(model.steps, sIdx, 1);
          refreshBuilder();
        };

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "ghost icon-btn mmd-b-mini";
        delBtn.setAttribute("aria-label", "Remove step");
        delBtn.disabled = model.steps.length <= 1;
        delBtn.innerHTML = `<span class="btn-icon">${getIconSvg("trash")}</span>`;
        delBtn.onclick = () => {
          model.steps.splice(sIdx, 1);
          refreshBuilder();
        };

        top.append(shapeSel, lblInp, upBtn, downBtn, delBtn);
        wrap.appendChild(top);

        if (sIdx < model.steps.length - 1) {
          const edgeInp = document.createElement("input");
          edgeInp.type = "text";
          edgeInp.className = "mmd-b-edge";
          edgeInp.value = step.edgeLabel || "";
          edgeInp.placeholder = "Arrow label (optional, e.g. Yes)";
          edgeInp.setAttribute("aria-label", `Arrow label after step ${sIdx + 1}`);
          edgeInp.addEventListener("input", () => {
            step.edgeLabel = edgeInp.value;
            setErr("");
          });
          wrap.appendChild(edgeInp);
        }

        listEl.appendChild(wrap);
      });

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "ghost sm mmd-b-add";
      addBtn.innerHTML = `<span class="btn-icon">${getIconSvg("plus")}</span><span>Add step</span>`;
      addBtn.onclick = () => {
        model.steps.push({ id: `fc_${Date.now()}`, shape: "rect", label: "Next step", edgeLabel: "" });
        refreshBuilder();
      };

      bodyEl.append(listEl, addBtn);
    }
  }

  function buildInteractiveMermaidCard(segIdx, pendingMermaid) {
    const seg = segments[segIdx];
    const def = (seg.def || seg.raw.replace(/^```mermaid\s*|\s*```$/g, "")).trim();
    const card = document.createElement("div");
    const isEditing = editingMermaidSegIdx === segIdx;
    card.className = `mobile-card-block mobile-mermaid-card${isEditing ? " is-card-editing" : ""}`;
    card.dataset.segIdx = String(segIdx);

    if (isEditing) {
      if (!editingMermaidDraft || editingMermaidDraft.segIdx !== segIdx) {
        const parsed = parseMermaidBuilderModel(def);
        editingMermaidDraft = {
          segIdx,
          origDef: def,
          rawDef: def,
          model: parsed,
          rawMode: !parsed,
          errorMsg: ""
        };
      }

      const typeLabel = editingMermaidDraft.model?.type === "pie"
        ? "Pie chart"
        : editingMermaidDraft.model?.type === "mindmap"
          ? "Mindmap"
          : editingMermaidDraft.model?.type === "flowchart"
            ? "Flowchart"
            : "Diagram";

      const bar = document.createElement("div");
      bar.className = "tbl-editor-bar";
      bar.innerHTML = `
        <span class="tbl-editor-meta">${esc(typeLabel)}</span>
        <div class="tbl-editor-actions">
          <button type="button" class="ghost sm mmd-toggle-raw">${editingMermaidDraft.rawMode ? "Visual" : "Raw code"}</button>
          <button type="button" class="ghost sm danger-ghost mmd-del-card" aria-label="Remove diagram"><span class="btn-icon">${getIconSvg("trash")}</span></button>
        </div>
      `;

      const bodyEl = document.createElement("div");
      bodyEl.className = "mmd-builder-body";

      const errEl = document.createElement("div");
      errEl.className = "mmd-err";
      errEl.setAttribute("role", "alert");
      errEl.textContent = editingMermaidDraft.errorMsg || "";
      errEl.hidden = !editingMermaidDraft.errorMsg;

      const foot = document.createElement("div");
      foot.className = "mmd-builder-foot";
      foot.innerHTML = `
        <button type="button" class="ghost sm mmd-cancel-btn">Cancel</button>
        <button type="button" class="sm mmd-save-btn"><span class="btn-icon">${getIconSvg("check")}</span><span>Save</span></button>
      `;

      const rawBtn = bar.querySelector(".mmd-toggle-raw");
      const refreshBuilder = () => {
        if (rawBtn) {
          rawBtn.textContent = editingMermaidDraft.rawMode ? "Visual" : "Raw code";
        }
        renderVisualBuilderBody(bodyEl, errEl, refreshBuilder);
      };

      if (rawBtn) {
        rawBtn.onclick = () => {
          if (!editingMermaidDraft.rawMode) {
            editingMermaidDraft.rawDef = getMermaidDraftDef();
            editingMermaidDraft.rawMode = true;
          } else {
            const reparsed = parseMermaidBuilderModel(editingMermaidDraft.rawDef);
            if (!reparsed) {
              editingMermaidDraft.errorMsg = "This diagram uses custom syntax. Stay in Raw code mode to edit it.";
              errEl.textContent = editingMermaidDraft.errorMsg;
              errEl.hidden = false;
              return;
            }
            editingMermaidDraft.model = reparsed;
            editingMermaidDraft.rawMode = false;
            editingMermaidDraft.errorMsg = "";
            errEl.hidden = true;
          }
          refreshBuilder();
        };
      }

      bar.querySelector(".mmd-del-card").onclick = () => {
        segments.splice(segIdx, 1);
        segments = splitDocumentSegments(joinDocumentSegments(segments));
        editingMermaidSegIdx = null;
        editingMermaidDraft = null;
        setEditingActive(false, "none");
        flushHistoryAndEmit();
        renderFlow();
      };

      foot.querySelector(".mmd-cancel-btn").onclick = () => {
        const beforeH = card.getBoundingClientRect().height || 0;
        editingMermaidSegIdx = null;
        editingMermaidDraft = null;
        setEditingActive(false, "none");
        renderFlow().then(() => {
          animateHeightDelta(docFlow.querySelector(`.mobile-card-block[data-seg-idx="${segIdx}"]`), beforeH);
        });
      };

      foot.querySelector(".mmd-save-btn").onclick = async () => {
        const saveBtn = foot.querySelector(".mmd-save-btn");
        const nextDef = getMermaidDraftDef().trim();
        if (saveBtn) saveBtn.disabled = true;
        const check = await validateMermaidSyntax(nextDef);
        if (saveBtn) saveBtn.disabled = false;
        if (!check.valid) {
          editingMermaidDraft.errorMsg = `Check diagram syntax: ${check.message}`;
          errEl.textContent = editingMermaidDraft.errorMsg;
          errEl.hidden = false;
          return;
        }
        const beforeH = card.getBoundingClientRect().height || 0;
        seg.def = nextDef;
        seg.raw = `\`\`\`mermaid\n${nextDef}\n\`\`\``;
        editingMermaidSegIdx = null;
        editingMermaidDraft = null;
        setEditingActive(false, "none");
        flushHistoryAndEmit();
        renderFlow().then(() => {
          animateHeightDelta(docFlow.querySelector(`.mobile-card-block[data-seg-idx="${segIdx}"]`), beforeH);
        });
      };

      refreshBuilder();
      card.append(bar, bodyEl, errEl, foot);
      return card;
    }

    const previewWrap = document.createElement("div");
    previewWrap.className = "mmd-wrap muted";
    previewWrap.textContent = "Rendering diagram…";

    const bar = document.createElement("div");
    bar.className = "mobile-card-bar";
    bar.innerHTML = `
      <span class="muted">Mermaid diagram</span>
      <div class="row">
        <button type="button" class="ghost sm mmd-reset-btn" hidden><span class="btn-icon">${getIconSvg("refresh")}</span><span>Reset</span></button>
        <button type="button" class="ghost sm mmd-dl-btn"><span class="btn-icon">${getIconSvg("download")}</span><span>SVG</span></button>
        <button type="button" class="ghost sm mmd-edit-btn"><span class="btn-icon">${getIconSvg("edit")}</span><span>Edit</span></button>
      </div>
    `;
    bar.querySelector(".mmd-edit-btn").onclick = () => {
      const beforeH = card.getBoundingClientRect().height || 0;
      captureZonesIntoSegments();
      editingMermaidSegIdx = segIdx;
      editingMermaidDraft = null;
      editingTableSegIdx = null;
      setEditingActive(true, "diagram");
      renderFlow().then(() => {
        animateHeightDelta(docFlow.querySelector(`.mobile-card-block[data-seg-idx="${segIdx}"]`), beforeH);
      });
    };
    bar.querySelector(".mmd-dl-btn").onclick = () => {
      exportStandaloneMermaidSvg(def, `diagram-${segIdx + 1}.svg`).catch(() => {});
    };

    card.append(previewWrap, bar);
    pendingMermaid.push({ wrap: previewWrap, card, def, segIdx });
    return card;
  }

  async function renderFlow() {
    const seq = ++renderSeq;
    while (diagramPinchCleanups.length) {
      diagramPinchCleanups.pop()?.();
    }
    docFlow.innerHTML = "";
    const pendingMermaid = [];

    segments.forEach((seg, idx) => {
      if (seg.type === "table") {
        docFlow.appendChild(buildInteractiveTableCard(idx));
        return;
      }
      if (seg.type === "mermaid") {
        docFlow.appendChild(buildInteractiveMermaidCard(idx, pendingMermaid));
        return;
      }

      const zone = document.createElement("div");
      zone.className = "mobile-rich-zone";
      zone.contentEditable = "true";
      zone.spellcheck = true;
      zone.dataset.segIdx = String(idx);
      zone.setAttribute("role", "textbox");
      zone.setAttribute("aria-multiline", "true");
      zone.setAttribute("aria-label", idx === 0 ? "Note content" : `Note section ${idx + 1}`);
      if (idx === 0 && segments.length === 1 && !seg.raw.trim()) {
        zone.dataset.placeholder = "Start writing…";
      }
      zone.innerHTML = textMarkdownToEditorHtml(seg.raw);

      zone.addEventListener("focus", () => {
        activeZoneIndex = idx;
        try {
          document.execCommand("defaultParagraphSeparator", false, "p");
        } catch {
          // Ignore unsupported command.
        }
        setEditingActive(true, "text");
        saveSelectionIfInsideZone();
        emitFormatState();
      });

      zone.addEventListener("compositionstart", () => {
        isComposing = true;
      });
      zone.addEventListener("compositionend", () => {
        isComposing = false;
        ensureZoneHasEditableParagraph(zone);
        maybeOpenMobileSlashSheet(zone);
        scheduleInputSync();
        emitFormatState();
      });

      zone.addEventListener("input", e => {
        // Never mutate DOM or trigger slash sheets mid-IME composition (Android Chromium/Edge safety)
        if (isComposing || e?.isComposing) return;
        maybeOpenMobileSlashSheet(zone);
        scheduleInputSync();
        emitFormatState();
      });

      zone.addEventListener("blur", () => {
        if (!isComposing) ensureZoneHasEditableParagraph(zone);
      });

      zone.addEventListener("keydown", e => handleZoneKeyDown(e, zone));
      zone.addEventListener("keyup", () => {
        if (isComposing) return;
        saveSelectionIfInsideZone();
        emitFormatState();
      });
      zone.addEventListener("pointerup", () => {
        saveSelectionIfInsideZone();
        emitFormatState();
      });

      zone.addEventListener("change", e => {
        const cb = e.target;
        if (!(cb instanceof HTMLInputElement) || cb.type !== "checkbox") return;
        const li = cb.closest("li.task-list-item");
        if (li) {
          li.dataset.checked = cb.checked ? "true" : "false";
          li.classList.toggle("is-checked", cb.checked);
        }
        animateCheckboxPulse(cb);
        flushHistoryAndEmit();
      });

      zone.addEventListener("paste", e => {
        const dt = e.clipboardData;
        if (!dt) return;
        const html = dt.getData("text/html");
        const plain = dt.getData("text/plain");
        if (!html && !plain) return;
        e.preventDefault();
        if (html && libs?.DOMPurify) {
          const clean = libs.DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ["p", "br", "b", "strong", "i", "em", "u", "s", "del", "mark", "h1", "h2", "h3", "ul", "ol", "li", "blockquote", "hr", "code", "pre", "a"],
            ALLOWED_ATTR: ["href", "align", "data-indent"]
          });
          document.execCommand("insertHTML", false, clean || esc(plain));
        } else {
          document.execCommand("insertText", false, plain);
        }
        scheduleInputSync();
      });

      docFlow.appendChild(zone);
    });

    if (pendingMermaid.length) {
      for (const item of pendingMermaid) {
        if (seq !== renderSeq) return;
        const cacheKey = `${getThemeKey()}:${item.def}`;
        let cleanSvg = svgCache.get(cacheKey);
        try {
          if (!cleanSvg) {
            cleanSvg = await renderMermaidSvgSafe(`mob-${item.segIdx}`, item.def);
            svgCache.set(cacheKey, cleanSvg);
          }
          if (seq !== renderSeq) return;
          item.wrap.className = "mmd-wrap";
          item.wrap.innerHTML = cleanSvg;
          const resetBtn = item.card?.querySelector(".mmd-reset-btn");
          const pinchCtrl = setupPinchZoomSurface({
            wrapEl: item.wrap,
            getContentEl: () => item.wrap.querySelector("svg"),
            onZoomChange: scale => {
              if (resetBtn) resetBtn.hidden = scale <= 1.05;
            }
          });
          if (resetBtn) {
            resetBtn.onclick = () => pinchCtrl.reset(true);
          }
          diagramPinchCleanups.push(() => pinchCtrl.destroy());
        } catch (err) {
          item.wrap.className = "mmd-err";
          item.wrap.textContent = `Check diagram syntax: ${getShortMermaidError(err)}`;
        }
      }
    }
  }

  // Title input events
  titleInput.addEventListener("focus", () => {
    setEditingActive(true, "title");
  });

  titleInput.addEventListener("input", () => {
    scheduleInputSync();
  });

  titleInput.addEventListener("keydown", e => {
    const composing = e.isComposing || e.keyCode === 229;
    if (e.key === "Enter" && !composing) {
      e.preventDefault();
      const firstZone = docFlow.querySelector(".mobile-rich-zone");
      if (firstZone) {
        firstZone.focus();
        placeCaretAtStart(firstZone.firstElementChild || firstZone);
      }
    }
  });

  document.addEventListener("selectionchange", () => {
    if (!container.offsetParent) return;
    if (saveSelectionIfInsideZone()) {
      emitFormatState();
    }
  });

  function commit({ silentRender = false } = {}) {
    clearTimeout(typingTimer);
    typingTimer = null;
    const editedCardIdx = editingTableSegIdx ?? editingMermaidSegIdx;
    const hadCardEdit = editedCardIdx !== null;
    const beforeH = (hadCardEdit && !silentRender)
      ? (docFlow.querySelector(`.mobile-card-block[data-seg-idx="${editedCardIdx}"]`)?.getBoundingClientRect().height || 0)
      : 0;
    editingTableSegIdx = null;
    editingTableState = null;
    editingTableRaw = false;
    // Commit valid Mermaid edits if leaving diagram mode via Done/outside click; discard unsaved draft if invalid
    if (editingMermaidDraft && editingMermaidSegIdx !== null) {
      editingMermaidSegIdx = null;
      editingMermaidDraft = null;
    } else {
      editingMermaidSegIdx = null;
    }

    flushHistoryAndEmit();
    if (document.activeElement && container.contains(document.activeElement)) {
      document.activeElement.blur?.();
    }
    setEditingActive(false, "none");
    if (hadCardEdit && !silentRender) {
      renderFlow().then(() => {
        animateHeightDelta(docFlow.querySelector(`.mobile-card-block[data-seg-idx="${editedCardIdx}"]`), beforeH);
      });
    }
  }

  function syncTitleVisibility(body) {
    const showSeparateTitle = Boolean(titleInput.value.trim()) || !hasLeadingMarkdownH1(body);
    titleInput.hidden = !showSeparateTitle;
  }

  function applySnapshot(snap) {
    titleInput.value = snap.title || "";
    activeNote.title = snap.title || "";
    activeNote.body = snap.body || "";
    activeNote.updatedAt = Date.now();
    syncTitleVisibility(activeNote.body);
    editingTableSegIdx = null;
    editingTableState = null;
    editingMermaidSegIdx = null;
    segments = splitDocumentSegments(activeNote.body);
    updateMetaRow(activeNote.body, activeNote.updatedAt);
    onChange?.({ title: activeNote.title, body: activeNote.body });
    emitHistoryState();
    renderFlow();
  }

  // Preload libs once
  getPreviewLibs().then(loaded => {
    libs = loaded;
  }).catch(() => {});

  // Shared mobile slash-command bottom sheet integration
  let pendingSlashZone = null;
  let pendingSlashLen = 0;

  function renderMobileSlashList(query = "") {
    const listEl = document.getElementById("slashSheetList");
    if (!listEl) return;
    const matches = filterSlashCommands(query, {
      context: activeNote.body.trim() ? "block" : "empty",
      recentIds: loadRecentSlashCommands(),
      aiAvailable: isAiAvailable()
    });
    if (!matches.length) {
      listEl.innerHTML = `<div class="slash-empty">No matching commands</div>`;
      return;
    }
    const groups = groupSlashCommands(matches);
    listEl.innerHTML = groups.map((group, gIdx) => `
      <div class="slash-group${gIdx > 0 ? " has-divider" : ""}" role="group" aria-label="${esc(group.label)}">
        <div class="slash-group-label">${esc(group.label)}</div>
        ${group.items.map(item => `
          <button type="button" class="slash-item" data-mob-slash-id="${esc(item.id)}">
            <span class="slash-item-icon">${getIconSvg(item.icon)}</span>
            <span class="slash-item-text">
              <span class="slash-item-label">${esc(item.label)}</span>
              <span class="slash-item-desc">${esc(item.desc || "")}</span>
            </span>
            <span class="slash-item-shortcut">${esc(item.hint || "")}</span>
          </button>
        `).join("")}
      </div>
    `).join("");

    listEl.querySelectorAll("[data-mob-slash-id]").forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.mobSlashId;
        const item = matches.find(x => x.id === id);
        if (item) executeMobileSlashItem(item);
      };
    });
  }

  function removeSlashTokenFromCaret() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || pendingSlashLen <= 0) return;
    const range = sel.getRangeAt(0);
    if (range.startContainer.nodeType === 3) {
      const start = Math.max(0, range.startOffset - pendingSlashLen);
      range.setStart(range.startContainer, start);
      range.deleteContents();
      lastSavedRange = range.cloneRange();
    }
    pendingSlashLen = 0;
  }

  function openMobileSlashSheet(zone, query = "", tokenLen = 0) {
    const dlg = document.getElementById("slashSheetDlg");
    if (!dlg) return;
    saveSelectionIfInsideZone();
    pendingSlashZone = zone || docFlow.querySelector(".mobile-rich-zone");
    pendingSlashLen = tokenLen;
    const searchEl = document.getElementById("slashSheetSearch");
    if (searchEl) searchEl.value = query;
    renderMobileSlashList(query);
    if (!dlg.open) {
      dlg.showModal();
      document.getElementById("slashSheetHeading")?.focus({ preventScroll: true });
    }
  }

  function maybeOpenMobileSlashSheet(zone) {
    if (isComposing) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (range.startContainer.nodeType !== 3) return;
    // Don't trigger inside fenced code blocks or inline <code> elements
    if (closestTag(range.startContainer, ["code", "pre"], zone)) return;

    const blockEl = closestBlockInZone(range.startContainer, zone) || zone;
    let textBeforeInBlock = "";
    try {
      const probe = document.createRange();
      probe.selectNodeContents(blockEl);
      probe.setEnd(range.startContainer, range.startOffset);
      textBeforeInBlock = probe.toString();
    } catch {
      textBeforeInBlock = range.startContainer.textContent.slice(0, range.startOffset);
    }

    const ctx = getSlashCommandContext(textBeforeInBlock, textBeforeInBlock.length, textBeforeInBlock.length, {
      allowInline: true
    });
    if (!ctx) return;
    if (ctx.query === "") {
      openMobileSlashSheet(zone, "", ctx.end - ctx.start);
    }
  }

  function insertMobileCodeBlock() {
    const ctx = getActiveZoneAndRange();
    if (!ctx) return;
    const { zone, range } = ctx;
    const block = closestBlockInZone(range.startContainer, zone) || zone.lastElementChild;
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.innerHTML = "<br>";
    pre.appendChild(code);
    if (block && block.parentElement === zone) {
      block.after(pre);
    } else {
      zone.appendChild(pre);
    }
    placeCaretAtStart(code);
    lastSavedRange = window.getSelection()?.getRangeAt(0).cloneRange() || null;
    flushHistoryAndEmit();
  }

  function executeMobileSlashItem(item) {
    recordRecentSlashCommand(item.id);
    const dlg = document.getElementById("slashSheetDlg");
    if (dlg?.open) dlg.close();

    if (pendingSlashZone && lastSavedRange) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(lastSavedRange);
    }
    removeSlashTokenFromCaret();

    if (item.kind === "dialog" && item.id === "templates") {
      flushHistoryAndEmit();
      onOpenTemplates?.();
      return;
    }
    if (item.kind === "ai") {
      flushHistoryAndEmit();
      onRunAiAction?.(item.aiAction);
      return;
    }

    switch (item.id) {
      case "h1": return convertBlocksToTag("h1");
      case "h2": return convertBlocksToTag("h2");
      case "h3": return convertBlocksToTag("h3");
      case "quote": return convertBlocksToTag("blockquote");
      case "bullet": return convertToList("bullet");
      case "numbered": return convertToList("numbered");
      case "task": return convertToList("task");
      case "divider": return insertHorizontalDivider();
      case "code": return insertMobileCodeBlock();
      case "date": {
        const ctx = getActiveZoneAndRange();
        if (ctx) {
          document.execCommand("insertText", false, formatTodayDate());
          flushHistoryAndEmit();
        }
        return;
      }
      case "table": return insertInteractiveCard("table");
      case "mindmap":
      case "flowchart":
      case "chart": {
        const snippet = getSlashInsertionSnippet(item.id);
        if (snippet) insertInteractiveCard("mermaid", snippet.text);
      }
    }
  }

  // Wire slash sheet UI controls once
  document.getElementById("closeSlashSheet")?.addEventListener("click", () => {
    document.getElementById("slashSheetDlg")?.close();
  });
  document.getElementById("slashSheetSearch")?.addEventListener("input", e => {
    renderMobileSlashList(e.target.value || "");
  });

  return {
    setNote(note, { focusEmpty = false } = {}) {
      clearTimeout(typingTimer);
      typingTimer = null;
      activeNote = {
        id: note?.id || "",
        title: typeof note?.title === "string" ? note.title : "",
        body: note?.body || "",
        updatedAt: note?.updatedAt || Date.now()
      };
      editingTableSegIdx = null;
      editingTableState = null;
      editingTableRaw = false;
      editingMermaidSegIdx = null;
      activeZoneIndex = 0;
      lastSavedRange = null;

      titleInput.value = activeNote.title;
      syncTitleVisibility(activeNote.body);
      segments = splitDocumentSegments(activeNote.body);
      history.reset({ title: activeNote.title, body: activeNote.body });
      emitHistoryState();
      updateMetaRow(activeNote.body, activeNote.updatedAt);
      setEditingActive(false, "none");

      renderFlow().then(() => {
        if (focusEmpty && !activeNote.body.trim() && !activeNote.title.trim()) {
          titleInput.focus();
        }
      });
    },
    getNoteSnapshot() {
      return getCurrentSnapshot();
    },
    getLastSelectionInfo() {
      const sel = window.getSelection?.();
      const range = (sel && sel.rangeCount && !sel.isCollapsed) ? sel.getRangeAt(0) : lastSavedRange;
      if (!range || range.collapsed) return null;
      const text = range.toString();
      if (!text.trim()) return null;
      const anchorEl = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
      const zone = anchorEl?.closest?.(".mobile-rich-zone");
      const segIdx = zone ? Number(zone.dataset.segIdx ?? activeZoneIndex) : activeZoneIndex;
      const seg = segments[segIdx];
      let segStart = null;
      if (seg && seg.raw) {
        const body = activeNote.body || "";
        const found = body.indexOf(seg.raw);
        if (found >= 0) segStart = found;
      }
      let contextBefore = "";
      let contextAfter = "";
      if (zone && zone.contains(range.startContainer) && zone.contains(range.endContainer)) {
        try {
          const b = document.createRange();
          b.selectNodeContents(zone);
          b.setEnd(range.startContainer, range.startOffset);
          contextBefore = b.toString().slice(-40);
        } catch {}
        try {
          const a = document.createRange();
          a.selectNodeContents(zone);
          a.setStart(range.endContainer, range.endOffset);
          contextAfter = a.toString().slice(0, 40);
        } catch {}
      }
      return {
        text,
        segIdx,
        segStart,
        segRaw: seg?.raw || null,
        contextBefore,
        contextAfter
      };
    },
    commit,
    undo() {
      flushHistoryAndEmit({ recordHistory: true });
      const prevSnap = history.undo();
      if (!prevSnap) return false;
      applySnapshot(prevSnap);
      return true;
    },
    redo() {
      const nextSnap = history.redo();
      if (!nextSnap) return false;
      applySnapshot(nextSnap);
      return true;
    },
    canUndo() {
      return history.canUndo();
    },
    canRedo() {
      return history.canRedo();
    },
    openSlashSheet(query = "") {
      openMobileSlashSheet(docFlow.querySelector(`.mobile-rich-zone[data-seg-idx="${activeZoneIndex}"]`), query, 0);
    },
    refreshTheme() {
      svgCache.clear();
      renderFlow();
    },
    getActiveFormats,
    applyFormat(action) {
      switch (action) {
        case "highlight": return toggleInlineTag("mark");
        case "bold": return toggleInlineTag("b");
        case "italic": return toggleInlineTag("i");
        case "underline": return toggleInlineTag("u");
        case "strike": return toggleInlineTag("s");
        case "h1": return convertBlocksToTag("h1");
        case "h2": return convertBlocksToTag("h2");
        case "h3": return convertBlocksToTag("h3");
        case "quote": return convertBlocksToTag("blockquote");
        case "bullet": return convertToList("bullet");
        case "numbered": return convertToList("numbered");
        case "task": return convertToList("task");
        case "divider": return insertHorizontalDivider();
        case "alignLeft": return applyAlignment("left");
        case "alignCenter": return applyAlignment("center");
        case "alignRight": return applyAlignment("right");
        case "indentRight": return shiftParagraph(1);
        case "indentLeft": return shiftParagraph(-1);
        case "insertTable": return insertInteractiveCard("table");
        case "insertMindmap":
          return insertInteractiveCard("mermaid", getSlashInsertionSnippet("mindmap").text);
        case "insertFlowchart":
          return insertInteractiveCard("mermaid", getSlashInsertionSnippet("flowchart").text);
        case "insertChart":
          return insertInteractiveCard("mermaid", getSlashInsertionSnippet("chart").text);
      }
    }
  };
}
