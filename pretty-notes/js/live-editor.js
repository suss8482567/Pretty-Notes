import { esc } from "./diff-repair.js";
import { getIconSvg } from "./icons.js";
import {
  buildBlocksFromTokens,
  replaceBlockRaw,
  splitFallbackBlocks,
  toggleTaskCheckboxInMarkdown
} from "./markdown-blocks.js";
import {
  exportStandaloneMermaidSvg,
  getPreviewLibs,
  getShortMermaidError,
  preprocessRichMarkdown,
  renderMermaidSvgSafe,
  RICH_SANITIZE_OPTIONS
} from "./preview.js";
import {
  addTableColumn,
  addTableRow,
  createDefaultTable,
  cycleTableColumnAlignment,
  deleteTableColumn,
  deleteTableRow,
  getSlashCommandContext,
  handleListBackspace,
  handleListEnter,
  indentLines,
  parseMarkdownTable,
  serializeMarkdownTable,
  toggleLinePrefix,
  updateTableCell
} from "./rich-editing.js";
import {
  animateCheckboxPulse,
  animateHeightDelta,
  animateRowEnter
} from "./motion.js";
import {
  filterSlashCommands,
  getSlashInsertionSnippet,
  groupSlashCommands,
  loadRecentSlashCommands,
  recordRecentSlashCommand,
  stripSlashQuery
} from "./slash-commands.js";

