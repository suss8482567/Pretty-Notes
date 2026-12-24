/**
 * Pure editing helpers for Markdown lists, checklists, indentation, slash triggers,
 * and GFM tables. Zero DOM dependencies so every transformation is unit-tested directly.
 */

const RE_TASK_LINE = /^([ \t]*)([-*+])[ \t]+\[([ xX])\](?:[ \t]+(.*))?$/;
const RE_BULLET_LINE = /^([ \t]*)([-*+])[ \t]+(.*)$/;
const RE_ORDERED_LINE = /^([ \t]*)(\d+)([.)])[ \t]+(.*)$/;

const RE_MARKER_PREFIX = /^([ \t]*)(?:([-*+])[ \t]+\[([ xX])\][ \t]*|([-*+])[ \t]+|(\d+)([.)])[ \t]+|(#{1,6})[ \t]+|>[ \t]?)/;

function splitTableCells(line) {
  const raw = (line || "").trim();
  if (!raw.includes("|")) return null;
  const cells = [];
  let cur = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "\\" && i + 1 < raw.length && raw[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (ch === "|") {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  if (raw.startsWith("|")) cells.shift();
  if (raw.endsWith("|") && cells.length > 0) cells.pop();
  return cells.map(c => c.trim());
}

function parseAlignmentCell(cell) {
  const t = (cell || "").trim();
  if (!/^:?-{1,}:?$/.test(t)) return null;
  const left = t.startsWith(":");
  const right = t.endsWith(":");
  if (left && right) return "center";
  if (left) return "left";
  if (right) return "right";
  return "none";
}

function formatAlignmentCell(align) {
  if (align === "left") return ":---";
  if (align === "center") return ":---:";
  if (align === "right") return "---:";
  return "---";
}

function escapeTableCell(val) {
  return String(val ?? "")
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

export function isMarkdownTableBlock(raw) {
  const lines = (raw || "").trim().split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return false;
  const header = splitTableCells(lines[0]);
  const divider = splitTableCells(lines[1]);
  if (!header || !divider || header.length === 0 || header.length !== divider.length) return false;
  return divider.every(c => parseAlignmentCell(c) !== null);
}

export function parseMarkdownTable(raw) {
  const lines = (raw || "").trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;

  const headerCells = splitTableCells(lines[0]);
  const alignCells = splitTableCells(lines[1]);
  if (!headerCells || !alignCells || !headerCells.length || headerCells.length !== alignCells.length) {
    return null;
  }

  const alignments = alignCells.map(parseAlignmentCell);
  if (alignments.some(a => a === null)) return null;

  const colCount = headerCells.length;
  const rows = [];
  for (let i = 2; i < lines.length; i++) {
    const rowCells = splitTableCells(lines[i]);
    if (!rowCells) break;
    const padded = Array.from({ length: colCount }, (_, c) => rowCells[c] ?? "");
    rows.push(padded);
  }

  return {
    headers: headerCells,
    alignments,
    rows
  };
}

export function serializeMarkdownTable(table) {
  const headers = Array.isArray(table?.headers) && table.headers.length
    ? table.headers.map(h => escapeTableCell(h) || "Column")
    : ["Column 1", "Column 2"];
  const colCount = headers.length;
  const alignments = Array.from({ length: colCount }, (_, i) => table?.alignments?.[i] || "none");
  const rows = Array.isArray(table?.rows) ? table.rows : [];

  const headerLine = `| ${headers.join(" | ")} |`;
  const alignLine = `| ${alignments.map(formatAlignmentCell).join(" | ")} |`;
  const bodyLines = rows.map(row => {
    const cells = Array.from({ length: colCount }, (_, c) => escapeTableCell(row?.[c] ?? ""));
    return `| ${cells.join(" | ")} |`;
  });

  return [headerLine, alignLine, ...bodyLines].join("\n");
}

export function createDefaultTable(cols = 2, rows = 2) {
  const c = Math.max(1, cols);
  const r = Math.max(1, rows);
  return {
    headers: Array.from({ length: c }, (_, i) => `Column ${i + 1}`),
    alignments: Array.from({ length: c }, () => "none"),
    rows: Array.from({ length: r }, () => Array.from({ length: c }, () => ""))
  };
}

export function updateTableCell(table, rowIdx, colIdx, value) {
  if (!table || colIdx < 0 || colIdx >= table.headers.length) return table;
  if (rowIdx === -1) {
    const headers = table.headers.map((h, i) => (i === colIdx ? value : h));
    return { ...table, headers };
  }
  if (rowIdx < 0 || rowIdx >= table.rows.length) return table;
  const rows = table.rows.map((r, ri) => (
    ri === rowIdx ? r.map((cell, ci) => (ci === colIdx ? value : cell)) : r
  ));
  return { ...table, rows };
}

export function addTableRow(table, atIndex = table.rows.length) {
  const colCount = table.headers.length;
  const idx = Math.max(0, Math.min(atIndex, table.rows.length));
  const newRow = Array.from({ length: colCount }, () => "");
  const rows = [...table.rows.slice(0, idx), newRow, ...table.rows.slice(idx)];
  return { ...table, rows };
}

export function deleteTableRow(table, rowIdx) {
  if (!table || rowIdx < 0 || rowIdx >= table.rows.length) return table;
  const rows = table.rows.filter((_, i) => i !== rowIdx);
  return { ...table, rows };
}

export function addTableColumn(table, atIndex = table.headers.length) {
  const idx = Math.max(0, Math.min(atIndex, table.headers.length));
  const nextName = `Column ${table.headers.length + 1}`;
  const headers = [...table.headers.slice(0, idx), nextName, ...table.headers.slice(idx)];
  const alignments = [...table.alignments.slice(0, idx), "none", ...table.alignments.slice(idx)];
  const rows = table.rows.map(r => [...r.slice(0, idx), "", ...r.slice(idx)]);
  return { headers, alignments, rows };
}

export function deleteTableColumn(table, colIdx) {
  if (!table || table.headers.length <= 1 || colIdx < 0 || colIdx >= table.headers.length) {
    return table;
  }
  return {
    headers: table.headers.filter((_, i) => i !== colIdx),
    alignments: table.alignments.filter((_, i) => i !== colIdx),
    rows: table.rows.map(r => r.filter((_, i) => i !== colIdx))
  };
}

export function cycleTableColumnAlignment(table, colIdx) {
  if (!table || colIdx < 0 || colIdx >= table.headers.length) return table;
  const order = ["none", "left", "center", "right"];
  const cur = table.alignments[colIdx] || "none";
  const next = order[(order.indexOf(cur) + 1) % order.length];
  return {
    ...table,
    alignments: table.alignments.map((a, i) => (i === colIdx ? next : a))
  };
}

function outdentOneLevel(indent) {
  if (!indent) return "";
  if (indent.endsWith("\t")) return indent.slice(0, -1);
  if (indent.endsWith("  ")) return indent.slice(0, -2);
  return indent.slice(0, -1);
}

/**
 * Smart Enter inside Markdown lists:
 * - Continues bullets (`- `, `* `, `+ `), tasks (`- [ ] `), and numbered lists (`1. ` -> `2. `).
 * - Pressing Enter on an empty list item outdents one level or exits the list cleanly.
 */
export function handleListEnter(value, selStart, selEnd = selStart) {
  const text = value || "";
  const lineStart = text.lastIndexOf("\n", Math.max(0, selStart - 1)) + 1;
  const beforeCursor = text.slice(lineStart, selStart);
  const nextNl = text.indexOf("\n", selEnd);
  const lineEnd = nextNl === -1 ? text.length : nextNl;
  const afterCursorOnLine = text.slice(selEnd, lineEnd);

  let kind = null;
  let indent = "";
  let bullet = "-";
  let delim = ".";
  let num = 1;
  let contentBefore = "";

  let m = beforeCursor.match(RE_TASK_LINE);
  if (m) {
    kind = "task";
    indent = m[1];
    bullet = m[2];
    contentBefore = m[4] ?? "";
  } else if ((m = beforeCursor.match(RE_BULLET_LINE))) {
    kind = "bullet";
    indent = m[1];
    bullet = m[2];
    contentBefore = m[3] ?? "";
  } else if ((m = beforeCursor.match(RE_ORDERED_LINE))) {
    kind = "ordered";
    indent = m[1];
    num = Number(m[2]);
    delim = m[3];
    contentBefore = m[4] ?? "";
  } else {
    return { handled: false, value: text, selectionStart: selStart, selectionEnd: selEnd };
  }

  const isEmptyItem = contentBefore.trim() === "" && afterCursorOnLine.trim() === "";
  if (isEmptyItem) {
    if (indent.length > 0) {
      const nextIndent = outdentOneLevel(indent);
      const nextMarker = kind === "task"
        ? `${nextIndent}${bullet} [ ] `
        : kind === "bullet"
          ? `${nextIndent}${bullet} `
          : `${nextIndent}${num}${delim} `;
      const nextVal = text.slice(0, lineStart) + nextMarker + text.slice(lineEnd);
      const pos = lineStart + nextMarker.length;
      return { handled: true, value: nextVal, selectionStart: pos, selectionEnd: pos };
    }
    const nextVal = text.slice(0, lineStart) + text.slice(lineEnd);
    return { handled: true, value: nextVal, selectionStart: lineStart, selectionEnd: lineStart };
  }

  const nextMarker = kind === "task"
    ? `${indent}${bullet} [ ] `
    : kind === "bullet"
      ? `${indent}${bullet} `
      : `${indent}${num + 1}${delim} `;

  const insert = `\n${nextMarker}`;
  const nextVal = text.slice(0, selStart) + insert + text.slice(selEnd);
  const pos = selStart + insert.length;
  return { handled: true, value: nextVal, selectionStart: pos, selectionEnd: pos };
}

/**
 * Smart Backspace at the end of an empty list marker (e.g. `  - [ ] |` -> outdents or clears marker).
 */
export function handleListBackspace(value, selStart, selEnd = selStart) {
  if (selStart !== selEnd || selStart <= 0) {
    return { handled: false, value: value || "", selectionStart: selStart, selectionEnd: selEnd };
  }
  const text = value || "";
  const lineStart = text.lastIndexOf("\n", selStart - 1) + 1;
  const beforeCursor = text.slice(lineStart, selStart);

  const m = beforeCursor.match(/^([ \t]*)((?:[-*+][ \t]+\[[ xX]\][ \t]|[-*+][ \t]|\d+[.)][ \t]))$/);
  if (!m) {
    return { handled: false, value: text, selectionStart: selStart, selectionEnd: selEnd };
  }
  const indent = m[1];
  const marker = m[2];
  if (indent.length > 0) {
    const nextIndent = outdentOneLevel(indent);
    const nextVal = text.slice(0, lineStart) + nextIndent + marker + text.slice(selStart);
    const pos = lineStart + nextIndent.length + marker.length;
    return { handled: true, value: nextVal, selectionStart: pos, selectionEnd: pos };
  }
  const nextVal = text.slice(0, lineStart) + text.slice(selStart);
  return { handled: true, value: nextVal, selectionStart: lineStart, selectionEnd: lineStart };
}

function getSelectedLineRange(text, selStart, selEnd) {
  const startLine = text.lastIndexOf("\n", Math.max(0, selStart - 1)) + 1;
  let effectiveEnd = selEnd;
  if (selEnd > selStart && text[selEnd - 1] === "\n") {
    effectiveEnd = selEnd - 1;
  }
  const nextNl = text.indexOf("\n", effectiveEnd);
  const endPos = nextNl === -1 ? text.length : nextNl;
  return { startLine, endPos };
}

/**
 * Indents (+2 spaces) or outdents (-2 spaces / 1 tab) all lines covered by the selection.
 */
export function indentLines(value, selStart, selEnd = selStart, delta = 2) {
  const text = value || "";
  const { startLine, endPos } = getSelectedLineRange(text, selStart, selEnd);

  const lines = text.split("\n");
  let offset = 0;
  let nextStart = selStart;
  let nextEnd = selEnd;
  const out = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineStart = offset;
    const lineEnd = lineStart + line.length;
    const overlaps = lineEnd >= startLine && lineStart <= endPos;

    if (!overlaps) {
      out.push(line);
      offset = lineEnd + 1;
      continue;
    }

    if (delta > 0) {
      const pad = " ".repeat(delta);
      out.push(pad + line);
      if (selStart >= lineStart) nextStart += pad.length;
      if (selEnd >= lineStart) nextEnd += pad.length;
    } else {
      let removeCount = 0;
      if (line.startsWith("\t")) removeCount = 1;
      else {
        while (removeCount < Math.abs(delta) && line[removeCount] === " ") {
          removeCount++;
        }
      }
      out.push(line.slice(removeCount));
      if (removeCount > 0) {
        if (selStart > lineStart) {
          nextStart -= Math.min(removeCount, selStart - lineStart);
        }
        if (selEnd > lineStart) {
          nextEnd -= Math.min(removeCount, selEnd - lineStart);
        }
      }
    }
    offset = lineEnd + 1;
  }

  return {
    value: out.join("\n"),
    selectionStart: Math.max(0, nextStart),
    selectionEnd: Math.max(0, nextEnd)
  };
}

function classifyLine(line) {
  const m = line.match(RE_MARKER_PREFIX);
  if (!m) return { indent: (line.match(/^[ \t]*/) || [""])[0], kind: "plain", prefixLen: 0 };
  const indent = m[1] || "";
  const prefixLen = m[0].length;
  if (m[2]) return { indent, kind: "task", prefixLen };
  if (m[4]) return { indent, kind: "bullet", prefixLen };
  if (m[5]) return { indent, kind: "numbered", prefixLen };
  if (m[7]) return { indent, kind: m[7].length === 1 ? "h1" : m[7].length === 2 ? "h2" : "h3", prefixLen };
  return { indent, kind: "quote", prefixLen };
}

/**
 * Toggles or converts lines cleanly between bullet, task, numbered, heading, and quote styles
 * without stacking prefixes like `- - [ ] text`.
 */
export function toggleLinePrefix(value, selStart, selEnd = selStart, targetKind) {
  const text = value || "";
  const { startLine, endPos } = getSelectedLineRange(text, selStart, selEnd);
  const lines = text.split("\n");

  const affectedIndices = [];
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const lineStart = offset;
    const lineEnd = lineStart + lines[i].length;
    if (lineEnd >= startLine && lineStart <= endPos) {
      affectedIndices.push({ idx: i, lineStart, lineEnd });
    }
    offset = lineEnd + 1;
  }

  const nonEmptyInfos = affectedIndices
    .filter(({ idx }) => lines[idx].trim() !== "" || affectedIndices.length === 1)
    .map(({ idx }) => classifyLine(lines[idx]));

  const allAlreadyTarget = nonEmptyInfos.length > 0 && nonEmptyInfos.every(info => info.kind === targetKind);

  let nextStart = selStart;
  let nextEnd = selEnd;
  let runningDelta = 0;
  let orderCounter = 1;

  const updated = lines.map((line, i) => {
    const hit = affectedIndices.find(a => a.idx === i);
    if (!hit) return line;
    if (affectedIndices.length > 1 && line.trim() === "") return line;

    const info = classifyLine(line);
    const body = info.prefixLen > 0 ? line.slice(info.prefixLen) : line.slice(info.indent.length);
    let nextLine;
    if (allAlreadyTarget) {
      nextLine = (targetKind === "h1" || targetKind === "h2" || targetKind === "h3" || targetKind === "quote")
        ? body
        : `${info.indent}${body}`;
    } else if (targetKind === "bullet") {
      nextLine = `${info.indent}- ${body}`;
    } else if (targetKind === "task") {
      nextLine = `${info.indent}- [ ] ${body}`;
    } else if (targetKind === "numbered") {
      nextLine = `${info.indent}${orderCounter++}. ${body}`;
    } else if (targetKind === "h1") {
      nextLine = `# ${body}`;
    } else if (targetKind === "h2") {
      nextLine = `## ${body}`;
    } else if (targetKind === "h3") {
      nextLine = `### ${body}`;
    } else if (targetKind === "quote") {
      nextLine = `> ${body}`;
    } else {
      nextLine = line;
    }

    const diff = nextLine.length - line.length;
    const origStartInLine = selStart - hit.lineStart;
    const origEndInLine = selEnd - hit.lineStart;
    const nextPrefixLen = nextLine.length - body.length;
    const oldPrefixLen = line.length - body.length;

    if (selStart >= hit.lineStart && selStart <= hit.lineEnd) {
      if (origStartInLine <= oldPrefixLen) {
        nextStart = hit.lineStart + runningDelta + nextPrefixLen;
      } else {
        nextStart += runningDelta + diff;
      }
    } else if (selStart > hit.lineEnd) {
      nextStart += diff;
    }

    if (selEnd >= hit.lineStart && selEnd <= hit.lineEnd) {
      if (origEndInLine <= oldPrefixLen) {
        nextEnd = hit.lineStart + runningDelta + nextPrefixLen;
      } else {
        nextEnd += runningDelta + diff;
      }
    } else if (selEnd > hit.lineEnd) {
      nextEnd += diff;
    }

    runningDelta += diff;
    return nextLine;
  });

  return {
    value: updated.join("\n"),
    selectionStart: Math.max(0, nextStart),
    selectionEnd: Math.max(0, nextEnd)
  };
}

/**
 * Checks whether the caret sits inside an unclosed inline backtick code span on the current line.
 */
export function hasUnclosedCodeSpan(textBeforeCursor) {
  const s = String(textBeforeCursor || "");
  let ticks = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && i + 1 < s.length) {
      i++;
      continue;
    }
    if (s[i] === "`") ticks++;
  }
  return ticks % 2 === 1;
}

