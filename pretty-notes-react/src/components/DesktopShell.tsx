import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { SELECTION_SCOPED_ACTIONS } from "../core/ai/prompts.ts";
import type { AiActionId } from "../core/ai/prompts.ts";
import { formatAiError } from "../core/ai/runtime.ts";
import type { SamplePreset } from "../core/data/samples.ts";
import type { TemplateItem } from "../core/data/templates.ts";
import { reverifySelectionScope } from "../core/diff/selection-range.ts";
import type { SelectionScope } from "../core/diff/selection-range.ts";
import { getLayoutConfig, isLayoutId } from "../core/layouts/config.ts";
import type { LayoutSuggestion } from "../core/layouts/suggest.ts";
import {
  buildNewLayoutNotePatch,
  runApplyLayout,
  runSuggestLayout,
  useAi,
  useAppearance,
  useNotes,
  useNotifications
} from "../state/index.ts";
import { stepNoteId } from "../state/note-helpers.ts";
import { AiActionBar } from "./AiActionBar.tsx";
import { AiResultPanel } from "./AiResultPanel.tsx";
import { BlockEditor } from "./BlockEditor.tsx";
import type { BlockEditorHandle } from "./BlockEditor.tsx";
import { CustomPromptDialog } from "./CustomPromptDialog.tsx";
import { DiffReviewPanel } from "./DiffReviewPanel.tsx";
import { FormattingToolbar } from "./FormattingToolbar.tsx";
import type { ToolbarCommand } from "./FormattingToolbar.tsx";
import { LayoutBar } from "./LayoutBar.tsx";
import { runWithEditorViewTransition } from "./layout-grid-helpers.ts";
import { NotesRail } from "./NotesRail.tsx";
import { SampleNotesDialog } from "./SampleNotesDialog.tsx";
import { CLOSED_SELECTION_MENU, SelectionToolbox } from "./SelectionToolbox.tsx";
import type { SelectionMenuState } from "./SelectionToolbox.tsx";
import {
  copySelectionText,
  cutFromTextarea,
  pasteIntoTextarea,
  selectSurfaceContents
} from "./selection-clipboard.ts";
import { SettingsPanel } from "./settings/SettingsPanel.tsx";
import { useSettingsRoute } from "./settings/use-settings-route.ts";
import { SubjectLayoutGrid } from "./SubjectLayoutGrid.tsx";
import type { SubjectLayoutGridHandle } from "./SubjectLayoutGrid.tsx";
import { TemplatesDialog } from "./TemplatesDialog.tsx";
import { TopBar } from "./TopBar.tsx";

