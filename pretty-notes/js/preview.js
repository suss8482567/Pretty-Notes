import { MARKED_CDN, MERMAID_CDN, PURIFY_CDN } from "./constants.js";
import { downloadText } from "./storage.js";

let previewLibsPromise = null;
let currentMermaidTheme = null;

function getResolvedIsDark() {
  const meta = document.querySelector('meta[name="color-scheme"]')?.content;
  if (meta === "dark") return true;
  if (meta === "light") return false;
  return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches);
}

function getResolvedPalette() {
  const p = document.documentElement?.dataset?.palette;
  return p === "slate" || p === "contrast" ? p : "paper";
}

function getMermaidThemeVars(palette, isDark) {
  const fontFamily = "Source Sans 3, ui-sans-serif, sans-serif";
  if (palette === "slate") {
    return isDark ? {
      darkMode: true,
      background: "#161f2b",
      mainBkg: "#233042",
      nodeBkg: "#233042",
      nodeBorder: "#566b87",
      primaryColor: "#233042",
      primaryTextColor: "#e4ebf2",
      primaryBorderColor: "#566b87",
      secondaryColor: "#29394f",
      secondaryTextColor: "#e4ebf2",
      secondaryBorderColor: "#566b87",
      tertiaryColor: "#1d2736",
      tertiaryTextColor: "#e4ebf2",
      tertiaryBorderColor: "#465872",
      lineColor: "#9aa8bc",
      defaultLinkColor: "#9aa8bc",
      edgeLabelBackground: "#161f2b",
      textColor: "#e4ebf2",
      cScale0: "#28374c",
      cScale1: "#233240",
      cScale2: "#2c3648",
      cScale3: "#25363a",
      cScale4: "#323548",
      cScale5: "#242e3d",
      cScaleLabel0: "#e4ebf2",
      cScaleLabel1: "#e4ebf2",
      cScaleLabel2: "#e4ebf2",
      cScaleLabel3: "#e4ebf2",
      cScaleLabel4: "#e4ebf2",
      cScaleLabel5: "#e4ebf2",
      pie1: "#5b79a3",
      pie2: "#4d7c74",
      pie3: "#7c6ea8",
      pie4: "#947b54",
      pie5: "#5b6f8a",
      pie6: "#708564",
      fontFamily
    } : {
      darkMode: false,
      background: "#ffffff",
      mainBkg: "#eef2f7",
      nodeBkg: "#eef2f7",
      nodeBorder: "#8e9eb3",
      primaryColor: "#eef2f7",
      primaryTextColor: "#151e29",
      primaryBorderColor: "#8e9eb3",
      secondaryColor: "#e3e9f2",
      secondaryTextColor: "#151e29",
      secondaryBorderColor: "#8e9eb3",
      tertiaryColor: "#f4f6fa",
      tertiaryTextColor: "#151e29",
      tertiaryBorderColor: "#b8c3d4",
      lineColor: "#5b6878",
      defaultLinkColor: "#5b6878",
      edgeLabelBackground: "#ffffff",
      textColor: "#151e29",
      cScale0: "#dce4ef",
      cScale1: "#e6ecf3",
      cScale2: "#dfe8e5",
      cScale3: "#e8e6f0",
      cScale4: "#eee9e1",
      cScale5: "#e2e6ec",
      cScaleLabel0: "#151e29",
      cScaleLabel1: "#151e29",
      cScaleLabel2: "#151e29",
      cScaleLabel3: "#151e29",
      cScaleLabel4: "#151e29",
      cScaleLabel5: "#151e29",
      pie1: "#47658f",
      pie2: "#4d7c74",
      pie3: "#6b5f8e",
      pie4: "#8a714b",
      pie5: "#687a90",
      pie6: "#5e7556",
      fontFamily
    };
  }
  if (palette === "contrast") {
    return isDark ? {
      darkMode: true,
      background: "#12161f",
      mainBkg: "#1e2536",
      nodeBkg: "#1e2536",
      nodeBorder: "#5c6c87",
      primaryColor: "#1e2536",
      primaryTextColor: "#f5f7fa",
      primaryBorderColor: "#5c6c87",
      secondaryColor: "#252d40",
      secondaryTextColor: "#f5f7fa",
      secondaryBorderColor: "#5c6c87",
      tertiaryColor: "#181e2b",
      tertiaryTextColor: "#f5f7fa",
      tertiaryBorderColor: "#3c475c",
      lineColor: "#aab4c4",
      defaultLinkColor: "#aab4c4",
      edgeLabelBackground: "#12161f",
      textColor: "#f5f7fa",
      cScale0: "#222a3d",
      cScale1: "#273044",
      cScale2: "#1f2e33",
      cScale3: "#2b283f",
      cScale4: "#302b24",
      cScale5: "#1d2433",
      cScaleLabel0: "#f5f7fa",
      cScaleLabel1: "#f5f7fa",
      cScaleLabel2: "#f5f7fa",
      cScaleLabel3: "#f5f7fa",
      cScaleLabel4: "#f5f7fa",
      cScaleLabel5: "#f5f7fa",
      pie1: "#6482b0",
      pie2: "#508a80",
      pie3: "#8273b0",
      pie4: "#a38554",
      pie5: "#6c7a92",
      pie6: "#738f67",
      fontFamily
    } : {
      darkMode: false,
      background: "#ffffff",
      mainBkg: "#f0f2f5",
      nodeBkg: "#f0f2f5",
      nodeBorder: "#6e7785",
      primaryColor: "#f0f2f5",
      primaryTextColor: "#0a0c10",
      primaryBorderColor: "#6e7785",
      secondaryColor: "#e4e7ec",
      secondaryTextColor: "#0a0c10",
      secondaryBorderColor: "#6e7785",
      tertiaryColor: "#f8f9fb",
      tertiaryTextColor: "#0a0c10",
      tertiaryBorderColor: "#98a2b3",
      lineColor: "#434b57",
      defaultLinkColor: "#434b57",
      edgeLabelBackground: "#ffffff",
      textColor: "#0a0c10",
      cScale0: "#e3e6ec",
      cScale1: "#ebeef2",
      cScale2: "#e1ece8",
      cScale3: "#ebe8f2",
      cScale4: "#efeae2",
      cScale5: "#dde2ea",
      cScaleLabel0: "#0a0c10",
      cScaleLabel1: "#0a0c10",
      cScaleLabel2: "#0a0c10",
      cScaleLabel3: "#0a0c10",
      cScaleLabel4: "#0a0c10",
      cScaleLabel5: "#0a0c10",
      pie1: "#3d557a",
      pie2: "#3f6e66",
      pie3: "#5c5080",
      pie4: "#7d643d",
      pie5: "#556275",
      pie6: "#4e6648",
      fontFamily
    };
  }
  // Default warm archival Paper palette
  return isDark ? {
    darkMode: true,
    background: "#1d1d1b",
    mainBkg: "#2c2a25",
    nodeBkg: "#2c2a25",
    nodeBorder: "#666157",
    primaryColor: "#2c2a25",
    primaryTextColor: "#eae7df",
    primaryBorderColor: "#666157",
    secondaryColor: "#34312b",
    secondaryTextColor: "#eae7df",
    secondaryBorderColor: "#666157",
    tertiaryColor: "#252420",
    tertiaryTextColor: "#eae7df",
    tertiaryBorderColor: "#49463f",
    lineColor: "#a8a296",
    defaultLinkColor: "#a8a296",
    edgeLabelBackground: "#1d1d1b",
    textColor: "#eae7df",
    cScale0: "#35322b",
    cScale1: "#2a332d",
    cScale2: "#2c313b",
    cScale3: "#382f2b",
    cScale4: "#322e38",
    cScale5: "#2b2a26",
    cScaleLabel0: "#eae7df",
    cScaleLabel1: "#eae7df",
    cScaleLabel2: "#eae7df",
    cScaleLabel3: "#eae7df",
    cScaleLabel4: "#eae7df",
    cScaleLabel5: "#eae7df",
    pie1: "#8f7a58",
    pie2: "#657d69",
    pie3: "#687a91",
    pie4: "#94685e",
    pie5: "#7b6e8a",
    pie6: "#7c776c",
    fontFamily
  } : {
    darkMode: false,
    background: "#fdfcf9",
    mainBkg: "#f1ede4",
    nodeBkg: "#f1ede4",
    nodeBorder: "#a69e8e",
    primaryColor: "#f1ede4",
    primaryTextColor: "#1a1917",
    primaryBorderColor: "#a69e8e",
    secondaryColor: "#e7e1d4",
    secondaryTextColor: "#1a1917",
    secondaryBorderColor: "#a69e8e",
    tertiaryColor: "#f6f3ec",
    tertiaryTextColor: "#1a1917",
    tertiaryBorderColor: "#c7bfae",
    lineColor: "#615e57",
    defaultLinkColor: "#615e57",
    edgeLabelBackground: "#fdfcf9",
    textColor: "#1a1917",
    cScale0: "#e6dfd1",
    cScale1: "#e2e7df",
    cScale2: "#e1e5ec",
    cScale3: "#ede2dc",
    cScale4: "#e7e2eb",
    cScale5: "#ece8df",
    cScaleLabel0: "#1a1917",
    cScaleLabel1: "#1a1917",
    cScaleLabel2: "#1a1917",
    cScaleLabel3: "#1a1917",
    cScaleLabel4: "#1a1917",
    cScaleLabel5: "#1a1917",
    pie1: "#736144",
    pie2: "#4d6653",
    pie3: "#4f6278",
    pie4: "#7d5148",
    pie5: "#625673",
    pie6: "#635f56",
    fontFamily
  };
}

