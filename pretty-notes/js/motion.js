export const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
export const EASE_IN_OUT = "cubic-bezier(0.77, 0, 0.175, 1)";
export const EASE_DRAWER = "cubic-bezier(0.32, 0.72, 0, 1)";

export function shouldUseReducedMotion(
  doc = globalThis.document,
  win = globalThis.window
) {
  if (doc?.documentElement?.dataset?.motion === "reduced") {
    return true;
  }
  return Boolean(win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

export function computeDrawerSettleDuration({
  currentDx,
  width,
  velocity = 0,
  shouldClose
}) {
  const safeWidth = Math.max(180, Number(width) || 300);
  const clampedDx = Math.min(0, Math.max(-safeWidth, Number(currentDx) || 0));
  const remaining = shouldClose
    ? Math.max(0, safeWidth + clampedDx)
    : Math.abs(clampedDx);
  const ratio = Math.min(1, Math.max(0, remaining / safeWidth));
  const safeVelocity = Math.max(0, Number(velocity) || 0);
  const speedFactor = Math.max(0.55, Math.min(2.2, 1 + safeVelocity * 0.65));
  const raw = Math.round((120 + ratio * 160) / speedFactor);
  return Math.max(120, Math.min(280, raw));
}

export function cancelTaggedAnimations(el, idPrefix = "pn-") {
  if (typeof el?.getAnimations !== "function") return;
  for (const anim of el.getAnimations()) {
    if (typeof anim.id === "string" && anim.id.startsWith(idPrefix)) {
      anim.cancel();
    }
  }
}

export function runViewTransition({
  update,
  getFocusTarget,
  doc = globalThis.document,
  win = globalThis.window
}) {
  const focusLater = () => {
    const target = getFocusTarget?.();
    target?.focus?.({ preventScroll: true });
  };

  if (
    typeof doc?.startViewTransition !== "function" ||
    doc.hidden ||
    shouldUseReducedMotion(doc, win)
  ) {
    update();
    focusLater();
    return null;
  }

  try {
    const transition = doc.startViewTransition(() => {
      update();
    });
    transition?.finished?.then(focusLater, focusLater);
    return transition;
  } catch {
    update();
    focusLater();
    return null;
  }
}

export function animateNoteSwitch(
  el,
  { doc = globalThis.document, win = globalThis.window } = {}
) {
  if (!el || typeof el.animate !== "function") return null;
  cancelTaggedAnimations(el, "pn-note-switch");

  const reduced = shouldUseReducedMotion(doc, win);
  const keyframes = reduced
    ? [{ opacity: 0.75 }, { opacity: 1 }]
    : [
        { opacity: 0.62, transform: "translateY(3px)" },
        { opacity: 1, transform: "translateY(0)" }
      ];

  return el.animate(keyframes, {
    id: "pn-note-switch",
    duration: reduced ? 120 : 140,
    easing: reduced ? "ease" : EASE_OUT
  });
}

export function animateHeightDelta(
  el,
  fromHeight,
  { doc = globalThis.document, win = globalThis.window } = {}
) {
  if (!el || typeof el.animate !== "function") return null;
  const toHeight = el.getBoundingClientRect?.().height ?? 0;
  if (!fromHeight || !toHeight || Math.abs(toHeight - fromHeight) < 4) {
    return null;
  }

  cancelTaggedAnimations(el, "pn-height");
  const reduced = shouldUseReducedMotion(doc, win);

  if (reduced) {
    return el.animate([{ opacity: 0.78 }, { opacity: 1 }], {
      id: "pn-height",
      duration: 120,
      easing: "ease"
    });
  }

  const prevOverflow = el.style.overflow;
  el.style.overflow = "hidden";
  const anim = el.animate(
    [
      { height: `${fromHeight}px`, opacity: 0.9 },
      { height: `${toHeight}px`, opacity: 1 }
    ],
    {
      id: "pn-height",
      duration: 180,
      easing: EASE_IN_OUT
    }
  );
  const cleanup = () => {
    el.style.overflow = prevOverflow;
  };
  anim.onfinish = cleanup;
  anim.oncancel = cleanup;
  return anim;
}

export function animateRowEnter(
  rowEl,
  { doc = globalThis.document, win = globalThis.window } = {}
) {
  if (!rowEl || typeof rowEl.animate !== "function") return null;
  const reduced = shouldUseReducedMotion(doc, win);
  const keyframes = reduced
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [
        { opacity: 0, transform: "translateY(-4px)" },
        { opacity: 1, transform: "translateY(0)" }
      ];

  return rowEl.animate(keyframes, {
    id: "pn-row-enter",
    duration: reduced ? 120 : 150,
    easing: reduced ? "ease" : EASE_OUT
  });
}

export function animateCheckboxPulse(
  cbEl,
  { doc = globalThis.document, win = globalThis.window } = {}
) {
  if (!cbEl || typeof cbEl.animate !== "function") return null;
  if (shouldUseReducedMotion(doc, win)) return null;

  cancelTaggedAnimations(cbEl, "pn-check");
  return cbEl.animate(
    [
      { transform: "scale(1)" },
      { transform: "scale(0.9)", offset: 0.35 },
      { transform: "scale(1.06)", offset: 0.7 },
      { transform: "scale(1)" }
    ],
    {
      id: "pn-check",
      duration: 180,
      easing: EASE_OUT
    }
  );
}

export function settleDrawerGesture({
  rail,
  backdrop,
  currentDx,
  width,
  velocity = 0,
  shouldClose,
  doc = globalThis.document,
  win = globalThis.window,
  onFinish = () => {}
}) {
  if (!rail || typeof rail.animate !== "function") {
    onFinish?.();
    return { cancel() {} };
  }

  cancelTaggedAnimations(rail, "pn-drawer-settle");
  cancelTaggedAnimations(backdrop, "pn-drawer-settle");

  const safeWidth = Math.max(180, Number(width) || 300);
  const clampedDx = Math.min(48, Math.max(-safeWidth, Number(currentDx) || 0));
  const reduced = shouldUseReducedMotion(doc, win);
  const duration = reduced
    ? 120
    : computeDrawerSettleDuration({
        currentDx: Math.min(0, clampedDx),
        width: safeWidth,
        velocity,
        shouldClose
      });

  const endX = shouldClose ? -safeWidth : 0;
  const startOp = Math.max(0, Math.min(1, 1 - Math.abs(Math.min(0, clampedDx)) / safeWidth));
  const endOp = shouldClose ? 0 : 1;

  let cancelled = false;
  const railAnim = rail.animate(
    [
      { transform: `translate3d(${clampedDx}px, 0, 0)` },
      { transform: `translate3d(${endX}px, 0, 0)` }
    ],
    {
      id: "pn-drawer-settle",
      duration,
      easing: reduced ? "ease" : EASE_DRAWER,
      fill: "forwards"
    }
  );

  const backdropAnim =
    typeof backdrop?.animate === "function"
      ? backdrop.animate([{ opacity: startOp }, { opacity: endOp }], {
          id: "pn-drawer-settle",
          duration,
          easing: reduced ? "ease" : EASE_OUT,
          fill: "forwards"
        })
      : null;

  railAnim.finished?.then(
    () => {
      if (cancelled) return;
      onFinish?.();
      railAnim.cancel();
      backdropAnim?.cancel();
    },
    () => {}
  );

  return {
    cancel() {
      cancelled = true;
      railAnim.cancel();
      backdropAnim?.cancel();
    }
  };
}

export function settleSheetGesture({
  sheet,
  currentDy = 0,
  height = 320,
  velocity = 0,
  shouldDismiss = false,
  doc = globalThis.document,
  win = globalThis.window,
  onFinish = () => {}
}) {
  if (!sheet || typeof sheet.animate !== "function") {
    onFinish?.();
    return { cancel() {} };
  }

  cancelTaggedAnimations(sheet, "pn-sheet-settle");

  const safeHeight = Math.max(120, Number(height) || 320);
  const clampedDy = Math.max(-48, Math.min(safeHeight, Number(currentDy) || 0));
  const reduced = shouldUseReducedMotion(doc, win);
  const remaining = shouldDismiss ? Math.max(0, safeHeight - Math.max(0, clampedDy)) : Math.abs(clampedDy);
  const ratio = Math.min(1, remaining / safeHeight);
  const speedFactor = Math.max(0.6, Math.min(2.2, 1 + Math.max(0, velocity) * 0.6));
  const duration = reduced ? 120 : Math.max(130, Math.min(260, Math.round((130 + ratio * 130) / speedFactor)));

  const endY = shouldDismiss ? safeHeight : 0;
  let cancelled = false;

  const anim = sheet.animate(
    [
      { transform: `translate3d(0, ${clampedDy}px, 0)` },
      { transform: `translate3d(0, ${endY}px, 0)` }
    ],
    {
      id: "pn-sheet-settle",
      duration,
      easing: reduced ? "ease" : EASE_DRAWER,
      fill: "forwards"
    }
  );

  anim.finished?.then(
    () => {
      if (cancelled) return;
      onFinish?.();
      anim.cancel();
    },
    () => {}
  );

  return {
    cancel() {
      cancelled = true;
      anim.cancel();
    }
  };
}
