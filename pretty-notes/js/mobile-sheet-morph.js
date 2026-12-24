import { cancelTaggedAnimations, shouldUseReducedMotion } from "./motion.js";
import {
  computeSheetCapsuleFrame,
  computeSheetMorphDuration,
  ISLAND_EASE_EXIT,
  ISLAND_EASE_FALLBACK,
  SHEET_EASE_CLOSE,
  SPRING_ISLAND_EXPAND,
  SPRING_ISLAND_SETTLE
} from "./island-motion-math.js";

function supportsLinearEasing() {
  try {
    return Boolean(globalThis.CSS?.supports?.("animation-timing-function", "linear(0, 1)"));
  } catch {
    return false;
  }
}

function getSpringEasing(preset) {
  return supportsLinearEasing() ? preset : ISLAND_EASE_FALLBACK;
}

function isOutsideDialogRect(e, dlg) {
  const r = dlg.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

/**
 * Unified mobile island<->sheet morph controller for #templatesDlg, #aiWritingDlg, #diagramsDlg.
 * Expands the bottom dock capsule directly into the sheet and contracts the sheet back into it
 * on every close path (close button, Escape, backdrop tap, action click, and swipe dismiss).
 */
export function createMobileSheetMorphController({
  dockEl,
  dockCapsuleEl,
  sheets = [],
  isMobile = () => true,
  onBeforeOpen = () => {},
  onStateChange = () => {}
}) {
  const registered = sheets.filter(Boolean);
  const closingDialogs = new Set();
  const dockRevealTimers = new Map();
  const closeFailsafeTimers = new Map();
  let lastCapsuleRect = null;
  const cleanups = [];

  const clearDockTimer = (dlg) => {
    const t = dockRevealTimers.get(dlg);
    if (t) {
      clearTimeout(t);
      dockRevealTimers.delete(dlg);
    }
  };

  const clearCloseFailsafe = (dlg) => {
    const t = closeFailsafeTimers.get(dlg);
    if (t) {
      clearTimeout(t);
      closeFailsafeTimers.delete(dlg);
    }
  };

  const clearAllDockTimers = () => {
    for (const t of dockRevealTimers.values()) clearTimeout(t);
    dockRevealTimers.clear();
    for (const t of closeFailsafeTimers.values()) clearTimeout(t);
    closeFailsafeTimers.clear();
  };

  const isAnyOpen = () => registered.some((d) => d.open);

  const measureRestingCapsuleRect = () => {
    const vw = window.innerWidth || 390;
    const vh = window.innerHeight || 844;
    const fallback = {
      width: Math.min(vw - 24, 296),
      height: 58,
      left: (vw - Math.min(vw - 24, 296)) / 2,
      right: (vw + Math.min(vw - 24, 296)) / 2,
      top: vh - 70,
      bottom: vh - 12
    };
    if (!dockCapsuleEl) return lastCapsuleRect || fallback;
    const r = dockCapsuleEl.getBoundingClientRect();
    // Guard against hidden/tucked/off-screen rects during rapid transitions.
    if (r.width >= 48 && r.height >= 40 && r.bottom > 0 && r.bottom <= vh + 4) {
      lastCapsuleRect = {
        width: r.width,
        height: r.height,
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom
      };
      return lastCapsuleRect;
    }
    return lastCapsuleRect || fallback;
  };

  const clearSheetAnims = (dlg) => {
    cancelTaggedAnimations(dlg, "pn-sheet-morph");
    for (const child of dlg.children) {
      cancelTaggedAnimations(child, "pn-sheet-child");
    }
  };

  const clearSheetState = (dlg) => {
    delete dlg.dataset.sheetMorphing;
    delete dlg.dataset.sheetState;
    dlg.style.width = "";
    dlg.style.height = "";
    dlg.style.borderRadius = "";
    dlg.style.transform = "";
    dlg.style.opacity = "";
    for (const child of dlg.children) {
      child.style.opacity = "";
      child.style.transform = "";
      child.style.filter = "";
    }
  };

  const hasActiveRevealAnim = () => {
    if (typeof dockCapsuleEl?.getAnimations !== "function") return false;
    return dockCapsuleEl
      .getAnimations()
      .some((a) => a.id === "pn-dock-sheet-reveal" && a.playState === "running");
  };

  const setDockSheetOpen = (open, { animateReveal = false } = {}) => {
    if (!dockEl) return;
    if (open) {
      dockEl.dataset.sheetOpen = "true";
      if (dockCapsuleEl) {
        cancelTaggedAnimations(dockCapsuleEl, "pn-dock-sheet-reveal");
        cancelTaggedAnimations(dockCapsuleEl, "pn-dock-sheet-hide");
        if (typeof dockCapsuleEl.animate === "function" && !shouldUseReducedMotion()) {
          // Never use fill: "forwards" on hide — CSS [data-sheet-open="true"] owns resting opacity: 0
          // so an interrupted transition can never leave the bottom island permanently invisible.
          dockCapsuleEl.animate(
            [
              { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
              { opacity: 0, transform: "translate3d(0, 0, 0) scale(1.04)" }
            ],
            { id: "pn-dock-sheet-hide", duration: 115, easing: ISLAND_EASE_EXIT }
          );
        }
      }
    } else {
      delete dockEl.dataset.sheetOpen;
      if (dockCapsuleEl) {
        cancelTaggedAnimations(dockCapsuleEl, "pn-dock-sheet-hide");
        cancelTaggedAnimations(dockCapsuleEl, "pn-dock-pull");
        dockCapsuleEl.style.opacity = "";
        dockCapsuleEl.style.transform = "";
        if (animateReveal && typeof dockCapsuleEl.animate === "function") {
          cancelTaggedAnimations(dockCapsuleEl, "pn-dock-sheet-reveal");
          const reduced = shouldUseReducedMotion();
          dockCapsuleEl.animate(
            reduced
              ? [{ opacity: 0 }, { opacity: 1 }]
              : [
                  { opacity: 0, transform: "translate3d(0, 4px, 0) scale(0.95)" },
                  { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" }
                ],
            {
              id: "pn-dock-sheet-reveal",
              duration: reduced ? 120 : 220,
              easing: reduced ? "ease" : getSpringEasing(SPRING_ISLAND_SETTLE)
            }
          );
        } else if (!hasActiveRevealAnim()) {
          cancelTaggedAnimations(dockCapsuleEl, "pn-dock-sheet-reveal");
        }
      }
    }
  };

  const open = (dlg, { focusEl = null } = {}) => {
    if (!dlg) return;

    // Desktop stays a native centered modal dialog.
    if (!isMobile()) {
      clearSheetAnims(dlg);
      clearSheetState(dlg);
      closingDialogs.delete(dlg);
      if (!dlg.open) dlg.showModal();
      focusEl?.focus?.({ preventScroll: true });
      onStateChange({ open: isAnyOpen(), dialog: dlg });
      return;
    }

    onBeforeOpen?.();
    clearAllDockTimers();

    // If another registered island sheet is currently open, close it cleanly first.
    for (const other of registered) {
      if (other !== dlg && other.open) {
        clearSheetAnims(other);
        clearSheetState(other);
        closingDialogs.delete(other);
        other.close();
      }
    }

    // Reopening the same dialog while closing: capture its live rect to reverse smoothly.
    const wasClosing = closingDialogs.has(dlg);
    const liveRect = dlg.open ? dlg.getBoundingClientRect() : null;
    closingDialogs.delete(dlg);
    clearSheetAnims(dlg);

    const capsuleRect = measureRestingCapsuleRect();
    setDockSheetOpen(true);

    if (!dlg.open) {
      clearSheetState(dlg);
      dlg.showModal();
    } else {
      clearSheetState(dlg);
    }

    focusEl?.focus?.({ preventScroll: true });

    const reduced = shouldUseReducedMotion();
    dlg.dataset.sheetState = "open";
    onStateChange({ open: true, dialog: dlg });

    if (typeof dlg.animate !== "function") return;

    if (reduced) {
      dlg.animate([{ opacity: 0 }, { opacity: 1 }], {
        id: "pn-sheet-morph",
        duration: 140,
        easing: "ease"
      });
      return;
    }

    const sheetRect = dlg.getBoundingClientRect();
    const startRect = wasClosing && liveRect && liveRect.height > 20 ? liveRect : capsuleRect;
    const fromFrame = computeSheetCapsuleFrame(startRect, sheetRect);
    const toRadius = 26;
    const liveRadius = wasClosing ? parseFloat(getComputedStyle(dlg).borderTopLeftRadius) || 26 : fromFrame.borderRadius;
    const fromRadius = Math.max(26, Math.min(liveRadius, Math.round(fromFrame.height / 2)));
    const duration = computeSheetMorphDuration(startRect, sheetRect, { expanding: true });
    const ease = getSpringEasing(SPRING_ISLAND_EXPAND);

    dlg.dataset.sheetMorphing = "true";
    const morphAnim = dlg.animate(
      [
        {
          width: `${fromFrame.width}px`,
          height: `${fromFrame.height}px`,
          borderRadius: `${fromRadius}px`,
          transform: `translate3d(${fromFrame.dx}px, ${fromFrame.dy}px, 0)`,
          opacity: wasClosing ? 0.96 : 0.9
        },
        {
          width: `${Math.round(sheetRect.width)}px`,
          height: `${Math.round(sheetRect.height)}px`,
          borderRadius: `${toRadius}px`,
          transform: "translate3d(0, 0, 0)",
          opacity: 1
        }
      ],
      { id: "pn-sheet-morph", duration, easing: ease }
    );

    // Cross-blur sheet children slightly after the glass shell starts blooming.
    for (const child of dlg.children) {
      if (typeof child.animate !== "function") continue;
      child.animate(
        [
          { opacity: 0, transform: "translate3d(0, 10px, 0)", filter: "blur(3px)" },
          { opacity: 1, transform: "translate3d(0, 0, 0)", filter: "blur(0px)" }
        ],
        {
          id: "pn-sheet-child",
          duration: Math.max(190, duration - 60),
          delay: 48,
          easing: ISLAND_EASE_FALLBACK,
          fill: "backwards"
        }
      );
    }

    morphAnim.onfinish = () => {
      if (!closingDialogs.has(dlg) && dlg.open) {
        delete dlg.dataset.sheetMorphing;
      }
    };
  };

  const close = (dlg, { onAfterClose = null, startRect = null, startBorderRadius = null } = {}) => {
    if (!dlg) return;
    if (!dlg.open) {
      closingDialogs.delete(dlg);
      clearDockTimer(dlg);
      clearCloseFailsafe(dlg);
      if (!isAnyOpen()) setDockSheetOpen(false, { animateReveal: false });
      onAfterClose?.();
      return;
    }

    if (!isMobile() || typeof dlg.animate !== "function") {
      closingDialogs.delete(dlg);
      clearDockTimer(dlg);
      clearCloseFailsafe(dlg);
      clearSheetAnims(dlg);
      clearSheetState(dlg);
      dlg.close();
      setDockSheetOpen(isAnyOpen());
      onStateChange({ open: isAnyOpen(), dialog: dlg });
      onAfterClose?.();
      return;
    }

    if (closingDialogs.has(dlg)) return;
    closingDialogs.add(dlg);
    clearDockTimer(dlg);
    clearCloseFailsafe(dlg);

    // Measure live position and corner radius BEFORE cancelling in-flight open/swipe animations.
    const rawLiveRect = startRect || dlg.getBoundingClientRect();
    const liveRadius = Number.isFinite(startBorderRadius)
      ? startBorderRadius
      : (parseFloat(getComputedStyle(dlg).borderTopLeftRadius) || 26);
    clearSheetAnims(dlg);
    clearSheetState(dlg);
    const naturalRect = dlg.getBoundingClientRect();

    dlg.dataset.sheetState = "closing";
    const reduced = shouldUseReducedMotion();

    const finishClose = () => {
      if (!closingDialogs.has(dlg)) return;
      closingDialogs.delete(dlg);
      clearDockTimer(dlg);
      clearCloseFailsafe(dlg);
      clearSheetAnims(dlg);
      clearSheetState(dlg);
      if (dlg.open) dlg.close();
      if (!isAnyOpen()) setDockSheetOpen(false, { animateReveal: reduced || !hasActiveRevealAnim() });
      onStateChange({ open: isAnyOpen(), dialog: dlg });
      onAfterClose?.();
    };

    if (reduced) {
      const fadeAnim = dlg.animate([{ opacity: 1 }, { opacity: 0 }], {
        id: "pn-sheet-morph",
        duration: 140,
        easing: "ease",
        fill: "forwards"
      });
      closeFailsafeTimers.set(dlg, setTimeout(finishClose, 260));
      fadeAnim.onfinish = finishClose;
      return;
    }

    const capsuleRect = measureRestingCapsuleRect();
    // Clamp liveRect bottom so a fast downward flick never starts contracting from below the dock.
    const liveRect = {
      width: rawLiveRect.width,
      height: rawLiveRect.height,
      left: rawLiveRect.left,
      right: rawLiveRect.right,
      top: rawLiveRect.top,
      bottom: Math.min(rawLiveRect.bottom, Math.max(naturalRect.bottom, capsuleRect.bottom))
    };
    const fromFrame = computeSheetCapsuleFrame(liveRect, naturalRect);
    const toFrame = computeSheetCapsuleFrame(capsuleRect, naturalRect);
    const duration = computeSheetMorphDuration(liveRect, capsuleRect, { expanding: false });
    const startRadius = Math.max(26, Math.min(liveRadius, Math.round(toFrame.borderRadius + 6)));

    dlg.dataset.sheetMorphing = "true";

    // Softly fade and slightly sink sheet contents over ~65% of the close morph so text remains legible while tucking in.
    for (const child of dlg.children) {
      if (typeof child.animate !== "function") continue;
      child.animate(
        [
          { opacity: 1, transform: "translate3d(0, 0, 0)", filter: "blur(0px)", offset: 0 },
          { opacity: 0.72, transform: "translate3d(0, 4px, 0)", filter: "blur(0.8px)", offset: 0.42 },
          { opacity: 0, transform: "translate3d(0, 10px, 0)", filter: "blur(2.5px)", offset: 1 }
        ],
        {
          id: "pn-sheet-child",
          duration: Math.round(duration * 0.68),
          easing: "linear",
          fill: "forwards"
        }
      );
    }

    // Bring the bottom dock capsule back smoothly as the contracting sheet merges into it (zero empty flash).
    dockRevealTimers.set(
      dlg,
      setTimeout(() => {
        dockRevealTimers.delete(dlg);
        if (closingDialogs.has(dlg)) {
          setDockSheetOpen(false, { animateReveal: true });
        }
      }, Math.round(duration * 0.36))
    );

    // Keep opacity on its own linear timeline so fast-start geometry easing never makes the sheet vanish at t=100ms.
    dlg.animate(
      [
        { opacity: 1, offset: 0 },
        { opacity: 0.96, offset: 0.48 },
        { opacity: 0.48, offset: 0.78 },
        { opacity: 0, offset: 1 }
      ],
      {
        id: "pn-sheet-morph",
        duration,
        easing: "linear",
        fill: "forwards"
      }
    );

    const morphAnim = dlg.animate(
      [
        {
          width: `${fromFrame.width}px`,
          height: `${fromFrame.height}px`,
          borderRadius: `${startRadius}px`,
          transform: `translate3d(${fromFrame.dx}px, ${fromFrame.dy}px, 0)`
        },
        {
          width: `${toFrame.width}px`,
          height: `${toFrame.height}px`,
          borderRadius: `${toFrame.borderRadius}px`,
          transform: `translate3d(${toFrame.dx}px, ${toFrame.dy}px, 0)`
        }
      ],
      {
        id: "pn-sheet-morph",
        duration,
        easing: SHEET_EASE_CLOSE,
        fill: "forwards"
      }
    );

    closeFailsafeTimers.set(dlg, setTimeout(finishClose, duration + 180));
    morphAnim.onfinish = finishClose;
  };

  for (const dlg of registered) {
    dlg.dataset.islandSheet = "true";
    // Route Escape through cancel and handle light-dismiss below so morph-close runs uniformly.
    dlg.setAttribute("closedby", "closerequest");

    let pressedOutside = false;
    const onPointerDown = (e) => {
      pressedOutside = e.target === dlg && isOutsideDialogRect(e, dlg);
    };
    const onPointerUp = (e) => {
      if (pressedOutside && e.target === dlg && isOutsideDialogRect(e, dlg)) {
        close(dlg);
      }
      pressedOutside = false;
    };
    const onCancel = (e) => {
      if (!isMobile()) return;
      e.preventDefault();
      close(dlg);
    };
    const onNativeClose = () => {
      closingDialogs.delete(dlg);
      clearDockTimer(dlg);
      clearCloseFailsafe(dlg);
      clearSheetAnims(dlg);
      clearSheetState(dlg);
      if (!isAnyOpen()) setDockSheetOpen(false, { animateReveal: false });
      onStateChange({ open: isAnyOpen(), dialog: dlg });
    };

    dlg.addEventListener("pointerdown", onPointerDown);
    dlg.addEventListener("pointerup", onPointerUp);
    dlg.addEventListener("cancel", onCancel);
    dlg.addEventListener("close", onNativeClose);
    cleanups.push(() => {
      dlg.removeEventListener("pointerdown", onPointerDown);
      dlg.removeEventListener("pointerup", onPointerUp);
      dlg.removeEventListener("cancel", onCancel);
      dlg.removeEventListener("close", onNativeClose);
    });
  }

  return {
    open,
    close,
    isAnyOpen,
    destroy() {
      clearAllDockTimers();
      for (const fn of cleanups) fn();
    }
  };
}
