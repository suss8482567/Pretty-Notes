import type { LayaClassifier } from "../ai/laya-router.ts";
import type { LayoutBoxConfig, LayoutConfig } from "./config.ts";

export const HEADER_LABEL_OPTIONS = ["title", "date", "course", "topic", "other"] as const;
const HEADER_CLASSIFIER_LABELS = ["Title", "Date", "Course", "Topic", "Other"] as const;

export type HeaderLabel = (typeof HEADER_LABEL_OPTIONS)[number];

export interface LayoutSection {
  key: string;
  kind: "topline" | "content" | "heading";
  heading: string | null;
  level: number | null;
  raw: string;
  start: number;
  end: number;
  ruleLabel: HeaderLabel | null;
  firstLines: string;
}

export interface LayoutDocument {
  raw: string;
  sections: LayoutSection[];
}

export interface MappedBox extends LayoutBoxConfig {
  sections: LayoutSection[];
}

function collectFirstLines(lines: readonly string[], maxLines = 3): string {
  const out: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    out.push(trimmed);
    if (out.length >= maxLines) break;
  }
  return out.join("\n");
}

export function normalizeHeading(value: string): string {
  return String(value || "")
    .replace(/\[(.*?)\]\(.*?\)/g, "$1")
    .replace(/[*_`~=]+/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
}

const slugifyHeading = (value: string) => normalizeHeading(value).replace(/\s+/g, "-");

export function detectHeaderRule(rawLine: string): HeaderLabel | null {
  const match = String(rawLine || "").match(
    /^\s*(?:\*\*|__)?\s*(title|topic|date|course)\s*(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?/i
  );
  return match ? (match[1].toLowerCase() as HeaderLabel) : null;
}

export function parseLayoutDocument(markdown = ""): LayoutDocument {
  const raw = String(markdown ?? "");
  const rawLines = raw.split("\n");
  const lines: Array<{ index: number; text: string; start: number; end: number }> = [];
  let pos = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const text = rawLines[i];
    lines.push({ index: i, text, start: pos, end: pos + text.length });
    pos += text.length + 1;
  }

  const headings: Array<{ lineIndex: number; level: number; text: string }> = [];
  let inFence = false;
  for (const line of lines) {
    const trimmed = line.text.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = line.text.match(/^[ \t]{0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/);
    if (match) headings.push({ lineIndex: line.index, level: match[1].length, text: match[2].trim() });
  }

  const firstHeadingIndex = headings.length ? headings[0].lineIndex : lines.length;
  let topStart = 0;
  while (topStart < firstHeadingIndex && !lines[topStart].text.trim()) topStart++;
  const sections: LayoutSection[] = [];
  let topEnd = topStart;
  if (topStart < firstHeadingIndex) {
    while (topEnd < firstHeadingIndex) {
      const text = lines[topEnd].text;
      const trimmed = text.trim();
      if (!trimmed || /^[ \t]{0,3}#{1,6}[ \t]+/.test(text) || /^(```|~~~)/.test(trimmed)) break;
      const line = lines[topEnd];
      sections.push({
        key: `top:${sections.length}`,
        kind: "topline",
        heading: null,
        level: null,
        raw: line.text,
        start: line.start,
        end: line.end,
        ruleLabel: detectHeaderRule(line.text),
        firstLines: line.text.trim()
      });
      topEnd++;
    }
  }

  let contentStart = topEnd;
  while (contentStart < firstHeadingIndex && !lines[contentStart].text.trim()) contentStart++;
  let contentLast = firstHeadingIndex - 1;
  while (contentLast >= contentStart && !lines[contentLast].text.trim()) contentLast--;
  if (contentStart <= contentLast) {
    const start = lines[contentStart].start;
    const end = lines[contentLast].end;
    sections.push({
      key: "preamble:0",
      kind: "content",
      heading: null,
      level: null,
      raw: raw.slice(start, end),
      start,
      end,
      ruleLabel: null,
      firstLines: collectFirstLines(lines.slice(contentStart, contentLast + 1).map(l => l.text), 3)
    });
  }

  const headingCounts = new Map<string, number>();
  headings.forEach((heading, idx) => {
    const next = headings[idx + 1];
    const limit = next ? next.lineIndex : lines.length;
    let lastNonEmpty = limit - 1;
    while (lastNonEmpty >= heading.lineIndex && !lines[lastNonEmpty].text.trim()) lastNonEmpty--;
    if (lastNonEmpty < heading.lineIndex) lastNonEmpty = heading.lineIndex;
    const start = lines[heading.lineIndex].start;
    const end = lines[lastNonEmpty].end;
    const slug = slugifyHeading(heading.text) || `h${heading.lineIndex}`;
    const occurrence = (headingCounts.get(slug) || 0) + 1;
    headingCounts.set(slug, occurrence);
    sections.push({
      key: `heading:${slug}:${occurrence}`,
      kind: "heading",
      heading: heading.text,
      level: heading.level,
      raw: raw.slice(start, end),
      start,
      end,
      ruleLabel: null,
      firstLines: collectFirstLines(lines.slice(heading.lineIndex + 1, lastNonEmpty + 1).map(l => l.text), 3)
    });
  });

  sections.sort((a, b) => a.start - b.start);
  return { raw, sections };
}