export function pruneMermaidErrorNodes(knownId = "") {
  if (typeof document === "undefined") return;
  if (knownId) {
    document.getElementById(knownId)?.remove();
    document.getElementById(`d${knownId}`)?.remove();
  }
  document.querySelectorAll('body > svg[id^="mmd-"], body > div[id^="dmmd-"], body > svg[aria-roledescription="error"]').forEach(el => {
    el.remove();
  });
}

function getMermaidInitConfig(palette, isDark, { standaloneExport = false } = {}) {
  const vars = getMermaidThemeVars(palette, isDark);
  const fontFamily = standaloneExport
    ? "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    : vars.fontFamily;
  return {
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    theme: "base",
    mindmap: { padding: 20, useMaxWidth: !standaloneExport },
    flowchart: { padding: 14, curve: "basis", htmlLabels: !standaloneExport },
    themeVariables: { ...vars, fontFamily }
  };
}

export async function getPreviewLibs() {
  if (!previewLibsPromise) {
    previewLibsPromise = (async () => {
      const [{ marked }, { default: DOMPurify }, { default: mermaid }] = await Promise.all([
        import(/* @vite-ignore */ MARKED_CDN),
        import(/* @vite-ignore */ PURIFY_CDN),
        import(/* @vite-ignore */ MERMAID_CDN)
      ]);
      return { marked, DOMPurify, mermaid };
    })();
  }
  const libs = await previewLibsPromise;
  const isDark = getResolvedIsDark();
  const palette = getResolvedPalette();
  const targetTheme = `${palette}:${isDark ? "dark" : "light"}`;
  if (currentMermaidTheme !== targetTheme) {
    libs.mermaid.initialize(getMermaidInitConfig(palette, isDark));
    currentMermaidTheme = targetTheme;
  }
  return libs;
}

