import { useMemo, useRef, useState } from "react";
import { useAi, useAppearance, useNotes, useNotifications } from "../../state/index.ts";
import { formatAiError } from "../../core/ai/runtime.ts";
import { deriveTitle } from "../../core/storage/notes.ts";
import { splitDocumentSegments } from "../../core/editor/rich-document.ts";
import { buildNewLayoutNotePatch, runApplyLayout } from "../../state/layout-actions.ts";
import { patchDocumentSegment, removeDocumentSegment } from "../../core/motion/phone-shell-math.ts";
import type { PhoneDockMode, PhoneScreen } from "../../core/motion/phone-shell-math.ts";
import { CustomPromptDialog } from "../CustomPromptDialog.tsx";
import { DiffReviewPanel } from "../DiffReviewPanel.tsx";
import { SampleNotesDialog } from "../SampleNotesDialog.tsx";
import { TemplatesDialog } from "../TemplatesDialog.tsx";
import { SettingsPanel } from "../settings/SettingsPanel.tsx";
import { useSettingsRoute } from "../settings/use-settings-route.ts";
import {
  PhoneAiWritingSheet,
  PhoneDiagramsSheet,
  PhoneNoteActionsSheet
} from "./PhoneActionSheets.tsx";
import { PhoneBottomDock } from "./PhoneBottomDock.tsx";
import {
  PhoneAiResultSheet,
  PhoneMermaidSheet,
  PhoneTableSheet
} from "./PhoneCardEditorSheets.tsx";
import { PhoneNotesScreen } from "./PhoneNotesScreen.tsx";
import { EMPTY_MOBILE_FORMAT_STATE } from "./phone-rich-selection.ts";
import type { MobileFormatState, SlashTriggerContext } from "./phone-rich-selection.ts";
import { PhoneRichEditor } from "./PhoneRichEditor.tsx";
import type { PhoneRichEditorHandle } from "./PhoneRichEditor.tsx";
import { PhoneSlashSheet } from "./PhoneSlashSheet.tsx";
import { PhoneTopIsland } from "./PhoneTopIsland.tsx";
import { usePhoneShellBehavior } from "./usePhoneShellBehavior.ts";

type ActiveSheet =
  | null
  | { kind: "ai" }
  | { kind: "diagrams" }
  | { kind: "slash"; query: string; ctx: SlashTriggerContext | null }
  | { kind: "samples" }
  | { kind: "templates" }
  | { kind: "customPrompt" }
  | { kind: "noteActions"; noteId: string }
  | { kind: "table"; segIdx: number }
  | { kind: "mermaid"; segIdx: number };

