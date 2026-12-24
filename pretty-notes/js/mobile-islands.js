import { cancelTaggedAnimations, shouldUseReducedMotion } from "./motion.js";
import { classifySwipeAxis } from "./gesture-math.js";
import {
  computeDockTransitionDirection,
  computeIslandMorphDuration,
  computeSubbarPull,
  computeWaveStaggerDelay,
  ISLAND_EASE_EXIT,
  ISLAND_EASE_FALLBACK,
  nextIslandScrollState,
  shouldCloseSubbarOnPull,
  SPRING_ISLAND_EXPAND,
  SPRING_ISLAND_PRESS_RELEASE,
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

function measureVisibleWidth(el) {
  if (!el) return 0;
  return el.getBoundingClientRect?.().width || 0;
}

export function createMobileIslandsController({
  topbarEl,
  backBtnEl,
  actionIslandEl,
  taskBtnEl,
  undoBtnEl,
  redoBtnEl,
  doneBtnEl,
  moreBtnEl,
  dockEl,
  dockCapsuleEl,
  bars,
  scrollTargets = [],
  isMobile = () => true,
  isLocked = () => false,
  onDockModeChange = () => {}
}) {
  let currentDockMode = "primary";
  let lastTopState = { showDone: null, showTask: null };
  let dockCleanupTimer = null;
  let topCleanupTimers = new Map();
  let scrollState = {
    scrolled: false,
    tucked: false,
    accumulatedDelta: 0,
    lastScrollTop: 0
  };
  let activeScrollEl = null;
  let rafScrollId = 0;

  // Bind tactile press-release spring micro-motion on key icons.
  const pulseIcon = (btn, kind) => {
    if (!btn || shouldUseReducedMotion()) return;
    const svg = btn.querySelector("svg");
    if (!svg || typeof svg.animate !== "function") return;
    cancelTaggedAnimations(svg, "pn-island-ico");
    const easing = getSpringEasing(SPRING_ISLAND_PRESS_RELEASE);
    let keyframes;
    if (kind === "undo") {
      keyframes = [
        { transform: "rotate(-26deg) scale(0.9)" },
        { transform: "rotate(0deg) scale(1)" }
      ];
    } else if (kind === "redo") {
      keyframes = [
        { transform: "rotate(26deg) scale(0.9)" },
        { transform: "rotate(0deg) scale(1)" }
      ];
    } else if (kind === "back") {
      keyframes = [
        { transform: "translateX(-3px) scale(0.92)" },
        { transform: "translateX(0) scale(1)" }
      ];
    } else if (kind === "close") {
      keyframes = [
        { transform: "rotate(-65deg) scale(0.84)" },
        { transform: "rotate(0deg) scale(1)" }
      ];
    } else {
      keyframes = [
        { transform: "scale(0.86)" },
        { transform: "scale(1)" }
      ];
    }
    svg.animate(keyframes, {
      id: "pn-island-ico",
      duration: kind === "undo" || kind === "redo" ? 280 : 240,
      easing
    });
  };

  // Helper to clean up any previously leaving dock bars before starting a new morph.
  const clearLeavingBars = (keepMode) => {
    if (dockCleanupTimer) {
      clearTimeout(dockCleanupTimer);
      dockCleanupTimer = null;
    }
    for (const [mode, el] of Object.entries(bars)) {
      if (!el) continue;
      cancelTaggedAnimations(el, "pn-dock-bar");
      delete el.dataset.leaving;
      el.removeAttribute("aria-hidden");
      el.style.pointerEvents = "";
      el.hidden = mode !== keepMode;
    }
  };

  const setDockMode = (nextMode, { animate = true, triggerEl = null } = {}) => {
    const validNext = bars[nextMode] ? nextMode : "primary";
    const prevMode = currentDockMode;
    currentDockMode = validNext;

    if (dockEl) dockEl.dataset.dockMode = validNext;
    // Always reveal the dock when changing modes or opening a subbar.
    if (validNext !== "primary" || scrollState.tucked) {
      setTucked(false);
    }

    const canAnimate =
      animate &&
      prevMode !== validNext &&
      isMobile() &&
      dockCapsuleEl &&
      typeof dockCapsuleEl.animate === "function" &&
      !dockEl?.closest?.(".mobile-notes-screen");

    if (!canAnimate) {
      clearLeavingBars(validNext);
      if (dockCapsuleEl) {
        cancelTaggedAnimations(dockCapsuleEl, "pn-dock-cap");
        dockCapsuleEl.style.width = "";
        dockCapsuleEl.style.transform = "";
      }
      onDockModeChange(validNext);
      return;
    }

    const reduced = shouldUseReducedMotion();
    const prevBar = bars[prevMode];
    const nextBar = bars[validNext];
    const direction = computeDockTransitionDirection(prevMode, validNext);

    // Capture live capsule width BEFORE swapping DOM visibility.
    const fromWidth = measureVisibleWidth(dockCapsuleEl);

    // Compute subtle horizontal origin bias from the trigger button for spatial continuity.
    let originX = "50%";
    if (triggerEl && dockCapsuleEl) {
      const capRect = dockCapsuleEl.getBoundingClientRect();
      const btnRect = triggerEl.getBoundingClientRect();
      if (capRect.width > 0 && btnRect.width > 0) {
        const pct = Math.max(12, Math.min(88, ((btnRect.left + btnRect.width / 2 - capRect.left) / capRect.width) * 100));
        originX = `${Math.round(pct)}%`;
      }
    }

    // Cancel prior animations and snapshot cleanly.
    clearLeavingBars(prevMode);
    cancelTaggedAnimations(dockCapsuleEl, "pn-dock-cap");
    cancelTaggedAnimations(dockCapsuleEl, "pn-dock-pull");
    dockCapsuleEl.style.width = "";
    dockCapsuleEl.style.transform = "";

    // Position outgoing bar out of layout flow while exiting so both overlap cleanly.
    if (prevBar && prevBar !== nextBar) {
      prevBar.hidden = false;
      prevBar.dataset.leaving = "true";
      prevBar.setAttribute("aria-hidden", "true");
      prevBar.style.pointerEvents = "none";
    }

    // Reveal incoming bar immediately for measurement & zero input latency.
    nextBar.hidden = false;
    delete nextBar.dataset.leaving;
    nextBar.removeAttribute("aria-hidden");
    nextBar.style.pointerEvents = "";

    // Measure natural target width for the incoming dock mode.
    const toWidth = measureVisibleWidth(dockCapsuleEl);
    const expanding = toWidth >= fromWidth;

    if (reduced) {
      if (prevBar && prevBar !== nextBar) {
        prevBar.animate([{ opacity: 1 }, { opacity: 0 }], {
          id: "pn-dock-bar",
          duration: 110,
          easing: "ease"
        });
      }
      nextBar.animate([{ opacity: 0 }, { opacity: 1 }], {
        id: "pn-dock-bar",
        duration: 130,
        easing: "ease"
      });
      dockCleanupTimer = setTimeout(() => clearLeavingBars(currentDockMode), 125);
      onDockModeChange(validNext);
      return;
    }

    const morphDuration = computeIslandMorphDuration(fromWidth, toWidth, { expanding });
    const capsuleEase = getSpringEasing(expanding ? SPRING_ISLAND_EXPAND : SPRING_ISLAND_SETTLE);

    // 1. Capsule morph: smooth physical width + gentle organic breath.
    if (fromWidth > 20 && toWidth > 20 && Math.abs(toWidth - fromWidth) >= 2) {
      dockCapsuleEl.style.transformOrigin = `${originX} 50%`;
      const capAnim = dockCapsuleEl.animate(
        [
          { width: `${fromWidth}px`, transform: "scale(0.985, 0.96)" },
          { width: `${toWidth}px`, transform: "scale(1, 1)" }
        ],
        {
          id: "pn-dock-cap",
          duration: morphDuration,
          easing: capsuleEase
        }
      );
      capAnim.onfinish = () => {
        if (currentDockMode === validNext) dockCapsuleEl.style.transformOrigin = "";
      };
    } else {
      dockCapsuleEl.animate(
        [
          { transform: "scale(0.975, 0.95)" },
          { transform: "scale(1, 1)" }
        ],
        {
          id: "pn-dock-cap",
          duration: 240,
          easing: getSpringEasing(SPRING_ISLAND_PRESS_RELEASE)
        }
      );
    }

    // 2. Outgoing bar: immediate soft directional exit with blur bridge.
    const shiftPx = direction >= 0 ? 12 : -12;
    if (prevBar && prevBar !== nextBar) {
      prevBar.animate(
        [
          { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)", filter: "blur(0px)" },
          { opacity: 0, transform: `translate3d(${-shiftPx}px, 0, 0) scale(0.94)`, filter: "blur(2.5px)" }
        ],
        {
          id: "pn-dock-bar",
          duration: 125,
          easing: ISLAND_EASE_EXIT,
          fill: "forwards"
        }
      );
    }

    // 3. Incoming bar: overlapping directional materialization.
    nextBar.animate(
      [
        { opacity: 0, transform: `translate3d(${shiftPx}px, 0, 0) scale(0.93)`, filter: "blur(2.5px)" },
        { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)", filter: "blur(0px)" }
      ],
      {
        id: "pn-dock-bar",
        duration: Math.max(190, morphDuration - 30),
        easing: ISLAND_EASE_FALLBACK,
        fill: "backwards"
      }
    );

    // 4. Subtle non-uniform wave across the first visible icons.
    const controls = Array.from(nextBar.querySelectorAll("button")).slice(0, 6);
    controls.forEach((btn, idx) => {
      cancelTaggedAnimations(btn, "pn-dock-btn");
      btn.animate(
        [
          { transform: `translate3d(${direction >= 0 ? 7 : -7}px, 0, 0) scale(0.88)` },
          { transform: "translate3d(0, 0, 0) scale(1)" }
        ],
        {
          id: "pn-dock-btn",
          duration: 210,
          delay: computeWaveStaggerDelay(idx, { maxItems: 6 }),
          easing: getSpringEasing(SPRING_ISLAND_PRESS_RELEASE),
          fill: "backwards"
        }
      );
    });

    dockCleanupTimer = setTimeout(() => {
      clearLeavingBars(currentDockMode);
    }, 150);

    onDockModeChange(validNext);
  };

  const finishTopLeave = (btn, shouldStayHidden) => {
    if (!btn) return;
    const oldTimer = topCleanupTimers.get(btn);
    if (oldTimer) {
      clearTimeout(oldTimer);
      topCleanupTimers.delete(btn);
    }
    delete btn.dataset.leaving;
    btn.style.pointerEvents = "";
    btn.style.right = "";
    btn.style.top = "";
    if (shouldStayHidden) {
      btn.hidden = true;
      btn.removeAttribute("aria-hidden");
    }
  };

  const animateTopButtonExit = (btn) => {
    if (!btn || btn.hidden) return;
    cancelTaggedAnimations(btn, "pn-top-btn");
    const reduced = shouldUseReducedMotion();

    // Anchor leaving button at its exact visual slot before taking it out of flex flow.
    if (actionIslandEl && btn.dataset.leaving !== "true") {
      const islandRect = actionIslandEl.getBoundingClientRect?.();
      const btnRect = btn.getBoundingClientRect?.();
      if (islandRect && btnRect && islandRect.width > 0 && btnRect.width > 0) {
        btn.style.right = `${Math.max(0, Math.round(islandRect.right - btnRect.right))}px`;
        btn.style.top = `${Math.max(0, Math.round(btnRect.top - islandRect.top))}px`;
      }
    }

    btn.dataset.leaving = "true";
    btn.setAttribute("aria-hidden", "true");
    btn.style.pointerEvents = "none";

    btn.animate(
      reduced
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { opacity: 1, transform: "scale(1)", filter: "blur(0px)" },
            { opacity: 0, transform: "scale(0.8)", filter: "blur(2px)" }
          ],
      {
        id: "pn-top-btn",
        duration: reduced ? 100 : 120,
        easing: ISLAND_EASE_EXIT,
        fill: "forwards"
      }
    );

    const prevTimer = topCleanupTimers.get(btn);
    if (prevTimer) clearTimeout(prevTimer);
    topCleanupTimers.set(
      btn,
      setTimeout(() => finishTopLeave(btn, true), reduced ? 110 : 130)
    );
  };

  const animateTopButtonEnter = (btn, delay = 0) => {
    if (!btn) return;
    const wasLeaving = btn.dataset.leaving === "true";
    finishTopLeave(btn, false);
    btn.hidden = false;
    cancelTaggedAnimations(btn, "pn-top-btn");
    if (wasLeaving && !btn.hidden) {
      // Fall through cleanly to re-enter animation.
    }
    const reduced = shouldUseReducedMotion();
    btn.animate(
      reduced
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: "scale(0.82)", filter: "blur(2px)" },
            { opacity: 1, transform: "scale(1)", filter: "blur(0px)" }
          ],
      {
        id: "pn-top-btn",
        duration: reduced ? 120 : 210,
        delay: reduced ? 0 : delay,
        easing: reduced ? "ease" : getSpringEasing(SPRING_ISLAND_PRESS_RELEASE),
        fill: "backwards"
      }
    );
  };

  const syncTopControls = ({ showDone, showTask, canUndo, canRedo }) => {
    const canAnimate =
      isMobile() &&
      actionIslandEl &&
      typeof actionIslandEl.animate === "function" &&
      lastTopState.showDone !== null &&
      !topbarEl?.closest?.(".mobile-notes-screen");

    const doneChanged = lastTopState.showDone !== showDone;
    const taskChanged = lastTopState.showTask !== showTask;
    lastTopState = { showDone, showTask };

    if (undoBtnEl) undoBtnEl.disabled = !canUndo;
    if (redoBtnEl) redoBtnEl.disabled = !canRedo;
    if (moreBtnEl) moreBtnEl.hidden = false;

    if (!canAnimate || (!doneChanged && !taskChanged)) {
      if (undoBtnEl) {
        finishTopLeave(undoBtnEl, showDone);
        undoBtnEl.hidden = showDone;
      }
      if (redoBtnEl) {
        finishTopLeave(redoBtnEl, showDone);
        redoBtnEl.hidden = showDone;
      }
      if (doneBtnEl) {
        finishTopLeave(doneBtnEl, !showDone);
        doneBtnEl.hidden = !showDone;
      }
      if (taskBtnEl) {
        finishTopLeave(taskBtnEl, !showTask);
        taskBtnEl.hidden = !showTask;
      }
      return;
    }

    const fromWidth = measureVisibleWidth(actionIslandEl);
    cancelTaggedAnimations(actionIslandEl, "pn-top-cap");
    actionIslandEl.style.width = "";

    // Clear leaving buttons before measuring target width.
    if (doneChanged) {
      if (showDone) {
        if (undoBtnEl) animateTopButtonExit(undoBtnEl);
        if (redoBtnEl) animateTopButtonExit(redoBtnEl);
        if (doneBtnEl) animateTopButtonEnter(doneBtnEl, 20);
      } else {
        if (doneBtnEl) animateTopButtonExit(doneBtnEl);
        if (undoBtnEl) animateTopButtonEnter(undoBtnEl, 10);
        if (redoBtnEl) animateTopButtonEnter(redoBtnEl, 32);
      }
    }

    if (taskChanged) {
      if (showTask) {
        if (taskBtnEl) animateTopButtonEnter(taskBtnEl, 10);
      } else {
        if (taskBtnEl) animateTopButtonExit(taskBtnEl);
      }
    }

    // Measure natural final width excluding leaving absolute buttons.
    const toWidth = measureVisibleWidth(actionIslandEl);
    const reduced = shouldUseReducedMotion();

    if (!reduced && fromWidth > 20 && toWidth > 20 && Math.abs(toWidth - fromWidth) >= 2) {
      const expanding = toWidth >= fromWidth;
      actionIslandEl.style.transformOrigin = "right center";
      actionIslandEl.animate(
        [
          { width: `${fromWidth}px` },
          { width: `${toWidth}px` }
        ],
        {
          id: "pn-top-cap",
          duration: computeIslandMorphDuration(fromWidth, toWidth, { expanding }),
          easing: getSpringEasing(expanding ? SPRING_ISLAND_EXPAND : SPRING_ISLAND_SETTLE)
        }
      );
    }
  };

  const setTucked = (nextTucked) => {
    const val = Boolean(nextTucked) && !shouldUseReducedMotion();
    if (scrollState.tucked === val && dockEl?.dataset.tucked === String(val)) return;
    scrollState.tucked = val;
    if (dockEl) dockEl.dataset.tucked = val ? "true" : "false";
  };

  const setScrolled = (nextScrolled) => {
    const val = Boolean(nextScrolled);
    scrollState.scrolled = val;
    if (topbarEl) topbarEl.dataset.scrolled = val ? "true" : "false";
    if (dockEl) dockEl.dataset.scrolled = val ? "true" : "false";
  };

  const resetScrollState = () => {
    scrollState = {
      scrolled: false,
      tucked: false,
      accumulatedDelta: 0,
      lastScrollTop: 0
    };
    if (topbarEl) topbarEl.dataset.scrolled = "false";
    if (dockEl) {
      dockEl.dataset.scrolled = "false";
      dockEl.dataset.tucked = "false";
    }
  };

  const handleScrollFrame = () => {
    rafScrollId = 0;
    if (!activeScrollEl || !isMobile()) return;
    const locked = Boolean(
      isLocked() ||
      currentDockMode !== "primary" ||
      document.querySelector(":popover-open")
    );
    const next = nextIslandScrollState({
      scrollTop: activeScrollEl.scrollTop,
      lastScrollTop: scrollState.lastScrollTop,
      scrollHeight: activeScrollEl.scrollHeight,
      clientHeight: activeScrollEl.clientHeight,
      locked,
      currentScrolled: scrollState.scrolled,
      currentTucked: scrollState.tucked,
      accumulatedDelta: scrollState.accumulatedDelta
    });
    setScrolled(next.scrolled);
    setTucked(next.tucked);
    scrollState.accumulatedDelta = next.accumulatedDelta;
    scrollState.lastScrollTop = next.lastScrollTop;
  };

  const onScroll = (e) => {
    activeScrollEl = e.currentTarget;
    if (!rafScrollId) {
      rafScrollId = requestAnimationFrame(handleScrollFrame);
    }
  };

  const cleanups = [];
  for (const target of scrollTargets) {
    if (!target) continue;
    target.addEventListener("scroll", onScroll, { passive: true });
    cleanups.push(() => target.removeEventListener("scroll", onScroll));
  }

  // Rubber-band pull-down gesture on open subbars to close back to primary.
  if (dockCapsuleEl) {
    let dragPointerId = null;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let lastDy = 0;
    let lockedAxis = null;
    let windowListenersAttached = false;

    const detachWindowListeners = () => {
      if (!windowListenersAttached) return;
      windowListenersAttached = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };

    const resetCapsulePull = (snapBack = true) => {
      const pointerId = dragPointerId;
      dragPointerId = null;
      lockedAxis = null;
      detachWindowListeners();
      if (pointerId !== null) {
        try {
          if (dockCapsuleEl.hasPointerCapture?.(pointerId)) {
            dockCapsuleEl.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore synthetic pointer capture errors.
        }
      }
      const curTransform = dockCapsuleEl.style.transform;
      dockCapsuleEl.style.transform = "";
      if (snapBack && curTransform && !shouldUseReducedMotion()) {
        dockCapsuleEl.animate(
          [
            { transform: curTransform },
            { transform: "translate3d(0, 0, 0)" }
          ],
          {
            id: "pn-dock-pull",
            duration: 240,
            easing: getSpringEasing(SPRING_ISLAND_PRESS_RELEASE)
          }
        );
      }
    };

    const onDown = (e) => {
      if (!isMobile() || (currentDockMode !== "lists" && currentDockMode !== "format")) return;
      if (e.isPrimary === false || (e.pointerType === "mouse" && e.button !== 0)) return;
      dragPointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startTime = performance.now();
      lastDy = 0;
      lockedAxis = null;
      if (!windowListenersAttached) {
        windowListenersAttached = true;
        window.addEventListener("pointermove", onMove, { passive: true });
        window.addEventListener("pointerup", onEnd, { passive: true });
        window.addEventListener("pointercancel", onEnd, { passive: true });
      }
    };

    const onMove = (e) => {
      if (e.pointerId !== dragPointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!lockedAxis) {
        lockedAxis = classifySwipeAxis(dx, dy, 8);
        if (lockedAxis === "x") {
          dragPointerId = null;
          detachWindowListeners();
          return;
        }
        if (!lockedAxis) return;
        try {
          dockCapsuleEl.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore synthetic pointer capture errors.
        }
      }
      if (lockedAxis === "y" && !shouldUseReducedMotion()) {
        const pull = computeSubbarPull(dy);
        lastDy = dy;
        cancelTaggedAnimations(dockCapsuleEl, "pn-dock-pull");
        dockCapsuleEl.style.transform = `translate3d(0, ${pull}px, 0)`;
      }
    };

    const onEnd = (e) => {
      if (e.pointerId !== dragPointerId) return;
      if (lockedAxis === "y" && e.type === "pointerup") {
        const elapsed = Math.max(16, performance.now() - startTime);
        const velocity = lastDy / elapsed;
        if (shouldCloseSubbarOnPull({ dy: lastDy, velocity })) {
          resetCapsulePull(false);
          setDockMode("primary");
          return;
        }
      }
      resetCapsulePull(true);
    };

    dockCapsuleEl.addEventListener("pointerdown", onDown, { passive: true });
    cleanups.push(() => {
      detachWindowListeners();
      dockCapsuleEl.removeEventListener("pointerdown", onDown);
    });
  }

  // Tactile icon kicks on click.
  const bindIconKick = (el, kind) => {
    if (!el) return;
    const handler = () => pulseIcon(el, kind);
    el.addEventListener("click", handler);
    cleanups.push(() => el.removeEventListener("click", handler));
  };
  bindIconKick(undoBtnEl, "undo");
  bindIconKick(redoBtnEl, "redo");
  bindIconKick(backBtnEl, "back");
  bindIconKick(doneBtnEl, "done");

  // Play cohesive entrance wave when entering the mobile editor from notes list.
  const playEnter = () => {
    if (!isMobile()) return;
    resetScrollState();
    const reduced = shouldUseReducedMotion();
    const topEase = getSpringEasing(SPRING_ISLAND_PRESS_RELEASE);
    const botEase = getSpringEasing(SPRING_ISLAND_EXPAND);

    if (backBtnEl && typeof backBtnEl.animate === "function") {
      cancelTaggedAnimations(backBtnEl, "pn-island-enter");
      backBtnEl.animate(
        reduced
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: "translate3d(0, -10px, 0) scale(0.88)" },
              { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" }
            ],
        { id: "pn-island-enter", duration: reduced ? 120 : 280, easing: reduced ? "ease" : topEase }
      );
    }
    if (actionIslandEl && typeof actionIslandEl.animate === "function") {
      cancelTaggedAnimations(actionIslandEl, "pn-island-enter");
      actionIslandEl.animate(
        reduced
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: "translate3d(0, -10px, 0) scale(0.92)" },
              { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" }
            ],
        { id: "pn-island-enter", duration: reduced ? 120 : 300, delay: reduced ? 0 : 24, easing: reduced ? "ease" : topEase, fill: "backwards" }
      );
    }
    if (dockCapsuleEl && typeof dockCapsuleEl.animate === "function") {
      cancelTaggedAnimations(dockCapsuleEl, "pn-island-enter");
      dockCapsuleEl.animate(
        reduced
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: "translate3d(0, 18px, 0) scale(0.92)" },
              { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" }
            ],
        { id: "pn-island-enter", duration: reduced ? 120 : 340, delay: reduced ? 0 : 38, easing: reduced ? "ease" : botEase, fill: "backwards" }
      );
    }
  };

  return {
    getDockMode: () => currentDockMode,
    setDockMode,
    syncTopControls,
    pulseIcon,
    playEnter,
    revealDock: () => {
      if (dockCapsuleEl) {
        cancelTaggedAnimations(dockCapsuleEl, "pn-dock-pull");
        dockCapsuleEl.style.transform = "";
      }
      setTucked(false);
    },
    resetScrollState,
    destroy() {
      if (dockCleanupTimer) clearTimeout(dockCleanupTimer);
      for (const timer of topCleanupTimers.values()) clearTimeout(timer);
      topCleanupTimers.clear();
      if (rafScrollId) cancelAnimationFrame(rafScrollId);
      for (const fn of cleanups) fn();
    }
  };
}
