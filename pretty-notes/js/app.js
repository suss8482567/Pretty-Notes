import { renderBackendOptions } from "../../shared/js/providers-ui.js";
import { GLOBAL_KEYS } from "../../shared/js/storage.js";
import { PROMPTS } from "./constants.js";
import { buildFinal, chunk, esc, repair } from "./diff-repair.js";
import { renderAiStreamText, renderDiffReview, renderDiffStreamState } from "./diff-view.js";
import { checkAborted, ensureWebGpuFailureCaptured, formatAiError, getWebGPUInfo, loadClassifier, raceWithAbort, resolveRunner } from "./ai-runtime.js";
import { setupDialogs } from "./dialogs.js";
import { getIconSvg, hydrateIcons } from "./icons.js";
import { createLiveEditor } from "./live-editor.js";
import { getLayoutConfig } from "./layout-config.js";
import { setupLayoutController } from "./layout-controller.js";
import { createMobileEditor } from "./mobile-editor.js";
import { setupNotifications } from "./notifications.js";
import { computeNoteStats, deriveSnippet, formatRelativeTime } from "./preferences.js";
import { renderMarkdownInto } from "./preview.js";
import {
  buildExportMarkdown,
  deriveTitle,
  downloadText,
  generateId,
  loadCustomTemplatesState,
  loadJSON,
  loadNotesState,
  loadProvidersState,
  loadSelectedBackend,
  saveJSON
} from "./storage.js";
import { getTestTextPreset, TEST_TEXT_PRESETS } from "./test-texts.js";
import { watchDocumentAppearance } from "./theme.js";
import {
  animateNoteSwitch,
  runViewTransition
} from "./motion.js";
import {
  attachHoldToConfirm,
  attachLongPress,
  installSwipeRevealBehavior,
  setupMobileDrawerGestures,
  setupPullToCreate,
  setupSheetSwipeDismiss,
  setupTopbarNoteSwipe
} from "./mobile-gestures.js";
import { createMobileIslandsController } from "./mobile-islands.js";
import { createMobileSheetMorphController } from "./mobile-sheet-morph.js";
import { createMobileIdleController } from "./mobile-idle.js";
import { canIdleHideIslands } from "./island-motion-math.js";
import { createSelectionPrettyController } from "./selection-pretty.js";
import { applySelectionReplacement, formatSelectionSummaryLabel, resolveSelectionScope } from "./selection-range.js";

const $ = id => document.getElementById(id);
const shellEl = document.querySelector(".app-shell");
const noteDocumentEl = $("noteDocument");
const statusEl = $("status");

const initialNotes = loadNotesState();
const state = {
  notes: initialNotes.notes,
  activeNoteId: initialNotes.activeNoteId,
  providers: loadProvidersState(),
  customTemplates: loadCustomTemplatesState(),
  selectedBackend: loadSelectedBackend()
};

let runs = [];
let prev = "";
let final = "";
let reviewMode = "pretty";
let reviewAction = "pretty";
let reviewScope = null;
let showAllFlags = false;
let isStreamingReview = false;
let abortController = null;
let activeRequestId = 0;
let lastAiRaw = "";
let lastDeleted = null;

const getActiveNote = () => state.notes.find(n => n.id === state.activeNoteId) || state.notes[0];

const studioColEl = document.querySelector(".studio-col");
const mobileEditorShellEl = $("mobileEditorShell");
const mobileBottomDockEl = $("mobileBottomDock");
const mobilePrimaryBarEl = $("mobilePrimaryBar");
const mobileListsBarEl = $("mobileListsBar");
const mobileFormatBarEl = $("mobileFormatBar");
const mobileActionBarEl = $("mobileActionBar");

let mobileDockMode = "primary"; // "primary" | "lists" | "format" | "action"
let mobileEditingActive = false;
let isReviewing = false;
let isAiBusy = false;
let reviewNoteId = null;
let lastUndoNoteId = null;
let aiPanelNoteId = null;
let activeAiTask = null; // { id, noteId, noteTitle, modelLabel, stage, percent }
let actionTargetNoteId = null;
let swipeReveal = null;
let layoutController = null;
let selectionPretty = null;

const notifications = setupNotifications({
  isEditing: () => (
    document.activeElement?.tagName === "TEXTAREA" ||
    document.activeElement?.classList?.contains("tbl-cell") ||
    Boolean(document.activeElement?.isContentEditable) ||
    document.activeElement?.id === "mobileTitleInput"
  )
});

const mobileIslands = createMobileIslandsController({
  topbarEl: document.querySelector(".topbar"),
  backBtnEl: $("mobileBackBtn"),
  actionIslandEl: document.querySelector(".mob-action-island"),
  taskBtnEl: $("mobileTaskBtn"),
  undoBtnEl: $("mobileUndoBtn"),
  redoBtnEl: $("mobileRedoBtn"),
  doneBtnEl: $("mobileDoneBtn"),
  moreBtnEl: $("mobileMoreBtn"),
  dockEl: mobileBottomDockEl,
  dockCapsuleEl: $("mobDockCapsule"),
  bars: {
    primary: mobilePrimaryBarEl,
    lists: mobileListsBarEl,
    format: mobileFormatBarEl,
    action: mobileActionBarEl
  },
  scrollTargets: [mobileEditorShellEl, $("review")],
  isMobile: () => mobileMql?.matches ?? false,
  isLocked: () => mobileEditingActive || isReviewing || Boolean(mobileSheetMorph?.isAnyOpen()),
  onDockModeChange: mode => {
    mobileDockMode = mode;
    mobileIdle?.sync();
  }
});

let mobileIdle = null;

const islandSheetEls = [$("templatesDlg"), $("diagramsDlg"), $("aiWritingDlg")].filter(Boolean);
const mobileSheetMorph = createMobileSheetMorphController({
  dockEl: mobileBottomDockEl,
  dockCapsuleEl: $("mobDockCapsule"),
  sheets: islandSheetEls,
  isMobile: () => mobileMql?.matches ?? false,
  onBeforeOpen: () => {
    mobileIdle?.wake({ reschedule: false });
    mobileIslands.revealDock();
  },
  onStateChange: () => {
    mobileIdle?.sync();
  }
});

mobileIdle = createMobileIdleController({
  topbarEl: document.querySelector(".topbar"),
  dockEl: mobileBottomDockEl,
  canHide: () =>
    canIdleHideIslands({
      isMobile: mobileMql?.matches ?? false,
      editing: mobileEditingActive,
      reviewing: isReviewing,
      dockMode: mobileDockMode,
      sheetOpen: mobileSheetMorph.isAnyOpen() || Boolean(document.querySelector("dialog[open]")),
      popoverOpen: Boolean(document.querySelector(":popover-open")),
      aiTaskActive: Boolean(activeAiTask && isAiBusy),
      notesScreen: Boolean(shellEl?.classList.contains("mobile-notes-screen"))
    }),
  onWake: () => {
    mobileIslands.revealDock();
  }
});

function setMobileDockMode(nextMode, opts) {
  mobileDockMode = nextMode;
  mobileIslands.setDockMode(nextMode, opts);
  mobileIdle.sync();
}

