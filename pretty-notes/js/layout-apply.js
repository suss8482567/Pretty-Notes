import { loadClassifier } from "./ai-runtime.js";
import { getLayoutConfig, isLayoutId } from "./layout-config.js";
import { hasUsableWebGpuAdapter, loadOptionalLayoutClassifier, runWithBusyLayout } from "./layout-gpu.js";
import { createLayoutScaffold } from "./layout-scaffold.js";
import { mapSectionsToBoxes, matchSectionsWithLaya, parseLayoutDocument } from "./layout-model.js";
import { generateId } from "./storage.js";

export { hasUsableWebGpuAdapter };

export function createLayoutApplier({
  getActiveNote,
  isMobileViewport,
  commitActiveEditor,
  createNote,
  saveNotes,
  onNoteSaved,
  notify,
  loadClassifierFn = loadClassifier,
  hasUsableWebGpuAdapterFn = hasUsableWebGpuAdapter,
  isBusy,
  setBusy,
  onProgress,
  resetEditing
}) {
  async function applyLayout(layoutId, { newNote = false } = {}) {
    const id = isLayoutId(layoutId) ? layoutId : "plain";
    if (isBusy()) return;
    commitActiveEditor();
    resetEditing?.();

    if (newNote) {
      const layout = getLayoutConfig(id);
      const body = id === "plain" ? "" : createLayoutScaffold(layout);
      const note = { id: generateId(), title: "", body, updatedAt: Date.now() };
      if (id !== "plain") {
        note.layout = id;
        note.layoutHeaderLabels = {};
        note.layoutAssignments = mapSectionsToBoxes(parseLayoutDocument(body), layout).assigned;
      }
      createNote?.(note);
      onNoteSaved?.();
      notify?.({
        level: "success",
        title: "Layout note created",
        message: id === "plain" ? "Created a plain note." : `Created a ${layout.name} note.`
      });
      return;
    }

    const note = getActiveNote();
    if (!note) return;
    const noteId = note.id;

    if (id === "plain") {
      delete note.layout;
      delete note.layoutAssignments;
      delete note.layoutHeaderLabels;
      note.updatedAt = Date.now();
      saveNotes?.();
      onNoteSaved?.();
      return;
    }

    const layout = getLayoutConfig(id);
    let body = note.body || "";
    if (!body.trim()) {
      body = createLayoutScaffold(layout);
      note.body = body;
      note.layout = id;
      note.layoutHeaderLabels = {};
      note.layoutAssignments = mapSectionsToBoxes(parseLayoutDocument(body), layout).assigned;
      note.updatedAt = Date.now();
      saveNotes?.();
      onNoteSaved?.();
      notify?.({
        level: "success",
        title: "Layout applied",
        message: `${layout.name} layout set. Empty boxes are ready for new sections.`
      });
      return;
    }

    const outcome = await runWithBusyLayout({
      isBusy,
      setBusy,
      task: async () => {
        const classifier = await loadOptionalLayoutClassifier({
          isMobileViewport,
          hasUsableWebGpuAdapterFn,
          loadClassifierFn,
          onProgress
        });
        const latest = getActiveNote();
        if (!isBusy() || !latest || latest.id !== noteId) return null;

        const currentBody = latest.body || "";
        const doc = parseLayoutDocument(currentBody);
        let match;
        try {
          match = await matchSectionsWithLaya(doc, layout, classifier);
        } catch {
          match = await matchSectionsWithLaya(doc, layout, null);
        }
        if (!isBusy()) return null;
        latest.layout = id;
        latest.layoutAssignments = match.assignments;
        latest.layoutHeaderLabels = match.headerLabels || {};
        latest.updatedAt = Date.now();
        saveNotes?.();
        setBusy(false);
        onNoteSaved?.();
        return { doc, match };
      }
    });

    if (!outcome) return;

    const mapping = mapSectionsToBoxes(outcome.doc, layout, {
      assignments: outcome.match.assignments,
      headerLabels: outcome.match.headerLabels
    });
    const unmatched = mapping.unmatchedSectionKeys.length;
    notify?.({
      level: unmatched ? "info" : "success",
      title: "Layout applied",
      message: unmatched
        ? `${layout.name} layout set. ${unmatched} section${unmatched === 1 ? "" : "s"} in Other, so no text was lost.`
        : `${layout.name} layout set. Every section matched a box.`
    });
  }

  return { applyLayout };
}
