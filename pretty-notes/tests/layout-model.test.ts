import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PROMPTS } from "../js/constants.js";
import { loadOptionalLayoutClassifier, runWithBusyLayout } from "../js/layout-gpu.js";
import { buildLayoutPromptInstruction, createLayoutScaffold } from "../js/layout-scaffold.js";
import {
  appendSectionToMarkdown,
  classifyHeaderLinesWithLaya,
  detectHeaderRule,
  extractHeaderLines,
  matchSectionsWithLaya,
  mapSectionsToBoxes,
  parseLayoutDocument,
  replaceSectionText,
  serializeLayoutDocument
} from "../js/layout-model.js";

type Section = {
  key: string;
  kind: string;
  heading: string | null;
  level: number | null;
  raw: string;
  start: number;
  end: number;
  ruleLabel: string | null;
  firstLines?: string;
};

type Box = {
  id: string;
  name: string;
  col: number;
  row: number;
  colSpan: number;
  rowSpan: number;
  match?: {
    fallback?: boolean;
    firstH1?: boolean;
    headings?: string[];
    headerLabels?: string[];
  };
  sections?: Section[];
};

type Layout = {
  id: string;
  name: string;
  description?: string;
  columns: number;
  boxes: Box[];
};

type Mapping = {
  layoutId: string;
  boxes: (Box & { sections: Section[] })[];
  assigned: Record<string, string>;
  unmatchedSectionKeys: string[];
  fallbackId: string;
};

type MatchResult = {
  assignments: Record<string, string>;
  headerLabels: Record<string, string>;
  usedLaya: boolean;
};

const layoutsDir = fileURLToPath(new URL("../layouts/", import.meta.url));
const layoutFiles = fs.readdirSync(layoutsDir).filter(file => file.endsWith(".json")).sort();
const layouts: Layout[] = layoutFiles.map(file => JSON.parse(fs.readFileSync(path.join(layoutsDir, file), "utf8")));
const byId: Record<string, Layout> = Object.fromEntries(layouts.map(layout => [layout.id, layout]));
const parseDoc = (md: string) => parseLayoutDocument(md) as { raw: string; sections: Section[] };
const mapBoxes = (doc: { raw: string; sections: Section[] }, layout: Layout, options?: Record<string, unknown>): Mapping => (
  mapSectionsToBoxes(doc, layout, options) as Mapping
);
const matchWithLaya = (
  doc: { raw: string; sections: Section[] },
  layout: Layout,
  classifier: ((text: string, labels: string[]) => Promise<{ labels: string[] }>) | null,
  options?: Record<string, unknown>
): Promise<MatchResult> => matchSectionsWithLaya(doc, layout, classifier, options) as Promise<MatchResult>;

test("six layout configs define a valid 3-column grid with an Other box", () => {
  assert.equal(layoutFiles.length, 6);
  assert.deepEqual(
    layouts.map(layout => layout.id).sort(),
    ["daily-log", "history", "language", "math-lecture", "project-brief", "science"]
  );

  for (const layout of layouts) {
    assert.equal(layout.columns, 3, `${layout.id} uses 3 columns`);
    assert.ok(Array.isArray(layout.boxes) && layout.boxes.length >= 5, `${layout.id} has boxes`);
    const ids = new Set();
    const occupied = new Set();
    let fallbacks = 0;

    for (const box of layout.boxes) {
      assert.ok(box.id && box.name, `${layout.id} box has id and name`);
      assert.ok(!ids.has(box.id), `${layout.id} box ids are unique`);
      ids.add(box.id);
      assert.ok(box.col >= 1 && box.col <= 3, `${layout.id}.${box.id} col in range`);
      assert.ok(box.row >= 1, `${layout.id}.${box.id} row in range`);
      assert.ok(box.colSpan >= 1 && box.rowSpan >= 1, `${layout.id}.${box.id} spans positive`);
      assert.ok(box.col + box.colSpan - 1 <= 3, `${layout.id}.${box.id} fits 3 columns`);
      for (let r = 0; r < box.rowSpan; r++) {
        for (let c = 0; c < box.colSpan; c++) {
          const cell = `${box.row + r}:${box.col + c}`;
          assert.ok(!occupied.has(cell), `${layout.id} boxes do not overlap at ${cell}`);
          occupied.add(cell);
        }
      }
      if (box.match?.fallback) fallbacks++;
      else assert.ok(
        (box.match?.headings || []).length > 0 || (box.match?.headerLabels || []).length > 0 || box.match?.firstH1,
        `${layout.id}.${box.id} has a match rule`
      );
    }
    assert.equal(fallbacks, 1, `${layout.id} has one fallback box`);
    assert.equal(layout.boxes[layout.boxes.length - 1]?.name, "Other", `${layout.id} puts Other last`);
  }
});

