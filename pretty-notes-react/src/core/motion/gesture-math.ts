/**
 * Pure touch gesture math helpers (zero DOM dependencies).
 */

export function applyRubberBand(delta: number, maxStretch = 96, resistance = 0.22): number {
  if (!Number.isFinite(delta) || delta === 0) return 0;
  const sign = delta < 0 ? -1 : 1;
  const abs = Math.abs(delta);
  return sign * ((abs * maxStretch * resistance) / (maxStretch + abs * resistance));
}

export function classifySwipeAxis(dx: number, dy: number, threshold = 8): "x" | "y" | null {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (Math.hypot(dx, dy) < threshold) return null;
  if (absX >= absY * 1.15) return "x";
  if (absY >= absX * 1.15) return "y";
  return null;
}

export function isLeftEdgeStart(clientX: number, edgeWidth = 32): boolean {
  return Number.isFinite(clientX) && clientX >= 0 && clientX <= edgeWidth;
}

export function shouldCommitDrawerOpen({
  dx,
  width,
  velocity = 0
}: {
  dx: number;
  width: number;
  velocity?: number;
}): boolean {
  const safeWidth = Math.max(180, Number(width) || 300);
  return Math.max(0, Number(dx) || 0) / safeWidth >= 0.32 || velocity >= 0.25;
}

export function shouldCommitDrawerClose({
  dx,
  width,
  velocity = 0
}: {
  dx: number;
  width: number;
  velocity?: number;
}): boolean {
  const safeWidth = Math.max(180, Number(width) || 300);
  return Math.abs(Math.min(0, Number(dx) || 0)) >= safeWidth * 0.35 || velocity >= 0.25;
}

export function shouldDismissSheet({
  dy,
  height,
  velocity = 0
}: {
  dy: number;
  height: number;
  velocity?: number;
}): boolean {
  const safeHeight = Math.max(120, Number(height) || 320);
  const threshold = Math.min(120, safeHeight * 0.3);
  return Math.max(0, Number(dy) || 0) >= threshold || velocity >= 0.3;
}

export function computeSheetSettleDuration({
  currentDy = 0,
  height = 320,
  velocity = 0,
  shouldDismiss = false
}: {
  currentDy?: number;
  height?: number;
  velocity?: number;
  shouldDismiss?: boolean;
}): number {
  const safeHeight = Math.max(120, Number(height) || 320);
  const clampedDy = Math.max(0, Math.min(safeHeight, Number(currentDy) || 0));
  const remaining = shouldDismiss ? Math.max(0, safeHeight - clampedDy) : clampedDy;
  const ratio = Math.min(1, Math.max(0, remaining / safeHeight));
  const speedFactor = Math.max(0.6, Math.min(2.2, 1 + Math.max(0, Number(velocity) || 0) * 0.6));
  return Math.max(130, Math.min(260, Math.round((130 + ratio * 130) / speedFactor)));
}

export function computePinchScale({
  initialScale = 1,
  startDistance,
  currentDistance,
  minScale = 0.85,
  maxScale = 3.2
}: {
  initialScale?: number;
  startDistance: number;
  currentDistance: number;
  minScale?: number;
  maxScale?: number;
}): number {
  if (!Number.isFinite(startDistance) || startDistance <= 0 || !Number.isFinite(currentDistance)) {
    return initialScale;
  }
  const raw = initialScale * (currentDistance / startDistance);
  if (raw < 1) return Math.max(minScale, 1 - applyRubberBand(1 - raw, 0.35, 0.45));
  if (raw > maxScale) return maxScale + applyRubberBand(raw - maxScale, 0.5, 0.3);
  return raw;
}

export function clampRestScale(scale: number, min = 1, max = 3): number {
  if (!Number.isFinite(scale)) return min;
  return Math.min(max, Math.max(min, scale));
}

export function clampPanOffset({
  x = 0,
  y = 0,
  scale = 1,
  width = 300,
  height = 200
}: {
  x?: number;
  y?: number;
  scale?: number;
  width?: number;
  height?: number;
}): { x: number; y: number } {
  if (scale <= 1.01) return { x: 0, y: 0 };
  const maxX = Math.max(0, ((scale - 1) * width) / 2);
  const maxY = Math.max(0, ((scale - 1) * height) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, x)),
    y: Math.min(maxY, Math.max(-maxY, y))
  };
}

export function computeFontPinchSize({
  startSize = 16,
  startDistance,
  currentDistance,
  min = 13,
  max = 24
}: {
  startSize?: number;
  startDistance: number;
  currentDistance: number;
  min?: number;
  max?: number;
}): number {
  if (!Number.isFinite(startDistance) || startDistance <= 0 || !Number.isFinite(currentDistance)) {
    return Math.min(max, Math.max(min, startSize));
  }
  return Math.round(Math.min(max, Math.max(min, startSize * (currentDistance / startDistance))));
}
