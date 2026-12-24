import { getBoxDefinitions } from "./layout-model.js";

export function createLayoutScaffold(layout) {
  const { boxes, fallbackId } = getBoxDefinitions(layout);
  const headerKeys = new Set();
  const headerLines = [];
  const headings = [];

  for (const box of boxes) {
    if (box.id === fallbackId || box.match?.fallback) continue;
    const labels = (box.match?.headerLabels || []).map(item => String(item).toLowerCase());
    if (labels.length) {
      const add = (key, line) => {
        if (headerKeys.has(key)) return;
        headerKeys.add(key);
        headerLines.push(line);
      };
      if (labels.includes("topic")) add("topic", "Topic: ");
      else if (labels.includes("title")) add("title", "Title: ");
      if (labels.includes("date")) add("date", "Date: ");
      if (labels.includes("course")) add("course", "Course: ");
    } else if (box.match?.firstH1) {
      headings.push(`# ${box.name}`);
    } else {
      headings.push(`## ${box.name}`);
    }
  }

  const parts = [];
  if (headerLines.length) parts.push(headerLines.join("\n"));
  for (const heading of headings) parts.push(heading);
  return parts.length ? `${parts.join("\n\n")}\n` : "";
}

export function buildLayoutPromptInstruction(layout) {
  if (!layout || layout.id === "plain" || !Array.isArray(layout.boxes)) return "";
  const { boxes, fallbackId } = getBoxDefinitions(layout);
  const names = boxes
    .filter(box => box.id !== fallbackId && !box.match?.fallback)
    .map(box => box.name);
  if (!names.length) return "";
  return `Active layout: ${layout.name}. Sort the note into these labeled boxes and use each box name as its section heading: ${names.join(", ")}. Put leftover text under an "Other" heading. Keep every fact and do not drop text.`;
}
