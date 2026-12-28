import { marked } from "marked";
import DOMPurify from "dompurify";
import mermaid from "mermaid";
import { createLruCache } from "../data/html.ts";
import { downloadText } from "../storage/adapter.ts";
import type { PaletteId } from "../storage/keys.ts";
import {
  getMermaidInitConfig,
  getMermaidThemeVars,
  getShortMermaidError,
  MERMAID_SVG_PURIFY_OPTS,
  RICH_SANITIZE_OPTIONS
} from "./mermaid-theme.ts";

export { getMermaidInitConfig, getMermaidThemeVars, getShortMermaidError, RICH_SANITIZE_OPTIONS };

let currentMermaidTheme = "";
const svgCache = createLruCache<string, string>(48);

export function clearMermaidSvgCache(): void {
  svgCache.clear();
}

export function getResolvedIsDark(): boolean {
  if (typeof document === "undefined") return false;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content;
  if (meta === "dark") return true;
  if (meta === "light") return false;
  return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches);
}

export function getResolvedPalette(): PaletteId {
  if (typeof document === "undefined") return "paper";
  const p = document.documentElement?.dataset?.palette;
  return p === "slate" || p === "contrast" ? p : "paper";
}

function ensureMermaidTheme(palette = getResolvedPalette(), isDark = getResolvedIsDark()): string {
  const key = `${palette}:${isDark ? "dark" : "light"}`;
  if (currentMermaidTheme !== key) {
    mermaid.initialize(getMermaidInitConfig(palette, isDark));
    currentMermaidTheme = key;
  }
  return key;
}

export function pruneMermaidErrorNodes(knownId = ""): void {
  if (typeof document === "undefined") return;
  if (knownId) {
    document.getElementById(knownId)?.remove();
    document.getElementById(`d${knownId}`)?.remove();
  }
  document
    .querySelectorAll('body > svg[id^="mmd-"], body > div[id^="dmmd-"], body > svg[aria-roledescription="error"]')
    .forEach(el => el.remove());
}

export function preprocessRichMarkdown(md: string): string {
  const lines = (md || "").replace(/^[\u200B-\u200F\uFEFF]/, "").split("\n");
  let inFence = false;
  return lines
    .map(line => {
      if (/^[ \t]*```/.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence) return line;
      return line
        .split(/(`[^`]*`)/g)
        .map((part, idx) =>
          idx % 2 === 1 ? part : part.replace(/==([^\n=](?:[^\n]*?[^\n=])?)==/g, "<mark>$1</mark>")
        )
        .join("");
    })
    .join("\n");
}

export function renderMarkdownToSafeHtml(md: string): string {
  const rawHtml = marked.parse(preprocessRichMarkdown(md || ""), { async: false });
  return DOMPurify.sanitize(rawHtml, RICH_SANITIZE_OPTIONS);
}

export function tokenizeMarkdown(md: string) {
  return marked.lexer(md || "");
}

export async function validateMermaidSyntax(def: string): Promise<{ valid: boolean; message: string }> {
  const text = String(def ?? "").trim();
  if (!text) return { valid: false, message: "Diagram code is empty." };
  ensureMermaidTheme();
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

export async function renderMermaidSvgSafe(
  idPrefix: string,
  def: string,
  { palette = getResolvedPalette(), isDark = getResolvedIsDark(), useCache = true } = {}
): Promise<string> {
  const cleanDef = String(def ?? "").trim();
  const themeKey = ensureMermaidTheme(palette, isDark);
  const cacheKey = `${themeKey}::${cleanDef}`;
  if (useCache) {
    const cached = svgCache.get(cacheKey);
    if (cached) return cached;
  }

  const renderId = `mmd-${idPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  try {
    const { svg } = await mermaid.render(renderId, cleanDef);
    const safeSvg = DOMPurify.sanitize(svg, MERMAID_SVG_PURIFY_OPTS);
    if (useCache && safeSvg) svgCache.set(cacheKey, safeSvg);
    return safeSvg;
  } finally {
    pruneMermaidErrorNodes(renderId);
  }
}

export async function exportStandaloneMermaidSvg(
  def: string,
  filename = "diagram.svg"
): Promise<boolean> {
  const text = String(def ?? "").trim();
  if (!text) return false;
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
  const doc = new DOMParser().parseFromString(rawSvg, "image/svg+xml");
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
  svgEl.setAttribute(
    "font-family",
    "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
  );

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
