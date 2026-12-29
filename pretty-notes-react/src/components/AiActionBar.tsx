import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AiActionId } from "../core/ai/prompts.ts";
import type { SelectionScope } from "../core/diff/selection-range.ts";
import { useAi } from "../state/index.ts";
import { Icon } from "./icons.tsx";

const POLISH_TONES: ReadonlyArray<{ id: AiActionId; label: string; desc: string }> = [
  { id: "polishGeneral", label: "General", desc: "Fix grammar, flow, and clarity" },
  { id: "polishProfessional", label: "Professional", desc: "Crisp and direct tone" },
  { id: "polishSimple", label: "Simple", desc: "Plain, easy-to-scan language" },
  { id: "polishFriendly", label: "Friendly", desc: "Warm, conversational tone" }
];

interface AiActionBarProps {
  selectionScope: SelectionScope | null;
  onRunAction: (action: AiActionId) => void;
  onOpenCustomPrompt: () => void;
}

export function AiActionBar({
  selectionScope,
  onRunAction,
  onOpenCustomPrompt
}: AiActionBarProps) {
  const { backendLabel, task, review, resultPanel, cancelTask, undoLastAiEdit } = useAi();
  const [polishOpen, setPolishOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ left: number; bottom: number } | null>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const polishBtnRef = useRef<HTMLButtonElement>(null);
  const polishMenuRef = useRef<HTMLDivElement>(null);
  const polishItemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusIndexRef = useRef<number | null>(0);
  const stripRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const check = () => {
      setCanScrollRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
    };
    check();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    ro?.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    return () => {
      ro?.disconnect();
      el.removeEventListener("scroll", check);
    };
  }, [task.busy, resultPanel.open]);

  useLayoutEffect(() => {
    if (!polishOpen) {
      setMenuPos(null);
      return;
    }
    const updatePosition = () => {
      const rect = polishBtnRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuWidth = 240;
      const maxLeft = Math.max(8, window.innerWidth - menuWidth - 8);
      setMenuPos({
        left: Math.min(Math.max(8, rect.left), maxLeft),
        bottom: Math.max(8, window.innerHeight - rect.top + 8)
      });
    };
    updatePosition();
    const stripEl = stripRef.current;
    window.addEventListener("resize", updatePosition);
    stripEl?.addEventListener("scroll", updatePosition, { passive: true });
    return () => {
      window.removeEventListener("resize", updatePosition);
      stripEl?.removeEventListener("scroll", updatePosition);
    };
  }, [polishOpen]);

  useEffect(() => {
    if (!polishOpen) return;
    const focusIdx = pendingFocusIndexRef.current ?? 0;
    pendingFocusIndexRef.current = 0;
    const raf = requestAnimationFrame(() => {
      polishItemRefs.current[focusIdx]?.focus();
    });
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (polishBtnRef.current?.contains(target) || polishMenuRef.current?.contains(target)) {
        return;
      }
      setPolishOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setPolishOpen(false);
        polishBtnRef.current?.focus();
        return;
      }
      if (e.key === "Tab") {
        setPolishOpen(false);
        return;
      }
      const items = polishItemRefs.current.filter((el): el is HTMLButtonElement => Boolean(el));
      if (!items.length) return;
      const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
      let nextIdx = -1;
      if (e.key === "ArrowDown") nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
      else if (e.key === "ArrowUp") nextIdx = currentIdx < 0 ? items.length - 1 : (currentIdx - 1 + items.length) % items.length;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = items.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        items[nextIdx]?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [polishOpen]);

  const canUndo = Boolean(review.lastUndoNoteId && review.lastUndoText !== null);
  const hasSelection = Boolean(selectionScope && selectionScope.wordCount > 0);
  const prettyLabel = hasSelection ? "Pretty selection" : "Pretty";

  return (
    <footer
      id="pnr-ai-bar"
      aria-label="AI actions"
      className="@container h-[var(--desk-bar-foot-h)] px-4 lg:px-5 border-t border-line bg-[var(--glass-bar-bg)] [backdrop-filter:blur(18px)_saturate(155%)] [-webkit-backdrop-filter:blur(18px)_saturate(155%)] flex items-center justify-between gap-3 shrink-0"
    >
      {task.busy ? (
        <div className="flex-1 min-w-0 flex items-center justify-between gap-4">
          <div className="flex-1 min-w-0 flex items-center gap-3">
            <span className="text-[13px] font-medium text-ink whitespace-nowrap shrink-0">
              {task.label}
            </span>
            <span className="text-[12.5px] text-muted truncate">
              {task.status || "Working…"}
            </span>
            {task.progress !== null && (
              <div
                aria-hidden="true"
                className="w-28 h-1 rounded-full bg-panel-hover overflow-hidden shrink-0 hidden sm:block"
              >
                <div
                  className="h-full w-full bg-accent origin-left transition-transform duration-150 ease-[var(--pnr-ease-out)]"
                  style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, task.progress / 100))})` }}
                />
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={cancelTask}
            className="h-[var(--control-h)] px-3 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Icon name="stop" className="w-3.5 h-3.5" />
            <span>Cancel</span>
          </button>
        </div>
      ) : (
        <>
          <div
            ref={stripRef}
            style={
              canScrollRight
                ? {
                    WebkitMaskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent 100%)",
                    maskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent 100%)"
                  }
                : undefined
            }
            className="flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar pr-2"
          >
            <button
              type="button"
              onClick={() => onRunAction("pretty")}
              className="h-[var(--control-h)] px-3 inline-flex items-center gap-1.5 rounded-lg bg-accent text-accent-ink text-[13px] font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Icon name="sparkles" className="w-3.5 h-3.5" />
              <span>{prettyLabel}</span>
            </button>

            <button
              ref={polishBtnRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={polishOpen}
              onClick={() => {
                pendingFocusIndexRef.current = 0;
                setPolishOpen(v => !v);
              }}
              onKeyDown={e => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  pendingFocusIndexRef.current = e.key === "ArrowUp" ? POLISH_TONES.length - 1 : 0;
                  setPolishOpen(true);
                }
              }}
              className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1 rounded-lg text-[13px] font-medium text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Icon name="wand" className="w-3.5 h-3.5 text-muted" />
              <span>Polish</span>
              <Icon name="chevronDown" className="w-3 h-3 text-muted" />
            </button>

            {polishOpen &&
              menuPos &&
              createPortal(
                <div
                  ref={polishMenuRef}
                  role="menu"
                  aria-label="Polish tone"
                  style={{ left: menuPos.left, bottom: menuPos.bottom }}
                  className="pnr-glass-panel fixed w-60 rounded-xl p-1.5 z-50"
                >
                  {POLISH_TONES.map((tone, idx) => (
                    <button
                      key={tone.id}
                      ref={el => {
                        polishItemRefs.current[idx] = el;
                      }}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setPolishOpen(false);
                        onRunAction(tone.id);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg hover:bg-panel-hover focus:bg-panel-hover focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2 transition-colors flex flex-col gap-0.5 cursor-pointer"
                    >
                      <span className="text-[13px] font-medium text-ink leading-snug">
                        {tone.label}
                      </span>
                      <span className="text-[12px] text-muted leading-snug">
                        {tone.desc}
                      </span>
                    </button>
                  ))}
                </div>,
                document.body
              )}

            <button
              type="button"
              onClick={() => onRunAction("proofread")}
              className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Icon name="proofread" className="w-3.5 h-3.5 text-muted" />
              <span>Proofread</span>
            </button>

            <span aria-hidden="true" className="w-px h-4 bg-line mx-1 shrink-0" />

            <button
              type="button"
              onClick={() => onRunAction("summary")}
              className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Icon name="summary" className="w-3.5 h-3.5" />
              <span>Summarize</span>
            </button>

            <button
              type="button"
              onClick={() => onRunAction("suggest")}
              className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Icon name="lightbulb" className="w-3.5 h-3.5" />
              <span>Suggest</span>
            </button>

            <button
              type="button"
              onClick={() => onRunAction("extend")}
              className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Icon name="extend" className="w-3.5 h-3.5" />
              <span>Extend</span>
            </button>

            <button
              type="button"
              onClick={() => onRunAction("diagram")}
              className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Icon name="mindmap" className="w-3.5 h-3.5" />
              <span>Diagram</span>
            </button>

            <button
              type="button"
              onClick={onOpenCustomPrompt}
              className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Icon name="chat" className="w-3.5 h-3.5" />
              <span>Custom…</span>
            </button>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {canUndo && (
              <button
                type="button"
                onClick={undoLastAiEdit}
                className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[12.5px] font-medium text-accent hover:bg-accent-soft transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Icon name="undo" className="w-3.5 h-3.5" />
                <span>Undo</span>
              </button>
            )}
            {!resultPanel.open && (
              <span
                title={backendLabel}
                className="text-[12px] text-muted whitespace-nowrap truncate max-w-[200px] hidden @[920px]:inline"
              >
                {backendLabel}
              </span>
            )}
          </div>
        </>
      )}
    </footer>
  );
}
