import type {
  AppearanceState,
  ColorScheme,
  Density,
  EditorFont,
  FontSize,
  Measure,
  MotionMode,
  NotificationPrefs,
  PaletteId,
  PreviewFont,
  ResolvedColorScheme,
  ToastDuration,
  ToastLevel,
  ToastPosition,
  TransparencyMode
} from "./keys.ts";

export const COLOR_SCHEMES: readonly ColorScheme[] = ["system", "light", "dark"];
export const PALETTES: readonly PaletteId[] = ["paper", "slate", "contrast"];
export const EDITOR_FONTS: readonly EditorFont[] = ["mono", "sans", "serif"];
export const PREVIEW_FONTS: readonly PreviewFont[] = ["sans", "serif"];
export const FONT_SIZES: readonly FontSize[] = [14, 15, 17, 19];
export const MEASURES: readonly Measure[] = ["65ch", "72ch", "full"];
export const DENSITIES: readonly Density[] = ["compact", "balanced", "spacious"];
export const MOTION_MODES: readonly MotionMode[] = ["system", "reduced"];
export const TRANSPARENCY_MODES: readonly TransparencyMode[] = ["system", "solid"];
export const TOAST_POSITIONS: readonly ToastPosition[] = ["bottom-right", "top-right"];
export const TOAST_DURATIONS: readonly ToastDuration[] = ["short", "standard", "persistent"];

export const DEFAULT_APPEARANCE: AppearanceState = {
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

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  toastsEnabled: true,
  position: "bottom-right",
  duration: "standard",
  suppressInWriteMode: false,
  soundEnabled: false
};

export const PALETTE_META_COLORS: Record<PaletteId, { light: string; dark: string }> = {
  paper: { light: "#f6f4ef", dark: "#141413" },
  slate: { light: "#f3f5f8", dark: "#0d1219" },
  contrast: { light: "#ffffff", dark: "#090b0f" }
};

export const PALETTE_SWATCHES: Record<PaletteId, { label: string; lightBg: string; darkBg: string; accent: string }> = {
  paper: { label: "Paper", lightBg: "#f6f4ef", darkBg: "#141413", accent: "#244cd2" },
  slate: { label: "Slate", lightBg: "#f3f5f8", darkBg: "#0d1219", accent: "#2454e8" },
  contrast: { label: "Contrast", lightBg: "#ffffff", darkBg: "#090b0f", accent: "#1742c6" }
};

function pickValid<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function normalizeAppearance(raw: unknown): AppearanceState {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const sizeNum = Number(src.fontSize);
  return {
    colorScheme: pickValid(COLOR_SCHEMES, src.colorScheme, DEFAULT_APPEARANCE.colorScheme),
    palette: pickValid(PALETTES, src.palette, DEFAULT_APPEARANCE.palette),
    editorFont: pickValid(EDITOR_FONTS, src.editorFont, DEFAULT_APPEARANCE.editorFont),
    previewFont: pickValid(PREVIEW_FONTS, src.previewFont, DEFAULT_APPEARANCE.previewFont),
    fontSize: (FONT_SIZES as readonly number[]).includes(sizeNum) ? (sizeNum as FontSize) : DEFAULT_APPEARANCE.fontSize,
    measure: pickValid(MEASURES, src.measure, DEFAULT_APPEARANCE.measure),
    density: pickValid(DENSITIES, src.density, DEFAULT_APPEARANCE.density),
    motion: pickValid(MOTION_MODES, src.motion, DEFAULT_APPEARANCE.motion),
    transparency: pickValid(TRANSPARENCY_MODES, src.transparency, DEFAULT_APPEARANCE.transparency),
    sidebarOpen: typeof src.sidebarOpen === "boolean" ? src.sidebarOpen : DEFAULT_APPEARANCE.sidebarOpen
  };
}

export function normalizeNotificationPrefs(raw: unknown): NotificationPrefs {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    toastsEnabled: typeof src.toastsEnabled === "boolean" ? src.toastsEnabled : DEFAULT_NOTIFICATION_PREFS.toastsEnabled,
    position: pickValid(TOAST_POSITIONS, src.position, DEFAULT_NOTIFICATION_PREFS.position),
    duration: pickValid(TOAST_DURATIONS, src.duration, DEFAULT_NOTIFICATION_PREFS.duration),
    suppressInWriteMode:
      typeof src.suppressInWriteMode === "boolean"
        ? src.suppressInWriteMode
        : DEFAULT_NOTIFICATION_PREFS.suppressInWriteMode,
    soundEnabled: typeof src.soundEnabled === "boolean" ? src.soundEnabled : DEFAULT_NOTIFICATION_PREFS.soundEnabled
  };
}

export function resolveColorScheme(colorScheme: ColorScheme, systemPrefersDark: boolean): ResolvedColorScheme {
  if (colorScheme === "dark") return "dark";
  if (colorScheme === "light") return "light";
  return systemPrefersDark ? "dark" : "light";
}