function parsePercentFromStatus(msg) {
  const m = String(msg || "").match(/\b(\d{1,3})\s*%/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

function syncMobileTaskIsland() {
  const taskBtn = $("mobileTaskBtn");
  const pctEl = $("mobileTaskPct");
  const pop = $("mobileTaskPopover");
  const titleEl = $("mobileTaskNoteTitle");
  const modelEl = $("mobileTaskModel");
  const stageEl = $("mobileTaskStage");
  const fillEl = $("mobileTaskProgressFill");

  const active = Boolean(activeAiTask && isAiBusy);
  if (taskBtn) {
    if (active) {
      const pctLabel = activeAiTask.percent !== null ? `${activeAiTask.percent}%` : "";
      if (pctEl) pctEl.textContent = pctLabel;
      taskBtn.setAttribute(
        "aria-label",
        `AI task running on ${activeAiTask.noteTitle}${pctLabel ? ` (${pctLabel})` : ""}`
      );
    } else if (pop?.matches?.(":popover-open")) {
      try { pop.hidePopover?.(); } catch {}
    }
  }
  if (active) {
    if (titleEl) titleEl.textContent = activeAiTask.noteTitle || "Active note";
    if (modelEl) modelEl.textContent = activeAiTask.modelLabel || "AI";
    if (stageEl) stageEl.textContent = activeAiTask.stage || "Working…";
    if (fillEl) {
      if (activeAiTask.percent !== null) {
        fillEl.dataset.indeterminate = "false";
        fillEl.style.transform = `scaleX(${Math.max(0.04, activeAiTask.percent / 100)})`;
      } else {
        fillEl.dataset.indeterminate = "true";
        fillEl.style.transform = "";
      }
    }
  }
}

function syncMobileTopControls() {
  const showDone = mobileEditingActive && !isReviewing;
  const showTask = Boolean(activeAiTask && isAiBusy);
  syncMobileTaskIsland();
  mobileIslands.syncTopControls({
    showDone,
    showTask,
    canUndo: !isReviewing && mobileEditor.canUndo(),
    canRedo: !isReviewing && mobileEditor.canRedo()
  });
}

function updateMobileFormatPressed(fmtState) {
  if (!mobileBottomDockEl || !fmtState) return;
  mobileBottomDockEl.querySelectorAll("[data-fmt]").forEach(btn => {
    const k = btn.dataset.fmt;
    if (k in fmtState && typeof fmtState[k] === "boolean") {
      btn.setAttribute("aria-pressed", fmtState[k] ? "true" : "false");
    }
  });
}

const liveEditor = createLiveEditor({
  container: noteDocumentEl,
  onInput: nextMd => {
    const n = getActiveNote();
    n.body = nextMd;
    n.updatedAt = Date.now();
    saveJSON("pn_notes", state.notes);
    updateActiveHeaderMeta();
    renderSidebarList();
    $("undo").hidden = true;
  },
  onOpenTemplates: () => dialogs.openTemplates(),
  onRunAiAction: action => runAction(action),
  onOpenTestText: () => {
    try {
      $("testTextMenu").showPopover?.();
    } catch {
      $("openTestText")?.click();
    }
  },
  onEditingStateChange: ({ active }) => {
    studioColEl?.classList.toggle("is-editing-any", Boolean(active));
  },
  isAiAvailable: () => {
    if (state.selectedBackend?.startsWith("ext:")) {
      const p = state.providers[state.selectedBackend.slice(4)];
      return Boolean(p && (!p.needsKey || p.apiKey) && p.model?.trim());
    }
    return Boolean(navigator.gpu);
  }
});

const mobileEditor = createMobileEditor({
  container: mobileEditorShellEl,
  onChange: ({ title, body }) => {
    const n = getActiveNote();
    n.title = title;
    n.body = body;
    n.updatedAt = Date.now();
    saveJSON("pn_notes", state.notes);
    updateActiveHeaderMeta();
    renderSidebarList();
    $("undo").hidden = true;
  },
  onOpenTemplates: () => dialogs.openTemplates(),
  onRunAiAction: action => runAction(action),
  isAiAvailable: () => {
    if (state.selectedBackend?.startsWith("ext:")) {
      const p = state.providers[state.selectedBackend.slice(4)];
      return Boolean(p && (!p.needsKey || p.apiKey) && p.model?.trim());
    }
    return Boolean(navigator.gpu);
  },
  onHistoryChange: () => syncMobileTopControls(),
  onEditingStateChange: ({ active }) => {
    mobileEditingActive = Boolean(active);
    studioColEl?.classList.toggle("is-editing-any", Boolean(active));
    if (active) mobileIslands.revealDock();
    syncMobileTopControls();
    mobileIdle.sync();
  },
  onFormatStateChange: fmtState => updateMobileFormatPressed(fmtState)
});

let lastThemeKey = "";
const appearance = watchDocumentAppearance({
  onThemeApplied: (resolved, normalized) => {
    const pal = normalized?.palette || document.documentElement?.dataset?.palette || "paper";
    const scheme = resolved || document.querySelector('meta[name="color-scheme"]')?.content || "system";
    const key = `${pal}:${scheme}`;
    if (lastThemeKey && lastThemeKey === key) return;
    lastThemeKey = key;
    liveEditor.refreshTheme();
    layoutController?.refresh();
    mobileEditor.refreshTheme();
  }
});

const mobileMql = window.matchMedia?.("(max-width: 820px)");

function isMobileViewport() {
  return mobileMql?.matches ?? false;
}

function syncActiveViewportEditorMode() {
  const mobile = isMobileViewport();
  if (noteDocumentEl) noteDocumentEl.hidden = mobile;
  if (mobileEditorShellEl) mobileEditorShellEl.hidden = !mobile;
  if (!mobile) {
    setMobileDockMode("primary");
  }
}

function setSidebarOpen(open, persistDesktop = true) {
  const rail = $("notesRail");
  const backdrop = $("railBackdrop");
  delete rail.dataset.swiping;
  delete backdrop.dataset.swiping;
  rail.style.transform = "";
  backdrop.style.opacity = "";

  shellEl.classList.toggle("rail-collapsed", !open);
  $("toggleRail").setAttribute("aria-expanded", open ? "true" : "false");
  const mobile = isMobileViewport();
  backdrop.hidden = !mobile || !open;
  if (open) {
    swipeReveal?.alignAll();
    try {
      $("mobileMoreMenu")?.hidePopover?.();
    } catch {
      // Ignore unsupported popover state.
    }
  }
  if (!mobile && persistDesktop) {
    appearance.update({ sidebarOpen: open });
  }
}

function setMobileScreen(screen) {
  const wasNotes = shellEl.classList.contains("mobile-notes-screen");
  const showNotes = screen === "notes";
  shellEl.classList.toggle("mobile-notes-screen", showNotes);
  if (!showNotes) {
    if (wasNotes) mobileIslands.playEnter();
    mobileIdle.sync();
    return;
  }
  mobileIdle.wake({ reschedule: false });
  setSidebarOpen(false, false);
  swipeReveal?.alignAll();
  try {
    $("mobileMoreMenu")?.hidePopover?.();
  } catch {
    // Ignore unsupported popover state.
  }
  $("noteList")?.scrollTo?.({ top: 0 });
}

mobileMql?.addEventListener?.("change", e => {
  if (e.matches) {
    liveEditor.commit();
  } else {
    mobileEditor.commit();
  }
  if (!e.matches) shellEl.classList.remove("mobile-notes-screen");
  syncActiveViewportEditorMode();
  loadActiveNoteIntoUI();
  setSidebarOpen(e.matches ? false : appearance.getState().sidebarOpen, false);
});

function commitActiveEditor() {
  if (isMobileViewport()) mobileEditor.commit();
  else if (!layoutController?.isLayoutActive()) liveEditor.commit();
}

function getActiveBodyMarkdown() {
  if (isMobileViewport()) return mobileEditor.getNoteSnapshot().body;
  if (layoutController?.isLayoutActive()) return getActiveNote()?.body || "";
  return liveEditor.getValue();
}

function switchNoteById(noteId, { closeMobileRail = true } = {}) {
  const target = state.notes.find(n => n.id === noteId);
  if (!target) return;
  const switched = state.activeNoteId !== target.id;
  commitActiveEditor();
  selectionPretty?.clearSelection();
  state.activeNoteId = target.id;
  saveJSON("pn_active_id", state.activeNoteId);
  if (switched && (isReviewing || isStreamingReview)) {
    // Allow browsing other notes without losing pending diff review context
    $("aiPanel").hidden = true;
    isStreamingReview = false;
    mode(false);
  }
  loadActiveNoteIntoUI({ animateSwitch: switched });
  if (closeMobileRail && isMobileViewport()) setMobileScreen("editor");
}

function stepActiveNote(delta) {
  if (state.notes.length < 2) return;
  const idx = state.notes.findIndex(n => n.id === state.activeNoteId);
  if (idx < 0) return;
  const nextIdx = (idx + delta + state.notes.length) % state.notes.length;
  switchNoteById(state.notes[nextIdx].id, { closeMobileRail: false });
}

function renderSidebarList() {
  const query = ($("noteSearch").value || "").trim().toLowerCase();
  const list = $("noteList");
  list.innerHTML = "";

  const filtered = query
    ? state.notes.filter(n => `${n.title || ""}\n${n.body || ""}`.toLowerCase().includes(query))
    : state.notes;

  $("railCount").textContent = `${state.notes.length} note${state.notes.length === 1 ? "" : "s"}`;

  if (!filtered.length) {
    list.innerHTML = `<p class="muted m0" style="padding:10px">No notes matching "${esc(query)}".</p>`;
    return;
  }

  for (const n of filtered) {
    const title = deriveTitle(n.body, n.title);
    const snippet = deriveSnippet(n.body, 64);
    const stats = computeNoteStats(n.body);
    const active = n.id === state.activeNoteId;

    const wrap = document.createElement("div");
    wrap.className = "note-item-wrap";

    const track = document.createElement("div");
    track.className = "note-reveal-track";

    const panel = document.createElement("div");
    panel.className = "note-reveal-panel";
    panel.innerHTML = `
      <button type="button" class="ghost note-reveal-btn" data-reveal-action="duplicate" aria-label="Duplicate note: ${esc(title)}">
        <span class="btn-icon">${getIconSvg("duplicate")}</span><span>Copy</span>
      </button>
      <button type="button" class="ghost note-reveal-btn danger-ghost" data-reveal-action="delete" aria-label="Delete note: ${esc(title)}">
        <span class="btn-icon">${getIconSvg("trash")}</span><span>Delete</span>
      </button>
    `;
    panel.querySelector('[data-reveal-action="duplicate"]').onclick = e => {
      e.stopPropagation();
      swipeReveal?.closeAll();
      duplicateNoteById(n.id);
    };
    panel.querySelector('[data-reveal-action="delete"]').onclick = e => {
      e.stopPropagation();
      swipeReveal?.closeAll();
      deleteNoteById(n.id);
    };

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `note-item${active ? " active" : ""}`;
    btn.dataset.noteId = n.id;
    btn.setAttribute("aria-current", active ? "page" : "false");
    btn.setAttribute("aria-label", `Open note: ${title}`);
    btn.innerHTML = `
      <span class="note-item-title">${esc(title)}</span>
      <span class="note-item-snippet">${esc(snippet)}</span>
      <span class="note-item-meta tabular">
        <span>${stats.words} word${stats.words === 1 ? "" : "s"}</span>
        <span>${esc(formatRelativeTime(n.updatedAt))}</span>
      </span>
    `;
    btn.onclick = () => switchNoteById(n.id);

    track.append(panel, btn);
    wrap.appendChild(track);
    list.appendChild(wrap);
  }

  swipeReveal?.alignAll();
}

function updateActiveHeaderMeta() {
  const n = getActiveNote();
  const body = n?.body || "";
  $("activeTitle").textContent = deriveTitle(body, n?.title || "");
  $("noteStats").textContent = computeNoteStats(body).label;
}

function loadActiveNoteIntoUI({ focusEmpty = false, animateSwitch = false } = {}) {
  selectionPretty?.clearSelection();
  const cur = getActiveNote();
  const body = cur?.body || "";
  if (isMobileViewport()) {
    mobileEditor.setNote(cur, { focusEmpty });
    layoutController?.syncActiveNote({ mobile: true });
    syncMobileTopControls();
    if (animateSwitch) animateNoteSwitch(mobileEditorShellEl);
  } else if (layoutController?.syncActiveNote({ mobile: false })) {
    // The subject layout grid is showing over the hidden plain editor.
  } else {
    liveEditor.setValue(body, { focusEmpty });
    if (animateSwitch) animateNoteSwitch(noteDocumentEl);
  }
  updateActiveHeaderMeta();
  renderSidebarList();
  $("undo").hidden = true;
}

function applyTestTextPreset(presetId) {
  const preset = getTestTextPreset(presetId);
  if (!preset) return;
  commitActiveEditor();
  const openInNew = $("testTextNewNote").checked;
  const cur = getActiveNote();
  const previousBody = cur.body || "";
  const previousTitle = cur.title || "";

  if (openInNew) {
    const n = { id: generateId(), title: "", body: preset.body, updatedAt: Date.now() };
    state.notes.unshift(n);
    state.activeNoteId = n.id;
    saveJSON("pn_notes", state.notes);
    saveJSON("pn_active_id", state.activeNoteId);
    loadActiveNoteIntoUI();
  } else {
    cur.title = "";
    cur.body = preset.body;
    cur.updatedAt = Date.now();
    saveJSON("pn_notes", state.notes);
    loadActiveNoteIntoUI();
  }

  try {
    $("testTextMenu").hidePopover?.();
  } catch {
    // Ignore popover fallback errors.
  }

  notifications.notify({
    level: "success",
    title: `Loaded: ${preset.name}`,
    message: openInNew ? "Created a new sample note" : "Inserted preset into active note",
    actionLabel: !openInNew && previousBody.trim() ? "Undo" : "",
    onAction: !openInNew && previousBody.trim() ? () => {
      cur.title = previousTitle;
      cur.body = previousBody;
      cur.updatedAt = Date.now();
      saveJSON("pn_notes", state.notes);
      loadActiveNoteIntoUI();
    } : null
  });
}

function setupTestTextMenu() {
  const menu = $("testTextMenu");
  const trigger = $("openTestText");
  const list = $("testTextList");
  const newNoteCheck = $("testTextNewNote");

  newNoteCheck.checked = Boolean(loadJSON("pn_test_text_new_note", false));
  newNoteCheck.onchange = () => saveJSON("pn_test_text_new_note", newNoteCheck.checked);

  const iconByPreset = {
    "unformatted-text": "text",
    "unformatted-all": "flask",
    "formatted-text": "edit",
    "formatted-all": "layout"
  };

  list.innerHTML = TEST_TEXT_PRESETS.map(p => `
    <button type="button" class="tt-item" role="menuitem" data-preset="${esc(p.id)}">
      <span class="tt-item-title">
        <span class="btn-icon">${getIconSvg(iconByPreset[p.id] || "flask")}</span>
        <span>${esc(p.name)}</span>
      </span>
      <span class="tt-item-desc">${esc(p.desc)}</span>
    </button>
  `).join("");

  list.querySelectorAll(".tt-item").forEach(btn => {
    btn.onclick = () => applyTestTextPreset(btn.dataset.preset);
  });

  menu.addEventListener("toggle", ({ newState }) => {
    const open = newState === "open";
    trigger?.setAttribute("aria-expanded", open ? "true" : "false");
    if (open && !CSS.supports("position-area", "block-end")) {
      const t = trigger?.getBoundingClientRect();
      if (!t || t.width === 0) {
        menu.style.top = "56px";
        menu.style.right = "12px";
        menu.style.left = "auto";
        return;
      }
      const m = menu.getBoundingClientRect();
      const below = t.bottom + 6 + m.height <= innerHeight;
      menu.style.top = `${below ? t.bottom + 6 : Math.max(8, t.top - m.height - 6)}px`;
      menu.style.left = `${Math.max(8, Math.min(t.right - m.width, innerWidth - m.width - 8))}px`;
      menu.style.right = "auto";
    }
  });
}

function setupMobileMoreMenu() {
  const menu = $("mobileMoreMenu");
  const trigger = $("mobileMoreBtn");
  if (!menu || !trigger) return;

  let hintTimer = null;

  menu.addEventListener("toggle", ({ newState }) => {
    const open = newState === "open";
    trigger.setAttribute("aria-expanded", open ? "true" : "false");
    if (open && !CSS.supports("position-area", "block-end")) {
      const t = trigger.getBoundingClientRect();
      const m = menu.getBoundingClientRect();
      menu.style.top = `${t.bottom + 6}px`;
      menu.style.left = `${Math.max(8, Math.min(t.right - m.width, innerWidth - m.width - 8))}px`;
      menu.style.right = "auto";
    }
  });

  menu.querySelectorAll("[data-more-action]").forEach(btn => {
    if (btn.dataset.moreAction === "delete") return;
    btn.onclick = () => {
      try {
        menu.hidePopover?.();
      } catch {
        // Ignore popover close errors.
      }
      switch (btn.dataset.moreAction) {
        case "new-note":
          createAndOpenNote();
          break;
        case "test-text":
          try {
            $("testTextMenu").showPopover?.();
          } catch {
            $("openTestText")?.click();
          }
          break;
        case "duplicate":
          $("duplicateNote")?.click();
          break;
        case "export":
          $("exportMd")?.click();
          break;
      }
    };
  });

  const delBtn = menu.querySelector('[data-more-action="delete"]');
  const delLabel = delBtn?.querySelector(".hold-label");
  if (delBtn) {
    attachHoldToConfirm(delBtn, {
      holdMs: 900,
      onConfirm: () => {
        try {
          menu.hidePopover?.();
        } catch {
          // Ignore popover close errors.
        }
        deleteNoteById(state.activeNoteId);
      },
      onEarlyRelease: () => {
        if (delLabel) {
          clearTimeout(hintTimer);
          delLabel.textContent = "Keep holding…";
          hintTimer = setTimeout(() => {
            delLabel.textContent = "Hold to delete";
          }, 1100);
        }
      }
    });
  }
}

function renderBackendSelect() {
  state.selectedBackend = renderBackendOptions($("backend"), state.providers, state.selectedBackend);
  const mobBackend = $("mobileBackend");
  if (mobBackend) {
    renderBackendOptions(mobBackend, state.providers, state.selectedBackend);
  }
}

function syncGlobalAiConfig() {
  state.providers = loadProvidersState();
  state.selectedBackend = loadSelectedBackend();
  renderBackendSelect();
}

function setupMobileTaskPopover() {
  const pop = $("mobileTaskPopover");
  const trigger = $("mobileTaskBtn");
  const cancelBtn = $("mobileTaskCancelBtn");
  if (!pop || !trigger) return;

  pop.addEventListener("toggle", ({ newState }) => {
    const open = newState === "open";
    trigger.setAttribute("aria-expanded", open ? "true" : "false");
    if (open && !CSS.supports("position-area", "block-end")) {
      const t = trigger.getBoundingClientRect();
      const m = pop.getBoundingClientRect();
      pop.style.top = `${t.bottom + 8}px`;
      pop.style.left = `${Math.max(8, Math.min(t.right - m.width, innerWidth - m.width - 8))}px`;
      pop.style.right = "auto";
    }
  });

  cancelBtn?.addEventListener("click", () => {
    cancelActiveAi();
    try { pop.hidePopover?.(); } catch {}
  });
}

function syncMobileActionBar() {
  // Reserve the bottom action bar exclusively for Diff Review (never hijack during AI runs)
  const showReviewBar = isReviewing && !isAiBusy && (!reviewNoteId || reviewNoteId === state.activeNoteId);
  if ($("mobileActionStatus")) {
    $("mobileActionStatus").textContent = showReviewBar
      ? ($("sum")?.textContent || "Review changes")
      : "";
  }
  if ($("mobileDiscardDiff")) $("mobileDiscardDiff").hidden = !showReviewBar;
  if ($("mobileAcceptDiff")) $("mobileAcceptDiff").hidden = !showReviewBar;

  if (showReviewBar) {
    setMobileDockMode("action");
  } else if (mobileDockMode === "action") {
    setMobileDockMode("primary");
  }
  syncMobileTopControls();
}

function setStatusMessage(msg) {
  statusEl.textContent = msg;
  if (activeAiTask) {
    activeAiTask.stage = msg;
    const pct = parsePercentFromStatus(msg);
    if (pct !== null) activeAiTask.percent = pct;
    syncMobileTaskIsland();
  }
}

function setStreamReviewVisible(visible) {
  const showStream = Boolean(visible);
  isStreamingReview = showStream;
  if (showStream) {
    isReviewing = false;
    $("workspace").hidden = true;
    $("toolbar").hidden = true;
    $("review").hidden = false;
    $("aiPanel").hidden = true;
    $("accept").hidden = true;
    $("discard").hidden = true;
    selectionPretty?.hideFloating();
    studioColEl?.classList.remove("is-editing-any");
    syncMobileActionBar();
  } else if (!isReviewing) {
    delete $("review").dataset.streaming;
    $("diff")?.classList.remove("is-streaming");
    $("workspace").hidden = false;
    $("toolbar").hidden = false;
    $("review").hidden = true;
    $("backend").hidden = false;
    const dockModel = document.querySelector(".dock-model");
    if (dockModel instanceof HTMLElement) dockModel.hidden = false;
    for (const id of ["pretty", "polish", "summarize", "suggest", "diagram"]) {
      $(id).hidden = false;
    }
    $("accept").hidden = true;
    $("discard").hidden = true;
    syncMobileActionBar();
  }
}

function setAiPanelActionsDisabled(disabled) {
  for (const id of ["aiInsert", "aiReplace", "aiCopy"]) {
    const el = $(id);
    if (el) el.disabled = Boolean(disabled);
  }
}

function mode(reviewing) {
  const nextReviewing = Boolean(reviewing);
  if (nextReviewing) isStreamingReview = false;
  const alreadyVisible = isReviewing === nextReviewing && $("review").hidden === !nextReviewing;
  if (alreadyVisible) {
    if (nextReviewing) {
      $("accept").hidden = false;
      $("discard").hidden = false;
      $("cancel").hidden = true;
      $("backend").hidden = true;
      const dockModel = document.querySelector(".dock-model");
      if (dockModel instanceof HTMLElement) dockModel.hidden = true;
      for (const id of ["pretty", "polish", "summarize", "suggest", "diagram"]) {
        $(id).hidden = true;
      }
    }
    syncMobileActionBar();
    return;
  }
  runViewTransition({
    update: () => {
      isReviewing = nextReviewing;
      $("workspace").hidden = nextReviewing;
      $("toolbar").hidden = nextReviewing;
      $("review").hidden = !nextReviewing;
      $("backend").hidden = nextReviewing;
      const dockModel = document.querySelector(".dock-model");
      if (dockModel instanceof HTMLElement) dockModel.hidden = nextReviewing;
      for (const id of ["pretty", "polish", "summarize", "suggest", "diagram"]) {
        $(id).hidden = nextReviewing;
      }
      $("accept").hidden = !nextReviewing;
      $("discard").hidden = !nextReviewing;
      $("cancel").hidden = true;
      if (nextReviewing) {
        $("undo").hidden = true;
        $("aiPanel").hidden = true;
        selectionPretty?.hideFloating();
        studioColEl?.classList.remove("is-editing-any");
      }
      syncMobileActionBar();
    },
    getFocusTarget: () => (
      nextReviewing
        ? $("review")
        : (isMobileViewport() ? mobileEditorShellEl : $("noteCanvas"))
    )
  });
}

function setBusy(busy) {
  isAiBusy = Boolean(busy);
  for (const id of ["pretty", "polish", "summarize", "suggest", "diagram", "backend"]) {
    $(id).disabled = busy;
  }
  if ($("mobileBackend")) $("mobileBackend").disabled = busy;
  const cancelBtn = $("cancel");
  cancelBtn.hidden = !busy;
  cancelBtn.disabled = false;
  if (busy) selectionPretty?.hideFloating();
  syncMobileActionBar();
}

function show() {
  const keep = $("keepcase").checked;
  const res = runs.map((r, idx) => repair(r, idx, keep, reviewMode));
  const merged = res.map(r => buildFinal(r.parts)).join("\n\n");
  const origMerged = runs.map(r => r.orig).join("\n\n");
  final = reviewScope ? applySelectionReplacement(reviewScope, merged) : merged;

  renderDiffReview({
    reviewEl: $("review"),
    sumEl: $("sum"),
    scopeEl: $("revScope"),
    legendEl: $("revLegend"),
    barEl: $("revBar"),
    diffEl: $("diff"),
    flagsEl: $("flags"),
    autoCleanBtn: $("autoclean"),
    res,
    action: reviewAction,
    reviewMode,
    origText: origMerged,
    finalText: merged,
    scopeWordCount: reviewScope ? reviewScope.wordCount : 0,
    showAllFlags,
    onToggleFlag: (r, fl) => {
      const cur = runs[r].choices[fl] || runs[r].defaultChoice || "orig";
      runs[r].choices[fl] = cur === "model" ? "orig" : "model";
      show();
    },
    onShowAllFlags: () => {
      showAllFlags = true;
      show();
    }
  });
  mode(true);
}

const DIFF_REVIEW_ACTIONS = new Set([
  "pretty",
  "polish",
  "proofread",
  "polishGeneral",
  "polishProfessional",
  "polishSimple",
  "polishFriendly",
  "template"
]);

async function runAction(action, extraParam = null, { selectionScope = null } = {}) {
  const isScopedAiAction = DIFF_REVIEW_ACTIONS.has(action) && action !== "template";
  const candidateScope = isScopedAiAction
    ? (selectionScope || selectionPretty?.getActiveSelection() || null)
    : null;
  commitActiveEditor();
  const fullText = getActiveBodyMarkdown();
  if (!fullText.trim()) {
    setStatusMessage("Write some text first");
    notifications.notify({
      level: "warning",
      title: "Empty note",
      message: "Write text or load a sample note first"
    });
    return;
  }

  let resolvedScope = null;
  if (candidateScope) {
    if (fullText.slice(candidateScope.start, candidateScope.end) === candidateScope.text) {
      resolvedScope = candidateScope;
    } else {
      resolvedScope = resolveSelectionScope({
        fullBody: fullText,
        selectedText: candidateScope.text,
        sourceStart: candidateScope.start,
        sourceEnd: candidateScope.end
      });
    }
    if (!resolvedScope) {
      notifications.notify({
        level: "warning",
        title: "Could not match selection",
        message: "Select plain text inside a paragraph or edit the block to format only that text."
      });
      return;
    }
    selectionPretty?.clearSelection();
  }
  const text = resolvedScope ? resolvedScope.text : fullText;

  const taskNote = getActiveNote();
  const taskNoteId = taskNote.id;
  const taskNoteTitle = deriveTitle(taskNote.body, taskNote.title);
  const selectedLabel = $("backend")?.selectedOptions?.[0]?.textContent?.trim() || "AI";

  const reqId = ++activeRequestId;
  abortController?.abort();
  abortController = new AbortController();
  const { signal } = abortController;
  activeAiTask = {
    id: reqId,
    noteId: taskNoteId,
    noteTitle: taskNoteTitle,
    modelLabel: selectedLabel,
    stage: "Preparing…",
    percent: null
  };
  setBusy(true);

  const setSafeStatus = msg => {
    if (reqId === activeRequestId && !signal.aborted) {
      setStatusMessage(msg);
    }
  };

  try {
    const runner = await resolveRunner({
      selectedBackend: state.selectedBackend,
      providers: state.providers,
      text,
      signal,
      onStatus: setSafeStatus,
      appTitle: "Pretty notes"
    });
    checkAborted(signal);
    if (activeAiTask && reqId === activeRequestId) {
      activeAiTask.modelLabel = runner.label;
      syncMobileTaskIsland();
    }

    if (DIFF_REVIEW_ACTIONS.has(action)) {
      reviewMode = action === "pretty" ? "pretty" : action === "template" ? "template" : "polish";
      reviewAction = action;
      const sys = action === "template"
        ? PROMPTS.template(extraParam, getLayoutConfig(getActiveNote()?.layout))
        : PROMPTS[action];
      const cs = action === "template"
        ? [text]
        : chunk(text, runner.isExternal ? 4500 : 1000, runner.isExternal ? 7000 : 2200);
      runs = [];
      showAllFlags = false;
      const statusVerb = action === "pretty"
        ? "Formatting"
        : action === "template"
          ? "Organizing"
          : action === "proofread"
            ? "Proofreading"
            : "Polishing";
      const scopeLabel = resolvedScope
        ? `Selection only · ${formatSelectionSummaryLabel(resolvedScope.wordCount)}`
        : "";
      let completedStreamPrefix = "";
      let streamStarted = false;

      for (let i = 0; i < cs.length; i++) {
        checkAborted(signal);
        const pct = cs.length > 1 ? Math.round((i / cs.length) * 100) : null;
        if (activeAiTask && reqId === activeRequestId) activeAiTask.percent = pct;
        const partHeading = cs.length > 1
          ? `${statusVerb} part ${i + 1} of ${cs.length}…`
          : `${statusVerb}…`;
        setSafeStatus(`[${runner.label}] ${partHeading}`);
        const budget = Math.min(4096, Math.max(768, cs[i].length + 512));
        const out = await runner.run(sys, cs[i], budget, (_delta, accumulated) => {
          if (reqId !== activeRequestId || signal.aborted) return;
          if (state.activeNoteId !== taskNoteId) return;
          if (!streamStarted) {
            streamStarted = true;
            setStreamReviewVisible(true);
          }
          const combined = completedStreamPrefix
            ? `${completedStreamPrefix}${accumulated ? `\n\n${accumulated}` : ""}`
            : accumulated;
          renderDiffStreamState({
            reviewEl: $("review"),
            sumEl: $("sum"),
            scopeEl: $("revScope"),
            legendEl: $("revLegend"),
            barEl: $("revBar"),
            diffEl: $("diff"),
            flagsEl: $("flags"),
            autoCleanBtn: $("autoclean"),
            heading: partHeading,
            streamText: combined,
            scopeLabel
          });
        });
        checkAborted(signal);
        runs.push({ orig: cs[i], out, choices: {}, defaultChoice: action === "pretty" ? "orig" : "model" });
        const cleanedChunk = String(out || "").trim();
        if (cleanedChunk) {
          completedStreamPrefix = completedStreamPrefix
            ? `${completedStreamPrefix}\n\n${cleanedChunk}`
            : cleanedChunk;
        }
      }
      if (reqId !== activeRequestId) return;
      if (activeAiTask) activeAiTask.percent = 100;
      setStatusMessage("");
      prev = fullText;
      reviewScope = resolvedScope;
      reviewNoteId = taskNoteId;
      if (state.activeNoteId !== taskNoteId) {
        if (isStreamingReview) setStreamReviewVisible(false);
        notifications.notify({
          level: "success",
          title: "Changes ready",
          message: `"${taskNoteTitle}" finished formatting.`,
          actionLabel: "Review changes",
          dedupeKey: `ai-done:${taskNoteId}`,
          onAction: () => {
            switchNoteById(taskNoteId);
            show();
          }
        });
      } else {
        show();
      }
    } else {
      setSafeStatus(`[${runner.label}] Working…`);
      const input = text.length > 10000 && !runner.isExternal ? text.slice(0, 6000) : text;
      const sys = action === "custom" ? PROMPTS.custom(extraParam) : PROMPTS[action];
      const titleMap = {
        summary: "Summary",
        suggest: "Suggestions",
        extend: "Extend",
        diagram: "Diagram",
        custom: "Writing tools"
      };
      const resultTitle = titleMap[action] || "Result";
      let panelOpenedForStream = false;

      const out = await runner.run(sys, input, action === "diagram" ? 1400 : 1024, (_delta, accumulated) => {
        if (reqId !== activeRequestId || signal.aborted) return;
        if (state.activeNoteId !== taskNoteId) return;
        if (!panelOpenedForStream) {
          panelOpenedForStream = true;
          $("aiTitle").textContent = `${resultTitle}…`;
          $("aiPanel").hidden = false;
          setAiPanelActionsDisabled(true);
        }
        renderAiStreamText($("aiBody"), accumulated);
      });
      checkAborted(signal);
      if (reqId !== activeRequestId) return;
      lastAiRaw = out.trim();
      aiPanelNoteId = taskNoteId;
      setAiPanelActionsDisabled(false);
      setStatusMessage("");
      if (state.activeNoteId !== taskNoteId) {
        notifications.notify({
          level: "success",
          title: `${resultTitle} ready`,
          message: `Ready for "${taskNoteTitle}".`,
          actionLabel: "View result",
          dedupeKey: `ai-result:${taskNoteId}`,
          onAction: async () => {
            switchNoteById(taskNoteId);
            $("aiTitle").textContent = resultTitle;
            $("aiPanel").hidden = false;
            await renderMarkdownInto($("aiBody"), lastAiRaw);
          }
        });
      } else {
        $("aiTitle").textContent = resultTitle;
        $("aiPanel").hidden = false;
        await renderMarkdownInto($("aiBody"), lastAiRaw);
        notifications.notify({
          level: "success",
          title: `${resultTitle} ready`,
          message: `Generated via ${runner.label}.`,
          silentToast: true
        });
      }
    }
  } catch (e) {
    if (reqId !== activeRequestId) return;
    if (e?.name === "AbortError") {
      if (isStreamingReview) setStreamReviewVisible(false);
      if (!$("aiPanel").hidden && $("aiBody")?.querySelector(":scope > pre.ai-stream-pre")) {
        $("aiPanel").hidden = true;
        setAiPanelActionsDisabled(false);
      }
      setStatusMessage("Cancelled.");
    } else {
      if (isStreamingReview) setStreamReviewVisible(false);
      if (!$("aiPanel").hidden && $("aiBody")?.querySelector(":scope > pre.ai-stream-pre")) {
        $("aiPanel").hidden = true;
        setAiPanelActionsDisabled(false);
      }
      const friendly = formatAiError(e);
      const details = await ensureWebGpuFailureCaptured("ai-action", e);
      setStatusMessage("AI unavailable");
      notifications.notify({
        level: "error",
        title: "AI unavailable",
        message: friendly,
        details,
        actionLabel: "Open Settings",
        onAction: () => {
          commitActiveEditor();
          location.href = "../#settings";
        }
      });
    }
  } finally {
    if (reqId === activeRequestId) {
      activeAiTask = null;
      setAiPanelActionsDisabled(false);
      setBusy(false);
      abortController = null;
    }
  }
}

function setupToolbarRovingFocus() {
  const bar = $("toolbar");
  if (!bar || "focusGroup" in HTMLElement.prototype) return;
  const items = [...bar.querySelectorAll("button")];
  items.forEach((b, i) => { b.tabIndex = i === 0 ? 0 : -1; });
  bar.addEventListener("focusin", ({ target }) => {
    if (items.includes(target)) {
      items.forEach(b => { b.tabIndex = b === target ? 0 : -1; });
    }
  });
  bar.addEventListener("keydown", e => {
    const idx = items.indexOf(document.activeElement);
    if (idx === -1) return;
    const rtl = getComputedStyle(bar).direction === "rtl";
    const step = e.key === "ArrowRight" ? (rtl ? -1 : 1)
      : e.key === "ArrowLeft" ? (rtl ? 1 : -1)
        : 0;
    let nextIdx = -1;
    if (step) nextIdx = (idx + step + items.length) % items.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = items.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      items[nextIdx].focus();
    }
  });
}

/* ---------- Event Listeners ---------- */
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
    e.preventDefault();
    setSidebarOpen(shellEl.classList.contains("rail-collapsed"));
  } else if (e.key === "Escape" && isMobileViewport() && shellEl.classList.contains("mobile-notes-screen")) {
    setMobileScreen("editor");
  }
});

