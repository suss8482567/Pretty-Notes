import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLinearSpringEasing,
  canIdleHideIslands,
  computeDockTransitionDirection,
  computeIslandMorphDuration,
  computeSheetCapsuleFrame,
  computeSheetDragPreview,
  computeSheetMorphDuration,
  computeSubbarPull,
  computeWaveStaggerDelay,
  IDLE_HIDE_DELAY_MS,
  nextIslandScrollState,
  sampleSpringCurve,
  shouldCloseSubbarOnPull,
  SPRING_ISLAND_EXPAND,
  SPRING_ISLAND_SETTLE
} from "../js/island-motion-math.js";

test("sampleSpringCurve starts at 0, ends at 1, and produces overshoot when underdamped", () => {
  const under = sampleSpringCurve({ stiffness: 420, damping: 24, mass: 0.9, durationMs: 360, samples: 20 });
  assert.equal(under.length, 20);
  assert.equal(under[0], 0);
  assert.equal(under[under.length - 1], 1);
  assert.ok(Math.max(...under) > 1.01, "expected slight overshoot on underdamped spring");

  const crit = sampleSpringCurve({ stiffness: 480, damping: 48, mass: 1, durationMs: 300, samples: 16 });
  assert.equal(crit[0], 0);
  assert.equal(crit[crit.length - 1], 1);
  assert.ok(Math.max(...crit) <= 1.001, "critically damped spring should not overshoot significantly");
});

test("buildLinearSpringEasing emits valid CSS linear() syntax", () => {
  const expr = buildLinearSpringEasing({ samples: 12 });
  assert.ok(expr.startsWith("linear(0, "));
  assert.ok(expr.endsWith(", 1)"));
  assert.ok(SPRING_ISLAND_EXPAND.startsWith("linear("));
  assert.ok(SPRING_ISLAND_SETTLE.startsWith("linear("));
});

test("computeIslandMorphDuration scales with width delta and clamps to responsive budgets", () => {
  assert.equal(computeIslandMorphDuration(300, 304), 180);
  const expandSmall = computeIslandMorphDuration(304, 344, { expanding: true });
  const expandLarge = computeIslandMorphDuration(200, 390, { expanding: true });
  assert.ok(expandLarge > expandSmall);
  assert.ok(expandLarge <= 360);

  const shrinkLarge = computeIslandMorphDuration(390, 200, { expanding: false });
  assert.ok(shrinkLarge <= 290);
  assert.ok(shrinkLarge < expandLarge);
});

test("computeDockTransitionDirection enforces forward/back spatial consistency", () => {
  assert.equal(computeDockTransitionDirection("primary", "primary"), 0);
  assert.equal(computeDockTransitionDirection("primary", "lists"), 1);
  assert.equal(computeDockTransitionDirection("primary", "format"), 1);
  assert.equal(computeDockTransitionDirection("lists", "format"), 1);
  assert.equal(computeDockTransitionDirection("format", "lists"), -1);
  assert.equal(computeDockTransitionDirection("lists", "primary"), -1);
  assert.equal(computeDockTransitionDirection("format", "primary"), -1);
});

test("computeWaveStaggerDelay produces shrinking non-uniform delays under 80ms", () => {
  const delays = [0, 1, 2, 3, 4, 5].map(i => computeWaveStaggerDelay(i, { maxItems: 6 }));
  assert.equal(delays[0], 0);
  for (let i = 1; i < delays.length; i++) {
    assert.ok(delays[i] > delays[i - 1], "delays should strictly increase");
  }
  const gap1 = delays[1] - delays[0];
  const gap4 = delays[4] - delays[3];
  assert.ok(gap4 < gap1, "gaps should shrink non-uniformly");
  assert.ok(delays[delays.length - 1] <= 80, "wave stagger should finish under 80ms");
});

test("computeSubbarPull applies soft rubber-band resistance and closes on threshold or flick", () => {
  const mild = computeSubbarPull(20);
  const strong = computeSubbarPull(200);
  assert.ok(mild > 0 && mild < 20);
  assert.ok(strong > mild && strong <= 42);

  const upward = computeSubbarPull(-100);
  assert.ok(upward < 0 && upward >= -10);

  assert.equal(shouldCloseSubbarOnPull({ dy: 10, velocity: 0.1 }), false);
  assert.equal(shouldCloseSubbarOnPull({ dy: 30, velocity: 0 }), true);
  assert.equal(shouldCloseSubbarOnPull({ dy: 16, velocity: 0.45 }), true);
});