export function serializeLayoutDocument(doc: LayoutDocument): string {
  if (!doc || typeof doc.raw !== "string") return "";
  const ordered = [...(doc.sections || [])].sort((a, b) => a.start - b.start);
  let out = "";
  let cursor = 0;
  for (const section of ordered) {
    out += doc.raw.slice(cursor, section.start) + section.raw;
    cursor = section.end;
  }
  return out + doc.raw.slice(cursor);
}

export function extractHeaderLines(markdown = "") {
  return parseLayoutDocument(markdown).sections
    .filter(section => section.kind === "topline")
    .map(section => ({ key: section.key, raw: section.raw, label: section.ruleLabel }));
}

export function replaceSectionText(doc: LayoutDocument, sectionKey: string, nextRaw: string): string {
  const section = doc?.sections?.find(item => item.key === sectionKey);
  if (!section) return doc?.raw || "";
  const clean = String(nextRaw ?? "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  return serializeLayoutDocument({
    ...doc,
    sections: doc.sections.map(item => (item.key === sectionKey ? { ...item, raw: clean } : item))
  });
}

export function appendSectionToMarkdown(markdown: string, rawSection: string): string {
  const section = String(rawSection || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!section) return markdown || "";
  const base = String(markdown || "").replace(/\n+$/, "");
  return base ? `${base}\n\n${section}\n` : `${section}\n`;
}

export function getBoxDefinitions(layout: Partial<LayoutConfig> | null | undefined): {
  boxes: LayoutBoxConfig[];
  fallbackId: string;
} {
  const source = Array.isArray(layout?.boxes) ? layout.boxes : [];
  const boxes = source.map(box => ({ ...box, match: { ...(box.match || {}) } }));
  const fallback = boxes.find(box => box.match?.fallback || box.role === "other" || box.id === "other");
  if (fallback) return { boxes, fallbackId: fallback.id };
  const maxRow = boxes.reduce((max, box) => Math.max(max, Number(box.row) || 0), 0);
  const synthetic: LayoutBoxConfig = {
    id: "other",
    name: "Other",
    col: 1,
    row: maxRow + 1,
    colSpan: Number(layout?.columns) || 3,
    rowSpan: 1,
    match: { fallback: true }
  };
  return { boxes: [...boxes, synthetic], fallbackId: synthetic.id };
}

function matchSectionByConfig(
  section: LayoutSection,
  boxes: readonly LayoutBoxConfig[],
  fallbackId: string,
  headerLabels: Record<string, string>,
  firstH1Key: string | null
): string {
  if (section.kind === "topline") {
    const label = String(headerLabels?.[section.key] || section.ruleLabel || "").toLowerCase();
    if (label && label !== "other") {
      const hit = boxes.find(
        box =>
          box.id !== fallbackId &&
          (box.match?.headerLabels || []).some(item => String(item).toLowerCase() === label)
      );
      if (hit) return hit.id;
    }
    return fallbackId;
  }
  if (section.kind === "heading") {
    const headingNorm = normalizeHeading(section.heading || "");
    for (const box of boxes) {
      if (box.id === fallbackId || box.match?.fallback) continue;
      const aliases = [box.name, ...(box.match?.headings || [])].map(normalizeHeading).filter(Boolean);
      if (headingNorm && aliases.includes(headingNorm)) return box.id;
    }
    if (section.key === firstH1Key) {
      const titleBox = boxes.find(box => box.id !== fallbackId && box.match?.firstH1);
      if (titleBox) return titleBox.id;
    }
  }
  return fallbackId;
}

