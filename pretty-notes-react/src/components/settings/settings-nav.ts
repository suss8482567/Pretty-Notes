import type { IconName } from "../icons.tsx";

export type SettingsSectionId =
  | "sec-appearance"
  | "sec-ai-backend"
  | "sec-providers"
  | "sec-notifications"
  | "sec-storage"
  | "sec-backup";

export interface SettingsSectionMeta {
  id: SettingsSectionId;
  label: string;
  icon: IconName;
  summary: string;
}

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = [
  {
    id: "sec-appearance",
    label: "Appearance",
    icon: "sliders",
    summary: "Theme, typography, prose width, and density"
  },
  {
    id: "sec-ai-backend",
    label: "AI backend",
    icon: "cpu",
    summary: "Default model, Laya router, and WebGPU check"
  },
  {
    id: "sec-providers",
    label: "Providers",
    icon: "sparkles",
    summary: "OpenRouter, Groq, Ollama, and llama.cpp"
  },
  {
    id: "sec-notifications",
    label: "Notifications",
    icon: "bell",
    summary: "Toast alerts, sound, and activity log"
  },
  {
    id: "sec-storage",
    label: "Storage and models",
    icon: "database",
    summary: "Model caches, browser keys, and clear data"
  },
  {
    id: "sec-backup",
    label: "Backup and restore",
    icon: "download",
    summary: "Export and import notes as JSON"
  }
];

const SECTION_SET = new Set<string>(SETTINGS_SECTIONS.map(s => s.id));

export function isSettingsSectionId(val: unknown): val is SettingsSectionId {
  return typeof val === "string" && SECTION_SET.has(val);
}

export function resolveSettingsHashRoute(hash: string): {
  open: boolean;
  section: SettingsSectionId;
} {
  const clean = (hash || "").replace(/^#/, "").trim();
  if (isSettingsSectionId(clean)) {
    return { open: true, section: clean };
  }
  if (clean === "settings") {
    return { open: true, section: "sec-appearance" };
  }
  if (clean === "sec-backend" || clean === "sec-ai") {
    return { open: true, section: clean === "sec-ai" ? "sec-providers" : "sec-ai-backend" };
  }
  return { open: false, section: "sec-appearance" };
}