document.querySelectorAll("[data-nav-commit]").forEach(link => {
  link.addEventListener("click", () => commitActiveEditor());
});
window.addEventListener("pagehide", () => commitActiveEditor());

window.addEventListener("storage", e => {
  if (e.key === GLOBAL_KEYS.providers || e.key === GLOBAL_KEYS.backend) {
    syncGlobalAiConfig();
  }
});
window.addEventListener("pageshow", syncGlobalAiConfig);

$("noteSearch").oninput = renderSidebarList;
$("toggleRail").onclick = () => setSidebarOpen(shellEl.classList.contains("rail-collapsed"));
$("closeRail").onclick = () => {
  if (isMobileViewport()) setMobileScreen("editor");
  else setSidebarOpen(false, false);
};
$("railBackdrop").onclick = () => setSidebarOpen(false, false);

const createAndOpenNote = () => {
  commitActiveEditor();
  const n = { id: generateId(), title: "", body: "", updatedAt: Date.now() };
  state.notes.unshift(n);
  state.activeNoteId = n.id;
  saveJSON("pn_notes", state.notes);
  saveJSON("pn_active_id", state.activeNoteId);
  loadActiveNoteIntoUI({ focusEmpty: true, animateSwitch: true });
  if (isMobileViewport()) setMobileScreen("editor");
};

