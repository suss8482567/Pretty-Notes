import { useEffect, useMemo, useRef } from "react";
import type { DragEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent, RefObject } from "react";
import { handleListEnter } from "../core/editor/list-editing.ts";
import { renderMarkdownToSafeHtml } from "../core/editor/preview.ts";
import { getDisplayRawForSection } from "../core/layouts/model.ts";
import type { LayoutSection } from "../core/layouts/model.ts";
import { Icon } from "./icons.tsx";
import { HEADER_RULE_CHOICES, resolveHeaderRuleDisplay } from "./layout-grid-helpers.ts";
import { applyProseEffects } from "./prose-effects.ts";

interface LayoutSectionCardProps {
  section: LayoutSection;
  sectionIndex: number;
  boxId: string;
  boxName: string;
  themeKey: string;
  editMode: boolean;
  isEditing: boolean;
  isDragging: boolean;
  draftHeading: string;
  draftRaw: string;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  headerLabels?: Record<string, string>;
  onStartEdit: (section: LayoutSection) => void;
  onDraftHeadingChange: (value: string) => void;
  onDraftRawChange: (value: string) => void;
  onCommitEdit: () => void;
  onCancelEdit: () => void;
  onToggleTask: (section: LayoutSection, cbIdx: number, checked: boolean) => void;
  onHeaderRuleChange: (sectionKey: string, value: string) => void;
  onOpenMoveMenu: (sectionKey: string, boxId: string, anchor: HTMLElement) => void;
  onDragStart: (e: DragEvent<HTMLElement>, sectionKey: string) => void;
  onDragEnd: () => void;
  onMermaidExported: (ok: boolean) => void;
}

