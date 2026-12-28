import { useEffect, useMemo, useRef } from "react";
import type { MouseEvent } from "react";
import {
  exportStandaloneMermaidSvg,
  getShortMermaidError,
  renderMarkdownToSafeHtml,
  renderMermaidSvgSafe
} from "../core/editor/preview.ts";
import { Icon } from "./icons.tsx";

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

    // Wrap tables in horizontal scroll containers so wide tables never overflow.
    el.querySelectorAll("table").forEach(table => {
      if (table.parentElement?.classList.contains("pnr-table-scroll")) return;
      const wrap = document.createElement("div");
      wrap.className = "pnr-table-scroll";
      table.parentNode?.insertBefore(wrap, table);
      wrap.appendChild(table);
    });

    // Enable interactive task checkboxes directly inside rendered blocks.
    const checkboxes = el.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    checkboxes.forEach((cb, cbIdx) => {
      cb.disabled = false;
      cb.dataset.cbIdx = String(cbIdx);
      const li = cb.closest("li");
      if (li) {
        li.classList.add("pnr-task-item");
        li.dataset.checked = cb.checked ? "true" : "false";
      }
    });

    // Render Mermaid fenced code blocks cleanly with safe SVG sanitization.
    let cancelled = false;
    const mermaidCodes = Array.from(el.querySelectorAll<HTMLElement>("pre > code.language-mermaid"));
    mermaidCodes.forEach(async (codeEl, mIdx) => {
      const pre = codeEl.parentElement;
      if (!pre) return;
      const def = codeEl.textContent || "";
      try {
        const svg = await renderMermaidSvgSafe(`blk-${blockIdx}-${mIdx}`, def);
        if (cancelled || !pre.isConnected) return;
        const wrap = document.createElement("div");
        wrap.className = "pnr-mmd-wrap";
        const svgHost = document.createElement("div");
        svgHost.className = "pnr-mmd-svg";
        svgHost.innerHTML = svg;
        wrap.appendChild(svgHost);

        const dlBtn = document.createElement("button");
        dlBtn.type = "button";
        dlBtn.className = "pnr-mmd-dl";
        dlBtn.textContent = "Download SVG";
        dlBtn.addEventListener("click", ev => {
          ev.stopPropagation();
          exportStandaloneMermaidSvg(def, `diagram-${blockIdx + 1}.svg`)
            .then(ok => onMermaidExported?.(ok))
            .catch(() => onMermaidExported?.(false));
        });
        wrap.appendChild(dlBtn);
        pre.replaceWith(wrap);
      } catch (err) {
        if (cancelled || !pre.isConnected) return;
        const errEl = document.createElement("div");
        errEl.className = "pnr-mmd-err";
        errEl.textContent = `Check diagram syntax: ${getShortMermaidError(err)}`;
        pre.replaceWith(errEl);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [blockIdx, safeHtml, themeKey, onMermaidExported]);

  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    // Task checkbox toggle updates Markdown directly without entering edit mode.
    const cb = target.closest<HTMLInputElement>('input[type="checkbox"]');
    if (cb && rootRef.current?.contains(cb)) {
      e.stopPropagation();
      const cbIdx = Number(cb.dataset.cbIdx ?? 0);
      onToggleTask(blockIdx, cbIdx, cb.checked);
      return;
    }

    // Do not hijack link, button, or active text-selection clicks.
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
