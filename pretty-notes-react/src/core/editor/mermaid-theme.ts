import type { PaletteId } from "../storage/keys.ts";

const FONT_FAMILY = "Source Sans 3, ui-sans-serif, sans-serif";

export interface MermaidThemeVars {
  darkMode: boolean;
  background: string;
  mainBkg: string;
  nodeBkg: string;
  nodeBorder: string;
  primaryColor: string;
  primaryTextColor: string;
  primaryBorderColor: string;
  secondaryColor: string;
  secondaryTextColor: string;
  secondaryBorderColor: string;
  tertiaryColor: string;
  tertiaryTextColor: string;
  tertiaryBorderColor: string;
  lineColor: string;
  defaultLinkColor: string;
  edgeLabelBackground: string;
  textColor: string;
  cScale0: string;
  cScale1: string;
  cScale2: string;
  cScale3: string;
  cScale4: string;
  cScale5: string;
  cScaleLabel0: string;
  cScaleLabel1: string;
  cScaleLabel2: string;
  cScaleLabel3: string;
  cScaleLabel4: string;
  cScaleLabel5: string;
  pie1: string;
  pie2: string;
  pie3: string;
  pie4: string;
  pie5: string;
  pie6: string;
  fontFamily: string;
}

const THEME_MAP: Record<`${PaletteId}:${"light" | "dark"}`, MermaidThemeVars> = {
  "slate:dark": {
    darkMode: true, background: "#161f2b", mainBkg: "#233042", nodeBkg: "#233042", nodeBorder: "#566b87",
    primaryColor: "#233042", primaryTextColor: "#e4ebf2", primaryBorderColor: "#566b87",
    secondaryColor: "#29394f", secondaryTextColor: "#e4ebf2", secondaryBorderColor: "#566b87",
    tertiaryColor: "#1d2736", tertiaryTextColor: "#e4ebf2", tertiaryBorderColor: "#465872",
    lineColor: "#9aa8bc", defaultLinkColor: "#9aa8bc", edgeLabelBackground: "#161f2b", textColor: "#e4ebf2",
    cScale0: "#28374c", cScale1: "#233240", cScale2: "#2c3648", cScale3: "#25363a", cScale4: "#323548", cScale5: "#242e3d",
    cScaleLabel0: "#e4ebf2", cScaleLabel1: "#e4ebf2", cScaleLabel2: "#e4ebf2", cScaleLabel3: "#e4ebf2", cScaleLabel4: "#e4ebf2", cScaleLabel5: "#e4ebf2",
    pie1: "#5b79a3", pie2: "#4d7c74", pie3: "#7c6ea8", pie4: "#947b54", pie5: "#5b6f8a", pie6: "#708564", fontFamily: FONT_FAMILY
  },
  "slate:light": {
    darkMode: false, background: "#ffffff", mainBkg: "#eef2f7", nodeBkg: "#eef2f7", nodeBorder: "#8e9eb3",
    primaryColor: "#eef2f7", primaryTextColor: "#151e29", primaryBorderColor: "#8e9eb3",
    secondaryColor: "#e3e9f2", secondaryTextColor: "#151e29", secondaryBorderColor: "#8e9eb3",
    tertiaryColor: "#f4f6fa", tertiaryTextColor: "#151e29", tertiaryBorderColor: "#b8c3d4",
    lineColor: "#5b6878", defaultLinkColor: "#5b6878", edgeLabelBackground: "#ffffff", textColor: "#151e29",
    cScale0: "#dce4ef", cScale1: "#e6ecf3", cScale2: "#dfe8e5", cScale3: "#e8e6f0", cScale4: "#eee9e1", cScale5: "#e2e6ec",
    cScaleLabel0: "#151e29", cScaleLabel1: "#151e29", cScaleLabel2: "#151e29", cScaleLabel3: "#151e29", cScaleLabel4: "#151e29", cScaleLabel5: "#151e29",
    pie1: "#47658f", pie2: "#4d7c74", pie3: "#6b5f8e", pie4: "#8a714b", pie5: "#687a90", pie6: "#5e7556", fontFamily: FONT_FAMILY
  },
  "contrast:dark": {
    darkMode: true, background: "#12161f", mainBkg: "#1e2536", nodeBkg: "#1e2536", nodeBorder: "#5c6c87",
    primaryColor: "#1e2536", primaryTextColor: "#f5f7fa", primaryBorderColor: "#5c6c87",
    secondaryColor: "#252d40", secondaryTextColor: "#f5f7fa", secondaryBorderColor: "#5c6c87",
    tertiaryColor: "#181e2b", tertiaryTextColor: "#f5f7fa", tertiaryBorderColor: "#3c475c",
    lineColor: "#aab4c4", defaultLinkColor: "#aab4c4", edgeLabelBackground: "#12161f", textColor: "#f5f7fa",
    cScale0: "#222a3d", cScale1: "#273044", cScale2: "#1f2e33", cScale3: "#2b283f", cScale4: "#302b24", cScale5: "#1d2433",
    cScaleLabel0: "#f5f7fa", cScaleLabel1: "#f5f7fa", cScaleLabel2: "#f5f7fa", cScaleLabel3: "#f5f7fa", cScaleLabel4: "#f5f7fa", cScaleLabel5: "#f5f7fa",
    pie1: "#6482b0", pie2: "#508a80", pie3: "#8273b0", pie4: "#a38554", pie5: "#6c7a92", pie6: "#738f67", fontFamily: FONT_FAMILY
  },
  "contrast:light": {
    darkMode: false, background: "#ffffff", mainBkg: "#f0f2f5", nodeBkg: "#f0f2f5", nodeBorder: "#6e7785",
    primaryColor: "#f0f2f5", primaryTextColor: "#0a0c10", primaryBorderColor: "#6e7785",
    secondaryColor: "#e4e7ec", secondaryTextColor: "#0a0c10", secondaryBorderColor: "#6e7785",
    tertiaryColor: "#f8f9fb", tertiaryTextColor: "#0a0c10", tertiaryBorderColor: "#98a2b3",
    lineColor: "#434b57", defaultLinkColor: "#434b57", edgeLabelBackground: "#ffffff", textColor: "#0a0c10",
    cScale0: "#e3e6ec", cScale1: "#ebeef2", cScale2: "#e1ece8", cScale3: "#ebe8f2", cScale4: "#efeae2", cScale5: "#dde2ea",
    cScaleLabel0: "#0a0c10", cScaleLabel1: "#0a0c10", cScaleLabel2: "#0a0c10", cScaleLabel3: "#0a0c10", cScaleLabel4: "#0a0c10", cScaleLabel5: "#0a0c10",
    pie1: "#3d557a", pie2: "#3f6e66", pie3: "#5c5080", pie4: "#7d643d", pie5: "#556275", pie6: "#4e6648", fontFamily: FONT_FAMILY
  },
  "paper:dark": {
    darkMode: true, background: "#1d1d1b", mainBkg: "#2c2a25", nodeBkg: "#2c2a25", nodeBorder: "#666157",
    primaryColor: "#2c2a25", primaryTextColor: "#eae7df", primaryBorderColor: "#666157",
    secondaryColor: "#34312b", secondaryTextColor: "#eae7df", secondaryBorderColor: "#666157",
    tertiaryColor: "#252420", tertiaryTextColor: "#eae7df", tertiaryBorderColor: "#49463f",
    lineColor: "#a8a296", defaultLinkColor: "#a8a296", edgeLabelBackground: "#1d1d1b", textColor: "#eae7df",
    cScale0: "#35322b", cScale1: "#2a332d", cScale2: "#2c313b", cScale3: "#382f2b", cScale4: "#322e38", cScale5: "#2b2a26",
    cScaleLabel0: "#eae7df", cScaleLabel1: "#eae7df", cScaleLabel2: "#eae7df", cScaleLabel3: "#eae7df", cScaleLabel4: "#eae7df", cScaleLabel5: "#eae7df",
    pie1: "#8f7a58", pie2: "#657d69", pie3: "#687a91", pie4: "#94685e", pie5: "#7b6e8a", pie6: "#7c776c", fontFamily: FONT_FAMILY
  },
  "paper:light": {
    darkMode: false, background: "#fdfcf9", mainBkg: "#f1ede4", nodeBkg: "#f1ede4", nodeBorder: "#a69e8e",
    primaryColor: "#f1ede4", primaryTextColor: "#1a1917", primaryBorderColor: "#a69e8e",
    secondaryColor: "#e7e1d4", secondaryTextColor: "#1a1917", secondaryBorderColor: "#a69e8e",
    tertiaryColor: "#f6f3ec", tertiaryTextColor: "#1a1917", tertiaryBorderColor: "#c7bfae",
    lineColor: "#615e57", defaultLinkColor: "#615e57", edgeLabelBackground: "#fdfcf9", textColor: "#1a1917",
    cScale0: "#e6dfd1", cScale1: "#e2e7df", cScale2: "#e1e5ec", cScale3: "#ede2dc", cScale4: "#e7e2eb", cScale5: "#ece8df",
    cScaleLabel0: "#1a1917", cScaleLabel1: "#1a1917", cScaleLabel2: "#1a1917", cScaleLabel3: "#1a1917", cScaleLabel4: "#1a1917", cScaleLabel5: "#1a1917",
    pie1: "#736144", pie2: "#4d6653", pie3: "#4f6278", pie4: "#7d5148", pie5: "#625673", pie6: "#635f56", fontFamily: FONT_FAMILY
  }
};

