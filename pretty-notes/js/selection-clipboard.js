/**
 * Clipboard and select-all helpers for the custom selection toolbox.
 * Works uniformly across <textarea>, contentEditable zones, and rendered note blocks.
 */

export function isEditableElement(el) {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    return !el.readOnly && !el.disabled;
  }
  return Boolean(el.isContentEditable || el.closest?.('[contenteditable="true"]'));
}

export function getEditableTarget(node) {
  const el = node?.nodeType === 3 ? node.parentElement : node;
  if (!el) return null;
  if (el instanceof HTMLTextAreaElement && !el.readOnly && !el.disabled) return el;
  const ce = el.closest?.('.mobile-rich-zone[contenteditable="true"]');
  return ce || null;
}

export async function copySelectedText(text) {
  const value = String(text || "");
  if (!value) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall back to execCommand when clipboard permission is unavailable.
  }
  try {
    return Boolean(document.execCommand?.("copy"));
  } catch {
    return false;
  }
}

export async function cutSelection(targetEl, selectedText) {
  if (!targetEl || !isEditableElement(targetEl)) return false;
  const copied = await copySelectedText(selectedText);
  if (!copied) return false;

  if (targetEl instanceof HTMLTextAreaElement) {
    const start = targetEl.selectionStart ?? 0;
    const end = targetEl.selectionEnd ?? 0;
    if (end > start) {
      targetEl.focus();
      targetEl.setRangeText("", start, end, "end");
      targetEl.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
    return false;
  }

  try {
    if (document.execCommand?.("cut")) return true;
  } catch {
    // Fall through to manual range delete.
  }
  const sel = window.getSelection?.();
  if (sel && sel.rangeCount && !sel.isCollapsed) {
    const range = sel.getRangeAt(0);
    range.deleteContents();
    targetEl.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }
  return false;
}

export async function pasteIntoTarget(targetEl) {
  if (!targetEl || !isEditableElement(targetEl)) return { ok: false, reason: "readonly" };
  let text = "";
  try {
    if (navigator.clipboard?.readText) {
      text = await navigator.clipboard.readText();
    } else {
      return { ok: false, reason: "unsupported" };
    }
  } catch {
    return { ok: false, reason: "denied" };
  }
  if (!text) return { ok: false, reason: "empty" };

  targetEl.focus();
  if (targetEl instanceof HTMLTextAreaElement) {
    const start = targetEl.selectionStart ?? targetEl.value.length;
    const end = targetEl.selectionEnd ?? start;
    targetEl.setRangeText(text, start, end, "end");
    targetEl.dispatchEvent(new Event("input", { bubbles: true }));
    return { ok: true };
  }

  try {
    if (document.execCommand?.("insertText", false, text)) {
      return { ok: true };
    }
  } catch {
    // Manual range insertion fallback below.
  }
  const sel = window.getSelection?.();
  if (sel && sel.rangeCount) {
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    targetEl.dispatchEvent(new Event("input", { bubbles: true }));
    return { ok: true };
  }
  return { ok: false, reason: "failed" };
}

export function selectAllInTarget(targetEl, fallbackRoot = null) {
  if (targetEl instanceof HTMLTextAreaElement) {
    targetEl.focus();
    targetEl.select();
    return true;
  }
  const root = targetEl || fallbackRoot;
  if (!root) return false;
  try {
    const sel = window.getSelection?.();
    if (!sel) return false;
    const range = document.createRange();
    range.selectNodeContents(root);
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  } catch {
    return false;
  }
}
