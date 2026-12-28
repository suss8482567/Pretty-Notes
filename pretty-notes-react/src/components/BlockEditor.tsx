import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { replaceBlockRaw, toggleTaskCheckboxInMarkdown } from "../core/editor/markdown-blocks.ts";
import type { MarkdownBlock } from "../core/editor/markdown-blocks.ts";
import { getSlashCommandContext } from "../core/editor/list-editing.ts";
import { extractMermaidDef, wrapMermaidFence } from "../core/editor/mermaid-builder.ts";
import { clearMermaidSvgCache } from "../core/editor/preview.ts";
import {
  filterSlashCommands,
  getSlashInsertionSnippet,
  loadRecentSlashCommands,
  recordRecentSlashCommand,
  stripSlashQuery
} from "../core/editor/slash-commands.ts";
import type { SlashCommand } from "../core/editor/slash-commands.ts";
import { createDefaultTable, parseMarkdownTable, serializeMarkdownTable } from "../core/editor/table-editing.ts";
import type { AiActionId } from "../core/ai/prompts.ts";
import type { SelectionScope } from "../core/diff/selection-range.ts";
import { useAi, useAppearance, useNotes, useNotifications } from "../state/index.ts";
import { applySyntaxActionToText } from "../state/note-helpers.ts";
import { ActiveBlockEditor } from "./ActiveBlockEditor.tsx";
import { ActiveSpecialBlock } from "./ActiveSpecialBlock.tsx";
import {
  autoSizeTextarea,
  CLOSED_SLASH,
  computeNextBodyForEdit,
  computeSlashInsert,
  computeSlashPosition,
  focusTextareaRange,
  insertSpecialBlockIntoBody,
  parseBlocks
} from "./block-editor-helpers.ts";
import type { ActiveEdit, SlashState, TableFocusCell } from "./block-editor-helpers.ts";
import { EmptyNotePrompt } from "./EmptyNotePrompt.tsx";
import type { ToolbarCommand } from "./FormattingToolbar.tsx";
import { MarkdownBlockView } from "./MarkdownBlockView.tsx";
import { SlashMenu } from "./SlashMenu.tsx";
import { useBlockEditorObservers } from "./useBlockEditorObservers.ts";

export interface BlockEditorHandle {
  commit: () => string;
  applyCommand: (command: ToolbarCommand) => void;
  focusStart: () => void;
  getSelectionScope: () => SelectionScope | null;
  getActiveTextarea: () => HTMLTextAreaElement | null;
}

export const BlockEditor = forwardRef<
  BlockEditorHandle,
  {
    onOpenSamples: () => void;
    onEditingChange: (editing: boolean) => void;
    onRunAiAction?: (action: AiActionId, scope: SelectionScope | null, freshBody?: string) => void;
    onSelectionScopeChange?: (scope: SelectionScope | null) => void;
  }