$("newNote").onclick = createAndOpenNote;

function duplicateNoteById(noteId = state.activeNoteId) {
  commitActiveEditor();
  const target = state.notes.find(n => n.id === noteId) || getActiveNote();
  const copy = {
    id: generateId(),
    title: target.title || "",
    body: target.body ? `${target.body}` : "",
    updatedAt: Date.now()
  };
  if (target.layout) copy.layout = target.layout;
  if (target.layoutAssignments) copy.layoutAssignments = { ...target.layoutAssignments };
  if (target.layoutHeaderLabels) copy.layoutHeaderLabels = { ...target.layoutHeaderLabels };
  state.notes.unshift(copy);
  state.activeNoteId = copy.id;
  saveJSON("pn_notes", state.notes);
  saveJSON("pn_active_id", state.activeNoteId);
  loadActiveNoteIntoUI({ animateSwitch: true });
  notifications.notify({
    level: "success",
    title: "Note duplicated",
    message: `Created a copy of "${deriveTitle(copy.body, copy.title)}".`
  });
}

function deleteNoteById(noteId = state.activeNoteId) {
  commitActiveEditor();
  const idx = state.notes.findIndex(n => n.id === noteId);
  const target = idx >= 0 ? state.notes[idx] : getActiveNote();
  const prevTitle = deriveTitle(target.body, target.title);
  lastDeleted = { note: structuredClone(target), index: Math.max(0, idx) };

  if (state.notes.length === 1) {
    state.notes[0].title = "";
    state.notes[0].body = "";
    delete state.notes[0].layout;
    delete state.notes[0].layoutAssignments;
    delete state.notes[0].layoutHeaderLabels;
    state.notes[0].updatedAt = Date.now();
  } else {
    state.notes = state.notes.filter(n => n.id !== target.id);
    if (!state.notes.some(n => n.id === state.activeNoteId)) {
      state.activeNoteId = state.notes[Math.max(0, Math.min(idx, state.notes.length - 1))].id;
    }
  }
  saveJSON("pn_notes", state.notes);
  saveJSON("pn_active_id", state.activeNoteId);
  loadActiveNoteIntoUI({ animateSwitch: true });

  notifications.notify({
    level: "info",
    title: "Note deleted",
    message: `Removed "${prevTitle}".`,
    actionLabel: "Undo Delete",
    onAction: () => {
      if (!lastDeleted) return;
      const restored = lastDeleted.note;
      if (!state.notes.some(n => n.id === restored.id)) {
        state.notes.splice(Math.min(lastDeleted.index, state.notes.length), 0, restored);
      } else {
        state.notes[0].title = restored.title || "";
        state.notes[0].body = restored.body;
        state.notes[0].updatedAt = restored.updatedAt;
        if (restored.layout) state.notes[0].layout = restored.layout;
        else delete state.notes[0].layout;
        if (restored.layoutAssignments) state.notes[0].layoutAssignments = { ...restored.layoutAssignments };
        else delete state.notes[0].layoutAssignments;
        if (restored.layoutHeaderLabels) state.notes[0].layoutHeaderLabels = { ...restored.layoutHeaderLabels };
        else delete state.notes[0].layoutHeaderLabels;
      }
      state.activeNoteId = restored.id;
      saveJSON("pn_notes", state.notes);
      saveJSON("pn_active_id", state.activeNoteId);
      loadActiveNoteIntoUI({ animateSwitch: true });
      lastDeleted = null;
    }
  });
}

