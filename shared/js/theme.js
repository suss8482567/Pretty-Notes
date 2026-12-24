import { esc } from "./html.js";
import { getIconSvg, hydrateIcons } from "./icons.js";
import {
  DEFAULT_APPEARANCE,
  PALETTE_SWATCHES,
  getMetaColorScheme,
  getThemeBgColor,
  normalizeAppearance,
  resolveColorScheme
} from "./preferences.js";
import { GLOBAL_KEYS, loadAppearanceState, saveJSON } from "./storage.js";

export function applyDocumentAppearance(state, systemPrefersDark = false, onThemeApplied = null) {
  const normalized = normalizeAppearance(state);
  const resolved = resolveColorScheme(normalized.colorScheme, systemPrefersDark);

  const metaScheme = document.querySelector('meta[name="color-scheme"]');
  if (metaScheme) metaScheme.content = getMetaColorScheme(normalized.colorScheme);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.content = getThemeBgColor(normalized.palette, resolved);

  const root = document.documentElement;
  root.dataset.palette = normalized.palette;
  root.dataset.editorFont = normalized.editorFont;
  root.dataset.previewFont = normalized.previewFont;
  root.dataset.measure = normalized.measure;
  root.dataset.density = normalized.density;
  root.dataset.motion = normalized.motion;
  root.dataset.transparency = normalized.transparency;
  root.style.setProperty("--editor-size", `${normalized.fontSize}px`);

  onThemeApplied?.(resolved, normalized);
  return resolved;
}

export function watchDocumentAppearance({ onThemeApplied } = {}) {
  let state = loadAppearanceState();
  const darkMql = window.matchMedia?.("(prefers-color-scheme: dark)");

  const getSystemDark = () => Boolean(darkMql?.matches);
  const apply = () => applyDocumentAppearance(state, getSystemDark(), onThemeApplied);

  function update(patch, persist = true) {
    state = normalizeAppearance({ ...state, ...patch });
    if (persist) saveJSON(GLOBAL_KEYS.appearance, state);
    apply();
  }

  darkMql?.addEventListener?.("change", () => apply());

  const reloadFromStorage = () => {
    state = loadAppearanceState();
    apply();
  };

  window.addEventListener("storage", e => {
    if (e.key === GLOBAL_KEYS.appearance) reloadFromStorage();
  });
  window.addEventListener("pageshow", reloadFromStorage);

  apply();

  return {
    getState: () => state,
    update,
    apply
  };
}

export function mountAppearanceEditor({ container, resetBtn = null, onApplied = null } = {}) {
  let state = loadAppearanceState();
  const darkMql = window.matchMedia?.("(prefers-color-scheme: dark)");
  const getSystemDark = () => Boolean(darkMql?.matches);

  function apply() {
    const resolved = applyDocumentAppearance(state, getSystemDark(), onApplied);
    return resolved;
  }

  function renderChoiceButtons(legend, field, options) {
    const buttons = options.map(opt => {
      const active = String(state[field]) === String(opt.value);
      const swatchHtml = opt.swatch
        ? `<span class="palette-swatch" style="background:${opt.swatch}"></span>`
        : opt.icon
          ? `<span class="btn-icon">${getIconSvg(opt.icon)}</span>`
          : "";
      return `
        <button type="button" class="choice-btn" data-field="${field}" data-val="${esc(String(opt.value))}" aria-pressed="${active ? "true" : "false"}">
          ${swatchHtml}
          <span>${esc(opt.label)}</span>
        </button>
      `;
    }).join("");

    const colsClass = options.length === 4 ? "cols-4" : options.length === 2 ? "cols-2" : "";
    return `
      <fieldset class="pref-group">
        <legend>${esc(legend)}</legend>
        <div class="choice-grid ${colsClass}">${buttons}</div>
      </fieldset>
    `;
  }

  function render() {
    if (!container) return;
    const sysText = getSystemDark() ? "Currently dark" : "Currently light";
    const resolved = resolveColorScheme(state.colorScheme, getSystemDark());

    container.innerHTML = [
      renderChoiceButtons("Color Scheme", "colorScheme", [
        { value: "system", label: `System (${sysText})`, icon: "monitor" },
        { value: "light", label: "Light", icon: "sun" },
        { value: "dark", label: "Dark", icon: "moon" }
      ]),
      renderChoiceButtons("Surface Palette", "palette", Object.entries(PALETTE_SWATCHES).map(([k, v]) => ({
        value: k,
        label: v.label,
        swatch: `linear-gradient(135deg, ${v.lightBg} 50%, ${v.darkBg} 50%)`
      }))),
      renderChoiceButtons("Editor Typography", "editorFont", [
        { value: "mono", label: "Monospace" },
        { value: "sans", label: "Editorial Sans" },
        { value: "serif", label: "Book Serif" }
      ]),
      renderChoiceButtons("Preview Typography", "previewFont", [
        { value: "sans", label: "Editorial Sans" },
        { value: "serif", label: "Book Serif" }
      ]),
      renderChoiceButtons("Text Size", "fontSize", [
        { value: 14, label: "14px Compact" },
        { value: 15, label: "15px Default" },
        { value: 17, label: "17px Relaxed" },
        { value: 19, label: "19px Large" }
      ]),
      renderChoiceButtons("Prose Width", "measure", [
        { value: "65ch", label: "65ch Narrow" },
        { value: "72ch", label: "72ch Editorial" },
        { value: "full", label: "Full Width" }
      ]),
      renderChoiceButtons("Interface Density", "density", [
        { value: "compact", label: "Compact" },
        { value: "balanced", label: "Balanced" },
        { value: "spacious", label: "Spacious" }
      ]),
      renderChoiceButtons("Motion", "motion", [
        { value: "system", label: "System Default" },
        { value: "reduced", label: "Reduced Motion" }
      ]),
      renderChoiceButtons("Transparency", "transparency", [
        { value: "system", label: "System Default" },
        { value: "solid", label: "Solid Surfaces" }
      ])
    ].join("");

    hydrateIcons(container);

    container.querySelectorAll(".choice-btn").forEach(btn => {
      btn.onclick = () => {
        const field = btn.dataset.field;
        const val = field === "fontSize" ? Number(btn.dataset.val) : btn.dataset.val;
        update({ [field]: val });
      };
    });
  }

  function update(patch, persist = true) {
    state = normalizeAppearance({ ...state, ...patch });
    if (persist) saveJSON(GLOBAL_KEYS.appearance, state);
    apply();
    render();
  }

  if (resetBtn) {
    resetBtn.onclick = () => {
      update({ ...DEFAULT_APPEARANCE, sidebarOpen: state.sidebarOpen });
    };
  }

  darkMql?.addEventListener?.("change", () => {
    apply();
    render();
  });

  window.addEventListener("storage", e => {
    if (e.key === GLOBAL_KEYS.appearance) {
      state = loadAppearanceState();
      apply();
      render();
    }
  });

  apply();
  render();

  return {
    getState: () => state,
    update,
    render
  };
}
