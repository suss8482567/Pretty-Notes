import type { ProviderConfig } from "../storage/keys.ts";

const OLLAMA_DEFAULT_BASE_URL = "http://localhost:11434/v1";
const EMBEDDING_MODEL_PATTERN =
  /(^|[-_:/])(embed|embedding|bge|e5|nomic-embed|mxbai-embed|all-minilm)([-_:/]|$)/i;
const INVISIBLE_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const UNICODE_SPACE_RE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
const NON_LATIN1_RE = /[^\x00-\xFF]/;

export function hasNonLatin1(value: unknown): boolean {
  return NON_LATIN1_RE.test(String(value ?? ""));
}

export function sanitizeApiKey(rawKey: unknown): string {
  let key = String(rawKey ?? "")
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(UNICODE_SPACE_RE, " ")
    .trim();

  if (key.length >= 2) {
    const first = key[0];
    const last = key[key.length - 1];
    const quotePairs: ReadonlyArray<[string, string]> = [
      ['"', '"'],
      ["'", "'"],
      ["\u201C", "\u201D"],
      ["\u2018", "\u2019"]
    ];
    if (quotePairs.some(([open, close]) => first === open && last === close)) {
      key = key.slice(1, -1).trim();
    }
  }

  return key.replace(/^bearer\s+/i, "").trim();
}

export function toLatin1HeaderValue(value: unknown, fallback = ""): string {
  const cleaned = String(value ?? "")
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(UNICODE_SPACE_RE, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "")
    .trim();
  return cleaned || fallback;
}

export function isOllamaProvider(provider: Partial<ProviderConfig> | null | undefined): boolean {
  if (!provider) return false;
  if (provider.isOllama) return true;
  const raw = String(provider.baseUrl || "").trim().toLowerCase();
  return raw.includes(":11434") || raw.includes("ollama");
}

export function normalizeProviderBaseUrl(
  rawUrl: string,
  { isOllama = false }: { isOllama?: boolean } = {}
): string {
  let url = String(rawUrl || "").trim();
  if (!url) return isOllama ? OLLAMA_DEFAULT_BASE_URL : "";

  if (!/^https?:\/\//i.test(url)) {
    const looksLocal = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])([:/]|$)/i.test(url);
    if (looksLocal) url = `http://${url}`;
  }

  url = url.replace(/\/+$/, "");
  url = url.replace(/\/(chat\/completions|completions|models|api\/chat|api\/tags)$/i, "");
  url = url.replace(/\/+$/, "");

  if (isOllama && url) {
    try {
      const parsed = new URL(url);
      if (!parsed.pathname || parsed.pathname === "/") {
        parsed.pathname = "/v1";
        url = parsed.toString().replace(/\/+$/, "");
      }
    } catch {
      if (!/\/v1$/i.test(url) && /^https?:\/\/[^/]+$/i.test(url)) {
        url = `${url}/v1`;
      }
    }
  }

  return url;
}

export function isLocalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "::1" ||
        parsed.hostname === "[::1]")
    );
  } catch {
    return false;
  }
}

export function isCrossProtocolLocalhost(baseUrl: string, pageOrigin = ""): boolean {
  if (!pageOrigin || !/^https:/i.test(pageOrigin)) return false;
  return isLocalHttpUrl(baseUrl);
}

export function shouldRetryWithoutReasoningEffort(status: number, responseText = ""): boolean {
  if (status !== 400 && status !== 422) return false;
  const lower = String(responseText || "").toLowerCase();
  return (
    lower.includes("reasoning_effort") ||
    lower.includes("reasoning") ||
    lower.includes("unknown field") ||
    lower.includes("unrecognized") ||
    lower.includes("unexpected") ||
    lower.includes("invalid option") ||
    lower.includes("does not support think")
  );
}

export function pickDefaultFetchedModel(
  ids: readonly string[],
  currentModel = ""
): { model: string; switched: boolean } {
  const list = Array.isArray(ids) ? ids.filter(Boolean) : [];
  if (!list.length) return { model: currentModel, switched: false };
  const trimmed = String(currentModel || "").trim();
  if (trimmed && list.includes(trimmed)) {
    return { model: trimmed, switched: false };
  }
  const chatCandidate = list.find(id => !EMBEDDING_MODEL_PATTERN.test(id)) || list[0];
  return { model: chatCandidate, switched: chatCandidate !== trimmed };
}

