import test from "node:test";
import assert from "node:assert/strict";
import {
  animateCheckboxPulse,
  animateHeightDelta,
  animateNoteSwitch,
  animateRowEnter,
  computeDrawerSettleDuration,
  EASE_DRAWER,
  EASE_IN_OUT,
  EASE_OUT,
  runViewTransition,
  settleDrawerGesture,
  settleSheetGesture,
  shouldUseReducedMotion
} from "../js/motion.js";

function createMockElement(height = 100) {
  const calls: Array<{ keyframes: unknown; options: Record<string, unknown> }> = [];
  const running: Array<{ id: string; cancelled: boolean; cancel: () => void }> = [];
  const el = {
    style: { overflow: "" },
    getBoundingClientRect() {
      return { height };
    },
    getAnimations() {
      return running;
    },
    animate(keyframes: unknown, options: Record<string, unknown>) {
      calls.push({ keyframes, options });
      let resolveFinished!: () => void;
      const finished = new Promise<void>(resolve => {
        resolveFinished = resolve;
      });
      const anim = {
        id: String(options.id || ""),
        cancelled: false,
        onfinish: null as null | (() => void),
        oncancel: null as null | (() => void),
        finished,
        cancel() {
          anim.cancelled = true;
          anim.oncancel?.();
        },
        complete() {
          anim.onfinish?.();
          resolveFinished();
        }
      };
      running.push(anim);
      return anim;
    }
  };
  return { el, calls, running };
}

test("shouldUseReducedMotion honors data-motion=reduced and prefers-reduced-motion", () => {
  assert.equal(shouldUseReducedMotion({ documentElement: { dataset: { motion: "reduced" } } } as never, {} as never), true);
  assert.equal(
    shouldUseReducedMotion(
      { documentElement: { dataset: {} } } as never,
      { matchMedia: (q: string) => ({ matches: q.includes("reduce") }) } as never
    ),
    true
  );
  assert.equal(
    shouldUseReducedMotion(
      { documentElement: { dataset: {} } } as never,
      { matchMedia: () => ({ matches: false }) } as never
    ),
    false
  );
});

test("computeDrawerSettleDuration scales with remaining distance and flick velocity within 120-280ms", () => {
  const fullSlow = computeDrawerSettleDuration({ currentDx: 0, width: 300, velocity: 0, shouldClose: true });
  assert.equal(fullSlow, 280);

  const fastFlick = computeDrawerSettleDuration({ currentDx: -100, width: 300, velocity: 1.8, shouldClose: true });
  assert.ok(fastFlick >= 120 && fastFlick < 200);

  const tinySnapBack = computeDrawerSettleDuration({ currentDx: -15, width: 300, velocity: 0, shouldClose: false });
  assert.ok(tinySnapBack >= 120 && tinySnapBack <= 145);
});

test("runViewTransition uses startViewTransition when present and falls back cleanly when missing or throwing", async () => {
  let updated = 0;
  let focused = 0;
  const focusTarget = { focus: () => { focused++; } };

  runViewTransition({
    update: () => { updated++; },
    getFocusTarget: () => focusTarget,
    doc: {
      startViewTransition(cb: () => void) {
        cb();
        return { finished: Promise.resolve() };
      }
    } as never
  });
  await new Promise(r => setTimeout(r, 0));
  assert.equal(updated, 1);
  assert.equal(focused, 1);

  runViewTransition({
    update: () => { updated++; },
    getFocusTarget: () => focusTarget,
    doc: {} as never
  });
  assert.equal(updated, 2);
  assert.equal(focused, 2);

  runViewTransition({
    update: () => { updated++; },
    getFocusTarget: () => focusTarget,
    doc: {
      startViewTransition() {
        throw new Error("Skipped");
      }
    } as never
  });
  assert.equal(updated, 3);
  assert.equal(focused, 3);
});

test("animateNoteSwitch and animateRowEnter switch to opacity-only under reduced motion", () => {
  const { el, calls } = createMockElement();
  const fullDoc = { documentElement: { dataset: {} } } as never;
  const reducedDoc = { documentElement: { dataset: { motion: "reduced" } } } as never;
  const noWin = { matchMedia: () => ({ matches: false }) } as never;

  animateNoteSwitch(el as never, { doc: fullDoc, win: noWin });
  assert.equal(calls[0].options.duration, 140);
  assert.equal(calls[0].options.easing, EASE_OUT);
  assert.deepEqual(calls[0].keyframes, [
    { opacity: 0.62, transform: "translateY(3px)" },
    { opacity: 1, transform: "translateY(0)" }
  ]);

  animateNoteSwitch(el as never, { doc: reducedDoc, win: noWin });
  assert.equal(calls[1].options.duration, 120);
  assert.deepEqual(calls[1].keyframes, [{ opacity: 0.75 }, { opacity: 1 }]);

  animateRowEnter(el as never, { doc: fullDoc, win: noWin });
  assert.equal(calls[2].options.duration, 150);
  assert.equal(calls[2].options.easing, EASE_OUT);
});

