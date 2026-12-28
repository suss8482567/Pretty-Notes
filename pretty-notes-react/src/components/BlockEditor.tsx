import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  replaceBlockRaw,
  toggleTaskCheckboxInMarkdown
} from "../core/editor/markdown-blocks.ts";
import type { MarkdownBlock } from "../core/editor/markdown-blocks.ts";
import { getSlashCommandContext } from "../core/editor/list-editing.ts";
import { clearMermaidSvgCache } from "../core/editor/preview.ts";
import {
  filterSlashCommands,
  getSlashInsertionSnippet,
  loadRecentSlashCommands,
  recordRecentSlashCommand,
  stripSlashQuery
} from "../core/editor/slash-commands.ts";
import type { SlashCommand } from "../core/editor/slash-commands.ts";
import type { AiActionId } from "../core/ai/prompts.ts";
import { resolveSelectionScope } from "../core/diff/selection-range.ts";
import type { SelectionScope } from "../core/diff/selection-range.ts";
import { useAi, useAppearance, useNotes, useNotifications } from "../state/index.ts";
import { applySyntaxActionToText } from "../state/note-helpers.ts";
import { ActiveBlockEditor } from "./ActiveBlockEditor.tsx";
import {
  autoSizeTextarea,
  CLOSED_SLASH,
  computeSlashPosition,
  parseBlocks
} from "./block-editor-helpers.ts";
import type { ActiveEdit, SlashState } from "./block-editor-helpers.ts";
import type { ToolbarCommand } from "./FormattingToolbar.tsx";
import { MarkdownBlockView } from "./MarkdownBlockView.tsx";
import { SlashMenu } from "./SlashMenu.tsx";
import { Icon } from "./icons.tsx";

export interface BlockEditorHandle {
  commit: () => void;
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
    onRunAiAction?: (action: AiActionId, scope: SelectionScope | null) => void;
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
  const blocksRef = useRef<MarkdownBlock[]>([]);
  const prevNoteIdRef = useRef(activeNote.id);
  const prevThemeKeyRef = useRef(themeKey);

  if (prevThemeKeyRef.current !== themeKey) {
    prevThemeKeyRef.current = themeKey;
    clearMermaidSvgCache();
  }

  const blocks = useMemo(() => parseBlocks(activeNote.body), [activeNote.body]);
  blocksRef.current = blocks;

  useEffect(() => {
    const editing = activeEdit !== null;
    onEditingChange(editing);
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
    if (activeEdit && textareaRef.current) {
      autoSizeTextarea(textareaRef.current);
      textareaRef.current.focus();
    }
  }, [activeEdit?.mode, activeEdit?.index]);

  const closeSlash = useCallback(() => setSlash(CLOSED_SLASH), []);

  const commit = useCallback(() => {
    const edit = activeEditRef.current;
    if (!edit) return;
    closeSlash();

    const cleaned = slash.open
      ? stripSlashQuery(edit.value, { start: slash.start, end: slash.end })
      : edit.value;

    let nextBody = activeNote.body;
    if (edit.mode === "block") {
      nextBody = replaceBlockRaw(blocksRef.current, edit.index, cleaned);
    } else if (edit.mode === "append") {
      const trimmed = cleaned.trimEnd();
      if (trimmed) {
        const base = activeNote.body.trimEnd();
        nextBody = base ? `${base}\n\n${trimmed}\n` : `${trimmed}\n`;
      }
    } else {
      nextBody = cleaned;
    }

    setActiveEdit(null);
    if (nextBody !== activeNote.body) {
      updateNoteBody(activeNote.id, nextBody, { immediate: true });
    }
  }, [activeNote.body, activeNote.id, closeSlash, slash, updateNoteBody]);

  useEffect(() => {
    if (!activeEdit) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest("#pnr-active-block") ||
        target.closest("#pnr-toolbar") ||
        target.closest("#pnr-slash-menu")
      ) {
        return;
      }
      commit();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [activeEdit, commit]);

