import { useEffect, useMemo, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent } from "react";
import { renderMarkdownToSafeHtml } from "../core/editor/preview.ts";
import { Icon } from "./icons.tsx";
import { applyProseEffects } from "./prose-effects.ts";

interface MarkdownBlockViewProps {
  blockIdx: number;
  raw: string;
  themeKey: string;
  readOnly?: boolean;
  onClickEdit?: (blockIdx: number) => void;
  onToggleTask?: (blockIdx: number, checkboxIndex: number, checked: boolean) => void;
  onMermaidExported?: (ok: boolean) => void;
}

export function MarkdownBlockView({
  blockIdx,
  raw,
  themeKey,
  readOnly = false,
  onClickEdit,
  onToggleTask,
  onMermaidExported
}: MarkdownBlockViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const safeHtml = useMemo(() => renderMarkdownToSafeHtml(raw), [raw]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let cancelled = false;
    applyProseEffects({
      root: el,
      diagramPrefix: `blk-${blockIdx}`,
      readOnly,
      onMermaidExported,
      isCancelled: () => cancelled
    });
    return () => {
      cancelled = true;
    };
  }, [blockIdx, safeHtml, themeKey, readOnly, onMermaidExported]);

  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const cb = target.closest<HTMLInputElement>('input[type="checkbox"]');
    if (cb && rootRef.current?.contains(cb)) {
      e.stopPropagation();
      const cbIdx = Number(cb.dataset.cbIdx ?? 0);
      onToggleTask?.(blockIdx, cbIdx, cb.checked);
      return;
    }

    if (target.closest("a, button, input, label, select, textarea")) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;

    onClickEdit?.(blockIdx);
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (readOnly || e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onClickEdit?.(blockIdx);
    }
  };

  return (
    <div
      data-block-idx={blockIdx}
      tabIndex={readOnly ? undefined : 0}
      aria-label={readOnly ? undefined : `Block ${blockIdx + 1}, press Enter to edit`}
      onClick={readOnly ? undefined : handleClick}
      onKeyDown={readOnly ? undefined : handleKeyDown}
      className={
        readOnly
          ? "relative"
          : "group relative rounded-lg px-2.5 -mx-2.5 py-1 hover:bg-panel-hover/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent transition-colors cursor-pointer"
      }
    >
      <div
        ref={rootRef}
        className="pnr-prose"
        dangerouslySetInnerHTML={{ __html: safeHtml }}
      />
      {!readOnly && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onClickEdit?.(blockIdx);
          }}
          aria-label={`Edit block ${blockIdx + 1}`}
          title="Edit block"
          className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity absolute top-1.5 right-1.5 p-1 rounded text-muted hover:text-ink hover:bg-panel/80 cursor-pointer"
        >
          <Icon name="edit" className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
