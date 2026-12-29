import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  addTableColumn,
  addTableRow,
  computeTableColWidthCh,
  cycleTableColumnAlignment,
  deleteTableColumn,
  deleteTableRow,
  getNextTableCellPosition,
  normalizeTableCellInput,
  parseMarkdownTable,
  serializeMarkdownTable,
  updateTableCell
} from "../core/editor/table-editing.ts";
import type { MarkdownTableModel, TableAlignment } from "../core/editor/table-editing.ts";
import type { TableFocusCell } from "./block-editor-helpers.ts";
import { Icon } from "./icons.tsx";
import type { IconName } from "./icons.tsx";

interface SharedTableEditorProps {
  table: MarkdownTableModel;
  rawMarkdown: string;
  rawMode: boolean;
  variant: "desktop" | "phone";
  focusCell?: TableFocusCell | null;
  onChangeTable: (nextTable: MarkdownTableModel) => void;
  onChangeRaw: (nextRaw: string) => void;
  onToggleRawMode: (nextRawMode: boolean, parsedFromRaw?: MarkdownTableModel) => void;
  onDone: () => void;
  onDeleteTable?: () => void;
}

function getAlignIcon(align: TableAlignment): IconName {
  if (align === "center") return "alignCenter";
  if (align === "right") return "alignRight";
  return "alignLeft";
}

function autoSizeCell(el: HTMLTextAreaElement, minH: number): void {
  el.style.height = "auto";
  el.style.height = `${Math.max(minH, el.scrollHeight)}px`;
}