function exportNoteById(noteId = state.activeNoteId) {
  commitActiveEditor();
  const target = state.notes.find(n => n.id === noteId) || getActiveNote();
  const text = buildExportMarkdown(target);
  const title = deriveTitle(target.body, target.title).replace(/[^\p{L}\p{N}_-]+/gu, "_").toLowerCase() || "note";
  downloadText(`${title}.md`, text);
  notifications.notify({
    level: "success",
    title: "Markdown exported",
    message: `Saved ${title}.md.`
  });
}

$("duplicateNote").onclick = () => duplicateNoteById(state.activeNoteId);
$("delNote").onclick = () => deleteNoteById(state.activeNoteId);
$("exportMd").onclick = () => exportNoteById(state.activeNoteId);

const preventBtnFocusLoss = e => {
  if (e.target.closest("button")) e.preventDefault();
};

$("toolbar").addEventListener("pointerdown", preventBtnFocusLoss);
$("toolbar").addEventListener("click", e => {
  const btn = e.target.closest("button");
  if (btn) liveEditor.applyToolbar(btn);
});

/* ---------- Xiaomi Mobile Topbar, Bottom Dock & Sheets ---------- */
$("mobileBackBtn")?.addEventListener("click", () => {
  commitActiveEditor();
  setMobileScreen("notes");
});
$("mobileUndoBtn")?.addEventListener("click", () => mobileEditor.undo());
$("mobileRedoBtn")?.addEventListener("click", () => mobileEditor.redo());
$("mobileDoneBtn")?.addEventListener("click", () => {
  mobileEditor.commit();
  setMobileDockMode("primary");
});

