import {
  buildProviderHeaders,
  diagnoseOllamaError,
  isOllamaProvider,
  normalizeProviderBaseUrl,
  sanitizeApiKey,
  shouldRetryWithoutReasoningEffort
} from "./ollama-config.ts";
import { readOpenAiSseStream, shouldFallbackFromStream } from "./streaming.ts";
import type { StreamTokenCallback } from "./streaming.ts";
import type { ProviderConfig } from "../storage/keys.ts";

export function checkAborted(signal?: AbortSignal | null): void {
  if (signal?.aborted) throw new DOMException("Cancelled.", "AbortError");
}

export function raceWithAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal | null,
  onAbort?: (() => void) | null
): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    try { onAbort?.(); } catch { /* ignore */ }
    return Promise.reject(new DOMException("Cancelled.", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const handleAbort = () => {
      if (settled) return;
      settled = true;
      try { onAbort?.(); } catch { /* ignore */ }
      reject(new DOMException("Cancelled.", "AbortError"));
    };
    signal.addEventListener("abort", handleAbort, { once: true });
    Promise.resolve(promise).then(
      val => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", handleAbort);
        resolve(val);
      },
      err => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", handleAbort);
        reject(err);
      }
    );
  });
}

export async function callOpenAICompat(
  p: ProviderConfig,
  system: string,
  user: string,
  maxTokens: number,
  signal?: AbortSignal | null,
  appTitle = "Workspace",
  onToken: StreamTokenCallback | null = null
): Promise<string> {
  checkAborted(signal);
  const cleanedKey = sanitizeApiKey(p.apiKey);
  if (p.needsKey && !cleanedKey) throw new Error(`Add your ${p.name} API key in Settings.`);
  if (!p.model?.trim()) throw new Error(`Set a model ID for ${p.name} in Settings.`);

  const isOllama = isOllamaProvider(p);
  const baseUrl = normalizeProviderBaseUrl(p.baseUrl, { isOllama });
  if (!baseUrl) throw new Error(`Set a Base URL for ${p.name} in Settings.`);

  const headers = buildProviderHeaders(
    { ...p, apiKey: cleanedKey },
    { isOllama, baseUrl, includeContentType: true, origin: globalThis.location?.origin || "", appTitle }
  );

  const wantsStream = typeof onToken === "function";
  const endpoint = `${baseUrl}/chat/completions`;
  const payload: Record<string, unknown> = {
    model: p.model.trim(),
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    temperature: 0.1,
    max_tokens: maxTokens,
    ...(wantsStream ? { stream: true } : {}),
    ...(isOllama ? { reasoning_effort: "none" } : {})
  };

  let res!: Response;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      res = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(payload), signal });
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") throw err;
      if (isOllama) {
        let isEmbedded = false;
        try { isEmbedded = globalThis.window?.self !== globalThis.window?.top; } catch { isEmbedded = true; }
        throw new Error(diagnoseOllamaError(err, baseUrl, globalThis.location?.origin || "", { isEmbedded }));
      }
      throw err;
    }
    checkAborted(signal);
    if (res.ok) break;
    const txt = await res.text().catch(() => "");
    if (isOllama && "reasoning_effort" in payload && shouldRetryWithoutReasoningEffort(res.status, txt)) {
      delete payload.reasoning_effort;
      continue;
    }
    if (wantsStream && "stream" in payload && shouldFallbackFromStream(res.status, txt)) {
      delete payload.stream;
      continue;
    }
    if (isOllama && (res.status === 403 || res.status === 404)) {
      throw new Error(diagnoseOllamaError(`HTTP ${res.status}`, baseUrl, globalThis.location?.origin || ""));
    }
    throw new Error(`${p.name} HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ""}`);
  }

  const contentType = String(res.headers?.get?.("content-type") || "").toLowerCase();
  if (wantsStream && res.body?.getReader && contentType.includes("text/event-stream")) {
    const streamed = await readOpenAiSseStream(res, { onToken, signal });
    checkAborted(signal);
    return streamed;
  }

  const data = (await raceWithAbort(res.json(), signal)) as {
    error?: string | { message?: string };
    choices?: Array<{ message?: { content?: string } }>;
  };
  checkAborted(signal);
  if (data.error) throw new Error(typeof data.error === "string" ? data.error : data.error.message || JSON.stringify(data.error));
  const clean = (data.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?(<\/think>|$)/g, "");
  if (wantsStream && clean) onToken(clean, clean);
  return clean;
}
