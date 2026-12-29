import { useEffect, useMemo, useRef } from "react";
import type { MouseEvent } from "react";
import { renderMarkdownToSafeHtml } from "../core/editor/preview.ts";
import { Icon } from "./icons.tsx";
import { applyProseEffects } from "./prose-effects.ts";

interface MarkdownBlockViewProps {
  blockIdx: number;
  raw: string;
  themeKey: string;
  onClickEdit: (blockIdx: number) => void;
  onToggleTask: (blockIdx: number, checkboxIndex: number, checked: boolean) => void;
  onMermaidExported?: (ok: boolean) => void;
}

export function MarkdownBlockView({
  blockIdx,
  raw,
  themeKey,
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
      onMermaidExported,
      isCancelled: () => cancelled
    });
    return () => {
      cancelled = true;
    };
  }, [blockIdx, safeHtml, themeKey, onMermaidExported]);

  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const cb = target.closest<HTMLInputElement>('input[type="checkbox"]');
    if (cb && rootRef.current?.contains(cb)) {
      e.stopPropagation();
      const cbIdx = Number(cb.dataset.cbIdx ?? 0);
      onToggleTask(blockIdx, cbIdx, cb.checked);
      return;
    }

    if (target.closest("a, button, input, label, select, textarea")) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;

    onClickEdit(blockIdx);
  };

  return (
    <div
      data-block-idx={blockIdx}
      onClick={handleClick}
      className="group relative rounded-lg px-2.5 -mx-2.5 py-1 hover:bg-panel-hover/35 transition-colors cursor-pointer"
    >
      <div
        ref={rootRef}
        className="pnr-prose"
        dangerouslySetInnerHTML={{ __html: safeHtml }}
      />
      <button
        type="button"
        onClick={e => {
          e.stopPropagation();
          onClickEdit(blockIdx);
        }}
        aria-label={`Edit block ${blockIdx + 1}`}
        title="Edit block"
        className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity absolute top-1.5 right-1.5 p-1 rounded text-muted hover:text-ink hover:bg-panel/80 cursor-pointer"
      >
        <Icon name="edit" className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
