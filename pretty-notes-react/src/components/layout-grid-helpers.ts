import { flushSync } from "react-dom";
import { resolveSelectionScope } from "../core/diff/selection-range.ts";
import type { SelectionScope } from "../core/diff/selection-range.ts";
import type { HeaderLabel, LayoutDocument, LayoutSection } from "../core/layouts/model.ts";
import {
  migrateSectionKeyMaps,
  parseLayoutDocument,
  replaceSectionText
} from "../core/layouts/model.ts";

export const HEADER_RULE_CHOICES: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "Auto" },
  { value: "title", label: "Title" },
  { value: "date", label: "Date" },
  { value: "course", label: "Course" },
  { value: "topic", label: "Topic" },
  { value: "other", label: "Other" }
];

export function resolveHeaderRuleDisplay(
  section: LayoutSection,
  headerLabels: Record<string, string> | undefined
): string {
  const explicit = headerLabels?.[section.key];
  if (explicit) return explicit;
  return section.ruleLabel ?? "";
}

export function normalizeHeaderRuleSelection(value: string): HeaderLabel | "" {
  return value === "title" ||
    value === "date" ||
    value === "course" ||
    value === "topic" ||
    value === "other"
    ? value
    : "";
}

export function commitSectionRawChange({
  doc,
  section,
  sectionIdx,
  nextRaw,
  assignments,
  headerLabels
}: {
  doc: LayoutDocument;
  section: LayoutSection;
  sectionIdx: number;
  nextRaw: string;
  assignments?: Record<string, string>;
  headerLabels?: Record<string, string>;
}): {
  nextBody: string;
  nextKey: string;
  nextDoc: LayoutDocument;
  layoutAssignments?: Record<string, string>;
  layoutHeaderLabels?: Record<string, string>;
} {
  const nextBody = replaceSectionText(doc, section.key, nextRaw);
  const nextDoc = parseLayoutDocument(nextBody);
  const migrated = migrateSectionKeyMaps({
    assignments,
    headerLabels,
    oldKey: section.key,
    nextDoc,
    oldIndex: sectionIdx,
    oldStart: section.start
  });
  return {
    nextBody,
    nextKey: migrated.nextKey ?? section.key,
    nextDoc,
    ...(migrated.changed
      ? {
          layoutAssignments: migrated.layoutAssignments,
          layoutHeaderLabels: migrated.layoutHeaderLabels
        }
      : {})
  };
}

export function readLayoutSelectionScope({
  noteBody,
  doc,
  sectionKey,
  draftRaw,
  textarea
}: {
  noteBody: string;
  doc: LayoutDocument;
  sectionKey: string | null;
  draftRaw: string;
  textarea: HTMLTextAreaElement | null;
}): SelectionScope | null {
  if (sectionKey && textarea && document.activeElement === textarea) {
    const start = textarea.selectionStart ?? 0;
    const end = textarea.selectionEnd ?? 0;
    if (end > start) {
      const selected = draftRaw.slice(start, end);
      if (selected.trim()) {
        const sec = doc.sections.find(s => s.key === sectionKey);
        return resolveSelectionScope({
          fullBody: sec ? replaceSectionText(doc, sec.key, draftRaw) : noteBody,
          selectedText: selected,
          sourceStart: sec ? sec.start + start : undefined,
          sourceEnd: sec ? sec.start + end : undefined,
          blockStart: sec?.start ?? null,
          blockRaw: draftRaw
        });
      }
    }
  }
  const sel = window.getSelection?.();
  const gridEl = typeof document !== "undefined" ? document.getElementById("pnr-layout-grid") : null;
  if (!sel || sel.isCollapsed || !gridEl) return null;
  const selectedText = sel.toString();
  if (!selectedText.trim()) return null;
  if (!gridEl.contains(sel.anchorNode) && !gridEl.contains(sel.focusNode)) return null;
  return resolveSelectionScope({ fullBody: noteBody, selectedText });
}

export function prefersReducedMotionNow(): boolean {
  if (typeof document !== "undefined") {
    if (document.documentElement.dataset.motion === "reduced") return true;
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return false;
}

export function runWithEditorViewTransition(update: () => void): void {
  const doc = typeof document !== "undefined" ? (document as Document & { startViewTransition?: (cb: () => void) => unknown }) : null;
  if (!doc || typeof doc.startViewTransition !== "function" || prefersReducedMotionNow()) {
    update();
    return;
  }
  try {
    doc.startViewTransition(() => {
      flushSync(update);
    });
  } catch {
    update();
  }
}