export function DesktopShell() {
  const { appearance, toggleSidebar } = useAppearance();
  const {
    notes,
    activeNote,
    activeNoteId,
    selectNote,
    createNote,
    updateNoteLayout,
    applySamplePreset
  } = useNotes();
  const { notify } = useNotifications();
  const { task, review, runAiAction } = useAi();

  const [searchQuery, setSearchQuery] = useState("");
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [customPromptOpen, setCustomPromptOpen] = useState(false);
  const [isEditingBlock, setIsEditingBlock] = useState(false);
  const [selectionScope, setSelectionScope] = useState<SelectionScope | null>(null);
  const [selectionMenu, setSelectionMenu] = useState<SelectionMenuState>(CLOSED_SELECTION_MENU);
  const [layoutEditMode, setLayoutEditMode] = useState(false);
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [layoutSuggesting, setLayoutSuggesting] = useState(false);
  const [layoutStatusText, setLayoutStatusText] = useState("");
  const [layoutSuggestion, setLayoutSuggestion] = useState<LayoutSuggestion | null>(null);

  const editorRef = useRef<BlockEditorHandle>(null);
  const layoutGridRef = useRef<SubjectLayoutGridHandle>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const nativeMenuBypassUntilRef = useRef(0);
  const menuScopeRef = useRef<SelectionScope | null>(null);

  const isLayoutActive = isLayoutId(activeNote.layout);
  const activeLayoutId = isLayoutActive ? (activeNote.layout as string) : "plain";
  const isReviewStage = (task.busy && task.streamingReview) || review.isReviewing;

  const getActiveSurface = useCallback(
    () => (isLayoutActive ? layoutGridRef.current : editorRef.current),
    [isLayoutActive]
  );

  const {
    settingsOpen,
    settingsSection,
    openSettings,
    closeSettings,
    toggleSettings
  } = useSettingsRoute({
    onBeforeOpen: () => {
      getActiveSurface()?.commit();
      setSelectionMenu(CLOSED_SELECTION_MENU);
      setSamplesOpen(false);
      setTemplatesOpen(false);
      setCustomPromptOpen(false);
    }
  });

  useEffect(() => {
    setLayoutSuggestion(null);
    setLayoutStatusText("");
    setLayoutEditMode(false);
  }, [activeNote.id]);

  const handleSelectNote = useCallback(
    (noteId: string) => {
      getActiveSurface()?.commit();
      setSelectionMenu(CLOSED_SELECTION_MENU);
      setSelectionScope(null);
      closeSettings();
      selectNote(noteId);
    },
    [closeSettings, getActiveSurface, selectNote]
  );

  const handleCreateNote = useCallback(() => {
    getActiveSurface()?.commit();
    setSelectionMenu(CLOSED_SELECTION_MENU);
    setSelectionScope(null);
    closeSettings();
    createNote();
    requestAnimationFrame(() => editorRef.current?.focusStart());
  }, [closeSettings, createNote, getActiveSurface]);

  const handleToolbarCommand = useCallback(
    (cmd: ToolbarCommand) => {
      getActiveSurface()?.applyCommand(cmd);
    },
    [getActiveSurface]
  );

  const handleDoneEditing = useCallback(() => {
    getActiveSurface()?.commit();
  }, [getActiveSurface]);

  const handlePickPreset = useCallback(
    (preset: SamplePreset, openInNew: boolean) => {
      getActiveSurface()?.commit();
      closeSettings();
      applySamplePreset(preset, openInNew);
    },
    [applySamplePreset, closeSettings, getActiveSurface]
  );

  const handleInsertTemplate = useCallback(
    (template: TemplateItem) => {
      getActiveSurface()?.insertTextAtCursor(template.body);
      notify({
        level: "success",
        message: `Inserted "${template.name}" into note.`
      });
    },
    [getActiveSurface, notify]
  );

  const handleNewNoteFromTemplate = useCallback(
    (template: TemplateItem) => {
      getActiveSurface()?.commit();
      setSelectionMenu(CLOSED_SELECTION_MENU);
      setSelectionScope(null);
      createNote({ body: template.body });
      notify({
        level: "success",
        message: `Created note from "${template.name}".`
      });
      requestAnimationFrame(() => editorRef.current?.focusStart());
    },
    [createNote, getActiveSurface, notify]
  );

  const handleApplyLayout = useCallback(
    async (targetLayoutId: string) => {
      if (layoutBusy) return;
      const freshBody = getActiveSurface()?.commit() ?? activeNote.body;
      setSelectionMenu(CLOSED_SELECTION_MENU);
      setSelectionScope(null);
      setLayoutSuggestion(null);
      setLayoutBusy(true);
      try {
        const outcome = await runApplyLayout({
          layoutId: targetLayoutId,
          noteBody: freshBody,
          headerLabels: activeNote.layoutHeaderLabels,
          onStatus: msg => setLayoutStatusText(msg)
        });
        runWithEditorViewTransition(() => {
          updateNoteLayout(activeNote.id, outcome.patch, { immediate: true });
        });
        setLayoutStatusText(outcome.statusText);
        if (outcome.layoutId === "plain") setLayoutEditMode(false);
        notify({
          level: outcome.toastLevel,
          title: outcome.toastTitle,
          message: outcome.toastMessage,
          dedupeKey: "layout-apply"
        });
        if (outcome.aiError) {
          notify({
            level: "error",
            title: "AI unavailable",
            message: formatAiError(outcome.aiError),
            details: outcome.aiDebug || undefined,
            action: { label: "Open Settings", onClick: () => openSettings("sec-ai-backend") }
          });
        }
      } catch (err) {
        setLayoutStatusText("Could not apply layout");
        notify({
          level: "error",
          title: "Layout failed",
          message: err instanceof Error ? err.message : "Could not apply layout.",
          dedupeKey: "layout-apply-error"
        });
      } finally {
        setLayoutBusy(false);
      }
    },
    [activeNote.body, activeNote.id, activeNote.layoutHeaderLabels, getActiveSurface, layoutBusy, notify, openSettings, updateNoteLayout]
  );

  const handleNewLayoutNote = useCallback(
    (targetLayoutId: string) => {
      getActiveSurface()?.commit();
      setSelectionMenu(CLOSED_SELECTION_MENU);
      setSelectionScope(null);
      setLayoutSuggestion(null);
      const patch = buildNewLayoutNotePatch(targetLayoutId);
      const layoutCfg = getLayoutConfig(patch.layoutId);
      runWithEditorViewTransition(() => {
        createNote({
          body: patch.body,
          layout: patch.layoutId,
          layoutAssignments: patch.layoutAssignments,
          layoutHeaderLabels: patch.layoutHeaderLabels
        });
      });
      notify({
        level: "success",
        title: "Layout note created",
        message: patch.layoutId === "plain" ? "Created a plain note." : `Created a ${layoutCfg.name} note.`
      });
    },
    [createNote, getActiveSurface, notify]
  );

  const handleSuggestLayout = useCallback(async () => {
    if (layoutBusy || layoutSuggesting) return;
    const freshBody = getActiveSurface()?.commit() ?? activeNote.body;
    if (!freshBody.trim()) {
      notify({
        level: "warning",
        message: "Write some text first so Pretty notes can suggest a layout.",
        dedupeKey: "layout-suggest-empty"
      });
      return;
    }
    setLayoutSuggesting(true);
    try {
      const result = await runSuggestLayout({
        markdown: freshBody,
        onStatus: msg => setLayoutStatusText(msg)
      });
      if (result.best) {
        setLayoutSuggestion(result.best);
        setLayoutStatusText(
          result.best.layoutId === activeLayoutId
            ? `${result.best.name} already fits best`
            : `Suggested: ${result.best.name}`
        );
      } else {
        setLayoutSuggestion(null);
        setLayoutStatusText("No strong match; try a layout from the list");
        notify({
          level: "info",
          message: "This note stays great in Plain, or choose any layout from the menu.",
          dedupeKey: "layout-suggest-none"
        });
      }
      if (result.aiError) {
        notify({
          level: "error",
          title: "AI unavailable",
          message: formatAiError(result.aiError),
          details: result.aiDebug || undefined,
          action: { label: "Open Settings", onClick: () => openSettings("sec-ai-backend") }
        });
      }
    } catch (err) {
      setLayoutStatusText("Could not suggest layout");
      notify({
        level: "error",
        title: "Layout suggestion failed",
        message: err instanceof Error ? err.message : "Could not suggest a layout.",
        dedupeKey: "layout-suggest-error"
      });
    } finally {
      setLayoutSuggesting(false);
    }
  }, [activeLayoutId, activeNote.body, getActiveSurface, layoutBusy, layoutSuggesting, notify, openSettings]);

  const handleRunAi = useCallback(
    (action: AiActionId, explicitScope?: SelectionScope | null, extraParam?: string, explicitBody?: string) => {
      const surface = getActiveSurface();
      const scopeCandidate =
        explicitScope !== undefined
          ? explicitScope
          : SELECTION_SCOPED_ACTIONS.has(action)
            ? surface?.getSelectionScope() ?? selectionScope
            : null;
      const effectiveScope = SELECTION_SCOPED_ACTIONS.has(action) ? scopeCandidate : null;
      setSelectionMenu(CLOSED_SELECTION_MENU);
      const freshBody = explicitBody !== undefined ? explicitBody : (surface?.commit() ?? activeNote.body);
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
    [activeNote.body, activeNote.id, getActiveSurface, runAiAction, selectionScope]
  );

  const handleContextMenu = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      if (isReviewStage) return;
      if (e.shiftKey || Date.now() < nativeMenuBypassUntilRef.current) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest("#pnr-note-document, #pnr-layout-grid")) return;

      e.preventDefault();
      const surface = getActiveSurface();
      const scope = surface?.getSelectionScope() ?? null;
      menuScopeRef.current = scope;
      const ta = surface?.getActiveTextarea() ?? null;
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
    [getActiveSurface, isReviewStage]
  );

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
          settingsOpen={settingsOpen}
          onToggleSettings={toggleSettings}
        />

        {settingsOpen ? (
          <SettingsPanel initialSection={settingsSection} onClose={closeSettings} />
        ) : (
          <>
            {!isReviewStage && (
              <FormattingToolbar
                isEditing={isEditingBlock}
                onCommand={handleToolbarCommand}
                onDoneEditing={handleDoneEditing}
              />
            )}

            {!isReviewStage && (
              <LayoutBar
                activeLayoutId={activeLayoutId}
                editMode={layoutEditMode}
                busy={layoutBusy}
                suggesting={layoutSuggesting}
                statusText={layoutStatusText}
                suggestion={layoutSuggestion}
                onSelectLayout={id => void handleApplyLayout(id)}
                onToggleEditMode={() => setLayoutEditMode(v => !v)}
                onSuggestLayout={() => void handleSuggestLayout()}
                onApplySuggestion={id => void handleApplyLayout(id)}
                onDismissSuggestion={() => setLayoutSuggestion(null)}
              />
            )}

            <div className="pnr-editor-surface flex-1 min-h-0 flex flex-col overflow-hidden">
              {isReviewStage ? (
                <DiffReviewPanel />
              ) : isLayoutActive ? (
                <SubjectLayoutGrid
                  ref={layoutGridRef}
                  layoutId={activeLayoutId}
                  editMode={layoutEditMode}
                  onEditingChange={setIsEditingBlock}
                  onSelectionScopeChange={setSelectionScope}
                />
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
            </div>

            {!isReviewStage && (
              <AiActionBar
                selectionScope={selectionScope}
                onRunAction={action => handleRunAi(action)}
                onOpenCustomPrompt={() => setCustomPromptOpen(true)}
              />
            )}
          </>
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
        onApplyLayoutToNote={id => void handleApplyLayout(id)}
        onNewLayoutNote={handleNewLayoutNote}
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
        onCopy={() => void copySelectionText(menuScopeRef.current)}
        onCut={() => cutFromTextarea(getActiveSurface()?.getActiveTextarea() ?? null)}
        onPaste={() =>
          void pasteIntoTextarea(getActiveSurface()?.getActiveTextarea() ?? null, () => {
            notify({ message: "Use Ctrl/Cmd+V to paste here.", level: "info" });
          })
        }
        onSelectAll={() => selectSurfaceContents(getActiveSurface()?.getActiveTextarea() ?? null, isLayoutActive)}
        onBypassNative={handleBypassNative}
      />
    </div>
  );
}