export function getMetaColorScheme(colorScheme: ColorScheme): "light" | "dark" | "light dark" {
  if (colorScheme === "light" || colorScheme === "dark") return colorScheme;
  return "light dark";
}

export function getNextColorSchemeToggle(colorScheme: ColorScheme, systemPrefersDark: boolean): ColorScheme {
  const rendered = resolveColorScheme(colorScheme, systemPrefersDark);
  const target: ResolvedColorScheme = rendered === "dark" ? "light" : "dark";
  const systemTarget: ResolvedColorScheme = systemPrefersDark ? "dark" : "light";
  return target === systemTarget ? "system" : target;
}

export function getThemeBgColor(palette: PaletteId, resolvedScheme: ResolvedColorScheme): string {
  const p = PALETTE_META_COLORS[palette] || PALETTE_META_COLORS.paper;
  return resolvedScheme === "dark" ? p.dark : p.light;
}

export function formatRelativeTime(ts: number, now = Date.now()): string {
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

export function getToastDurationMs(level: ToastLevel, durationPref: ToastDuration): number {
  if (level === "error" || durationPref === "persistent") return 0;
  if (durationPref === "short") return level === "warning" ? 4200 : 2800;
  return level === "warning" ? 6500 : 4500;
}

function isSlashOnlyLine(line: string): boolean {
  return /^\s*(?:(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+))?\/[a-z0-9_-]*\s*$/i.test(line || "");
}

function isTableSeparatorLine(line: string): boolean {
  const t = (line || "").trim();
  return t.includes("|") && /^\|?[\s:|-]+\|?$/.test(t) && /-/.test(t);
}

function stripMarkdownForCounting(text: string): string {
  const lines = (text || "").split("\n");
  let inFence = false;
  let inMermaid = false;
  const out: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) {
      if (!inFence) {
        inFence = true;
        inMermaid = /^```\s*mermaid\b/i.test(trimmed);
      } else {
        inFence = false;
        inMermaid = false;
      }
      continue;
    }
    if (inMermaid) continue;
    if (isSlashOnlyLine(trimmed) || isTableSeparatorLine(trimmed)) continue;
    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) continue;

    let line = rawLine;
    if (!inFence) {
      line = line
        .replace(/^\s*#{1,6}\s+/, "")
        .replace(/^\s*>\s?/, "")
        .replace(/^\s*[-*+]\s+\[[ xX]\]\s*/, "")
        .replace(/^\s*[-*+]\s+/, "")
        .replace(/^\s*\d+[.)]\s+/, "")
        .replace(/\|/g, " ");
    }
    const cleaned = line.replace(/[*_`~=]/g, "").trim();
    if (cleaned) out.push(cleaned);
  }
  return out.join(" ");
}

export interface NoteStats {
  words: number;
  chars: number;
  lines: number;
  readingMinutes: number;
  label: string;
}

export function computeNoteStats(body: string): NoteStats {
  const text = body || "";
  if (!text.trim()) {
    return { words: 0, chars: 0, lines: 0, readingMinutes: 0, label: "0 words" };
  }
  const prose = stripMarkdownForCounting(text);
  const wordMatches = prose.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
  const wordCount = wordMatches ? wordMatches.length : 0;
  const readingMinutes = wordCount > 0 ? Math.max(1, Math.ceil(wordCount / 220)) : 0;
  return {
    words: wordCount,
    chars: text.length,
    lines: text.split("\n").length,
    readingMinutes,
    label:
      wordCount > 0
        ? `${wordCount} word${wordCount === 1 ? "" : "s"} · ${readingMinutes} min read`
        : "0 words"
  };
}

export function deriveSnippet(body: string, maxLen = 78): string {
  const rawLines = (body || "").split("\n").map(l => l.trim()).filter(Boolean);
  if (!rawLines.length) return "Empty body";

  const meaningful: string[] = [];
  let inFence = false;
  for (const line of rawLines) {
    if (/^```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (isSlashOnlyLine(line) || isTableSeparatorLine(line) || /^---+$/.test(line)) continue;
    let cleaned = line
      .replace(/^#{1,6}\s+/, "")
      .replace(/^>\s*/, "")
      .replace(/^[-*+]\s+\[[ xX]\]\s+/, "")
      .replace(/^[-*+]\s+/, "")
      .replace(/^\d+[.)]\s+/, "");
    if (cleaned.includes("|")) {
      cleaned = cleaned.split("|").map(c => c.trim()).filter(Boolean).join(" · ");
    }
    cleaned = cleaned.replace(/[*_`~=]+/g, "").trim();
    if (cleaned) meaningful.push(cleaned);
  }

  if (meaningful.length <= 1) return "Empty body";
  const rest = meaningful[1];
  return rest.length > maxLen ? `${rest.slice(0, maxLen - 1)}…` : rest;
}
