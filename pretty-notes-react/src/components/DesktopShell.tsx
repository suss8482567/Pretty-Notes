import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { SELECTION_SCOPED_ACTIONS } from "../core/ai/prompts.ts";
import type { AiActionId } from "../core/ai/prompts.ts";
import type { SamplePreset } from "../core/data/samples.ts";
import type { TemplateItem } from "../core/data/templates.ts";
import { reverifySelectionScope } from "../core/diff/selection-range.ts";
import type { SelectionScope } from "../core/diff/selection-range.ts";
import { useAi, useAppearance, useNotes, useNotifications } from "../state/index.ts";
import { stepNoteId } from "../state/note-helpers.ts";
import { AiActionBar } from "./AiActionBar.tsx";
import { AiResultPanel } from "./AiResultPanel.tsx";
import { BlockEditor } from "./BlockEditor.tsx";
import type { BlockEditorHandle } from "./BlockEditor.tsx";
import { CustomPromptDialog } from "./CustomPromptDialog.tsx";
import { DiffReviewPanel } from "./DiffReviewPanel.tsx";
import { FormattingToolbar } from "./FormattingToolbar.tsx";
import type { ToolbarCommand } from "./FormattingToolbar.tsx";
import { NotesRail } from "./NotesRail.tsx";
import { SampleNotesDialog } from "./SampleNotesDialog.tsx";
import { CLOSED_SELECTION_MENU, SelectionToolbox } from "./SelectionToolbox.tsx";
import type { SelectionMenuState } from "./SelectionToolbox.tsx";
import { TemplatesDialog } from "./TemplatesDialog.tsx";
import { TopBar } from "./TopBar.tsx";