  const updateSlashFromCursor = useCallback(
    (value: string, el: HTMLTextAreaElement) => {
      const ctx = getSlashCommandContext(value, el.selectionStart, el.selectionEnd, {
        allowInline: true
      });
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
    (idx: number) => {
      const edit = activeEditRef.current;
      if (edit && edit.mode === "block" && edit.index === idx) return;
      if (edit) commit();
      const target = blocksRef.current[idx];
      if (!target) return;
      setActiveEdit({
        mode: "block",
        index: idx,
        value: target.raw.replace(/\n+$/, "")
      });
    },
    [commit]
  );

  const openAppend = useCallback(
    (initialValue = "") => {
      const edit = activeEditRef.current;
      if (edit) commit();
      const isEmpty = !activeNote.body.trim();
      setActiveEdit({
        mode: isEmpty ? "empty" : "append",
        index: blocksRef.current.length,
        value: initialValue
      });
    },
    [activeNote.body, commit]
  );

  const applySnippet = useCallback(
    (snippetText: string, caretOffset?: number, replaceRange?: { start: number; end: number }) => {
      const edit = activeEditRef.current;
      if (!edit) {
        const base = activeNote.body.trimEnd();
        const nextBody = base ? `${base}\n\n${snippetText}\n` : `${snippetText}\n`;
        updateNoteBody(activeNote.id, nextBody, { immediate: true });
        return;
      }
      const el = textareaRef.current;
      const start = replaceRange ? replaceRange.start : (el?.selectionStart ?? edit.value.length);
      const end = replaceRange ? replaceRange.end : (el?.selectionEnd ?? edit.value.length);
      const nextVal = edit.value.slice(0, start) + snippetText + edit.value.slice(end);
      setActiveEdit({ ...edit, value: nextVal });
      const nextCaret = start + (caretOffset ?? snippetText.length);
      requestAnimationFrame(() => {
        if (!textareaRef.current) return;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCaret, nextCaret);
        autoSizeTextarea(textareaRef.current);
      });
    },
    [activeNote.body, activeNote.id, updateNoteBody]
  );

  const executeSlashItem = useCallback(
    (item: SlashCommand) => {
      recordRecentSlashCommand(item.id);
      const range = slash.open ? { start: slash.start, end: slash.end } : undefined;
      closeSlash();

      if (item.kind === "ai" && item.aiAction) {
        if (range && activeEditRef.current) {
          const stripped = stripSlashQuery(activeEditRef.current.value, range);
          setActiveEdit({ ...activeEditRef.current, value: stripped });
        }
        const action = item.aiAction;
        requestAnimationFrame(() => {
          commit();
          onRunAiAction?.(action, null);
        });
        return;
      }

      const snippet = getSlashInsertionSnippet(item.id);
      if (!snippet) return;
      applySnippet(snippet.text, snippet.caretOffset, range);
    },
    [applySnippet, closeSlash, commit, onRunAiAction, slash.end, slash.open, slash.start]
  );