mobileBottomDockEl?.addEventListener("pointerdown", preventBtnFocusLoss);
mobileBottomDockEl?.addEventListener("click", e => {
  const closeBtn = e.target.closest("[data-close-subbar]");
  if (closeBtn) {
    mobileIslands.pulseIcon(closeBtn, "close");
    setMobileDockMode("primary", { triggerEl: closeBtn });
    return;
  }

  const dockBtn = e.target.closest("[data-dock-action]");
  if (dockBtn) {
    const action = dockBtn.dataset.dockAction;
    if (action === "ai") {
      mobileSheetMorph.open($("aiWritingDlg"), { focusEl: $("aiWritingHeading") });
    } else if (action === "templates") {
      dialogs.openTemplates();
    } else if (action === "lists") {
      setMobileDockMode("lists", { triggerEl: dockBtn });
    } else if (action === "diagrams") {
      mobileSheetMorph.open($("diagramsDlg"), { focusEl: $("diagramsHeading") });
    } else if (action === "format") {
      setMobileDockMode("format", { triggerEl: dockBtn });
    }
    return;
  }

  const fmtBtn = e.target.closest("[data-fmt]");
  if (fmtBtn) {
    mobileEditor.applyFormat(fmtBtn.dataset.fmt);
  }
});

$("closeDiagrams")?.addEventListener("click", () => mobileSheetMorph.close($("diagramsDlg")));
$("diagramsDlg")?.addEventListener("click", e => {
  const btn = e.target.closest("[data-diag-action]");
  if (!btn) return;
  const act = btn.dataset.diagAction;
  mobileSheetMorph.close($("diagramsDlg"));
  if (act === "aiDiagram") {
    runAction("diagram");
  } else {
    mobileEditor.applyFormat(act);
  }
});