const MERMAID_SVG_PURIFY_OPTS = {
  USE_PROFILES: { svg: true, svgFilters: true, html: true },
  ADD_TAGS: ["foreignObject"],
  ADD_ATTR: ["xmlns"],
  HTML_INTEGRATION_POINTS: { foreignobject: true }
};

export function getShortMermaidError(err) {
  const raw = String(err?.message || err || "Invalid diagram syntax");
  const firstLine = raw.split(/\r?\n/).find(l => l.trim()) || raw;
  return firstLine.replace(/^Parse error on line \d+:?/i, match => match.trim()).slice(0, 140);
}

/**
 * Validates Mermaid syntax without leaving stray error SVGs on document.body.
 */
export async function validateMermaidSyntax(def) {
  const text = String(def ?? "").trim();
  if (!text) return { valid: false, message: "Diagram code is empty." };
  const { mermaid } = await getPreviewLibs();
  try {
    if (typeof mermaid.parse === "function") {
      await mermaid.parse(text, { suppressErrors: false });
    } else {
      const tempId = `mmd-val-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      try {
        await mermaid.render(tempId, text);
      } finally {
        pruneMermaidErrorNodes(tempId);
      }
    }
    return { valid: true, message: "" };
  } catch (err) {
    pruneMermaidErrorNodes();
    return { valid: false, message: getShortMermaidError(err) };
  }
}

/**
 * Renders a Mermaid definition safely, sanitizing the SVG and pruning any leaked error nodes.
 */
export async function renderMermaidSvgSafe(idPrefix, def) {
  const { mermaid, DOMPurify } = await getPreviewLibs();
  const renderId = `mmd-${idPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  try {
    const { svg } = await mermaid.render(renderId, String(def ?? "").trim());
    return DOMPurify.sanitize(svg, MERMAID_SVG_PURIFY_OPTS);
  } finally {
    pruneMermaidErrorNodes(renderId);
  }
}

/**
 * Builds a portable standalone SVG string with pure SVG text labels (no foreignObject dependency),
 * explicit background fill, palette-matched high-contrast colors, and generous viewBox padding.
 */
export async function exportStandaloneMermaidSvg(def, filename = "diagram.svg") {
  const text = String(def ?? "").trim();
  if (!text) return false;
  const { mermaid, DOMPurify } = await getPreviewLibs();
  const isDark = getResolvedIsDark();
  const palette = getResolvedPalette();
  const vars = getMermaidThemeVars(palette, isDark);
  const exportId = `mmd-exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let rawSvg = "";
  try {
    mermaid.initialize(getMermaidInitConfig(palette, isDark, { standaloneExport: true }));
    const res = await mermaid.render(exportId, text);
    rawSvg = res?.svg || "";
  } finally {
    pruneMermaidErrorNodes(exportId);
    mermaid.initialize(getMermaidInitConfig(palette, isDark));
    currentMermaidTheme = `${palette}:${isDark ? "dark" : "light"}`;
  }

  if (!rawSvg) return false;
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawSvg, "image/svg+xml");
  const svgEl = doc.querySelector("svg");
  if (!svgEl) return false;

  svgEl.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const vbAttr = svgEl.getAttribute("viewBox");
  let bgX = 0;
  let bgY = 0;
  let bgW = 800;
  let bgH = 600;
  if (vbAttr) {
    const parts = vbAttr.split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite)) {
      const pad = 24;
      bgX = parts[0] - pad;
      bgY = parts[1] - pad;
      bgW = Math.max(1, parts[2] + pad * 2);
      bgH = Math.max(1, parts[3] + pad * 2);
      svgEl.setAttribute("viewBox", `${bgX} ${bgY} ${bgW} ${bgH}`);
      svgEl.setAttribute("width", String(Math.round(bgW)));
      svgEl.setAttribute("height", String(Math.round(bgH)));
    }
  }
  svgEl.removeAttribute("style");
  svgEl.setAttribute("font-family", "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif");

  // Insert explicit background rect as first child for dark/light viewers
  const bgRect = doc.createElementNS("http://www.w3.org/2000/svg", "rect");
  bgRect.setAttribute("x", String(bgX));
  bgRect.setAttribute("y", String(bgY));
  bgRect.setAttribute("width", String(bgW));
  bgRect.setAttribute("height", String(bgH));
  bgRect.setAttribute("rx", "12");
  bgRect.setAttribute("fill", vars.background);
  svgEl.insertBefore(bgRect, svgEl.firstChild);

  const safeOut = DOMPurify.sanitize(svgEl.outerHTML, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_ATTR: ["xmlns", "viewBox", "font-family"]
  });
  downloadText(filename, `<?xml version="1.0" encoding="UTF-8"?>\n${safeOut}`, "image/svg+xml");
  return true;
}

export const RICH_SANITIZE_OPTIONS = {
  ADD_TAGS: ["mark", "u", "s"],
  ADD_ATTR: ["align", "data-indent", "data-checked"]
};

export function preprocessRichMarkdown(md) {
  const lines = (md || "").replace(/^[\u200B-\u200F\uFEFF]/, "").split("\n");
  let inFence = false;
  return lines.map(line => {
    if (/^[ \t]*```/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    // Transform ==highlight== outside inline code spans
    const parts = line.split(/(`[^`]*`)/g);
    return parts.map((part, idx) => {
      if (idx % 2 === 1) return part;
      return part.replace(/==([^\n=](?:[^\n]*?[^\n=])?)==/g, "<mark>$1</mark>");
    }).join("");
  }).join("\n");
}

export async function renderMarkdownInto(container, mdText, emptyHandlers = null) {
  const trimmed = (mdText || "").trim();
  if (!trimmed) {
    if (emptyHandlers) {
      container.innerHTML = `
        <div class="empty-preview">
          <h2>Empty note</h2>
          <p>Write in Markdown or start with a template.</p>
          <div class="row">
            <button type="button" class="ghost sm empty-tpl-btn">Templates</button>
            <button type="button" class="sm empty-write-btn">Start writing</button>
          </div>
        </div>
      `;
      container.querySelector(".empty-tpl-btn")?.addEventListener("click", emptyHandlers.onOpenTemplates);
      container.querySelector(".empty-write-btn")?.addEventListener("click", emptyHandlers.onFocusEditor);
    } else {
      container.innerHTML = '<p class="muted">Nothing to preview yet</p>';
    }
    return;
  }

  const { marked, DOMPurify } = await getPreviewLibs();
  const clean = DOMPurify.sanitize(marked.parse(preprocessRichMarkdown(mdText || "")), RICH_SANITIZE_OPTIONS);
  container.innerHTML = clean || '<p class="muted">Nothing to preview yet</p>';

  const blocks = [...container.querySelectorAll("pre > code.language-mermaid")];
  for (let i = 0; i < blocks.length; i++) {
    const codeEl = blocks[i];
    const preEl = codeEl.parentElement;
    const def = codeEl.textContent.trim();
    if (!def) continue;
    try {
      const cleanSvg = await renderMermaidSvgSafe(`prev-${i}`, def);
      const wrap = document.createElement("div");
      wrap.className = "mmd-wrap";
      wrap.innerHTML = cleanSvg;
      const dl = document.createElement("button");
      dl.type = "button";
      dl.className = "ghost sm mmd-dl";
      dl.textContent = "Download SVG";
      dl.onclick = () => {
        exportStandaloneMermaidSvg(def, `diagram-${i + 1}.svg`).catch(() => {});
      };
      wrap.appendChild(dl);
      preEl.replaceWith(wrap);
    } catch (err) {
      const errEl = document.createElement("div");
      errEl.className = "mmd-err";
      errEl.textContent = `Check diagram syntax: ${getShortMermaidError(err)}`;
      preEl.after(errEl);
    }
  }
}
