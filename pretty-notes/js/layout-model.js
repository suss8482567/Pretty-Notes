export const HEADER_LABEL_OPTIONS = ["title", "date", "course", "topic", "other"];
const HEADER_CLASSIFIER_LABELS = ["Title", "Date", "Course", "Topic", "Other"];

function collectFirstLines(lines, maxLines = 3) {
  const out = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    out.push(trimmed);
    if (out.length >= maxLines) break;
  }
  return out.join("\n");
}

export function normalizeHeading(value) {
  return String(value || "")
    .replace(/\[(.*?)\]\(.*?\)/g, "$1")
    .replace(/[*_`~=]+/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
}

function slugifyHeading(value) { return normalizeHeading(value).replace(/\s+/g, "-"); }

export function detectHeaderRule(rawLine) {
  const match = String(rawLine || "").match(
    /^\s*(?:\*\*|__)?\s*(title|topic|date|course)\s*(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?/i
  );
  return match ? match[1].toLowerCase() : null;
}

export function parseLayoutDocument(markdown = "") {
  const raw = String(markdown ?? "");
  const rawLines = raw.split("\n");
  const lines = [];
  let pos = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const text = rawLines[i];
    lines.push({ index: i, text, start: pos, end: pos + text.length });
    pos += text.length + 1;
  }

  const headings = [];
  let inFence = false;
  for (const line of lines) {
    const trimmed = line.text.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = line.text.match(/^[ \t]{0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/);
    if (match) {
      headings.push({ lineIndex: line.index, level: match[1].length, text: match[2].trim() });
    }
  }

  const firstHeadingIndex = headings.length ? headings[0].lineIndex : lines.length;
  let topStart = 0;
  while (topStart < firstHeadingIndex && !lines[topStart].text.trim()) topStart++;
  const sections = [];
  let topEnd = topStart;
  if (topStart < firstHeadingIndex) {
    while (topEnd < firstHeadingIndex) {
      const text = lines[topEnd].text;
      const trimmed = text.trim();
      if (!trimmed) break;
      if (/^[ \t]{0,3}#{1,6}[ \t]+/.test(text)) break;
      if (/^(```|~~~)/.test(trimmed)) break;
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
    const bodyLines = lines.slice(contentStart, contentLast + 1).map(line => line.text);
    sections.push({
      key: "preamble:0",
      kind: "content",
      heading: null,
      level: null,
      raw: raw.slice(start, end),
      start,
      end,
      ruleLabel: null,
      firstLines: collectFirstLines(bodyLines, 3)
    });
  }

  const headingCounts = new Map();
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
    const bodyLines = lines.slice(heading.lineIndex + 1, lastNonEmpty + 1).map(line => line.text);
    sections.push({
      key: `heading:${slug}:${occurrence}`,
      kind: "heading",
      heading: heading.text,
      level: heading.level,
      raw: raw.slice(start, end),
      start,
      end,
      ruleLabel: null,
      firstLines: collectFirstLines(bodyLines, 3)
    });
  });

  sections.sort((a, b) => a.start - b.start);
  return { raw, sections };
}

