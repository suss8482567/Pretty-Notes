import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { evaluateHeaderNoteSwipe } from "../../core/motion/phone-shell-math.ts";
import { Icon } from "../icons.tsx";

interface PhoneTopIslandProps {
  title: string;
  hideTop: boolean;
  editing: boolean;
  canUndo: boolean;
  canRedo: boolean;
  aiBusy: boolean;
  aiLabel: string;
  aiStatus: string;
  moreOpen: boolean;
  onToggleMore: () => void;
  onCloseMore: () => void;
  onBackToNotes: () => void;
  onStepNote: (delta: -1 | 1) => void;
  onTitleFocusRequest: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onDoneEditing: () => void;
  onCancelAi: () => void;
  onNewNote: () => void;
  onDuplicateNote: () => void;
  onExportNote: () => void;
  onOpenSamples: () => void;
  onOpenTemplates: () => void;
  onOpenActionsSheet: () => void;
  onOpenSettings: () => void;
}

export function PhoneTopIsland({
  title,
  hideTop,
  editing,
  canUndo,
  canRedo,
  aiBusy,
  aiLabel,
  aiStatus,
  moreOpen,
  onToggleMore,
  onCloseMore,
  onBackToNotes,
  onStepNote,
  onTitleFocusRequest,
  onUndo,
  onRedo,
  onDoneEditing,
  onCancelAi,
  onNewNote,
  onDuplicateNote,
  onExportNote,
  onOpenSamples,
  onOpenTemplates,
  onOpenActionsSheet,
  onOpenSettings
}: PhoneTopIslandProps) {
  const [aiPopOpen, setAiPopOpen] = useState(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const aiTriggerRef = useRef<HTMLButtonElement>(null);
  const aiDialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aiBusy && aiPopOpen) setAiPopOpen(false);
  }, [aiBusy, aiPopOpen]);

  useEffect(() => {
    if (!moreOpen) return;
    const raf = requestAnimationFrame(() => {
      moreMenuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [moreOpen]);

  useEffect(() => {
    if (!aiPopOpen) return;
    const raf = requestAnimationFrame(() => {
      const first = aiDialogRef.current?.querySelector<HTMLElement>(
        'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      );
      (first ?? aiDialogRef.current)?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [aiPopOpen]);

  const closeMoreAndRestoreFocus = () => {
    onCloseMore();
    requestAnimationFrame(() => moreBtnRef.current?.focus());
  };

  const closeAiPopAndRestoreFocus = () => {
    setAiPopOpen(false);
    requestAnimationFrame(() => aiTriggerRef.current?.focus());
  };

  const handleMoreMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      closeMoreAndRestoreFocus();
      return;
    }
    const items = Array.from(
      moreMenuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
    );
    if (!items.length) return;
    const currentIdx = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(currentIdx + 1 + items.length) % items.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(currentIdx - 1 + items.length) % items.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const handleAiDialogKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeAiPopAndRestoreFocus();
      return;
    }
    if (e.key !== "Tab" || !aiDialogRef.current) return;
    const focusables = Array.from(
      aiDialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      )
    );
    if (!focusables.length) {
      e.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === aiDialogRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <header
      aria-label="Note navigation and actions"
      data-hidden={hideTop ? "true" : "false"}
      className="pnr-top-islands fixed top-0 inset-x-0 z-30 pt-[max(10px,env(safe-area-inset-top,10px))] px-3 flex items-center justify-between gap-2 pointer-events-none"
    >
      {/* Left island: Back + swipeable compact note title */}
      <div
        onTouchStart={e => {
          if (e.touches.length === 1) {
            swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          }
        }}
        onTouchEnd={e => {
          const start = swipeStartRef.current;
          swipeStartRef.current = null;
          if (!start || !e.changedTouches.length) return;
          const t = e.changedTouches[0];
          const dir = evaluateHeaderNoteSwipe({ dx: t.clientX - start.x, dy: t.clientY - start.y });
          if (dir !== 0) onStepNote(dir);
        }}
        className="pointer-events-auto pnr-glass-island h-11 pl-1 pr-3 rounded-full flex items-center gap-1 min-w-0 max-w-[54vw]"
      >
        <button
          type="button"
          onClick={onBackToNotes}
          aria-label="Back to all notes"
          className="h-11 w-10 inline-flex items-center justify-center rounded-full text-ink hover:text-accent transition-colors shrink-0 cursor-pointer"
        >
          <Icon name="arrowLeft" className="w-4.5 h-4.5" />
        </button>

        <button
          type="button"
          onClick={onTitleFocusRequest}
          title="Tap to edit title, swipe horizontally for next note"
          className="min-w-0 h-11 pr-1 inline-flex items-center text-left text-[13.5px] font-medium text-ink truncate cursor-pointer"
        >
          <span className="truncate">{title || "Untitled note"}</span>
        </button>
      </div>

      {/* Right island: AI status, Undo, Redo, Done, More */}
      <div className="pointer-events-auto relative flex items-center gap-1.5">
        {aiBusy && (
          <div className="relative">
            <button
              ref={aiTriggerRef}
              type="button"
              onClick={() => setAiPopOpen(v => !v)}
              aria-expanded={aiPopOpen}
              aria-haspopup="dialog"
              aria-label="AI task in progress"
              className="pnr-glass-island h-11 px-3 rounded-full inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-accent animate-pulse" aria-hidden="true" />
              <span className="max-w-[72px] truncate">{aiLabel || "AI…"}</span>
            </button>

            {aiPopOpen && (
              <>
                <div
                  aria-hidden="true"
                  onClick={closeAiPopAndRestoreFocus}
                  className="fixed inset-0 z-20"
                />
                <div
                  ref={aiDialogRef}
                  role="dialog"
                  aria-modal="true"
                  aria-label="AI progress"
                  tabIndex={-1}
                  onKeyDown={handleAiDialogKeyDown}
                  className="pnr-glass-panel pnr-popover-enter fixed right-3 top-[calc(58px+env(safe-area-inset-top,0px))] z-40 w-[250px] rounded-2xl p-3.5 flex flex-col gap-2.5 focus:outline-none"
                >
                  <div className="text-[13px] font-semibold text-ink">{aiLabel || "Running AI"}</div>
                  <div className="text-[12.5px] text-muted leading-snug">{aiStatus || "Working…"}</div>
                  <button
                    type="button"
                    onClick={() => {
                      setAiPopOpen(false);
                      onCancelAi();
                    }}
                    className="min-h-10 w-full px-3 rounded-xl inline-flex items-center justify-center gap-1.5 text-[13px] font-medium text-err hover:bg-err-soft/50 transition-colors cursor-pointer"
                  >
                    <Icon name="stop" className="w-3.5 h-3.5" />
                    <span>Cancel AI task</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        <div className="pnr-glass-island h-11 px-1 rounded-full flex items-center">
          <button
            type="button"
            disabled={!canUndo}
            onPointerDown={e => e.preventDefault()}
            onClick={onUndo}
            aria-label="Undo edit"
            className="h-11 w-10 inline-flex items-center justify-center rounded-full text-ink disabled:opacity-35 transition-opacity cursor-pointer"
          >
            <Icon name="undo" className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={!canRedo}
            onPointerDown={e => e.preventDefault()}
            onClick={onRedo}
            aria-label="Redo edit"
            className="h-11 w-10 inline-flex items-center justify-center rounded-full text-ink disabled:opacity-35 transition-opacity cursor-pointer"
          >
            <Icon name="redo" className="w-4 h-4" />
          </button>

          {editing && (
            <button
              type="button"
              onClick={onDoneEditing}
              className="h-9 px-3 rounded-full bg-accent text-accent-ink text-[13px] font-semibold inline-flex items-center justify-center cursor-pointer"
            >
              Done
            </button>
          )}

          <button
            ref={moreBtnRef}
            type="button"
            onClick={onToggleMore}
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            aria-label="More note actions"
            className="h-11 w-10 inline-flex items-center justify-center rounded-full text-ink hover:text-accent transition-colors cursor-pointer"
          >
            <Icon name="moreHorizontal" className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Floating overflow menu — flat items, icon beside text only */}
        {moreOpen && (
          <>
            <div aria-hidden="true" onClick={closeMoreAndRestoreFocus} className="fixed inset-0 z-20" />
            <div
              ref={moreMenuRef}
              role="menu"
              aria-label="Note actions menu"
              onKeyDown={handleMoreMenuKeyDown}
              className="pnr-glass-panel pnr-popover-enter fixed right-3 top-[calc(58px+env(safe-area-inset-top,0px))] z-40 w-[236px] rounded-2xl py-2 px-1.5 flex flex-col"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseMore();
                  onNewNote();
                }}
                className="min-h-11 px-3 rounded-xl inline-flex items-center gap-3 text-[14px] text-ink hover:bg-panel-hover/70 text-left cursor-pointer"
              >
                <Icon name="plus" className="w-4 h-4 text-muted shrink-0" />
                <span>New note</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseMore();
                  onOpenSamples();
                }}
                className="min-h-11 px-3 rounded-xl inline-flex items-center gap-3 text-[14px] text-ink hover:bg-panel-hover/70 text-left cursor-pointer"
              >
                <Icon name="book" className="w-4 h-4 text-muted shrink-0" />
                <span>Sample notes</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseMore();
                  onOpenTemplates();
                }}
                className="min-h-11 px-3 rounded-xl inline-flex items-center gap-3 text-[14px] text-ink hover:bg-panel-hover/70 text-left cursor-pointer"
              >
                <Icon name="layout" className="w-4 h-4 text-muted shrink-0" />
                <span>Templates</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseMore();
                  onDuplicateNote();
                }}
                className="min-h-11 px-3 rounded-xl inline-flex items-center gap-3 text-[14px] text-ink hover:bg-panel-hover/70 text-left cursor-pointer"
              >
                <Icon name="copy" className="w-4 h-4 text-muted shrink-0" />
                <span>Duplicate note</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseMore();
                  onExportNote();
                }}
                className="min-h-11 px-3 rounded-xl inline-flex items-center gap-3 text-[14px] text-ink hover:bg-panel-hover/70 text-left cursor-pointer"
              >
                <Icon name="download" className="w-4 h-4 text-muted shrink-0" />
                <span>Export Markdown</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseMore();
                  onOpenActionsSheet();
                }}
                className="min-h-11 px-3 rounded-xl inline-flex items-center gap-3 text-[14px] text-err hover:bg-err-soft/50 text-left cursor-pointer"
              >
                <Icon name="trash" className="w-4 h-4 shrink-0" />
                <span>Delete note…</span>
              </button>

              <div className="my-1.5 border-t border-line/70" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCloseMore();
                  onOpenSettings();
                }}
                className="min-h-11 px-3 rounded-xl inline-flex items-center gap-3 text-[14px] text-ink hover:bg-panel-hover/70 text-left cursor-pointer"
              >
                <Icon name="settings" className="w-4 h-4 text-muted shrink-0" />
                <span>Settings</span>
              </button>

              <a
                href="../pretty-notes/"
                role="menuitem"
                className="min-h-11 px-3 rounded-xl inline-flex items-center gap-3 text-[14px] text-ink hover:bg-panel-hover/70 text-left"
              >
                <Icon name="external" className="w-4 h-4 text-muted shrink-0" />
                <span>Open Vanilla</span>
              </a>

              <a
                href="../"
                role="menuitem"
                className="min-h-11 px-3 rounded-xl inline-flex items-center gap-3 text-[14px] text-muted hover:text-ink hover:bg-panel-hover/70 text-left"
              >
                <Icon name="arrowLeft" className="w-4 h-4 shrink-0" />
                <span>Workspace apps</span>
              </a>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