export function mapSectionsToBoxes(
  doc: LayoutDocument,
  layout: Partial<LayoutConfig> | null | undefined,
  {
    assignments = {},
    headerLabels = {}
  }: { assignments?: Record<string, string>; headerLabels?: Record<string, string> } = {}
): {
  layoutId: string;
  boxes: MappedBox[];
  assigned: Record<string, string>;
  unmatchedSectionKeys: string[];
  fallbackId: string;
} {
  const { boxes: boxDefs, fallbackId } = getBoxDefinitions(layout);
  const boxes: MappedBox[] = boxDefs.map(box => ({ ...box, sections: [] }));
  const boxById = new Map(boxes.map(box => [box.id, box]));
  const firstH1Key =
    (doc?.sections || []).find(section => section.kind === "heading" && section.level === 1)?.key || null;
  const assigned: Record<string, string> = {};
  const unmatchedSectionKeys: string[] = [];

  for (const section of doc?.sections || []) {
    const override = assignments?.[section.key];
    let boxId =
      override && boxById.has(override)
        ? override
        : matchSectionByConfig(section, boxes, fallbackId, headerLabels, firstH1Key);
    if (!boxById.has(boxId)) boxId = fallbackId;
    boxById.get(boxId)?.sections.push(section);
    assigned[section.key] = boxId;
    if (boxId === fallbackId) unmatchedSectionKeys.push(section.key);
  }

  return { layoutId: layout?.id || "", boxes, assigned, unmatchedSectionKeys, fallbackId };
}

export function buildSectionText(section: LayoutSection | null | undefined): string {
  if (!section) return "";
  if (section.kind === "topline") return String(section.raw || "").slice(0, 600);
  const parts: string[] = [];
  if (section.heading) parts.push(section.heading);
  const bodyLines = String(section.raw || "")
    .split("\n")
    .slice(section.kind === "heading" ? 1 : 0)
    .map(line => line.trim())
    .filter(Boolean)
    .slice(0, 4);
  if (bodyLines.length) parts.push(bodyLines.join("\n"));
  return parts.join("\n").slice(0, 600);
}

function pickLayaLabel<T extends string>(out: unknown, options: readonly T[]): T | null {
  const raw = Array.isArray((out as { labels?: string[] })?.labels)
    ? (out as { labels: string[] }).labels[0]
    : typeof out === "string"
      ? out
      : "";
  if (!raw) return null;
  const wanted = raw.trim().toLowerCase();
  return options.find(option => option.trim().toLowerCase() === wanted) ?? null;
}

export async function classifyHeaderLinesWithLaya(
  doc: LayoutDocument,
  classifier: Pick<LayaClassifier, never> | ((text: string, labels: readonly string[], opts?: { question?: string; hypothesis_template?: string }) => Promise<{ labels: string[] }>) | null
): Promise<Record<string, HeaderLabel>> {
  const labels: Record<string, HeaderLabel> = {};
  for (const section of doc?.sections || []) {
    if (section.kind !== "topline") continue;
    if (section.ruleLabel) {
      labels[section.key] = section.ruleLabel;
      continue;
    }
    if (!classifier || typeof classifier !== "function") {
      labels[section.key] = "other";
      continue;
    }
    try {
      const out = await classifier(section.raw, HEADER_CLASSIFIER_LABELS, {
        question: "Which kind of header line is this?",
        hypothesis_template: "This line is a {}."
      });
      labels[section.key] = pickLayaLabel(out, HEADER_LABEL_OPTIONS) ?? "other";
    } catch {
      labels[section.key] = "other";
    }
  }
  return labels;
}

