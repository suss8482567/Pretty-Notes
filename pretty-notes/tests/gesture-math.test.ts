import test from "node:test";
import assert from "node:assert/strict";
import {
  applyRubberBand,
  clampPanOffset,
  clampRestScale,
  classifySwipeAxis,
  computeFontPinchSize,
  computePinchScale,
  computeSheetSettleDuration,
  isLeftEdgeStart,
  shouldCommitDrawerClose,
  shouldCommitDrawerOpen,
  shouldDismissSheet
} from "../js/gesture-math.js";

test("applyRubberBand damps deltas symmetrically and stays bounded", () => {
  assert.equal(applyRubberBand(0), 0);
  const posSmall = applyRubberBand(40, 96, 0.25);
  const posLarge = applyRubberBand(400, 96, 0.25);
  assert.ok(posSmall > 0 && posSmall < posLarge);
  assert.ok(posLarge < 96);

  const neg = applyRubberBand(-120, 96, 0.25);
  assert.ok(neg < 0 && Math.abs(neg) < 96);
});

test("classifySwipeAxis locks x/y only past threshold with clear directional dominance", () => {
  assert.equal(classifySwipeAxis(4, 3, 8), null);
  assert.equal(classifySwipeAxis(12, 11, 8), null);
  assert.equal(classifySwipeAxis(18, 5, 8), "x");
  assert.equal(classifySwipeAxis(-16, 4, 8), "x");
  assert.equal(classifySwipeAxis(4, 18, 8), "y");
  assert.equal(classifySwipeAxis(-3, -20, 8), "y");
});

test("isLeftEdgeStart checks inclusive bounds within edgeWidth", () => {
  assert.equal(isLeftEdgeStart(0, 32), true);
  assert.equal(isLeftEdgeStart(28, 32), true);
  assert.equal(isLeftEdgeStart(32, 32), true);
  assert.equal(isLeftEdgeStart(33, 32), false);
  assert.equal(isLeftEdgeStart(-4, 32), false);
  assert.equal(isLeftEdgeStart(Number.NaN, 32), false);
});

test("shouldCommitDrawerOpen and shouldCommitDrawerClose evaluate threshold and flick velocity", () => {
  assert.equal(shouldCommitDrawerOpen({ dx: 60, width: 300, velocity: 0.05 }), false);
  assert.equal(shouldCommitDrawerOpen({ dx: 110, width: 300, velocity: 0.05 }), true);
  assert.equal(shouldCommitDrawerOpen({ dx: 40, width: 300, velocity: 0.3 }), true);

  assert.equal(shouldCommitDrawerClose({ dx: -60, width: 300, velocity: 0.05 }), false);
  assert.equal(shouldCommitDrawerClose({ dx: -120, width: 300, velocity: 0.05 }), true);
  assert.equal(shouldCommitDrawerClose({ dx: -30, width: 300, velocity: 0.35 }), true);
});

test("shouldDismissSheet and computeSheetSettleDuration scale cleanly", () => {
  assert.equal(shouldDismissSheet({ dy: 40, height: 360, velocity: 0.1 }), false);
  assert.equal(shouldDismissSheet({ dy: 120, height: 360, velocity: 0.05 }), true);
  assert.equal(shouldDismissSheet({ dy: 24, height: 360, velocity: 0.4 }), true);

  const slowFull = computeSheetSettleDuration({ currentDy: 0, height: 360, velocity: 0, shouldDismiss: true });
  const fastFlick = computeSheetSettleDuration({ currentDy: 150, height: 360, velocity: 1.5, shouldDismiss: true });
  assert.equal(slowFull, 260);
  assert.ok(fastFlick >= 130 && fastFlick < slowFull);
});

test("computePinchScale, clampRestScale, and clampPanOffset keep diagram zoom bounded", () => {
  assert.equal(computePinchScale({ initialScale: 1, startDistance: 100, currentDistance: 180 }), 1.8);

  const underMin = computePinchScale({ initialScale: 1, startDistance: 200, currentDistance: 40, minScale: 0.85 });
  assert.ok(underMin >= 0.85 && underMin < 1);

  const overMax = computePinchScale({ initialScale: 2, startDistance: 100, currentDistance: 300, maxScale: 3.2 });
  assert.ok(overMax > 3.2 && overMax < 3.7);

  assert.equal(clampRestScale(0.9, 1, 3), 1);
  assert.equal(clampRestScale(3.5, 1, 3), 3);
  assert.equal(clampRestScale(2.1, 1, 3), 2.1);

  assert.deepEqual(clampPanOffset({ x: 80, y: -80, scale: 1, width: 300, height: 200 }), { x: 0, y: 0 });
  assert.deepEqual(clampPanOffset({ x: 500, y: -500, scale: 2, width: 300, height: 200 }), { x: 150, y: -100 });
});

test("computeFontPinchSize clamps and rounds font sizes between 13 and 24px", () => {
  assert.equal(computeFontPinchSize({ startSize: 16, startDistance: 100, currentDistance: 125 }), 20);
  assert.equal(computeFontPinchSize({ startSize: 16, startDistance: 100, currentDistance: 300 }), 24);
  assert.equal(computeFontPinchSize({ startSize: 16, startDistance: 200, currentDistance: 50 }), 13);
});
