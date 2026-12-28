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

export function extractMermaidDef(raw: string): string | null {
  const trimmed = String(raw ?? "").trim();
  const match = trimmed.match(/^```mermaid[ \t]*\r?\n([\s\S]*?)\r?\n```$/i);
  if (match) return match[1].trim();
  const inlineMatch = trimmed.match(/^```mermaid[ \t]*([\s\S]*?)```$/i);
  if (inlineMatch) return inlineMatch[1].trim();
  return null;
}

export function wrapMermaidFence(def: string): string {
  return `\`\`\`mermaid\n${String(def ?? "").trim()}\n\`\`\``;
}

export function getMermaidDiagramTitle(model: MermaidBuilderModel | null, rawDef = ""): string {
  const kind = model?.type ?? detectMermaidDiagramType(rawDef);
  if (kind === "pie") return "Pie chart";
  if (kind === "mindmap") return "Mindmap";
  if (kind === "flowchart") return "Flowchart";
  return "Diagram";
}

export interface MermaidDraftState {
  origDef: string;
  rawDef: string;
  model: MermaidBuilderModel | null;
  rawMode: boolean;
}

export function createMermaidDraftState(def: string): MermaidDraftState {
  const cleanDef = String(def ?? "").trim();
  const parsed = parseMermaidBuilderModel(cleanDef);
  return {
    origDef: cleanDef,
    rawDef: cleanDef,
    model: parsed,
    rawMode: !parsed
  };
}

export function getMermaidDraftDef(draft: MermaidDraftState): string {
  if (draft.rawMode || !draft.model) return draft.rawDef;
  return serializeMermaidBuilderModel(draft.model);
}

export function switchMermaidDraftMode(draft: MermaidDraftState): {
  draft: MermaidDraftState;
  error: string;
} {
  if (!draft.rawMode) {
    return {
      draft: {
        ...draft,
        rawDef: getMermaidDraftDef(draft),
        rawMode: true
      },
      error: ""
    };
  }
  const reparsed = parseMermaidBuilderModel(draft.rawDef);
  if (!reparsed) {
    return {
      draft,
      error: "This diagram uses custom syntax. Stay in Raw code mode to edit it."
    };
  }
  return {
    draft: {
      ...draft,
      model: reparsed,
      rawMode: false
    },
    error: ""
  };
}
