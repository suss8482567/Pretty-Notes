import { CLASSIFIER_ID, CLASSIFIER_LABEL, WEBGPU_MODELS } from "./constants.ts";
import type { LayaConfig, LayaDevice, LayaDtype, WebGpuModelKey } from "../storage/keys.ts";

export const LAYA_PRESET_MODELS = [
  {
    id: CLASSIFIER_ID,
    label: "Laya Multilingual ONNX",
    note: "Default multilingual decision & routing model (~322M mmBERT-base)"
  }
] as const;

export const LAYA_DEVICE_OPTIONS: readonly { value: LayaDevice; label: string; desc: string }[] = [
  { value: "auto", label: "Auto (WebGPU → WASM)", desc: "Uses GPU when supported and falls back to CPU WASM." },
  { value: "webgpu", label: "WebGPU", desc: "Prefers WebGPU acceleration for faster routing." },
  { value: "wasm", label: "WASM (CPU)", desc: "Runs on CPU without using GPU memory." }
];

export const LAYA_DTYPE_OPTIONS: readonly { value: LayaDtype; label: string; desc: string }[] = [
  { value: "auto", label: "Auto (fp16 → fp32)", desc: "Picks fp16 when shader-f16 is supported, else fp32." },
  { value: "fp16", label: "fp16", desc: "Half precision — smaller download and faster on compatible GPUs." },
  { value: "fp32", label: "fp32", desc: "Full precision — broadest browser and hardware compatibility." },
  { value: "q8", label: "q8", desc: "8-bit quantized (only if the selected repo provides q8 weights)." }
];

export const LAYA_SAMPLE_MIN = 400;
export const LAYA_SAMPLE_MAX = 4000;

export const DEFAULT_LAYA_CONFIG: LayaConfig = {
  modelId: CLASSIFIER_ID,
  device: "auto",
  dtype: "auto",
  sampleChars: 1800,
  simpleModel: "qwen08b",
  complexModel: "qwen2b",
  proseModel: "lfm3"
};

const VALID_DEVICES = new Set<string>(LAYA_DEVICE_OPTIONS.map(o => o.value));
const VALID_DTYPES = new Set<string>(LAYA_DTYPE_OPTIONS.map(o => o.value));

function normalizeWebGpuKey(value: unknown, fallback: WebGpuModelKey): WebGpuModelKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(WEBGPU_MODELS, value)
    ? (value as WebGpuModelKey)
    : fallback;
}

export function normalizeLayaConfig(raw: unknown): LayaConfig {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const modelId =
    typeof src.modelId === "string" && src.modelId.trim()
      ? src.modelId.trim().slice(0, 200)
      : DEFAULT_LAYA_CONFIG.modelId;
  const device: LayaDevice =
    typeof src.device === "string" && VALID_DEVICES.has(src.device)
      ? (src.device as LayaDevice)
      : DEFAULT_LAYA_CONFIG.device;
  const dtype: LayaDtype =
    typeof src.dtype === "string" && VALID_DTYPES.has(src.dtype)
      ? (src.dtype as LayaDtype)
      : DEFAULT_LAYA_CONFIG.dtype;
  const parsedSample = Number(src.sampleChars);
  const sampleChars = Number.isFinite(parsedSample)
    ? Math.min(LAYA_SAMPLE_MAX, Math.max(LAYA_SAMPLE_MIN, Math.round(parsedSample)))
    : DEFAULT_LAYA_CONFIG.sampleChars;

  return {
    modelId,
    device,
    dtype,
    sampleChars,
    simpleModel: normalizeWebGpuKey(src.simpleModel, DEFAULT_LAYA_CONFIG.simpleModel),
    complexModel: normalizeWebGpuKey(src.complexModel, DEFAULT_LAYA_CONFIG.complexModel),
    proseModel: normalizeWebGpuKey(src.proseModel, DEFAULT_LAYA_CONFIG.proseModel)
  };
}

export function isCustomLayaModel(config: Partial<LayaConfig> | null | undefined): boolean {
  return normalizeLayaConfig(config).modelId !== CLASSIFIER_ID;
}

export function getLayaDisplayLabel(config: Partial<LayaConfig> | null | undefined): string {
  const normalized = normalizeLayaConfig(config);
  if (normalized.modelId === CLASSIFIER_ID) return CLASSIFIER_LABEL;
  const tail = normalized.modelId.split("/").pop() || normalized.modelId;
  return `Laya (${tail})`;
}

export function getLayaSignature(config: Partial<LayaConfig> | null | undefined): string {
  const c = normalizeLayaConfig(config);
  return `${c.modelId}|${c.device}|${c.dtype}`;
}

export interface LayaLoadCandidate {
  device: "webgpu" | "wasm";
  dtype: "fp16" | "fp32" | "q8";
}

export function buildLayaLoadCandidates({
  device = "auto",
  dtype = "auto",
  hasGpu = false,
  hasF16 = false
}: {
  device?: LayaDevice;
  dtype?: LayaDtype;
  hasGpu?: boolean;
  hasF16?: boolean;
} = {}): LayaLoadCandidate[] {
  const dtypeOrder: Array<"fp16" | "fp32" | "q8"> = (() => {
    if (dtype === "fp16") return ["fp16", "fp32"];
    if (dtype === "fp32") return ["fp32"];
    if (dtype === "q8") return ["q8", "fp32"];
    return hasF16 ? ["fp16", "fp32"] : ["fp32"];
  })();

  const candidates: LayaLoadCandidate[] = [];
  const pushUnique = (dev: "webgpu" | "wasm", dt: "fp16" | "fp32" | "q8") => {
    if (!candidates.some(c => c.device === dev && c.dtype === dt)) {
      candidates.push({ device: dev, dtype: dt });
    }
  };

  if (device === "wasm") {
    for (const dt of dtypeOrder) {
      if (dt !== "fp16") pushUnique("wasm", dt);
    }
    pushUnique("wasm", "fp32");
    return candidates;
  }

  if (hasGpu) {
    for (const dt of dtypeOrder) {
      pushUnique("webgpu", dt);
    }
  }
  pushUnique("wasm", dtype === "q8" ? "q8" : "fp32");
  if (dtype === "q8") pushUnique("wasm", "fp32");
  return candidates;
}
