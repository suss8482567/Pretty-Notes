/**
 * Canonical pn_* localStorage keys and shared persistence types.
 * Reuses the exact vanilla Pretty notes keys and schemas for interoperability.
 */

export const GLOBAL_KEYS = {
  appearance: "pn_appearance",
  providers: "pn_providers",
  backend: "pn_backend",
  layaConfig: "pn_laya_config",
  notifPrefs: "pn_notif_prefs",
  notifHistory: "pn_notif_history",
  downloadedModels: "pn_downloaded_models",
  webgpuLastError: "pn_webgpu_last_error"
} as const;

export const NOTE_KEYS = {
  notes: "pn_notes",
  activeId: "pn_active_id",
  customTemplates: "pn_custom_templates",
  testTextNewNote: "pn_test_text_new_note",
  recentSlash: "pn_recent_slash",
  mobileFontSize: "pn_mobile_font_size",
  legacyDraft: "note"
} as const;

export type ColorScheme = "system" | "light" | "dark";
export type ResolvedColorScheme = "light" | "dark";
export type PaletteId = "paper" | "slate" | "contrast";
export type EditorFont = "mono" | "sans" | "serif";
export type PreviewFont = "sans" | "serif";
export type FontSize = 14 | 15 | 17 | 19;
export type Measure = "65ch" | "72ch" | "full";
export type Density = "compact" | "balanced" | "spacious";
export type MotionMode = "system" | "reduced";
export type TransparencyMode = "system" | "solid";
export type ToastPosition = "bottom-right" | "top-right";
export type ToastDuration = "short" | "standard" | "persistent";
export type ToastLevel = "info" | "success" | "warning" | "error";

export interface AppearanceState {
  colorScheme: ColorScheme;
  palette: PaletteId;
  editorFont: EditorFont;
  previewFont: PreviewFont;
  fontSize: FontSize;
  measure: Measure;
  density: Density;
  motion: MotionMode;
  transparency: TransparencyMode;
  sidebarOpen: boolean;
}

export interface NotificationPrefs {
  toastsEnabled: boolean;
  position: ToastPosition;
  duration: ToastDuration;
  suppressInWriteMode: boolean;
  soundEnabled: boolean;
}

export interface NotificationRecord {
  id: string;
  level: ToastLevel;
  title: string;
  message: string;
  details?: string;
  source?: string;
  ts: number;
  read?: boolean;
}

export interface NoteLayoutMeta {
  id: string;
  assignments?: Record<string, string>;
  headerLabels?: Record<string, string>;
}

export interface NoteRecord {
  id: string;
  title?: string;
  body: string;
  updatedAt: number;
  layout?: NoteLayoutMeta;
}

export interface CustomTemplate {
  id: string;
  name: string;
  desc?: string;
  body: string;
}

export interface ProviderConfig {
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  needsKey?: boolean;
  isOllama?: boolean;
}

export type ProvidersMap = Record<string, ProviderConfig>;

export type WebGpuModelKey = "qwen2b" | "qwen08b" | "lfm3";
export type LayaDevice = "auto" | "webgpu" | "wasm";
export type LayaDtype = "auto" | "fp16" | "fp32" | "q8";

export interface LayaConfig {
  modelId: string;
  device: LayaDevice;
  dtype: LayaDtype;
  sampleChars: number;
  simpleModel: WebGpuModelKey;
  complexModel: WebGpuModelKey;
  proseModel: WebGpuModelKey;
}

export interface DownloadedModelRecord {
  id: string;
  key: string;
  label: string;
  kind: "webgpu" | "classifier" | string;
  dtype: string;
  totalBytes: number;
  fileCount: number;
  downloadedAt: number;
  lastUsedAt: number;
}

export interface WebGpuAttempt {
  device: string;
  dtype: string;
  error: string;
}

export interface WebGpuAdapterInfo {
  vendor: string;
  architecture: string;
  device: string;
  description: string;
  isFallbackAdapter: boolean;
}

export interface WebGpuLimitsSnapshot {
  maxBufferSize: number | null;
  maxStorageBufferBindingSize: number | null;
  maxComputeInvocationsPerWorkgroup: number | null;
}

export interface WebGpuAdapterSnapshot {
  ok: boolean;
  error: string;
  info?: WebGpuAdapterInfo | null;
  features?: {
    shaderF16: boolean;
    featureCount: number;
    shaderF16Usable?: boolean;
    shaderF16Error?: string;
  };
  limits?: WebGpuLimitsSnapshot | null;
}

export interface WebGpuProbeSnapshot {
  ts: string;
  secureContext: boolean;
  origin: string;
  protocol: string;
  isEmbedded: boolean;
  userAgent: string;
  hasNavigatorGpu: boolean;
  defaultAdapter: WebGpuAdapterSnapshot | null;
  fallbackAdapter: WebGpuAdapterSnapshot | null;
  deviceCheck: { ok: boolean; error: string } | null;
  status: "ok" | "unavailable" | "error" | "unknown";
  summary: string;
  hints: string[];
}

export interface WebGpuFailureRecord {
  ts: string;
  stage: string;
  errorName: string;
  errorMessage: string;
  errorStack: string;
  attempts?: WebGpuAttempt[];
  probeError?: string;
  probe: WebGpuProbeSnapshot | null;
}

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem?(key: string, value: string): void;
  removeItem?(key: string): void;
}
