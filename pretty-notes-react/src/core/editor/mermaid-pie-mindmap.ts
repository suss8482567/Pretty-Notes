let nextNodeId = 1;
export function makeMermaidId(prefix = "n"): string {
  return `${prefix}_${nextNodeId++}_${Math.random().toString(36).slice(2, 5)}`;
}

export function sanitizeQuotedLabel(val: unknown, fallback = "Item"): string {
  return (
    String(val ?? "")
      .replace(/[\r\n]+/g, " ")
      .replace(/"/g, "'")
      .trim() || fallback
  );
}

export function sanitizeNodeLabel(val: unknown, fallback = "Step"): string {
  return (
    String(val ?? "")
      .replace(/[\r\n]+/g, " ")
      .replace(/[\[\]{}()<>|"`]/g, "")
      .trim() || fallback
  );
}

export interface PieSlice {
  id: string;
  label: string;
  value: number;
}

export interface MermaidPieModel {
  type: "pie";
  showData: boolean;
  title: string;
  slices: PieSlice[];
}

export interface MindmapNode {
  id: string;
  label: string;
  depth: number;
}

export interface MermaidMindmapModel {
  type: "mindmap";
  root: string;
  nodes: MindmapNode[];
}

export function parseMermaidPie(def: string): MermaidPieModel | null {
  const rawLines = String(def ?? "").split(/\r?\n/);
  let started = false;
  let showData = true;
  let title = "";
  const slices: PieSlice[] = [];

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("%%")) continue;
    if (!started) {
      const mHead = line.match(/^pie(\s+showData)?(?:\s+title\s+(.*))?$/i);
      if (!mHead) return null;
      started = true;
      showData = Boolean(mHead[1]);
      if (mHead[2]) title = mHead[2].trim();
      continue;
    }
    const mTitle = line.match(/^title\s+(.*)$/i);
    if (mTitle) {
      title = mTitle[1].trim();
      continue;
    }
    const mSlice = line.match(/^"([^"]+)"\s*:\s*(-?\d+(?:\.\d+)?)$/);
    if (!mSlice) return null;
    const value = Number(mSlice[2]);
    if (!Number.isFinite(value) || value < 0) return null;
    slices.push({ id: makeMermaidId("pie"), label: mSlice[1], value });
  }

  if (!started) return null;
  if (!slices.length) {
    slices.push({ id: makeMermaidId("pie"), label: "Part A", value: 60 });
    slices.push({ id: makeMermaidId("pie"), label: "Part B", value: 40 });
  }
  return { type: "pie", showData, title, slices };
}

export function serializeMermaidPie(model: Partial<MermaidPieModel> | null | undefined): string {
  const header = model?.showData !== false ? "pie showData" : "pie";
  const lines = [header];
  const title = String(model?.title ?? "").replace(/[\r\n]+/g, " ").trim();
  if (title) lines.push(`  title ${title}`);
  const slices =
    Array.isArray(model?.slices) && model.slices.length
      ? model.slices
      : [{ label: "Part A", value: 60 }, { label: "Part B", value: 40 }];
  for (const s of slices) {
    const label = sanitizeQuotedLabel(s.label, "Slice");
    const num = Number(s.value);
    lines.push(`  "${label}" : ${Number.isFinite(num) && num >= 0 ? num : 0}`);
  }
  return lines.join("\n");
}

