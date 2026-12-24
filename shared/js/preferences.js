export const COLOR_SCHEMES = ["system", "light", "dark"];
export const PALETTES = ["paper", "slate", "contrast"];
export const EDITOR_FONTS = ["mono", "sans", "serif"];
export const PREVIEW_FONTS = ["sans", "serif"];
export const FONT_SIZES = [14, 15, 17, 19];
export const MEASURES = ["65ch", "72ch", "full"];
export const DENSITIES = ["compact", "balanced", "spacious"];
export const MOTION_MODES = ["system", "reduced"];
export const TRANSPARENCY_MODES = ["system", "solid"];
export const TOAST_POSITIONS = ["bottom-right", "top-right"];
export const TOAST_DURATIONS = ["short", "standard", "persistent"];

export const DEFAULT_APPEARANCE = {
  colorScheme: "system",
  palette: "paper",
  editorFont: "mono",
  previewFont: "sans",
  fontSize: 15,
  measure: "72ch",
  density: "balanced",
  motion: "system",
  transparency: "system",
  sidebarOpen: true
};

export const DEFAULT_NOTIFICATION_PREFS = {
  toastsEnabled: true,
  position: "bottom-right",
  duration: "standard",
  suppressInWriteMode: false,
  soundEnabled: false
};

export const PALETTE_META_COLORS = {
  paper: { light: "#f6f4ef", dark: "#141413" },
  slate: { light: "#f3f5f8", dark: "#0d1219" },
  contrast: { light: "#ffffff", dark: "#090b0f" }
};

export const PALETTE_SWATCHES = {
  paper: { label: "Paper", lightBg: "#f6f4ef", darkBg: "#141413", accent: "#244cd2" },
  slate: { label: "Slate", lightBg: "#f3f5f8", darkBg: "#0d1219", accent: "#2454e8" },
  contrast: { label: "Contrast", lightBg: "#ffffff", darkBg: "#090b0f", accent: "#1742c6" }
};

export function normalizeAppearance(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    colorScheme: COLOR_SCHEMES.includes(src.colorScheme) ? src.colorScheme : DEFAULT_APPEARANCE.colorScheme,
    palette: PALETTES.includes(src.palette) ? src.palette : DEFAULT_APPEARANCE.palette,
    editorFont: EDITOR_FONTS.includes(src.editorFont) ? src.editorFont : DEFAULT_APPEARANCE.editorFont,
    previewFont: PREVIEW_FONTS.includes(src.previewFont) ? src.previewFont : DEFAULT_APPEARANCE.previewFont,
    fontSize: FONT_SIZES.includes(Number(src.fontSize)) ? Number(src.fontSize) : DEFAULT_APPEARANCE.fontSize,
    measure: MEASURES.includes(src.measure) ? src.measure : DEFAULT_APPEARANCE.measure,
    density: DENSITIES.includes(src.density) ? src.density : DEFAULT_APPEARANCE.density,
    motion: MOTION_MODES.includes(src.motion) ? src.motion : DEFAULT_APPEARANCE.motion,
    transparency: TRANSPARENCY_MODES.includes(src.transparency) ? src.transparency : DEFAULT_APPEARANCE.transparency,
    sidebarOpen: typeof src.sidebarOpen === "boolean" ? src.sidebarOpen : DEFAULT_APPEARANCE.sidebarOpen
  };
}

export function normalizeNotificationPrefs(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    toastsEnabled: typeof src.toastsEnabled === "boolean" ? src.toastsEnabled : DEFAULT_NOTIFICATION_PREFS.toastsEnabled,
    position: TOAST_POSITIONS.includes(src.position) ? src.position : DEFAULT_NOTIFICATION_PREFS.position,
    duration: TOAST_DURATIONS.includes(src.duration) ? src.duration : DEFAULT_NOTIFICATION_PREFS.duration,
    suppressInWriteMode: typeof src.suppressInWriteMode === "boolean" ? src.suppressInWriteMode : DEFAULT_NOTIFICATION_PREFS.suppressInWriteMode,
    soundEnabled: typeof src.soundEnabled === "boolean" ? src.soundEnabled : DEFAULT_NOTIFICATION_PREFS.soundEnabled
  };
}

export function resolveColorScheme(colorScheme, systemPrefersDark) {
  if (colorScheme === "dark") return "dark";
  if (colorScheme === "light") return "light";
  return systemPrefersDark ? "dark" : "light";
}

export function getMetaColorScheme(colorScheme) {
  if (colorScheme === "light" || colorScheme === "dark") return colorScheme;
  return "light dark";
}

export function getNextColorSchemeToggle(colorScheme, systemPrefersDark) {
  const rendered = resolveColorScheme(colorScheme, systemPrefersDark);
  const target = rendered === "dark" ? "light" : "dark";
  const systemTarget = systemPrefersDark ? "dark" : "light";
  return target === systemTarget ? "system" : target;
}

export function getThemeBgColor(palette, resolvedScheme) {
  const p = PALETTE_META_COLORS[palette] || PALETTE_META_COLORS.paper;
  return resolvedScheme === "dark" ? p.dark : p.light;
}

export function formatRelativeTime(ts, now = Date.now()) {
  if (!Number.isFinite(ts) || ts <= 0) return "Just now";
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function getToastDurationMs(level, durationPref) {
  if (level === "error" || durationPref === "persistent") return 0;
  if (durationPref === "short") return level === "warning" ? 4200 : 2800;
  return level === "warning" ? 6500 : 4500;
}