test("animateHeightDelta ignores tiny deltas, animates measured heights, and restores overflow", () => {
  const { el, calls } = createMockElement(180);
  const fullDoc = { documentElement: { dataset: {} } } as never;
  const noWin = { matchMedia: () => ({ matches: false }) } as never;

  assert.equal(animateHeightDelta(el as never, 178, { doc: fullDoc, win: noWin }), null);
  assert.equal(calls.length, 0);

  const anim = animateHeightDelta(el as never, 90, { doc: fullDoc, win: noWin }) as unknown as {
    complete: () => void;
  };
  assert.equal(el.style.overflow, "hidden");
  assert.equal(calls[0].options.duration, 180);
  assert.equal(calls[0].options.easing, EASE_IN_OUT);
  anim.complete();
  assert.equal(el.style.overflow, "");
});

test("animateCheckboxPulse runs only when motion is not reduced", () => {
  const { el, calls } = createMockElement();
  const fullDoc = { documentElement: { dataset: {} } } as never;
  const reducedDoc = { documentElement: { dataset: { motion: "reduced" } } } as never;
  const noWin = { matchMedia: () => ({ matches: false }) } as never;

  assert.ok(animateCheckboxPulse(el as never, { doc: fullDoc, win: noWin }));
  assert.equal(calls.length, 1);
  assert.equal(animateCheckboxPulse(el as never, { doc: reducedDoc, win: noWin }), null);
});

test("settleDrawerGesture animates rail and backdrop and hands off cleanly on completion", async () => {
  const railMock = createMockElement(600);
  const backdropMock = createMockElement(600);
  let finished = 0;

  settleDrawerGesture({
    rail: railMock.el as never,
    backdrop: backdropMock.el as never,
    currentDx: -120,
    width: 300,
    velocity: 0.4,
    shouldClose: true,
    doc: { documentElement: { dataset: {} } } as never,
    win: { matchMedia: () => ({ matches: false }) } as never,
    onFinish: () => {
      finished++;
    }
  });

  assert.equal(railMock.calls.length, 1);
  assert.equal(railMock.calls[0].options.easing, EASE_DRAWER);
  assert.equal(backdropMock.calls.length, 1);

  (railMock.running[0] as unknown as { complete: () => void }).complete();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(finished, 1);
  assert.equal(railMock.running[0].cancelled, true);
  assert.equal(backdropMock.running[0].cancelled, true);
});

test("settleDrawerGesture supports positive rubber-band overshoot when snapping open", () => {
  const railMock = createMockElement(600);
  const backdropMock = createMockElement(600);

  settleDrawerGesture({
    rail: railMock.el as never,
    backdrop: backdropMock.el as never,
    currentDx: 28,
    width: 300,
    velocity: 0.2,
    shouldClose: false,
    doc: { documentElement: { dataset: {} } } as never,
    win: { matchMedia: () => ({ matches: false }) } as never
  });

  assert.deepEqual(railMock.calls[0].keyframes, [
    { transform: "translate3d(28px, 0, 0)" },
    { transform: "translate3d(0px, 0, 0)" }
  ]);
});

test("settleSheetGesture animates dismiss and snap-back, honors reduced motion, and cancels cleanly", async () => {
  const sheetMock = createMockElement(340);
  let doneCount = 0;

  const dismissHandle = settleSheetGesture({
    sheet: sheetMock.el as never,
    currentDy: 120,
    height: 340,
    velocity: 0.6,
    shouldDismiss: true,
    doc: { documentElement: { dataset: {} } } as never,
    win: { matchMedia: () => ({ matches: false }) } as never,
    onFinish: () => {
      doneCount++;
    }
  });

  assert.equal(sheetMock.calls.length, 1);
  assert.equal(sheetMock.calls[0].options.easing, EASE_DRAWER);
  assert.deepEqual(sheetMock.calls[0].keyframes, [
    { transform: "translate3d(0, 120px, 0)" },
    { transform: "translate3d(0, 340px, 0)" }
  ]);

  dismissHandle.cancel();
  assert.equal(sheetMock.running[0].cancelled, true);
  assert.equal(doneCount, 0);

  settleSheetGesture({
    sheet: sheetMock.el as never,
    currentDy: -24,
    height: 340,
    velocity: 0,
    shouldDismiss: false,
    doc: { documentElement: { dataset: { motion: "reduced" } } } as never,
    win: { matchMedia: () => ({ matches: false }) } as never,
    onFinish: () => {
      doneCount++;
    }
  });

  assert.equal(sheetMock.calls[1].options.duration, 120);
  assert.deepEqual(sheetMock.calls[1].keyframes, [
    { transform: "translate3d(0, -24px, 0)" },
    { transform: "translate3d(0, 0px, 0)" }
  ]);

  (sheetMock.running[1] as unknown as { complete: () => void }).complete();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(doneCount, 1);
});
