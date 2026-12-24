/**
 * Pure physics and timing helpers for Pretty notes mobile top and bottom islands.
 * Zero DOM dependencies so every helper can be unit-tested under node:test.
 */

export const ISLAND_EASE_FALLBACK = "cubic-bezier(0.23, 1, 0.32, 1)";
export const ISLAND_EASE_EXIT = "cubic-bezier(0.32, 0.72, 0, 1)";

const DOCK_MODE_ORDER = {
  primary: 0,
  lists: 1,
  format: 2,
  action: 3
};

/**
 * Sample a damped harmonic oscillator from 0 to 1 at normalized times.
 * Returns normalized progress values where the final value is exactly 1.
 */
export function sampleSpringCurve({
  stiffness = 380,
  damping = 30,
  mass = 1,
  durationMs = 380,
  samples = 24
} = {}) {
  const safeMass = Math.max(0.2, Number(mass) || 1);
  const safeK = Math.max(40, Number(stiffness) || 380);
  const safeC = Math.max(1, Number(damping) || 30);
  const safeSamples = Math.max(4, Math.min(48, Math.round(samples)));
  const totalSec = Math.max(0.1, (Number(durationMs) || 380) / 1000);

  const omega0 = Math.sqrt(safeK / safeMass);
  const zeta = safeC / (2 * Math.sqrt(safeK * safeMass));

  const out = [];
  for (let i = 0; i < safeSamples; i++) {
    const u = i / (safeSamples - 1);
    if (i === 0) {
      out.push(0);
      continue;
    }
    if (i === safeSamples - 1) {
      out.push(1);
      continue;
    }
    const t = u * totalSec;
    let value;
    if (zeta < 1) {
      const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
      const decay = Math.exp(-zeta * omega0 * t);
      value =
        1 -
        decay *
          (Math.cos(omegaD * t) +
            ((zeta * omega0) / omegaD) * Math.sin(omegaD * t));
    } else if (Math.abs(zeta - 1) < 1e-4) {
      const decay = Math.exp(-omega0 * t);
      value = 1 - decay * (1 + omega0 * t);
    } else {
      const root = Math.sqrt(zeta * zeta - 1);
      const r1 = -omega0 * (zeta - root);
      const r2 = -omega0 * (zeta + root);
      const c1 = r2 / (r2 - r1);
      const c2 = -r1 / (r2 - r1);
      value = 1 - (c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t));
    }
    out.push(Number(value.toFixed(4)));
  }
  return out;
}

/**
 * Format sampled spring values into a CSS linear(...) timing function string.
 */
export function buildLinearSpringEasing(opts = {}) {
  const values = sampleSpringCurve(opts);
  return `linear(${values.join(", ")})`;
}

// Precomputed spring presets tuned for glass capsule islands.
// Snappy subtle overshoot (~3-4%) for playful expansion, critically damped for calm settle.
export const SPRING_ISLAND_EXPAND = buildLinearSpringEasing({
  stiffness: 420,
  damping: 30,
  mass: 0.9,
  durationMs: 360,
  samples: 20
});

export const SPRING_ISLAND_SETTLE = buildLinearSpringEasing({
  stiffness: 480,
  damping: 42,
  mass: 0.9,
  durationMs: 280,
  samples: 18
});

export const SPRING_ISLAND_PRESS_RELEASE = buildLinearSpringEasing({
  stiffness: 520,
  damping: 26,
  mass: 0.85,
  durationMs: 320,
  samples: 20
});

/**
 * Scale capsule morph duration to the width delta so tiny Undo↔Done swaps stay crisp
 * and wide Primary↔Format blooms feel unhurried yet under the 380ms ceiling.
 */
export function computeIslandMorphDuration(fromWidth, toWidth, { expanding = true } = {}) {
  const delta = Math.abs((Number(toWidth) || 0) - (Number(fromWidth) || 0));
  if (delta < 8) return 180;
  const base = expanding ? 230 : 200;
  const scaled = base + Math.min(130, delta * 0.65);
  return Math.round(Math.max(190, Math.min(expanding ? 360 : 290, scaled)));
}

/**
 * Decide directional flow between dock modes so forward navigation slides left
 * and returning to primary slides right (consistent with user mental model).
 */
