import type { ToastLevel } from "../storage/keys.ts";

/**
 * Pure state helpers for the stacked mobile toast deck:
 * smart deduplication, accurate pause/resume remaining time, and stack layering.
 */

export const MAX_VISIBLE_TOASTS = 3;

export interface ToastDedupeInput {
  dedupeKey?: string;
  level?: ToastLevel | string;
  title?: string;
  message?: string;
}

export interface ToastDeckEntry {
  dedupeKey: string;
  closed?: boolean;
  updatedAt?: number;
  createdAt?: number;
}

export function normalizeDedupeKey({
  dedupeKey = "",
  level = "info",
  title = "",
  message = ""
}: ToastDedupeInput): string {
  if (dedupeKey && String(dedupeKey).trim()) {
    return String(dedupeKey).trim();
  }
  return `${level}::${String(title).trim().toLowerCase()}::${String(message).trim().toLowerCase()}`;
}

export function findDuplicateToastIndex(
  toasts: readonly ToastDeckEntry[],
  payload: ToastDedupeInput,
  now = Date.now(),
  windowMs = 6000
): number {
  const key = normalizeDedupeKey(payload);
  for (let i = toasts.length - 1; i >= 0; i--) {
    const t = toasts[i];
    if (!t || t.closed) continue;
    if (t.dedupeKey !== key) continue;
    if (payload.dedupeKey || now - (t.updatedAt || t.createdAt || 0) <= windowMs) {
      return i;
    }
  }
  return -1;
}

export function computeRemainingMs(
  remainingMs: number,
  startedAt: number,
  now = Date.now()
): number {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 0;
  if (!Number.isFinite(startedAt) || startedAt <= 0) return remainingMs;
  const elapsed = Math.max(0, now - startedAt);
  return Math.max(0, remainingMs - elapsed);
}

/**
 * Assigns visual deck positions from frontmost (0) to backmost (visible - 1).
 * Entries are ordered oldest -> newest in the array; newest renders on top (pos 0).
 */
export function computeStackPositions(count: number, maxVisible = MAX_VISIBLE_TOASTS): number[] {
  const positions = new Array<number>(count).fill(-1);
  let pos = 0;
  for (let i = count - 1; i >= 0 && pos < maxVisible; i--) {
    positions[i] = pos++;
  }
  return positions;
}

export function shouldDismissToastBySwipe({
  dx = 0,
  dy = 0,
  elapsedMs = 1,
  expanded = false
}: {
  dx?: number;
  dy?: number;
  elapsedMs?: number;
  expanded?: boolean;
}): { dismiss: boolean; axis: "x" | "y" | null; dir: -1 | 0 | 1 } {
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