export function serializeLayoutDocument(doc) {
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

export function replaceSectionText(doc, sectionKey, nextRaw) {
  const section = doc?.sections?.find(item => item.key === sectionKey);
  if (!section) return doc?.raw || "";
  const clean = String(nextRaw ?? "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  const updated = {
    ...doc,
    sections: doc.sections.map(item => (
      item.key === sectionKey ? { ...item, raw: clean } : item
    ))
  };
  return serializeLayoutDocument(updated);
}

export function appendSectionToMarkdown(markdown, rawSection) {
  const section = String(rawSection || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!section) return markdown || "";
  const base = String(markdown || "").replace(/\n+$/, "");
  return base ? `${base}\n\n${section}\n` : `${section}\n`;
}

export function getBoxDefinitions(layout) {
  const source = Array.isArray(layout?.boxes) ? layout.boxes : [];
  const boxes = source.map(box => ({ ...box, match: { ...(box.match || {}) } }));
  const fallback = boxes.find(box => box.match?.fallback || box.role === "other" || box.id === "other");
  if (fallback) return { boxes, fallbackId: fallback.id };
  const maxRow = boxes.reduce((max, box) => Math.max(max, Number(box.row) || 0), 0);
  const synthetic = {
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

function matchSectionByConfig(section, boxes, fallbackId, headerLabels, firstH1Key) {
  if (section.kind === "topline") {
    const label = String(headerLabels?.[section.key] || section.ruleLabel || "").toLowerCase();
    if (label && label !== "other") {
      const hit = boxes.find(box => (
        box.id !== fallbackId &&
        (box.match?.headerLabels || []).some(item => String(item).toLowerCase() === label)
      ));
      if (hit) return hit.id;
    }
    return fallbackId;
  }

  if (section.kind === "heading") {
    const headingNorm = normalizeHeading(section.heading || "");
    for (const box of boxes) {
      if (box.id === fallbackId || box.match?.fallback) continue;
      const aliases = [box.name, ...(box.match?.headings || [])]
        .map(normalizeHeading)
        .filter(Boolean);
      if (headingNorm && aliases.includes(headingNorm)) return box.id;
    }
    if (section.key === firstH1Key) {
      const titleBox = boxes.find(box => box.id !== fallbackId && box.match?.firstH1);
      if (titleBox) return titleBox.id;
    }
  }

  return fallbackId;
}

export function mapSectionsToBoxes(doc, layout, { assignments = {}, headerLabels = {} } = {}) {
  const { boxes: boxDefs, fallbackId } = getBoxDefinitions(layout);
  const boxes = boxDefs.map(box => ({ ...box, sections: [] }));
  const boxById = new Map(boxes.map(box => [box.id, box]));
  const firstH1Key = (doc?.sections || []).find(section => section.kind === "heading" && section.level === 1)?.key || null;
  const assigned = {};
  const unmatchedSectionKeys = [];

  for (const section of doc?.sections || []) {
    const override = assignments?.[section.key];
    let boxId = override && boxById.has(override)
      ? override
      : matchSectionByConfig(section, boxes, fallbackId, headerLabels, firstH1Key);
    if (!boxById.has(boxId)) boxId = fallbackId;
    boxById.get(boxId)?.sections.push(section);
    assigned[section.key] = boxId;
    if (boxId === fallbackId) unmatchedSectionKeys.push(section.key);
  }

  return { layoutId: layout?.id || "", boxes, assigned, unmatchedSectionKeys, fallbackId };
}

export function buildSectionText(section) {
  if (!section) return "";
  if (section.kind === "topline") return String(section.raw || "").slice(0, 600);
  const parts = [];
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

function pickLayaLabel(out, options) {
  const raw = Array.isArray(out?.labels) ? out.labels[0] : typeof out === "string" ? out : "";
  if (!raw) return null;
  const wanted = String(raw).trim().toLowerCase();
  return options.find(option => String(option).trim().toLowerCase() === wanted) || null;
}

export async function classifyHeaderLinesWithLaya(doc, classifier) {
  const labels = {};
  for (const section of doc?.sections || []) {
    if (section.kind !== "topline") continue;
    if (section.ruleLabel) {
      labels[section.key] = section.ruleLabel;
      continue;
    }
    if (!classifier) {
      labels[section.key] = "other";
      continue;
    }
    try {
      const out = await classifier(section.raw, HEADER_CLASSIFIER_LABELS, {
        question: "Which kind of header line is this?",
        hypothesis_template: "This line is a {}."
      });
      const picked = pickLayaLabel(out, HEADER_LABEL_OPTIONS);
      labels[section.key] = picked || "other";
    } catch {
      labels[section.key] = "other";
    }
  }
  return labels;
}

export async function matchSectionsWithLaya(doc, layout, classifier, { headerLabels = {} } = {}) {
  const { boxes, fallbackId } = getBoxDefinitions(layout);
  const boxNames = boxes.map(box => box.name);
  const boxByLower = new Map(boxes.map(box => [String(box.name).trim().toLowerCase(), box.id]));
  boxByLower.set("other", fallbackId);
  const computedHeaderLabels = {
    ...(await classifyHeaderLinesWithLaya(doc, classifier)),
    ...headerLabels
  };
  const firstH1Key = (doc?.sections || []).find(section => section.kind === "heading" && section.level === 1)?.key || null;
  const assignments = {};
  let usedLaya = false;
  let layaAvailable = Boolean(classifier);

  for (const section of doc?.sections || []) {
    if (section.kind === "topline") {
      const label = String(computedHeaderLabels[section.key] || section.ruleLabel || "other").toLowerCase();
      if (label && label !== "other") {
        const hit = boxes.find(box => (
          box.id !== fallbackId &&
          (box.match?.headerLabels || []).some(item => String(item).toLowerCase() === label)
        ));
        assignments[section.key] = hit ? hit.id : fallbackId;
      } else {
        assignments[section.key] = fallbackId;
      }
      continue;
    }

    let assigned = null;
    if (layaAvailable) {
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
    assignments[section.key] = assigned || matchSectionByConfig(
      section,
      boxes,
      fallbackId,
      computedHeaderLabels,
      firstH1Key
    );
  }

  return { assignments, headerLabels: computedHeaderLabels, usedLaya };
}

