import { makeMermaidId, sanitizeNodeLabel } from "./mermaid-pie-mindmap.ts";

export type FlowchartShape = "stadium" | "rect" | "diamond";
export type FlowchartDirection = "TD" | "LR";

export interface FlowchartStep {
  id: string;
  shape: FlowchartShape;
  label: string;
  edgeLabel: string;
}

export interface MermaidFlowchartModel {
  type: "flowchart";
  direction: FlowchartDirection;
  steps: FlowchartStep[];
}

function parseFlowchartNodeToken(tok: string): { key: string; shape: FlowchartShape | null; label: string | null } | null {
  const t = tok.trim();
  const patterns: ReadonlyArray<{ shape: FlowchartShape; re: RegExp }> = [
    { shape: "stadium", re: /^([A-Za-z0-9_-]+)\(\[(.*)\]\)$/ },
    { shape: "diamond", re: /^([A-Za-z0-9_-]+)\{(.*)\}$/ },
    { shape: "rect", re: /^([A-Za-z0-9_-]+)\[(.*)\]$/ },
    { shape: "stadium", re: /^([A-Za-z0-9_-]+)\((.*)\)$/ }
  ];
  for (const p of patterns) {
    const m = t.match(p.re);
    if (m) return { key: m[1], shape: p.shape, label: m[2].trim() };
  }
  return /^[A-Za-z0-9_-]+$/.test(t) ? { key: t, shape: null, label: null } : null;
}

export function parseMermaidFlowchart(def: string): MermaidFlowchartModel | null {
  const lines = String(def ?? "")
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith("%%"));
  if (!lines.length) return null;

  const headM = lines[0].match(/^(?:flowchart|graph)\s+(TD|TB|BT|RL|LR)$/i);
  if (!headM) return null;
  const direction: FlowchartDirection = headM[1].toUpperCase() === "LR" ? "LR" : "TD";

  const nodesByKey = new Map<string, { key: string; shape: FlowchartShape; label: string }>();
  const edges: Array<{ from: string; to: string; edgeLabel: string }> = [];

  for (let i = 1; i < lines.length; i++) {
    const edgeM = lines[i].match(/^(.+?)\s*--?>\s*(?:\|([^|]*)\|\s*)?(.+)$/);
    if (!edgeM) return null;
    const fromTok = parseFlowchartNodeToken(edgeM[1]);
    const toTok = parseFlowchartNodeToken(edgeM[3]);
    if (!fromTok || !toTok) return null;

    const register = (tok: { key: string; shape: FlowchartShape | null; label: string | null }) => {
      const existing = nodesByKey.get(tok.key);
      if (existing) {
        if (tok.shape && tok.label !== null) {
          existing.shape = tok.shape;
          existing.label = tok.label;
        }
      } else {
        nodesByKey.set(tok.key, {
          key: tok.key,
          shape: tok.shape || "rect",
          label: tok.label ?? tok.key
        });
      }
    };

    register(fromTok);
    register(toTok);
    edges.push({ from: fromTok.key, to: toTok.key, edgeLabel: (edgeM[2] || "").trim() });
  }

  const outCount = new Map<string, number>();
  const inCount = new Map<string, number>();
  const nextEdgeByFrom = new Map<string, { from: string; to: string; edgeLabel: string }>();
  for (const e of edges) {
    outCount.set(e.from, (outCount.get(e.from) || 0) + 1);
    inCount.set(e.to, (inCount.get(e.to) || 0) + 1);
    if ((outCount.get(e.from) || 0) > 1 || (inCount.get(e.to) || 0) > 1) return null;
    nextEdgeByFrom.set(e.from, e);
  }

  if (!edges.length) {
    return {
      type: "flowchart",
      direction,
      steps: [
        { id: makeMermaidId("fc"), shape: "stadium", label: "Start", edgeLabel: "" },
        { id: makeMermaidId("fc"), shape: "rect", label: "Step", edgeLabel: "" },
        { id: makeMermaidId("fc"), shape: "stadium", label: "Done", edgeLabel: "" }
      ]
    };
  }

  const startKey = [...nodesByKey.keys()].find(k => !inCount.get(k));
  if (!startKey) return null;

  const steps: FlowchartStep[] = [];
  const visited = new Set<string>();
  let curKey: string | null = startKey;
  while (curKey && !visited.has(curKey)) {
    visited.add(curKey);
    const node = nodesByKey.get(curKey)!;
    const edge = nextEdgeByFrom.get(curKey);
    steps.push({
      id: makeMermaidId("fc"),
      shape: node.shape,
      label: node.label,
      edgeLabel: edge?.edgeLabel || ""
    });
    curKey = edge?.to || null;
  }

  return steps.length === nodesByKey.size ? { type: "flowchart", direction, steps } : null;
}

function formatFlowchartNode(key: string, shape: FlowchartShape, label: string): string {
  const safeLabel = sanitizeNodeLabel(label, "Step");
  if (shape === "stadium") return `${key}([${safeLabel}])`;
  if (shape === "diamond") return `${key}{${safeLabel}}`;
  return `${key}[${safeLabel}]`;
}

export function serializeMermaidFlowchart(model: Partial<MermaidFlowchartModel> | null | undefined): string {
  const dir: FlowchartDirection = model?.direction === "LR" ? "LR" : "TD";
  const steps =
    Array.isArray(model?.steps) && model.steps.length
      ? model.steps
      : [{ shape: "stadium" as const, label: "Start", edgeLabel: "" }];

  const lines = [`flowchart ${dir}`];
  if (steps.length === 1) {
    lines.push(`  ${formatFlowchartNode("S1", steps[0].shape, steps[0].label)}`);
    return lines.join("\n");
  }
  for (let i = 0; i < steps.length - 1; i++) {
    const a = steps[i];
    const b = steps[i + 1];
    const edgeLabel = sanitizeNodeLabel(a.edgeLabel, "");
    const arrow = edgeLabel ? `-->|${edgeLabel}|` : "-->";
    const fromExpr = i === 0 ? formatFlowchartNode(`S${i + 1}`, a.shape, a.label) : `S${i + 1}`;
    const toExpr = formatFlowchartNode(`S${i + 2}`, b.shape, b.label);
    lines.push(`  ${fromExpr} ${arrow} ${toExpr}`);
  }
  return lines.join("\n");
}

export function moveFlowchartStep(steps: readonly FlowchartStep[], idx: number, delta: number): FlowchartStep[] {
  const list = steps.map(s => ({ ...s }));
  const target = idx + delta;
  if (idx < 0 || idx >= list.length || target < 0 || target >= list.length) return list;
  const [moved] = list.splice(idx, 1);
  list.splice(target, 0, moved);
  return list;
}