test("parseLayoutDocument splits top header lines, preamble, and headings without changing Markdown", () => {
  const md = [
    "Topic: Photosynthesis",
    "Date: 20 Dec 2026",
    "Course: Biology 101",
    "",
    "Intro paragraph about cells.",
    "",
    "## Methods",
    "Grow plants in light.",
    "",
    "## Key Terms",
    "Cell: the basic unit.",
    "",
    "## Extra",
    "```md",
    "# Not a heading",
    "```",
    ""
  ].join("\n");

  const doc = parseDoc(md);
  assert.equal(serializeLayoutDocument(doc), md);
  assert.deepEqual(
    doc.sections.map(section => section.kind),
    ["topline", "topline", "topline", "content", "heading", "heading", "heading"]
  );
  assert.deepEqual(extractHeaderLines(md).map(line => line.label), ["topic", "date", "course"]);
  assert.equal(extractHeaderLines(md)[0]?.raw, "Topic: Photosynthesis");
  assert.equal(doc.sections.find(section => section.key === "preamble:0")?.raw, "Intro paragraph about cells.");
  assert.equal(doc.sections.find(section => section.key === "heading:methods:1")?.raw, "## Methods\nGrow plants in light.");
  assert.equal(doc.sections.some(section => section.heading === "Not a heading"), false);
});

test("replaceSectionText edits one Markdown section and preserves every other byte", () => {
  const md = "Topic: Light\n\n## Methods\nOld steps.\n\n## Summary\nOld summary.\n";
  const doc = parseDoc(md);
  const changed = replaceSectionText(doc, "heading:summary:1", "## Summary\nNew summary.\n");
  assert.equal(
    changed,
    "Topic: Light\n\n## Methods\nOld steps.\n\n## Summary\nNew summary.\n"
  );
  const reparsed = parseDoc(changed);
  assert.equal(serializeLayoutDocument(reparsed), changed);
  assert.equal(reparsed.sections.find(section => section.key === "heading:methods:1")?.raw, "## Methods\nOld steps.");
});

test("header rules read labels from bold and plain top lines and leave arbitrary lines unlabeled", () => {
  const md = "**Date:** 2026-12-20\nTopic: Relativity\nInstructor: Ada\n\nBody starts here.\n";
  const lines = extractHeaderLines(md);
  assert.equal(detectHeaderRule("Course: Math 101"), "course");
  assert.equal(detectHeaderRule("Just a line"), null);
  assert.deepEqual(lines.map(line => line.label), ["date", "topic", null]);
  assert.deepEqual(lines.map(line => line.raw), ["**Date:** 2026-12-20", "Topic: Relativity", "Instructor: Ada"]);
});

test("Laya labels whole top header lines without extracting their text", async () => {
  const md = "Instructor: Ada Lovelace\nDate: 2026-12-20\n\n## Methods\nBody\n";
  const doc = parseDoc(md);
  const calls: { text: string; labels: string[] }[] = [];
  const fakeClassifier = async (text: string, labels: string[]) => {
    calls.push({ text, labels });
    return { labels: ["Course"], scores: [0.9] };
  };

  const labels = await classifyHeaderLinesWithLaya(doc, fakeClassifier) as Record<string, string>;
  assert.equal(labels["top:0"], "course");
  assert.equal(labels["top:1"], "date");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].text, "Instructor: Ada Lovelace");
  assert.deepEqual(calls[0].labels, ["Title", "Date", "Course", "Topic", "Other"]);
});

