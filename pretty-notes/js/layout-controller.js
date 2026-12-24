import { createLayoutApplier } from "./layout-apply.js";
import { getLayoutConfig, isLayoutId, LAYOUTS, PLAIN_LAYOUT } from "./layout-config.js";
import { appendSectionToMarkdown, mapSectionsToBoxes, parseLayoutDocument, replaceSectionText } from "./layout-model.js";
import { createLayoutView } from "./layout-view.js";

export function setupLayoutController({
  getActiveNote,
  isMobileViewport,
  commitActiveEditor,
  createNote,
  saveNotes,
  onNoteSaved,
  onBodyEdited,
  notify,
  loadClassifierFn
}) {
  const bar = document.getElementById("layoutBar");
  const select = document.getElementById("layoutSelect");
  const editBtn = document.getElementById("layoutEditBtn");
  const statusEl = document.getElementById("layoutStatus");
  const grid = document.getElementById("layoutGrid");
  const noteDocument = document.getElementById("noteDocument");

  let editMode = false;
  let editingSectionKey = null;
  let editingOriginalIndex = -1;
  let editingOriginalStart = -1;
  let editStartBody = "";
  let busy = false;
  let lastRenderedNoteId = "";
  let mobileNoticeNoteId = "";

  const view = createLayoutView({
    grid,
    onEditSection: handleEditSection,
    onSectionInput: handleSectionInput,
    onDoneSection: handleDoneSection,
    onCancelSection: handleCancelSection,
    onMoveSection: handleMoveSection,
    onAddSection: handleAddSection
  });

  if (select) {
    select.innerHTML = "";
    for (const layout of [PLAIN_LAYOUT, ...LAYOUTS]) {
      const option = document.createElement("option");
      option.value = layout.id;
      option.textContent = layout.name;
      select.appendChild(option);
    }
    select.addEventListener("change", () => {
      if (!busy) applyLayout(select.value).catch(() => {});
    });
  }

  editBtn?.addEventListener("click", () => {
    if (!isLayoutActive()) return;
    editMode = !editMode;
    editingSectionKey = null;
    syncBar();
    renderActiveGrid();
  });

  function activeLayoutId() {
    const id = getActiveNote()?.layout;
    return isLayoutId(id) ? id : "plain";
  }

  function isLayoutActive() {
    return !isMobileViewport() && activeLayoutId() !== "plain";
  }

  function syncBar() {
    if (!bar) return;
    if (isMobileViewport()) {
      bar.hidden = true;
      if (grid) grid.hidden = true;
      return;
    }
    bar.hidden = false;
    const layoutId = activeLayoutId();
    if (select) {
      select.value = layoutId;
      select.disabled = busy;
    }
    const active = layoutId !== "plain";
    if (editBtn) {
      editBtn.hidden = !active;
      editBtn.disabled = busy;
      editBtn.setAttribute("aria-pressed", editMode && active ? "true" : "false");
      editBtn.textContent = editMode && active ? "Done" : "Edit";
    }
    if (statusEl && !busy) {
      if (!active) {
        statusEl.textContent = "Plain Markdown";
      } else if (editMode) {
        statusEl.textContent = "Drag a section or use Move to change its box.";
      } else {
        statusEl.textContent = getLayoutConfig(layoutId).description || "";
      }
    }
  }

  function setBusy(next, message = "") {
    busy = Boolean(next);
    if (select) select.disabled = busy;
    if (editBtn) editBtn.disabled = busy;
    if (statusEl) {
      if (busy) statusEl.textContent = message || "Matching sections to boxes…";
      else syncBar();
    }
  }

  function renderActiveGrid() {
    const note = getActiveNote();
    if (!note || activeLayoutId() === "plain") return;
    const layout = getLayoutConfig(activeLayoutId());
    const doc = parseLayoutDocument(note.body || "");
    const assignments = note.layoutAssignments && typeof note.layoutAssignments === "object"
      ? note.layoutAssignments
      : {};
    const headerLabels = note.layoutHeaderLabels && typeof note.layoutHeaderLabels === "object"
      ? note.layoutHeaderLabels
      : {};
    const mapping = mapSectionsToBoxes(doc, layout, { assignments, headerLabels });
    view.render({ layout, doc, mapping, editMode, editingSectionKey }).catch(() => {});
  }

  function syncActiveNote({ mobile = isMobileViewport() } = {}) {
    const note = getActiveNote();
    if (mobile) {
      editMode = false;
      editingSectionKey = null;
      view.closeMenus();
      if (bar) bar.hidden = true;
      if (grid) {
        grid.hidden = true;
        grid.innerHTML = "";
      }
      if (note && activeLayoutId() !== "plain") {
        const layout = getLayoutConfig(activeLayoutId());
        if (mobileNoticeNoteId !== note.id) {
          mobileNoticeNoteId = note.id;
          notify?.({
            level: "info",
            title: "Layout is desktop only",
            message: `"${layout.name}" opens as plain Markdown on mobile. Open this note on desktop to use its boxes.`,
            dedupeKey: `layout-mobile:${note.id}`,
            silentToast: false
          });
        }
      } else if (activeLayoutId() === "plain") {
        mobileNoticeNoteId = "";
      }
      return false;
    }

    if (!bar) return false;
    bar.hidden = false;
    const layoutId = activeLayoutId();
    if (layoutId === "plain") {
      editMode = false;
      editingSectionKey = null;
      lastRenderedNoteId = note?.id || "";
      view.closeMenus();
      if (grid) {
        grid.hidden = true;
        grid.innerHTML = "";
      }
      if (noteDocument) noteDocument.hidden = false;
      syncBar();
      return false;
    }

    if (lastRenderedNoteId !== (note?.id || "")) {
      editMode = false;
      editingSectionKey = null;
    }
    lastRenderedNoteId = note?.id || "";
    if (noteDocument) noteDocument.hidden = true;
    if (grid) grid.hidden = false;
    syncBar();
    renderActiveGrid();
    return true;
  }

  function refresh() {
    if (isLayoutActive()) renderActiveGrid();
  }

  function handleEditSection(sectionKey) {
    const note = getActiveNote();
    if (!note) return;
    const doc = parseLayoutDocument(note.body || "");
    const idx = doc.sections.findIndex(section => section.key === sectionKey);
    if (idx < 0) return;
    view.closeMenus();
    editingSectionKey = sectionKey;
    editingOriginalIndex = idx;
    editingOriginalStart = doc.sections[idx].start;
    editStartBody = note.body || "";
    renderActiveGrid();
  }

  function handleSectionInput(sectionKey, value) {
    const note = getActiveNote();
    if (!note) return;
    const doc = parseLayoutDocument(note.body || "");
    if (!doc.sections.some(section => section.key === sectionKey)) return;
    note.body = replaceSectionText(doc, sectionKey, value);
    note.updatedAt = Date.now();
    saveNotes?.();
    onBodyEdited?.();
  }

  function handleDoneSection(sectionKey) {
    const note = getActiveNote();
    if (!note) return;
    const oldKey = editingSectionKey || sectionKey;
    const oldIndex = editingOriginalIndex;
    const oldStart = editingOriginalStart;
    editingSectionKey = null;
    editingOriginalIndex = -1;
    editingOriginalStart = -1;
    editStartBody = "";

    const newDoc = parseLayoutDocument(note.body || "");
    if (oldKey && !newDoc.sections.some(section => section.key === oldKey)) {
      const candidate = newDoc.sections[oldIndex];
      if (candidate && candidate.start === oldStart) {
        if (note.layoutAssignments?.[oldKey] && !note.layoutAssignments[candidate.key]) {
          note.layoutAssignments[candidate.key] = note.layoutAssignments[oldKey];
        }
        if (note.layoutHeaderLabels?.[oldKey]) {
          note.layoutHeaderLabels[candidate.key] = note.layoutHeaderLabels[oldKey];
        }
      }
      if (note.layoutAssignments) delete note.layoutAssignments[oldKey];
      if (note.layoutHeaderLabels) delete note.layoutHeaderLabels[oldKey];
      saveNotes?.();
    }
    renderActiveGrid();
  }

  function handleCancelSection() {
    const note = getActiveNote();
    if (!note) return;
    if (editStartBody !== "") {
      note.body = editStartBody;
      note.updatedAt = Date.now();
      saveNotes?.();
      onBodyEdited?.();
    }
    editingSectionKey = null;
    editingOriginalIndex = -1;
    editingOriginalStart = -1;
    editStartBody = "";
    renderActiveGrid();
  }

  function handleMoveSection(sectionKey, boxId) {
    if (!editMode) return;
    const note = getActiveNote();
    if (!note) return;
    const layout = getLayoutConfig(activeLayoutId());
    if (!layout.boxes?.some(box => box.id === boxId)) return;
    const doc = parseLayoutDocument(note.body || "");
    if (!doc.sections.some(section => section.key === sectionKey)) return;
    const mapping = mapSectionsToBoxes(doc, layout, {
      assignments: note.layoutAssignments || {},
      headerLabels: note.layoutHeaderLabels || {}
    });
    if (mapping.assigned[sectionKey] === boxId) return;
    note.layoutAssignments = { ...(note.layoutAssignments || {}), [sectionKey]: boxId };
    note.updatedAt = Date.now();
    saveNotes?.();
    renderActiveGrid();
  }

  function handleAddSection(boxId) {
    const note = getActiveNote();
    if (!note) return;
    const layout = getLayoutConfig(activeLayoutId());
    const box = layout.boxes?.find(item => item.id === boxId);
    if (!box) return;
    note.body = appendSectionToMarkdown(note.body || "", `## ${box.name}`);
    note.updatedAt = Date.now();
    const doc = parseLayoutDocument(note.body);
    const newSection = [...doc.sections].reverse().find(section => (
      section.kind === "heading" && section.heading === box.name
    ));
    if (newSection) {
      note.layoutAssignments = { ...(note.layoutAssignments || {}), [newSection.key]: boxId };
      editingSectionKey = newSection.key;
      editingOriginalIndex = doc.sections.indexOf(newSection);
      editingOriginalStart = newSection.start;
      editStartBody = note.body;
    }
    saveNotes?.();
    onBodyEdited?.();
    renderActiveGrid();
  }

  const { applyLayout } = createLayoutApplier({
    getActiveNote,
    isMobileViewport,
    commitActiveEditor,
    createNote,
    saveNotes,
    onNoteSaved,
    notify,
    loadClassifierFn,
    isBusy: () => busy,
    setBusy,
    onProgress: message => {
      if (busy && statusEl) statusEl.textContent = message;
    },
    resetEditing: () => {
      editMode = false;
      editingSectionKey = null;
      editingOriginalIndex = -1;
      editingOriginalStart = -1;
      editStartBody = "";
      view.closeMenus();
    }
  });

  function getSectionRangeInfo(sectionKey) {
    const note = getActiveNote();
    if (!note || !sectionKey) return null;
    const doc = parseLayoutDocument(note.body || "");
    const section = doc.sections.find(item => item.key === sectionKey);
    if (!section) return null;
    return { start: section.start, end: section.end, raw: section.raw };
  }

  return {
    syncActiveNote,
    refresh,
    applyLayout,
    isLayoutActive,
    getSectionRangeInfo
  };
}
