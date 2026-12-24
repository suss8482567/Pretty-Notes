import { getIconSvg } from "./icons.js";
import { normalizeHeading } from "./layout-model.js";
import { renderMarkdownInto } from "./preview.js";

function displayRawForSection(section, box) {
  if (section.kind === "heading" && normalizeHeading(section.heading || "") === normalizeHeading(box.name || "")) {
    return String(section.raw || "").replace(/^[ \t]{0,3}#{1,6}[ \t]+[^\n]*(?:\n|$)/, "").trim();
  }
  return String(section.raw || "").trim();
}

export function createLayoutView({
  grid,
  onEditSection,
  onSectionInput,
  onDoneSection,
  onCancelSection,
  onMoveSection,
  onAddSection
}) {
  let state = null;
  let moveMenu = null;

  function ensureMoveMenu() {
    if (moveMenu) return moveMenu;
    moveMenu = document.createElement("div");
    moveMenu.className = "layout-move-menu";
    moveMenu.setAttribute("popover", "auto");
    moveMenu.setAttribute("role", "menu");
    moveMenu.setAttribute("aria-label", "Move section to box");
    document.body.appendChild(moveMenu);
    return moveMenu;
  }

  function closeMoveMenu() {
    if (!moveMenu) return;
    try {
      if (moveMenu.matches?.(":popover-open")) moveMenu.hidePopover();
    } catch {
      // Ignore popover state errors.
    }
  }

  function openMoveMenu(sectionKey, anchor, layout, currentBoxId) {
    const menu = ensureMoveMenu();
    menu.innerHTML = "";
    const title = document.createElement("div");
    title.className = "layout-move-title";
    title.textContent = "Move section to";
    menu.appendChild(title);
    for (const box of layout.boxes || []) {
      if (box.id === currentBoxId) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ghost sm layout-move-btn";
      btn.setAttribute("role", "menuitem");
      btn.dataset.boxId = box.id;
      btn.textContent = box.name;
      btn.addEventListener("click", () => {
        closeMoveMenu();
        onMoveSection?.(sectionKey, box.id);
      });
      menu.appendChild(btn);
    }
    try {
      menu.showPopover?.();
    } catch {
      menu.hidden = false;
    }
    const rect = anchor.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const left = Math.max(12, Math.min(window.innerWidth - menuRect.width - 12, rect.right - menuRect.width));
    let top = rect.bottom + 6;
    if (top + menuRect.height > window.innerHeight - 12) {
      top = Math.max(12, rect.top - menuRect.height - 6);
    }
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  function wireDrop(boxEl, boxId) {
    boxEl.addEventListener("dragover", event => {
      if (!state?.editMode) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      boxEl.classList.add("is-drop-target");
    });
    boxEl.addEventListener("dragleave", event => {
      if (!boxEl.contains(event.relatedTarget)) boxEl.classList.remove("is-drop-target");
    });
    boxEl.addEventListener("drop", event => {
      if (!state?.editMode) return;
      event.preventDefault();
      boxEl.classList.remove("is-drop-target");
      const sectionKey = event.dataTransfer?.getData("text/plain");
      if (sectionKey) onMoveSection?.(sectionKey, boxId);
    });
  }

  function makeActionButton(icon, label, ariaLabel) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ghost sm layout-action-btn";
    btn.draggable = false;
    btn.innerHTML = `<span class="btn-icon">${getIconSvg(icon)}</span><span>${label}</span>`;
    if (ariaLabel) btn.setAttribute("aria-label", ariaLabel);
    return btn;
  }

  function buildSectionEditor(section, boxName) {
    const editor = document.createElement("div");
    editor.className = "layout-section-editor";

    const textarea = document.createElement("textarea");
    textarea.className = "layout-section-textarea";
    textarea.spellcheck = false;
    textarea.value = section.raw || "";
    textarea.setAttribute("aria-label", `Edit ${boxName} section in Markdown`);
    const rows = Math.max(3, Math.min(14, (section.raw || "").split("\n").length + 1));
    textarea.rows = rows;

    const autosize = () => {
      textarea.style.height = "auto";
      textarea.style.height = `${Math.max(96, Math.min(440, textarea.scrollHeight))}px`;
    };

    textarea.addEventListener("input", () => {
      autosize();
      onSectionInput?.(section.key, textarea.value);
    });
    textarea.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancelSection?.(section.key);
      } else if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        onDoneSection?.(section.key);
      }
    });

    const hint = document.createElement("div");
    hint.className = "layout-section-hint";
    const note = document.createElement("span");
    note.textContent = "Markdown · Esc cancels · Ctrl+Enter saves";
    const actions = document.createElement("div");
    actions.className = "layout-section-hint-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "ghost sm";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", () => onCancelSection?.(section.key));

    const doneBtn = document.createElement("button");
    doneBtn.type = "button";
    doneBtn.className = "sm";
    doneBtn.innerHTML = `<span class="btn-icon">${getIconSvg("check")}</span><span>Done</span>`;
    doneBtn.addEventListener("click", () => onDoneSection?.(section.key));

    actions.append(cancelBtn, doneBtn);
    hint.append(note, actions);
    editor.append(textarea, hint);
    requestAnimationFrame(autosize);
    return editor;
  }

  async function render(nextState) {
    state = nextState;
    closeMoveMenu();
    const { layout, mapping, editMode, editingSectionKey } = nextState;
    grid.innerHTML = "";
    grid.hidden = false;
    const renderJobs = [];

    for (const box of mapping?.boxes || []) {
      const boxEl = document.createElement("section");
      boxEl.className = "layout-box";
      boxEl.dataset.boxId = box.id;
      boxEl.style.gridColumn = `${box.col || 1} / span ${box.colSpan || 1}`;
      boxEl.style.gridRow = `${box.row || 1} / span ${box.rowSpan || 1}`;
      boxEl.setAttribute("aria-label", `${box.name} box`);

      const head = document.createElement("div");
      head.className = "layout-box-head";
      const title = document.createElement("h3");
      title.className = "layout-box-title";
      title.textContent = box.name;
      head.appendChild(title);
      boxEl.appendChild(head);

      const body = document.createElement("div");
      body.className = "layout-box-body";
      const sections = box.sections || [];

      if (!sections.length) {
        const empty = document.createElement("div");
        empty.className = "layout-box-empty";
        const text = document.createElement("span");
        text.className = "muted";
        text.textContent = "Empty";
        const addBtn = makeActionButton("plus", "Add section", `Add a section to ${box.name}`);
        addBtn.addEventListener("click", () => onAddSection?.(box.id));
        empty.append(text, addBtn);
        body.appendChild(empty);
      } else {
        for (const section of sections) {
          const secEl = document.createElement("article");
          secEl.className = "layout-section";
          secEl.dataset.sectionKey = section.key;
          secEl.dataset.kind = section.kind;
          const isEditing = editingSectionKey === section.key;
          secEl.classList.toggle("is-editing", isEditing);

          if (editMode && !isEditing) {
            secEl.classList.add("is-draggable");
            secEl.draggable = true;
            secEl.addEventListener("dragstart", event => {
              if (!state?.editMode) {
                event.preventDefault();
                return;
              }
              event.dataTransfer?.setData("text/plain", section.key);
              if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
              secEl.classList.add("is-dragging");
            });
            secEl.addEventListener("dragend", () => secEl.classList.remove("is-dragging"));
          }

          if (isEditing) {
            secEl.appendChild(buildSectionEditor(section, box.name));
          } else {
            const bodyEl = document.createElement("div");
            bodyEl.className = "layout-section-body";
            secEl.appendChild(bodyEl);
            const displayRaw = displayRawForSection(section, box);
            if (!displayRaw) {
              bodyEl.innerHTML = '<p class="muted layout-empty-section">No text yet</p>';
            } else {
              renderJobs.push(
                renderMarkdownInto(bodyEl, displayRaw).then(() => {
                  bodyEl.querySelectorAll('input[type="checkbox"]').forEach(cb => {
                    cb.disabled = true;
                    const li = cb.closest("li");
                    if (li) {
                      li.classList.add("task-list-item");
                      li.classList.toggle("is-checked", cb.checked);
                    }
                  });
                }).catch(() => {
                  bodyEl.textContent = displayRaw;
                })
              );
            }

            const actions = document.createElement("div");
            actions.className = "layout-section-actions";
            if (editMode) {
              const grip = document.createElement("span");
              grip.className = "layout-drag-grip";
              grip.setAttribute("aria-hidden", "true");
              grip.textContent = "⋮⋮";
              actions.appendChild(grip);

              const moveBtn = makeActionButton("arrowRight", "Move", "Move this section to another box");
              moveBtn.setAttribute("aria-haspopup", "menu");
              moveBtn.addEventListener("click", event => {
                event.stopPropagation();
                openMoveMenu(section.key, moveBtn, layout, box.id);
              });
              actions.appendChild(moveBtn);
            }
            const editBtn = makeActionButton("edit", "Edit", `Edit ${box.name} section`);
            editBtn.addEventListener("click", () => onEditSection?.(section.key));
            actions.appendChild(editBtn);
            secEl.appendChild(actions);
          }
          body.appendChild(secEl);
        }
      }

      boxEl.appendChild(body);
      if (editMode) wireDrop(boxEl, box.id);
      grid.appendChild(boxEl);
    }

    const activeEditor = grid.querySelector(".layout-section-textarea");
    if (activeEditor) {
      activeEditor.focus();
      const len = activeEditor.value.length;
      activeEditor.setSelectionRange(len, len);
    }
    await Promise.all(renderJobs);
  }

  return { render, closeMenus: closeMoveMenu };
}
