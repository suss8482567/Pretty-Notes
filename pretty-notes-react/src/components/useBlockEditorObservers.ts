import { useCallback, useEffect } from "react";
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";
import type { MarkdownBlock } from "../core/editor/markdown-blocks.ts";
import { resolveSelectionScope } from "../core/diff/selection-range.ts";
import type { SelectionScope } from "../core/diff/selection-range.ts";
import { computeNextBodyForEdit, computeTextareaSelectionOffsets } from "./block-editor-helpers.ts";
import type { ActiveEdit } from "./block-editor-helpers.ts";

export function useBlockEditorObservers({
  activeEdit,
  activeEditRef,
  setActiveEdit,
  textareaRef,
  blocksRef,
  getPendingBody,
  commit,
  onSelectionScopeChange
}: {
  activeEdit: ActiveEdit | null;
  activeEditRef: MutableRefObject<ActiveEdit | null>;
  setActiveEdit: Dispatch<SetStateAction<ActiveEdit | null>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  blocksRef: MutableRefObject<MarkdownBlock[]>;
  getPendingBody: () => string;
  commit: () => string;
  onSelectionScopeChange?: (scope: SelectionScope | null) => void;
}) {
  useEffect(() => {
    if (!activeEdit) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("#pnr-active-block") || target.closest("#pnr-toolbar") || target.closest("#pnr-slash-menu")) {
        return;
      }
      if (activeEditRef.current?.editorKind === "mermaid") {
        activeEditRef.current = null;
        setActiveEdit(null);
        return;
      }
      commit();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [activeEdit, activeEditRef, commit, setActiveEdit]);

  const readSelectionScope = useCallback(
    (useCommittedPreview = true): SelectionScope | null => {
      const noteBody = getPendingBody();
      const ta = textareaRef.current;
      const edit = activeEditRef.current;
      if (ta && edit && document.activeElement === ta && ta.selectionEnd > ta.selectionStart) {
        const selected = ta.value.slice(ta.selectionStart, ta.selectionEnd);
        if (selected.trim()) {
          const offsets = computeTextareaSelectionOffsets(edit, blocksRef.current, noteBody, ta.selectionStart, ta.selectionEnd);
          const fullBody = useCommittedPreview
            ? computeNextBodyForEdit(edit, ta.value, blocksRef.current, noteBody)
            : noteBody;
          return resolveSelectionScope({
            fullBody,
            selectedText: selected,
            sourceStart: offsets.sourceStart,
            sourceEnd: offsets.sourceEnd,
            blockStart: offsets.blockStart,
            blockRaw: offsets.blockRaw
          });
        }
      }
      const sel = window.getSelection?.();
      const docEl = document.getElementById("pnr-note-document");
      if (!sel || sel.isCollapsed || !docEl) return null;
      const selectedText = sel.toString();
      if (!selectedText.trim()) return null;
      if (!docEl.contains(sel.anchorNode) && !docEl.contains(sel.focusNode)) return null;
      return resolveSelectionScope({ fullBody: noteBody, selectedText });
    },
    [activeEditRef, blocksRef, getPendingBody, textareaRef]
  );

  useEffect(() => {
    if (!onSelectionScopeChange) return;
    const onSelectionChange = () => onSelectionScopeChange(readSelectionScope(true));
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, [onSelectionScopeChange, readSelectionScope]);

  return { readSelectionScope };
}