>(function BlockEditor({ onOpenSamples, onEditingChange, onRunAiAction, onSelectionScopeChange }, ref) {
  const { activeNote, updateNoteBody } = useNotes();
  const { themeKey } = useAppearance();
  const { notify, setIsEditing } = useNotifications();
  const { isAiAvailable } = useAi();

  const [activeEdit, setActiveEdit] = useState<ActiveEdit | null>(null);
  const [slash, setSlash] = useState<SlashState>(CLOSED_SLASH);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const activeEditRef = useRef<ActiveEdit | null>(null);
  activeEditRef.current = activeEdit;
  const slashRef = useRef<SlashState>(CLOSED_SLASH);
  slashRef.current = slash;
  const activeNoteRef = useRef(activeNote);
  activeNoteRef.current = activeNote;
  const lastCommittedRef = useRef<{ noteId: string; body: string } | null>(null);
  const blocksRef = useRef<MarkdownBlock[]>([]);
  const prevNoteIdRef = useRef(activeNote.id);
  const prevThemeKeyRef = useRef(themeKey);

  if (lastCommittedRef.current) {
    if (lastCommittedRef.current.noteId !== activeNote.id || lastCommittedRef.current.body === activeNote.body) {
      lastCommittedRef.current = null;
    }
  }
  if (prevThemeKeyRef.current !== themeKey) {
    prevThemeKeyRef.current = themeKey;
    clearMermaidSvgCache();
  }

  const blocks = useMemo(() => parseBlocks(activeNote.body), [activeNote.body]);
  blocksRef.current = blocks;

  useEffect(() => {
    const editing = activeEdit !== null;
    onEditingChange(editing && activeEdit?.editorKind !== "mermaid");
    setIsEditing(editing);
  }, [activeEdit, onEditingChange, setIsEditing]);

  useEffect(() => {
    if (prevNoteIdRef.current !== activeNote.id) {
      prevNoteIdRef.current = activeNote.id;
      setActiveEdit(null);
      setSlash(CLOSED_SLASH);
    }
  }, [activeNote.id]);

  useEffect(() => {
    if (activeEdit && (!activeEdit.editorKind || activeEdit.editorKind === "text") && textareaRef.current) {
      autoSizeTextarea(textareaRef.current);
      textareaRef.current.focus();
    }
  }, [activeEdit?.mode, activeEdit?.index, activeEdit?.editorKind]);

  const closeSlash = useCallback(() => setSlash(CLOSED_SLASH), []);

  const getPendingBody = useCallback(() => {
    const note = activeNoteRef.current;
    return lastCommittedRef.current && lastCommittedRef.current.noteId === note.id
      ? lastCommittedRef.current.body
      : note.body;
  }, []);

  const commit = useCallback(
    (override?: { value: string; skipSlashStrip?: boolean }): string => {
      const note = activeNoteRef.current;
      const pendingBody = getPendingBody();
      const edit = activeEditRef.current;
      if (!edit) return pendingBody;
      const currentSlash = slashRef.current;
      closeSlash();

      const hasOverride = Boolean(override && typeof override.value === "string");
      let rawValue = hasOverride ? override!.value : edit.value;
      if (!hasOverride && edit.editorKind === "table" && edit.tableState && !edit.tableRawMode) {
        rawValue = serializeMarkdownTable(edit.tableState);
      } else if (!hasOverride && edit.editorKind === "mermaid") {
        rawValue = wrapMermaidFence(edit.value);
      }

      const shouldStrip = !(hasOverride && override?.skipSlashStrip) && currentSlash.open;
      const cleaned = shouldStrip
        ? stripSlashQuery(rawValue, { start: currentSlash.start, end: currentSlash.end })
        : rawValue;

      const nextBody = computeNextBodyForEdit(edit, cleaned, blocksRef.current, pendingBody);
      activeEditRef.current = null;
      setActiveEdit(null);
      if (nextBody !== pendingBody) {
        lastCommittedRef.current = { noteId: note.id, body: nextBody };
        updateNoteBody(note.id, nextBody, { immediate: true });
      }
      return nextBody;
    },
    [closeSlash, getPendingBody, updateNoteBody]
  );

  const { readSelectionScope } = useBlockEditorObservers({
    activeEdit,
    activeEditRef,
    setActiveEdit,
    textareaRef,
    blocksRef,
    getPendingBody,
    commit,
    onSelectionScopeChange
  });

  const updateSlashFromCursor = useCallback(
    (value: string, el: HTMLTextAreaElement) => {
      const ctx = getSlashCommandContext(value, el.selectionStart, el.selectionEnd, { allowInline: true });
      if (!ctx) {
        setSlash(prev => (prev.open ? CLOSED_SLASH : prev));
        return;
      }
      const items = filterSlashCommands(ctx.query, {
        context: activeEditRef.current?.mode === "empty" ? "empty" : "block",
        recentIds: loadRecentSlashCommands(),
        aiAvailable: isAiAvailable
      });
      setSlash({
        open: true,
        query: ctx.query,
        start: ctx.start,
        end: ctx.end,
        items,
        activeIndex: 0,
        position: computeSlashPosition(el)
      });
    },
    [isAiAvailable]
  );

  const openBlock = useCallback(
    (idx: number, opts?: { focusCell?: TableFocusCell | null; sourceBlocks?: readonly MarkdownBlock[] }) => {
      const edit = activeEditRef.current;
      if (edit && edit.mode === "block" && edit.index === idx) return;
      if (edit) commit();
      const list = opts?.sourceBlocks ?? blocksRef.current;
      const target = list[idx];
      if (!target) return;

      const parsedTable = parseMarkdownTable(target.raw);
      if (parsedTable) {
        setActiveEdit({
          mode: "block",
          index: idx,
          value: target.raw.replace(/\n+$/, ""),
          editorKind: "table",
          tableState: parsedTable,
          tableRawMode: false,
          focusCell: opts?.focusCell ?? null
        });
        return;
      }

      const mermaidDef = extractMermaidDef(target.raw);
      if (mermaidDef !== null) {
        setActiveEdit({
          mode: "block",
          index: idx,
          value: mermaidDef,
          editorKind: "mermaid"
        });
        return;
      }

      setActiveEdit({
        mode: "block",
        index: idx,
        value: target.raw.replace(/\n+$/, ""),
        editorKind: "text"
      });
    },
    [commit]
  );

  const openAppend = useCallback(
    (initialValue = "") => {
      if (activeEditRef.current) commit();
      const isEmpty = !getPendingBody().trim();
      setActiveEdit({
        mode: isEmpty ? "empty" : "append",
        index: blocksRef.current.length,
        value: initialValue,
        editorKind: "text"
      });
    },
    [commit, getPendingBody]
  );

  const insertSpecialBlock = useCallback(
    (snippetId: "table" | "mindmap" | "flowchart" | "chart", overrideEdit?: ActiveEdit | null) => {
      closeSlash();
      const snippetText =
        snippetId === "table"
          ? serializeMarkdownTable(createDefaultTable(2, 2))
          : getSlashInsertionSnippet(snippetId)?.text ?? "";
      if (!snippetText) return;

      const note = activeNoteRef.current;
      const pendingBody = getPendingBody();
      const edit = overrideEdit !== undefined ? overrideEdit : activeEditRef.current;
      const { nextBody, targetBlockIdx } = insertSpecialBlockIntoBody({
        blocks: blocksRef.current,
        edit,
        noteBody: pendingBody,
        snippetText,
        kind: snippetId === "table" ? "table" : "mermaid"
      });

      const nextBlocks = parseBlocks(nextBody);
      blocksRef.current = nextBlocks;
      lastCommittedRef.current = { noteId: note.id, body: nextBody };
      activeEditRef.current = null;
      setActiveEdit(null);
      updateNoteBody(note.id, nextBody, { immediate: true });
      openBlock(targetBlockIdx, {
        focusCell: snippetId === "table" ? { row: -1, col: 0 } : null,
        sourceBlocks: nextBlocks
      });
    },
    [closeSlash, getPendingBody, openBlock, updateNoteBody]
  );

  const applySnippet = useCallback(
    (snippetText: string, caretOffset?: number, replaceRange?: { start: number; end: number }) => {
      const edit = activeEditRef.current;
      if (!edit) {
        const base = getPendingBody().trimEnd();
        const nextBody = base ? `${base}\n\n${snippetText}\n` : `${snippetText}\n`;
        lastCommittedRef.current = { noteId: activeNoteRef.current.id, body: nextBody };
        updateNoteBody(activeNoteRef.current.id, nextBody, { immediate: true });
        return;
      }
      const el = textareaRef.current;
      const start = replaceRange ? replaceRange.start : (el?.selectionStart ?? edit.value.length);
      const end = replaceRange ? replaceRange.end : (el?.selectionEnd ?? edit.value.length);
      const nextVal = edit.value.slice(0, start) + snippetText + edit.value.slice(end);
      setActiveEdit({ ...edit, value: nextVal });
      const nextCaret = start + (caretOffset ?? snippetText.length);
      focusTextareaRange(textareaRef.current, nextCaret);
    },
    [getPendingBody, updateNoteBody]
  );

  const executeSlashItem = useCallback(
    (item: SlashCommand) => {
      recordRecentSlashCommand(item.id);
      const currentSlash = slashRef.current;
      const edit = activeEditRef.current;
      const range = currentSlash.open ? { start: currentSlash.start, end: currentSlash.end } : undefined;
      closeSlash();

      if (item.kind === "ai" && item.aiAction) {
        const stripped = range && edit ? stripSlashQuery(edit.value, range) : edit?.value ?? "";
        const freshBody = edit ? commit({ value: stripped, skipSlashStrip: true }) : getPendingBody();
        onRunAiAction?.(item.aiAction, null, freshBody);
        return;
      }

      if (item.id === "table" || item.id === "mindmap" || item.id === "flowchart" || item.id === "chart") {
        const stripped = range && edit ? stripSlashQuery(edit.value, range) : edit?.value ?? "";
        const nextEdit = edit ? { ...edit, value: stripped } : null;
        insertSpecialBlock(item.id, nextEdit);
        return;
      }

      const snippet = getSlashInsertionSnippet(item.id);
      if (!snippet) return;
      applySnippet(snippet.text, snippet.caretOffset, range);
    },
    [applySnippet, closeSlash, commit, getPendingBody, insertSpecialBlock, onRunAiAction]
  );

  const applyCommand = useCallback(
    (command: ToolbarCommand) => {
      if (command.kind === "insertBlock") {
        insertSpecialBlock(command.snippetId);
        return;
      }

      if (command.kind === "slash") {
        if (!activeEditRef.current) {
          openAppend("/");
          requestAnimationFrame(() => focusTextareaRange(textareaRef.current, 1, 1, el => updateSlashFromCursor("/", el)));
        } else if (!activeEditRef.current.editorKind || activeEditRef.current.editorKind === "text") {
          const el = textareaRef.current;
          const edit = activeEditRef.current;
          const { nextValue, nextCaret } = computeSlashInsert(edit.value, el?.selectionStart ?? edit.value.length, el?.selectionEnd ?? edit.value.length);
          setActiveEdit({ ...edit, value: nextValue });
          focusTextareaRange(textareaRef.current, nextCaret, nextCaret, target => updateSlashFromCursor(nextValue, target));
        }
        return;
      }

      if (activeEditRef.current && activeEditRef.current.editorKind && activeEditRef.current.editorKind !== "text") {
        return;
      }

      if (!activeEditRef.current) {
        const res = applySyntaxActionToText("", 0, 0, command);
        openAppend(res.value);
        requestAnimationFrame(() => focusTextareaRange(textareaRef.current, res.selStart, res.selEnd));
        return;
      }

      const el = textareaRef.current;
      const edit = activeEditRef.current;
      const res = applySyntaxActionToText(
        edit.value,
        el?.selectionStart ?? edit.value.length,
        el?.selectionEnd ?? edit.value.length,
        command
      );
      setActiveEdit({ ...edit, value: res.value });
      focusTextareaRange(textareaRef.current, res.selStart, res.selEnd);
    },
    [insertSpecialBlock, openAppend, updateSlashFromCursor]
  );

  useImperativeHandle(
    ref,
    () => ({
      commit: () => commit(),
      applyCommand,
      focusStart: () => (blocksRef.current.length === 0 ? openAppend("") : openBlock(0)),
      getSelectionScope: () => readSelectionScope(true),
      getActiveTextarea: () => textareaRef.current
    }),
    [applyCommand, commit, openAppend, openBlock, readSelectionScope]
  );

  const handleToggleTask = useCallback(
    (blockIdx: number, cbIdx: number, checked: boolean) => {
      const target = blocksRef.current[blockIdx];
      if (!target) return;
      const updated = toggleTaskCheckboxInMarkdown(target.raw, cbIdx, checked);
      const nextBody = replaceBlockRaw(blocksRef.current, blockIdx, updated);
      updateNoteBody(activeNote.id, nextBody, { immediate: true });
    },
    [activeNote.id, updateNoteBody]
  );

  const renderTextEditor = (value: string, placeholder: string) => (
    <ActiveBlockEditor
      textareaRef={textareaRef}
      value={value}
      placeholder={placeholder}
      slash={slash}
      onValueChange={val => setActiveEdit(prev => (prev ? { ...prev, value: val } : prev))}
      onCursorCheck={updateSlashFromCursor}
      onSlashMove={delta =>
        setSlash(prev => ({ ...prev, activeIndex: prev.items.length ? (prev.activeIndex + delta + prev.items.length) % prev.items.length : 0 }))
      }
      onSlashExecute={executeSlashItem}
      onSlashClose={closeSlash}
      onCommit={() => commit()}
    />
  );

  const isEmptyNote = blocks.length === 0 && !activeEdit;

  return (
    <main className="flex-1 overflow-y-auto bg-canvas">
      <div id="pnr-note-document" className="mx-auto w-full py-8 pb-24 px-5" style={{ maxWidth: "calc(var(--measure) + 2.5rem)" }}>
        {isEmptyNote ? (
          <EmptyNotePrompt
            onStartWriting={() => openAppend("")}
            onOpenSamples={onOpenSamples}
            onInsertTable={() => insertSpecialBlock("table", null)}
          />
        ) : (
          <div className="flex flex-col gap-1">
            {blocks.map((block, idx) => {
              if (activeEdit?.mode === "block" && activeEdit.index === idx) {
                if (
                  (activeEdit.editorKind === "table" && activeEdit.tableState) ||
                  activeEdit.editorKind === "mermaid"
                ) {
                  return (
                    <ActiveSpecialBlock
                      key={block.id}
                      activeEdit={activeEdit}
                      setActiveEdit={setActiveEdit}
                      onCommit={commit}
                      onCancelMermaid={() => {
                        activeEditRef.current = null;
                        setActiveEdit(null);
                      }}
                    />
                  );
                }

                return <div key={block.id}>{renderTextEditor(activeEdit.value, "Write Markdown…")}</div>;
              }

              return (
                <MarkdownBlockView
                  key={block.id}
                  blockIdx={idx}
                  raw={block.raw}
                  themeKey={themeKey}
                  onClickEdit={i => openBlock(i)}
                  onToggleTask={handleToggleTask}
                  onMermaidExported={ok =>
                    notify({ level: ok ? "success" : "error", message: ok ? "Exported diagram SVG." : "Could not export diagram SVG." })
                  }
                />
              );
            })}

            {activeEdit && (activeEdit.mode === "append" || activeEdit.mode === "empty") ? (
              renderTextEditor(activeEdit.value, "Write Markdown or type / for commands…")
            ) : (
              <button
                type="button"
                onClick={() => openAppend("")}
                aria-label="Add a new block"
                className="mt-4 w-full min-h-[72px] rounded-lg text-left px-2.5 -mx-2.5 py-2 text-[13.5px] text-muted hover:text-ink hover:bg-panel-hover/25 transition-colors flex items-start cursor-text"
              >
                <span className="opacity-70">Click to continue writing…</span>
              </button>
            )}
          </div>
        )}
      </div>

      <SlashMenu
        open={slash.open}
        items={slash.items}
        activeIndex={slash.activeIndex}
        position={slash.position}
        onSelect={executeSlashItem}
        onHover={idx => setSlash(prev => ({ ...prev, activeIndex: idx }))}
      />
    </main>
  );
});