export function DesktopShell() {
  const { appearance, toggleSidebar } = useAppearance();
  const { notes, activeNote, activeNoteId, selectNote, createNote, applySamplePreset } = useNotes();
  const { notify } = useNotifications();
  const { task, review, runAiAction } = useAi();

  const [searchQuery, setSearchQuery] = useState("");
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [customPromptOpen, setCustomPromptOpen] = useState(false);
  const [isEditingBlock, setIsEditingBlock] = useState(false);
  const [selectionScope, setSelectionScope] = useState<SelectionScope | null>(null);
  const [selectionMenu, setSelectionMenu] = useState<SelectionMenuState>(CLOSED_SELECTION_MENU);

  const editorRef = useRef<BlockEditorHandle>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const nativeMenuBypassUntilRef = useRef(0);
  const menuScopeRef = useRef<SelectionScope | null>(null);

  const isReviewStage = (task.busy && task.streamingReview) || review.isReviewing;

  const handleSelectNote = useCallback(
    (noteId: string) => {
      editorRef.current?.commit();
      setSelectionMenu(CLOSED_SELECTION_MENU);
      setSelectionScope(null);
      selectNote(noteId);
    },
    [selectNote]
  );

  const handleCreateNote = useCallback(() => {
    editorRef.current?.commit();
    setSelectionMenu(CLOSED_SELECTION_MENU);
    setSelectionScope(null);
    createNote();
    requestAnimationFrame(() => editorRef.current?.focusStart());
  }, [createNote]);

  const handleToolbarCommand = useCallback((cmd: ToolbarCommand) => {
    editorRef.current?.applyCommand(cmd);
  }, []);

  const handleDoneEditing = useCallback(() => {
    editorRef.current?.commit();
  }, []);

  const handlePickPreset = useCallback(
    (preset: SamplePreset, openInNew: boolean) => {
      editorRef.current?.commit();
      applySamplePreset(preset, openInNew);
    },
    [applySamplePreset]
  );

  const handleInsertTemplate = useCallback(
    (template: TemplateItem) => {
      editorRef.current?.insertTextAtCursor(template.body);
      notify({
        level: "success",
        message: `Inserted "${template.name}" into note.`
      });
    },
    [notify]
  );

  const handleNewNoteFromTemplate = useCallback(
    (template: TemplateItem) => {
      editorRef.current?.commit();
      setSelectionMenu(CLOSED_SELECTION_MENU);
      setSelectionScope(null);
      createNote({ body: template.body });
      notify({
        level: "success",
        message: `Created note from "${template.name}".`
      });
      requestAnimationFrame(() => editorRef.current?.focusStart());
    },
    [createNote, notify]
  );

  const handleRunAi = useCallback(
    (action: AiActionId, explicitScope?: SelectionScope | null, extraParam?: string, explicitBody?: string) => {
      const scopeCandidate =
        explicitScope !== undefined
          ? explicitScope
          : SELECTION_SCOPED_ACTIONS.has(action)
            ? editorRef.current?.getSelectionScope() ?? selectionScope
            : null;
      const effectiveScope = SELECTION_SCOPED_ACTIONS.has(action) ? scopeCandidate : null;
      setSelectionMenu(CLOSED_SELECTION_MENU);
      const freshBody = explicitBody !== undefined ? explicitBody : (editorRef.current?.commit() ?? activeNote.body);
      if (effectiveScope && reverifySelectionScope(freshBody, effectiveScope)) {
        window.getSelection?.()?.removeAllRanges?.();
        setSelectionScope(null);
      }
      void runAiAction({
        action,
        noteId: activeNote.id,
        noteBody: freshBody,
        extraParam,
        scope: effectiveScope
      });
    },
    [activeNote.body, activeNote.id, runAiAction, selectionScope]
  );

  const handleContextMenu = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      if (isReviewStage) return;
      if (e.shiftKey || Date.now() < nativeMenuBypassUntilRef.current) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest("#pnr-note-document")) return;

      e.preventDefault();
      const scope = editorRef.current?.getSelectionScope() ?? null;
      menuScopeRef.current = scope;
      const ta = editorRef.current?.getActiveTextarea() ?? null;
      const isEditable = Boolean(ta && target === ta);

      setSelectionMenu({
        open: true,
        x: e.clientX,
        y: e.clientY,
        hasSelection: Boolean(scope),
        isEditable,
        wordCount: scope?.wordCount ?? 0
      });
    },
    [isReviewStage]
  );

  const handleMenuCopy = useCallback(async () => {
    const scope = menuScopeRef.current;
    const text = scope?.text || window.getSelection?.()?.toString() || "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      document.execCommand?.("copy");
    }
  }, []);

  const handleMenuCut = useCallback(() => {
    const ta = editorRef.current?.getActiveTextarea();
    if (!ta) return;
    ta.focus();
    document.execCommand?.("cut");
  }, []);

  const handleMenuPaste = useCallback(async () => {
    const ta = editorRef.current?.getActiveTextarea();
    if (!ta) return;
    ta.focus();
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        const start = ta.selectionStart ?? ta.value.length;
        const end = ta.selectionEnd ?? start;
        ta.setRangeText(text, start, end, "end");
        ta.dispatchEvent(new Event("input", { bubbles: true }));
      }
    } catch {
      notify({ message: "Use Ctrl/Cmd+V to paste here.", level: "info" });
    }
  }, [notify]);

  const handleMenuSelectAll = useCallback(() => {
    const ta = editorRef.current?.getActiveTextarea();
    if (ta && document.activeElement === ta) {
      ta.select();
      return;
    }
    const docEl = document.getElementById("pnr-note-document");
    if (!docEl) return;
    const range = document.createRange();
    range.selectNodeContents(docEl);
    const sel = window.getSelection?.();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, []);

  const handleBypassNative = useCallback(() => {
    nativeMenuBypassUntilRef.current = Date.now() + 12_000;
    notify({ message: "Right-click again within 12s for the browser menu.", level: "info" });
  }, [notify]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === "\\") {
        e.preventDefault();
        toggleSidebar();
        return;
      }
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!appearance.sidebarOpen) toggleSidebar();
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        const nextId = stepNoteId(notes, activeNoteId, e.key === "ArrowDown" ? 1 : -1);
        if (nextId && nextId !== activeNoteId) handleSelectNote(nextId);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeNoteId, appearance.sidebarOpen, handleSelectNote, notes, toggleSidebar]);

  return (
    <div className="h-dvh w-full flex overflow-hidden bg-canvas text-ink">
      <NotesRail
        open={appearance.sidebarOpen}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchInputRef={searchInputRef}
        onSelectNote={handleSelectNote}
        onCreateNote={handleCreateNote}
        onOpenSamples={() => setSamplesOpen(true)}
        onOpenTemplates={() => setTemplatesOpen(true)}
      />

      <div
        className="flex-1 min-w-0 h-dvh flex flex-col overflow-hidden"
        onContextMenu={handleContextMenu}
      >
        <TopBar
          onOpenSamples={() => setSamplesOpen(true)}
          onOpenTemplates={() => setTemplatesOpen(true)}
        />
        {!isReviewStage && (
          <FormattingToolbar
            isEditing={isEditingBlock}
            onCommand={handleToolbarCommand}
            onDoneEditing={handleDoneEditing}
          />
        )}

        {isReviewStage ? (
          <DiffReviewPanel />
        ) : (
          <BlockEditor
            ref={editorRef}
            onOpenSamples={() => setSamplesOpen(true)}
            onOpenTemplates={() => setTemplatesOpen(true)}
            onEditingChange={setIsEditingBlock}
            onRunAiAction={(action, scope, freshBody) => handleRunAi(action, scope, undefined, freshBody)}
            onSelectionScopeChange={setSelectionScope}
          />
        )}

        {!isReviewStage && (
          <AiActionBar
            selectionScope={selectionScope}
            onRunAction={action => handleRunAi(action)}
            onOpenCustomPrompt={() => setCustomPromptOpen(true)}
          />
        )}
      </div>

      <AiResultPanel />

      <SampleNotesDialog
        open={samplesOpen}
        onClose={() => setSamplesOpen(false)}
        onPickPreset={handlePickPreset}
      />

      <TemplatesDialog
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onInsertAtCursor={handleInsertTemplate}
        onNewNoteFromTemplate={handleNewNoteFromTemplate}
      />

      <CustomPromptDialog
        open={customPromptOpen}
        onClose={() => setCustomPromptOpen(false)}
        onSubmit={instruction => handleRunAi("custom", null, instruction)}
      />

      <SelectionToolbox
        menu={selectionMenu}
        onClose={() => setSelectionMenu(CLOSED_SELECTION_MENU)}
        onRunAi={action => handleRunAi(action, menuScopeRef.current)}
        onCopy={() => void handleMenuCopy()}
        onCut={handleMenuCut}
        onPaste={() => void handleMenuPaste()}
        onSelectAll={handleMenuSelectAll}
        onBypassNative={handleBypassNative}
      />
    </div>
  );
}