export async function matchSectionsWithLaya(
  doc: LayoutDocument,
  layout: Partial<LayoutConfig> | null | undefined,
  classifier: ((text: string, labels: readonly string[], opts?: { question?: string; hypothesis_template?: string }) => Promise<{ labels: string[] }>) | null,
  { headerLabels = {} }: { headerLabels?: Record<string, string> } = {}
): Promise<{
  assignments: Record<string, string>;
  headerLabels: Record<string, string>;
  usedLaya: boolean;
}> {
  const { boxes, fallbackId } = getBoxDefinitions(layout);
  const boxNames = boxes.map(box => box.name);
  const boxByLower = new Map(boxes.map(box => [box.name.trim().toLowerCase(), box.id]));
  boxByLower.set("other", fallbackId);
  const computedHeaderLabels: Record<string, string> = {
    ...(await classifyHeaderLinesWithLaya(doc, classifier)),
    ...headerLabels
  };
  const firstH1Key =
    (doc?.sections || []).find(section => section.kind === "heading" && section.level === 1)?.key || null;
  const assignments: Record<string, string> = {};
  let usedLaya = false;
  let layaAvailable = Boolean(classifier);

  for (const section of doc?.sections || []) {
    if (section.kind === "topline") {
      const label = String(computedHeaderLabels[section.key] || section.ruleLabel || "other").toLowerCase();
      const hit =
        label && label !== "other"
          ? boxes.find(
              box =>
                box.id !== fallbackId &&
                (box.match?.headerLabels || []).some(item => String(item).toLowerCase() === label)
            )
          : undefined;
      assignments[section.key] = hit ? hit.id : fallbackId;
      continue;
    }

    let assigned: string | null = null;
    if (layaAvailable && classifier) {
      try {
        const out = await classifier(buildSectionText(section), boxNames, {
          question: `Which box of the ${layout?.name || "note"} layout should this section go in?`,
          hypothesis_template: "This section belongs in the {} box."
        });
        usedLaya = true;
        const picked = pickLayaLabel(out, boxNames);
        if (picked) assigned = boxByLower.get(picked.trim().toLowerCase()) || fallbackId;
      } catch {
        layaAvailable = false;
      }
    }
    assignments[section.key] =
      assigned || matchSectionByConfig(section, boxes, fallbackId, computedHeaderLabels, firstH1Key);
  }

  return { assignments, headerLabels: computedHeaderLabels, usedLaya };
}

export function getDisplayRawForSection(section: LayoutSection, boxName: string): string {
  if (
    section.kind === "heading" &&
    normalizeHeading(section.heading || "") === normalizeHeading(boxName || "")
  ) {
    return String(section.raw || "")
      .replace(/^[ \t]{0,3}#{1,6}[ \t]+[^\n]*(?:\n|$)/, "")
      .trim();
  }
  return String(section.raw || "").trim();
}

export function updateSectionHeadingLine(rawSection: string, nextHeading: string): string {
  const cleanTitle = String(nextHeading || "")
    .replace(/\r?\n/g, " ")
    .trim()
    .replace(/^#{1,6}\s+/, "");
  const raw = String(rawSection || "").replace(/\r\n?/g, "\n");
  const lines = raw.split("\n");
  const headingMatch = lines[0]?.match(/^([ \t]{0,3}#{1,6}[ \t]+)(.+?)([ \t]*#*[ \t]*)$/);
  if (!headingMatch) {
    return cleanTitle ? `## ${cleanTitle}${raw.trim() ? `\n${raw}` : ""}` : raw;
  }
  if (!cleanTitle) {
    return lines.slice(1).join("\n").replace(/^\n+/, "");
  }
  lines[0] = `${headingMatch[1]}${cleanTitle}`;
  return lines.join("\n");
}

export function migrateSectionKeyMaps({
  assignments,
  headerLabels,
  oldKey,
  nextDoc,
  oldIndex,
  oldStart
}: {
  assignments?: Record<string, string>;
  headerLabels?: Record<string, string>;
  oldKey: string;
  nextDoc: LayoutDocument;
  oldIndex: number;
  oldStart: number;
}): {
  layoutAssignments: Record<string, string>;
  layoutHeaderLabels: Record<string, string>;
  nextKey: string | null;
  changed: boolean;
} {
  const nextAssignments = { ...(assignments || {}) };
  const nextHeaderLabels = { ...(headerLabels || {}) };
  if (!oldKey || nextDoc.sections.some(section => section.key === oldKey)) {
    return {
      layoutAssignments: nextAssignments,
      layoutHeaderLabels: nextHeaderLabels,
      nextKey: oldKey || null,
      changed: false
    };
  }

  const candidate = nextDoc.sections[oldIndex];
  let changed = false;
  let nextKey: string | null = null;

  if (candidate && candidate.start === oldStart) {
    nextKey = candidate.key;
    if (nextAssignments[oldKey] && !nextAssignments[candidate.key]) {
      nextAssignments[candidate.key] = nextAssignments[oldKey];
      changed = true;
    }
    if (nextHeaderLabels[oldKey] && !nextHeaderLabels[candidate.key]) {
      nextHeaderLabels[candidate.key] = nextHeaderLabels[oldKey];
      changed = true;
    }
  }

  if (oldKey in nextAssignments) {
    delete nextAssignments[oldKey];
    changed = true;
  }
  if (oldKey in nextHeaderLabels) {
    delete nextHeaderLabels[oldKey];
    changed = true;
  }

  return {
    layoutAssignments: nextAssignments,
    layoutHeaderLabels: nextHeaderLabels,
    nextKey,
    changed
  };
}
