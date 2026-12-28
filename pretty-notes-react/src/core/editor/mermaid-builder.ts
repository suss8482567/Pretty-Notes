import {
  getPiePercentages,
  mutateMindmapAddChild,
  mutateMindmapAddSibling,
  mutateMindmapIndent,
  parseMermaidMindmap,
  parseMermaidPie,
  serializeMermaidMindmap,
  serializeMermaidPie
} from "./mermaid-pie-mindmap.ts";
import type { MermaidMindmapModel, MermaidPieModel } from "./mermaid-pie-mindmap.ts";
import {
  moveFlowchartStep,
  parseMermaidFlowchart,
  serializeMermaidFlowchart
} from "./mermaid-flowchart.ts";
import type { MermaidFlowchartModel } from "./mermaid-flowchart.ts";

export {
  getPiePercentages,
  moveFlowchartStep,
  mutateMindmapAddChild,
  mutateMindmapAddSibling,
  mutateMindmapIndent,
  parseMermaidFlowchart,
  parseMermaidMindmap,
  parseMermaidPie,
  serializeMermaidFlowchart,
  serializeMermaidMindmap,
  serializeMermaidPie
};
export type {
  FlowchartDirection,
  FlowchartShape,
  FlowchartStep,
  MermaidFlowchartModel
} from "./mermaid-flowchart.ts";
export type {
  MermaidMindmapModel,
  MermaidPieModel,
  MindmapNode,
  PieSlice
} from "./mermaid-pie-mindmap.ts";

export type MermaidDiagramType = "pie" | "mindmap" | "flowchart" | "other";
export type MermaidBuilderModel = MermaidPieModel | MermaidMindmapModel | MermaidFlowchartModel;

export function detectMermaidDiagramType(def: string): MermaidDiagramType {
  const lines = String(def ?? "")
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith("%%"));
  if (!lines.length) return "other";
  const head = lines[0];
  if (/^pie(?:\s+showData)?(?:\s+title\b.*)?$/i.test(head)) return "pie";
  if (/^mindmap$/i.test(head)) return "mindmap";
  if (/^(?:flowchart|graph)\s+(?:TD|TB|BT|RL|LR)\b/i.test(head)) return "flowchart";
  return "other";
}

export function parseMermaidBuilderModel(def: string): MermaidBuilderModel | null {
  const kind = detectMermaidDiagramType(def);
  if (kind === "pie") return parseMermaidPie(def);
  if (kind === "mindmap") return parseMermaidMindmap(def);
  if (kind === "flowchart") return parseMermaidFlowchart(def);
  return null;
}

export function serializeMermaidBuilderModel(model: MermaidBuilderModel | null | undefined): string {
  if (!model) return "";
  if (model.type === "pie") return serializeMermaidPie(model);
  if (model.type === "mindmap") return serializeMermaidMindmap(model);
  return serializeMermaidFlowchart(model);
}
