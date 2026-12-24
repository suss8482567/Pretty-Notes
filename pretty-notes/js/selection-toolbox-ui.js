import { getIconSvg } from "./icons.js";

function makeMenuItem({ action, icon, label, hint = "", accent = false, disabled = false }) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `stb-item${accent ? " is-accent" : ""}`;
  btn.setAttribute("role", "menuitem");
  btn.dataset.tbAction = action;
  btn.disabled = disabled;
  btn.innerHTML = `
    <span class="btn-icon stb-icon" aria-hidden="true">${getIconSvg(icon)}</span>
    <span class="stb-label">${label}</span>
    ${hint ? `<span class="stb-hint">${hint}</span>` : ""}
  `;
  return btn;
}

function makePillItem({
  action,
  icon,
  label,
  ariaLabel = "",
  accent = false,
  disabled = false,
  pressed = null,
  expanded = null
}) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `stb-pill-btn${accent ? " is-accent" : ""}`;
  btn.dataset.tbAction = action;
  btn.disabled = disabled;
  const accessibleName = ariaLabel || label;
  btn.setAttribute("aria-label", accessibleName);
  btn.title = accessibleName;
  if (typeof pressed === "boolean") {
    btn.setAttribute("aria-pressed", pressed ? "true" : "false");
  }
  if (typeof expanded === "boolean") {
    btn.setAttribute("aria-expanded", expanded ? "true" : "false");
  }
  btn.innerHTML = `<span class="btn-icon stb-icon" aria-hidden="true">${getIconSvg(icon)}</span>`;
  return btn;
}

function makeSeparator() {
  const sep = document.createElement("div");
  sep.className = "stb-sep";
  sep.setAttribute("role", "separator");
  return sep;
}

export function renderDesktopToolbox(el, { hasSelection, editable }) {
  el.className = "selection-toolbox selection-toolbox--desktop";
  el.setAttribute("role", "menu");
  el.setAttribute("aria-label", hasSelection ? "Selection actions" : "Note actions");
  el.innerHTML = "";

  el.append(
    makeMenuItem({
      action: "pretty",
      icon: "aiCrayon",
      label: hasSelection ? "Pretty selection" : "Pretty",
      accent: true
    }),
    makeMenuItem({
      action: "polish",
      icon: "wand",
      label: hasSelection ? "Polish selection" : "Polish"
    }),
    makeMenuItem({
      action: "proofread",
      icon: "proofread",
      label: hasSelection ? "Proofread selection" : "Proofread"
    }),
    makeSeparator(),
    makeMenuItem({ action: "copy", icon: "copy", label: "Copy", disabled: !hasSelection })
  );

  if (editable) {
    el.append(
      makeMenuItem({ action: "cut", icon: "scissors", label: "Cut", disabled: !hasSelection }),
      makeMenuItem({ action: "paste", icon: "clipboard", label: "Paste" })
    );
  }

  el.append(
    makeMenuItem({ action: "selectAll", icon: "selectAll", label: "Select all" }),
    makeSeparator(),
    makeMenuItem({ action: "nativeMenu", icon: "external", label: "Browser menu", hint: "Shift+Click" })
  );
}

