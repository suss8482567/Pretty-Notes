/**
 * Pure physics and timing helpers for Pretty notes React islands and sheets.
 * Zero DOM dependencies.
 */

export const ISLAND_EASE_FALLBACK = "cubic-bezier(0.23, 1, 0.32, 1)";
export const ISLAND_EASE_EXIT = "cubic-bezier(0.32, 0.72, 0, 1)";
export const SHEET_EASE_CLOSE = "cubic-bezier(0.22, 1, 0.36, 1)";
export const IDLE_HIDE_DELAY_MS = 3200;

const DOCK_MODE_ORDER: Record<string, number> = {
  primary: 0,
  lists: 1,
  format: 2,
  action: 3
};

export interface SpringCurveOptions {
  stiffness?: number;
  damping?: number;
  mass?: number;
  durationMs?: number;
  samples?: number;
}

export function sampleSpringCurve({
  stiffness = 380,
  damping = 30,
  mass = 1,
  durationMs = 380,
  samples = 24
}: SpringCurveOptions = {}): number[] {
  const safeMass = Math.max(0.2, Number(mass) || 1);
  const safeK = Math.max(40, Number(stiffness) || 380);
  const safeC = Math.max(1, Number(damping) || 30);
  const safeSamples = Math.max(4, Math.min(48, Math.round(samples)));
  const totalSec = Math.max(0.1, (Number(durationMs) || 380) / 1000);

  const omega0 = Math.sqrt(safeK / safeMass);
  const zeta = safeC / (2 * Math.sqrt(safeK * safeMass));

  const out: number[] = [];
  for (let i = 0; i < safeSamples; i++) {
    if (i === 0) {
      out.push(0);
      continue;
    }
    if (i === safeSamples - 1) {
      out.push(1);
      continue;
    }
    const t = (i / (safeSamples - 1)) * totalSec;
    let value: number;
    if (zeta < 1) {
      const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
      const decay = Math.exp(-zeta * omega0 * t);
      value =
        1 - decay * (Math.cos(omegaD * t) + ((zeta * omega0) / omegaD) * Math.sin(omegaD * t));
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

export function buildLinearSpringEasing(opts: SpringCurveOptions = {}): string {
  return `linear(${sampleSpringCurve(opts).join(", ")})`;
}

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

export function computeIslandMorphDuration(
  fromWidth: number,
  toWidth: number,
  { expanding = true }: { expanding?: boolean } = {}
): number {
  const delta = Math.abs((Number(toWidth) || 0) - (Number(fromWidth) || 0));
  if (delta < 8) return 180;
  const scaled = (expanding ? 230 : 200) + Math.min(130, delta * 0.65);
  return Math.round(Math.max(190, Math.min(expanding ? 360 : 290, scaled)));
}

export function computeDockTransitionDirection(fromMode: string, toMode: string): -1 | 0 | 1 {
  if (fromMode === toMode) return 0;
  if (toMode === "primary") return -1;
  if (fromMode === "primary") return 1;
  return (DOCK_MODE_ORDER[toMode] ?? 0) >= (DOCK_MODE_ORDER[fromMode] ?? 0) ? 1 : -1;
}

export function computeWaveStaggerDelay(
  index: number,
  { maxItems = 6 }: { maxItems?: number } = {}
): number {
  const i = Math.max(0, Math.min(maxItems - 1, Math.floor(Number(index) || 0)));
  if (i === 0) return 0;
  let sum = 0;
  let step = 24;
  for (let k = 0; k < i; k++) {
    sum += step;
    step *= 0.72;
  }
  return Math.round(sum);
}

export function computeSubbarPull(rawDy: number, maxTravel = 42, resistance = 0.42): number {
  const dy = Number(rawDy) || 0;
  if (dy >= 0) {
    return Math.min(maxTravel, (dy * resistance * maxTravel) / (maxTravel + dy * resistance * 0.55));
  }
  const up = Math.abs(dy);
  return -Math.min(10, (up * 0.14 * 10) / (10 + up * 0.14));
}

export function shouldCloseSubbarOnPull({ dy = 0, velocity = 0 } = {}): boolean {
  return dy >= 28 || (dy >= 14 && velocity >= 0.35);
}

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

  if (locked || maxScroll < 80 || top <= 48 || top >= maxScroll - 40) {
    return { scrolled: nextScrolled, tucked: false, accumulatedDelta: 0, lastScrollTop: top };
  }
  if (Math.abs(delta) < 1.5) {
    return {
      scrolled: currentScrolled ? top > 4 : nextScrolled,
      tucked: currentTucked,
      accumulatedDelta,
      lastScrollTop: top
    };
  }

  const sameDir =
    accumulatedDelta === 0 ||
    (delta > 0 && accumulatedDelta > 0) ||
    (delta < 0 && accumulatedDelta < 0);
  const nextAccum = sameDir ? accumulatedDelta + delta : delta;
  let nextTucked = currentTucked;
  if (nextAccum >= 52) nextTucked = true;
  else if (nextAccum <= -16) nextTucked = false;

  return {
    scrolled: nextScrolled,
    tucked: nextTucked,
    accumulatedDelta: Math.max(-120, Math.min(120, nextAccum)),
    lastScrollTop: top
  };
}

export function canIdleHideIslands({
  isMobile = false,
  editing = false,
  reviewing = false,
  dockMode = "primary",
  sheetOpen = false,
  popoverOpen = false,
  aiTaskActive = false,
  notesScreen = false
} = {}): boolean {
  if (!isMobile || editing || reviewing || notesScreen) return false;
  if (sheetOpen || popoverOpen || aiTaskActive || dockMode !== "primary") return false;
  return true;
}

export function computeSheetDragPreview({
  rawDy = 0,
  height = 360,
  minScale = 0.56
} = {}) {
  const safeHeight = Math.max(120, Number(height) || 360);
  const dy = Number(rawDy) || 0;
  if (dy <= 0) {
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
  const linearMax = safeHeight * (1 - minScale);
  const effectiveDrop =
    dy <= linearMax * 0.72
      ? dy
      : linearMax * 0.72 +
        ((dy - linearMax * 0.72) * (linearMax * 0.42)) /
          (linearMax * 0.42 + (dy - linearMax * 0.72) * 0.75);
  const scaleY = Math.max(minScale - 0.08, Math.min(1, 1 - effectiveDrop / safeHeight));
  const progress = Math.max(0, Math.min(1, dy / Math.max(140, safeHeight * 0.55)));
  const scaleX = Math.max(0.84, 1 - (1 - scaleY) * 0.26);
  return {
    translateY: Number(Math.min(6, progress * 6).toFixed(2)),
    scale: Number(scaleY.toFixed(4)),
    scaleX: Number(scaleX.toFixed(4)),
    scaleY: Number(scaleY.toFixed(4)),
    borderRadius: Math.round(26 + progress * 10),
    backdropOpacity: Number(Math.max(0.18, 1 - progress * 0.72).toFixed(3)),
    progress: Number(progress.toFixed(3))
  };
}

export function computeSheetMorphDuration(
  fromRect?: { width?: number; height?: number } | null,
  toRect?: { width?: number; height?: number } | null,
  { expanding = true }: { expanding?: boolean } = {}
): number {
  const delta = Math.hypot(
    Math.max(0, Number(toRect?.width) || 0) - Math.max(0, Number(fromRect?.width) || 0),
    Math.max(0, Number(toRect?.height) || 0) - Math.max(0, Number(fromRect?.height) || 0)
  );
  const scaled = (expanding ? 260 : 245) + Math.min(expanding ? 120 : 80, delta * 0.22);
  return Math.round(Math.max(expanding ? 250 : 240, Math.min(expanding ? 380 : 325, scaled)));
}

export function computeSheetCapsuleFrame(
  capsuleRect?: { width?: number; height?: number; left?: number; bottom?: number } | null,
  sheetRect?: { left?: number; bottom?: number } | null
) {
  const capW = Math.max(48, Number(capsuleRect?.width) || 296);
  const capH = Math.max(48, Number(capsuleRect?.height) || 58);
  return {
    width: Math.round(capW),
    height: Math.round(capH),
    dx: Math.round((Number(capsuleRect?.left) || 0) - (Number(sheetRect?.left) || 0)),
    dy: Math.round((Number(capsuleRect?.bottom) || 0) - (Number(sheetRect?.bottom) || 0)),
    borderRadius: Math.round(capH / 2)
  };
}
