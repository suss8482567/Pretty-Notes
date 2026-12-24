import test from "node:test";
import assert from "node:assert/strict";
import {
  detectMermaidDiagramType,
  getPiePercentages,
  moveFlowchartStep,
  mutateMindmapAddChild,
  mutateMindmapAddSibling,
  mutateMindmapIndent,
  parseMermaidBuilderModel,
  parseMermaidFlowchart,
  parseMermaidMindmap,
  parseMermaidPie,
  serializeMermaidBuilderModel,
  serializeMermaidFlowchart,
  serializeMermaidMindmap,
  serializeMermaidPie
} from "../js/mermaid-builder.js";

test("detectMermaidDiagramType identifies pie, mindmap, flowchart, and other", () => {
  assert.equal(detectMermaidDiagramType("pie showData\n  \"A\" : 1"), "pie");
  assert.equal(detectMermaidDiagramType("mindmap\n  root((Idea))"), "mindmap");
  assert.equal(detectMermaidDiagramType("flowchart LR\n  A[One] --> B[Two]"), "flowchart");
  assert.equal(detectMermaidDiagramType("%% comment\ngraph TD\n  A --> B"), "flowchart");
  assert.equal(detectMermaidDiagramType("sequenceDiagram\n  Alice->>Bob: Hi"), "other");
});

test("pie chart parses, computes percentages, sanitizes quotes, and round-trips", () => {
  const src = [
    "pie showData",
    "  title Quarterly \"Budget\"",
    "  \"Design\" : 30",
    "  \"Engineering\" : 50",
    "  \"Ops\" : 20"
  ].join("\n");

  const model = parseMermaidPie(src);
  assert.ok(model);
  assert.equal(model.type, "pie");
  assert.equal(model.showData, true);
  assert.equal(model.title, "Quarterly \"Budget\"");
  assert.equal(model.slices.length, 3);
  assert.deepEqual(getPiePercentages(model.slices), [30, 50, 20]);
  assert.deepEqual(getPiePercentages([{ value: 0 }, { value: 0 }]), [0, 0]);

  const out = serializeMermaidPie({
    showData: true,
    title: "Sprint Split",
    slices: [
      { label: 'Core "API"', value: 70 },
      { label: "UI Polish", value: 30 }
    ]
  });
  assert.ok(out.includes('title Sprint Split'));
  assert.ok(out.includes(`"Core 'API'" : 70`));

  const reparsed = parseMermaidBuilderModel(out);
  assert.ok(reparsed && reparsed.type === "pie" && "slices" in reparsed);
  assert.equal(reparsed.slices[0].value, 70);
  assert.equal(serializeMermaidBuilderModel(reparsed), out);
});

test("mindmap parses hierarchy, mutates indent/sibling/child, and clamps invalid jumps", () => {
  const src = [
    "mindmap",
    "  root((Launch Plan))",
    "    Docs",
    "      Guide",
    "    QA"
  ].join("\n");

  const model = parseMermaidMindmap(src);
  assert.ok(model);
  assert.equal(model.root, "Launch Plan");
  assert.deepEqual(
    model.nodes.map(n => [n.label, n.depth]),
    [["Docs", 1], ["Guide", 2], ["QA", 1]]
  );

  // Add sibling after Docs inserts after its subtree (Guide)
  const withSib = mutateMindmapAddSibling(model.nodes, 0, "Marketing");
  assert.equal(withSib.insertedIndex, 2);
  assert.deepEqual(
    withSib.nodes.map((n: { label: string }) => n.label),
    ["Docs", "Guide", "Marketing", "QA"]
  );

  // Add child under QA inserts right after at depth 2
  const withChild = mutateMindmapAddChild(withSib.nodes, 3, "Smoke test");
  assert.equal(withChild.insertedIndex, 4);
  assert.equal(withChild.nodes[4].depth, 2);

  // Indent clamps at prevDepth + 1 and outdent clamps at 1
  const clamped = mutateMindmapIndent(withChild.nodes, 0, 1);
  assert.equal(clamped[0].depth, 1);
  const outdented = mutateMindmapIndent(withChild.nodes, 1, -1);
  assert.equal(outdented[1].depth, 1);

  const out = serializeMermaidMindmap({
    root: "Launch",
    nodes: [
      { label: "A", depth: 1 },
      { label: "Too deep", depth: 4 }
    ]
  });
  const reparsed = parseMermaidMindmap(out);
  assert.ok(reparsed);
  assert.equal(reparsed.nodes[1].depth, 2);
});

test("linear flowchart parses shapes, edge labels, reorders steps, and rejects branching graphs", () => {
  const src = [
    "flowchart LR",
    "  A([Start]) -->|go| B[Draft]",
    "  B -->|check| C{Ready?}",
    "  C --> D([Ship])"
  ].join("\n");

  const model = parseMermaidFlowchart(src);
  assert.ok(model);
  assert.equal(model.direction, "LR");
  assert.deepEqual(
    model.steps.map(s => [s.shape, s.label, s.edgeLabel]),
    [
      ["stadium", "Start", "go"],
      ["rect", "Draft", "check"],
      ["diamond", "Ready?", ""],
      ["stadium", "Ship", ""]
    ]
  );

  const reordered = moveFlowchartStep(model.steps, 2, -1);
  assert.deepEqual(reordered.map((s: { label: string }) => s.label), ["Start", "Ready?", "Draft", "Ship"]);

  const out = serializeMermaidFlowchart({ direction: "TD", steps: reordered });
  assert.ok(out.startsWith("flowchart TD"));
  const reparsed = parseMermaidFlowchart(out);
  assert.ok(reparsed);
  assert.deepEqual(reparsed.steps.map((s: { label: string }) => s.label), ["Start", "Ready?", "Draft", "Ship"]);

  // Multi-branch flowchart returns null so editor opens Raw code mode
  const branching = [
    "flowchart TD",
    "  A{Check?} -->|Yes| B[Ship]",
    "  A -->|No| C[Fix]"
  ].join("\n");
  assert.equal(parseMermaidFlowchart(branching), null);
});
