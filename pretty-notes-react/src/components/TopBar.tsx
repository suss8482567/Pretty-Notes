import { useEffect, useState } from "react";
import { deriveTitle, extractEditableTitle } from "../core/storage/notes.ts";
import { computeNoteStats, formatRelativeTime } from "../core/storage/preferences.ts";
import { useAppearance, useNotes } from "../state/index.ts";
import { Icon } from "./icons.tsx";

interface TopBarProps {
  onOpenSamples: () => void;
  onOpenTemplates: () => void;
  settingsOpen?: boolean;
  onToggleSettings?: () => void;
}

export function TopBar({
  onOpenSamples,
  onOpenTemplates,
  settingsOpen = false,
  onToggleSettings
}: TopBarProps) {
  const { appearance, resolvedIsDark, toggleSidebar, cycleColorScheme } = useAppearance();
  const { activeNote, duplicateNote, exportNote, deleteNote, updateNoteTitle } = useNotes();

  const derivedTitle = deriveTitle(activeNote.body, activeNote.title || "");
  const editableTitle = extractEditableTitle(activeNote);
  const [draftTitle, setDraftTitle] = useState(editableTitle);
  const [isEditingTitle, setIsEditingTitle] = useState(false);

  useEffect(() => {
    setDraftTitle(extractEditableTitle(activeNote));
    setIsEditingTitle(false);
  }, [activeNote.id]);

  const stats = computeNoteStats(activeNote.body);
  const rel = formatRelativeTime(activeNote.updatedAt);

  const commitTitle = () => {
    setIsEditingTitle(false);
    const trimmed = draftTitle.trim();
    if (trimmed !== (activeNote.title || "").trim()) {
      updateNoteTitle(activeNote.id, trimmed, { immediate: true });
    }
  };

  return (
    <header className="h-[var(--desk-bar-top-h)] px-5 border-b border-line bg-[var(--glass-bar-bg)] [backdrop-filter:blur(20px)_saturate(160%)] [-webkit-backdrop-filter:blur(20px)_saturate(160%)] flex items-center justify-between gap-4 shrink-0">
      <div className="min-w-0 flex items-center gap-3 flex-1">
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={appearance.sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          title={appearance.sidebarOpen ? "Collapse sidebar (Ctrl+\\)" : "Expand sidebar (Ctrl+\\)"}
          className="h-[var(--control-h)] w-[var(--control-h)] inline-flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-panel-hover transition-colors shrink-0 cursor-pointer"
        >
          <Icon name="sidebar" className="w-4 h-4" />
        </button>

        <div className="min-w-0 flex flex-col justify-center">
          {isEditingTitle ? (
            <input
              type="text"
              value={draftTitle}
              onChange={e => setDraftTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={e => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitTitle();
                } else if (e.key === "Escape") {
                  setDraftTitle(extractEditableTitle(activeNote));
                  setIsEditingTitle(false);
                }
              }}
              placeholder={derivedTitle}
              aria-label="Note title"
              autoFocus
              className="font-serif text-[16px] font-semibold tracking-tight text-ink bg-panel/70 px-1.5 -ml-1.5 rounded focus:outline-none focus:ring-1 focus:ring-accent max-w-[420px]"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftTitle(activeNote.title ?? "");
                setIsEditingTitle(true);
              }}
              title="Click to rename note"
              className="text-left font-serif text-[16px] font-semibold tracking-tight text-ink truncate max-w-[420px] hover:text-accent transition-colors cursor-pointer"
            >
              {derivedTitle}
            </button>
          )}
          <span className="text-[12px] text-muted tabular-nums whitespace-nowrap flex items-center gap-1.5">
            <span>{stats.label}</span>
            <span aria-hidden="true">·</span>
            <span>Updated {rel}</span>
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onOpenSamples}
          className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Icon name="flask" className="w-4 h-4" />
          <span>Samples</span>
        </button>

        <button
          type="button"
          onClick={onOpenTemplates}
          className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Icon name="layout" className="w-4 h-4" />
          <span>Templates</span>
        </button>

        <button
          type="button"
          onClick={() => duplicateNote(activeNote.id)}
          aria-label="Duplicate current note"
          title="Duplicate note"
          className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Icon name="duplicate" className="w-4 h-4" />
          <span>Duplicate</span>
        </button>

        <button
          type="button"
          onClick={() => exportNote(activeNote.id)}
          aria-label="Export current note as Markdown"
          title="Export Markdown"
          className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Icon name="download" className="w-4 h-4" />
          <span>Export</span>
        </button>

        <button
          type="button"
          onClick={() => deleteNote(activeNote.id)}
          aria-label="Delete current note"
          title="Delete note"
          className="h-[var(--control-h)] w-[var(--control-h)] inline-flex items-center justify-center rounded-lg text-muted hover:text-err hover:bg-err-soft/60 transition-colors shrink-0 cursor-pointer"
        >
          <Icon name="trash" className="w-4 h-4" />
        </button>

        <span aria-hidden="true" className="w-px h-4 bg-line mx-1" />

        <button
          type="button"
          onClick={cycleColorScheme}
          aria-label={resolvedIsDark ? "Switch to light mode" : "Switch to dark mode"}
          title={`Theme: ${appearance.palette} (${appearance.colorScheme})`}
          className="h-[var(--control-h)] w-[var(--control-h)] inline-flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-panel-hover transition-colors shrink-0 cursor-pointer"
        >
          <Icon name={resolvedIsDark ? "sun" : "moon"} className="w-4 h-4" />
        </button>

        {onToggleSettings && (
          <button
            type="button"
            onClick={onToggleSettings}
            aria-pressed={settingsOpen}
            aria-label={settingsOpen ? "Close settings" : "Open settings"}
            className={`h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              settingsOpen
                ? "bg-accent-soft text-accent"
                : "text-muted hover:text-ink hover:bg-panel-hover"
            }`}
          >
            <Icon name="settings" className="w-4 h-4" />
            <span>Settings</span>
          </button>
        )}
      </div>
    </header>
  );
}