export function PhoneShell() {
  const {
    notes,
    activeNote,
    selectNote,
    createNote,
    updateNoteBody,
    updateNoteTitle,
    updateNoteLayout,
    duplicateNote,
    deleteNote,
    exportNote,
    applySamplePreset
  } = useNotes();
  const {
    backendLabel,
    isAiAvailable,
    task,
    review,
    reviewView,
    runAiAction,
    cancelTask,
    acceptReview,
    discardReview,
    undoLastAiEdit
  } = useAi();
  const { themeKey, appearance } = useAppearance();
  const { notify } = useNotifications();

  const [screen, setScreen] = useState<PhoneScreen>("editor");
  const [dockMode, setDockMode] = useState<PhoneDockMode>("primary");
  const [moreOpen, setMoreOpen] = useState(false);
  const [sheet, setSheet] = useState<ActiveSheet>(null);
  const [editing, setEditing] = useState(false);
  const [formatState, setFormatState] = useState<MobileFormatState>(EMPTY_MOBILE_FORMAT_STATE);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });

  const editorRef = useRef<PhoneRichEditorHandle>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const { settingsOpen, settingsSection, openSettings, closeSettings } = useSettingsRoute({
    onBeforeOpen: () => {
      setMoreOpen(false);
      setSheet(null);
    }
  });

  const reducedMotion =
    appearance.motion === "reduced" ||
    (typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches));

  const reviewing = review.isReviewing || (task.busy && task.streamingReview);

  const behavior = usePhoneShellBehavior({
    notes,
    activeNoteId: activeNote.id,
    selectNote,
    screen,
    setScreen,
    dockMode,
    setDockMode,
    editing,
    reviewing,
    reviewIsReviewing: review.isReviewing,
    sheetOpen: sheet !== null,
    moreOpen,
    settingsOpen,
    taskBusy: task.busy,
    onCommitAndBlur: () => {
      editorRef.current?.commit();
      editorRef.current?.blurAll();
    },
    onClearChrome: () => {
      setMoreOpen(false);
      setSheet(null);
    }
  });

  const segments = useMemo(() => splitDocumentSegments(activeNote.body || ""), [activeNote.body]);
  const noteTitle = useMemo(
    () => deriveTitle(activeNote.body || "", activeNote.title || ""),
    [activeNote.body, activeNote.title]
  );
  const selectionScope = useMemo(
    () => (sheet?.kind === "ai" ? editorRef.current?.getSelectionScope() ?? null : null),
    [sheet]
  );
  const actionNote = useMemo(
    () => (sheet?.kind === "noteActions" ? notes.find(n => n.id === sheet.noteId) ?? null : null),
    [notes, sheet]
  );
  const tableSeg =
    sheet?.kind === "table" && segments[sheet.segIdx]?.type === "table" ? segments[sheet.segIdx] : null;
  const mermaidSeg =
    sheet?.kind === "mermaid" && segments[sheet.segIdx]?.type === "mermaid" ? segments[sheet.segIdx] : null;

  if (settingsOpen) {
    return (
      <div className="h-[100dvh] w-full flex flex-col bg-canvas text-ink overflow-hidden">
        <SettingsPanel initialSection={settingsSection} onClose={closeSettings} />
      </div>
    );
  }

  if (screen === "notes") {
    return (
      <>
        <PhoneNotesScreen
          notes={notes}
          activeNoteId={activeNote.id}
          onOpenNote={id => behavior.navigateToEditor(id)}
          onNewNote={() => behavior.navigateToEditor(createNote().id)}
          onOpenNoteActions={noteId => setSheet({ kind: "noteActions", noteId })}
          onOpenSettings={() => openSettings("sec-appearance")}
        />
        <PhoneNoteActionsSheet
          note={actionNote}
          open={sheet?.kind === "noteActions"}
          onClose={() => setSheet(null)}
          onDuplicate={id => duplicateNote(id)}
          onExport={id => exportNote(id)}
          onDelete={id => deleteNote(id)}
        />
      </>
    );
  }

  return (
    <div
      onPointerDown={() => {
        if (!editing) behavior.setReadingIdle(false);
        if (editing && behavior.typingHidden) behavior.setTypingHidden(false);
      }}
      onTouchStart={e => {
        if (e.touches.length === 1) behavior.handleEdgeTouchStart(e.touches[0].clientX, e.touches[0].clientY);
      }}
      onTouchEnd={e => {
        if (e.changedTouches.length) {
          behavior.handleEdgeTouchEnd(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
        }
      }}
      className="pnr-editor-surface relative h-[100dvh] w-full flex flex-col bg-canvas text-ink overflow-hidden"
    >
      <PhoneTopIsland
        title={noteTitle}
        hideTop={behavior.islandVisibility.hideTop}
        editing={editing}
        canUndo={historyState.canUndo}
        canRedo={historyState.canRedo}
        aiBusy={task.busy}
        aiLabel={task.label}
        aiStatus={task.status}
        moreOpen={moreOpen}
        onToggleMore={() => {
          behavior.revealIslands();
          setMoreOpen(v => !v);
        }}
        onCloseMore={() => setMoreOpen(false)}
        onBackToNotes={behavior.navigateToNotes}
        onStepNote={behavior.handleStepNote}
        onTitleFocusRequest={() => {
          behavior.revealIslands();
          editorRef.current?.focusTitle();
        }}
        onUndo={() => editorRef.current?.undo()}
        onRedo={() => editorRef.current?.redo()}
        onDoneEditing={() => {
          editorRef.current?.commit();
          editorRef.current?.blurAll();
          behavior.revealIslands();
        }}
        onCancelAi={cancelTask}
        onNewNote={() => {
          createNote();
          notify({ message: "Created a new note.", level: "info" });
        }}
        onDuplicateNote={() => duplicateNote(activeNote.id)}
        onExportNote={() => exportNote(activeNote.id)}
        onOpenSamples={() => setSheet({ kind: "samples" })}
        onOpenTemplates={() => setSheet({ kind: "templates" })}
        onOpenActionsSheet={() => setSheet({ kind: "noteActions", noteId: activeNote.id })}
        onOpenSettings={() => openSettings("sec-appearance")}
      />

      {reviewing ? (
        <DiffReviewPanel />
      ) : (
        <main
          ref={scrollRef}
          onScroll={() => behavior.handleScroll(scrollRef.current)}
          className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain"
        >
          <PhoneRichEditor
            ref={editorRef}
            note={activeNote}
            themeKey={themeKey}
            reducedMotion={reducedMotion}
            onUpdateBody={(body, opts) => updateNoteBody(activeNote.id, body, opts)}
            onUpdateTitle={(title, opts) => updateNoteTitle(activeNote.id, title, opts)}
            onOpenTableSheet={segIdx => setSheet({ kind: "table", segIdx })}
            onOpenMermaidSheet={segIdx => setSheet({ kind: "mermaid", segIdx })}
            onTriggerSlash={ctx => {
              behavior.revealIslands();
              setSheet({ kind: "slash", query: ctx.query, ctx });
            }}
            onSlashQueryChange={ctx => {
              if (!ctx) return;
              setSheet(prev => (prev?.kind === "slash" ? { kind: "slash", query: ctx.query, ctx } : prev));
            }}
            onStepNote={behavior.handleStepNote}
            onEditingChange={next => {
              setEditing(next);
              if (!next) behavior.setTypingHidden(false);
            }}
            onTypingActivity={behavior.handleTypingActivity}
            onFormatStateChange={setFormatState}
            onHistoryStateChange={(canUndo, canRedo) => setHistoryState({ canUndo, canRedo })}
            onExportedSvg={ok =>
              notify({
                message: ok ? "Exported diagram SVG." : "Could not export diagram SVG.",
                level: ok ? "success" : "warning"
              })
            }
          />
        </main>
      )}

      <PhoneBottomDock
        mode={dockMode}
        hideBottom={behavior.islandVisibility.hideBottom}
        formatState={formatState}
        isAiAvailable={isAiAvailable}
        reviewTitle={reviewView?.summary.lead || "Review changes"}
        onChangeMode={next => {
          behavior.revealIslands();
          setDockMode(next);
        }}
        onOpenAiSheet={() => {
          behavior.revealIslands();
          setSheet({ kind: "ai" });
        }}
        onOpenTemplates={() => {
          behavior.revealIslands();
          setSheet({ kind: "templates" });
        }}
        onOpenDiagramsSheet={() => {
          behavior.revealIslands();
          setSheet({ kind: "diagrams" });
        }}
        onFormat={cmd => editorRef.current?.applyFormat(cmd)}
        onAcceptReview={acceptReview}
        onDiscardReview={discardReview}
      />

      <PhoneAiWritingSheet
        open={sheet?.kind === "ai"}
        backendLabel={backendLabel}
        isAiAvailable={isAiAvailable}
        selectionWordCount={selectionScope?.wordCount ?? 0}
        canUndoAi={Boolean(review.lastUndoNoteId && review.lastUndoText !== null)}
        onClose={() => setSheet(null)}
        onRunAction={action =>
          void runAiAction({ action, noteId: activeNote.id, noteBody: activeNote.body, scope: selectionScope })
        }
        onOpenCustomPrompt={() => setSheet({ kind: "customPrompt" })}
        onUndoLastAi={undoLastAiEdit}
        onOpenSettings={() => openSettings("sec-ai-backend")}
      />

      <PhoneDiagramsSheet
        open={sheet?.kind === "diagrams"}
        onClose={() => setSheet(null)}
        onInsertKind={cmdId => editorRef.current?.insertSlashSnippet(cmdId)}
        onGenerateAiDiagram={() =>
          void runAiAction({ action: "diagram", noteId: activeNote.id, noteBody: activeNote.body })
        }
      />

      <PhoneSlashSheet
        open={sheet?.kind === "slash"}
        initialQuery={sheet?.kind === "slash" ? sheet.query : ""}
        isAiAvailable={isAiAvailable}
        onClose={() => setSheet(null)}
        onPickCommand={(cmdId, kind, aiAction) => {
          const ctx = sheet?.kind === "slash" ? sheet.ctx : null;
          if (kind === "insert") editorRef.current?.insertSlashSnippet(cmdId, ctx);
          else if (kind === "dialog") setSheet({ kind: "templates" });
          else if (kind === "ai" && aiAction) {
            void runAiAction({ action: aiAction, noteId: activeNote.id, noteBody: activeNote.body });
          }
        }}
      />

      <PhoneNoteActionsSheet
        note={actionNote}
        open={sheet?.kind === "noteActions"}
        onClose={() => setSheet(null)}
        onDuplicate={id => duplicateNote(id)}
        onExport={id => exportNote(id)}
        onDelete={id => deleteNote(id)}
      />

      <PhoneTableSheet
        open={sheet?.kind === "table" && Boolean(tableSeg)}
        rawMarkdown={tableSeg?.type === "table" ? tableSeg.raw : ""}
        onClose={() => setSheet(null)}
        onUpdateRaw={nextRaw => {
          if (sheet?.kind !== "table") return;
          updateNoteBody(activeNote.id, patchDocumentSegment(activeNote.body, sheet.segIdx, nextRaw), {
            immediate: true
          });
        }}
        onDelete={() => {
          if (sheet?.kind !== "table") return;
          updateNoteBody(activeNote.id, removeDocumentSegment(activeNote.body, sheet.segIdx), {
            immediate: true
          });
        }}
      />

      <PhoneMermaidSheet
        open={sheet?.kind === "mermaid" && Boolean(mermaidSeg)}
        def={mermaidSeg?.type === "mermaid" ? mermaidSeg.def : ""}
        onClose={() => setSheet(null)}
        onSave={nextDef => {
          if (sheet?.kind !== "mermaid") return;
          updateNoteBody(activeNote.id, patchDocumentSegment(activeNote.body, sheet.segIdx, nextDef), {
            immediate: true
          });
        }}
        onDelete={() => {
          if (sheet?.kind !== "mermaid") return;
          updateNoteBody(activeNote.id, removeDocumentSegment(activeNote.body, sheet.segIdx), {
            immediate: true
          });
        }}
      />

      <PhoneAiResultSheet />

      <SampleNotesDialog
        open={sheet?.kind === "samples"}
        onClose={() => setSheet(null)}
        onPickPreset={(preset, openInNew) => applySamplePreset(preset, openInNew)}
      />

      <TemplatesDialog
        open={sheet?.kind === "templates"}
        onClose={() => setSheet(null)}
        onInsertAtCursor={tpl => {
          const base = activeNote.body.trimEnd();
          updateNoteBody(activeNote.id, base ? `${base}\n\n${tpl.body}` : tpl.body, { immediate: true });
        }}
        onNewNoteFromTemplate={tpl => createNote({ body: tpl.body })}
        onApplyLayoutToNote={layoutId => {
          void runApplyLayout({
            layoutId,
            noteBody: activeNote.body,
            headerLabels: activeNote.layoutHeaderLabels
          })
            .then(outcome => {
              updateNoteLayout(activeNote.id, outcome.patch, { immediate: true });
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
            })
            .catch(err => {
              notify({
                level: "error",
                title: "Layout failed",
                message: err instanceof Error ? err.message : "Could not apply layout.",
                dedupeKey: "layout-apply-error"
              });
            });
        }}
        onNewLayoutNote={layoutId => {
          const patch = buildNewLayoutNotePatch(layoutId);
          createNote({
            body: patch.body,
            layout: patch.layoutId,
            layoutAssignments: patch.layoutAssignments,
            layoutHeaderLabels: patch.layoutHeaderLabels
          });
        }}
      />

      <CustomPromptDialog
        open={sheet?.kind === "customPrompt"}
        onClose={() => setSheet(null)}
        onSubmit={instruction =>
          void runAiAction({
            action: "custom",
            noteId: activeNote.id,
            noteBody: activeNote.body,
            extraParam: instruction
          })
        }
      />
    </div>
  );
}