export function getAllowedOriginValue(pageOrigin = ""): string {
  const raw = String(pageOrigin || "").trim();
  if (!raw || raw === "null") return "*";
  return raw;
}

export function buildOllamaSetupCommands(pageOrigin = "") {
  const origin = getAllowedOriginValue(pageOrigin);
  return {
    origin,
    macos: `launchctl setenv OLLAMA_ORIGINS "${origin}"\n# Restart the Ollama app, or run:\nOLLAMA_ORIGINS="${origin}" ollama serve`,
    linux: `sudo systemctl edit ollama.service\n# Add under [Service]:\nEnvironment="OLLAMA_ORIGINS=${origin}"\n# Then reload and restart:\nsudo systemctl daemon-reload && sudo systemctl restart ollama`,
    windows: `[System.Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "${origin}", "User")\n# Restart Ollama, or run in PowerShell:\n$env:OLLAMA_ORIGINS="${origin}"\nollama serve`,
    pullModel: "ollama pull qwen3:4b"
  };
}

export function buildProviderHeaders(
  provider: Partial<ProviderConfig> | null | undefined,
  {
    isOllama = false,
    baseUrl = "",
    includeContentType = true,
    origin = "",
    appTitle = "Workspace"
  }: {
    isOllama?: boolean;
    baseUrl?: string;
    includeContentType?: boolean;
    origin?: string;
    appTitle?: string;
  } = {}
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeContentType) headers["Content-Type"] = "application/json";

  const cleanedKey = sanitizeApiKey(provider?.apiKey);
  if (cleanedKey) {
    if (hasNonLatin1(cleanedKey)) {
      if (!(isOllama && isLocalHttpUrl(baseUrl || provider?.baseUrl || ""))) {
        throw new Error(
          `Your ${provider?.name || "AI provider"} API key contains hidden or non-ASCII characters (such as curly quotes or pasted symbols). Re-type the key or click Show to inspect it.`
        );
      }
    } else {
      headers.Authorization = `Bearer ${cleanedKey}`;
    }
  }

  const effectiveUrl = String(baseUrl || provider?.baseUrl || "");
  if (effectiveUrl.includes("openrouter.ai")) {
    const safeOrigin = origin && origin !== "null" ? origin : "https://pretty-notes.local";
    headers["HTTP-Referer"] = toLatin1HeaderValue(safeOrigin, "https://pretty-notes.local");
    headers["X-Title"] = toLatin1HeaderValue(appTitle, "Workspace");
  }

  return headers;
}

export function diagnoseOllamaError(
  err: unknown,
  baseUrl = "",
  pageOrigin = "",
  { isEmbedded = false }: { isEmbedded?: boolean } = {}
): string {
  const raw = String((err as { message?: string })?.message || err || "").trim();
  const lower = raw.toLowerCase();
  const origin = getAllowedOriginValue(pageOrigin);

  if (lower.includes("non iso-8859-1")) {
    return "Your API key contains a hidden or non-ASCII character (for example curly quotes or pasted bullets). For local Ollama, clear the API key field and leave it blank.";
  }
  if (lower.includes("404")) {
    return `Endpoint not found (404). Make sure Base URL ends with /v1 (e.g. ${OLLAMA_DEFAULT_BASE_URL}).`;
  }
  if (lower.includes("403")) {
    return `Ollama blocked this origin (403). Restart Ollama with OLLAMA_ORIGINS="${origin}" (or "*").`;
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror") || lower.includes("load failed")) {
    if (isCrossProtocolLocalhost(baseUrl, pageOrigin)) {
      const iframeHint = isEmbedded
        ? " Open this app in its own browser tab (outside the preview iframe) so the browser can prompt for Local Network Access."
        : "";
      return `Could not reach local Ollama from this HTTPS page.${iframeHint} Confirm http://127.0.0.1:11434/v1/models opens directly, restart Ollama with OLLAMA_ORIGINS="${origin}", allow Local Network Access if prompted (or try http://127.0.0.1:11434/v1 instead of localhost). Safari/Firefox may block http://localhost from HTTPS.`;
    }
    return `Could not reach Ollama. Confirm "ollama serve" is running, http://127.0.0.1:11434/v1/models loads, and OLLAMA_ORIGINS="${origin}" (or "*") is set.`;
  }
  return `Failed: ${raw || "Unknown error"}`;
}
