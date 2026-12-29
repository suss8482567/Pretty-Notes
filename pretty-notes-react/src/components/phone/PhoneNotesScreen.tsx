import { useMemo, useRef, useState } from "react";
import { deriveTitle } from "../../core/storage/notes.ts";
import { deriveSnippet, formatRelativeTime } from "../../core/storage/preferences.ts";
import type { NoteRecord } from "../../core/storage/keys.ts";
import { applyRubberBand } from "../../core/motion/gesture-math.ts";
import { filterNotes } from "../../state/note-helpers.ts";
import { Icon } from "../icons.tsx";

interface PhoneNotesScreenProps {
  notes: readonly NoteRecord[];
  activeNoteId: string;
  onOpenNote: (noteId: string) => void;
  onNewNote: () => void;
  onOpenNoteActions: (noteId: string) => void;
  onOpenSettings: () => void;
}

export function PhoneNotesScreen({
  notes,
  activeNoteId,
  onOpenNote,
  onNewNote,
  onOpenNoteActions,
  onOpenSettings
}: PhoneNotesScreenProps) {
  const [query, setQuery] = useState("");
  const [pullY, setPullY] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pullStartRef = useRef<{ y: number; raw: number } | null>(null);

  const visibleNotes = useMemo(() => filterNotes(notes, query), [notes, query]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    if ((scrollRef.current?.scrollTop ?? 0) > 2) return;
    pullStartRef.current = { y: e.touches[0].clientY, raw: 0 };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const p = pullStartRef.current;
    if (!p || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - p.y;
    if (dy <= 0) {
      p.raw = 0;
      setPullY(0);
      return;
    }
    p.raw = dy;
    setPullY(Math.round(applyRubberBand(dy, 72, 0.35)));
  };

  const handleTouchEnd = () => {
    const p = pullStartRef.current;
    pullStartRef.current = null;
    if (!p) return;
    const committed = p.raw >= 88;
    setPullY(0);
    if (committed) onNewNote();
  };

  return (
    <section
      aria-label="All notes"
      className="pnr-editor-surface h-[100dvh] w-full flex flex-col bg-canvas text-ink overflow-hidden"
    >
      {/* Top header */}
      <header className="px-4 pt-[max(12px,env(safe-area-inset-top,12px))] pb-3 border-b border-line/70 flex items-center justify-between gap-2 shrink-0">
        <div className="inline-flex items-center gap-2 min-w-0">
          <Icon name="brand" className="w-5 h-5 text-accent shrink-0" />
          <h1 className="font-serif text-[20px] font-semibold tracking-tight text-ink truncate">
            Pretty notes
          </h1>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open settings"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full text-muted hover:text-ink transition-colors cursor-pointer"
          >
            <Icon name="settings" className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onNewNote}
            aria-label="New note"
            className="h-10 px-3.5 rounded-full bg-accent text-accent-ink text-[13.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Icon name="plus" className="w-4 h-4 shrink-0" />
            <span>New</span>
          </button>
        </div>
      </header>

      {/* Search field */}
      <div className="px-4 pt-3 pb-2 shrink-0">
        <div className="relative">
          <Icon
            name="search"
            className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search notes…"
            aria-label="Search notes"
            className="w-full h-11 pl-10 pr-9 rounded-xl bg-panel border border-line text-[16px] text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="h-10 w-10 inline-flex items-center justify-center text-muted hover:text-ink absolute right-0.5 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <Icon name="x" className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Pull-to-create indicator */}
      {pullY > 6 && (
        <div
          style={{ height: `${Math.min(44, pullY)}px` }}
          className="px-4 flex items-center justify-center text-[12.5px] font-medium text-accent shrink-0 overflow-hidden"
        >
          {pullY >= 24 ? "Release to create new note" : "Pull down for a new note"}
        </div>
      )}

      {/* Flat note list */}
      <div
        ref={scrollRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        className="flex-1 min-h-0 overflow-y-auto px-4 divide-y divide-line/65"
      >
        {visibleNotes.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-[14.5px] text-muted">
              {query ? `No notes match "${query.trim()}"` : "No notes yet"}
            </p>
          </div>
        ) : (
          visibleNotes.map(n => {
            const title = deriveTitle(n.body, n.title || "");
            const snippet = deriveSnippet(n.body, 96);
            const active = n.id === activeNoteId;
            return (
              <div
                key={n.id}
                className={`py-3.5 flex items-start justify-between gap-2 ${
                  active ? "text-ink" : "text-ink/90"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onOpenNote(n.id)}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    {active && (
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
                      />
                    )}
                    <span className="font-serif text-[16.5px] font-semibold leading-snug truncate">
                      {title}
                    </span>
                  </div>
                  <p className="text-[13.5px] text-muted leading-snug mt-0.5 line-clamp-2">
                    {snippet || "Empty note"}
                  </p>
                  <p className="text-[11.5px] text-muted/80 mt-1 tabular-nums">
                    {formatRelativeTime(n.updatedAt)}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenNoteActions(n.id)}
                  aria-label={`Actions for ${title}`}
                  className="min-h-11 min-w-11 -mr-2 inline-flex items-center justify-center rounded-full text-muted hover:text-ink cursor-pointer shrink-0"
                >
                  <Icon name="moreHorizontal" className="w-4.5 h-4.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Footer */}
      <footer className="px-4 py-2.5 pb-[max(10px,env(safe-area-inset-bottom,10px))] border-t border-line/70 flex items-center justify-between text-[13px] text-muted shrink-0">
        <div className="flex items-center gap-4">
          <a href="../" className="min-h-10 inline-flex items-center gap-1.5 hover:text-ink">
            <Icon name="arrowLeft" className="w-3.5 h-3.5" />
            <span>Workspace</span>
          </a>
          <a href="../pretty-notes/" className="min-h-10 inline-flex items-center gap-1.5 hover:text-ink">
            <Icon name="external" className="w-3.5 h-3.5" />
            <span>Vanilla</span>
          </a>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="min-h-10 inline-flex items-center gap-1.5 hover:text-ink cursor-pointer"
        >
          <Icon name="settings" className="w-3.5 h-3.5" />
          <span>Settings</span>
        </button>
      </footer>
    </section>
  );
}