export function getPiePercentages(slices: readonly Partial<PieSlice>[]): number[] {
  const list = Array.isArray(slices) ? slices : [];
  const total = list.reduce((sum, s) => {
    const n = Number(s?.value);
    return sum + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);
  if (total <= 0) return list.map(() => 0);
  return list.map(s => {
    const n = Number(s?.value);
    return Number.isFinite(n) && n > 0 ? Math.round((n / total) * 100) : 0;
  });
}

function unwrapMindmapRoot(text: string): string {
  const t = text.trim();
  const patterns = [
    /^root\(\((.*)\)\)$/i,
    /^root\(\[(.*)\]\)$/i,
    /^root\((.*)\)$/i,
    /^root\[(.*)\]$/i,
    /^root\{\{(.*)\}\}$/i,
    /^root\{(.*)\}$/i,
    /^root(.*)$/i,
    /^\(\((.*)\)\)$/,
    /^\((.*)\)$/,
    /^\[(.*)\]$/
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (m) return m[1].trim();
  }
  return t;
}

export function parseMermaidMindmap(def: string): MermaidMindmapModel | null {
  const rawLines = String(def ?? "").split(/\r?\n/);
  const content: Array<{ indent: number; text: string }> = [];
  let started = false;

  for (const rawLine of rawLines) {
    if (!rawLine.trim() || rawLine.trim().startsWith("%%")) continue;
    if (!started) {
      if (!/^mindmap$/i.test(rawLine.trim())) return null;
      started = true;
      continue;
    }
    const expanded = rawLine.replace(/\t/g, "  ");
    content.push({ indent: (expanded.match(/^[ ]*/) || [""])[0].length, text: expanded.trim() });
  }

  if (!started) return null;
  if (!content.length) {
    return {
      type: "mindmap",
      root: "Main idea",
      nodes: [
        { id: makeMermaidId("mm"), label: "Topic A", depth: 1 },
        { id: makeMermaidId("mm"), label: "Topic B", depth: 1 }
      ]
    };
  }

  const rootIndent = content[0].indent;
  const root = unwrapMindmapRoot(content[0].text) || "Main idea";
  const nodes: MindmapNode[] = [];
  const indentStack = [rootIndent];

  for (let i = 1; i < content.length; i++) {
    const { indent, text } = content[i];
    if (indent <= rootIndent) {
      nodes.push({ id: makeMermaidId("mm"), label: unwrapMindmapRoot(text) || text, depth: 1 });
      indentStack.length = 1;
      continue;
    }
    while (indentStack.length > 1 && indent <= indentStack[indentStack.length - 1]) {
      indentStack.pop();
    }
    const depth = Math.min(4, indentStack.length);
    indentStack.push(indent);
    nodes.push({ id: makeMermaidId("mm"), label: unwrapMindmapRoot(text) || text, depth });
  }

  return { type: "mindmap", root, nodes };
}

export function serializeMermaidMindmap(model: Partial<MermaidMindmapModel> | null | undefined): string {
  const lines = ["mindmap", `  root((${sanitizeNodeLabel(model?.root, "Main idea")}))`];
  const nodes = Array.isArray(model?.nodes) ? model.nodes : [];
  let prevDepth = 0;
  for (const n of nodes) {
    const clampedDepth = Math.max(1, Math.min(4, Math.min(Number(n?.depth) || 1, prevDepth + 1)));
    prevDepth = clampedDepth;
    lines.push(`${"  ".repeat(clampedDepth + 1)}${sanitizeNodeLabel(n?.label, "Branch")}`);
  }
  return lines.join("\n");
}

export function mutateMindmapIndent(nodes: readonly MindmapNode[], idx: number, delta: number): MindmapNode[] {
  const list = nodes.map(n => ({ ...n }));
  if (idx < 0 || idx >= list.length) return list;
  const maxAllowed = idx === 0 ? 1 : Math.min(4, list[idx - 1].depth + 1);
  list[idx].depth = Math.max(1, Math.min(maxAllowed, list[idx].depth + delta));
  return list;
}

export function mutateMindmapAddSibling(
  nodes: readonly MindmapNode[],
  idx: number,
  label = "New topic"
): { nodes: MindmapNode[]; insertedIndex: number } {
  const list = nodes.map(n => ({ ...n }));
  if (idx < 0 || idx >= list.length) {
    list.push({ id: makeMermaidId("mm"), label, depth: 1 });
    return { nodes: list, insertedIndex: list.length - 1 };
  }
  const targetDepth = list[idx].depth;
  let insertAt = idx + 1;
  while (insertAt < list.length && list[insertAt].depth > targetDepth) insertAt++;
  list.splice(insertAt, 0, { id: makeMermaidId("mm"), label, depth: targetDepth });
  return { nodes: list, insertedIndex: insertAt };
}

export function mutateMindmapAddChild(
  nodes: readonly MindmapNode[],
  idx: number,
  label = "Subtopic"
): { nodes: MindmapNode[]; insertedIndex: number } {
  const list = nodes.map(n => ({ ...n }));
  if (idx < 0 || idx >= list.length) {
    list.push({ id: makeMermaidId("mm"), label, depth: 1 });
    return { nodes: list, insertedIndex: list.length - 1 };
  }
  const childDepth = Math.min(4, list[idx].depth + 1);
  list.splice(idx + 1, 0, { id: makeMermaidId("mm"), label, depth: childDepth });
  return { nodes: list, insertedIndex: idx + 1 };
}