export function renderMobileToolbox(el, {
  editable = true,
  mode = "main",
  activeFormats = {},
  nativeBypassActive = false
} = {}) {
  el.className = "selection-toolbox selection-toolbox--mobile";
  el.dataset.selMode = mode;
  el.setAttribute("role", "toolbar");
  el.setAttribute("aria-label", mode === "format" ? "Text formatting toggles" : mode === "more" ? "More selection actions" : "Selection toolbox");
  el.innerHTML = "";

  const track = document.createElement("div");
  track.className = "stb-pill-track";

  if (mode === "format") {
    track.append(
      makePillItem({ action: "subbarBack", icon: "x", label: "Back", ariaLabel: "Back to selection actions" }),
      makePillItem({ action: "fmt:bold", icon: "bold", label: "Bold", pressed: Boolean(activeFormats.bold) }),
      makePillItem({ action: "fmt:italic", icon: "italic", label: "Italic", pressed: Boolean(activeFormats.italic) }),
      makePillItem({ action: "fmt:underline", icon: "underline", label: "Underline", pressed: Boolean(activeFormats.underline) }),
      makePillItem({ action: "fmt:strike", icon: "strike", label: "Strikethrough", pressed: Boolean(activeFormats.strike) }),
      makePillItem({ action: "fmt:highlight", icon: "highlight", label: "Highlight", pressed: Boolean(activeFormats.highlight) })
    );
  } else if (mode === "more") {
    track.append(
      makePillItem({ action: "subbarBack", icon: "x", label: "Back", ariaLabel: "Back to selection actions" }),
      makePillItem({ action: "polish", icon: "wand", label: "Polish" }),
      makePillItem({ action: "proofread", icon: "proofread", label: "Proofread" }),
      makePillItem({ action: "selectAll", icon: "selectAll", label: "All", ariaLabel: "Select all" }),
      makePillItem({
        action: "nativeMenu",
        icon: "external",
        label: "System",
        ariaLabel: nativeBypassActive ? "Disable browser menu" : "Enable browser menu",
        pressed: nativeBypassActive
      })
    );
  } else {
    track.append(
      makePillItem({ action: "pretty", icon: "aiCrayon", label: "Pretty", accent: true }),
      makePillItem({ action: "copy", icon: "copy", label: "Copy" })
    );
    if (editable) {
      track.append(
        makePillItem({ action: "cut", icon: "scissors", label: "Cut" }),
        makePillItem({ action: "paste", icon: "clipboard", label: "Paste" }),
        makePillItem({
          action: "toggleFormat",
          icon: "text",
          label: "Format",
          ariaLabel: "Formatting toggles",
          expanded: false,
          pressed: Boolean(
            activeFormats.bold ||
            activeFormats.italic ||
            activeFormats.underline ||
            activeFormats.strike ||
            activeFormats.highlight
          )
        })
      );
    }
    track.append(
      makePillItem({
        action: "toggleMore",
        icon: "moreHorizontal",
        label: "More",
        ariaLabel: "More selection actions",
        expanded: false
      })
    );
  }

  el.appendChild(track);
}

export function positionDesktopContextMenu(el, clientX, clientY) {
  const vv = window.visualViewport;
  const vw = vv ? vv.width : window.innerWidth;
  const vh = vv ? vv.height : window.innerHeight;
  const vvLeft = vv ? vv.offsetLeft : 0;
  const vvTop = vv ? vv.offsetTop : 0;
  const margin = 8;

  el.hidden = false;
  const w = el.offsetWidth || 224;
  const h = el.offsetHeight || 280;

  let left = clientX;
  let originX = "left";
  if (left + w > vvLeft + vw - margin) {
    left = Math.max(vvLeft + margin, clientX - w);
    originX = "right";
  }

  let top = clientY;
  let originY = "top";
  if (top + h > vvTop + vh - margin) {
    top = Math.max(vvTop + margin, clientY - h);
    originY = "bottom";
  }

  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
  el.style.transformOrigin = `${originX} ${originY}`;
}

export function positionMobileSelectionBar(el, rect) {
  if (!rect) {
    return false;
  }
  const vv = window.visualViewport;
  const vw = vv ? vv.width : window.innerWidth;
  const vh = vv ? vv.height : window.innerHeight;
  const vvTop = vv ? vv.offsetTop : 0;
  const margin = 12;

  if (rect.bottom < vvTop + 8 || rect.top > vvTop + vh - 8) {
    return false;
  }

  el.hidden = false;
  const w = el.offsetWidth || Math.min(vw - margin * 2, 308);
  const h = el.offsetHeight || 58;

  // Prefer placement below the selection so fingers/handles and top chrome stay unobstructed,
  // while always staying clear of the bottom dock capsule (88px floor).
  let top = rect.bottom + 14;
  if (top + h > vvTop + vh - 88) {
    top = Math.max(vvTop + 68, rect.top - h - 14);
  }
  top = Math.max(vvTop + 10, Math.min(vvTop + vh - h - 88, top));

  const centerX = rect.left + Math.min(rect.width, 240) / 2;
  const left = Math.max(margin, Math.min(vw - w - margin, centerX - w / 2));

  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
  // Always bloom and contract from the exact middle of where the island appears.
  el.style.transformOrigin = "center center";
  return true;
}
