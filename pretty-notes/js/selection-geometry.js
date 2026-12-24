export function extractRangeContext(range, boundaryEl, maxChars = 40) {
  if (!range || !boundaryEl) return { contextBefore: "", contextAfter: "" };
  let contextBefore = "";
  let contextAfter = "";
  try {
    const before = document.createRange();
    before.selectNodeContents(boundaryEl);
    before.setEnd(range.startContainer, range.startOffset);
    contextBefore = before.toString().slice(-maxChars);
  } catch {}
  try {
    const after = document.createRange();
    after.selectNodeContents(boundaryEl);
    after.setStart(range.endContainer, range.endOffset);
    contextAfter = after.toString().slice(0, maxChars);
  } catch {}
  return { contextBefore, contextAfter };
}

export function getSelectionRect(range) {
  if (!range) return null;
  try {
    const rects = [...range.getClientRects()].filter(r => r.width > 0 || r.height > 0);
    if (rects.length) {
      const top = Math.min(...rects.map(r => r.top));
      const bottom = Math.max(...rects.map(r => r.bottom));
      const left = Math.min(...rects.map(r => r.left));
      const right = Math.max(...rects.map(r => r.right));
      return { top, bottom, left, right, width: right - left, height: bottom - top };
    }
    const r = range.getBoundingClientRect();
    if (r.width > 0 || r.height > 0) return r;
  } catch {}
  return null;
}

export function getTextareaApproxRect(ta) {
  const rect = ta.getBoundingClientRect();
  const cs = getComputedStyle(ta);
  const lineHeight = parseFloat(cs.lineHeight) || 24;
  const padTop = parseFloat(cs.paddingTop) || 0;
  const textBefore = (ta.value || "").slice(0, ta.selectionStart || 0);
  const lineIdx = textBefore.split("\n").length - 1;
  const top = Math.max(rect.top, Math.min(rect.bottom - lineHeight, rect.top + padTop + lineIdx * lineHeight - ta.scrollTop));
  return {
    top,
    bottom: Math.min(rect.bottom, top + lineHeight),
    left: rect.left + Math.min(rect.width * 0.35, 160),
    right: rect.right,
    width: 120,
    height: lineHeight
  };
}
