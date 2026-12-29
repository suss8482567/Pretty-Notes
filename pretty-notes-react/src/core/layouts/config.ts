import science from "./science.json" with { type: "json" };
import mathLecture from "./math-lecture.json" with { type: "json" };
import language from "./language.json" with { type: "json" };
import history from "./history.json" with { type: "json" };
import projectBrief from "./project-brief.json" with { type: "json" };
import dailyLog from "./daily-log.json" with { type: "json" };

export interface LayoutBoxMatch {
  fallback?: boolean;
  firstH1?: boolean;
  headerLabels?: string[];
  headings?: string[];
}

export interface LayoutBoxConfig {
  id: string;
  name: string;
  col: number;
  row: number;
  colSpan: number;
  rowSpan: number;
  role?: string;
  match?: LayoutBoxMatch;
}

export interface LayoutConfig {
  id: string;
  name: string;
  description: string;
  columns: number;
  boxes: LayoutBoxConfig[];
}

export const LAYOUTS: readonly LayoutConfig[] = [
  science as LayoutConfig,
  mathLecture as LayoutConfig,
  language as LayoutConfig,
  history as LayoutConfig,
  projectBrief as LayoutConfig,
  dailyLog as LayoutConfig
];

export const PLAIN_LAYOUT: LayoutConfig = {
  id: "plain",
  name: "Plain",
  description: "Freeform Markdown note without a structured grid",
  columns: 1,
  boxes: []
};

export function isLayoutId(id: string | null | undefined): boolean {
  if (!id || id === "plain") return false;
  return LAYOUTS.some(layout => layout.id === id);
}

export function getLayoutConfig(id: string | null | undefined): LayoutConfig {
  if (!id || id === "plain") return PLAIN_LAYOUT;
  return LAYOUTS.find(layout => layout.id === id) ?? PLAIN_LAYOUT;
}

export function normalizeLayoutId(id: string | null | undefined): string {
  return isLayoutId(id) ? (id as string) : "plain";
}
