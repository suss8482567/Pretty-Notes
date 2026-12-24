/**
 * Pure visual diagram builders (parse, mutate, serialize) for Mermaid
 * Pie charts, Mindmaps, and linear Flowcharts. Zero DOM dependencies.
 */

let nextNodeId = 1;
function makeId(prefix = "n") {
  return `${prefix}_${nextNodeId++}_${Math.random().toString(36).slice(2, 5)}`;
}

/**
 * Strips quotes/newlines that could break Mermaid syntax inside quoted labels.
 */
function sanitizeQuotedLabel(val, fallback = "Item") {
  const clean = String(val ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/"/g, "'")
    .trim();
  return clean || fallback;
}

/**
 * Strips brackets/newlines that conflict with Mermaid flowchart or mindmap syntax.
 */
function sanitizeNodeLabel(val, fallback = "Step") {
  const clean = String(val ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/[\[\]{}()<>|"`]/g, "")
    .trim();
  return clean || fallback;
}

export function detectMermaidDiagramType(def) {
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

/* ---------- Pie Chart ---------- */

export function parseMermaidPie(def) {
  const rawLines = String(def ?? "").split(/\r?\n/);
  let started = false;
  let showData = true;
  let title = "";
  const slices = [];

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
    slices.push({
      id: makeId("pie"),
      label: mSlice[1],
      value
    });
  }

  if (!started) return null;
  if (!slices.length) {
    slices.push({ id: makeId("pie"), label: "Part A", value: 60 });
    slices.push({ id: makeId("pie"), label: "Part B", value: 40 });
  }
  return {
    type: "pie",
    showData,
    title,
    slices
  };
}

export function serializeMermaidPie(model) {
  const showData = model?.showData !== false;
  const header = showData ? "pie showData" : "pie";
  const lines = [header];
  const title = String(model?.title ?? "").replace(/[\r\n]+/g, " ").trim();
  if (title) lines.push(`  title ${title}`);
  const slices = Array.isArray(model?.slices) && model.slices.length
    ? model.slices
    : [{ label: "Part A", value: 60 }, { label: "Part B", value: 40 }];
  for (const s of slices) {
    const label = sanitizeQuotedLabel(s.label, "Slice");
    const num = Number(s.value);
    const safeVal = Number.isFinite(num) && num >= 0 ? num : 0;
    lines.push(`  "${label}" : ${safeVal}`);
  }
  return lines.join("\n");
}

export function getPiePercentages(slices) {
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

/* ---------- Mindmap ---------- */

function unwrapMindmapRoot(text) {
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

export function parseMermaidMindmap(def) {
  const rawLines = String(def ?? "").split(/\r?\n/);
  const content = [];
  let started = false;

  for (const rawLine of rawLines) {
    if (!rawLine.trim() || rawLine.trim().startsWith("%%")) continue;
    if (!started) {
      if (!/^mindmap$/i.test(rawLine.trim())) return null;
      started = true;
      continue;
    }
    const expanded = rawLine.replace(/\t/g, "  ");
    const indent = (expanded.match(/^[ ]*/) || [""])[0].length;
    content.push({ indent, text: expanded.trim() });
  }

  if (!started) return null;
  if (!content.length) {
    return {
      type: "mindmap",
      root: "Main idea",
      nodes: [
        { id: makeId("mm"), label: "Topic A", depth: 1 },
        { id: makeId("mm"), label: "Topic B", depth: 1 }
      ]
    };
  }

  const rootIndent = content[0].indent;
  const root = unwrapMindmapRoot(content[0].text) || "Main idea";
  const nodes = [];
  // Track indent stack to preserve clean logical depth even with 2/3/4-space source files
  const indentStack = [rootIndent];

  for (let i = 1; i < content.length; i++) {
    const { indent, text } = content[i];
    if (indent <= rootIndent) {
      // Treat stray root-level items as top-level branches so nothing is lost
      nodes.push({ id: makeId("mm"), label: unwrapMindmapRoot(text) || text, depth: 1 });
      indentStack.length = 1;
      continue;
    }
    while (indentStack.length > 1 && indent <= indentStack[indentStack.length - 1]) {
      indentStack.pop();
    }
    const depth = Math.min(4, indentStack.length);
    indentStack.push(indent);
    nodes.push({ id: makeId("mm"), label: unwrapMindmapRoot(text) || text, depth });
  }

  return {
    type: "mindmap",
    root,
    nodes
  };
}

export function serializeMermaidMindmap(model) {
  const root = sanitizeNodeLabel(model?.root, "Main idea");
  const lines = ["mindmap", `  root((${root}))`];
  const nodes = Array.isArray(model?.nodes) ? model.nodes : [];
  let prevDepth = 0;
  for (const n of nodes) {
    // Clamp jumps > +1 so Mermaid never throws an indentation hierarchy error
    const rawDepth = Number(n?.depth) || 1;
    const clampedDepth = Math.max(1, Math.min(4, Math.min(rawDepth, prevDepth + 1)));
    prevDepth = clampedDepth;
    const pad = "  ".repeat(clampedDepth + 1);
    lines.push(`${pad}${sanitizeNodeLabel(n?.label, "Branch")}`);
  }
  return lines.join("\n");
}

export function mutateMindmapIndent(nodes, idx, delta) {
  const list = (nodes || []).map(n => ({ ...n }));
  if (idx < 0 || idx >= list.length) return list;
  const maxAllowed = idx === 0 ? 1 : Math.min(4, list[idx - 1].depth + 1);
  const nextDepth = Math.max(1, Math.min(maxAllowed, list[idx].depth + delta));
  list[idx].depth = nextDepth;
  return list;
}

export function mutateMindmapAddSibling(nodes, idx, label = "New topic") {
  const list = (nodes || []).map(n => ({ ...n }));
  if (idx < 0 || idx >= list.length) {
    list.push({ id: makeId("mm"), label, depth: 1 });
    return { nodes: list, insertedIndex: list.length - 1 };
  }
  const targetDepth = list[idx].depth;
  let insertAt = idx + 1;
  while (insertAt < list.length && list[insertAt].depth > targetDepth) {
    insertAt++;
  }
  list.splice(insertAt, 0, { id: makeId("mm"), label, depth: targetDepth });
  return { nodes: list, insertedIndex: insertAt };
}

export function mutateMindmapAddChild(nodes, idx, label = "Subtopic") {
  const list = (nodes || []).map(n => ({ ...n }));
  if (idx < 0 || idx >= list.length) {
    list.push({ id: makeId("mm"), label, depth: 1 });
    return { nodes: list, insertedIndex: list.length - 1 };
  }
  const childDepth = Math.min(4, list[idx].depth + 1);
  list.splice(idx + 1, 0, { id: makeId("mm"), label, depth: childDepth });
  return { nodes: list, insertedIndex: idx + 1 };
}

/* ---------- Flowchart ---------- */

function parseFlowchartNodeToken(tok) {
  const t = tok.trim();
  const patterns = [
    { shape: "stadium", re: /^([A-Za-z0-9_-]+)\(\[(.*)\]\)$/ },
    { shape: "diamond", re: /^([A-Za-z0-9_-]+)\{(.*)\}$/ },
    { shape: "rect", re: /^([A-Za-z0-9_-]+)\[(.*)\]$/ },
    { shape: "stadium", re: /^([A-Za-z0-9_-]+)\((.*)\)$/ }
  ];
  for (const p of patterns) {
    const m = t.match(p.re);
    if (m) return { key: m[1], shape: p.shape, label: m[2].trim() };
  }
  if (/^[A-Za-z0-9_-]+$/.test(t)) {
    return { key: t, shape: null, label: null };
  }
  return null;
}

/**
 * Parses simple linear Mermaid flowcharts into editable step cards.
 * Returns null for branching/multi-edge graphs so they open cleanly in Raw code mode.
 */
export function parseMermaidFlowchart(def) {
  const rawLines = String(def ?? "").split(/\r?\n/);
  const lines = rawLines.map(l => l.trim()).filter(l => l && !l.startsWith("%%"));
  if (!lines.length) return null;

  const headM = lines[0].match(/^(?:flowchart|graph)\s+(TD|TB|BT|RL|LR)$/i);
  if (!headM) return null;
  const rawDir = headM[1].toUpperCase();
  const direction = rawDir === "LR" ? "LR" : "TD";

  const nodesByKey = new Map();
  const edges = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    // Support A --> B or A -->|label| B
    const edgeM = line.match(/^(.+?)\s*--?>\s*(?:\|([^|]*)\|\s*)?(.+)$/);
    if (!edgeM) return null;
    const fromTok = parseFlowchartNodeToken(edgeM[1]);
    const toTok = parseFlowchartNodeToken(edgeM[3]);
    if (!fromTok || !toTok) return null;

    const register = tok => {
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
    edges.push({
      from: fromTok.key,
      to: toTok.key,
      edgeLabel: (edgeM[2] || "").trim()
    });
  }

  // Only accept linear chains (every node has at most 1 outgoing edge)
  const outCount = new Map();
  const inCount = new Map();
  const nextEdgeByFrom = new Map();
  for (const e of edges) {
    outCount.set(e.from, (outCount.get(e.from) || 0) + 1);
    inCount.set(e.to, (inCount.get(e.to) || 0) + 1);
    if (outCount.get(e.from) > 1 || inCount.get(e.to) > 1) return null;
    nextEdgeByFrom.set(e.from, e);
  }

  if (!edges.length) {
    return {
      type: "flowchart",
      direction,
      steps: [
        { id: makeId("fc"), shape: "stadium", label: "Start", edgeLabel: "" },
        { id: makeId("fc"), shape: "rect", label: "Step", edgeLabel: "" },
        { id: makeId("fc"), shape: "stadium", label: "Done", edgeLabel: "" }
      ]
    };
  }

  // Find chain start (node with indegree 0)
  const keys = [...nodesByKey.keys()];
  const startKey = keys.find(k => !inCount.get(k));
  if (!startKey) return null;

  const steps = [];
  const visited = new Set();
  let curKey = startKey;
  while (curKey && !visited.has(curKey)) {
    visited.add(curKey);
    const node = nodesByKey.get(curKey);
    const edge = nextEdgeByFrom.get(curKey);
    steps.push({
      id: makeId("fc"),
      shape: node.shape,
      label: node.label,
      edgeLabel: edge?.edgeLabel || ""
    });
    curKey = edge?.to || null;
  }

  if (steps.length !== nodesByKey.size) return null;
  return {
    type: "flowchart",
    direction,
    steps
  };
}

function formatFlowchartNode(key, shape, label) {
  const safeLabel = sanitizeNodeLabel(label, "Step");
  if (shape === "stadium") return `${key}([${safeLabel}])`;
  if (shape === "diamond") return `${key}{${safeLabel}}`;
  return `${key}[${safeLabel}]`;
}

export function serializeMermaidFlowchart(model) {
  const dir = model?.direction === "LR" ? "LR" : "TD";
  const steps = Array.isArray(model?.steps) && model.steps.length
    ? model.steps
    : [{ shape: "stadium", label: "Start", edgeLabel: "" }];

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

export function moveFlowchartStep(steps, idx, delta) {
  const list = (steps || []).map(s => ({ ...s }));
  const target = idx + delta;
  if (idx < 0 || idx >= list.length || target < 0 || target >= list.length) return list;
  const [moved] = list.splice(idx, 1);
  list.splice(target, 0, moved);
  return list;
}

export function parseMermaidBuilderModel(def) {
  const kind = detectMermaidDiagramType(def);
  if (kind === "pie") return parseMermaidPie(def);
  if (kind === "mindmap") return parseMermaidMindmap(def);
  if (kind === "flowchart") return parseMermaidFlowchart(def);
  return null;
}

export function serializeMermaidBuilderModel(model) {
  if (!model) return "";
  if (model.type === "pie") return serializeMermaidPie(model);
  if (model.type === "mindmap") return serializeMermaidMindmap(model);
  if (model.type === "flowchart") return serializeMermaidFlowchart(model);
  return "";
}
