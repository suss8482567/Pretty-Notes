import { useRef, useState } from "react";
import { computeSubbarPull, shouldCloseSubbarOnPull } from "../../core/motion/island-motion-math.ts";
import type { PhoneDockMode } from "../../core/motion/phone-shell-math.ts";
import { Icon } from "../icons.tsx";
import type { IconName } from "../icons.tsx";
import type { MobileFormatState } from "./phone-rich-selection.ts";
import type { PhoneRichFormatCommand } from "./phone-rich-ops.ts";

interface PhoneBottomDockProps {
  mode: PhoneDockMode;
  hideBottom: boolean;
  formatState: MobileFormatState;
  isAiAvailable: boolean;
  reviewTitle: string;
  onChangeMode: (next: PhoneDockMode) => void;
  onOpenAiSheet: () => void;
  onOpenTemplates: () => void;
  onOpenDiagramsSheet: () => void;
  onFormat: (cmd: PhoneRichFormatCommand) => void;
  onOpenReviewSheet?: () => void;
  onAcceptReview: () => void;
  onDiscardReview: () => void;
}

const FORMAT_ITEMS: ReadonlyArray<{
  cmd: PhoneRichFormatCommand;
  icon?: IconName;
  textLabel?: string;
  label: string;
  activeKey?: keyof MobileFormatState;
  alignMatch?: "left" | "center" | "right";
}> = [
  { cmd: "h1", textLabel: "H1", label: "Heading 1", activeKey: "h1" },
  { cmd: "h2", textLabel: "H2", label: "Heading 2", activeKey: "h2" },
  { cmd: "h3", textLabel: "H3", label: "Heading 3", activeKey: "h3" },
  { cmd: "bold", icon: "bold", label: "Bold", activeKey: "bold" },
  { cmd: "italic", icon: "italic", label: "Italic", activeKey: "italic" },
  { cmd: "underline", icon: "underline", label: "Underline", activeKey: "underline" },
  { cmd: "strike", icon: "strike", label: "Strikethrough", activeKey: "strike" },
  { cmd: "mark", icon: "highlight", label: "Highlight", activeKey: "highlight" },
  { cmd: "blockquote", icon: "quote", label: "Quote", activeKey: "quote" },
  { cmd: "code", icon: "code", label: "Code block" },
  { cmd: "hr", icon: "divider", label: "Divider" },
  { cmd: "indent", icon: "indent", label: "Indent" },
  { cmd: "outdent", icon: "outdent", label: "Outdent" },
  { cmd: "alignLeft", icon: "alignLeft", label: "Align left", alignMatch: "left" },
  { cmd: "alignCenter", icon: "alignCenter", label: "Align center", alignMatch: "center" },
  { cmd: "alignRight", icon: "alignRight", label: "Align right", alignMatch: "right" }
];

