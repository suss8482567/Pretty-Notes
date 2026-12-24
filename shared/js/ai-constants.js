export const TF = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";
export const MARKED_CDN = "https://cdn.jsdelivr.net/npm/marked@18/lib/marked.esm.js";
export const PURIFY_CDN = "https://cdn.jsdelivr.net/npm/dompurify@3/dist/purify.es.mjs";
export const MERMAID_CDN = "https://cdn.jsdelivr.net/npm/mermaid@12/dist/mermaid.esm.min.mjs";

export const WEBGPU_MODELS = {
  qwen2b:  { id: "onnx-community/Qwen3.5-2B-ONNX-OPT", qwen: true, label: "Qwen3.5 2B" },
  qwen08b: { id: "onnx-community/Qwen3.5-0.8B-ONNX-OPT", qwen: true, label: "Qwen3.5 0.8B" },
  lfm3:    { id: "daveycodez/LFM3-1.7B-Web-ONNX", label: "LFM3 1.7B" }
};

export const WEBGPU_BACKEND_OPTIONS = [
  { value: "auto", label: "Auto (WebGPU Router)" },
  { value: "qwen2b", label: "Qwen3.5 2B (WebGPU)" },
  { value: "qwen08b", label: "Qwen3.5 0.8B (WebGPU)" },
  { value: "lfm3", label: "LFM3 1.7B (WebGPU)" }
];

export const CLASSIFIER_ID = "onnx-community/laya-multilingual-ONNX";
export const CLASSIFIER_LABEL = "Laya Multilingual Router";

export const LFM3_SUPPORTED_LANGUAGES = [
  "English",
  "Arabic",
  "Chinese",
  "French",
  "German",
  "Italian",
  "Japanese",
  "Korean",
  "Portuguese",
  "Spanish",
  "Vietnamese",
  "Thai",
  "Indonesian",
  "Hindi",
  "Russian",
  "Polish"
];
export const LFM3_OTHER_LANGUAGE_OPTION = "Other";

export const DEFAULT_PROVIDERS = {
  groq:       { name: "Groq (Cloud)",       baseUrl: "https://api.groq.com/openai/v1",       apiKey: "", model: "llama-3.3-70b-versatile", needsKey: true },
  openrouter: { name: "OpenRouter (Cloud)", baseUrl: "https://openrouter.ai/api/v1",         apiKey: "", model: "meta-llama/llama-3.3-70b-instruct", needsKey: true },
  ollama:     { name: "Ollama (Local)",     baseUrl: "http://localhost:11434/v1",            apiKey: "", model: "qwen3:4b", isOllama: true },
  llamacpp:   { name: "llama.cpp (Local)",  baseUrl: "http://localhost:8080/v1",             apiKey: "", model: "default" }
};