/**
 * Checks whether a `/` token is preceded by a URL, domain, file path, ratio, date, unit, or word char.
 */
function isSuppressedSlashPrefix(beforeSlash) {
  if (!beforeSlash) return false;
  const lastChar = beforeSlash[beforeSlash.length - 1];
  // Require start-of-line or whitespace before `/` (also rejects mid-word, URLs, paths like ./foo, ../foo, a/b)
  if (!/\s/.test(lastChar)) return true;
  return false;
}

const RE_UNIX_PATH_ROOT = /^(?:usr|etc|var|opt|bin|tmp|home|mnt|proc|sys|dev|srv|lib)$/i;

/**
 * Detects an active slash command (`/`, `/tab`, `- /ch`, or `Write note /tab`) on the current line before the cursor.
 * Suppresses URLs, dates, fractions/ratios, units, file paths, inline code spans, and mid-word slashes.
 */
export function getSlashCommandContext(value, selStart, selEnd = selStart, { allowInline = true, inCodeSpan = false } = {}) {
  if (selStart !== selEnd) return null;
  if (inCodeSpan) return null;
  const text = value || "";
  const lineStart = text.lastIndexOf("\n", Math.max(0, selStart - 1)) + 1;
  const beforeCursor = text.slice(lineStart, selStart);

  // Suppress inside inline code spans (`... /cmd`)
  if (hasUnclosedCodeSpan(beforeCursor)) return null;

  // Match start-of-line / indent / list-prefix slash first
  const startMatch = beforeCursor.match(/^([ \t]*(?:(?:[-*+][ \t]+\[[ xX]\][ \t]|[-*+][ \t]|\d+[.)][ \t]))?)(\/([a-z0-9_-]*))$/i);
  if (startMatch) {
    const prefixLen = startMatch[1].length;
    const query = (startMatch[3] || "").toLowerCase();
    if (query && RE_UNIX_PATH_ROOT.test(query)) return null;
    if (/^\d+$/.test(query)) return null;
    return {
      start: lineStart + prefixLen,
      end: selStart,
      query,
      hasListPrefix: prefixLen > 0 && startMatch[1].trim().length > 0,
      inline: false
    };
  }

  if (!allowInline) return null;

  // Match inline `/` preceded by whitespace anywhere on a line (e.g. `Meet tomorrow /date`)
  const inlineMatch = beforeCursor.match(/^(.*\s)(\/([a-z0-9_-]*))$/i);
  if (!inlineMatch) return null;

  const beforeSlash = inlineMatch[1];
  if (isSuppressedSlashPrefix(beforeSlash)) return null;

  const query = (inlineMatch[3] || "").toLowerCase();
  // Suppress obvious Unix path roots and numeric-only fractions/dates typed right after `/` like `/usr`, `/2026`, or `/2`
  if (query && RE_UNIX_PATH_ROOT.test(query)) return null;
  if (/^\d+$/.test(query)) return null;

  return {
    start: lineStart + beforeSlash.length,
    end: selStart,
    query,
    hasListPrefix: false,
    inline: true
  };
}

