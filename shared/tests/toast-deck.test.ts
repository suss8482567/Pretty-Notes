import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_VISIBLE_TOASTS,
  computeRemainingMs,
  computeStackPositions,
  findDuplicateToastIndex,
  normalizeDedupeKey,
  shouldDismissToastBySwipe
} from "../js/toast-deck.js";

test("normalizeDedupeKey prefers explicit key and otherwise normalizes level/title/message", () => {
  assert.equal(
    normalizeDedupeKey({ dedupeKey: "  sync-err  ", level: "info", title: "A", message: "B" }),
    "sync-err"
  );
  assert.equal(
    normalizeDedupeKey({ level: "warn", title: "  Saved ", message: "Local ONLY " }),
    "warn::saved::local only"
  );
});

test("findDuplicateToastIndex matches explicit keys and recent identical messages while ignoring closed toasts", () => {
  const now = 10_000;
  const toasts = [
    { dedupeKey: "ai-run", closed: true, updatedAt: now },
    { dedupeKey: "ai-run", closed: false, updatedAt: now - 20_000 },
    { dedupeKey: "info::saved::done", closed: false, updatedAt: now - 2_000 },
    { dedupeKey: "info::old::msg", closed: false, updatedAt: now - 9_000 }
  ];

  assert.equal(findDuplicateToastIndex(toasts, { dedupeKey: "ai-run" }, now), 1);
  assert.equal(findDuplicateToastIndex(toasts, { level: "info", title: "Saved", message: "Done" }, now), 2);
  assert.equal(findDuplicateToastIndex(toasts, { level: "info", title: "Old", message: "Msg" }, now), -1);
});

test("computeRemainingMs accurately pauses remaining time without going negative", () => {
  assert.equal(computeRemainingMs(4000, 1000, 2250), 2750);
  assert.equal(computeRemainingMs(1000, 1000, 5000), 0);
  assert.equal(computeRemainingMs(3000, 0, 5000), 3000);
  assert.equal(computeRemainingMs(0, 1000, 1200), 0);
});

test("computeStackPositions layers newest on top (0) and caps visible cards", () => {
  assert.equal(MAX_VISIBLE_TOASTS, 3);
  assert.deepEqual(computeStackPositions(0), []);
  assert.deepEqual(computeStackPositions(1), [0]);
  assert.deepEqual(computeStackPositions(2), [1, 0]);
  assert.deepEqual(computeStackPositions(3), [2, 1, 0]);
  assert.deepEqual(computeStackPositions(5), [-1, -1, 2, 1, 0]);
});

test("shouldDismissToastBySwipe handles horizontal flick, collapsed downward flick, and expanded scroll safety", () => {
  assert.deepEqual(shouldDismissToastBySwipe({ dx: 92, dy: 4, elapsedMs: 400 }), {
    dismiss: true,
    axis: "x",
    dir: 1
  });
  assert.deepEqual(shouldDismissToastBySwipe({ dx: -50, dy: 0, elapsedMs: 100 }), {
    dismiss: true,
    axis: "x",
    dir: -1
  });
  assert.deepEqual(shouldDismissToastBySwipe({ dx: 4, dy: 56, elapsedMs: 300, expanded: false }), {
    dismiss: true,
    axis: "y",
    dir: 1
  });
  assert.deepEqual(shouldDismissToastBySwipe({ dx: 4, dy: 56, elapsedMs: 300, expanded: true }), {
    dismiss: false,
    axis: null,
    dir: 0
  });
  assert.deepEqual(shouldDismissToastBySwipe({ dx: 12, dy: 10, elapsedMs: 400, expanded: false }), {
    dismiss: false,
    axis: null,
    dir: 0
  });
});