export function computeDockTransitionDirection(fromMode, toMode) {
  if (fromMode === toMode) return 0;
  if (toMode === "primary") return -1;
  if (fromMode === "primary") return 1;
  const a = DOCK_MODE_ORDER[fromMode] ?? 0;
  const b = DOCK_MODE_ORDER[toMode] ?? 0;
  return b >= a ? 1 : -1;
}

/**
 * Non-uniform shrinking stagger delay (ms) for up to maxItems visible controls.
 * Avoids metronomic uniform spacing and keeps the entire wave under ~72ms.
 */
export function computeWaveStaggerDelay(index, { maxItems = 6 } = {}) {
  const i = Math.max(0, Math.min(maxItems - 1, Math.floor(Number(index) || 0)));
  if (i === 0) return 0;
  // Geometric decay: 0, 24, 42, 55, 64, 70
  let sum = 0;
  let step = 24;
  for (let k = 0; k < i; k++) {
    sum += step;
    step *= 0.72;
  }
  return Math.round(sum);
}

/**
 * Soft rubber-band resistance for pulling down on an open bottom dock subbar.
 */
export function computeSubbarPull(rawDy, maxTravel = 42, resistance = 0.42) {
  const dy = Number(rawDy) || 0;
  if (dy >= 0) {
    return Math.min(maxTravel, (dy * resistance * maxTravel) / (maxTravel + dy * resistance * 0.55));
  }
  // Pulling upward resists even more strongly (rubber ceiling).
  const up = Math.abs(dy);
  return -Math.min(10, (up * 0.14 * 10) / (10 + up * 0.14));
}

export function shouldCloseSubbarOnPull({ dy = 0, velocity = 0 } = {}) {
  return dy >= 28 || (dy >= 14 && velocity >= 0.35);
}

/**
 * Scroll-reactive state machine for floating top & bottom islands.
 * Never tucks the bottom dock while locked (editing, reviewing, subbar open, or popover open).
 */
export function nextIslandScrollState({
  scrollTop = 0,
  lastScrollTop = 0,
  scrollHeight = 0,
  clientHeight = 0,
  locked = false,
  currentScrolled = false,
  currentTucked = false,
  accumulatedDelta = 0
} = {}) {
  const top = Math.max(0, Number(scrollTop) || 0);
  const prev = Math.max(0, Number(lastScrollTop) || 0);
  const maxScroll = Math.max(0, (Number(scrollHeight) || 0) - (Number(clientHeight) || 0));
  const delta = top - prev;

  const nextScrolled = top > 8;

  if (locked || maxScroll < 80) {
    return {
      scrolled: nextScrolled,
      tucked: false,
      accumulatedDelta: 0,
      lastScrollTop: top
    };
  }

  // Always show near top or bottom of the note.
  if (top <= 48 || top >= maxScroll - 40) {
    return {
      scrolled: nextScrolled,
      tucked: false,
      accumulatedDelta: 0,
      lastScrollTop: top
    };
  }

  // Ignore tiny micro-jitter deltas.
  if (Math.abs(delta) < 1.5) {
    return {
      scrolled: currentScrolled ? top > 4 : nextScrolled,
      tucked: currentTucked,
      accumulatedDelta,
      lastScrollTop: top
    };
  }

  // Reset accumulator on direction reversal.
  const sameDir =
    accumulatedDelta === 0 ||
    (delta > 0 && accumulatedDelta > 0) ||
    (delta < 0 && accumulatedDelta < 0);
  const nextAccum = sameDir ? accumulatedDelta + delta : delta;

  let nextTucked = currentTucked;
  if (nextAccum >= 52) {
    nextTucked = true;
  } else if (nextAccum <= -16) {
    nextTucked = false;
  }

  return {
    scrolled: nextScrolled,
    tucked: nextTucked,
    accumulatedDelta: Math.max(-120, Math.min(120, nextAccum)),
    lastScrollTop: top
  };
}

export const IDLE_HIDE_DELAY_MS = 3200;

/**
 * Pure policy deciding when top and bottom mobile islands may auto-hide while idle.
 * Only allows hiding in calm reading mode on mobile with no active editing, sheet, or task.
 */
export function canIdleHideIslands({
  isMobile = false,
  editing = false,
  reviewing = false,
  dockMode = "primary",
  sheetOpen = false,
  popoverOpen = false,
  aiTaskActive = false,
  notesScreen = false
} = {}) {
  if (!isMobile) return false;
  if (editing || reviewing || notesScreen) return false;
  if (sheetOpen || popoverOpen || aiTaskActive) return false;
  if (dockMode !== "primary") return false;
  return true;
}

