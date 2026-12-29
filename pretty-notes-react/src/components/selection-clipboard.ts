import type { SelectionScope } from "../core/diff/selection-range.ts";

export async function copySelectionText(scope: SelectionScope | null): Promise<void> {
  const text = scope?.text || window.getSelection?.()?.toString() || "";
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    document.execCommand?.("copy");
  }
}

export function cutFromTextarea(ta: HTMLTextAreaElement | null): void {
  if (!ta) return;
  ta.focus();
  document.execCommand?.("cut");
}

export async function pasteIntoTextarea(
  ta: HTMLTextAreaElement | null,
  onClipboardBlocked: () => void
): Promise<void> {
  if (!ta) return;
  ta.focus();
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? start;
      ta.setRangeText(text, start, end, "end");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
  } catch {
    onClipboardBlocked();
  }
}

export function selectSurfaceContents(ta: HTMLTextAreaElement | null, isLayoutActive: boolean): void {
  if (ta && document.activeElement === ta) {
    ta.select();
    return;
  }
  const docEl = document.getElementById(isLayoutActive ? "pnr-layout-grid" : "pnr-note-document");
  if (!docEl) return;
  const range = document.createRange();
  range.selectNodeContents(docEl);
  const sel = window.getSelection?.();
  sel?.removeAllRanges();
  sel?.addRange(range);
}
