import {
  copySelectedText,
  cutSelection,
  getEditableTarget,
  pasteIntoTarget,
  selectAllInTarget
} from "./selection-clipboard.js";
import { formatSelectionSummaryLabel } from "./selection-range.js";
import {
  isEditorSelectionTarget as isEditorTarget,
  readDesktopTextareaSelection as readTextareaSelection,
  readRenderedDomSelection as readDomSelection
} from "./selection-reader.js";
import {
  positionDesktopContextMenu,
  positionMobileSelectionBar,
  renderDesktopToolbox,
  renderMobileToolbox
} from "./selection-toolbox-ui.js";
import {
  animateSelectionIslandEnter,
  animateSelectionIslandExit,
  cancelSelectionIslandAnimations,
  morphSelectionIslandContent
} from "./selection-toolbox-motion.js";

/**
 * Selection-aware AI & clipboard toolbox:
 * - Desktop: right-click inside the editor opens a vertical context toolbox
 *   (Shift+Right-Click or "Browser menu" keeps the native browser menu accessible).
 * - Mobile: selecting text opens a horizontal glass pill toolbox automatically while
 *   suppressing the default callout; "System" temporarily re-enables the native menu.
 */
export function createSelectionPrettyController({
  getActiveBody,
  isMobileViewport,
  isBlocked,
  liveEditor,
  layoutController,
  mobileEditor,
  onRunAiSelection,
  notify
}) {
  const prettyDockBtn = document.getElementById("pretty");
  const prettyDockLabel = document.getElementById("prettyLabel");
  const mobilePrettyLabel = document.getElementById("mobilePrettyLabel");
  const mobileSelHint = document.getElementById("aiWritingSelectionHint");
  const mobileSelText = document.getElementById("aiWritingSelectionText");
  const mobileSelClear = document.getElementById("aiWritingSelectionClear");
  const aiWritingDlg = document.getElementById("aiWritingDlg");
  const mobileShell = document.getElementById("mobileEditorShell");
  const noteDocument = document.getElementById("noteDocument");
  const layoutGrid = document.getElementById("layoutGrid");

  const toolboxEl = document.createElement("div");
  toolboxEl.id = "selectionToolbox";
  toolboxEl.className = "selection-toolbox";
  toolboxEl.hidden = true;
  document.body.appendChild(toolboxEl);

  let activeSelection = null; // { scope, rawText, rect, targetEl, editable, fallbackRoot }
  let menuOpen = false;
  let menuMode = "none"; // "none" | "desktop" | "mobile"
  let mobileSubMode = "main"; // "main" | "format" | "more"
  let islandClosing = false;
  let nativeBypassUntil = 0;
  let nativeResetTimer = 0;
  let rafId = 0;

  const isTouchMode = () => isMobileViewport() || Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
  const isNativeBypassActive = () => Date.now() < nativeBypassUntil;
  const getFormats = () => (typeof mobileEditor?.getActiveFormats === "function" ? mobileEditor.getActiveFormats() : {});

  function syncNativeCalloutSuppression() {
    const suppress = isTouchMode() && !isNativeBypassActive();
    mobileShell?.classList.toggle("suppress-native-callout", suppress);
    noteDocument?.classList.toggle("suppress-native-callout", suppress);
  }

  function enableNativeMenuBypass() {
    if (isTouchMode() && isNativeBypassActive()) {
      nativeBypassUntil = 0;
      clearTimeout(nativeResetTimer);
      syncNativeCalloutSuppression();
      if (menuMode === "mobile" && menuOpen) {
        renderMobileToolbox(toolboxEl, {
          editable: Boolean(activeSelection?.editable),
          mode: mobileSubMode,
          activeFormats: getFormats(),
          nativeBypassActive: false
        });
      }
      notify?.({
        level: "info",
        title: "Custom selection bar restored",
        message: "Selecting text will open the Pretty notes island again.",
        silentToast: true
      });
      return;
    }

    nativeBypassUntil = Date.now() + 12000;
    syncNativeCalloutSuppression();
    hideToolbox();
    clearTimeout(nativeResetTimer);
    nativeResetTimer = setTimeout(() => {
      nativeBypassUntil = 0;
      syncNativeCalloutSuppression();
    }, 12000);
    notify?.({
      level: "info",
      title: isTouchMode() ? "System menu enabled" : "Browser menu enabled",
      message: isTouchMode()
        ? "Long-press your selection to open the Android/browser menu."
        : "Right-click again (or hold Shift + right-click) for the browser menu."
    });
  }

  const readDesktopTextareaSelection = activeEl => readTextareaSelection(activeEl, {
    getActiveBody,
    liveEditor,
    layoutController
  });

  const readRenderedDomSelection = () => readDomSelection({
    getActiveBody,
    isMobileViewport,
    liveEditor,
    layoutController,
    mobileEditor,
    noteDocument,
    layoutGrid
  });

  function syncLabels() {
    const hasSel = Boolean(activeSelection?.scope);
    const wordsLabel = hasSel ? formatSelectionSummaryLabel(activeSelection.scope.wordCount) : "";
    if (prettyDockLabel) prettyDockLabel.textContent = hasSel ? "Pretty selection" : "Pretty";
    if (prettyDockBtn) {
      prettyDockBtn.title = hasSel
        ? `Format only the selected text (${wordsLabel})`
        : "Structure into clean Markdown while keeping every word";
      prettyDockBtn.setAttribute("aria-label", hasSel ? `Pretty selection (${wordsLabel})` : "Pretty");
    }
    if (mobilePrettyLabel) mobilePrettyLabel.textContent = hasSel ? "Pretty selection" : "Pretty";
    if (mobileSelHint && mobileSelText) {
      mobileSelHint.hidden = !hasSel;
      if (hasSel) mobileSelText.textContent = `Selection only · ${wordsLabel}`;
    }
  }

  function hideToolbox({ immediate = false } = {}) {
    const wasMobileVisible = menuMode === "mobile" && !toolboxEl.hidden && !islandClosing;
    menuOpen = false;
    mobileSubMode = "main";

    if (immediate || !wasMobileVisible) {
      islandClosing = false;
      menuMode = "none";
      cancelSelectionIslandAnimations(toolboxEl);
      toolboxEl.hidden = true;
      return;
    }

    islandClosing = true;
    animateSelectionIslandExit(toolboxEl, () => {
      if (!islandClosing) return;
      islandClosing = false;
      menuMode = "none";
      toolboxEl.hidden = true;
    });
  }

  function clearSelection() {
    activeSelection = null;
    hideToolbox();
    syncLabels();
  }

  function switchMobileSubMode(nextMode) {
    const expanding = nextMode !== "main";
    const fromWidth = toolboxEl.getBoundingClientRect().width;
    mobileSubMode = nextMode;
    morphSelectionIslandContent(
      toolboxEl,
      fromWidth,
      () => {
        renderMobileToolbox(toolboxEl, {
          editable: Boolean(activeSelection?.editable),
          mode: mobileSubMode,
          activeFormats: getFormats(),
          nativeBypassActive: isNativeBypassActive()
        });
        if (activeSelection?.rect) {
          positionMobileSelectionBar(toolboxEl, activeSelection.rect);
        }
      },
      { expanding }
    );
  }

  function openDesktopToolbox(clientX, clientY, targetNode) {
    islandClosing = false;
    cancelSelectionIslandAnimations(toolboxEl);
    const sel = readDesktopTextareaSelection(document.activeElement) || readRenderedDomSelection();
    const editableTarget = getEditableTarget(targetNode);
    const fallbackRoot = targetNode?.closest?.(".layout-section-body, .note-block, #noteDocument, #layoutGrid") || noteDocument;
    activeSelection = sel || {
      scope: null,
      rawText: "",
      rect: null,
      targetEl: editableTarget,
      editable: Boolean(editableTarget),
      fallbackRoot
    };
    syncLabels();
    renderDesktopToolbox(toolboxEl, {
      hasSelection: Boolean(activeSelection.scope),
      editable: Boolean(activeSelection.editable)
    });
    menuOpen = true;
    menuMode = "desktop";
    positionDesktopContextMenu(toolboxEl, clientX, clientY);
  }

  function refreshSelection({ showMobileBar = true } = {}) {
    syncNativeCalloutSuppression();
    if (isBlocked?.()) {
      clearSelection();
      return;
    }

    const next = readDesktopTextareaSelection(document.activeElement) || readRenderedDomSelection();
    if (!next) {
      if (aiWritingDlg?.open && activeSelection?.scope) {
        if (menuMode === "mobile") hideToolbox();
        syncLabels();
        return;
      }
      if (menuMode === "desktop" && menuOpen) return;
      clearSelection();
      return;
    }

    activeSelection = next;
    syncLabels();

    if (showMobileBar && isTouchMode() && !aiWritingDlg?.open && !isNativeBypassActive()) {
      const wasHiddenOrClosing = toolboxEl.hidden || islandClosing || menuMode !== "mobile";
      if (wasHiddenOrClosing) {
        mobileSubMode = "main";
        islandClosing = false;
      }
      renderMobileToolbox(toolboxEl, {
        editable: Boolean(next.editable),
        mode: mobileSubMode,
        activeFormats: getFormats(),
        nativeBypassActive: isNativeBypassActive()
      });
      const positioned = positionMobileSelectionBar(toolboxEl, next.rect);
      if (!positioned) {
        hideToolbox();
        return;
      }
      menuOpen = true;
      menuMode = "mobile";
      if (wasHiddenOrClosing) {
        animateSelectionIslandEnter(toolboxEl);
      }
    } else if (menuMode === "mobile") {
      hideToolbox();
    }
  }

  async function handleToolboxAction(action) {
    const snap = activeSelection;
    if (action === "toggleFormat") {
      switchMobileSubMode("format");
      return;
    }
    if (action === "toggleMore") {
      switchMobileSubMode("more");
      return;
    }
    if (action === "subbarBack") {
      switchMobileSubMode("main");
      return;
    }
    if (action.startsWith("fmt:")) {
      const fmtAction = action.slice(4);
      mobileEditor?.applyFormat?.(fmtAction);
      requestAnimationFrame(() => {
        const refreshed = readRenderedDomSelection();
        if (refreshed) activeSelection = refreshed;
        renderMobileToolbox(toolboxEl, {
          editable: Boolean(activeSelection?.editable ?? true),
          mode: mobileSubMode,
          activeFormats: getFormats(),
          nativeBypassActive: isNativeBypassActive()
        });
        if (activeSelection?.rect) {
          positionMobileSelectionBar(toolboxEl, activeSelection.rect);
        }
      });
      return;
    }
    if (action === "nativeMenu") {
      enableNativeMenuBypass();
      return;
    }
    if (action === "pretty" || action === "polish" || action === "proofread") {
      const scope = snap?.scope || null;
      hideToolbox();
      onRunAiSelection?.(action, scope);
      return;
    }
    if (action === "copy") {
      const ok = await copySelectedText(snap?.rawText || window.getSelection?.()?.toString() || "");
      hideToolbox();
      if (ok) notify?.({ level: "success", title: "Copied", message: "Selected text copied to clipboard.", silentToast: true });
      return;
    }
    if (action === "cut") {
      const ok = await cutSelection(snap?.targetEl, snap?.rawText || "");
      clearSelection();
      if (ok) notify?.({ level: "info", title: "Cut", message: "Moved selection to clipboard.", silentToast: true });
      return;
    }
    if (action === "paste") {
      hideToolbox();
      const res = await pasteIntoTarget(snap?.targetEl);
      if (!res.ok) {
        notify?.({
          level: "warning",
          title: "Paste unavailable",
          message: res.reason === "denied"
            ? "Allow clipboard access or use the browser menu to paste."
            : "Nothing available to paste from clipboard."
        });
      }
      return;
    }
    if (action === "selectAll") {
      hideToolbox();
      selectAllInTarget(snap?.targetEl, snap?.fallbackRoot);
      requestAnimationFrame(() => refreshSelection({ showMobileBar: true }));
    }
  }

  function scheduleRefresh() {
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => refreshSelection());
  }

  toolboxEl.addEventListener("pointerdown", e => e.preventDefault());
  toolboxEl.addEventListener("click", e => {
    const btn = e.target.closest("[data-tb-action]");
    if (!btn || btn.disabled) return;
    handleToolboxAction(btn.dataset.tbAction);
  });

  toolboxEl.addEventListener("keydown", e => {
    if (menuMode !== "desktop") return;
    const items = [...toolboxEl.querySelectorAll(".stb-item:not(:disabled)")];
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(idx + 1) % items.length].focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length].focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      items[0].focus();
    } else if (e.key === "End") {
      e.preventDefault();
      items[items.length - 1].focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      hideToolbox();
    }
  });

  // Desktop right-click opens toolbox; mobile suppresses default menu unless bypassed
  document.addEventListener("contextmenu", e => {
    const target = e.target instanceof Element ? e.target : e.target?.parentElement;
    if (!target || !isEditorTarget(target) || isBlocked?.()) return;

    if (e.shiftKey || isNativeBypassActive()) {
      nativeBypassUntil = 0;
      clearTimeout(nativeResetTimer);
      setTimeout(syncNativeCalloutSuppression, 800);
      return;
    }

    if (isTouchMode()) {
      e.preventDefault();
      refreshSelection({ showMobileBar: true });
      return;
    }

    e.preventDefault();
    openDesktopToolbox(e.clientX, e.clientY, target);
  });

  document.addEventListener("pointerdown", e => {
    const target = e.target instanceof Element ? e.target : e.target?.parentElement;
    if (menuMode === "desktop" && menuOpen && !toolboxEl.contains(target)) {
      hideToolbox();
    }
  });

  prettyDockBtn?.addEventListener("pointerdown", e => {
    refreshSelection({ showMobileBar: false });
    e.preventDefault();
  });

  mobileSelClear?.addEventListener("click", () => {
    clearSelection();
    try { window.getSelection()?.removeAllRanges(); } catch {}
  });

  document.querySelector('[data-dock-action="ai"]')?.addEventListener("pointerdown", () => {
    refreshSelection({ showMobileBar: false });
  });

  document.addEventListener("selectionchange", scheduleRefresh);
  document.addEventListener("pointerup", scheduleRefresh);
  document.addEventListener("keyup", e => {
    if (e.key === "Escape") {
      hideToolbox();
      return;
    }
    scheduleRefresh();
  });

  document.addEventListener("scroll", () => {
    if (!menuOpen) return;
    if (menuMode === "desktop") hideToolbox();
    else refreshSelection({ showMobileBar: true });
  }, { capture: true, passive: true });

  window.addEventListener("resize", () => {
    syncNativeCalloutSuppression();
    if (!menuOpen) return;
    if (menuMode === "desktop") hideToolbox();
    else if (activeSelection?.rect) positionMobileSelectionBar(toolboxEl, activeSelection.rect);
  });

  syncNativeCalloutSuppression();

  return {
    getActiveSelection: () => activeSelection?.scope || null,
    refresh: () => refreshSelection({ showMobileBar: true }),
    clearSelection,
    hideFloating: hideToolbox
  };
}