test("nextIslandScrollState handles scroll elevation, tuck hysteresis, and locks", () => {
  const base = {
    scrollHeight: 1200,
    clientHeight: 600,
    locked: false,
    currentScrolled: false,
    currentTucked: false,
    accumulatedDelta: 0
  };

  // Near top stays revealed and unscrolled
  const atTop = nextIslandScrollState({ ...base, scrollTop: 4, lastScrollTop: 0 });
  assert.equal(atTop.scrolled, false);
  assert.equal(atTop.tucked, false);

  // Sustained scroll down tucks
  const down1 = nextIslandScrollState({ ...base, scrollTop: 110, lastScrollTop: 60 });
  assert.equal(down1.scrolled, true);
  assert.equal(down1.tucked, false);
  const down2 = nextIslandScrollState({
    ...base,
    scrollTop: 150,
    lastScrollTop: 110,
    accumulatedDelta: down1.accumulatedDelta,
    currentScrolled: true
  });
  assert.equal(down2.tucked, true);

  // Slight scroll up reveals immediately
  const up = nextIslandScrollState({
    ...base,
    scrollTop: 128,
    lastScrollTop: 150,
    accumulatedDelta: down2.accumulatedDelta,
    currentScrolled: true,
    currentTucked: true
  });
  assert.equal(up.tucked, false);

  // Locked (editing / subbar / review) never tucks
  const locked = nextIslandScrollState({
    ...base,
    locked: true,
    scrollTop: 320,
    lastScrollTop: 120,
    currentTucked: true
  });
  assert.equal(locked.tucked, false);
});

test("canIdleHideIslands only allows idle hiding in calm mobile reading mode", () => {
  assert.ok(IDLE_HIDE_DELAY_MS >= 2500 && IDLE_HIDE_DELAY_MS <= 5000);
  const reading = {
    isMobile: true,
    editing: false,
    reviewing: false,
    dockMode: "primary",
    sheetOpen: false,
    popoverOpen: false,
    aiTaskActive: false,
    notesScreen: false
  };
  assert.equal(canIdleHideIslands(reading), true);
  assert.equal(canIdleHideIslands({ ...reading, isMobile: false }), false);
  assert.equal(canIdleHideIslands({ ...reading, editing: true }), false);
  assert.equal(canIdleHideIslands({ ...reading, reviewing: true }), false);
  assert.equal(canIdleHideIslands({ ...reading, dockMode: "lists" }), false);
  assert.equal(canIdleHideIslands({ ...reading, sheetOpen: true }), false);
  assert.equal(canIdleHideIslands({ ...reading, popoverOpen: true }), false);
  assert.equal(canIdleHideIslands({ ...reading, aiTaskActive: true }), false);
  assert.equal(canIdleHideIslands({ ...reading, notesScreen: true }), false);
});

test("computeSheetMorphDuration scales with size delta and keeps close snappier than open", () => {
  const cap = { width: 296, height: 58 };
  const smallSheet = { width: 366, height: 320 };
  const tallSheet = { width: 366, height: 680 };

  const openSmall = computeSheetMorphDuration(cap, smallSheet, { expanding: true });
  const openTall = computeSheetMorphDuration(cap, tallSheet, { expanding: true });
  const closeTall = computeSheetMorphDuration(tallSheet, cap, { expanding: false });

  assert.ok(openSmall >= 250 && openSmall <= 380);
  assert.ok(openTall >= openSmall);
  assert.ok(closeTall >= 240 && closeTall <= 325);
  assert.ok(closeTall < openTall);
});

test("computeSheetCapsuleFrame maps a centered dock capsule onto a bottom-left anchored sheet", () => {
  const cap = { width: 296, height: 58, left: 47, bottom: 832 };
  const sheet = { width: 366, height: 420, left: 12, bottom: 832 };
  const frame = computeSheetCapsuleFrame(cap, sheet);
  assert.deepEqual(frame, {
    width: 296,
    height: 58,
    dx: 35,
    dy: 0,
    borderRadius: 29
  });
});

test("computeSheetDragPreview grounds downward drags near the dock and softens upward over-drag", () => {
  const up = computeSheetDragPreview({ rawDy: -120, height: 400 });
  assert.ok(up.translateY < 0 && up.translateY >= -28);
  assert.equal(up.scaleY, 1);
  assert.equal(up.backdropOpacity, 1);

  const mid = computeSheetDragPreview({ rawDy: 80, height: 400 });
  assert.ok(mid.translateY >= 0 && mid.translateY <= 6, "sheet should never sink far into the floor");
  assert.ok(mid.scaleY < 1 && mid.scaleY >= 0.75, "top edge should track downward compression");
  assert.ok(mid.borderRadius > 26);
  assert.ok(mid.backdropOpacity < 1 && mid.backdropOpacity > 0.18);

  const deep = computeSheetDragPreview({ rawDy: 600, height: 400 });
  assert.ok(deep.translateY <= 6, "extreme drag must stay clamped above the viewport floor");
  assert.ok(deep.scaleY >= 0.48 && deep.scaleY < mid.scaleY, "deep drag should compress with resistance");
  assert.ok(deep.backdropOpacity >= 0.18 && deep.backdropOpacity < mid.backdropOpacity);
});