test("mapSectionsToBoxes maps headers and headings and sends unmatched sections to Other", () => {
  const md = [
    "Topic: Photosynthesis",
    "Date: 20 Dec 2026",
    "",
    "## Methods",
    "Grow plants.",
    "",
    "## Key Terms",
    "Chlorophyll.",
    "",
    "## Random Notes",
    "Keep me.",
    "",
    "## Summary",
    "Plants use light."
  ].join("\n");
  const doc = parseDoc(md);
  const mapping = mapBoxes(doc, byId.science);
  const box = (id: string) => mapping.boxes.find(boxItem => boxItem.id === id);

  assert.equal(box("title")?.sections[0]?.key, "top:0");
  assert.equal(box("date")?.sections[0]?.key, "top:1");
  assert.equal(box("methods")?.sections[0]?.raw, "## Methods\nGrow plants.");
  assert.equal(box("key-terms")?.sections[0]?.raw, "## Key Terms\nChlorophyll.");
  assert.equal(box("summary")?.sections[0]?.raw, "## Summary\nPlants use light.");
  assert.deepEqual(box("other")?.sections.map(section => section.raw), ["## Random Notes\nKeep me."]);
  assert.deepEqual(mapping.unmatchedSectionKeys, ["heading:random-notes:1"]);
  assert.equal(
    mapping.boxes.reduce((count, boxItem) => count + boxItem.sections.length, 0),
    doc.sections.length
  );
  assert.equal(serializeLayoutDocument(doc), md);

  const overridden = mapBoxes(doc, byId.science, {
    assignments: { "heading:random-notes:1": "summary" }
  });
  assert.equal(overridden.boxes.find(boxItem => boxItem.id === "summary")?.sections.length, 2);
  assert.equal(overridden.unmatchedSectionKeys.length, 0);
});

test("an H1 maps to the firstH1 title box when no header title exists", () => {
  const md = "# My Experiment\n\n## Methods\nMeasure the change.\n";
  const mapping = mapBoxes(parseDoc(md), byId.science);
  assert.equal(mapping.boxes.find(box => box.id === "title")?.sections[0]?.key, "heading:my-experiment:1");
  assert.equal(mapping.boxes.find(box => box.id === "methods")?.sections.length, 1);
});

test("matchSectionsWithLaya switches layouts, uses new box names, and sends unmatched sections to Other", async () => {
  const md = "## Goal\nShip layouts.\n\n## Timeline\nQ1 and Q2.\n\n## Random\nKeep all words.\n";
  const doc = parseDoc(md);
  const project = byId["project-brief"];
  const calls: { text: string; labels: string[] }[] = [];
  const fakeClassifier = async (text: string, labels: string[]) => {
    calls.push({ text, labels });
    if (text.startsWith("Goal")) return { labels: ["Goal"], scores: [0.9] };
    return { labels: ["Other"], scores: [0.9] };
  };

  const result = await matchWithLaya(doc, project, fakeClassifier);
  assert.equal(result.usedLaya, true);
  assert.equal(result.assignments["heading:goal:1"], "goal");
  assert.equal(result.assignments["heading:timeline:1"], "other");
  assert.equal(result.assignments["heading:random:1"], "other");
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].labels, ["Header", "Goal", "Decisions", "Tasks", "Notes", "Other"]);
  assert.ok(calls[0].text.includes("Goal"));
  assert.ok(calls[0].text.includes("Ship layouts."));

  const mapping = mapBoxes(doc, project, {
    assignments: result.assignments,
    headerLabels: result.headerLabels
  });
  const other = mapping.boxes.find(box => box.id === "other");
  assert.deepEqual(other?.sections.map(section => section.heading), ["Timeline", "Random"]);
  assert.equal(mapping.boxes.reduce((count, box) => count + box.sections.length, 0), doc.sections.length);
  assert.equal(serializeLayoutDocument(doc), md);
});