export const SHEET_EASE_CLOSE = "cubic-bezier(0.22, 1, 0.36, 1)";

/**
 * Compute bounded, dock-anchored transform preview when dragging a floating bottom sheet.
 * Dragging downward compresses the sheet smoothly toward the bottom dock (top tracks the
 * finger 1:1 initially, bottom never dives into the viewport floor).
 */
export function computeSheetDragPreview({
  rawDy = 0,
  height = 360,
  minScale = 0.56
} = {}) {
  const safeHeight = Math.max(120, Number(height) || 360);
  const dy = Number(rawDy) || 0;

  if (dy <= 0) {
    // Upward over-drag: gentle rubber ceiling
    const up = Math.abs(dy);
    const ty = -Math.min(28, (up * 0.2 * 28) / (28 + up * 0.2));
    return {
      translateY: Number(ty.toFixed(2)),
      scale: 1,
      scaleX: 1,
      scaleY: 1,
      borderRadius: 26,
      backdropOpacity: 1,
      progress: 0
    };
  }

  // Downward drag: compress around center-bottom so the top edge follows the finger
  // while the bottom edge stays grounded near the dock instead of sinking off-screen.
  const linearMax = safeHeight * (1 - minScale);
  let effectiveDrop;
  if (dy <= linearMax * 0.72) {
    effectiveDrop = dy;
  } else {
    const excess = dy - linearMax * 0.72;
    const headroom = linearMax * 0.42;
    effectiveDrop = linearMax * 0.72 + (excess * headroom) / (headroom + excess * 0.75);
  }
  const scaleY = Math.max(minScale - 0.08, Math.min(1, 1 - effectiveDrop / safeHeight));
  const progress = Math.max(0, Math.min(1, dy / Math.max(140, safeHeight * 0.55)));
  const scaleX = Math.max(0.84, 1 - (1 - scaleY) * 0.26);
  // Tiny tactile settle toward the dock (max 6px, never sinking off the bottom edge).
  const translateY = Math.min(6, progress * 6);
  const borderRadius = Math.round(26 + progress * 10);
  const backdropOpacity = Number(Math.max(0.18, 1 - progress * 0.72).toFixed(3));

  return {
    translateY: Number(translateY.toFixed(2)),
    scale: Number(scaleY.toFixed(4)),
    scaleX: Number(scaleX.toFixed(4)),
    scaleY: Number(scaleY.toFixed(4)),
    borderRadius,
    backdropOpacity,
    progress: Number(progress.toFixed(3))
  };
}

/**
 * Scale island<->sheet morph duration by height delta while keeping open crisp (<380ms)
 * and close clearly visible yet snappy (250-320ms).
 */
export function computeSheetMorphDuration(fromRect, toRect, { expanding = true } = {}) {
  const fromH = Math.max(0, Number(fromRect?.height) || 0);
  const toH = Math.max(0, Number(toRect?.height) || 0);
  const fromW = Math.max(0, Number(fromRect?.width) || 0);
  const toW = Math.max(0, Number(toRect?.width) || 0);
  const delta = Math.hypot(toW - fromW, toH - fromH);
  const base = expanding ? 260 : 245;
  const scaled = base + Math.min(expanding ? 120 : 80, delta * 0.22);
  return Math.round(Math.max(expanding ? 250 : 240, Math.min(expanding ? 380 : 325, scaled)));
}

/**
 * Compute exact offset + size so a bottom-left anchored mobile dialog aligns pixel-for-pixel
 * over the bottom dock capsule (avoiding scale distortion of glass rims and child layout).
 */
export function computeSheetCapsuleFrame(capsuleRect, sheetRect) {
  const capW = Math.max(48, Number(capsuleRect?.width) || 296);
  const capH = Math.max(48, Number(capsuleRect?.height) || 58);
  const capLeft = Number(capsuleRect?.left) || 0;
  const capBottom = Number(capsuleRect?.bottom) || 0;
  const sheetLeft = Number(sheetRect?.left) || 0;
  const sheetBottom = Number(sheetRect?.bottom) || 0;

  return {
    width: Math.round(capW),
    height: Math.round(capH),
    dx: Math.round(capLeft - sheetLeft),
    dy: Math.round(capBottom - sheetBottom),
    borderRadius: Math.round(capH / 2)
  };
}