$("closeAiWriting")?.addEventListener("click", () => mobileSheetMorph.close($("aiWritingDlg")));
$("aiPromptInput")?.addEventListener("keydown", e => {
  const composing = e.isComposing || e.keyCode === 229;
  if (e.key === "Enter" && composing) {
    e.preventDefault();
  }
});
$("aiPromptForm")?.addEventListener("submit", e => {
  e.preventDefault();
  const q = ($("aiPromptInput")?.value || "").trim();
  if (!q) {
    $("aiPromptInput")?.focus();
    return;
  }
  $("aiPromptInput").value = "";
  mobileSheetMorph.close($("aiWritingDlg"));
  runAction("custom", q);
});
$("aiWritingDlg")?.addEventListener("click", e => {
  const btn = e.target.closest("[data-aiw-action]");
  if (!btn) return;
  const act = btn.dataset.aiwAction;
  const scope = (DIFF_REVIEW_ACTIONS.has(act) && act !== "template")
    ? selectionPretty?.getActiveSelection()
    : null;
  mobileSheetMorph.close($("aiWritingDlg"));
  runAction(act, null, { selectionScope: scope });
});

$("backend").onchange = () => {
  state.selectedBackend = $("backend").value;
  saveJSON("pn_backend", state.selectedBackend);
  if ($("mobileBackend")) $("mobileBackend").value = state.selectedBackend;
};

$("mobileBackend")?.addEventListener("change", () => {
  state.selectedBackend = $("mobileBackend").value;
  saveJSON("pn_backend", state.selectedBackend);
  $("backend").value = state.selectedBackend;
});

const cancelActiveAi = () => {
  const controller = abortController;
  if (!controller) return;
  $("cancel").disabled = true;
  if ($("mobileTaskCancelBtn")) $("mobileTaskCancelBtn").disabled = true;
  setStatusMessage("Cancelled.");
  controller.abort();
};

$("cancel").onclick = cancelActiveAi;
$("mobileAcceptDiff")?.addEventListener("click", () => $("accept").click());
$("mobileDiscardDiff")?.addEventListener("click", () => $("discard").click());

for (const id of ["pretty", "polish", "summarize", "suggest", "diagram"]) {
  $(id).onclick = () => runAction($(id).dataset.action);
}

$("aiClose").onclick = () => {
  $("aiPanel").hidden = true;
};

$("aiCopy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(lastAiRaw);
    setStatusMessage("Copied AI output.");
    notifications.notify({
      level: "success",
      title: "Copied to clipboard",
      message: "AI output copied as Markdown."
    });
  } catch {
    setStatusMessage("Copy failed.");
    notifications.notify({
      level: "error",
      title: "Copy failed",
      message: "Clipboard permission was denied."
    });
  }
};

$("aiInsert").onclick = () => {
  if (!lastAiRaw) return;
  commitActiveEditor();
  const target = state.notes.find(n => n.id === aiPanelNoteId) || getActiveNote();
  const curText = target.body || "";
  const sep = curText.trim() ? "\n\n" : "";
  target.body = curText.replace(/\s+$/, "") + sep + lastAiRaw + "\n";
  target.updatedAt = Date.now();
  saveJSON("pn_notes", state.notes);
  if (state.activeNoteId === target.id) loadActiveNoteIntoUI();
  setStatusMessage("Appended to note.");
  notifications.notify({
    level: "success",
    title: "Appended to note",
    message: "Inserted AI output at the bottom of the note."
  });
};

$("aiReplace")?.addEventListener("click", () => {
  if (!lastAiRaw) return;
  commitActiveEditor();
  const target = state.notes.find(n => n.id === aiPanelNoteId) || getActiveNote();
  const prevBody = target.body || "";
  target.body = lastAiRaw + "\n";
  target.updatedAt = Date.now();
  saveJSON("pn_notes", state.notes);
  if (state.activeNoteId === target.id) loadActiveNoteIntoUI();
  $("aiPanel").hidden = true;
  notifications.notify({
    level: "success",
    title: "Note replaced",
    message: "Updated the note with AI output.",
    actionLabel: prevBody.trim() ? "Undo" : "",
    onAction: prevBody.trim() ? () => {
      target.body = prevBody;
      target.updatedAt = Date.now();
      saveJSON("pn_notes", state.notes);
      if (state.activeNoteId === target.id) loadActiveNoteIntoUI();
    } : null
  });
});

$("autoclean").onclick = async () => {
  const btn = $("autoclean");
  const cancelBtn = $("cancel");
  const reqId = ++activeRequestId;
  btn.disabled = true;
  cancelBtn.hidden = false;
  cancelBtn.disabled = false;
  abortController?.abort();
  abortController = new AbortController();
  const { signal } = abortController;

  const setSafeStatus = msg => {
    if (reqId === activeRequestId && !signal.aborted) {
      statusEl.textContent = msg;
    }
  };

  try {
    await getWebGPUInfo();
    const clf = await loadClassifier(setSafeStatus, signal);
    checkAborted(signal);
    const keep = $("keepcase").checked;
    const allFlags = runs.map((r, idx) => repair(r, idx, keep, reviewMode)).flatMap(r => r.flags);
    if (!allFlags.length) {
      statusEl.textContent = "No flags to clean up.";
      return;
    }

    const labels = [
      "a harmless formatting artifact or obvious spelling typo",
      "a changed, added, or missing word that alters the note"
    ];
    for (let i = 0; i < allFlags.length; i++) {
      checkAborted(signal);
      const f = allFlags[i];
      setSafeStatus(`Auto cleanup: ${i + 1} / ${allFlags.length}…`);
      const premise = `Original snippet: "${f.origCtx}" -> Edited snippet: "${f.modCtx}"`;
      const out = await raceWithAbort(
        clf(premise, labels, {
          question: "Which description best fits this edit?",
          hypothesis_template: "This edit is {}."
        }),
        signal
      );
      checkAborted(signal);
      runs[f.runIdx].choices[f.flagIdx] = out.labels[0] === labels[0] ? "model" : "orig";
    }
    if (reqId !== activeRequestId) return;
    statusEl.textContent = "Auto cleanup complete.";
    show();
  } catch (e) {
    if (reqId !== activeRequestId) return;
    if (e?.name === "AbortError") {
      statusEl.textContent = "Auto cleanup cancelled.";
    } else {
      statusEl.textContent = "AI unavailable";
      const details = await ensureWebGpuFailureCaptured("autoclean", e);
      notifications.notify({
        level: "error",
        title: "Auto cleanup unavailable",
        message: formatAiError(e),
        details,
        actionLabel: "Open Settings",
        onAction: () => {
          commitActiveEditor();
          location.href = "../#settings";
        }
      });
    }
  } finally {
    if (reqId === activeRequestId) {
      cancelBtn.hidden = true;
      cancelBtn.disabled = false;
      btn.disabled = false;
      abortController = null;
    }
  }
};

$("keepcase").onchange = show;

