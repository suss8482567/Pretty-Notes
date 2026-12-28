import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getLayoutConfig, isLayoutId, LAYOUTS, PLAIN_LAYOUT } from "../src/core/layouts/config.ts";
import {
  detectHeaderRule,
  mapSectionsToBoxes,
  matchSectionsWithLaya,
  parseLayoutDocument,
  replaceSectionText,
  serializeLayoutDocument
} from "../src/core/layouts/model.ts";
import { buildLayoutPromptInstruction, createLayoutScaffold } from "../src/core/layouts/scaffold.ts";
import {
  applyRubberBand,
  clampPanOffset,
  classifySwipeAxis,
  computeFontPinchSize,
  computePinchScale,
  shouldCommitDrawerClose,
  shouldCommitDrawerOpen,
  shouldDismissSheet
} from "../src/core/motion/gesture-math.ts";
import {
  buildLinearSpringEasing,
  canIdleHideIslands,
  computeDockTransitionDirection,
  computeIslandMorphDuration,
  computeSheetCapsuleFrame,
  computeSheetDragPreview,
  computeWaveStaggerDelay,
  nextIslandScrollState,
  sampleSpringCurve
} from "../src/core/motion/island-motion-math.ts";

describe("subject layouts", () => {
  it("loads 6 valid non-overlapping 3-column layout configs", () => {
    assert.equal(LAYOUTS.length, 6);
    assert.equal(getLayoutConfig("unknown").id, PLAIN_LAYOUT.id);
    assert.equal(isLayoutId("science"), true);
    assert.equal(isLayoutId("plain"), false);

    for (const layout of LAYOUTS) {
      assert.equal(layout.columns, 3);
      const occupied = new Set<string>();
      for (const box of layout.boxes) {
        assert.ok(box.col >= 1 && box.col + box.colSpan - 1 <= 3);
        for (let r = box.row; r < box.row + box.rowSpan; r++) {
          for (let c = box.col; c < box.col + box.colSpan; c++) {
            const cell = `${r}:${c}`;
            assert.equal(occupied.has(cell), false, `Overlap at ${layout.id} ${cell}`);
            occupied.add(cell);
          }
        }
      }
    }
  });

  it("parses, edits, maps, and matches sections with Laya stub", async () => {
    assert.equal(detectHeaderRule("**Topic:** Photosynthesis"), "topic");
    const md = "Topic: Cells\n\n# Overview\nBasic cell parts.\n\n## Key Terms\n- Nucleus";
    const doc = parseLayoutDocument(md);
    assert.equal(serializeLayoutDocument(doc), md);

    const updated = replaceSectionText(doc, doc.sections[1].key, "# Overview\nUpdated parts.");
    assert.match(updated, /Updated parts\./);

    const science = getLayoutConfig("science");
    const mapped = mapSectionsToBoxes(doc, science);
    assert.ok(mapped.boxes.length >= 2);

    const matched = await matchSectionsWithLaya(doc, science, async (_text, labels) => ({
      labels: [labels[0]]
    }));
    assert.equal(matched.usedLaya, true);

    assert.match(createLayoutScaffold(science), /Topic:/);
    assert.match(buildLayoutPromptInstruction(science), /Active layout:/);
    assert.equal(buildLayoutPromptInstruction(PLAIN_LAYOUT), "");
  });
});

describe("gesture and island motion math", () => {
  it("computes bounded rubber-band, swipe, drawer, sheet, and pinch math", () => {
    assert.ok(applyRubberBand(200) < 200);
    assert.equal(classifySwipeAxis(30, 5), "x");
    assert.equal(shouldCommitDrawerOpen({ dx: 120, width: 300 }), true);
    assert.equal(shouldCommitDrawerClose({ dx: -120, width: 300 }), true);
    assert.equal(shouldDismissSheet({ dy: 130, height: 320 }), true);
    assert.ok(computePinchScale({ startDistance: 100, currentDistance: 50 }) < 1);
    assert.deepEqual(clampPanOffset({ x: 500, y: 500, scale: 1 }), { x: 0, y: 0 });
    assert.equal(computeFontPinchSize({ startSize: 16, startDistance: 100, currentDistance: 300 }), 24);
  });

  it("samples spring curves and island state machines", () => {
    const curve = sampleSpringCurve({ samples: 12 });
    assert.equal(curve[0], 0);
    assert.equal(curve.at(-1), 1);
    assert.match(buildLinearSpringEasing({ samples: 8 }), /^linear\(/);
    assert.equal(computeIslandMorphDuration(100, 260), 334);
    assert.equal(computeDockTransitionDirection("primary", "format"), 1);
    assert.equal(computeDockTransitionDirection("format", "primary"), -1);
    assert.equal(computeWaveStaggerDelay(0), 0);
    assert.ok(computeWaveStaggerDelay(3) > computeWaveStaggerDelay(1));

    const tucked = nextIslandScrollState({
      scrollTop: 220,
      lastScrollTop: 150,
      scrollHeight: 1200,
      clientHeight: 600
    });
    assert.equal(tucked.tucked, true);
    assert.equal(canIdleHideIslands({ isMobile: true }), true);
    assert.equal(canIdleHideIslands({ isMobile: true, editing: true }), false);
    assert.ok(computeSheetDragPreview({ rawDy: 120, height: 400 }).scaleY < 1);
    assert.equal(computeSheetCapsuleFrame({ width: 200, height: 56, left: 20, bottom: 800 }, { left: 10, bottom: 800 }).dx, 10);
  });
});
