import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getLayoutConfig,
  isLayoutId,
  LAYOUTS,
  normalizeLayoutId,
  PLAIN_LAYOUT
} from "../src/core/layouts/config.ts";
import {
  classifyHeaderLinesWithLaya,
  detectHeaderRule,
  getDisplayRawForSection,
  mapSectionsToBoxes,
  matchSectionsWithLaya,
  migrateSectionKeyMaps,
  parseLayoutDocument,
  replaceSectionText,
  serializeLayoutDocument,
  updateSectionHeadingLine
} from "../src/core/layouts/model.ts";
import { buildLayoutPromptInstruction, createLayoutScaffold } from "../src/core/layouts/scaffold.ts";
import { scoreLayoutsByRules, suggestLayoutForNote } from "../src/core/layouts/suggest.ts";
import { sanitizeNoteRecord } from "../src/core/storage/notes.ts";
import { executeAiAction } from "../src/state/ai-runner.ts";
import {
  buildNewLayoutNotePatch,
  runApplyLayout,
  runMatchLayoutsForDialog,
  runSuggestLayout
} from "../src/state/layout-actions.ts";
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
  it("loads 6 valid non-overlapping 3-column layout configs and normalizes IDs", () => {
    const expectedIds = [
      "science",
      "math-lecture",
      "language",
      "history",
      "project-brief",
      "daily-log"
    ];
    assert.deepEqual(
      LAYOUTS.map(l => l.id),
      expectedIds
    );
    assert.equal(getLayoutConfig("unknown").id, PLAIN_LAYOUT.id);
    assert.equal(isLayoutId("science"), true);
    assert.equal(isLayoutId("plain"), false);
    assert.equal(normalizeLayoutId("science"), "science");
    assert.equal(normalizeLayoutId("SCIENCE"), "plain");
    assert.equal(normalizeLayoutId("unknown"), "plain");

    for (const layout of LAYOUTS) {
      assert.equal(layout.columns, 3);
      const last = layout.boxes.at(-1);
      assert.equal(last?.match?.fallback, true);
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
      assert.ok(createLayoutScaffold(layout).length > 0);
      assert.match(buildLayoutPromptInstruction(layout), /Active layout:/);
    }
    assert.equal(buildLayoutPromptInstruction(PLAIN_LAYOUT), "");
  });

  it("handles header rules, display trimming, heading edits, key migration, and Plain round-trip", async () => {
    assert.equal(detectHeaderRule("Title: Mitosis Lab"), "title");
    assert.equal(detectHeaderRule("**Date:** 2026-12-28"), "date");
    assert.equal(detectHeaderRule("Course: BIO 101"), "course");
    assert.equal(detectHeaderRule("**Topic:** Photosynthesis"), "topic");

    const md = "Topic: Cells\nUnlabeled header metadata\n\n# Overview\nBasic cell parts.\n\n## Key Terms\n- Nucleus";
    const doc = parseLayoutDocument(md);
    assert.equal(serializeLayoutDocument(doc), md);

    const headerClass = await classifyHeaderLinesWithLaya(doc, async text => ({
      labels: [text.includes("metadata") ? "Course" : "Other"]
    }));
    assert.equal(headerClass["top:0"], "topic");
    assert.equal(headerClass["top:1"], "course");

    const science = getLayoutConfig("science");
    const matched = await matchSectionsWithLaya(doc, science, async text => ({
      labels: [text.includes("Cells") ? "Title" : "Key Terms"]
    }));
    assert.equal(matched.usedLaya, true);
    assert.equal(matched.headerLabels["top:0"], "topic");

    const mapped = mapSectionsToBoxes(doc, science, { headerLabels: headerClass });
    const keyTermsBox = mapped.boxes.find(b => b.id === "key-terms");
    assert.ok(keyTermsBox && keyTermsBox.sections.length === 1);
    assert.equal(getDisplayRawForSection(keyTermsBox.sections[0], keyTermsBox.name), "- Nucleus");

    const keyTermsSec = keyTermsBox.sections[0];
    const keyTermsIdx = doc.sections.findIndex(s => s.key === keyTermsSec.key);
    const renamedSecRaw = updateSectionHeadingLine(keyTermsSec.raw, "Important Vocabulary");
    assert.equal(updateSectionHeadingLine(keyTermsSec.raw, "## Important Vocabulary"), renamedSecRaw);
    const nextMd = replaceSectionText(doc, keyTermsSec.key, renamedSecRaw);
    assert.match(nextMd, /^## Important Vocabulary/m);
    const nextDoc = parseLayoutDocument(nextMd);

    const migrated = migrateSectionKeyMaps({
      assignments: { [keyTermsSec.key]: "key-terms" },
      headerLabels: { [keyTermsSec.key]: "other" },
      oldKey: keyTermsSec.key,
      nextDoc,
      oldIndex: keyTermsIdx,
      oldStart: keyTermsSec.start
    });
    assert.equal(migrated.changed, true);
    assert.ok(migrated.nextKey);
    assert.equal(migrated.layoutAssignments[migrated.nextKey], "key-terms");
    assert.equal(updatedRoundTripCheck(nextMd), nextMd);
  });

  it("sanitizes stored layout fields on note records cleanly", () => {
    const valid = sanitizeNoteRecord({
      id: "n1",
      body: "Topic: Calculus",
      layout: "math-lecture",
      layoutAssignments: { "top:0": "header" },
      layoutHeaderLabels: { "top:0": "topic" }
    });
    assert.equal(valid?.layout, "math-lecture");
    assert.deepEqual(valid?.layoutAssignments, { "top:0": "header" });
    assert.deepEqual(valid?.layoutHeaderLabels, { "top:0": "topic" });

    const invalid = sanitizeNoteRecord({
      id: "n2",
      body: "Plain note",
      layout: "nonexistent-layout",
      layoutAssignments: { ok: "a" }
    });
    assert.equal(invalid?.layout, undefined);
    assert.equal(invalid?.layoutAssignments, undefined);
  });

  it("scores and suggests layouts via rules and optional Laya classifier", async () => {
    const dailyMd = "Title: Weekly Sync\nDate: Monday\n\n## Attendees\n- Ana\n\n## Agenda\n- Sprint milestones\n\n## Action Items\n- [ ] Ship grid";
    const ruleScores = scoreLayoutsByRules(dailyMd);
    assert.equal(ruleScores[0]?.layoutId, "daily-log");

    const noLaya = await suggestLayoutForNote(dailyMd, null);
    assert.equal(noLaya.usedLaya, false);
    assert.equal(noLaya.best?.layoutId, "daily-log");

    const withLaya = await suggestLayoutForNote(dailyMd, async (_text, labels) => ({
      labels: [...labels].reverse(),
      scores: labels.map((l, idx) => (l === "Project Brief" ? 0.9 : 0.02 * (idx + 1)))
    }));
    assert.equal(withLaya.usedLaya, true);
    assert.ok(withLaya.best !== null);

    const dailyMapping = mapSectionsToBoxes(parseLayoutDocument(dailyMd), getLayoutConfig("daily-log"));
    assert.equal(dailyMapping.boxes.find(b => b.id === "attendees")?.sections.length, 1);
  });

  it("applies layouts losslessly, creates layout notes, and injects layout instruction into AI template prompts", async () => {
    const originalBody = "Course: CHEM 201\n\n# Titration Lab\n\n## Methods\nMeasured 10ml.\n\n## Surprise Section\nExtra observation.";
    const applied = await runApplyLayout({
      layoutId: "science",
      noteBody: originalBody,
      loadClassifierFn: async () =>
        Object.assign(
          async (_t: string, labels: readonly string[]) => ({
            labels: [labels[0]],
            scores: labels.map((_, i) => (i === 0 ? 1 : 0))
          }),
          { decide: async () => [] }
        )
    });
    assert.equal(applied.layoutId, "science");
    assert.equal(applied.body, originalBody);
    assert.equal(applied.usedLaya, true);

    const backToPlain = await runApplyLayout({
      layoutId: "plain",
      noteBody: applied.body
    });
    assert.equal(backToPlain.layoutId, "plain");
    assert.equal(backToPlain.body, originalBody);
    assert.equal(backToPlain.patch.layout, "plain");

    const emptyScaffold = await runApplyLayout({ layoutId: "history", noteBody: "   " });
    assert.equal(emptyScaffold.layoutId, "history");
    assert.match(emptyScaffold.body, /## Timeline/);

    const newNotePatch = buildNewLayoutNotePatch("project-brief");
    assert.equal(newNotePatch.layoutId, "project-brief");
    assert.match(newNotePatch.body, /## Goal/);

    const suggested = await runSuggestLayout({
      markdown: "## Vocabulary\n- Verb\n\n## Grammar\nSubjunctive mood",
      loadClassifierFn: async () => {
        throw new Error("skip local model");
      }
    });
    assert.equal(suggested.usedLaya, false);
    assert.equal(suggested.best?.layoutId, "language");
    assert.ok(suggested.aiError instanceof Error);

    const dialogErr = await runMatchLayoutsForDialog({
      markdown: "## Theorem\nProof by induction",
      loadClassifierFn: async () => {
        throw new Error("No WebGPU adapter found.");
      }
    });
    assert.ok(dialogErr.aiError instanceof Error);
    assert.equal(dialogErr.result.best?.layoutId, "math-lecture");

    let seenSystemPrompt = "";
    await executeAiAction({
      action: "template",
      noteBody: originalBody,
      extraParam: createLayoutScaffold(getLayoutConfig("science")),
      layout: getLayoutConfig("science"),
      selectedBackend: "auto",
      providers: {},
      signal: new AbortController().signal,
      onStatus: () => {},
      onStreamText: () => {},
      resolveRunnerFn: async () => ({
        isExternal: false,
        label: "local",
        run: async sys => {
          seenSystemPrompt = sys;
          return originalBody;
        }
      })
    });
    assert.match(seenSystemPrompt, /Active layout: Science/);
    assert.match(seenSystemPrompt, /Key Terms/);
  });
});

function updatedRoundTripCheck(markdown: string): string {
  return serializeLayoutDocument(parseLayoutDocument(markdown));
}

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