export const MERMAID_SVG_PURIFY_OPTS = {
  USE_PROFILES: { svg: true, svgFilters: true, html: true },
  ADD_TAGS: ["foreignObject"],
  ADD_ATTR: ["xmlns"],
  HTML_INTEGRATION_POINTS: { foreignobject: true }
};

export const RICH_SANITIZE_OPTIONS = {
  ADD_TAGS: ["mark", "u", "s"],
  ADD_ATTR: ["align", "data-indent", "data-checked"]
};

export function getMermaidThemeVars(palette: PaletteId, isDark: boolean): MermaidThemeVars {
  return THEME_MAP[`${palette}:${isDark ? "dark" : "light"}`] ?? THEME_MAP["paper:light"];
}

export function getMermaidInitConfig(
  palette: PaletteId,
  isDark: boolean,
  { standaloneExport = false }: { standaloneExport?: boolean } = {}
) {
  const vars = getMermaidThemeVars(palette, isDark);
  const fontFamily = standaloneExport
    ? "ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    : vars.fontFamily;
  return {
    startOnLoad: false,
    securityLevel: "strict" as const,
    suppressErrorRendering: true,
    theme: "base" as const,
    mindmap: { padding: 20, useMaxWidth: !standaloneExport },
    flowchart: { padding: 14, curve: "basis" as const, htmlLabels: !standaloneExport },
    themeVariables: { ...vars, fontFamily }
  };
}

export function getShortMermaidError(err: unknown): string {
  const raw = String((err as { message?: string })?.message || err || "Invalid diagram syntax");
  const firstLine = raw.split(/\r?\n/).find(l => l.trim()) || raw;
  return firstLine.replace(/^Parse error on line \d+:?/i, match => match.trim()).slice(0, 140);
}
