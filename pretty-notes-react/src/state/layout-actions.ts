import type { LayaClassifier } from "../core/ai/laya-router.ts";
import { ensureWebGpuFailureCaptured, loadClassifier } from "../core/ai/runtime.ts";
import { getLayoutConfig, isLayoutId, LAYOUTS } from "../core/layouts/config.ts";
import { mapSectionsToBoxes, matchSectionsWithLaya, parseLayoutDocument } from "../core/layouts/model.ts";
import { createLayoutScaffold } from "../core/layouts/scaffold.ts";
import { suggestLayoutForNote } from "../core/layouts/suggest.ts";
import type { SuggestLayoutResult } from "../core/layouts/suggest.ts";
import type { LayoutPatch } from "./notes-store.tsx";

export type LoadClassifierFn = typeof loadClassifier;

export async function hasUsableWebGpuAdapter(timeoutMs = 500): Promise<boolean> {
  const gpu = (
    globalThis.navigator as { gpu?: { requestAdapter?: () => Promise<unknown> } } | undefined
  )?.gpu;
  if (!gpu || typeof gpu.requestAdapter !== "function") return false;
  try {
    const adapter = await Promise.race([
      gpu.requestAdapter().catch(() => null),
      new Promise<null>(resolve => setTimeout(() => resolve(null), timeoutMs))
    ]);
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function tryLoadLayaClassifier({
  loadClassifierFn,
  onStatus,
  signal,
  requireWebGpu = false
}: {
  loadClassifierFn?: LoadClassifierFn;
  onStatus?: (message: string) => void;
  signal?: AbortSignal | null;
  requireWebGpu?: boolean;
}): Promise<{ classifier: LayaClassifier | null; error: unknown }> {
  if (typeof loadClassifierFn === "function") {
    try {
      const classifier = await loadClassifierFn(onStatus, signal ?? null);
      return { classifier, error: null };
    } catch (err) {
      return { classifier: null, error: err };
    }
  }

  const usableGpu = await hasUsableWebGpuAdapter();
  if (!usableGpu) {
    return {
      classifier: null,
      error: requireWebGpu ? new Error("No WebGPU adapter found.") : null
    };
  }

  try {
    const classifier = await loadClassifier(onStatus, signal ?? null);
    return { classifier, error: null };
  } catch (err) {
    return { classifier: null, error: err };
  }
}

export interface ApplyLayoutOutcome {
  layoutId: string;
  body: string;
  patch: LayoutPatch;
  usedLaya: boolean;
  unmatchedCount: number;
  statusText: string;
  toastLevel: "success" | "info";
  toastTitle: string;
  toastMessage: string;
  aiError?: unknown;
  aiDebug?: string;
}

export async function runApplyLayout({
  layoutId,
  noteBody,
  headerLabels = {},
  loadClassifierFn,
  onStatus,
  signal
}: {
  layoutId: string | null | undefined;
  noteBody: string;
  headerLabels?: Record<string, string>;
  loadClassifierFn?: LoadClassifierFn;
  onStatus?: (message: string) => void;
  signal?: AbortSignal | null;
}): Promise<ApplyLayoutOutcome> {
  const id = isLayoutId(layoutId) ? (layoutId as string) : "plain";

  if (id === "plain") {
    return {
      layoutId: "plain",
      body: noteBody,
      patch: { layout: "plain" },
      usedLaya: false,
      unmatchedCount: 0,
      statusText: "Plain Markdown note",
      toastLevel: "info",
      toastTitle: "Switched to Plain",
      toastMessage: "Cleared the subject grid while keeping every word of your note."
    };
  }

  const layout = getLayoutConfig(id);
  const currentBody = String(noteBody || "");

  if (!currentBody.trim()) {
    const scaffold = createLayoutScaffold(layout);
    const doc = parseLayoutDocument(scaffold);
    const mapping = mapSectionsToBoxes(doc, layout);
    return {
      layoutId: id,
      body: scaffold,
      patch: {
        layout: id,
        body: scaffold,
        layoutAssignments: mapping.assigned,
        layoutHeaderLabels: {}
      },
      usedLaya: false,
      unmatchedCount: mapping.unmatchedSectionKeys.length,
      statusText: `${layout.name} scaffold ready`,
      toastLevel: "success",
      toastTitle: "Layout applied",
      toastMessage: `${layout.name} layout set. Empty boxes are ready for new sections.`
    };
  }

  onStatus?.("Matching sections to boxes…");
  const { classifier, error: loadError } = await tryLoadLayaClassifier({ loadClassifierFn, onStatus, signal });
  let aiError: unknown = loadError;
  let aiDebug = aiError
    ? await ensureWebGpuFailureCaptured("layoutApply", aiError).catch(() => "")
    : "";

  const doc = parseLayoutDocument(currentBody);
  let match;
  try {
    match = await matchSectionsWithLaya(doc, layout, classifier, { headerLabels });
  } catch (err) {
    aiError = aiError ?? err;
    if (!aiDebug && aiError) {
      aiDebug = await ensureWebGpuFailureCaptured("layoutApply", aiError).catch(() => "");
    }
    match = await matchSectionsWithLaya(doc, layout, null, { headerLabels });
  }

  const mapping = mapSectionsToBoxes(doc, layout, {
    assignments: match.assignments,
    headerLabels: match.headerLabels
  });
  const unmatchedCount = mapping.unmatchedSectionKeys.length;
  const statusText = unmatchedCount
    ? `${unmatchedCount} section${unmatchedCount === 1 ? "" : "s"} in Other`
    : "All sections matched";

  return {
    layoutId: id,
    body: currentBody,
    patch: {
      layout: id,
      layoutAssignments: match.assignments,
      layoutHeaderLabels: match.headerLabels
    },
    usedLaya: match.usedLaya,
    unmatchedCount,
    statusText,
    toastLevel: unmatchedCount ? "info" : "success",
    toastTitle: "Layout applied",
    toastMessage: unmatchedCount
      ? `${layout.name} layout set. ${unmatchedCount} section${unmatchedCount === 1 ? "" : "s"} in Other, so no text was lost.`
      : `${layout.name} layout set. Every section matched a box.`,
    ...(aiError ? { aiError, aiDebug } : {})
  };
}

export function buildNewLayoutNotePatch(layoutId: string | null | undefined): {
  layoutId: string;
  body: string;
  layoutAssignments: Record<string, string>;
  layoutHeaderLabels: Record<string, string>;
} {
  const id = isLayoutId(layoutId) ? (layoutId as string) : "plain";
  if (id === "plain") {
    return { layoutId: "plain", body: "", layoutAssignments: {}, layoutHeaderLabels: {} };
  }
  const layout = getLayoutConfig(id);
  const body = createLayoutScaffold(layout);
  const mapping = mapSectionsToBoxes(parseLayoutDocument(body), layout);
  return {
    layoutId: id,
    body,
    layoutAssignments: mapping.assigned,
    layoutHeaderLabels: {}
  };
}

export interface SuggestLayoutOutcome extends SuggestLayoutResult {
  aiError: unknown;
  aiDebug: string;
}

export async function runSuggestLayout({
  markdown,
  loadClassifierFn,
  onStatus,
  signal
}: {
  markdown: string;
  loadClassifierFn?: LoadClassifierFn;
  onStatus?: (message: string) => void;
  signal?: AbortSignal | null;
}): Promise<SuggestLayoutOutcome> {
  if (!String(markdown || "").trim()) {
    const empty = await suggestLayoutForNote("", null, LAYOUTS);
    return { ...empty, aiError: null, aiDebug: "" };
  }
  onStatus?.("Matching best layout…");
  const { classifier, error } = await tryLoadLayaClassifier({
    loadClassifierFn,
    onStatus,
    signal,
    requireWebGpu: true
  });

  if (error || !classifier) {
    const err = error ?? new Error("WebGPU isn't available in this browser.");
    const aiDebug = await ensureWebGpuFailureCaptured("layoutSuggest", err).catch(() => "");
    const fallbackResult = await suggestLayoutForNote(markdown, null, LAYOUTS);
    return { ...fallbackResult, aiError: err, aiDebug };
  }

  try {
    const result = await suggestLayoutForNote(markdown, classifier, LAYOUTS);
    return { ...result, aiError: null, aiDebug: "" };
  } catch (err) {
    const aiDebug = await ensureWebGpuFailureCaptured("layoutSuggest", err).catch(() => "");
    const fallbackResult = await suggestLayoutForNote(markdown, null, LAYOUTS);
    return { ...fallbackResult, aiError: err, aiDebug };
  }
}

export interface MatchLayoutsDialogOutcome {
  result: SuggestLayoutResult;
  aiError: unknown;
  aiDebug: string;
}

export async function runMatchLayoutsForDialog({
  markdown,
  loadClassifierFn,
  onStatus,
  signal
}: {
  markdown: string;
  loadClassifierFn?: LoadClassifierFn;
  onStatus?: (message: string) => void;
  signal?: AbortSignal | null;
}): Promise<MatchLayoutsDialogOutcome> {
  onStatus?.("Scoring layouts with Laya…");
  const { classifier, error } = await tryLoadLayaClassifier({
    loadClassifierFn,
    onStatus,
    signal,
    requireWebGpu: true
  });

  if (error || !classifier) {
    const err = error ?? new Error("WebGPU isn't available in this browser.");
    const aiDebug = await ensureWebGpuFailureCaptured("layoutMatch", err).catch(() => "");
    const fallbackResult = await suggestLayoutForNote(markdown, null, LAYOUTS);
    return { result: fallbackResult, aiError: err, aiDebug };
  }

  try {
    const result = await suggestLayoutForNote(markdown, classifier, LAYOUTS);
    return { result, aiError: null, aiDebug: "" };
  } catch (err) {
    const aiDebug = await ensureWebGpuFailureCaptured("layoutMatch", err).catch(() => "");
    const fallbackResult = await suggestLayoutForNote(markdown, null, LAYOUTS);
    return { result: fallbackResult, aiError: err, aiDebug };
  }
}