export function PhoneBottomDock({
  mode,
  hideBottom,
  formatState,
  isAiAvailable,
  reviewTitle,
  onChangeMode,
  onOpenAiSheet,
  onOpenTemplates,
  onOpenDiagramsSheet,
  onFormat,
  onAcceptReview,
  onDiscardReview
}: PhoneBottomDockProps) {
  const [pullOffset, setPullOffset] = useState(0);
  const pullRef = useRef<{ startY: number; startTime: number; lastDy: number } | null>(null);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (mode !== "lists" && mode !== "format") return;
    if (e.touches.length !== 1) return;
    pullRef.current = {
      startY: e.touches[0].clientY,
      startTime: performance.now(),
      lastDy: 0
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const p = pullRef.current;
    if (!p || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - p.startY;
    p.lastDy = dy;
    setPullOffset(computeSubbarPull(dy));
  };

  const handleTouchEnd = () => {
    const p = pullRef.current;
    pullRef.current = null;
    if (!p) return;
    const elapsed = Math.max(16, performance.now() - p.startTime);
    const velocity = p.lastDy / elapsed;
    setPullOffset(0);
    if (shouldCloseSubbarOnPull({ dy: p.lastDy, velocity })) {
      onChangeMode("primary");
    }
  };

  return (
    <div
      data-hidden={hideBottom ? "true" : "false"}
      className="pnr-bottom-dock fixed bottom-0 inset-x-0 z-30 pb-[max(12px,env(safe-area-inset-bottom,12px))] px-3 flex justify-center pointer-events-none"
    >
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={pullOffset !== 0 ? { transform: `translate3d(0, ${pullOffset}px, 0)` } : undefined}
        className="pnr-glass-island pointer-events-auto h-14 px-2 rounded-full flex items-center gap-1 max-w-full transition-transform duration-150 ease-out"
      >
        {mode === "primary" && (
          <nav aria-label="Note dock actions" className="flex items-center gap-1">
            <button
              type="button"
              onPointerDown={e => e.preventDefault()}
              onClick={onOpenAiSheet}
              aria-label="AI Writing Tools"
              className="h-11 px-3 rounded-full inline-flex items-center gap-1.5 text-[13.5px] font-medium text-accent hover:bg-accent-soft/60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Icon name="sparkles" className="w-4.5 h-4.5 shrink-0" />
              <span>AI</span>
              {!isAiAvailable && <span className="text-[11px] text-muted font-normal">Setup</span>}
            </button>

            <button
              type="button"
              onPointerDown={e => e.preventDefault()}
              onClick={onOpenTemplates}
              aria-label="Templates and layouts"
              className="h-11 w-11 inline-flex items-center justify-center rounded-full text-ink hover:bg-panel-hover/70 transition-colors cursor-pointer"
            >
              <Icon name="layout" className="w-4.5 h-4.5" />
            </button>

            <button
              type="button"
              onPointerDown={e => e.preventDefault()}
              onClick={() => onChangeMode("lists")}
              aria-label="Lists and checklists"
              className="h-11 w-11 inline-flex items-center justify-center rounded-full text-ink hover:bg-panel-hover/70 transition-colors cursor-pointer"
            >
              <Icon name="checklist" className="w-4.5 h-4.5" />
            </button>

            <button
              type="button"
              onPointerDown={e => e.preventDefault()}
              onClick={onOpenDiagramsSheet}
              aria-label="Insert table or Mermaid diagram"
              className="h-11 w-11 inline-flex items-center justify-center rounded-full text-ink hover:bg-panel-hover/70 transition-colors cursor-pointer"
            >
              <Icon name="flowchart" className="w-4.5 h-4.5" />
            </button>

            <button
              type="button"
              onPointerDown={e => e.preventDefault()}
              onClick={() => onChangeMode("format")}
              aria-label="Text formatting"
              className="h-11 px-3 rounded-full inline-flex items-center gap-1 text-[14px] font-serif font-semibold text-ink hover:bg-panel-hover/70 transition-colors cursor-pointer"
            >
              <span>Aa</span>
            </button>
          </nav>
        )}

        {mode === "lists" && (
          <nav aria-label="List styles" className="flex items-center gap-1">
            <button
              type="button"
              onPointerDown={e => e.preventDefault()}
              onClick={() => onChangeMode("primary")}
              aria-label="Close lists bar"
              className="h-11 w-11 inline-flex items-center justify-center rounded-full text-muted hover:text-ink cursor-pointer"
            >
              <Icon name="x" className="w-4.5 h-4.5" />
            </button>

            <button
              type="button"
              onPointerDown={e => e.preventDefault()}
              onClick={() => onFormat("ul")}
              aria-pressed={formatState.bullet}
              aria-label="Bullet list"
              className={`h-11 px-3 rounded-full inline-flex items-center gap-1.5 text-[13.5px] font-medium cursor-pointer ${
                formatState.bullet ? "bg-accent-soft text-accent" : "text-ink"
              }`}
            >
              <Icon name="list" className="w-4 h-4 shrink-0" />
              <span>Bullet</span>
            </button>

            <button
              type="button"
              onPointerDown={e => e.preventDefault()}
              onClick={() => onFormat("ol")}
              aria-pressed={formatState.ordered}
              aria-label="Numbered list"
              className={`h-11 px-3 rounded-full inline-flex items-center gap-1.5 text-[13.5px] font-medium cursor-pointer ${
                formatState.ordered ? "bg-accent-soft text-accent" : "text-ink"
              }`}
            >
              <Icon name="numbered" className="w-4 h-4 shrink-0" />
              <span>Numbered</span>
            </button>

            <button
              type="button"
              onPointerDown={e => e.preventDefault()}
              onClick={() => onFormat("task")}
              aria-pressed={formatState.task}
              aria-label="Task checklist"
              className={`h-11 px-3 rounded-full inline-flex items-center gap-1.5 text-[13.5px] font-medium cursor-pointer ${
                formatState.task ? "bg-accent-soft text-accent" : "text-ink"
              }`}
            >
              <Icon name="checklist" className="w-4 h-4 shrink-0" />
              <span>Checklist</span>
            </button>
          </nav>
        )}

        {mode === "format" && (
          <div className="flex items-center gap-0.5 max-w-[calc(100vw-2.25rem)]">
            <button
              type="button"
              onPointerDown={e => e.preventDefault()}
              onClick={() => onChangeMode("primary")}
              aria-label="Close formatting bar"
              className="h-11 w-11 inline-flex items-center justify-center rounded-full text-muted hover:text-ink shrink-0 cursor-pointer"
            >
              <Icon name="x" className="w-4.5 h-4.5" />
            </button>

            <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar pr-1">
              {FORMAT_ITEMS.map(item => {
                const pressed = item.alignMatch
                  ? formatState.align === item.alignMatch
                  : item.activeKey
                    ? Boolean(formatState[item.activeKey])
                    : false;
                return (
                  <button
                    key={item.cmd}
                    type="button"
                    aria-label={item.label}
                    aria-pressed={pressed}
                    onPointerDown={e => e.preventDefault()}
                    onClick={() => onFormat(item.cmd)}
                    className={`h-11 min-w-10 px-2.5 inline-flex items-center justify-center rounded-full text-[13px] font-semibold shrink-0 transition-colors cursor-pointer ${
                      pressed ? "bg-accent-soft text-accent" : "text-ink"
                    }`}
                  >
                    {item.icon ? (
                      <Icon name={item.icon} className="w-4 h-4" />
                    ) : (
                      <span>{item.textLabel}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {mode === "action" && (
          <div className="flex items-center gap-2 px-1">
            <span className="text-[13px] font-medium text-ink pl-2 max-w-[130px] truncate">
              {reviewTitle || "Review changes"}
            </span>
            <button
              type="button"
              onClick={onDiscardReview}
              className="h-10 px-3 rounded-full text-[13px] font-medium text-muted hover:text-ink cursor-pointer whitespace-nowrap"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={onAcceptReview}
              className="h-10 px-3.5 rounded-full bg-accent text-accent-ink text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Icon name="check" className="w-3.5 h-3.5" />
              <span>Accept</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