  const applyCommand = useCallback(
    (command: ToolbarCommand) => {
      if (command.kind === "insertBlock") {
        const snippet = getSlashInsertionSnippet(command.snippetId);
        if (!snippet) return;
        if (activeEditRef.current) applySnippet(`\n\n${snippet.text}`, snippet.text.length + 2);
        else applySnippet(snippet.text);
        return;
      }

      if (command.kind === "slash") {
        if (!activeEditRef.current) {
          openAppend("/");
          requestAnimationFrame(() => {
            if (!textareaRef.current) return;
            textareaRef.current.focus();
            textareaRef.current.setSelectionRange(1, 1);
            updateSlashFromCursor("/", textareaRef.current);
          });
        } else {
          const el = textareaRef.current;
          const edit = activeEditRef.current;
          const pos = el?.selectionStart ?? edit.value.length;
          const needSpace = pos > 0 && !/\s/.test(edit.value[pos - 1]);
          const ins = needSpace ? " /" : "/";
          const nextVal = edit.value.slice(0, pos) + ins + edit.value.slice(el?.selectionEnd ?? pos);
          const nextPos = pos + ins.length;
          setActiveEdit({ ...edit, value: nextVal });
          requestAnimationFrame(() => {
            if (!textareaRef.current) return;
            textareaRef.current.focus();
            textareaRef.current.setSelectionRange(nextPos, nextPos);
            autoSizeTextarea(textareaRef.current);
            updateSlashFromCursor(nextVal, textareaRef.current);
          });
        }
        return;
      }

      if (!activeEditRef.current) {
        const res = applySyntaxActionToText("", 0, 0, command);
        openAppend(res.value);
        requestAnimationFrame(() => {
          textareaRef.current?.setSelectionRange(res.selStart, res.selEnd);
        });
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
      requestAnimationFrame(() => {
        if (!textareaRef.current) return;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(res.selStart, res.selEnd);
        autoSizeTextarea(textareaRef.current);
      });
    },
    [applySnippet, openAppend, updateSlashFromCursor]
  );

  const readSelectionScope = useCallback((): SelectionScope | null => {
    const ta = textareaRef.current;
    const edit = activeEditRef.current;
    if (ta && edit && document.activeElement === ta && ta.selectionEnd > ta.selectionStart) {
      const selected = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (selected.trim()) {
        if (edit.mode === "block") {
          const block = blocksRef.current[edit.index];
          let blockStart = 0;
          for (let i = 0; i < edit.index; i++) blockStart += blocksRef.current[i]?.raw.length ?? 0;
          return resolveSelectionScope({
            fullBody: activeNote.body,
            selectedText: selected,
            blockStart,
            blockRaw: block?.raw ?? null
          });
        }
        return resolveSelectionScope({
          fullBody: activeNote.body,
          selectedText: selected
        });
      }
    }
    const sel = window.getSelection?.();
    const docEl = document.getElementById("pnr-note-document");
    if (!sel || sel.isCollapsed || !docEl) return null;
    const selectedText = sel.toString();
    if (!selectedText.trim()) return null;
    if (!docEl.contains(sel.anchorNode) && !docEl.contains(sel.focusNode)) return null;
    return resolveSelectionScope({
      fullBody: activeNote.body,
      selectedText
    });
  }, [activeNote.body]);

  useEffect(() => {
    if (!onSelectionScopeChange) return;
    const onSelectionChange = () => {
      onSelectionScopeChange(readSelectionScope());
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, [onSelectionScopeChange, readSelectionScope]);

  useImperativeHandle(
    ref,
    () => ({
      commit,
      applyCommand,
      focusStart: () => {
        if (blocksRef.current.length === 0) openAppend("");
        else openBlock(0);
      },
      getSelectionScope: readSelectionScope,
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

  const renderActiveEditor = (value: string, placeholder: string) => (
    <ActiveBlockEditor
      textareaRef={textareaRef}
      value={value}
      placeholder={placeholder}
      slash={slash}
      onValueChange={val => setActiveEdit(prev => (prev ? { ...prev, value: val } : prev))}
      onCursorCheck={updateSlashFromCursor}
      onSlashMove={delta =>
        setSlash(prev => ({
          ...prev,
          activeIndex: prev.items.length
            ? (prev.activeIndex + delta + prev.items.length) % prev.items.length
            : 0
        }))
      }
      onSlashExecute={executeSlashItem}
      onSlashClose={closeSlash}
      onCommit={commit}
    />
  );

  const isEmptyNote = blocks.length === 0 && !activeEdit;

  return (
    <main className="flex-1 overflow-y-auto bg-canvas">
      <div
        id="pnr-note-document"
        className="mx-auto w-full py-8 pb-24 px-5"
        style={{ maxWidth: "calc(var(--measure) + 2.5rem)" }}
      >
        {isEmptyNote ? (
          <div className="py-16 max-w-md">
            <h1 className="font-serif text-2xl font-semibold tracking-tight text-ink">
              Start a fresh note
            </h1>
            <p className="mt-2 text-[15px] text-muted leading-relaxed">
              Write plain Markdown, type <code className="font-mono text-[13px] px-1 py-0.5 rounded bg-panel-alt">/</code> for headings, lists, tables, and diagrams, or load a sample note to explore.
            </p>
            <div className="mt-6 flex items-center gap-3">
              <button
                type="button"
                onClick={() => openAppend("")}
                className="h-9 px-4 inline-flex items-center gap-2 rounded-lg bg-accent text-accent-ink text-[13.5px] font-medium hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Icon name="edit" className="w-4 h-4" />
                <span>Start writing</span>
              </button>
              <button
                type="button"
                onClick={onOpenSamples}
                className="h-9 px-4 inline-flex items-center gap-2 rounded-lg text-[13.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
              >
                <Icon name="flask" className="w-4 h-4" />
                <span>Sample notes</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {blocks.map((block, idx) =>
              activeEdit?.mode === "block" && activeEdit.index === idx ? (
                <div key={block.id}>{renderActiveEditor(activeEdit.value, "Write Markdown…")}</div>
              ) : (
                <MarkdownBlockView
                  key={block.id}
                  blockIdx={idx}
                  raw={block.raw}
                  themeKey={themeKey}
                  onClickEdit={openBlock}
                  onToggleTask={handleToggleTask}
                  onMermaidExported={ok =>
                    notify({
                      level: ok ? "success" : "error",
                      message: ok ? "Exported diagram SVG." : "Could not export diagram SVG."
                    })
                  }
                />
              )
            )}

            {activeEdit && (activeEdit.mode === "append" || activeEdit.mode === "empty") ? (
              renderActiveEditor(activeEdit.value, "Write Markdown or type / for commands…")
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
