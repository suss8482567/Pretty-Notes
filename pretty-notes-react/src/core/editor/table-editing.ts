/**
 * Pure GFM Markdown table parsing, mutation, and serialization helpers.
 * Zero DOM dependencies.
 */

export type TableAlignment = "none" | "left" | "center" | "right";

export interface MarkdownTableModel {
  headers: string[];
  alignments: TableAlignment[];
  rows: string[][];
}

function splitTableCells(line: string): string[] | null {
  const raw = (line || "").trim();
  if (!raw.includes("|")) return null;
  const cells: string[] = [];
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

function parseAlignmentCell(cell: string): TableAlignment | null {
  const t = (cell || "").trim();
  if (!/^:?-{1,}:?$/.test(t)) return null;
  const left = t.startsWith(":");
  const right = t.endsWith(":");
  if (left && right) return "center";
  if (left) return "left";
  if (right) return "right";
  return "none";
}

function formatAlignmentCell(align: TableAlignment): string {
  if (align === "left") return ":---";
  if (align === "center") return ":---:";
  if (align === "right") return "---:";
  return "---";
}

function escapeTableCell(val: unknown): string {
  return String(val ?? "")
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

export function isMarkdownTableBlock(raw: string): boolean {
  const lines = (raw || "").trim().split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return false;
  const header = splitTableCells(lines[0]);
  const divider = splitTableCells(lines[1]);
  if (!header || !divider || header.length === 0 || header.length !== divider.length) return false;
  return divider.every(c => parseAlignmentCell(c) !== null);
}

export function parseMarkdownTable(raw: string): MarkdownTableModel | null {
  const lines = (raw || "").trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;

  const headerCells = splitTableCells(lines[0]);
  const alignCells = splitTableCells(lines[1]);
  if (!headerCells || !alignCells || !headerCells.length || headerCells.length !== alignCells.length) {
    return null;
  }

  const parsedAlignments = alignCells.map(parseAlignmentCell);
  if (parsedAlignments.some(a => a === null)) return null;
  const alignments = parsedAlignments as TableAlignment[];

  const colCount = headerCells.length;
  const rows: string[][] = [];
  for (let i = 2; i < lines.length; i++) {
    const rowCells = splitTableCells(lines[i]);
    if (!rowCells) break;
    rows.push(Array.from({ length: colCount }, (_, c) => rowCells[c] ?? ""));
  }

  return { headers: headerCells, alignments, rows };
}

export function serializeMarkdownTable(table: Partial<MarkdownTableModel> | null | undefined): string {
  const headers =
    Array.isArray(table?.headers) && table.headers.length
      ? table.headers.map(h => escapeTableCell(h) || "Column")
      : ["Column 1", "Column 2"];
  const colCount = headers.length;
  const alignments: TableAlignment[] = Array.from(
    { length: colCount },
    (_, i) => table?.alignments?.[i] || "none"
  );
  const rows = Array.isArray(table?.rows) ? table.rows : [];

  const headerLine = `| ${headers.join(" | ")} |`;
  const alignLine = `| ${alignments.map(formatAlignmentCell).join(" | ")} |`;
  const bodyLines = rows.map(row => {
    const cells = Array.from({ length: colCount }, (_, c) => escapeTableCell(row?.[c] ?? ""));
    return `| ${cells.join(" | ")} |`;
  });

  return [headerLine, alignLine, ...bodyLines].join("\n");
}

export function createDefaultTable(cols = 2, rows = 2): MarkdownTableModel {
  const c = Math.max(1, cols);
  const r = Math.max(1, rows);
  return {
    headers: Array.from({ length: c }, (_, i) => `Column ${i + 1}`),
    alignments: Array.from({ length: c }, () => "none" as const),
    rows: Array.from({ length: r }, () => Array.from({ length: c }, () => ""))
  };
}

export function updateTableCell(
  table: MarkdownTableModel,
  rowIdx: number,
  colIdx: number,
  value: string
): MarkdownTableModel {
  if (!table || colIdx < 0 || colIdx >= table.headers.length) return table;
  if (rowIdx === -1) {
    return { ...table, headers: table.headers.map((h, i) => (i === colIdx ? value : h)) };
  }
  if (rowIdx < 0 || rowIdx >= table.rows.length) return table;
  return {
    ...table,
    rows: table.rows.map((r, ri) => (ri === rowIdx ? r.map((cell, ci) => (ci === colIdx ? value : cell)) : r))
  };
}

export function addTableRow(table: MarkdownTableModel, atIndex = table.rows.length): MarkdownTableModel {
  const colCount = table.headers.length;
  const idx = Math.max(0, Math.min(atIndex, table.rows.length));
  const newRow = Array.from({ length: colCount }, () => "");
  return { ...table, rows: [...table.rows.slice(0, idx), newRow, ...table.rows.slice(idx)] };
}

export function deleteTableRow(table: MarkdownTableModel, rowIdx: number): MarkdownTableModel {
  if (!table || rowIdx < 0 || rowIdx >= table.rows.length) return table;
  return { ...table, rows: table.rows.filter((_, i) => i !== rowIdx) };
}

export function addTableColumn(table: MarkdownTableModel, atIndex = table.headers.length): MarkdownTableModel {
  const idx = Math.max(0, Math.min(atIndex, table.headers.length));
  const nextName = `Column ${table.headers.length + 1}`;
  return {
    headers: [...table.headers.slice(0, idx), nextName, ...table.headers.slice(idx)],
    alignments: [...table.alignments.slice(0, idx), "none", ...table.alignments.slice(idx)],
    rows: table.rows.map(r => [...r.slice(0, idx), "", ...r.slice(idx)])
  };
}

export function deleteTableColumn(table: MarkdownTableModel, colIdx: number): MarkdownTableModel {
  if (!table || table.headers.length <= 1 || colIdx < 0 || colIdx >= table.headers.length) {
    return table;
  }
  return {
    headers: table.headers.filter((_, i) => i !== colIdx),
    alignments: table.alignments.filter((_, i) => i !== colIdx),
    rows: table.rows.map(r => r.filter((_, i) => i !== colIdx))
  };
}

export function cycleTableColumnAlignment(table: MarkdownTableModel, colIdx: number): MarkdownTableModel {
  if (!table || colIdx < 0 || colIdx >= table.headers.length) return table;
  const order: readonly TableAlignment[] = ["none", "left", "center", "right"];
  const cur = table.alignments[colIdx] || "none";
  const next = order[(order.indexOf(cur) + 1) % order.length];
  return {
    ...table,
    alignments: table.alignments.map((a, i) => (i === colIdx ? next : a))
  };
}

export function computeTableColWidthCh(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  colIdx: number
): number {
  let maxLen = (headers[colIdx] || "").length;
  for (const r of rows) {
    const len = (r[colIdx] || "").length;
    if (len > maxLen) maxLen = len;
  }
  return Math.min(18, Math.max(9, maxLen + 1));
}

export function normalizeTableCellInput(value: string): string {
  return String(value ?? "").replace(/\r?\n/g, " ");
}

export type TableKeyNavigation =
  | { action: "focus"; row: number; col: number }
  | { action: "addRow"; col: number }
  | { action: "commit" };

export function getNextTableCellPosition({
  row,
  col,
  numCols,
  numRows,
  key,
  shiftKey = false,
  ctrlOrMetaKey = false,
  altKey = false,
  selStart = 0,
  selEnd = 0,
  valueLength = 0
}: {
  row: number;
  col: number;
  numCols: number;
  numRows: number;
  key: string;
  shiftKey?: boolean;
  ctrlOrMetaKey?: boolean;
  altKey?: boolean;
  selStart?: number;
  selEnd?: number;
  valueLength?: number;
}): TableKeyNavigation | null {
  if (ctrlOrMetaKey && key === "Enter") return { action: "commit" };
  if (key === "Escape") return { action: "commit" };

  if (key === "Tab") {
    if (!shiftKey) {
      if (col + 1 < numCols) return { action: "focus", row, col: col + 1 };
      if (row + 1 < numRows) return { action: "focus", row: row + 1, col: 0 };
      return { action: "addRow", col: 0 };
    }
    if (col > 0) return { action: "focus", row, col: col - 1 };
    if (row > -1) return { action: "focus", row: row - 1, col: numCols - 1 };
    return null;
  }

  if (key === "Enter" && !ctrlOrMetaKey && !altKey) {
    if (row + 1 < numRows) return { action: "focus", row: row + 1, col };
    return { action: "addRow", col };
  }

  if (key === "ArrowDown" && !altKey) {
    if (row + 1 < numRows && selEnd === valueLength) {
      return { action: "focus", row: row + 1, col };
    }
    return null;
  }

  if (key === "ArrowUp" && !altKey) {
    if (row > -1 && selStart === 0) {
      return { action: "focus", row: row - 1, col };
    }
    return null;
  }

  return null;
}