function autoSizeTextarea(el) {
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.max(38, el.scrollHeight)}px`;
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

function getCaretCoordinatesApprox(ta, pos) {
  const rect = ta.getBoundingClientRect();
  const cs = getComputedStyle(ta);
  const lineHeight = parseFloat(cs.lineHeight) || 24;
  const textBefore = (ta.value || "").slice(0, pos);
  const lines = textBefore.split("\n");
  const lineIndex = Math.max(0, lines.length - 1);
  const approxTop = Math.min(rect.bottom, rect.top + (lineIndex + 1) * lineHeight + 6);
  const approxLeft = Math.min(rect.right - 20, rect.left + 12);
  return { top: approxTop, left: approxLeft, lineHeight };
}

function isBlockTextEmpty(ta) {
  return !ta || !ta.value.replace(/^\/[a-z0-9_-]*$/i, "").trim();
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

function wrapTablesInScrollRegions(rootEl) {
  for (const tbl of [...rootEl.querySelectorAll("table")]) {
    if (tbl.closest(".table-scroll") || tbl.classList.contains("tbl-editor-grid")) continue;
    const region = document.createElement("div");
    region.className = "table-scroll";
    region.tabIndex = 0;
    region.setAttribute("role", "region");
    region.setAttribute("aria-label", "Note table");
    tbl.parentNode.insertBefore(region, tbl);
    region.appendChild(tbl);
  }
}

export function createLiveEditor({
  container,
  onInput,
  onOpenTemplates,
  onOpenTestText,
  onRunAiAction,
  isAiAvailable = () => true,
  onEditingStateChange
}) {
  let markdown = "";
  let blocks = [];
  // activeEdit: null | { mode: "empty" | "append" | "block", index?: number, el?: HTMLTextAreaElement, tableState?: object, tableRawMode?: boolean, focusCell?: { row: number, col: number } }
  let activeEdit = null;
  let libs = null;
  let renderSeq = 0;
  const svgCache = new Map();

  // Floating Slash Command Menu state
  let slashState = {
    open: false,
    ctx: null,
    items: [],
    selectedIdx: 0,
    ta: null
  };

  const slashMenuEl = document.createElement("div");
  slashMenuEl.id = "slashMenu";
  slashMenuEl.className = "slash-menu";
  slashMenuEl.setAttribute("role", "listbox");
  slashMenuEl.setAttribute("aria-label", "Insert block");
  slashMenuEl.hidden = true;
  document.body.appendChild(slashMenuEl);

  function notifyEditingState() {
    if (!activeEdit) {
      onEditingStateChange?.({ active: false, kind: "none" });
      return;
    }
    const kind = activeEdit.tableState && !activeEdit.tableRawMode ? "table" : "text";
    onEditingStateChange?.({ active: true, kind, mode: activeEdit.mode });
  }

  function getThemeKey() {
    const palette = document.documentElement?.dataset?.palette || "paper";
    const meta = document.querySelector('meta[name="color-scheme"]')?.content;
    const scheme = meta === "dark" ? "dark"
      : meta === "light" ? "light"
        : (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    return `${palette}:${scheme}`;
  }

  function parseBlocks(md) {
    if (!md.trim()) return [];
    if (libs?.marked) {
      const tokens = libs.marked.lexer(md.replace(/^[\u200B-\u200F\uFEFF]/, ""));
      const parsed = buildBlocksFromTokens(tokens);
      if (parsed.length) return parsed;
    }
    return splitFallbackBlocks(md);
  }

  function syncActiveTextMarkdown(nextValue, ta = null) {
    if (!activeEdit) return;
    let cleanValue = nextValue;
    if (ta) {
      const slashCtx = getSlashCommandContext(ta.value, ta.selectionStart, ta.selectionEnd);
      if (slashCtx) {
        cleanValue = stripSlashQuery(nextValue, slashCtx);
      }
    }
    if (activeEdit.mode === "empty") {
      markdown = cleanValue;
    } else if (activeEdit.mode === "block") {
      markdown = replaceBlockRaw(blocks, activeEdit.index, cleanValue);
    } else if (activeEdit.mode === "append") {
      const base = activeEdit.baseMarkdown ?? "";
      markdown = cleanValue.trim() ? (base ? `${base}\n\n${cleanValue}` : cleanValue) : base;
    }
    onInput?.(markdown);
  }

  function applyTextareaTransformation(ta, result) {
    ta.value = result.value;
    ta.focus();
    ta.setSelectionRange(result.selectionStart, result.selectionEnd);
    autoSizeTextarea(ta);
    syncActiveTextMarkdown(ta.value);
    ta.scrollIntoView?.({ block: "nearest" });
  }

  function closeSlashMenu() {
    if (!slashState.open) return;
    slashState.open = false;
    slashState.ctx = null;
    slashState.items = [];
    slashState.selectedIdx = 0;
    slashState.ta = null;
    slashMenuEl.hidden = true;
  }

  function positionSlashMenu(ta, pos) {
    const vv = window.visualViewport;
    const vw = vv ? vv.width : window.innerWidth;
    const vh = vv ? vv.height : window.innerHeight;
    const vvTop = vv ? vv.offsetTop : 0;

    const coords = getCaretCoordinatesApprox(ta, pos);
    const menuWidth = Math.min(312, vw - 24);
    const estHeight = Math.min(368, slashMenuEl.offsetHeight || 340);

    let top = coords.top + 4;
    if (top + estHeight > vvTop + vh - 24) {
      const aboveTop = coords.top - coords.lineHeight - estHeight - 8;
      top = aboveTop >= vvTop + 12 ? aboveTop : Math.max(vvTop + 12, vvTop + vh - estHeight - 16);
    }
    const left = Math.max(12, Math.min(coords.left, vw - menuWidth - 12));
    slashMenuEl.style.width = `${menuWidth}px`;
    slashMenuEl.style.left = `${left}px`;
    slashMenuEl.style.top = `${top}px`;
  }

  function renderSlashMenu() {
    if (!slashState.open) {
      slashMenuEl.hidden = true;
      return;
    }
    if (!slashState.items.length) {
      slashMenuEl.hidden = false;
      slashMenuEl.innerHTML = `
        <div class="slash-menu-list">
          <div class="slash-empty">No matching commands</div>
        </div>
      `;
      if (slashState.ta) {
        positionSlashMenu(slashState.ta, slashState.ctx?.end ?? slashState.ta.selectionStart);
      }
      return;
    }
    const groups = groupSlashCommands(slashState.items);
    let flatIdx = 0;
    const groupsHtml = groups.map((group, gIdx) => {
      const itemsHtml = group.items.map(item => {
        const idx = flatIdx++;
        const selected = idx === slashState.selectedIdx;
        return `
          <button type="button" class="slash-item${selected ? " is-selected" : ""}" role="option" aria-selected="${selected ? "true" : "false"}" data-slash-idx="${idx}">
            <span class="slash-item-icon">${getIconSvg(item.icon)}</span>
            <span class="slash-item-text">
              <span class="slash-item-label">${esc(item.label)}</span>
              <span class="slash-item-desc">${esc(item.desc || "")}</span>
            </span>
            <span class="slash-item-shortcut">${esc(item.hint || "")}</span>
          </button>
        `;
      }).join("");
      return `
        <div class="slash-group${gIdx > 0 ? " has-divider" : ""}" role="group" aria-label="${esc(group.label)}">
          <div class="slash-group-label">${esc(group.label)}</div>
          ${itemsHtml}
        </div>
      `;
    }).join("");

    slashMenuEl.hidden = false;
    slashMenuEl.innerHTML = `
      <div class="slash-menu-list">
        ${groupsHtml}
      </div>
      <div class="slash-menu-foot">
        <span><kbd>↑↓</kbd> navigate</span>
        <span><kbd>Enter</kbd> insert</span>
        <span><kbd>Esc</kbd> close</span>
      </div>
    `;

    slashMenuEl.querySelectorAll(".slash-item").forEach(btn => {
      btn.addEventListener("pointerdown", e => e.preventDefault());
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.slashIdx);
        const item = slashState.items[idx];
        if (item) executeSlashItem(item);
      });
    });

    if (slashState.ta) {
      positionSlashMenu(slashState.ta, slashState.ctx?.end ?? slashState.ta.selectionStart);
    }
    const activeBtn = slashMenuEl.querySelector(".slash-item.is-selected");
    activeBtn?.scrollIntoView?.({ block: "nearest" });
  }

  window.addEventListener("resize", () => {
    if (slashState.open && slashState.ta) {
      positionSlashMenu(slashState.ta, slashState.ctx?.end ?? slashState.ta.selectionStart);
    }
  });
  window.visualViewport?.addEventListener("resize", () => {
    if (slashState.open && slashState.ta) {
      positionSlashMenu(slashState.ta, slashState.ctx?.end ?? slashState.ta.selectionStart);
    }
  });

  function updateSlashMenuForTextarea(ta) {
    const ctx = getSlashCommandContext(ta.value, ta.selectionStart, ta.selectionEnd);
    if (!ctx) {
      closeSlashMenu();
      return;
    }
    const contextKind = activeEdit?.mode === "empty" && isBlockTextEmpty(ta)
      ? "empty"
      : activeEdit?.mode === "append"
        ? "append"
        : "block";
    const matches = filterSlashCommands(ctx.query, {
      context: contextKind,
      recentIds: loadRecentSlashCommands(),
      aiAvailable: isAiAvailable()
    });

    const groupedMatches = groupSlashCommands(matches).flatMap(group => group.items);
    const prevQuery = slashState.ctx?.query;
    const nextSelected = prevQuery !== ctx.query
      ? 0
      : Math.min(slashState.selectedIdx, Math.max(0, groupedMatches.length - 1));

    slashState = {
      open: true,
      ctx,
      items: groupedMatches,
      selectedIdx: nextSelected,
      ta
    };
    renderSlashMenu();
  }

  function insertAndOpenVisualTable(ta = null) {
    closeSlashMenu();
    const defaultMd = serializeMarkdownTable(createDefaultTable(2, 2));

    if (!activeEdit || activeEdit.mode === "empty") {
      const currentVal = (ta?.value ?? markdown).trim();
      if (!currentVal) {
        markdown = `${defaultMd}\n`;
        onInput?.(markdown);
        blocks = parseBlocks(markdown);
        activeEdit = null;
        openBlock(0, { focusCell: { row: -1, col: 0 } });
        return;
      }
      markdown = `${currentVal}\n\n${defaultMd}\n`;
      onInput?.(markdown);
      blocks = parseBlocks(markdown);
      activeEdit = null;
      openBlock(blocks.length - 1, { focusCell: { row: -1, col: 0 } });
      return;
    }

    if (activeEdit.mode === "append") {
      const tailVal = (ta?.value ?? activeEdit.el?.value ?? "").trim();
      const base = activeEdit.baseMarkdown ?? "";
      if (!tailVal) {
        markdown = base ? `${base}\n\n${defaultMd}\n` : `${defaultMd}\n`;
      } else {
        markdown = base ? `${base}\n\n${tailVal}\n\n${defaultMd}\n` : `${tailVal}\n\n${defaultMd}\n`;
      }
      onInput?.(markdown);
      blocks = parseBlocks(markdown);
      activeEdit = null;
      openBlock(blocks.length - 1, { focusCell: { row: -1, col: 0 } });
      return;
    }

    if (activeEdit.mode === "block") {
      const targetIdx = activeEdit.index;
      const curVal = (ta?.value ?? activeEdit.el?.value ?? "").trim();
      if (!curVal) {
        markdown = replaceBlockRaw(blocks, targetIdx, defaultMd);
        onInput?.(markdown);
        blocks = parseBlocks(markdown);
        activeEdit = null;
        openBlock(Math.min(targetIdx, blocks.length - 1), { focusCell: { row: -1, col: 0 } });
        return;
      }
      const existingTablesInBlock = parseBlocks(curVal).filter(b => b.type === "table" || parseMarkdownTable(b.raw)).length;
      const combined = `${curVal}\n\n${defaultMd}`;
      markdown = replaceBlockRaw(blocks, targetIdx, combined);
      onInput?.(markdown);
      blocks = parseBlocks(markdown);
      let seenTables = 0;
      let nextIdx = blocks.length - 1;
      for (let i = targetIdx; i < blocks.length; i++) {
        if (blocks[i].type === "table" || parseMarkdownTable(blocks[i].raw)) {
          if (seenTables === existingTablesInBlock) {
            nextIdx = i;
            break;
          }
          seenTables++;
        }
      }
      activeEdit = null;
      openBlock(nextIdx, { focusCell: { row: -1, col: 0 } });
    }
  }

  function executeSlashItem(item) {
    const ta = slashState.ta || activeEdit?.el;
    const ctx = slashState.ctx;
    if (!ta) return;

    recordRecentSlashCommand(item.id);

    // Strip the `/query` text first
    let nextVal = ta.value;
    let cursorPos = ta.selectionStart;
    if (ctx) {
      nextVal = stripSlashQuery(ta.value, ctx);
      cursorPos = ctx.start;
    }
    ta.value = nextVal;
    ta.setSelectionRange(cursorPos, cursorPos);
    closeSlashMenu();

    if (item.kind === "dialog" && item.id === "templates") {
      syncActiveTextMarkdown(ta.value);
      onOpenTemplates?.();
      return;
    }

    if (item.kind === "ai") {
      syncActiveTextMarkdown(ta.value);
      onRunAiAction?.(item.aiAction);
      return;
    }

    if (item.id === "table") {
      insertAndOpenVisualTable(ta);
      return;
    }

    if (["h1", "h2", "h3", "bullet", "task", "numbered", "quote"].includes(item.id)) {
      const res = toggleLinePrefix(ta.value, cursorPos, cursorPos, item.id);
      applyTextareaTransformation(ta, res);
      return;
    }

    const snippet = getSlashInsertionSnippet(item.id);
    if (!snippet) return;

    if (snippet.isBlock) {
      const val = ta.value;
      const lineStart = val.lastIndexOf("\n", Math.max(0, cursorPos - 1)) + 1;
      const prefix = val.slice(0, lineStart).trim() && lineStart === cursorPos ? "\n\n" : "";
      ta.setRangeText(`${prefix}${snippet.text}`, cursorPos, cursorPos, "end");
      autoSizeTextarea(ta);
      syncActiveTextMarkdown(ta.value);
      commit();
      return;
    }

    if (item.id === "divider") {
      const val = ta.value;
      const needsLead = cursorPos > 0 && val[cursorPos - 1] !== "\n";
      const insertText = `${needsLead ? "\n\n" : ""}---\n\n`;
      ta.setRangeText(insertText, cursorPos, cursorPos, "end");
      ta.focus();
      autoSizeTextarea(ta);
      syncActiveTextMarkdown(ta.value);
      return;
    }

    if (item.id === "code") {
      const val = ta.value;
      const lineStart = val.lastIndexOf("\n", Math.max(0, cursorPos - 1)) + 1;
      const prefix = val.slice(0, lineStart).trim() && lineStart === cursorPos ? "\n" : "";
      const insertText = `${prefix}${snippet.text}`;
      ta.setRangeText(insertText, cursorPos, cursorPos, "end");
      const innerPos = cursorPos + prefix.length + snippet.caretOffset;
      ta.setSelectionRange(innerPos, innerPos);
      ta.focus();
      autoSizeTextarea(ta);
      syncActiveTextMarkdown(ta.value);
      return;
    }

    // Inline snippets (e.g. Today's date)
    ta.setRangeText(snippet.text, cursorPos, cursorPos, "end");
    ta.focus();
    autoSizeTextarea(ta);
    syncActiveTextMarkdown(ta.value);
  }

  function applySyntaxFormatting(textarea, actionSource) {
    closeSlashMenu();
    const d = actionSource.dataset || actionSource;
    const s = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;

    if (d.prefix) {
      const res = toggleLinePrefix(val, s, end, d.prefix);
      applyTextareaTransformation(textarea, res);
      return;
    }

    if (d.indent) {
      const res = indentLines(val, s, end, Number(d.indent));
      applyTextareaTransformation(textarea, res);
      return;
    }

    if (d.slashTrigger) {
      const lineStart = val.lastIndexOf("\n", Math.max(0, s - 1)) + 1;
      const before = val.slice(lineStart, s);
      if (before.trim() === "" || /^([ \t]*(?:[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+[.)][ \t]+))$/.test(before)) {
        textarea.setRangeText("/", s, end, "end");
      } else {
        textarea.setRangeText("\n/", s, end, "end");
      }
      textarea.focus();
      autoSizeTextarea(textarea);
      syncActiveTextMarkdown(textarea.value);
      updateSlashMenuForTextarea(textarea);
      return;
    }

    if (d.actionInsert === "table") {
      insertAndOpenVisualTable(textarea);
      return;
    }

    if (d.wrap) {
      const w = d.wrap;
      const sel = val.slice(s, end) || "text";
      textarea.setRangeText(`${w}${sel}${w}`, s, end, "select");
    } else if (d.line) {
      const ls = val.lastIndexOf("\n", s - 1) + 1;
      textarea.setRangeText(d.ins, ls, ls, "end");
    } else if (d.block) {
      const insert = d.block.replace(/^\n+|\n+$/g, "");
      const prefix = val.trim() ? "\n\n" : "";
      textarea.setRangeText(`${prefix}${insert}`, s, end, "end");
    }
    textarea.focus();
    autoSizeTextarea(textarea);
    syncActiveTextMarkdown(textarea.value);
  }

  function buildBlockTextarea(initialValue, placeholder = 'Write Markdown, or type "/" to insert…') {
    const ta = document.createElement("textarea");
    ta.id = "note";
    ta.className = "block-textarea";
    ta.setAttribute("aria-label", "Note editor");
    ta.spellcheck = false;
    ta.placeholder = placeholder;
    ta.value = initialValue;

    ta.addEventListener("input", () => {
      autoSizeTextarea(ta);
      syncActiveTextMarkdown(ta.value, ta);
      updateSlashMenuForTextarea(ta);
    });

    ta.addEventListener("click", () => {
      updateSlashMenuForTextarea(ta);
    });

    ta.addEventListener("keydown", e => {
      const composing = e.isComposing || e.keyCode === 229;

      // Handle Slash Command Menu navigation first when open
      if (slashState.open) {
        if (e.key === "ArrowDown" && slashState.items.length) {
          e.preventDefault();
          slashState.selectedIdx = (slashState.selectedIdx + 1) % slashState.items.length;
          renderSlashMenu();
          return;
        }
        if (e.key === "ArrowUp" && slashState.items.length) {
          e.preventDefault();
          slashState.selectedIdx = (slashState.selectedIdx - 1 + slashState.items.length) % slashState.items.length;
          renderSlashMenu();
          return;
        }
        if (e.key === "Enter" && slashState.items.length && !composing && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          const chosen = slashState.items[slashState.selectedIdx];
          if (chosen) executeSlashItem(chosen);
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          closeSlashMenu();
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === "b" || key === "i") {
          e.preventDefault();
          const sel = key === "b" ? '[data-wrap="**"]' : '[data-wrap="*"]';
          const btn = document.getElementById("toolbar")?.querySelector(sel);
          if (btn) applySyntaxFormatting(ta, btn);
          return;
        }
        if (key === "enter") {
          e.preventDefault();
          commit();
          return;
        }
      }

      // Tab / Shift+Tab: indent or outdent lines cleanly (Tana / Craft / AppFlowy feel)
      if (e.key === "Tab" && !composing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const res = indentLines(ta.value, ta.selectionStart, ta.selectionEnd, e.shiftKey ? -2 : 2);
        applyTextareaTransformation(ta, res);
        return;
      }

      // Smart Enter for lists & checklists (IME-safe)
      if (e.key === "Enter" && !composing && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const res = handleListEnter(ta.value, ta.selectionStart, ta.selectionEnd);
        if (res.handled) {
          e.preventDefault();
          applyTextareaTransformation(ta, res);
          return;
        }
      }

      // Smart Backspace on empty list markers (`  - [ ] |` -> single-tap outdent / clear)
      if (e.key === "Backspace" && !composing && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const res = handleListBackspace(ta.value, ta.selectionStart, ta.selectionEnd);
        if (res.handled) {
          e.preventDefault();
          applyTextareaTransformation(ta, res);
          return;
        }
      }

      if (e.key === "Escape") {
        e.preventDefault();
        closeSlashMenu();
        commit();
      }
    });

    return ta;
  }

  function buildVisualTableEditor(blockIdx) {
    const shell = document.createElement("div");
    shell.className = "table-editor-shell";

    const syncTableMarkdown = () => {
      const mdTable = serializeMarkdownTable(activeEdit.tableState);
      markdown = replaceBlockRaw(blocks, blockIdx, mdTable);
      onInput?.(markdown);
    };

    const focusTableCell = (row, col) => {
      const target = shell.querySelector(`.tbl-cell[data-row="${row}"][data-col="${col}"]`);
      if (target) {
        target.focus();
        const len = target.value.length;
        target.setSelectionRange?.(len, len);
      }
    };

    const rebuildGrid = nextFocusCell => {
      const t = activeEdit.tableState;
      const cols = t.headers.length;
      const rows = t.rows.length;

      shell.innerHTML = "";

      const bar = document.createElement("div");
      bar.className = "tbl-editor-bar";
      bar.innerHTML = `
        <span class="tbl-editor-meta tabular">Table · ${cols} × ${rows + 1}</span>
        <div class="tbl-editor-actions">
          <button type="button" class="ghost sm tbl-raw-toggle" title="Switch to raw Markdown table">
            <span class="btn-icon">${getIconSvg("code")}</span><span>Markdown</span>
          </button>
          <button type="button" class="sm block-done-btn tbl-done-btn">
            <span class="btn-icon">${getIconSvg("check")}</span><span>Done</span>
          </button>
        </div>
      `;

      bar.querySelector(".tbl-raw-toggle").onclick = () => {
        const beforeH = shell.closest(".note-block")?.getBoundingClientRect().height || 0;
        syncTableMarkdown();
        blocks = parseBlocks(markdown);
        activeEdit.tableRawMode = true;
        render().then(() => {
          animateHeightDelta(container.querySelector(`.note-block[data-block-idx="${blockIdx}"]`), beforeH);
        });
      };

      bar.querySelector(".tbl-done-btn").onclick = () => commit();

      const scrollWrap = document.createElement("div");
      scrollWrap.className = "table-scroll tbl-editor-scroll";
      scrollWrap.tabIndex = 0;
      scrollWrap.setAttribute("role", "region");
      scrollWrap.setAttribute("aria-label", "Interactive table editor");

      const tableEl = document.createElement("table");
      tableEl.className = "tbl-editor-grid";

      const thead = document.createElement("thead");
      const headTr = document.createElement("tr");

      const gutterTh = document.createElement("th");
      gutterTh.className = "tbl-gutter-col";
      gutterTh.setAttribute("aria-label", "Row controls");
      headTr.appendChild(gutterTh);

      t.headers.forEach((hVal, c) => {
        const th = document.createElement("th");
        th.className = "tbl-head-cell";
        const colCh = computeColWidthCh(t.headers, t.rows, c);
        th.style.setProperty("--col-w", `${colCh}ch`);
        const align = t.alignments[c] || "none";
        const alignIcon = align === "center" ? "alignCenter" : align === "right" ? "alignRight" : "alignLeft";

        const wrap = document.createElement("div");
        wrap.className = "tbl-col-head-wrap";

        const input = document.createElement("textarea");
        input.rows = 1;
        input.className = "tbl-cell tbl-head-input";
        input.value = hVal;
        input.placeholder = `Column ${c + 1}`;
        input.setAttribute("aria-label", `Column ${c + 1} header`);
        input.setAttribute("enterkeyhint", "next");
        input.dataset.row = "-1";
        input.dataset.col = String(c);
        if (align !== "none") input.style.textAlign = align;

        const tools = document.createElement("div");
        tools.className = "tbl-col-tools";

        const alignBtn = document.createElement("button");
        alignBtn.type = "button";
        alignBtn.className = `ghost sm icon-btn tbl-mini-btn${align !== "none" ? " is-active" : ""}`;
        alignBtn.title = `Column alignment (${align})`;
        alignBtn.setAttribute("aria-label", `Cycle column ${c + 1} alignment`);
        alignBtn.innerHTML = `<span class="btn-icon">${getIconSvg(alignIcon)}</span>`;
        alignBtn.onclick = () => {
          activeEdit.tableState = cycleTableColumnAlignment(activeEdit.tableState, c);
          syncTableMarkdown();
          rebuildGrid({ row: -1, col: c });
        };
        tools.appendChild(alignBtn);

        if (t.headers.length > 1) {
          const delColBtn = document.createElement("button");
          delColBtn.type = "button";
          delColBtn.className = "ghost sm icon-btn tbl-mini-btn danger-ghost";
          delColBtn.title = `Delete column ${c + 1}`;
          delColBtn.setAttribute("aria-label", `Delete column ${c + 1}`);
          delColBtn.innerHTML = `<span class="btn-icon">${getIconSvg("x")}</span>`;
          delColBtn.onclick = () => {
            activeEdit.tableState = deleteTableColumn(activeEdit.tableState, c);
            syncTableMarkdown();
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
        delRowBtn.title = `Delete row ${r + 1}`;
        delRowBtn.setAttribute("aria-label", `Delete row ${r + 1}`);
        delRowBtn.innerHTML = `<span class="btn-icon">${getIconSvg("x")}</span>`;
        delRowBtn.onclick = () => {
          activeEdit.tableState = deleteTableRow(activeEdit.tableState, r);
          syncTableMarkdown();
          const nextRow = activeEdit.tableState.rows.length
            ? Math.min(r, activeEdit.tableState.rows.length - 1)
            : -1;
          rebuildGrid({ row: nextRow, col: 0 });
        };
        gutterTd.appendChild(delRowBtn);
        tr.appendChild(gutterTd);

        rowVals.forEach((cellVal, c) => {
          const td = document.createElement("td");
          td.className = "tbl-body-cell";
          const colCh = computeColWidthCh(t.headers, t.rows, c);
          td.style.setProperty("--col-w", `${colCh}ch`);
          const align = t.alignments[c] || "none";
          const input = document.createElement("textarea");
          input.rows = 1;
          input.className = "tbl-cell tbl-body-input";
          input.value = cellVal;
          input.placeholder = "…";
          input.setAttribute("aria-label", `${t.headers[c] || `Column ${c + 1}`}, row ${r + 1}`);
          input.setAttribute("enterkeyhint", "next");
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

      // Handle live input & keyboard cell traversal cleanly
      scrollWrap.addEventListener("input", e => {
        const inp = e.target;
        if (!(inp instanceof HTMLTextAreaElement) || !inp.classList.contains("tbl-cell")) return;
        const cleanVal = inp.value.replace(/\r?\n/g, " ");
        if (cleanVal !== inp.value) inp.value = cleanVal;
        autoSizeTableCell(inp);
        const r = Number(inp.dataset.row);
        const c = Number(inp.dataset.col);
        activeEdit.tableState = updateTableCell(activeEdit.tableState, r, c, cleanVal);
        syncTableMarkdown();
      });

      scrollWrap.addEventListener("keydown", e => {
        const inp = e.target;
        if (!(inp instanceof HTMLTextAreaElement) || !inp.classList.contains("tbl-cell")) return;
        const composing = e.isComposing || e.keyCode === 229;
        if (composing) return;

        const r = Number(inp.dataset.row);
        const c = Number(inp.dataset.col);
        const numCols = activeEdit.tableState.headers.length;
        const numRows = activeEdit.tableState.rows.length;

        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          commit();
          return;
        }

        if (e.key === "Escape") {
          e.preventDefault();
          commit();
          return;
        }

        if (e.key === "Tab") {
          e.preventDefault();
          if (!e.shiftKey) {
            if (c + 1 < numCols) {
              focusTableCell(r, c + 1);
            } else if (r + 1 < numRows) {
              focusTableCell(r + 1, 0);
            } else {
              activeEdit.tableState = addTableRow(activeEdit.tableState);
              syncTableMarkdown();
              rebuildGrid({ row: activeEdit.tableState.rows.length - 1, col: 0 });
              animateRowEnter(shell.querySelector("tbody tr:last-child"));
            }
          } else {
            if (c > 0) {
              focusTableCell(r, c - 1);
            } else if (r > -1) {
              focusTableCell(r - 1, numCols - 1);
            }
          }
          return;
        }

        if (e.key === "Enter") {
          e.preventDefault();
          if (r + 1 < numRows) {
            focusTableCell(r + 1, c);
          } else {
            activeEdit.tableState = addTableRow(activeEdit.tableState);
            syncTableMarkdown();
            rebuildGrid({ row: activeEdit.tableState.rows.length - 1, col: c });
            animateRowEnter(shell.querySelector("tbody tr:last-child"));
          }
          return;
        }

        if (e.key === "ArrowDown" && !e.altKey) {
          if (r + 1 < numRows && inp.selectionEnd === inp.value.length) {
            e.preventDefault();
            focusTableCell(r + 1, c);
          }
        } else if (e.key === "ArrowUp" && !e.altKey) {
          if (r > -1 && inp.selectionStart === 0) {
            e.preventDefault();
            focusTableCell(r - 1, c);
          }
        }
      });

      const foot = document.createElement("div");
      foot.className = "tbl-editor-foot";
      foot.innerHTML = `
        <button type="button" class="ghost sm tbl-foot-add-row">
          <span class="btn-icon">${getIconSvg("plus")}</span><span>Add row</span>
        </button>
        <button type="button" class="ghost sm tbl-foot-add-col">
          <span class="btn-icon">${getIconSvg("plus")}</span><span>Add column</span>
        </button>
      `;
      foot.querySelector(".tbl-foot-add-row").onclick = () => {
        activeEdit.tableState = addTableRow(activeEdit.tableState);
        syncTableMarkdown();
        rebuildGrid({ row: activeEdit.tableState.rows.length - 1, col: 0 });
        animateRowEnter(shell.querySelector("tbody tr:last-child"));
      };
      foot.querySelector(".tbl-foot-add-col").onclick = () => {
        activeEdit.tableState = addTableColumn(activeEdit.tableState);
        syncTableMarkdown();
        rebuildGrid({ row: -1, col: activeEdit.tableState.headers.length - 1 });
      };

      shell.append(bar, scrollWrap, foot);
      requestAnimationFrame(() => {
        shell.querySelectorAll(".tbl-cell").forEach(autoSizeTableCell);
        if (nextFocusCell) focusTableCell(nextFocusCell.row, nextFocusCell.col);
      });
    };

    rebuildGrid(activeEdit.focusCell || null);
    activeEdit.focusCell = null;
    return shell;
  }

  async function renderMermaidInside(blockEl, def, index) {
    const themeKey = getThemeKey();
    const cacheKey = `${themeKey}:${def}`;
    let sanitizedSvg = svgCache.get(cacheKey);

    if (!sanitizedSvg) {
      sanitizedSvg = await renderMermaidSvgSafe(`desk-${index}`, def);
      svgCache.set(cacheKey, sanitizedSvg);
    }

    const wrap = document.createElement("div");
    wrap.className = "mmd-wrap";
    wrap.innerHTML = sanitizedSvg;

    const dl = document.createElement("button");
    dl.type = "button";
    dl.className = "ghost sm mmd-dl";
    dl.textContent = "Download SVG";
    dl.addEventListener("click", e => {
      e.stopPropagation();
      exportStandaloneMermaidSvg(def, `diagram-${index + 1}.svg`).catch(() => {});
    });
    wrap.appendChild(dl);
    return wrap;
  }

  function wireInteractiveCheckboxes(blockEl, blockIdx) {
    const boxes = [...blockEl.querySelectorAll('input[type="checkbox"]')];
    boxes.forEach((cb, cbIdx) => {
      cb.disabled = false;
      const li = cb.closest("li");
      if (li) {
        li.classList.add("task-list-item");
        li.classList.toggle("is-checked", cb.checked);
        li.closest("ul")?.classList.add("contains-task-list");
      }
      const labelTxt = li ? li.textContent.trim().slice(0, 60) : `Task ${cbIdx + 1}`;
      cb.setAttribute("aria-label", `Toggle task: ${labelTxt}`);
      cb.addEventListener("pointerdown", e => e.stopPropagation());
      cb.addEventListener("click", e => e.stopPropagation());
      cb.addEventListener("change", () => {
        const nextBlockRaw = toggleTaskCheckboxInMarkdown(blocks[blockIdx].raw, cbIdx, cb.checked);
        markdown = blocks.map((b, i) => (i === blockIdx ? nextBlockRaw : b.raw)).join("");
        blocks = parseBlocks(markdown);
        onInput?.(markdown);
        render().then(() => {
          const targetCb = container
            .querySelector(`.note-block[data-block-idx="${blockIdx}"]`)
            ?.querySelectorAll('input[type="checkbox"]')?.[cbIdx];
          animateCheckboxPulse(targetCb);
        });
      });
    });
  }

  async function renderRenderedBlockContent(blockEl, block, idx) {
    if (block.type === "code" && block.lang === "mermaid") {
      const def = block.token?.text?.trim() || block.raw.replace(/^```mermaid\s*|\s*```$/g, "").trim();
      try {
        const wrap = await renderMermaidInside(blockEl, def, idx);
        const placeholder = blockEl.querySelector(".mmd-wrap");
        if (placeholder) placeholder.replaceWith(wrap);
        else blockEl.prepend(wrap);
      } catch (err) {
        const errHtml = `<pre><code>${esc(def)}</code></pre><div class="mmd-err">Check diagram syntax: ${esc(getShortMermaidError(err))}</div>`;
        const placeholder = blockEl.querySelector(".mmd-wrap");
        if (placeholder) placeholder.outerHTML = errHtml;
        else blockEl.insertAdjacentHTML("afterbegin", errHtml);
      }
      return;
    }

    if (libs?.marked && libs?.DOMPurify && block.token) {
      const parsedHtml = libs.marked.parse(preprocessRichMarkdown(block.raw));
      blockEl.innerHTML = libs.DOMPurify.sanitize(parsedHtml, RICH_SANITIZE_OPTIONS);
      wrapTablesInScrollRegions(blockEl);
      wireInteractiveCheckboxes(blockEl, idx);
    } else {
      const parsedTable = parseMarkdownTable(block.raw);
      if (parsedTable) {
        blockEl.innerHTML = renderFallbackTableHtml(parsedTable);
        wrapTablesInScrollRegions(blockEl);
      } else {
        blockEl.innerHTML = `<p>${esc(block.raw.trim()).replace(/\n/g, "<br>")}</p>`;
      }
    }
  }

  async function render() {
    const seq = ++renderSeq;
    closeSlashMenu();
    blocks = parseBlocks(markdown);

    if (!markdown.trim() && activeEdit?.mode !== "append") {
      if (seq !== renderSeq) return;
      container.innerHTML = "";
      const emptyShell = document.createElement("div");
      emptyShell.className = "note-empty-shell";

      const ta = buildBlockTextarea("", 'Write in Markdown or type "/" to insert');
      ta.classList.add("note-empty-ta");
      activeEdit = { mode: "empty", el: ta };

      const quickBar = document.createElement("div");
      quickBar.className = "empty-quickbar";
      quickBar.innerHTML = `
        <span class="muted">Start with</span>
        <button type="button" class="ghost sm empty-tpl-btn">Templates</button>
        <button type="button" class="ghost sm empty-tt-btn">Sample notes</button>
        <button type="button" class="ghost sm empty-tbl-btn"><span class="btn-icon">${getIconSvg("table")}</span>Insert table</button>
      `;
      quickBar.querySelector(".empty-tpl-btn").onclick = () => onOpenTemplates?.();
      quickBar.querySelector(".empty-tt-btn").onclick = e => onOpenTestText?.(e.currentTarget);
      quickBar.querySelector(".empty-tbl-btn").onclick = () => insertAndOpenVisualTable(ta);

      emptyShell.append(ta, quickBar);
      container.appendChild(emptyShell);
      notifyEditingState();
      requestAnimationFrame(() => autoSizeTextarea(ta));
      return;
    }

    const frag = document.createDocumentFragment();
    const pendingMermaid = [];

    blocks.forEach((block, idx) => {
      if (activeEdit?.mode === "block" && activeEdit.index === idx) {
        const editorWrap = document.createElement("div");
        const isVisualTable = Boolean(activeEdit.tableState && !activeEdit.tableRawMode);
        editorWrap.className = `note-block is-editing${isVisualTable ? " is-table-editing" : ""}`;
        editorWrap.dataset.blockIdx = String(idx);

        if (isVisualTable) {
          activeEdit.el = null;
          editorWrap.appendChild(buildVisualTableEditor(idx));
          frag.appendChild(editorWrap);
          return;
        }

        const ta = buildBlockTextarea(block.raw.replace(/\n+$/, ""));
        activeEdit.el = ta;
        const hint = document.createElement("div");
        hint.className = "block-edit-hint";
        const switchToTableBtn = activeEdit.tableState
          ? `<button type="button" class="ghost sm tbl-visual-toggle"><span class="btn-icon">${getIconSvg("table")}</span>Visual Table</button>`
          : "";
        hint.innerHTML = `
          <span>Type <code>/</code> to insert · <code>Tab</code> indent</span>
          <div class="block-hint-actions">
            ${switchToTableBtn}
            <button type="button" class="ghost sm block-done-btn"><span class="btn-icon">${getIconSvg("check")}</span>Done</button>
          </div>
        `;
        hint.querySelector(".block-done-btn").onclick = () => commit();
        hint.querySelector(".tbl-visual-toggle")?.addEventListener("click", () => {
          const parsed = parseMarkdownTable(ta.value);
          if (parsed) {
            const beforeH = editorWrap.getBoundingClientRect().height || 0;
            activeEdit.tableState = parsed;
            activeEdit.tableRawMode = false;
            render().then(() => {
              animateHeightDelta(container.querySelector(`.note-block[data-block-idx="${idx}"]`), beforeH);
            });
          }
        });
        editorWrap.append(ta, hint);
        frag.appendChild(editorWrap);
        return;
      }

      const el = document.createElement("div");
      el.className = "note-block";
      el.dataset.blockIdx = String(idx);

      if (block.type === "code" && block.lang === "mermaid") {
        el.innerHTML = `<div class="mmd-wrap muted">Rendering diagram…</div>`;
        pendingMermaid.push({ el, block, idx });
      } else if (libs?.marked && libs?.DOMPurify && block.token) {
        el.innerHTML = libs.DOMPurify.sanitize(libs.marked.parse(preprocessRichMarkdown(block.raw)), RICH_SANITIZE_OPTIONS);
        wrapTablesInScrollRegions(el);
        wireInteractiveCheckboxes(el, idx);
      } else {
        const parsedTable = parseMarkdownTable(block.raw);
        if (parsedTable) {
          el.innerHTML = renderFallbackTableHtml(parsedTable);
          wrapTablesInScrollRegions(el);
        } else {
          el.innerHTML = `<p>${esc(block.raw.trim()).replace(/\n/g, "<br>")}</p>`;
        }
      }

      const editTrigger = document.createElement("button");
      editTrigger.type = "button";
      editTrigger.className = "ghost sm block-edit-trigger";
      editTrigger.setAttribute("aria-label", `Edit block ${idx + 1}`);
      editTrigger.innerHTML = `<span class="btn-icon">${getIconSvg("edit")}</span><span>Edit</span>`;
      editTrigger.addEventListener("click", e => {
        e.stopPropagation();
        openBlock(idx);
      });
      el.appendChild(editTrigger);

      frag.appendChild(el);
    });

    if (activeEdit?.mode === "append") {
      const editorWrap = document.createElement("div");
      editorWrap.className = "note-block is-editing";
      const ta = buildBlockTextarea("", 'Continue writing, or type "/" for lists & tables…');
      activeEdit.el = ta;
      const hint = document.createElement("div");
      hint.className = "block-edit-hint";
      hint.innerHTML = `<span>Type <code>/</code> to insert · <code>Tab</code> indent</span><button type="button" class="ghost sm block-done-btn"><span class="btn-icon">${getIconSvg("check")}</span>Done</button>`;
      hint.querySelector(".block-done-btn").onclick = () => commit();
      editorWrap.append(ta, hint);
      frag.appendChild(editorWrap);
    } else {
      const tail = document.createElement("button");
      tail.type = "button";
      tail.className = "note-tail-add";
      tail.innerHTML = `<span class="btn-icon">${getIconSvg("plus")}</span><span>Continue writing or type "/" to insert…</span>`;
      tail.onclick = () => openAppend();
      frag.appendChild(tail);
    }

    if (seq !== renderSeq) return;
    container.innerHTML = "";
    container.appendChild(frag);
    notifyEditingState();

    if (activeEdit?.el) {
      autoSizeTextarea(activeEdit.el);
      activeEdit.el.focus();
      const len = activeEdit.el.value.length;
      if (activeEdit.mode !== "empty") {
        activeEdit.el.setSelectionRange(len, len);
      }
    }

    for (const item of pendingMermaid) {
      await renderRenderedBlockContent(item.el, item.block, item.idx);
      if (seq !== renderSeq) return;
    }
  }

  function openBlock(idx, { focusCell = null } = {}) {
    if (activeEdit && activeEdit.mode === "block" && activeEdit.index === idx) return;
    const prevBlockEl = container.querySelector(`.note-block[data-block-idx="${idx}"]`);
    const beforeH = prevBlockEl?.getBoundingClientRect().height || 0;
    commit({ silentRender: true });
    blocks = parseBlocks(markdown);
    if (idx < 0 || idx >= blocks.length) return;
    const block = blocks[idx];
    const parsedTable = parseMarkdownTable(block.raw);
    activeEdit = {
      mode: "block",
      index: idx,
      el: null,
      tableState: parsedTable || null,
      tableRawMode: false,
      focusCell
    };
    render().then(() => {
      if (parsedTable) {
        animateHeightDelta(container.querySelector(`.note-block[data-block-idx="${idx}"]`), beforeH);
      }
    });
  }

  function openAppend() {
    commit({ silentRender: true });
    activeEdit = { mode: "append", el: null, baseMarkdown: markdown.replace(/\s+$/, "") };
    render();
  }

  function commit({ silentRender = false } = {}) {
    closeSlashMenu();
    if (!activeEdit) return;
    const prevMode = activeEdit.mode;
    const prevIdx = activeEdit.index;
    const wasTable = Boolean(prevMode === "block" && activeEdit.tableState);
    const beforeH = (!silentRender && wasTable)
      ? (container.querySelector(`.note-block[data-block-idx="${prevIdx}"]`)?.getBoundingClientRect().height || 0)
      : 0;
    if (prevMode === "block" && activeEdit.tableState && !activeEdit.tableRawMode) {
      const mdTable = serializeMarkdownTable(activeEdit.tableState);
      markdown = replaceBlockRaw(blocks, activeEdit.index, mdTable);
    } else {
      const val = activeEdit.el?.value ?? "";
      if (prevMode === "empty") {
        markdown = val;
      } else if (prevMode === "block") {
        markdown = replaceBlockRaw(blocks, activeEdit.index, val);
      } else if (prevMode === "append") {
        const base = activeEdit.baseMarkdown ?? "";
        markdown = val.trim() ? (base ? `${base}\n\n${val}` : val) : base;
      }
    }
    activeEdit = null;
    blocks = parseBlocks(markdown);
    notifyEditingState();
    if (!silentRender) {
      render().then(() => {
        if (wasTable && beforeH) {
          animateHeightDelta(container.querySelector(`.note-block[data-block-idx="${prevIdx}"]`), beforeH);
        }
      });
    }
  }

  // Handle clicking rendered blocks to edit in-place, preserving text selection & interactive controls
  container.addEventListener("click", e => {
    const target = e.target instanceof Element ? e.target : e.target?.parentElement;
    if (!target || !target.isConnected) return;
    if (target.closest(".block-done-btn") || target.closest(".block-edit-trigger")) return;
    if (window.getSelection?.()?.toString().trim()) return;

    const clickedBlock = target.closest(".note-block[data-block-idx]");
    if (clickedBlock) {
      const idx = Number(clickedBlock.dataset.blockIdx);
      if (activeEdit?.mode === "block" && activeEdit.index === idx) return;
      if (target.closest("a, button, input, label")) return;
      openBlock(idx);
    } else if (
      activeEdit &&
      activeEdit.mode !== "empty" &&
      !target.closest(".is-editing, .note-tail-add, .empty-quickbar")
    ) {
      commit();
    }
  });

  document.addEventListener("pointerdown", e => {
    if (!activeEdit || activeEdit.mode === "empty") return;
    const target = e.target instanceof Element ? e.target : e.target?.parentElement;
    if (!target || !target.isConnected) return;
    if (container.contains(target)) return;
    if (target.closest("#toolbar, #mobileQuickBar, #slashMenu, #selectionToolbox, #pretty")) return;
    commit();
  });

  // Preload marked / DOMPurify / mermaid and re-render cleanly once available
  getPreviewLibs().then(loaded => {
    libs = loaded;
    if (markdown.trim() && !activeEdit) {
      render();
    }
  }).catch(() => {});

  return {
    getValue() {
      return markdown;
    },
    setValue(nextMd, { focusEmpty = false } = {}) {
      closeSlashMenu();
      activeEdit = null;
      markdown = nextMd || "";
      render().then(() => {
        if (focusEmpty && !markdown.trim()) {
          activeEdit?.el?.focus();
        }
      });
    },
    focus() {
      if (activeEdit?.el) {
        activeEdit.el.focus();
      } else if (blocks.length > 0) {
        openBlock(0);
      } else {
        container.querySelector("textarea")?.focus();
      }
    },
    commit() {
      commit();
    },
    refreshTheme() {
      svgCache.clear();
      if (!activeEdit && markdown.trim()) {
        render();
      }
    },
    getBlockRangeInfo(blockIdx) {
      if (blockIdx < 0 || blockIdx >= blocks.length) return null;
      let start = 0;
      for (let i = 0; i < blockIdx; i++) start += blocks[i].raw.length;
      const raw = blocks[blockIdx].raw;
      return { start, end: start + raw.length, raw };
    },
    getTextareaSelectionInfo() {
      if (!activeEdit?.el) return null;
      const ta = activeEdit.el;
      const start = ta.selectionStart ?? 0;
      const end = ta.selectionEnd ?? 0;
      if (end <= start) return null;
      const text = ta.value.slice(start, end);
      let blockStart = 0;
      if (activeEdit.mode === "block") {
        for (let i = 0; i < activeEdit.index && i < blocks.length; i++) {
          blockStart += blocks[i].raw.length;
        }
      } else if (activeEdit.mode === "append") {
        const base = activeEdit.baseMarkdown ?? "";
        blockStart = base ? base.length + 2 : 0;
      }
      return {
        start,
        end,
        text,
        blockStart,
        blockRaw: ta.value,
        absStart: blockStart + start,
        absEnd: blockStart + end,
        contextBefore: ta.value.slice(Math.max(0, start - 40), start),
        contextAfter: ta.value.slice(end, Math.min(ta.value.length, end + 40))
      };
    },
    applyToolbar(btn) {
      const d = btn?.dataset || {};
      if (d.doneEditing) {
        commit();
        return;
      }
      if (d.actionInsert === "table") {
        if (activeEdit?.tableState && !activeEdit.tableRawMode) {
          activeEdit.tableState = addTableRow(activeEdit.tableState);
          markdown = replaceBlockRaw(blocks, activeEdit.index, serializeMarkdownTable(activeEdit.tableState));
          onInput?.(markdown);
          render();
          return;
        }
        insertAndOpenVisualTable(activeEdit?.el || container.querySelector("textarea"));
        return;
      }

      if (activeEdit?.el) {
        applySyntaxFormatting(activeEdit.el, btn);
        if (d.block) {
          commit();
        }
        return;
      }
      if (!markdown.trim()) {
        const ta = container.querySelector("textarea");
        if (ta) {
          applySyntaxFormatting(ta, btn);
          if (d.block) commit();
          return;
        }
      }
      if (d.block) {
        const blockText = d.block.replace(/^\n+|\n+$/g, "");
        const base = markdown.replace(/\s+$/, "");
        markdown = base ? `${base}\n\n${blockText}\n` : `${blockText}\n`;
        onInput?.(markdown);
        render();
        return;
      }
      openAppend();
      requestAnimationFrame(() => {
        if (activeEdit?.el) applySyntaxFormatting(activeEdit.el, btn);
      });
    }
  };
}
