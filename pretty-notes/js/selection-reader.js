import { resolveSelectionScope } from "./selection-range.js";
import { extractRangeContext, getSelectionRect, getTextareaApproxRect } from "./selection-geometry.js";

export function isEditorSelectionTarget(el) {
  return Boolean(
    el?.closest?.("#noteDocument, #layoutGrid, #mobileEditorShell") &&
    !el.closest("dialog, #review, #aiPanel, #notesRail, #mobileMoreMenu, #testTextMenu, #slashMenu, .aidock, #toolbar, #selectionToolbox")
  );
}

export function readDesktopTextareaSelection(activeEl, {
  getActiveBody,
  liveEditor,
  layoutController
}) {
  if (!(activeEl instanceof HTMLTextAreaElement)) return null;
  const start = activeEl.selectionStart ?? 0;
  const end = activeEl.selectionEnd ?? 0;
  if (end <= start) return null;
  const rawText = activeEl.value.slice(start, end);
  if (!rawText.trim()) return null;

  const body = getActiveBody() || "";
  const inLive = Boolean(activeEl.closest("#noteDocument"));
  const inLayout = Boolean(activeEl.closest("#layoutGrid"));
  if (!inLive && !inLayout) return null;

  let scope = null;
  if (inLive) {
    const info = liveEditor?.getTextareaSelectionInfo?.();
    if (info && info.end > info.start) {
      scope = resolveSelectionScope({
        fullBody: body,
        selectedText: info.text,
        sourceStart: info.absStart,
        sourceEnd: info.absEnd,
        blockStart: info.blockStart,
        blockRaw: info.blockRaw,
        contextBefore: info.contextBefore,
        contextAfter: info.contextAfter
      });
    }
  } else if (inLayout) {
    const secKey = activeEl.closest(".layout-section[data-section-key]")?.dataset?.sectionKey;
    const secInfo = secKey ? layoutController?.getSectionRangeInfo?.(secKey) : null;
    if (secInfo) {
      scope = resolveSelectionScope({
        fullBody: body,
        selectedText: rawText,
        sourceStart: secInfo.start + start,
        sourceEnd: secInfo.start + end,
        blockStart: secInfo.start,
        blockRaw: secInfo.raw
      });
    }
  }
  if (!scope) scope = resolveSelectionScope({ fullBody: body, selectedText: rawText });
  if (!scope) return null;

  return {
    scope,
    rawText,
    rect: getTextareaApproxRect(activeEl),
    targetEl: activeEl,
    editable: !activeEl.readOnly && !activeEl.disabled,
    fallbackRoot: activeEl
  };
}

export function readRenderedDomSelection({
  getActiveBody,
  isMobileViewport,
  liveEditor,
  layoutController,
  mobileEditor,
  noteDocument,
  layoutGrid
}) {
  const sel = window.getSelection?.();
  if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
  const rawText = sel.toString();
  if (!rawText.trim()) return null;

  const range = sel.getRangeAt(0);
  const startEl = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
  const endEl = range.endContainer.nodeType === 3 ? range.endContainer.parentElement : range.endContainer;
  if (!startEl || !endEl || !isEditorSelectionTarget(startEl)) return null;

  const body = getActiveBody() || "";

  if (isMobileViewport()) {
    const startZone = startEl.closest(".mobile-rich-zone");
    const endZone = endEl.closest(".mobile-rich-zone");
    if (!startZone && !endZone) return null;
    const info = mobileEditor?.getLastSelectionInfo?.();
    const scope = resolveSelectionScope({
      fullBody: body,
      selectedText: rawText,
      blockStart: info?.segStart ?? null,
      blockRaw: info?.segRaw ?? null,
      contextBefore: info?.contextBefore || "",
      contextAfter: info?.contextAfter || ""
    });
    if (!scope) return null;
    return {
      scope,
      rawText,
      rect: getSelectionRect(range),
      targetEl: startZone || endZone,
      editable: true,
      fallbackRoot: startZone || endZone
    };
  }

  const startBlock = startEl.closest(".note-block[data-block-idx]");
  const endBlock = endEl.closest(".note-block[data-block-idx]");
  if (startBlock && endBlock) {
    const i1 = Number(startBlock.dataset.blockIdx);
    const i2 = Number(endBlock.dataset.blockIdx);
    const minIdx = Math.min(i1, i2);
    const maxIdx = Math.max(i1, i2);
    const firstInfo = liveEditor?.getBlockRangeInfo?.(minIdx);
    const lastInfo = liveEditor?.getBlockRangeInfo?.(maxIdx);
    const ctx = minIdx === maxIdx ? extractRangeContext(range, startBlock) : { contextBefore: "", contextAfter: "" };
    const scope = resolveSelectionScope({
      fullBody: body,
      selectedText: rawText,
      blockStart: firstInfo?.start ?? null,
      blockRaw: (firstInfo && lastInfo) ? body.slice(firstInfo.start, lastInfo.end) : null,
      contextBefore: ctx.contextBefore,
      contextAfter: ctx.contextAfter
    });
    if (!scope) return null;
    return {
      scope,
      rawText,
      rect: getSelectionRect(range),
      targetEl: null,
      editable: false,
      fallbackRoot: noteDocument
    };
  }

  const startSec = startEl.closest(".layout-section[data-section-key]");
  const endSec = endEl.closest(".layout-section[data-section-key]");
  if (startSec && endSec) {
    const sKey = startSec.dataset.sectionKey;
    const secInfo = sKey === endSec.dataset.sectionKey ? layoutController?.getSectionRangeInfo?.(sKey) : null;
    const ctx = secInfo ? extractRangeContext(range, startSec) : { contextBefore: "", contextAfter: "" };
    const scope = resolveSelectionScope({
      fullBody: body,
      selectedText: rawText,
      blockStart: secInfo?.start ?? null,
      blockRaw: secInfo?.raw ?? null,
      contextBefore: ctx.contextBefore,
      contextAfter: ctx.contextAfter
    });
    if (!scope) return null;
    return {
      scope,
      rawText,
      rect: getSelectionRect(range),
      targetEl: null,
      editable: false,
      fallbackRoot: layoutGrid
    };
  }

  return null;
}
