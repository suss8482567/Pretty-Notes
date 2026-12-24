export function applyRubberBand(delta, maxStretch = 96, resistance = 0.22) {
  if (!Number.isFinite(delta) || delta === 0) return 0;
  const sign = delta < 0 ? -1 : 1;
  const abs = Math.abs(delta);
  const damped = (abs * maxStretch * resistance) / (maxStretch + abs * resistance);
  return sign * damped;
}

export function classifySwipeAxis(dx, dy, threshold = 8) {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (Math.hypot(dx, dy) < threshold) return null;
  if (absX >= absY * 1.15) return "x";
  if (absY >= absX * 1.15) return "y";
  return null;
}

export function isLeftEdgeStart(clientX, edgeWidth = 32) {
  return Number.isFinite(clientX) && clientX >= 0 && clientX <= edgeWidth;
}

export function shouldCommitDrawerOpen({ dx, width, velocity = 0 }) {
  const safeWidth = Math.max(180, Number(width) || 300);
  const progress = Math.max(0, Number(dx) || 0) / safeWidth;
  return progress >= 0.32 || velocity >= 0.25;
}

export function shouldCommitDrawerClose({ dx, width, velocity = 0 }) {
  const safeWidth = Math.max(180, Number(width) || 300);
  const closedDist = Math.abs(Math.min(0, Number(dx) || 0));
  return closedDist >= safeWidth * 0.35 || velocity >= 0.25;
}

export function shouldDismissSheet({ dy, height, velocity = 0 }) {
  const safeHeight = Math.max(120, Number(height) || 320);
  const downDist = Math.max(0, Number(dy) || 0);
  const threshold = Math.min(120, safeHeight * 0.3);
  return downDist >= threshold || velocity >= 0.3;
}

export function computeSheetSettleDuration({
  currentDy = 0,
  height = 320,
  velocity = 0,
  shouldDismiss = false
}) {
  const safeHeight = Math.max(120, Number(height) || 320);
  const clampedDy = Math.max(0, Math.min(safeHeight, Number(currentDy) || 0));
  const remaining = shouldDismiss ? Math.max(0, safeHeight - clampedDy) : clampedDy;
  const ratio = Math.min(1, Math.max(0, remaining / safeHeight));
  const safeVelocity = Math.max(0, Number(velocity) || 0);
  const speedFactor = Math.max(0.6, Math.min(2.2, 1 + safeVelocity * 0.6));
  const raw = Math.round((130 + ratio * 130) / speedFactor);
  return Math.max(130, Math.min(260, raw));
}

export function computePinchScale({
  initialScale = 1,
  startDistance,
  currentDistance,
  minScale = 0.85,
  maxScale = 3.2
}) {
  if (!Number.isFinite(startDistance) || startDistance <= 0 || !Number.isFinite(currentDistance)) {
    return initialScale;
  }
  const raw = initialScale * (currentDistance / startDistance);
  if (raw < 1) {
    const over = 1 - raw;
    return Math.max(minScale, 1 - applyRubberBand(over, 0.35, 0.45));
  }
  if (raw > maxScale) {
    const over = raw - maxScale;
    return maxScale + applyRubberBand(over, 0.5, 0.3);
  }
  return raw;
}

export function clampRestScale(scale, min = 1, max = 3) {
  if (!Number.isFinite(scale)) return min;
  return Math.min(max, Math.max(min, scale));
}

export function clampPanOffset({ x = 0, y = 0, scale = 1, width = 300, height = 200 }) {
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
}) {
  if (!Number.isFinite(startDistance) || startDistance <= 0 || !Number.isFinite(currentDistance)) {
    return Math.min(max, Math.max(min, startSize));
  }
  const raw = startSize * (currentDistance / startDistance);
  return Math.round(Math.min(max, Math.max(min, raw)));
}
