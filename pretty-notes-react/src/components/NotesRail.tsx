import { useMemo } from "react";
import type { RefObject } from "react";
import { deriveTitle } from "../core/storage/notes.ts";
import { computeNoteStats, deriveSnippet, formatRelativeTime } from "../core/storage/preferences.ts";
import { filterNotes, useNotes } from "../state/index.ts";
import { Icon } from "./icons.tsx";

interface NotesRailProps {
  open: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onSelectNote: (noteId: string) => void;
  onCreateNote: () => void;
  onOpenSamples: () => void;
  onOpenTemplates?: () => void;
}

export function NotesRail({
  open,
  searchQuery,
  onSearchChange,
  searchInputRef,
  onSelectNote,
  onCreateNote,
  onOpenSamples,
  onOpenTemplates
}: NotesRailProps) {
  const { notes, activeNoteId, duplicateNote, exportNote, deleteNote } = useNotes();

  const filtered = useMemo(() => filterNotes(notes, searchQuery), [notes, searchQuery]);

  if (!open) return null;

  return (
    <aside
      aria-label="Notes library"
      className="w-[264px] shrink-0 h-dvh flex flex-col border-r border-line bg-[var(--glass-side-bg)] [backdrop-filter:blur(20px)_saturate(160%)] [-webkit-backdrop-filter:blur(20px)_saturate(160%)] select-none"
    >
      <div className="h-[var(--desk-bar-top-h)] px-4 flex items-center justify-between gap-2 border-b border-line shrink-0">
        <span className="inline-flex items-center gap-2 font-serif text-[17px] font-semibold tracking-tight text-ink whitespace-nowrap shrink-0">
          <Icon name="brand" className="w-[18px] h-[18px] text-accent" />
          <span>Pretty notes</span>
        </span>
        <button
          type="button"
          onClick={onCreateNote}
          aria-label="New note"
          className="h-[var(--control-h)] px-3 inline-flex items-center gap-1.5 rounded-lg bg-accent text-accent-ink text-[13px] font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Icon name="plus" className="w-3.5 h-3.5" />
          <span>New</span>
        </button>
      </div>

      <div className="px-4 pt-3 pb-2 shrink-0">
        <div className="relative flex items-center">
          <Icon
            name="search"
            className="w-3.5 h-3.5 text-muted absolute left-2.5 pointer-events-none"
          />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={e => onSearchChange(e.target.value)}
            placeholder="Search notes"
            aria-label="Search notes"
            className="w-full h-8 pl-8 pr-7 rounded-lg bg-panel/75 border border-line text-[13px] text-ink placeholder:text-muted focus:bg-panel focus:border-line-strong focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="absolute right-1.5 p-1 text-muted hover:text-ink rounded cursor-pointer"
            >
              <Icon name="x" className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <nav
        aria-label="Saved notes"
        className="flex-1 overflow-y-auto px-3 py-1 flex flex-col gap-0.5"
      >
        {filtered.length === 0 ? (
          <div className="px-2 py-8 text-center">
            <p className="text-[13px] text-muted">
              {searchQuery ? `No notes match "${searchQuery.trim()}"` : "No notes yet"}
            </p>
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                className="mt-2 text-[13px] text-accent hover:underline underline-offset-4 cursor-pointer"
              >
                Clear search
              </button>
            ) : (
              <div className="mt-2 flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenSamples}
                  className="text-[13px] text-accent hover:underline underline-offset-4 cursor-pointer"
                >
                  Browse sample notes
                </button>
                {onOpenTemplates && (
                  <button
                    type="button"
                    onClick={onOpenTemplates}
                    className="text-[12.5px] text-muted hover:text-ink hover:underline underline-offset-4 cursor-pointer"
                  >
                    Browse templates
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          filtered.map(note => {
            const isActive = note.id === activeNoteId;
            const title = deriveTitle(note.body, note.title || "");
            const snippet = deriveSnippet(note.body, 66);
            const stats = computeNoteStats(note.body);
            const rel = formatRelativeTime(note.updatedAt);

            return (
              <div
                key={note.id}
                className={`group relative rounded-lg transition-colors ${
                  isActive ? "bg-accent-soft/80" : "hover:bg-panel-hover/70"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectNote(note.id)}
                  aria-current={isActive ? "true" : undefined}
                  className="w-full text-left px-3 py-2.5 rounded-lg flex flex-col gap-0.5 cursor-pointer"
                >
                  <span
                    className={`text-[13.5px] leading-snug truncate ${
                      isActive ? "font-semibold text-ink" : "font-medium text-ink"
                    }`}
                  >
                    {title}
                  </span>
                  <span className="text-[12px] text-muted truncate leading-snug">
                    {snippet}
                  </span>
                  <span className="mt-0.5 text-[11.5px] text-muted tabular-nums flex items-center gap-1.5">
                    <span>{rel}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {stats.words} {stats.words === 1 ? "word" : "words"}
                    </span>
                  </span>
                </button>

                <div
                  className={`absolute top-1.5 right-1.5 pl-4 flex items-center gap-0.5 rounded-r-lg opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity ${
                    isActive
                      ? "bg-gradient-to-l from-accent-soft via-accent-soft to-transparent"
                      : "bg-gradient-to-l from-panel-hover via-panel-hover to-transparent"
                  }`}
                >
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      duplicateNote(note.id);
                    }}
                    aria-label={`Duplicate ${title}`}
                    title="Duplicate note"
                    className="p-1.5 rounded text-muted hover:text-ink hover:bg-panel/70 transition-colors cursor-pointer"
                  >
                    <Icon name="duplicate" className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      exportNote(note.id);
                    }}
                    aria-label={`Export ${title}`}
                    title="Export Markdown"
                    className="p-1.5 rounded text-muted hover:text-ink hover:bg-panel/70 transition-colors cursor-pointer"
                  >
                    <Icon name="download" className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      deleteNote(note.id);
                    }}
                    aria-label={`Delete ${title}`}
                    title="Delete note"
                    className="p-1.5 rounded text-muted hover:text-err hover:bg-err-soft/60 transition-colors cursor-pointer"
                  >
                    <Icon name="trash" className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </nav>

      <footer className="h-[var(--desk-bar-foot-h)] px-4 border-t border-line flex items-center justify-between gap-2 text-[12px] text-muted shrink-0">
        <span className="tabular-nums whitespace-nowrap">
          {notes.length} {notes.length === 1 ? "note" : "notes"}
        </span>
        <div className="flex items-center gap-3">
          <a
            href="../"
            className="hover:text-ink transition-colors whitespace-nowrap shrink-0"
          >
            Workspace
          </a>
          <a
            href="../pretty-notes/"
            className="hover:text-ink transition-colors whitespace-nowrap shrink-0"
          >
            Vanilla
          </a>
        </div>
      </footer>
    </aside>
  );
}