$("accept").onclick = () => {
  const target = state.notes.find(n => n.id === reviewNoteId) || getActiveNote();
  const hadScope = Boolean(reviewScope);
  target.body = final;
  target.updatedAt = Date.now();
  lastUndoNoteId = target.id;
  reviewNoteId = null;
  reviewScope = null;
  saveJSON("pn_notes", state.notes);
  mode(false);
  if (state.activeNoteId === target.id) loadActiveNoteIntoUI();
  $("undo").hidden = false;
  notifications.notify({
    level: "success",
    title: "Formatting applied",
    message: hadScope
      ? "Selected text updated and rendered in your note."
      : "Review accepted and rendered in your note.",
    actionLabel: "Undo",
    onAction: () => $("undo").click()
  });
};

$("discard").onclick = () => {
  reviewNoteId = null;
  reviewScope = null;
  mode(false);
  notifications.notify({
    level: "info",
    title: "Changes discarded",
    message: "Your original note remains unchanged",
    silentToast: true
  });
};

$("undo").onclick = () => {
  const target = state.notes.find(n => n.id === lastUndoNoteId) || getActiveNote();
  target.body = prev;
  target.updatedAt = Date.now();
  lastUndoNoteId = null;
  saveJSON("pn_notes", state.notes);
  if (state.activeNoteId === target.id) loadActiveNoteIntoUI();
  $("undo").hidden = true;
  notifications.notify({
    level: "info",
    title: "Reverted edit",
    message: "Restored the note to its prior state."
  });
};

const editorFacade = {
  commit: () => commitActiveEditor(),
  getValue: () => getActiveBodyMarkdown(),
  focus: () => {
    if (!isMobileViewport()) liveEditor.focus();
  },
  setValue: (md, opts) => {
    if (isMobileViewport()) mobileEditor.setNote(getActiveNote(), opts);
    else liveEditor.setValue(md, opts);
  }
};

layoutController = setupLayoutController({
  getActiveNote,
  isMobileViewport,
  commitActiveEditor,
  createNote: note => {
    state.notes.unshift(note);
    state.activeNoteId = note.id;
    saveJSON("pn_notes", state.notes);
    saveJSON("pn_active_id", state.activeNoteId);
  },
  saveNotes: () => saveJSON("pn_notes", state.notes),
  onNoteSaved: loadActiveNoteIntoUI,
  onBodyEdited: () => {
    updateActiveHeaderMeta();
    renderSidebarList();
  },
  notify: notifications.notify
});

const dialogs = setupDialogs({
  $,
  editor: editorFacade,
  state,
  notify: notifications.notify,
  onNoteChanged: loadActiveNoteIntoUI,
  onRunTemplate: tpl => runAction("template", tpl),
  onApplyLayout: (layoutId, options) => layoutController?.applyLayout(layoutId, options),
  openSheet: (dlg, opts) => mobileSheetMorph.open(dlg, opts),
  closeSheet: dlg => mobileSheetMorph.close(dlg)
});

function openNoteActionsSheet(noteId) {
  const target = state.notes.find(n => n.id === noteId);
  if (!target) return;
  actionTargetNoteId = target.id;
  const heading = $("noteActionsHeading");
  if (heading) {
    heading.textContent = deriveTitle(target.body, target.title) || "Note actions";
  }
  const delTitle = $("noteActionDelete")?.querySelector(".mob-sheet-text strong");
  if (delTitle) delTitle.textContent = "Hold to delete";
  $("noteActionsDlg")?.showModal();
  heading?.focus({ preventScroll: true });
}

function setupMobileGestures() {
  swipeReveal = installSwipeRevealBehavior($("noteList"));

  setupMobileDrawerGestures({
    shell: shellEl,
    rail: $("notesRail"),
    backdrop: $("railBackdrop"),
    workspace: $("workspace"),
    isMobile: isMobileViewport,
    onCommitState: open => {
      if (isMobileViewport()) setMobileScreen(open ? "notes" : "editor");
      else setSidebarOpen(open, false);
    }
  });

  for (const dlg of islandSheetEls) {
    setupSheetSwipeDismiss({
      sheet: dlg,
      isMobile: isMobileViewport,
      isDialog: true,
      customDismiss: true,
      onDismiss: ({ startRect, startBorderRadius }) => mobileSheetMorph.close(dlg, { startRect, startBorderRadius })
    });
  }

  for (const dlg of [$("noteActionsDlg"), $("slashSheetDlg")]) {
    if (!dlg) continue;
    setupSheetSwipeDismiss({
      sheet: dlg,
      isMobile: isMobileViewport,
      isDialog: true
    });
  }

  setupSheetSwipeDismiss({
    sheet: $("aiPanel"),
    isMobile: isMobileViewport,
    isDialog: false,
    onDismiss: () => {
      $("aiPanel").hidden = true;
    }
  });

  setupPullToCreate({
    listEl: $("noteList"),
    indicatorEl: $("pullCreateIndicator"),
    isMobile: isMobileViewport,
    onCreate: createAndOpenNote
  });

  attachLongPress({
    target: $("noteList"),
    selector: ".note-item",
    delayMs: 420,
    isEnabled: isMobileViewport,
    onLongPress: btn => openNoteActionsSheet(btn.dataset.noteId)
  });

  const noteActionsDlg = $("noteActionsDlg");
  $("closeNoteActions")?.addEventListener("click", () => noteActionsDlg?.close());
  let pressedOnActionsBackdrop = false;
  noteActionsDlg?.addEventListener("pointerdown", e => {
    pressedOnActionsBackdrop = e.target === noteActionsDlg;
  });
  noteActionsDlg?.addEventListener("click", e => {
    if (pressedOnActionsBackdrop && e.target === noteActionsDlg) {
      noteActionsDlg.close();
      pressedOnActionsBackdrop = false;
      return;
    }
    pressedOnActionsBackdrop = false;
    const btn = e.target.closest("[data-note-action]");
    if (!btn) return;
    const act = btn.dataset.noteAction;
    if (act === "delete") return;
    const targetId = actionTargetNoteId || state.activeNoteId;
    noteActionsDlg.close();
    if (act === "open") {
      switchNoteById(targetId);
    } else if (act === "duplicate") {
      duplicateNoteById(targetId);
    } else if (act === "export") {
      exportNoteById(targetId);
    }
  });

  const noteActionDelBtn = $("noteActionDelete");
  const noteActionDelStrong = noteActionDelBtn?.querySelector(".mob-sheet-text strong");
  let actionHintTimer = null;
  if (noteActionDelBtn) {
    attachHoldToConfirm(noteActionDelBtn, {
      holdMs: 900,
      onConfirm: () => {
        const targetId = actionTargetNoteId || state.activeNoteId;
        noteActionsDlg?.close();
        deleteNoteById(targetId);
      },
      onEarlyRelease: () => {
        if (noteActionDelStrong) {
          clearTimeout(actionHintTimer);
          noteActionDelStrong.textContent = "Keep holding to delete";
          actionHintTimer = setTimeout(() => {
            noteActionDelStrong.textContent = "Hold to delete";
          }, 1100);
        }
      }
    });
  }

  attachLongPress({
    target: mobileBottomDockEl?.querySelector('[data-dock-action="ai"]'),
    delayMs: 450,
    isEnabled: () => isMobileViewport() && !isAiBusy && !isReviewing,
    onLongPress: () => runAction("pretty")
  });

  setupTopbarNoteSwipe({
    targets: [document.querySelector(".mobile-xiaomi-topbar"), $("mobileMetaRow")],
    isMobile: () => isMobileViewport() && !isReviewing && !isAiBusy,
    onNavigate: dir => stepActiveNote(dir)
  });
}

/* ---------- Init ---------- */
hydrateIcons();
setupToolbarRovingFocus();
setupTestTextMenu();
setupMobileTaskPopover();
setupMobileMoreMenu();
setupMobileGestures();
selectionPretty = createSelectionPrettyController({
  getActiveBody: () => getActiveBodyMarkdown(),
  isMobileViewport,
  isBlocked: () => isReviewing || isAiBusy || Boolean(shellEl?.classList.contains("mobile-notes-screen")),
  liveEditor,
  layoutController,
  mobileEditor,
  onRunAiSelection: (action, scope) => runAction(action, null, { selectionScope: scope }),
  notify: notifications.notify
});
renderBackendSelect();
syncActiveViewportEditorMode();
setSidebarOpen(isMobileViewport() ? false : appearance.getState().sidebarOpen, false);
loadActiveNoteIntoUI();
