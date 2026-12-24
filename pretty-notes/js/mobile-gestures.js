import {
  applyRubberBand,
  clampPanOffset,
  clampRestScale,
  classifySwipeAxis,
  computeFontPinchSize,
  computePinchScale,
  isLeftEdgeStart,
  shouldCommitDrawerClose,
  shouldCommitDrawerOpen,
  shouldDismissSheet
} from "./gesture-math.js";
import {
  EASE_DRAWER,
  cancelTaggedAnimations,
  settleDrawerGesture,
  settleSheetGesture,
  shouldUseReducedMotion
} from "./motion.js";
import {
  computeSheetDragPreview,
  ISLAND_EASE_FALLBACK,
  SPRING_ISLAND_SETTLE
} from "./island-motion-math.js";

function touchDistance(t1, t2) {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

function getMatrixTranslateX(el, fallback = 0) {
  try {
    const m41 = new DOMMatrixReadOnly(getComputedStyle(el).transform).m41;
    return Number.isFinite(m41) ? m41 : fallback;
  } catch {
    return fallback;
  }
}

function getMatrixTranslateY(el, fallback = 0) {
  try {
    const m42 = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;
    return Number.isFinite(m42) ? m42 : fallback;
  } catch {
    return fallback;
  }
}

export function setupMobileDrawerGestures({
  shell,
  rail,
  backdrop,
  workspace,
  isMobile,
  onCommitState
}) {
  if (!shell || !rail || !backdrop || !workspace) return () => {};

  let mode = null; // "open" | "close" | null
  let activePointerId = null;
  let captureEl = null;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let railWidth = 300;
  let axis = null;
  let baseDx = 0;
  let lastDx = 0;
  let activeSettle = null;
  let suppressBackdropClickUntil = 0;

  const isCollapsed = () => shell.classList.contains("rail-collapsed");

  const clearInlineStyles = () => {
    delete rail.dataset.swiping;
    delete backdrop.dataset.swiping;
    rail.style.transform = "";
    backdrop.style.opacity = "";
  };

  const resetGesture = () => {
    activePointerId = null;
    captureEl = null;
    mode = null;
    axis = null;
    baseDx = 0;
    lastDx = 0;
    clearInlineStyles();
  };

  const measureRailWidth = () => {
    const w = rail.getBoundingClientRect().width;
    return w >= 180 ? w : Math.min(window.innerWidth * 0.86 || 300, 320);
  };

  const beginCapture = (el, pointerId) => {
    captureEl = el;
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Ignore synthetic pointer capture errors.
    }
  };

  const endCapture = pointerId => {
    if (!captureEl) return;
    try {
      if (captureEl.hasPointerCapture?.(pointerId)) {
        captureEl.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore release errors.
    }
    captureEl = null;
  };

  const onWorkspacePointerDown = e => {
    if (!isMobile() || !isCollapsed()) return;
    if (e.isPrimary === false || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (!isLeftEdgeStart(e.clientX, 32)) return;
    if (e.target.closest("dialog[open], input, textarea, select, [data-no-edge-drawer]")) return;

    railWidth = measureRailWidth();
    if (activeSettle) {
      baseDx = Math.min(48, Math.max(-railWidth, getMatrixTranslateX(rail, -railWidth)));
      activeSettle.cancel();
      activeSettle = null;
    } else {
      baseDx = -railWidth;
    }
    cancelTaggedAnimations(rail, "pn-drawer-settle");
    cancelTaggedAnimations(backdrop, "pn-drawer-settle");

    mode = "open";
    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startTime = performance.now();
    axis = null;
    lastDx = baseDx;
  };

  const onDrawerPointerDown = e => {
    if (!isMobile() || isCollapsed()) return;
    if (e.isPrimary === false || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (e.target.closest("input, textarea, select, dialog[open]")) return;

    const revealTrack = e.target.closest(".note-reveal-track");
    if (revealTrack) {
      const maxScroll = Math.max(0, revealTrack.scrollWidth - revealTrack.clientWidth);
      if (maxScroll > 4 && revealTrack.scrollLeft < maxScroll - 4) {
        return;
      }
    }

    railWidth = measureRailWidth();
    if (activeSettle) {
      baseDx = Math.min(48, Math.max(-railWidth, getMatrixTranslateX(rail, 0)));
      activeSettle.cancel();
      activeSettle = null;
    } else {
      baseDx = 0;
    }
    cancelTaggedAnimations(rail, "pn-drawer-settle");
    cancelTaggedAnimations(backdrop, "pn-drawer-settle");

    mode = "close";
    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startTime = performance.now();
    axis = null;
    lastDx = baseDx;
  };

  const onMove = e => {
    if (e.pointerId !== activePointerId || !mode) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (!axis) {
      const detected = classifySwipeAxis(dx, dy, 8);
      if (!detected) return;
      if (detected === "y") {
        activePointerId = null;
        mode = null;
        return;
      }
      if (mode === "open" && dx <= 4) {
        activePointerId = null;
        mode = null;
        return;
      }
      if (mode === "close" && baseDx === 0 && dx >= -4) {
        // Right swipe inside rail could be note reveal; do not hijack.
        activePointerId = null;
        mode = null;
        return;
      }
      axis = "x";
      backdrop.hidden = false;
      rail.dataset.swiping = "true";
      backdrop.dataset.swiping = "true";
      beginCapture(mode === "open" ? workspace : (e.currentTarget || rail), e.pointerId);
    }

    const raw = baseDx + dx;
    const x = raw > 0
      ? applyRubberBand(raw, 48, 0.28)
      : Math.max(-railWidth, raw);
    lastDx = x;
    const progress = Math.max(0, Math.min(1, 1 + Math.min(0, x) / railWidth));
    rail.style.transform = `translate3d(${x}px, 0, 0)`;
    backdrop.style.opacity = String(progress);
  };

  const onEnd = e => {
    if (e.pointerId !== activePointerId || !mode) return;
    const gestureMode = mode;
    const wasHorizontal = axis === "x";
    const dxFromRest = e.clientX - startX;
    const x = lastDx;
    const width = railWidth;
    const elapsed = Math.max(16, performance.now() - startTime);
    const velocity = gestureMode === "open"
      ? Math.max(0, (x - baseDx) / elapsed)
      : Math.max(0, (baseDx - x) / elapsed);

    endCapture(e.pointerId);

    if (wasHorizontal && e.type === "pointerup") {
      suppressBackdropClickUntil = performance.now() + 260;
      const shouldClose = gestureMode === "open"
        ? !shouldCommitDrawerOpen({ dx: Math.max(0, width + Math.min(0, x), dxFromRest), width, velocity })
        : shouldCommitDrawerClose({ dx: Math.min(0, x), width, velocity });

      activePointerId = null;
      mode = null;
      axis = null;

      activeSettle = settleDrawerGesture({
        rail,
        backdrop,
        currentDx: x,
        width,
        velocity,
        shouldClose,
        onFinish: () => {
          activeSettle = null;
          clearInlineStyles();
          onCommitState?.(!shouldClose);
        }
      });
      return;
    }

    const shouldRestoreClosed = gestureMode === "open" && isCollapsed();
    resetGesture();
    if (shouldRestoreClosed) {
      backdrop.hidden = true;
    }
  };

  const onBackdropClick = e => {
    if (performance.now() < suppressBackdropClickUntil) {
      e.stopImmediatePropagation?.();
      e.preventDefault();
      return;
    }
    onCommitState?.(false);
  };

  workspace.addEventListener("pointerdown", onWorkspacePointerDown);
  workspace.addEventListener("pointermove", onMove);
  workspace.addEventListener("pointerup", onEnd);
  workspace.addEventListener("pointercancel", onEnd);

  rail.addEventListener("pointerdown", onDrawerPointerDown);
  rail.addEventListener("pointermove", onMove);
  rail.addEventListener("pointerup", onEnd);
  rail.addEventListener("pointercancel", onEnd);

  backdrop.addEventListener("pointerdown", onDrawerPointerDown);
  backdrop.addEventListener("pointermove", onMove);
  backdrop.addEventListener("pointerup", onEnd);
  backdrop.addEventListener("pointercancel", onEnd);
  backdrop.addEventListener("click", onBackdropClick, { capture: true });

  return () => {
    workspace.removeEventListener("pointerdown", onWorkspacePointerDown);
    workspace.removeEventListener("pointermove", onMove);
    workspace.removeEventListener("pointerup", onEnd);
    workspace.removeEventListener("pointercancel", onEnd);
    rail.removeEventListener("pointerdown", onDrawerPointerDown);
    rail.removeEventListener("pointermove", onMove);
    rail.removeEventListener("pointerup", onEnd);
    rail.removeEventListener("pointercancel", onEnd);
    backdrop.removeEventListener("pointerdown", onDrawerPointerDown);
    backdrop.removeEventListener("pointermove", onMove);
    backdrop.removeEventListener("pointerup", onEnd);
    backdrop.removeEventListener("pointercancel", onEnd);
    backdrop.removeEventListener("click", onBackdropClick, { capture: true });
  };
}

export function setupSheetSwipeDismiss({
  sheet,
  isMobile,
  isDialog = true,
  customDismiss = false,
  onDismiss
}) {
  if (!sheet) return () => {};

  let activePointerId = null;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let axis = null;
  let startedFromHeader = false;
  let scrollEl = null;
  let baseDy = 0;
  let lastDy = 0;
  let sheetHeight = 320;
  let activeSettle = null;

  const isVisible = () => (isDialog ? sheet.open : !sheet.hidden);

  const clearInline = () => {
    delete sheet.dataset.swiping;
    sheet.style.transform = "";
    sheet.style.borderRadius = "";
    sheet.style.removeProperty("--sheet-drag-backdrop");
  };

  const reset = () => {
    activePointerId = null;
    axis = null;
    startedFromHeader = false;
    scrollEl = null;
    baseDy = 0;
    lastDy = 0;
    clearInline();
  };

  const applyIslandDrag = (rawDy) => {
    const p = computeSheetDragPreview({ rawDy, height: sheetHeight });
    sheet.style.transform = `translate3d(0, ${p.translateY}px, 0) scale(${p.scaleX}, ${p.scaleY})`;
    sheet.style.borderRadius = `${p.borderRadius}px`;
    sheet.style.setProperty("--sheet-drag-backdrop", String(p.backdropOpacity));
    return p;
  };

  const onPointerDown = e => {
    if (!isMobile() || !isVisible()) return;
    if (e.isPrimary === false || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (e.target.closest("button, input, textarea, select, a, [data-no-sheet-drag]")) return;

    const head = e.target.closest(".sheet-grab-handle, .aiw-sheet-head, .dlg-head, #aiHead");
    const body = e.target.closest(".aiw-sheet-body, .dlg-body, #aiBody");
    if (!head && !body) return;
    if (!head && body && body.scrollTop > 1) return;

    if (activeSettle) {
      baseDy = Math.max(-48, getMatrixTranslateY(sheet, 0));
      activeSettle.cancel();
      activeSettle = null;
    } else {
      baseDy = 0;
    }
    cancelTaggedAnimations(sheet, "pn-sheet-settle");

    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startTime = performance.now();
    axis = null;
    startedFromHeader = Boolean(head);
    scrollEl = body || null;
    lastDy = baseDy;
    sheetHeight = Math.max(120, sheet.getBoundingClientRect().height || 320);
  };

  const onPointerMove = e => {
    if (e.pointerId !== activePointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (!axis) {
      const detected = classifySwipeAxis(dx, dy, 8);
      if (!detected) return;
      if (detected === "x") {
        activePointerId = null;
        return;
      }
      if (!startedFromHeader && (dy <= 0 || (scrollEl && scrollEl.scrollTop > 1))) {
        activePointerId = null;
        return;
      }
      axis = "y";
      sheet.dataset.swiping = "true";
      try {
        sheet.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic pointer errors.
      }
    }

    const raw = baseDy + dy;
    if (customDismiss) {
      lastDy = raw;
      applyIslandDrag(raw);
      return;
    }

    const nextY = raw < 0
      ? applyRubberBand(raw, 48, 0.2)
      : Math.min(sheetHeight * 0.85, raw);
    lastDy = nextY;
    sheet.style.transform = `translate3d(0, ${nextY}px, 0)`;
  };

  const onPointerEnd = e => {
    if (e.pointerId !== activePointerId) return;
    const wasVertical = axis === "y";
    const y = lastDy;
    const height = sheetHeight;
    const elapsed = Math.max(16, performance.now() - startTime);
    const velocity = y > 0 ? Math.max(0, (y - baseDy) / elapsed) : 0;

    try {
      if (sheet.hasPointerCapture?.(e.pointerId)) {
        sheet.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors.
    }

    if (wasVertical && e.type === "pointerup") {
      const shouldDismiss = shouldDismissSheet({ dy: y, height, velocity });
      activePointerId = null;
      axis = null;

      if (customDismiss) {
        if (shouldDismiss && typeof onDismiss === "function") {
          const startRect = sheet.getBoundingClientRect();
          const startBorderRadius = parseFloat(getComputedStyle(sheet).borderTopLeftRadius) || 26;
          clearInline();
          onDismiss({ startRect, startBorderRadius, dy: y, velocity });
          return;
        }

        // Spring smoothly back to resting open geometry.
        const fromTransform = sheet.style.transform || "translate3d(0, 0, 0) scale(1, 1)";
        const fromRadius = sheet.style.borderRadius || "26px";
        clearInline();
        if (typeof sheet.animate === "function") {
          const reduced = shouldUseReducedMotion();
          const anim = sheet.animate(
            reduced
              ? [{ opacity: 0.92 }, { opacity: 1 }]
              : [
                  { transform: fromTransform, borderRadius: fromRadius },
                  { transform: "translate3d(0, 0, 0) scale(1, 1)", borderRadius: "26px" }
                ],
            {
              id: "pn-sheet-settle",
              duration: reduced ? 120 : 280,
              easing: reduced
                ? "ease"
                : (globalThis.CSS?.supports?.("animation-timing-function", "linear(0, 1)")
                    ? SPRING_ISLAND_SETTLE
                    : ISLAND_EASE_FALLBACK)
            }
          );
          const settleObj = { cancel: () => anim.cancel() };
          activeSettle = settleObj;
          anim.finished?.then(
            () => {
              if (activeSettle === settleObj) activeSettle = null;
            },
            () => {}
          );
        }
        return;
      }

      activeSettle = settleSheetGesture({
        sheet,
        currentDy: y,
        height,
        velocity,
        shouldDismiss,
        onFinish: () => {
          activeSettle = null;
          clearInline();
          if (shouldDismiss) {
            if (isDialog && sheet.open) sheet.close();
            onDismiss?.();
          }
        }
      });
      return;
    }

    reset();
  };

  sheet.addEventListener("pointerdown", onPointerDown);
  sheet.addEventListener("pointermove", onPointerMove);
  sheet.addEventListener("pointerup", onPointerEnd);
  sheet.addEventListener("pointercancel", onPointerEnd);

  return () => {
    sheet.removeEventListener("pointerdown", onPointerDown);
    sheet.removeEventListener("pointermove", onPointerMove);
    sheet.removeEventListener("pointerup", onPointerEnd);
    sheet.removeEventListener("pointercancel", onPointerEnd);
  };
}

export function attachHoldToConfirm(
  btn,
  {
    holdMs = 900,
    onConfirm,
    onEarlyRelease
  } = {}
) {
  if (!btn) return () => {};

  let timer = null;
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let confirmedThisPress = false;
  let suppressNextClick = false;

  const stopHold = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    pointerId = null;
    delete btn.dataset.holding;
  };

  const onPointerDown = e => {
    if (btn.disabled) return;
    if (e.isPrimary === false || (e.pointerType === "mouse" && e.button !== 0)) return;
    stopHold();
    confirmedThisPress = false;
    suppressNextClick = false;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    btn.dataset.holding = "true";

    timer = setTimeout(() => {
      timer = null;
      confirmedThisPress = true;
      suppressNextClick = true;
      delete btn.dataset.holding;
      try {
        navigator.vibrate?.(12);
      } catch {
        // Ignore unavailable vibration API.
      }
      onConfirm?.();
    }, holdMs);
  };

  const onPointerMove = e => {
    if (e.pointerId !== pointerId) return;
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > 14) {
      stopHold();
    }
  };

  const onPointerEnd = e => {
    if (e.pointerId !== pointerId) return;
    const wasEarly = !confirmedThisPress && Boolean(timer);
    stopHold();
    if (wasEarly && e.type === "pointerup") {
      suppressNextClick = true;
      onEarlyRelease?.();
    }
  };

  const onClick = e => {
    // Allow keyboard Enter/Space (detail === 0) immediately for accessibility.
    if (e.detail === 0) {
      onConfirm?.();
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation?.();
    if (suppressNextClick || confirmedThisPress) {
      suppressNextClick = false;
      confirmedThisPress = false;
      return;
    }
    onEarlyRelease?.();
  };

  const onContextMenu = e => {
    if (btn.dataset.holding === "true") e.preventDefault();
  };

  btn.addEventListener("pointerdown", onPointerDown);
  btn.addEventListener("pointermove", onPointerMove);
  btn.addEventListener("pointerup", onPointerEnd);
  btn.addEventListener("pointercancel", onPointerEnd);
  btn.addEventListener("click", onClick);
  btn.addEventListener("contextmenu", onContextMenu);

  return () => {
    stopHold();
    btn.removeEventListener("pointerdown", onPointerDown);
    btn.removeEventListener("pointermove", onPointerMove);
    btn.removeEventListener("pointerup", onPointerEnd);
    btn.removeEventListener("pointercancel", onPointerEnd);
    btn.removeEventListener("click", onClick);
    btn.removeEventListener("contextmenu", onContextMenu);
  };
}

export function attachLongPress({
  target,
  selector = null,
  delayMs = 420,
  isEnabled = () => true,
  onLongPress
}) {
  if (!target) return () => {};

  let timer = null;
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let activeMatch = null;
  let suppressClickUntil = 0;

  const cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    pointerId = null;
    activeMatch = null;
  };

  const onPointerDown = e => {
    if (!isEnabled()) return;
    if (e.isPrimary === false || (e.pointerType === "mouse" && e.button !== 0)) return;
    const match = selector ? e.target.closest(selector) : target;
    if (!match || !target.contains(match)) return;
    if (e.target.closest(".note-reveal-panel")) return;

    cancel();
    pointerId = e.pointerId;
    activeMatch = match;
    startX = e.clientX;
    startY = e.clientY;
    const initialScrollLeft = e.target.closest(".note-reveal-track")?.scrollLeft ?? 0;

    timer = setTimeout(() => {
      timer = null;
      const trackNow = match.closest(".note-reveal-track");
      if (trackNow && Math.abs(trackNow.scrollLeft - initialScrollLeft) > 4) {
        activeMatch = null;
        return;
      }
      suppressClickUntil = performance.now() + 550;
      try {
        navigator.vibrate?.(10);
      } catch {
        // Ignore unavailable vibration.
      }
      const el = activeMatch;
      activeMatch = null;
      if (el) onLongPress?.(el, e);
    }, delayMs);
  };

  const onPointerMove = e => {
    if (e.pointerId !== pointerId) return;
    if (Math.hypot(e.clientX - startX, e.clientY - startY) > 8) {
      cancel();
    }
  };

  const onPointerEnd = e => {
    if (e.pointerId !== pointerId) return;
    cancel();
  };

  const onTouchStart = e => {
    if (e.touches.length > 1) cancel();
  };

  const onClickCapture = e => {
    if (performance.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopImmediatePropagation?.();
      e.stopPropagation();
    }
  };

  const onContextMenu = e => {
    if (e.pointerType === "touch" || timer || performance.now() < suppressClickUntil) {
      const match = selector ? e.target.closest(selector) : target;
      if (match) e.preventDefault();
    }
  };

  target.addEventListener("pointerdown", onPointerDown);
  target.addEventListener("pointermove", onPointerMove);
  target.addEventListener("pointerup", onPointerEnd);
  target.addEventListener("pointercancel", onPointerEnd);
  target.addEventListener("touchstart", onTouchStart, { passive: true });
  target.addEventListener("click", onClickCapture, { capture: true });
  target.addEventListener("contextmenu", onContextMenu);

  return () => {
    cancel();
    target.removeEventListener("pointerdown", onPointerDown);
    target.removeEventListener("pointermove", onPointerMove);
    target.removeEventListener("pointerup", onPointerEnd);
    target.removeEventListener("pointercancel", onPointerEnd);
    target.removeEventListener("touchstart", onTouchStart);
    target.removeEventListener("click", onClickCapture, { capture: true });
    target.removeEventListener("contextmenu", onContextMenu);
  };
}

export function setupPullToCreate({
  listEl,
  indicatorEl,
  isMobile,
  onCreate
}) {
  if (!listEl || !indicatorEl) return () => {};

  const labelEl = indicatorEl.querySelector(".pull-create-label");
  let activePointerId = null;
  let startX = 0;
  let startY = 0;
  let pulling = false;
  let currentPull = 0;

  const setPullUi = (pull, ready) => {
    if (pull <= 0) {
      delete listEl.dataset.pulling;
      listEl.style.transform = "";
      indicatorEl.hidden = true;
      indicatorEl.dataset.ready = "false";
      indicatorEl.style.opacity = "";
      indicatorEl.style.transform = "";
      if (labelEl) labelEl.textContent = "Pull down for new note";
      return;
    }
    listEl.dataset.pulling = "true";
    listEl.style.transform = `translate3d(0, ${pull}px, 0)`;
    indicatorEl.hidden = false;
    indicatorEl.dataset.ready = ready ? "true" : "false";
    indicatorEl.style.opacity = String(Math.min(1, pull / 40));
    indicatorEl.style.transform = `translate3d(0, ${Math.round(pull * 0.28)}px, 0)`;
    if (labelEl) {
      labelEl.textContent = ready ? "Release to create note" : "Pull down for new note";
    }
  };

  const snapBack = fromPull => {
    if (!fromPull || typeof listEl.animate !== "function" || shouldUseReducedMotion()) {
      setPullUi(0, false);
      return;
    }
    cancelTaggedAnimations(listEl, "pn-pull-settle");
    const anim = listEl.animate(
      [
        { transform: `translate3d(0, ${fromPull}px, 0)` },
        { transform: "translate3d(0, 0, 0)" }
      ],
      { id: "pn-pull-settle", duration: 180, easing: EASE_DRAWER }
    );
    const done = () => setPullUi(0, false);
    anim.onfinish = done;
    anim.oncancel = done;
  };

  const onPointerDown = e => {
    if (!isMobile() || listEl.scrollTop > 1) return;
    if (e.isPrimary === false || (e.pointerType === "mouse" && e.button !== 0)) return;
    cancelTaggedAnimations(listEl, "pn-pull-settle");
    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    pulling = false;
    currentPull = 0;
  };

  const onPointerMove = e => {
    if (e.pointerId !== activePointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (!pulling) {
      const axis = classifySwipeAxis(dx, dy, 8);
      if (!axis) return;
      if (axis === "x" || dy <= 0 || listEl.scrollTop > 1) {
        activePointerId = null;
        return;
      }
      pulling = true;
    }

    const damped = applyRubberBand(Math.max(0, dy), 112, 0.62);
    currentPull = damped;
    setPullUi(damped, damped >= 44);
  };

  const onPointerEnd = e => {
    if (e.pointerId !== activePointerId) return;
    const wasPulling = pulling;
    const pull = currentPull;
    activePointerId = null;
    pulling = false;
    currentPull = 0;
    if (!wasPulling) return;
    const ready = e.type === "pointerup" && pull >= 44;
    snapBack(pull);
    if (ready) {
      onCreate?.();
    }
  };

  listEl.addEventListener("pointerdown", onPointerDown);
  listEl.addEventListener("pointermove", onPointerMove);
  listEl.addEventListener("pointerup", onPointerEnd);
  listEl.addEventListener("pointercancel", onPointerEnd);

  return () => {
    listEl.removeEventListener("pointerdown", onPointerDown);
    listEl.removeEventListener("pointermove", onPointerMove);
    listEl.removeEventListener("pointerup", onPointerEnd);
    listEl.removeEventListener("pointercancel", onPointerEnd);
  };
}

export function setupPinchZoomSurface({
  wrapEl,
  getContentEl,
  onZoomChange
}) {
  if (!wrapEl) return { reset() {}, getScale: () => 1, destroy() {} };

  let scale = 1;
  let panX = 0;
  let panY = 0;
  let pinchStartDist = 0;
  let pinchStartScale = 1;
  let panStartX = 0;
  let panStartY = 0;
  let panBaseX = 0;
  let panBaseY = 0;
  let isPanning = false;
  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;

  wrapEl.classList.add("is-zoomable");

  const applyTransform = (animate = false) => {
    const contentEl = getContentEl?.() || wrapEl.querySelector("svg");
    if (!contentEl) return;
    const rect = wrapEl.getBoundingClientRect();
    const clamped = clampPanOffset({
      x: panX,
      y: panY,
      scale,
      width: rect.width || 300,
      height: rect.height || 200
    });
    panX = clamped.x;
    panY = clamped.y;

    contentEl.style.transformOrigin = "center center";
    if (animate && typeof contentEl.animate === "function" && !shouldUseReducedMotion()) {
      cancelTaggedAnimations(contentEl, "pn-pinch-settle");
      contentEl.animate(
        [
          { transform: contentEl.style.transform || "scale(1)" },
          { transform: `translate3d(${panX}px, ${panY}px, 0) scale(${scale})` }
        ],
        { id: "pn-pinch-settle", duration: 180, easing: EASE_DRAWER }
      );
    }
    contentEl.style.transform = scale === 1 && panX === 0 && panY === 0
      ? ""
      : `translate3d(${panX}px, ${panY}px, 0) scale(${scale})`;

    wrapEl.classList.toggle("is-zoomed", scale > 1.05);
    onZoomChange?.(scale);
  };

  const reset = (animate = true) => {
    scale = 1;
    panX = 0;
    panY = 0;
    applyTransform(animate);
  };

  const onTouchStart = e => {
    if (e.touches.length === 2) {
      e.preventDefault();
      e.stopPropagation();
      isPanning = false;
      pinchStartDist = touchDistance(e.touches[0], e.touches[1]);
      pinchStartScale = scale;
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      const now = performance.now();
      if (now - lastTapTime < 280 && Math.hypot(t.clientX - lastTapX, t.clientY - lastTapY) < 28) {
        e.preventDefault();
        lastTapTime = 0;
        if (scale > 1.15) {
          reset(true);
        } else {
          scale = 2;
          panX = 0;
          panY = 0;
          applyTransform(true);
        }
        return;
      }
      lastTapTime = now;
      lastTapX = t.clientX;
      lastTapY = t.clientY;

      if (scale > 1.05) {
        isPanning = true;
        panStartX = t.clientX;
        panStartY = t.clientY;
        panBaseX = panX;
        panBaseY = panY;
      }
    }
  };

  const onTouchMove = e => {
    if (e.touches.length === 2 && pinchStartDist > 0) {
      e.preventDefault();
      e.stopPropagation();
      scale = computePinchScale({
        initialScale: pinchStartScale,
        startDistance: pinchStartDist,
        currentDistance: touchDistance(e.touches[0], e.touches[1]),
        minScale: 0.85,
        maxScale: 3.2
      });
      applyTransform(false);
      return;
    }

    if (e.touches.length === 1 && isPanning && scale > 1.05) {
      e.preventDefault();
      e.stopPropagation();
      const t = e.touches[0];
      panX = panBaseX + (t.clientX - panStartX);
      panY = panBaseY + (t.clientY - panStartY);
      applyTransform(false);
    }
  };

  const onTouchEnd = e => {
    if (e.touches.length < 2) {
      pinchStartDist = 0;
    }
    if (e.touches.length === 0) {
      isPanning = false;
      const settled = clampRestScale(scale, 1, 3);
      if (settled !== scale) {
        scale = settled;
        if (scale <= 1.02) {
          scale = 1;
          panX = 0;
          panY = 0;
        }
        applyTransform(true);
      } else if (scale <= 1.02 && (panX !== 0 || panY !== 0 || scale !== 1)) {
        reset(true);
      }
    }
  };

  const onDblClick = e => {
    e.preventDefault();
    if (scale > 1.15) reset(true);
    else {
      scale = 2;
      panX = 0;
      panY = 0;
      applyTransform(true);
    }
  };

  wrapEl.addEventListener("touchstart", onTouchStart, { passive: false });
  wrapEl.addEventListener("touchmove", onTouchMove, { passive: false });
  wrapEl.addEventListener("touchend", onTouchEnd);
  wrapEl.addEventListener("touchcancel", onTouchEnd);
  wrapEl.addEventListener("dblclick", onDblClick);

  return {
    reset,
    getScale: () => scale,
    destroy() {
      wrapEl.removeEventListener("touchstart", onTouchStart);
      wrapEl.removeEventListener("touchmove", onTouchMove);
      wrapEl.removeEventListener("touchend", onTouchEnd);
      wrapEl.removeEventListener("touchcancel", onTouchEnd);
      wrapEl.removeEventListener("dblclick", onDblClick);
    }
  };
}

export function setupTextPinchResize({
  container,
  getSize,
  onPreviewSize,
  onCommitSize
}) {
  if (!container) return () => {};

  let pinchStartDist = 0;
  let startSize = 16;
  let lastSize = 16;
  let active = false;

  const onTouchStart = e => {
    if (e.touches.length !== 2) return;
    if (e.target.closest?.(".mmd-wrap")) return;
    e.preventDefault();
    active = true;
    pinchStartDist = touchDistance(e.touches[0], e.touches[1]);
    startSize = getSize?.() ?? 16;
    lastSize = startSize;
  };

  const onTouchMove = e => {
    if (!active || e.touches.length !== 2 || pinchStartDist <= 0) return;
    e.preventDefault();
    const nextSize = computeFontPinchSize({
      startSize,
      startDistance: pinchStartDist,
      currentDistance: touchDistance(e.touches[0], e.touches[1]),
      min: 13,
      max: 24
    });
    if (nextSize !== lastSize) {
      lastSize = nextSize;
      container.style.setProperty("--mobile-editor-size", `${nextSize}px`);
      onPreviewSize?.(nextSize);
    }
  };

  const onTouchEnd = e => {
    if (!active) return;
    if (e.touches.length < 2) {
      active = false;
      pinchStartDist = 0;
      onCommitSize?.(lastSize);
    }
  };

  container.addEventListener("touchstart", onTouchStart, { passive: false });
  container.addEventListener("touchmove", onTouchMove, { passive: false });
  container.addEventListener("touchend", onTouchEnd);
  container.addEventListener("touchcancel", onTouchEnd);

  return () => {
    container.removeEventListener("touchstart", onTouchStart);
    container.removeEventListener("touchmove", onTouchMove);
    container.removeEventListener("touchend", onTouchEnd);
    container.removeEventListener("touchcancel", onTouchEnd);
  };
}

export function setupTopbarNoteSwipe({
  targets,
  isMobile,
  onNavigate
}) {
  const els = (targets || []).filter(Boolean);
  if (!els.length) return () => {};

  const cleanups = [];

  for (const el of els) {
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let movedHorizontal = false;

    const onDown = e => {
      if (!isMobile()) return;
      if (e.isPrimary === false || (e.pointerType === "mouse" && e.button !== 0)) return;
      if (e.target.closest("button, a, input, select, textarea")) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      movedHorizontal = false;
    };

    const onMove = e => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!movedHorizontal && classifySwipeAxis(dx, dy, 10) === "x") {
        movedHorizontal = true;
      }
    };

    const onEnd = e => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      pointerId = null;
      if (e.type !== "pointerup" || !movedHorizontal) return;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        onNavigate?.(dx < 0 ? 1 : -1);
      }
    };

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onEnd);
    el.addEventListener("pointercancel", onEnd);

    cleanups.push(() => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onEnd);
      el.removeEventListener("pointercancel", onEnd);
    });
  }

  return () => {
    for (const fn of cleanups) fn();
  };
}

