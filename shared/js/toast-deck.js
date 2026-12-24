/**
 * Pure state helpers for the stacked mobile toast deck:
 * smart deduplication, accurate pause/resume remaining time, and stack layering.
 */

export const MAX_VISIBLE_TOASTS = 3;

export function normalizeDedupeKey({ dedupeKey = "", level = "info", title = "", message = "" }) {
  if (dedupeKey && String(dedupeKey).trim()) {
    return String(dedupeKey).trim();
  }
  return `${level}::${String(title).trim().toLowerCase()}::${String(message).trim().toLowerCase()}`;
}

export function findDuplicateToastIndex(toasts, payload, now = Date.now(), windowMs = 6000) {
  const key = normalizeDedupeKey(payload);
  for (let i = toasts.length - 1; i >= 0; i--) {
    const t = toasts[i];
    if (!t || t.closed) continue;
    if (t.dedupeKey !== key) continue;
    if (payload.dedupeKey || (now - (t.updatedAt || t.createdAt || 0) <= windowMs)) {
      return i;
    }
  }
  return -1;
}

export function computeRemainingMs(remainingMs, startedAt, now = Date.now()) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 0;
  if (!Number.isFinite(startedAt) || startedAt <= 0) return remainingMs;
  const elapsed = Math.max(0, now - startedAt);
  return Math.max(0, remainingMs - elapsed);
}

/**
 * Assigns visual deck positions from frontmost (0) to backmost (visible - 1).
 * Entries are ordered oldest -> newest in the array; newest renders on top (pos 0).
 */
export function computeStackPositions(count, maxVisible = MAX_VISIBLE_TOASTS) {
  const positions = new Array(count).fill(-1);
  let pos = 0;
  for (let i = count - 1; i >= 0 && pos < maxVisible; i--) {
    positions[i] = pos++;
  }
  return positions;
}

export function shouldDismissToastBySwipe({ dx = 0, dy = 0, elapsedMs = 1, expanded = false }) {
  const safeElapsed = Math.max(1, elapsedMs);
  const vx = Math.abs(dx) / safeElapsed;
  const vy = dy / safeElapsed;
  if (Math.abs(dx) >= 84 || vx > 0.28) {
    return { dismiss: true, axis: "x", dir: dx < 0 ? -1 : 1 };
  }
  if (!expanded && (dy >= 48 || vy > 0.26)) {
    return { dismiss: true, axis: "y", dir: 1 };
  }
  return { dismiss: false, axis: null, dir: 0 };
}
