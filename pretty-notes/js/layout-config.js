const layoutModules = import.meta.glob("../layouts/*.json", {
  eager: true,
  import: "default"
});

const LAYOUT_ORDER = [
  "science",
  "math-lecture",
  "language",
  "history",
  "project-brief",
  "daily-log"
];

export const PLAIN_LAYOUT = {
  id: "plain",
  name: "Plain",
  description: "Plain Markdown with no boxes.",
  columns: 3,
  boxes: []
};

export const LAYOUTS = LAYOUT_ORDER
  .map(id => layoutModules[`../layouts/${id}.json`])
  .filter(Boolean);

export function isLayoutId(id) {
  return id === "plain" || LAYOUTS.some(layout => layout.id === id);
}

export function getLayoutConfig(id) {
  if (!id || id === "plain") return PLAIN_LAYOUT;
  return LAYOUTS.find(layout => layout.id === id) || PLAIN_LAYOUT;
}
