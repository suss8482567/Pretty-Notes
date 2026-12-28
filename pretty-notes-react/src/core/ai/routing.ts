import {
  LFM3_OTHER_LANGUAGE_OPTION,
  LFM3_SUPPORTED_LANGUAGES,
  WEBGPU_MODELS
} from "./constants.ts";
import type { LayaClassifyResult, LayaQuestion } from "./laya-router.ts";
import { isWebGpuError } from "./webgpu-diagnostics.ts";
import type { LayaConfig, ProvidersMap, WebGpuModelKey } from "../storage/keys.ts";

export function buildAutoRoutingQuestions(): {
  langOptions: string[];
  taskLabels: string[];
  questions: LayaQuestion[];
} {
  const langOptions = [...LFM3_SUPPORTED_LANGUAGES, LFM3_OTHER_LANGUAGE_OPTION];
  const taskLabels = [
    "code, technical syntax, or structured tabular data",
    "multi-paragraph prose, detailed notes, or mixed topics",
    "a brief list, short reminder, or quick memo"
  ];
  return {
    langOptions,
    taskLabels,
    questions: [
      {
        type: "choice",
        instructions: "Respond: what language is this?",
        options: langOptions,
        descriptions: {
          [LFM3_OTHER_LANGUAGE_OPTION]: "another language not listed"
        }
      },
      {
        type: "noul",
        instructions: "Is this document tricky?",
        descriptions: {
          true: "yes, it contains code, tables, technical syntax, dense multi-paragraph prose, mixed topics, or messy unformatted text that needs careful structuring",
          false: "no, it is a short, simple note, brief list, reminder, or quick memo"
        }
      },
      {
        type: "choice",
        instructions: "What kind of note is this?",
        options: taskLabels
      }
    ]
  };
}

export function pickAutoModel({
  text,
  langRes,
  trickyRes,
  taskRes,
  taskLabels,
  routingConfig = null
}: {
  text: string;
  langRes?: Pick<LayaClassifyResult, "labels"> | null;
  trickyRes?: Pick<LayaClassifyResult, "labels"> | null;
  taskRes?: Pick<LayaClassifyResult, "labels"> | null;
  taskLabels: readonly string[];
  routingConfig?: Partial<LayaConfig> | null;
}): {
  key: WebGpuModelKey;
  detectedLanguage: string;
  supportsLFM3: boolean;
  isTricky: boolean;
} {
  const detectedLanguage = langRes?.labels?.[0] || LFM3_OTHER_LANGUAGE_OPTION;
  const supportsLFM3 = detectedLanguage !== LFM3_OTHER_LANGUAGE_OPTION;
  const isTricky = trickyRes ? trickyRes.labels?.[0] === "true" : true;
  const top = taskRes?.labels?.[0];
  const hasCodeOrTable = /```|\|.+\|/.test(text);

  const simpleKey: WebGpuModelKey =
    routingConfig?.simpleModel && WEBGPU_MODELS[routingConfig.simpleModel]
      ? routingConfig.simpleModel
      : "qwen08b";
  const complexKey: WebGpuModelKey =
    routingConfig?.complexModel && WEBGPU_MODELS[routingConfig.complexModel]
      ? routingConfig.complexModel
      : "qwen2b";
  const proseKey: WebGpuModelKey =
    routingConfig?.proseModel && WEBGPU_MODELS[routingConfig.proseModel]
      ? routingConfig.proseModel
      : "lfm3";

  let key: WebGpuModelKey = simpleKey;
  if (isTricky) {
    if (top === taskLabels[0] || hasCodeOrTable) {
      key = complexKey;
    } else {
      key = supportsLFM3 ? proseKey : complexKey;
    }
  }
  return { key, detectedLanguage, supportsLFM3, isTricky };
}

export function formatAiError(err: unknown): string {
  const raw = String((err as { message?: string })?.message || err || "").trim();
  const lower = raw.toLowerCase();
  if (lower.includes("ollama")) return raw;
  if (isWebGpuError(raw)) {
    return "Local AI needs WebGPU, which isn't available in this browser. Connect a provider in Settings.";
  }
  if (lower.includes("429") || lower.includes("rate limit") || lower.includes("too many requests")) {
    return "AI model server is temporarily rate-limited. Wait a moment or connect a provider in Settings.";
  }
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("load failed") ||
    lower.includes("offline")
  ) {
    return "Couldn't reach the AI service. Check your connection or provider settings.";
  }
  if (lower.includes("api key") || lower.includes("401") || lower.includes("unauthorized")) {
    return "Your AI provider needs a valid API key in Settings.";
  }
  if (raw.includes("http://") || raw.includes("https://")) {
    return "AI request failed. Try again or check your provider in Settings.";
  }
  return raw || "AI request failed. Check Settings and try again.";
}

export function getBackendDisplayLabel(selectedBackend: string, providers: ProvidersMap = {}): string {
  if (!selectedBackend || selectedBackend === "auto") return "Auto (WebGPU Router)";
  if (selectedBackend in WEBGPU_MODELS) {
    return `${WEBGPU_MODELS[selectedBackend as WebGpuModelKey].label} (WebGPU)`;
  }
  if (selectedBackend.startsWith("ext:")) {
    const p = providers[selectedBackend.slice(4)];
    if (p) return `${p.name}: ${p.model || "unset"}`;
  }
  return "Auto (WebGPU Router)";
}
