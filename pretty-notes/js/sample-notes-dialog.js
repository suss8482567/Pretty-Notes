import { installClosedByFallback } from "../../shared/js/html.js";
import { esc } from "./diff-repair.js";
import { getIconSvg } from "./icons.js";
import { loadJSON, saveJSON } from "./storage.js";
import { buildSamplePreviewLines, getTestTextPreset, TEST_TEXT_PRESETS } from "./test-texts.js";

function renderPreviewLine(line) {
  const safeText = esc(line.text);
  switch (line.kind) {
    case "h1":
      return `<span class="sn-line sn-h1">${safeText}</span>`;
    case "h2":
      return `<span class="sn-line sn-h2">${safeText}</span>`;
    case "quote":
      return `<span class="sn-line sn-quote">${safeText}</span>`;
    case "task-done":
      return `<span class="sn-line sn-task is-done"><span class="sn-task-mark" aria-hidden="true">✓</span><span class="sn-task-text">${safeText}</span></span>`;
    case "task":
      return `<span class="sn-line sn-task"><span class="sn-task-mark" aria-hidden="true">○</span><span class="sn-task-text">${safeText}</span></span>`;
    case "bullet":
      return `<span class="sn-line sn-bullet">${safeText}</span>`;
    case "num":
      return `<span class="sn-line sn-num">${safeText}</span>`;
    case "table":
      return `<span class="sn-line sn-table">${safeText}</span>`;
    case "diagram":
      return `<span class="sn-line sn-code-meta">${safeText}</span>`;
    case "code-meta":
      return `<span class="sn-line sn-code-meta">${safeText}</span>`;
    case "code":
      return `<span class="sn-line sn-code">${safeText}</span>`;
    case "hr":
      return `<span class="sn-line sn-hr" aria-hidden="true"></span>`;
    default:
      return `<span class="sn-line sn-p">${safeText}</span>`;
  }
}

export function setupSampleNotesDialog({
  $,
  onApplyPreset
}) {
  const dlg = $("testTextDlg");
  const trigger = $("openTestText");
  const closeBtn = $("closeTestText");
  const grid = $("testTextGrid");
  const countEl = $("testTextCount");
  const newNoteCheck = $("testTextNewNote");

  if (!dlg || !grid) {
    return {
      open: () => {},
      close: () => {}
    };
  }

  installClosedByFallback();

  if (newNoteCheck) {
    newNoteCheck.checked = Boolean(loadJSON("pn_test_text_new_note", false));
    newNoteCheck.onchange = () => saveJSON("pn_test_text_new_note", newNoteCheck.checked);
  }

  if (countEl) {
    const n = TEST_TEXT_PRESETS.length;
    countEl.textContent = `${n} ${n === 1 ? "preset" : "presets"}`;
  }

  if (TEST_TEXT_PRESETS.length === 0) {
    grid.innerHTML = `<p class="sn-empty muted">No sample notes found in <code>pretty-notes/samples/presets.json</code>.</p>`;
  } else {
    grid.innerHTML = TEST_TEXT_PRESETS.map(p => {
      const iconName = p.icon || "flask";
      const previewLines = buildSamplePreviewLines(p.body, 11)
        .map(renderPreviewLine)
        .join("");

      return `
        <button type="button" class="sn-card" data-preset="${esc(p.id)}" aria-label="Load sample note: ${esc(p.name)}">
          <span class="sn-preview" aria-hidden="true">${previewLines}</span>
          <span class="sn-meta">
            <span class="sn-title-row">
              <span class="btn-icon sn-icon" aria-hidden="true">${getIconSvg(iconName)}</span>
              <span class="sn-title">${esc(p.name)}</span>
            </span>
            <span class="sn-desc">${esc(p.desc)}</span>
          </span>
        </button>
      `;
    }).join("");
  }

  function close() {
    if (dlg.open) dlg.close();
  }

  function open() {
    if (dlg.open) return;
    dlg.showModal();
    trigger?.setAttribute("aria-expanded", "true");
    $("testTextHeading")?.focus?.({ preventScroll: true });
  }

  grid.querySelectorAll(".sn-card").forEach(btn => {
    btn.onclick = () => {
      const preset = getTestTextPreset(btn.dataset.preset);
      if (!preset) return;
      const openInNew = Boolean(newNoteCheck?.checked);
      close();
      onApplyPreset?.(preset, { openInNew });
    };
  });

  trigger?.addEventListener("click", open);
  closeBtn?.addEventListener("click", close);

  dlg.addEventListener("close", () => {
    trigger?.setAttribute("aria-expanded", "false");
  });

  return { open, close };
}
