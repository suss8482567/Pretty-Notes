import { useCallback, useEffect, useRef, useState } from "react";
import { useAppearance, useNotes } from "../state/index.ts";
import { stepNoteId } from "../state/note-helpers.ts";
import type { SamplePreset } from "../core/data/samples.ts";
import { NotesRail } from "./NotesRail.tsx";
import { TopBar } from "./TopBar.tsx";
import { FormattingToolbar } from "./FormattingToolbar.tsx";
import type { ToolbarCommand } from "./FormattingToolbar.tsx";
import { BlockEditor } from "./BlockEditor.tsx";
import type { BlockEditorHandle } from "./BlockEditor.tsx";
import { SampleNotesDialog } from "./SampleNotesDialog.tsx";

export function DesktopShell() {
  const { appearance, toggleSidebar } = useAppearance();
  const { notes, activeNoteId, selectNote, createNote, applySamplePreset } = useNotes();

  const [searchQuery, setSearchQuery] = useState("");
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [isEditingBlock, setIsEditingBlock] = useState(false);

  const editorRef = useRef<BlockEditorHandle>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const handleSelectNote = useCallback(
    (noteId: string) => {
      editorRef.current?.commit();
      selectNote(noteId);
    },
    [selectNote]
  );

  const handleCreateNote = useCallback(() => {
    editorRef.current?.commit();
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
      />

      <div className="flex-1 min-w-0 h-dvh flex flex-col overflow-hidden">
        <TopBar onOpenSamples={() => setSamplesOpen(true)} />
        <FormattingToolbar
          isEditing={isEditingBlock}
          onCommand={handleToolbarCommand}
          onDoneEditing={handleDoneEditing}
        />
        <BlockEditor
          ref={editorRef}
          onOpenSamples={() => setSamplesOpen(true)}
          onEditingChange={setIsEditingBlock}
        />
      </div>

      <SampleNotesDialog
        open={samplesOpen}
        onClose={() => setSamplesOpen(false)}
        onPickPreset={handlePickPreset}
      />
    </div>
  );
}