test("matchSectionsWithLaya falls back to heading rules when Laya is unavailable", async () => {
  const md = "## Goal\nShip layouts.\n\n## Timeline\nQ1 and Q2.\n";
  const result = await matchWithLaya(parseDoc(md), byId["project-brief"], null);
  assert.equal(result.usedLaya, false);
  assert.equal(result.assignments["heading:goal:1"], "goal");
  assert.equal(result.assignments["heading:timeline:1"], "other");
});

test("layout switching and plain round-trip keep the Markdown body identical", async () => {
  const md = "Topic: Light\nDate: 2026-12-20\n\nIntro text.\n\n## Methods\n1. Shine light.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```mermaid\npie title Parts\n  \"A\" : 60\n  \"B\" : 40\n```\n";
  const doc = parseDoc(md);
  assert.equal(serializeLayoutDocument(doc), md);

  const scienceMatch = await matchWithLaya(doc, byId.science, async () => ({ labels: ["Other"], scores: [1] }));
  const scienceMap = mapBoxes(doc, byId.science, {
    assignments: scienceMatch.assignments,
    headerLabels: scienceMatch.headerLabels
  });
  assert.equal(scienceMap.boxes.reduce((count, box) => count + box.sections.length, 0), doc.sections.length);
  assert.equal(serializeLayoutDocument(doc), md);

  const historyMatch = await matchWithLaya(doc, byId.history, null);
  assert.equal(historyMatch.assignments["heading:methods:1"], "other");
  assert.equal(serializeLayoutDocument(doc), md);
});

test("scaffolds fill every non-Other box and stay lossless", () => {
  for (const layout of layouts) {
    const scaffold = createLayoutScaffold(layout);
    const doc = parseDoc(scaffold);
    const mapping = mapBoxes(doc, layout);
    assert.equal(serializeLayoutDocument(doc), scaffold, `${layout.id} scaffold is lossless`);
    assert.equal(mapping.unmatchedSectionKeys.length, 0, `${layout.id} scaffold matches every section`);
    for (const box of mapping.boxes) {
      if (box.match?.fallback) continue;
      assert.ok(box.sections.length >= 1, `${layout.id}.${box.id} gets a scaffold section`);
    }
  }
});

test("appendSectionToMarkdown adds a parseable section without changing existing text", () => {
  const md = "Topic: Light\n\n## Methods\nSteps.\n";
  const next = appendSectionToMarkdown(md, "## Summary");
  assert.ok(next.startsWith(md.trimEnd()));
  const doc = parseDoc(next);
  const summary = doc.sections.find(section => section.key === "heading:summary:1");
  assert.equal(summary?.raw, "## Summary");
});

test("AI template prompt includes active layout box names", () => {
  const science = byId.science;
  const instruction = buildLayoutPromptInstruction(science);
  for (const box of science.boxes) {
    if (box.match?.fallback) continue;
    assert.ok(instruction.includes(box.name), `prompt names ${box.name}`);
  }
  assert.ok(instruction.includes('"Other"'));
  const promptFn = PROMPTS.template as (tpl: string, layout?: Layout) => string;
  assert.ok(promptFn("## Existing", science).includes("Key Terms"));
  assert.equal(buildLayoutPromptInstruction({ id: "plain", boxes: [] }), "");
});

test("layout-gpu skips classifier load without usable WebGPU adapter and clears busy on error", async () => {
  let loadCalled = false;
  const skipped = await loadOptionalLayoutClassifier({
    isMobileViewport: () => false,
    hasUsableWebGpuAdapterFn: async () => false,
    loadClassifierFn: async () => {
      loadCalled = true;
      return async () => ({ labels: ["Other"], scores: [1] });
    },
    onProgress: () => {}
  });
  assert.equal(loadCalled, false);
  assert.equal(skipped, null);

  let busy = false;
  await assert.rejects(
    () =>
      runWithBusyLayout({
        isBusy: () => busy,
        setBusy: (next: boolean) => {
          busy = next;
        },
        task: async () => {
          throw new Error("Quota exceeded");
        }
      }),
    /Quota exceeded/
  );
  assert.equal(busy, false);
});