export function LayoutSectionCard({
  section,
  sectionIndex,
  boxId,
  boxName,
  themeKey,
  editMode,
  isEditing,
  isDragging,
  draftHeading,
  draftRaw,
  textareaRef,
  headerLabels,
  onStartEdit,
  onDraftHeadingChange,
  onDraftRawChange,
  onCommitEdit,
  onCancelEdit,
  onToggleTask,
  onHeaderRuleChange,
  onOpenMoveMenu,
  onDragStart,
  onDragEnd,
  onMermaidExported
}: LayoutSectionCardProps) {
  const previewRef = useRef<HTMLDivElement>(null);
  const displayRaw = useMemo(() => getDisplayRawForSection(section, boxName), [section, boxName]);
  const safeHtml = useMemo(
    () => (displayRaw ? renderMarkdownToSafeHtml(displayRaw) : ""),
    [displayRaw]
  );

  useEffect(() => {
    if (isEditing || !safeHtml || !previewRef.current) return;
    let cancelled = false;
    applyProseEffects({
      root: previewRef.current,
      diagramPrefix: `sec-${section.key.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
      onMermaidExported,
      isCancelled: () => cancelled
    });
    return () => {
      cancelled = true;
    };
  }, [isEditing, safeHtml, section.key, themeKey, onMermaidExported]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!isEditing || !el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(88, Math.min(440, el.scrollHeight))}px`;
  }, [isEditing, draftRaw, textareaRef]);

  const handleTextareaKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancelEdit();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      onCommitEdit();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const el = e.currentTarget;
      const res = handleListEnter(draftRaw, el.selectionStart, el.selectionEnd);
      if (res.handled) {
        e.preventDefault();
        onDraftRawChange(res.value);
        requestAnimationFrame(() => {
          textareaRef.current?.setSelectionRange(res.selectionStart, res.selectionEnd);
        });
      }
    }
  };

  const handlePreviewClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const cb = target.closest<HTMLInputElement>('input[type="checkbox"]');
    if (cb && previewRef.current?.contains(cb)) {
      e.stopPropagation();
      const cbIdx = Number(cb.dataset.cbIdx ?? 0);
      onToggleTask(section, cbIdx, cb.checked);
      return;
    }
    if (editMode) return;
    if (target.closest("a, button, input, label, select, textarea")) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
    onStartEdit(section);
  };

  const headerRuleValue = resolveHeaderRuleDisplay(section, headerLabels);
  const canDrag = editMode && !isEditing;

  return (
    <article
      data-section-key={section.key}
      data-kind={section.kind}
      draggable={canDrag}
      onDragStart={canDrag ? e => onDragStart(e, section.key) : undefined}
      onDragEnd={canDrag ? onDragEnd : undefined}
      className={`pnr-layout-section flex flex-col gap-1.5 min-w-0 ${
        sectionIndex > 0 ? "pt-2.5 border-t border-line" : ""
      } ${canDrag ? "cursor-grab active:cursor-grabbing" : ""} ${
        isDragging ? "opacity-50" : ""
      }`}
    >
      {isEditing ? (
        <div className="flex flex-col gap-2">
          {section.kind === "heading" && (
            <input
              type="text"
              aria-label="Section heading"
              value={draftHeading}
              placeholder="Section title…"
              onChange={e => onDraftHeadingChange(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  onCancelEdit();
                } else if (e.key === "Enter" || ((e.ctrlKey || e.metaKey) && e.key === "Enter")) {
                  e.preventDefault();
                  onCommitEdit();
                }
              }}
              className="w-full pb-1 border-b border-line focus:border-accent bg-transparent font-serif text-[15.5px] font-semibold text-ink focus:outline-none"
            />
          )}

          <textarea
            ref={textareaRef}
            aria-label={`Edit ${boxName} section in Markdown`}
            spellCheck={false}
            rows={Math.max(3, Math.min(14, draftRaw.split("\n").length + 1))}
            value={draftRaw}
            onChange={e => onDraftRawChange(e.target.value)}
            onKeyDown={handleTextareaKeyDown}
            className="w-full min-h-[88px] px-2.5 py-2 rounded-lg border border-line-strong bg-canvas font-mono text-[14px] leading-relaxed text-ink focus:outline-none focus:border-accent resize-y"
          />

          <div className="flex items-center justify-between gap-2 flex-wrap text-[11.5px] text-muted">
            <span>Markdown · Esc cancels · Ctrl+Enter saves</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onCancelEdit}
                className="h-7 px-2 rounded-md text-[12px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onCommitEdit}
                className="h-7 px-2.5 rounded-md bg-accent text-accent-ink text-[12px] font-medium inline-flex items-center gap-1 hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Icon name="check" className="w-3.5 h-3.5" />
                <span>Done</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div
              onClick={handlePreviewClick}
              className={`min-w-0 flex-1 ${!editMode ? "cursor-text" : ""}`}
            >
              {!displayRaw ? (
                <p className="text-[13.5px] text-muted italic">No text yet</p>
              ) : (
                <div
                  ref={previewRef}
                  className="pnr-prose pnr-layout-prose"
                  dangerouslySetInnerHTML={{ __html: safeHtml }}
                />
              )}
            </div>

            {section.kind === "topline" && (
              <select
                aria-label={`Header rule for ${section.raw.trim() || "line"}`}
                value={headerRuleValue}
                onClick={e => e.stopPropagation()}
                onChange={e => onHeaderRuleChange(section.key, e.target.value)}
                className="h-6 pl-1.5 pr-5 rounded-md border border-line bg-canvas text-[11.5px] text-muted hover:text-ink focus:outline-none focus:ring-1 focus:ring-accent shrink-0 cursor-pointer"
              >
                {HEADER_RULE_CHOICES.map(opt => (
                  <option key={opt.value || "auto"} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="pnr-section-actions flex items-center justify-end gap-1 pt-0.5 text-[12px] text-muted">
            {editMode && (
              <>
                <span
                  aria-hidden="true"
                  title="Drag section to another box"
                  className="mr-auto inline-flex items-center text-muted/80 select-none"
                >
                  <Icon name="grip" className="w-3.5 h-3.5" />
                </span>
                <button
                  type="button"
                  draggable={false}
                  aria-haspopup="menu"
                  aria-label={`Move ${section.heading || boxName} section`}
                  onClick={e => {
                    e.stopPropagation();
                    onOpenMoveMenu(section.key, boxId, e.currentTarget);
                  }}
                  className="h-7 px-2 rounded-md inline-flex items-center gap-1 text-[12px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
                >
                  <Icon name="arrowRight" className="w-3.5 h-3.5" />
                  <span>Move</span>
                </button>
              </>
            )}

            <button
              type="button"
              draggable={false}
              aria-label={`Edit ${section.heading || boxName} section`}
              onClick={e => {
                e.stopPropagation();
                onStartEdit(section);
              }}
              className="h-7 px-2 rounded-md inline-flex items-center gap-1 text-[12px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
            >
              <Icon name="edit" className="w-3.5 h-3.5" />
              <span>Edit</span>
            </button>
          </div>
        </>
      )}
    </article>
  );
}
