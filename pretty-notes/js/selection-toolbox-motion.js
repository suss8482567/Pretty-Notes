import { cancelTaggedAnimations, shouldUseReducedMotion } from "./motion.js";
import {
  computeIslandMorphDuration,
  ISLAND_EASE_FALLBACK,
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

/**
 * Animate the mobile selection island appearing from the exact center of where
 * it sits, matching the spring physics of the bottom dock capsule.
 */
export function animateSelectionIslandEnter(el) {
  if (!el || typeof el.animate !== "function") return null;
  cancelTaggedAnimations(el, "pn-sel-island");
  el.style.transformOrigin = "center center";
  const reduced = shouldUseReducedMotion();

  if (reduced) {
    return el.animate([{ opacity: 0 }, { opacity: 1 }], {
      id: "pn-sel-island",
      duration: 120,
      easing: "ease"
    });
  }

  return el.animate(
    [
      { opacity: 0, transform: "scale(0.66, 0.8)", filter: "blur(4px)" },
      { opacity: 1, transform: "scale(1, 1)", filter: "blur(0px)" }
    ],
    {
      id: "pn-sel-island",
      duration: 280,
      easing: getSpringEasing(SPRING_ISLAND_EXPAND)
    }
  );
}

/**
 * Animate the mobile selection island shrinking back into its exact center
 * before hiding. Calls onFinish only if this exit was not cancelled.
 */
export function animateSelectionIslandExit(el, onFinish) {
  if (!el || el.hidden || typeof el.animate !== "function") {
    onFinish?.();
    return null;
  }
  cancelTaggedAnimations(el, "pn-sel-island");
  el.style.transformOrigin = "center center";
  const reduced = shouldUseReducedMotion();

  const duration = reduced ? 120 : 200;
  if (!reduced) {
    el.animate(
      [
        { opacity: 1, offset: 0 },
        { opacity: 0.88, offset: 0.42 },
        { opacity: 0, offset: 1 }
      ],
      {
        id: "pn-sel-island",
        duration,
        easing: "linear",
        fill: "forwards"
      }
    );
  }

  const anim = el.animate(
    reduced
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
          { transform: "scale(1, 1)", filter: "blur(0px)" },
          { transform: "scale(0.64, 0.78)", filter: "blur(3px)" }
        ],
    {
      id: "pn-sel-island",
      duration,
      easing: reduced ? "ease" : "cubic-bezier(0.38, 0, 0.24, 1)",
      fill: "forwards"
    }
  );

  let cancelled = false;
  anim.oncancel = () => {
    cancelled = true;
  };
  anim.onfinish = () => {
    if (cancelled) return;
    cancelTaggedAnimations(el, "pn-sel-island");
    onFinish?.();
  };
  return anim;
}

/**
 * Smoothly morph the mobile selection capsule width and cross-blur inner controls
 * when toggling between main, format, and more sub-modes.
 */
export function morphSelectionIslandContent(el, fromWidth, renderNext, { expanding = true } = {}) {
  if (!el) return;
  renderNext();
  if (typeof el.animate !== "function") return;

  const track = el.querySelector(".stb-pill-track");
  const reduced = shouldUseReducedMotion();
  const toWidth = el.getBoundingClientRect?.().width || fromWidth;

  cancelTaggedAnimations(el, "pn-sel-morph");
  el.style.transformOrigin = "center center";

  if (reduced) {
    track?.animate?.([{ opacity: 0 }, { opacity: 1 }], {
      id: "pn-sel-track",
      duration: 110,
      easing: "ease"
    });
    return;
  }

  const duration = computeIslandMorphDuration(fromWidth, toWidth, { expanding });
  if (fromWidth > 20 && toWidth > 20 && Math.abs(toWidth - fromWidth) >= 2) {
    el.animate(
      [
        { width: `${Math.round(fromWidth)}px`, transform: "scale(0.97, 0.95)" },
        { width: `${Math.round(toWidth)}px`, transform: "scale(1, 1)" }
      ],
      {
        id: "pn-sel-morph",
        duration,
        easing: getSpringEasing(expanding ? SPRING_ISLAND_EXPAND : SPRING_ISLAND_SETTLE)
      }
    );
  } else {
    el.animate(
      [
        { transform: "scale(0.96, 0.94)" },
        { transform: "scale(1, 1)" }
      ],
      {
        id: "pn-sel-morph",
        duration: 210,
        easing: getSpringEasing(SPRING_ISLAND_SETTLE)
      }
    );
  }

  if (track && typeof track.animate === "function") {
    cancelTaggedAnimations(track, "pn-sel-track");
    const shift = expanding ? 8 : -8;
    track.animate(
      [
        { opacity: 0, transform: `translate3d(${shift}px, 0, 0) scale(0.94)`, filter: "blur(2.5px)" },
        { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)", filter: "blur(0px)" }
      ],
      {
        id: "pn-sel-track",
        duration: Math.max(170, duration - 40),
        easing: ISLAND_EASE_FALLBACK
      }
    );
  }
}

export function cancelSelectionIslandAnimations(el) {
  cancelTaggedAnimations(el, "pn-sel-island");
  cancelTaggedAnimations(el, "pn-sel-morph");
  const track = el?.querySelector?.(".stb-pill-track");
  if (track) cancelTaggedAnimations(track, "pn-sel-track");
}