export function installSwipeRevealBehavior(listEl) {
  if (!listEl) return { alignAll() {}, destroy() {} };

  const tracks = () => [...listEl.querySelectorAll(".note-reveal-track")];
  const needsFallback = typeof CSS === "undefined" || !CSS.supports?.("scroll-initial-target", "nearest");

  const getRestScrollLeft = track => {
    const panel = track.querySelector(".note-reveal-panel");
    return panel ? panel.offsetWidth : Math.max(0, track.scrollWidth - track.clientWidth);
  };

  const alignTrackToRest = track => {
    const rest = getRestScrollLeft(track);
    if (rest > 0 && Math.abs(track.scrollLeft - rest) > 2) {
      track.scrollLeft = rest;
    }
  };

  const alignAll = () => {
    requestAnimationFrame(() => {
      for (const track of tracks()) {
        if (needsFallback || track.scrollLeft === 0) {
          alignTrackToRest(track);
        }
      }
    });
  };

  // Close other revealed rows when user starts swiping/opening another row
  const onPointerDown = e => {
    const activeTrack = e.target.closest?.(".note-reveal-track");
    for (const t of tracks()) {
      if (t !== activeTrack) {
        const rest = getRestScrollLeft(t);
        if (rest > 0 && t.scrollLeft < rest - 4) {
          t.scrollTo({ left: rest, behavior: shouldUseReducedMotion() ? "auto" : "smooth" });
        }
      }
    }
  };

  let ro = null;
  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver(() => {
      for (const track of tracks()) {
        const rest = getRestScrollLeft(track);
        if (rest > 0 && Math.abs(track.scrollLeft - rest) < 24) {
          track.scrollLeft = rest;
        }
      }
    });
    ro.observe(listEl);
  }

  listEl.addEventListener("pointerdown", onPointerDown);
  alignAll();

  return {
    alignAll,
    closeAll() {
      for (const track of tracks()) {
        const rest = getRestScrollLeft(track);
        if (rest > 0) track.scrollTo({ left: rest, behavior: "auto" });
      }
    },
    destroy() {
      ro?.disconnect();
      listEl.removeEventListener("pointerdown", onPointerDown);
    }
  };
}
