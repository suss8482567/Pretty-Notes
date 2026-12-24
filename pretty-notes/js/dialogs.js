import { installClosedByFallback } from "../../shared/js/html.js";
import { BUILTIN_TEMPLATES } from "./constants.js";
import { esc } from "./diff-repair.js";
import { LAYOUTS } from "./layout-config.js";
import { ensureWebGpuFailureCaptured, formatAiError, getWebGPUInfo, loadClassifier } from "./ai-runtime.js";
import { deriveTitle, generateId, saveJSON } from "./storage.js";

export function setupDialogs({
  $,
  editor,
  state,
  notify,
  onNoteChanged,
  onRunTemplate,
  onApplyLayout,
  openSheet = (dlg, opts) => {
    dlg?.showModal();
    opts?.focusEl?.focus?.({ preventScroll: true });
  },
  closeSheet = (dlg) => dlg?.close()
}) {
  let recommendedIds = new Map();
  installClosedByFallback();

  function ensureSaveTplRow() {
    let row = $("saveTplForm");
    if (!row) {
      row = document.createElement("form");
      row.id = "saveTplForm";
      row.className = "row save-tpl-row mb-sm";
      row.hidden = true;
      row.innerHTML = `
        <input type="text" id="saveTplName" class="field-grow" placeholder="Template name" aria-label="Template name" required>
        <button type="submit" class="sm">Save</button>
        <button type="button" id="cancelSaveTpl" class="ghost sm">Cancel</button>
      `;
      $("tplStatus").after(row);

      row.onsubmit = e => {
        e.preventDefault();
        editor.commit();
        const body = editor.getValue().trim();
        const name = $("saveTplName").value.trim();
        if (!body || !name) return;
        state.customTemplates.unshift({
          id: `c-${Date.now()}`,
          name,
          desc: "Saved custom template",
          body,
          custom: true
        });
        saveJSON("pn_custom_templates", state.customTemplates);
        row.hidden = true;
        $("tplStatus").textContent = `Saved template "${name}".`;
        renderTemplatesList();
        notify?.({
          level: "success",
          title: "Template saved",
          message: `"${name}" added to your templates.`,
          silentToast: true
        });
      };

      $("cancelSaveTpl").onclick = () => {
        row.hidden = true;
      };
    }
    return row;
  }

  function renderTemplatesList() {
    const all = [...BUILTIN_TEMPLATES, ...state.customTemplates];
    all.sort((a, b) => (recommendedIds.get(b.id) || 0) - (recommendedIds.get(a.id) || 0));
    const list = $("tplList");
    list.innerHTML = "";
    for (const layout of LAYOUTS) {
      const el = document.createElement("div");
      el.className = "tpl-item layout-tpl-item";
      const boxNames = (layout.boxes || [])
        .filter(box => !box.match?.fallback)
        .map(box => box.name)
        .join(", ");
      el.innerHTML = `
        <div class="row row-between">
          <div>
            <strong>${esc(layout.name)} layout</strong>
            <span class="match-note">Desktop boxes</span>
          </div>
          <div class="row">
            <button type="button" class="ghost sm tpl-layout-new" aria-label="New note with ${esc(layout.name)} layout">New note</button>
            <button type="button" class="ghost sm tpl-layout-apply" aria-label="Apply ${esc(layout.name)} layout to current note">Apply to note</button>
          </div>
        </div>
        <div class="muted">${esc(layout.description || "")}</div>
        <div class="tpl-box-names">Boxes: ${esc(boxNames)}</div>
      `;
      el.querySelector(".tpl-layout-new").onclick = () => {
        closeSheet($("templatesDlg"));
        onApplyLayout?.(layout.id, { newNote: true });
      };
      el.querySelector(".tpl-layout-apply").onclick = () => {
        closeSheet($("templatesDlg"));
        onApplyLayout?.(layout.id, { newNote: false });
      };
      list.appendChild(el);
    }
    for (const t of all) {
      const score = recommendedIds.get(t.id);
      const el = document.createElement("div");
      el.className = `tpl-item${score >= 0.2 ? " rec" : ""}`;
      el.innerHTML = `
        <div class="row row-between">
          <div>
            <strong>${esc(t.name)}</strong>
            ${score >= 0.2 ? `<span class="match-note tabular">${Math.round(score * 100)}% match</span>` : ""}
          </div>
          <div class="row">
            <button type="button" class="ghost sm tpl-insert" aria-label="New note from ${esc(t.name)}">New note</button>
            <button type="button" class="ghost sm tpl-org" title="Uses AI to reorganize the current note" aria-label="Organize note with ${esc(t.name)} (uses AI)">Organize note</button>
            ${t.custom ? `<button type="button" class="ghost sm danger-ghost tpl-del" aria-label="Delete template ${esc(t.name)}">Delete</button>` : ""}
          </div>
        </div>
        <div class="muted">${esc(t.desc || "Custom template")}</div>
      `;

      el.querySelector(".tpl-insert").onclick = () => {
        editor.commit();
        if (editor.getValue().trim()) {
          const n = { id: generateId(), body: t.body, updatedAt: Date.now() };
          state.notes.unshift(n);
          state.activeNoteId = n.id;
          saveJSON("pn_notes", state.notes);
          saveJSON("pn_active_id", state.activeNoteId);
          onNoteChanged();
        } else {
          const cur = state.notes.find(n => n.id === state.activeNoteId) || state.notes[0];
          cur.body = t.body;
          delete cur.layout;
          delete cur.layoutAssignments;
          delete cur.layoutHeaderLabels;
          cur.updatedAt = Date.now();
          saveJSON("pn_notes", state.notes);
          onNoteChanged();
        }
        closeSheet($("templatesDlg"));
        notify?.({
          level: "success",
          title: "Template inserted",
          message: `Created note from "${t.name}"`
        });
      };

      el.querySelector(".tpl-org").onclick = () => {
        closeSheet($("templatesDlg"));
        onRunTemplate(t.body);
      };

      const delBtn = el.querySelector(".tpl-del");
      if (delBtn) {
        delBtn.onclick = () => {
          state.customTemplates = state.customTemplates.filter(x => x.id !== t.id);
          saveJSON("pn_custom_templates", state.customTemplates);
          renderTemplatesList();
        };
      }
      list.appendChild(el);
    }
  }

  function openTemplates() {
    $("tplStatus").textContent = "";
    const row = ensureSaveTplRow();
    row.hidden = true;
    renderTemplatesList();
    openSheet($("templatesDlg"), { focusEl: $("templatesHeading") });
  }

  $("openTemplates").onclick = openTemplates;
  $("railTemplatesBtn")?.addEventListener("click", openTemplates);
  $("closeTemplates").onclick = () => closeSheet($("templatesDlg"));

  $("saveTplBtn").onclick = () => {
    editor.commit();
    const body = editor.getValue().trim();
    if (!body) {
      $("tplStatus").textContent = "Write some text first to save it as a template";
      return;
    }
    const row = ensureSaveTplRow();
    row.hidden = false;
    $("saveTplName").value = deriveTitle(body);
    $("saveTplName").focus();
    $("saveTplName").select();
  };

  $("suggestTplBtn").onclick = async () => {
    editor.commit();
    const text = editor.getValue().trim();
    if (!text) {
      $("tplStatus").textContent = "Write some text first to match a template";
      return;
    }
    const btn = $("suggestTplBtn");
    btn.disabled = true;
    $("tplStatus").textContent = "Matching note against templates…";
    try {
      await getWebGPUInfo();
      const clf = await loadClassifier(msg => {
        $("tplStatus").textContent = msg;
      });
      const all = [...BUILTIN_TEMPLATES, ...state.customTemplates];
      const labels = all.map(t => t.desc || t.name);
      const out = await clf(text.slice(0, 2000), labels, {
        question: "Which template or category best matches this note?",
        hypothesis_template: "This note is about {}."
      });
      recommendedIds = new Map();
      out.labels.forEach((lbl, idx) => {
        const match = all.find(t => (t.desc || t.name) === lbl);
        if (match) recommendedIds.set(match.id, out.scores[idx]);
      });
      $("tplStatus").textContent = "Best matches moved to the top";
      renderTemplatesList();
    } catch (e) {
      await ensureWebGpuFailureCaptured("template-match", e);
      $("tplStatus").textContent = formatAiError(e);
    } finally {
      btn.disabled = false;
    }
  };

  return { openTemplates };
}
