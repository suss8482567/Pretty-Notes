import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildLayaLoadCandidates,
  DEFAULT_LAYA_CONFIG,
  getLayaDisplayLabel,
  isCustomLayaModel,
  normalizeLayaConfig
} from "../src/core/ai/laya-config.ts";
import {
  clampTemperature,
  deriveQuestionInstruction,
  resolveOptionTexts,
  softmax
} from "../src/core/ai/laya-router.ts";
import {
  buildProviderHeaders,
  diagnoseOllamaError,
  isCrossProtocolLocalhost,
  normalizeProviderBaseUrl,
  pickDefaultFetchedModel,
  sanitizeApiKey,
  shouldRetryWithoutReasoningEffort
} from "../src/core/ai/ollama-config.ts";
import {
  buildAutoRoutingQuestions,
  formatAiError,
  getBackendDisplayLabel,
  pickAutoModel
} from "../src/core/ai/routing.ts";
import {
  createThinkFilter,
  extractSseDataLines,
  parseOpenAiSseDelta,
  shouldFallbackFromStream
} from "../src/core/ai/streaming.ts";
import {
  buildWebGpuFailureRecord,
  deriveWebGpuDiagnosis,
  formatWebGpuReport,
  isShaderOrPipelineError,
  isWebGpuError
} from "../src/core/ai/webgpu-diagnostics.ts";

describe("laya config and router helpers", () => {
  it("normalizes config bounds and builds WebGPU→WASM candidates", () => {
    const cfg = normalizeLayaConfig({ sampleChars: 99999, device: "invalid", simpleModel: "bad" });
    assert.equal(cfg.sampleChars, 4000);
    assert.equal(cfg.device, "auto");
    assert.equal(cfg.simpleModel, DEFAULT_LAYA_CONFIG.simpleModel);
    assert.equal(isCustomLayaModel(DEFAULT_LAYA_CONFIG), false);
    assert.equal(getLayaDisplayLabel({ modelId: "org/my-router" }), "Laya (my-router)");

    const cands = buildLayaLoadCandidates({ device: "auto", dtype: "auto", hasGpu: true, hasF16: true });
    assert.deepEqual(cands, [
      { device: "webgpu", dtype: "fp16" },
      { device: "webgpu", dtype: "fp32" },
      { device: "wasm", dtype: "fp32" }
    ]);
  });

  it("computes stable softmax, temperature clamp, and option formatting", () => {
    const probs = softmax([1000, 1000]);
    assert.ok(Math.abs(probs[0] - 0.5) < 1e-6);
    assert.equal(clampTemperature(99), 5);
    assert.equal(clampTemperature(0.1), 0.5);
    assert.equal(deriveQuestionInstruction({ hypothesis_template: "This edit is {}." }), "Which description best fits this edit?");
    assert.deepEqual(resolveOptionTexts({ type: "score", instructions: "Rate", options: ["low", "high"] }), [
      "level 0: low",
      "level 1: high"
    ]);
  });
});

describe("ollama config and headers", () => {
  it("sanitizes keys, normalizes URLs, and builds safe headers", () => {
    assert.equal(sanitizeApiKey(' “Bearer sk-abc\u200B” '), "sk-abc");
    assert.equal(normalizeProviderBaseUrl("localhost:11434/chat/completions", { isOllama: true }), "http://localhost:11434/v1");
    assert.equal(isCrossProtocolLocalhost("http://localhost:11434/v1", "https://example.com"), true);
    assert.equal(shouldRetryWithoutReasoningEffort(400, "unknown field: reasoning_effort"), true);
    assert.deepEqual(pickDefaultFetchedModel(["nomic-embed-text", "qwen3:4b"], ""), {
      model: "qwen3:4b",
      switched: true
    });
    const headers = buildProviderHeaders(
      { name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", apiKey: "sk-123" },
      { origin: "https://app.local", appTitle: "Pretty notes" }
    );
    assert.equal(headers.Authorization, "Bearer sk-123");
    assert.equal(headers["HTTP-Referer"], "https://app.local");
    assert.match(diagnoseOllamaError(new Error("HTTP 403"), "http://localhost:11434/v1", "https://app.local"), /OLLAMA_ORIGINS/);
  });
});

describe("streaming and think filter", () => {
  it("strips split <think> tags cleanly", () => {
    const filter = createThinkFilter();
    const out =
      filter.push("Hello <th") +
      filter.push("ink>secret reasoning</thi") +
      filter.push("nk>world") +
      filter.flush();
    assert.equal(out, "Hello world");
    assert.equal(filter.getText(), "Hello world");
  });

  it("extracts and parses OpenAI SSE lines", () => {
    const { events, rest } = extractSseDataLines('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: [DO');
    assert.deepEqual(events, ['{"choices":[{"delta":{"content":"Hi"}}]}']);
    assert.equal(rest, "data: [DO");
    assert.deepEqual(parseOpenAiSseDelta(events[0]), { done: false, text: "Hi", error: "" });
    assert.deepEqual(parseOpenAiSseDelta("[DONE]"), { done: true, text: "", error: "" });
    assert.equal(shouldFallbackFromStream(400, "stream is not supported"), true);
  });
});

describe("webgpu diagnostics and auto routing", () => {
  it("detects WebGPU/shader errors and formats failure reports", () => {
    assert.equal(isWebGpuError(new Error("No available adapters")), true);
    assert.equal(isShaderOrPipelineError(new Error("WGSL extension 'f16' is not allowed")), true);

    const snap = {
      ts: "2026-12-28T00:00:00.000Z",
      secureContext: true,
      origin: "https://example.com",
      protocol: "https:",
      isEmbedded: false,
      userAgent: "Chrome",
      hasNavigatorGpu: true,
      defaultAdapter: { ok: true, error: "", features: { shaderF16: true, featureCount: 10, shaderF16Usable: false, shaderF16Error: "blocked" } },
      fallbackAdapter: null,
      deviceCheck: { ok: true, error: "" },
      status: "ok" as const,
      summary: "",
      hints: []
    };
    const diag = deriveWebGpuDiagnosis(snap);
    assert.equal(diag.status, "ok");
    const rec = buildWebGpuFailureRecord({
      stage: "inference",
      error: new Error("f16 failed"),
      probe: { ...snap, summary: diag.summary, hints: diag.hints }
    });
    const report = formatWebGpuReport(rec);
    assert.match(report, /Stage: inference/);
    assert.match(report, /advertised but blocked/);
  });

  it("routes notes cleanly and formats user-safe errors", () => {
    const { taskLabels } = buildAutoRoutingQuestions();
    const res = pickAutoModel({
      text: "```ts\nconst x = 1;\n```",
      langRes: { labels: ["English"] },
      trickyRes: { labels: ["true"] },
      taskRes: { labels: [taskLabels[1]] },
      taskLabels
    });
    assert.equal(res.key, "qwen2b");
    assert.equal(getBackendDisplayLabel("qwen08b"), "Qwen3.5 0.8B (WebGPU)");
    assert.match(formatAiError(new Error("429 too many requests")), /rate-limited/);
  });
});