export function SharedTableEditor({
  table,
  rawMarkdown,
  rawMode,
  variant,
  focusCell = null,
  onChangeTable,
  onChangeRaw,
  onToggleRawMode,
  onDone,
  onDeleteTable
}: SharedTableEditorProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const rawRef = useRef<HTMLTextAreaElement>(null);
  const pendingFocusRef = useRef<TableFocusCell | null>(focusCell);
  const [rawError, setRawError] = useState("");
  const isPhone = variant === "phone";
  const minCellH = isPhone ? 44 : 36;

  const focusCellAt = useCallback((target: TableFocusCell | null) => {
    if (!target || !rootRef.current) return;
    const selector = `textarea[data-tbl-row="${target.row}"][data-tbl-col="${target.col}"]`;
    const el = rootRef.current.querySelector<HTMLTextAreaElement>(selector);
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange?.(len, len);
  }, []);

  useEffect(() => {
    if (focusCell) pendingFocusRef.current = focusCell;
  }, [focusCell]);

  useEffect(() => {
    if (rawMode) {
      setRawError("");
      requestAnimationFrame(() => {
        if (rawRef.current) {
          autoSizeCell(rawRef.current, 110);
          rawRef.current.focus();
        }
      });
      return;
    }
    requestAnimationFrame(() => {
      rootRef.current?.querySelectorAll<HTMLTextAreaElement>("textarea[data-tbl-cell='true']").forEach(el => {
        autoSizeCell(el, minCellH);
      });
      if (pendingFocusRef.current) {
        const next = pendingFocusRef.current;
        pendingFocusRef.current = null;
        focusCellAt(next);
      }
    });
  }, [focusCellAt, minCellH, rawMode, table.headers.length, table.rows.length]);

  const scheduleFocus = (row: number, col: number) => {
    pendingFocusRef.current = { row, col };
    requestAnimationFrame(() => {
      if (pendingFocusRef.current) {
        const target = pendingFocusRef.current;
        pendingFocusRef.current = null;
        focusCellAt(target);
      }
    });
  };

  const handleToggleMode = () => {
    if (!rawMode) {
      setRawError("");
      onChangeRaw(serializeMarkdownTable(table));
      onToggleRawMode(true);
      return;
    }
    const parsed = parseMarkdownTable(rawMarkdown);
    if (!parsed) {
      setRawError("Check the pipe delimiters and separator row (e.g. | --- | --- |) before switching back to the grid.");
      return;
    }
    setRawError("");
    pendingFocusRef.current = { row: -1, col: 0 };
    onToggleRawMode(false, parsed);
  };

  const handleCellKeyDown = (
    e: ReactKeyboardEvent<HTMLTextAreaElement>,
    row: number,
    col: number
  ) => {
    const native = e.nativeEvent as KeyboardEvent;
    if (native.isComposing || native.keyCode === 229) return;
    const inp = e.currentTarget;
    const nav = getNextTableCellPosition({
      row,
      col,
      numCols: table.headers.length,
      numRows: table.rows.length,
      key: e.key,
      shiftKey: e.shiftKey,
      ctrlOrMetaKey: e.ctrlKey || e.metaKey,
      altKey: e.altKey,
      selStart: inp.selectionStart ?? 0,
      selEnd: inp.selectionEnd ?? 0,
      valueLength: inp.value.length
    });
    if (!nav) return;
    e.preventDefault();
    if (nav.action === "commit") {
      onDone();
      return;
    }
    if (nav.action === "focus") {
      focusCellAt({ row: nav.row, col: nav.col });
      return;
    }
    const nextTable = addTableRow(table);
    pendingFocusRef.current = { row: nextTable.rows.length - 1, col: nav.col };
    onChangeTable(nextTable);
  };

  return (
    <div ref={rootRef} className="flex flex-col gap-2">
      <div className={`flex items-center flex-wrap gap-2 ${isPhone ? "justify-end" : "justify-between"}`}>
        {!isPhone && (
          <span className="text-[12px] font-semibold text-muted tabular-nums">
            Table · {table.headers.length} × {table.rows.length + 1}
          </span>
        )}

        <div className="flex items-center flex-wrap gap-1">
          {onDeleteTable && (
            <button
              type="button"
              onClick={onDeleteTable}
              aria-label="Remove table"
              title="Remove table"
              className={`${isPhone ? "min-h-10 min-w-10" : "h-7 w-7"} inline-flex items-center justify-center rounded-md text-muted hover:text-err hover:bg-panel-hover transition-colors cursor-pointer`}
            >
              <Icon name="trash" className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleMode}
            title={rawMode ? "Switch to visual grid" : "Switch to raw Markdown table"}
            className={`${isPhone ? "min-h-10 px-3" : "h-7 px-2.5"} inline-flex items-center gap-1.5 rounded-md text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap cursor-pointer`}
          >
            <Icon name={rawMode ? "table" : "code"} className="w-3.5 h-3.5" />
            <span>{rawMode ? "Visual grid" : "Markdown"}</span>
          </button>
          <button
            type="button"
            onClick={onDone}
            className={`${isPhone ? "min-h-10 px-3.5" : "h-7 px-3"} inline-flex items-center gap-1.5 rounded-md bg-accent-soft text-accent text-[12.5px] font-medium hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer`}
          >
            <Icon name="check" className="w-3.5 h-3.5" />
            <span>Done</span>
          </button>
        </div>
      </div>

      {rawMode ? (
        <div className="flex flex-col gap-2">
          <textarea
            ref={rawRef}
            value={rawMarkdown}
            aria-label="Raw Markdown table"
            spellCheck={false}
            onChange={e => {
              onChangeRaw(e.target.value);
              setRawError("");
              autoSizeCell(e.currentTarget, 110);
            }}
            onKeyDown={e => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                onDone();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onDone();
              }
            }}
            className={`w-full rounded-lg bg-panel px-3 py-2.5 font-mono leading-relaxed text-ink resize-none focus:outline-none ${
              isPhone ? "border-0 focus:ring-1 focus:ring-line-strong text-[15px]" : "border border-line focus:border-line-strong text-[13.5px]"
            }`}
          />
          {rawError && (
            <p role="alert" className="pnr-mmd-err m-0">
              {rawError}
            </p>
          )}
        </div>
      ) : (
        <>
          <div
            tabIndex={0}
            role="region"
            aria-label="Interactive table editor"
            className="max-w-full overflow-x-auto overscroll-x-contain rounded-lg border border-line bg-panel"
          >
            <table className="w-full border-collapse m-0">
              <thead>
                <tr>
                  <th
                    aria-label="Row controls"
                    className="w-9 min-w-9 bg-panel-alt border-b border-r border-line-strong"
                  />
                  {table.headers.map((hVal, c) => {
                    const colCh = computeTableColWidthCh(table.headers, table.rows, c);
                    const align = table.alignments[c] || "none";
                    const minColCh = isPhone ? Math.max(colCh + 6, 15) : Math.min(colCh, 16);
                    return (
                      <th
                        key={c}
                        style={{ minWidth: `${minColCh}ch` }}
                        className="bg-panel-alt border-b border-line-strong border-r last:border-r-0 p-0 align-top font-normal"
                      >
                        <div className="flex items-start gap-1 pr-1">
                          <textarea
                            rows={1}
                            data-tbl-cell="true"
                            data-tbl-row="-1"
                            data-tbl-col={c}
                            value={hVal}
                            placeholder={`Column ${c + 1}`}
                            aria-label={`Column ${c + 1} header`}
                            enterKeyHint="next"
                            style={{ textAlign: align !== "none" ? align : undefined }}
                            onChange={e => {
                              const clean = normalizeTableCellInput(e.target.value);
                              autoSizeCell(e.currentTarget, minCellH);
                              onChangeTable(updateTableCell(table, -1, c, clean));
                            }}
                            onKeyDown={e => handleCellKeyDown(e, -1, c)}
                            className={`flex-1 min-w-0 block w-full border-0 bg-transparent text-ink font-semibold p-2 resize-none overflow-hidden whitespace-pre-wrap break-words focus:outline-none focus:bg-accent-soft focus:shadow-[inset_0_0_0_2px_var(--pnr-accent)] ${
                              isPhone ? "text-[16px] min-h-[44px]" : "text-[14px] min-h-[36px]"
                            }`}
                          />
                          <div className="inline-flex items-center gap-0.5 shrink-0 pt-1.5">
                            <button
                              type="button"
                              title={`Column alignment (${align})`}
                              aria-label={`Cycle column ${c + 1} alignment`}
                              onClick={() => {
                                scheduleFocus(-1, c);
                                onChangeTable(cycleTableColumnAlignment(table, c));
                              }}
                              className={`h-6 w-6 inline-flex items-center justify-center rounded transition-colors cursor-pointer ${
                                align !== "none" ? "text-ink" : "text-muted"
                              } hover:text-ink hover:bg-panel-hover`}
                            >
                              <Icon name={getAlignIcon(align)} className="w-3.5 h-3.5" />
                            </button>
                            {table.headers.length > 1 && (
                              <button
                                type="button"
                                title={`Delete column ${c + 1}`}
                                aria-label={`Delete column ${c + 1}`}
                                onClick={() => {
                                  scheduleFocus(-1, Math.max(0, c - 1));
                                  onChangeTable(deleteTableColumn(table, c));
                                }}
                                className="h-6 w-6 inline-flex items-center justify-center rounded text-muted hover:text-err hover:bg-panel-hover transition-colors cursor-pointer"
                              >
                                <Icon name="x" className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody>
                {table.rows.map((rowVals, r) => (
                  <tr key={r} className="group">
                    <td className="w-9 min-w-9 text-center align-middle bg-panel-alt border-b border-r border-line group-last:border-b-0">
                      <button
                        type="button"
                        title={`Delete row ${r + 1}`}
                        aria-label={`Delete row ${r + 1}`}
                        onClick={() => {
                          const nextLen = table.rows.length - 1;
                          scheduleFocus(nextLen ? Math.min(r, nextLen - 1) : -1, 0);
                          onChangeTable(deleteTableRow(table, r));
                        }}
                        className="h-6 w-6 inline-flex items-center justify-center rounded text-muted hover:text-err hover:bg-panel-hover transition-colors cursor-pointer"
                      >
                        <Icon name="x" className="w-3.5 h-3.5" />
                      </button>
                    </td>

                    {rowVals.map((cellVal, c) => {
                      const colCh = computeTableColWidthCh(table.headers, table.rows, c);
                      const align = table.alignments[c] || "none";
                      const minColCh = isPhone ? Math.max(colCh + 6, 15) : Math.min(colCh, 16);
                      return (
                        <td
                          key={c}
                          style={{ minWidth: `${minColCh}ch` }}
                          className="border-b border-r border-line last:border-r-0 group-last:border-b-0 p-0 align-top"
                        >
                          <textarea
                            rows={1}
                            data-tbl-cell="true"
                            data-tbl-row={r}
                            data-tbl-col={c}
                            value={cellVal}
                            placeholder="…"
                            aria-label={`${table.headers[c] || `Column ${c + 1}`}, row ${r + 1}`}
                            enterKeyHint="next"
                            style={{ textAlign: align !== "none" ? align : undefined }}
                            onChange={e => {
                              const clean = normalizeTableCellInput(e.target.value);
                              autoSizeCell(e.currentTarget, minCellH);
                              onChangeTable(updateTableCell(table, r, c, clean));
                            }}
                            onKeyDown={e => handleCellKeyDown(e, r, c)}
                            className={`block w-full border-0 bg-transparent text-ink p-2 resize-none overflow-hidden whitespace-pre-wrap break-words focus:outline-none focus:bg-accent-soft focus:shadow-[inset_0_0_0_2px_var(--pnr-accent)] ${
                              isPhone ? "text-[16px] min-h-[44px]" : "text-[14px] min-h-[36px]"
                            }`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                scheduleFocus(table.rows.length, 0);
                onChangeTable(addTableRow(table));
              }}
              className={`${isPhone ? "min-h-10 px-3" : "h-7 px-2.5"} inline-flex items-center gap-1.5 rounded-md text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer`}
            >
              <Icon name="plus" className="w-3.5 h-3.5" />
              <span>Add row</span>
            </button>
            <button
              type="button"
              onClick={() => {
                scheduleFocus(-1, table.headers.length);
                onChangeTable(addTableColumn(table));
              }}
              className={`${isPhone ? "min-h-10 px-3" : "h-7 px-2.5"} inline-flex items-center gap-1.5 rounded-md text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer`}
            >
              <Icon name="plus" className="w-3.5 h-3.5" />
              <span>Add column</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
