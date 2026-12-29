import {
  joinDocumentSegments,
  splitDocumentSegments
} from "../editor/rich-html.ts";
import type { DocumentSegment } from "../editor/rich-html.ts";
import { parseMarkdownTable } from "../editor/table-editing.ts";
import { parseMermaidBuilderModel } from "../editor/mermaid-builder.ts";
import { classifySwipeAxis, isLeftEdgeStart, shouldCommitDrawerOpen } from "./gesture-math.ts";

export type PhoneScreen = "editor" | "notes";
export type PhoneDockMode = "primary" | "lists" | "format" | "action";

export interface TableCardSummary {
  valid: boolean;
  headersCount: number;
  rowsCount: number;
  label: string;
}

export function summarizeTableCard(rawMarkdown: string): TableCardSummary {
  const parsed = parseMarkdownTable(rawMarkdown);
  if (!parsed) {
    return { valid: false, headersCount: 0, rowsCount: 0, label: "Table" };
  }
  const totalRows = parsed.rows.length + 1;
  return {
    valid: true,
    headersCount: parsed.headers.length,
    rowsCount: totalRows,
    label: `Table · ${parsed.headers.length} × ${totalRows}`
  };
}

export function summarizeMermaidCard(def: string): string {
  const model = parseMermaidBuilderModel(def);
  if (model?.type === "pie") return "Pie chart";
  if (model?.type === "mindmap") return "Mindmap";
  if (model?.type === "flowchart") return "Flowchart";
  const first = (def || "").trim().split(/\s+/)[0]?.toLowerCase() || "";
  if (first === "timeline") return "Timeline";
  if (first.startsWith("xychart")) return "XY Chart";
  return "Mermaid diagram";
}

export function patchDocumentSegment(
  markdown: string,
  segIdx: number,
  nextSegmentRaw: string
): string {
  const segments = splitDocumentSegments(markdown);
  if (segIdx < 0 || segIdx >= segments.length) return markdown;
  const patched: DocumentSegment[] = segments.map((seg, i) => {
    if (i !== segIdx) return seg;
    if (seg.type === "table") {
      return { type: "table", raw: nextSegmentRaw.trim() };
    }
    if (seg.type === "mermaid") {
      const cleanDef = nextSegmentRaw
        .trim()
        .replace(/^```mermaid\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();
      return {
        type: "mermaid",
        def: cleanDef,
        raw: `\`\`\`mermaid\n${cleanDef}\n\`\`\``
      };
    }
    return { type: "text", raw: nextSegmentRaw };
  });
  return joinDocumentSegments(patched);
}

export function removeDocumentSegment(markdown: string, segIdx: number): string {
  const segments = splitDocumentSegments(markdown);
  if (segIdx < 0 || segIdx >= segments.length) return markdown;
  const next = segments.filter((_, i) => i !== segIdx);
  return joinDocumentSegments(next);
}

export function insertDocumentSegmentAfter(
  markdown: string,
  afterSegIdx: number,
  insertedRaw: string,
  kind: "table" | "mermaid"
): { markdown: string; insertedSegIdx: number } {
  const segments = splitDocumentSegments(markdown);
  const targetIdx = Math.max(0, Math.min(afterSegIdx, segments.length - 1));
  const cleanRaw = insertedRaw.trim();
  const nextSeg: DocumentSegment =
    kind === "table"
      ? { type: "table", raw: cleanRaw }
      : {
          type: "mermaid",
          raw: cleanRaw,
          def: cleanRaw.replace(/^```mermaid\s*/i, "").replace(/\s*```$/, "").trim()
        };

  const spliced = [...segments];
  spliced.splice(targetIdx + 1, 0, nextSeg, { type: "text", raw: "" });
  const mergedMd = joinDocumentSegments(spliced);
  const finalSegs = splitDocumentSegments(mergedMd);
  const insertedSegIdx = finalSegs.findIndex(
    (s, idx) => idx > targetIdx && s.type === kind
  );
  return {
    markdown: mergedMd,
    insertedSegIdx: insertedSegIdx >= 0 ? insertedSegIdx : finalSegs.findIndex(s => s.type === kind)
  };
}

export interface IslandVisibilityInput {
  typingHidden: boolean;
  readingIdle: boolean;
  scrolledDownTucked: boolean;
  editing: boolean;
  sheetOpen: boolean;
  popoverOpen: boolean;
  reviewing: boolean;
  dockMode: PhoneDockMode;
  notesScreen: boolean;
  settingsOpen: boolean;
  aiTaskActive: boolean;
}

export interface IslandVisibilityState {
  hideTop: boolean;
  hideBottom: boolean;
}

export function computeIslandVisibility(input: IslandVisibilityInput): IslandVisibilityState {
  if (
    input.notesScreen ||
    input.settingsOpen ||
    input.reviewing ||
    input.sheetOpen ||
    input.popoverOpen ||
    input.dockMode !== "primary"
  ) {
    return { hideTop: false, hideBottom: false };
  }

  // While actively typing (until pause/blur/Done/tap), tuck both top and bottom islands
  if (input.editing && input.typingHidden) {
    return { hideTop: true, hideBottom: true };
  }

  // Reading mode idle auto-hide hides both unless an AI task badge is active
  if (!input.editing && input.readingIdle && !input.aiTaskActive) {
    return { hideTop: true, hideBottom: true };
  }

  // Scrolling down in reading mode tucks only the bottom dock
  if (!input.editing && input.scrolledDownTucked) {
    return { hideTop: false, hideBottom: true };
  }

  return { hideTop: false, hideBottom: false };
}

export function evaluateEdgeBackSwipe({
  startX,
  dx,
  dy,
  viewportWidth = 390,
  elapsedMs = 200
}: {
  startX: number;
  dx: number;
  dy: number;
  viewportWidth?: number;
  elapsedMs?: number;
}): boolean {
  if (!isLeftEdgeStart(startX, 32)) return false;
  if (classifySwipeAxis(dx, dy, 10) !== "x") return false;
  if (dx <= 0) return false;
  const velocity = dx / Math.max(16, elapsedMs);
  return shouldCommitDrawerOpen({ dx, width: viewportWidth, velocity });
}

export function evaluateHeaderNoteSwipe({
  dx,
  dy,
  minDistance = 48
}: {
  dx: number;
  dy: number;
  minDistance?: number;
}): 1 | -1 | 0 {
  if (Math.abs(dx) < minDistance) return 0;
  if (Math.abs(dx) <= Math.abs(dy) * 1.25) return 0;
  return dx < 0 ? 1 : -1;
}
