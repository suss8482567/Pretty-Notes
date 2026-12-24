import test from "node:test";
import assert from "node:assert/strict";
import { CLASSIFIER_ID } from "../js/ai-constants.js";
import { formatAiError, pickAutoModel } from "../js/ai-runtime.js";
import {
  DEFAULT_LAYA_CONFIG,
  buildLayaLoadCandidates,
  getLayaDisplayLabel,
  getLayaSignature,
  isCustomLayaModel,
  normalizeLayaConfig
} from "../js/laya-config.js";
import {
  buildOllamaSetupCommands,
  buildProviderHeaders,
  diagnoseOllamaError,
  hasNonLatin1,
  isCrossProtocolLocalhost,
  isOllamaProvider,
  normalizeProviderBaseUrl,
  pickDefaultFetchedModel,
  sanitizeApiKey,
  shouldRetryWithoutReasoningEffort
} from "../js/ollama-config.js";

test("normalizeProviderBaseUrl fixes bare Ollama URLs, trailing slashes, and endpoint suffixes", () => {
  assert.equal(normalizeProviderBaseUrl("http://localhost:11434", { isOllama: true }), "http://localhost:11434/v1");
  assert.equal(normalizeProviderBaseUrl("http://127.0.0.1:11434/", { isOllama: true }), "http://127.0.0.1:11434/v1");
  assert.equal(normalizeProviderBaseUrl("localhost:11434", { isOllama: true }), "http://localhost:11434/v1");
  assert.equal(normalizeProviderBaseUrl("http://localhost:11434/v1/chat/completions", { isOllama: true }), "http://localhost:11434/v1");
  assert.equal(normalizeProviderBaseUrl("http://localhost:11434/api/chat", { isOllama: true }), "http://localhost:11434/v1");
  assert.equal(normalizeProviderBaseUrl("http://localhost:11434/v1/models", { isOllama: true }), "http://localhost:11434/v1");
  assert.equal(normalizeProviderBaseUrl("https://api.groq.com/openai/v1/", { isOllama: false }), "https://api.groq.com/openai/v1");
  assert.equal(normalizeProviderBaseUrl("", { isOllama: true }), "http://localhost:11434/v1");
});

test("isOllamaProvider detects explicit flag, port 11434, and ollama hostnames", () => {
  assert.equal(isOllamaProvider({ isOllama: true, baseUrl: "http://example.com/v1" }), true);
  assert.equal(isOllamaProvider({ baseUrl: "http://127.0.0.1:11434/v1" }), true);
  assert.equal(isOllamaProvider({ baseUrl: "https://api.groq.com/openai/v1" }), false);
});

test("shouldRetryWithoutReasoningEffort handles HTTP 400/422 reasoning and unknown-field errors", () => {
  assert.equal(shouldRetryWithoutReasoningEffort(400, '{"error":"invalid reasoning_effort value"}'), true);
  assert.equal(shouldRetryWithoutReasoningEffort(400, "json: unknown field reasoning_effort"), true);
  assert.equal(shouldRetryWithoutReasoningEffort(422, "does not support think"), true);
  assert.equal(shouldRetryWithoutReasoningEffort(404, "model not found"), false);
  assert.equal(shouldRetryWithoutReasoningEffort(500, "reasoning_effort failed"), false);
});

test("pickDefaultFetchedModel prefers non-embedding models and preserves valid current selection", () => {
  assert.deepEqual(
    pickDefaultFetchedModel(["nomic-embed-text:latest", "qwen3:4b", "llama3.2:3b"], ""),
    { model: "qwen3:4b", switched: true }
  );
  assert.deepEqual(
    pickDefaultFetchedModel(["nomic-embed-text:latest", "qwen3:4b"], "qwen3:4b"),
    { model: "qwen3:4b", switched: false }
  );
  assert.deepEqual(
    pickDefaultFetchedModel(["nomic-embed-text:latest"], ""),
    { model: "nomic-embed-text:latest", switched: true }
  );
});

test("diagnoseOllamaError and formatAiError preserve actionable Ollama setup guidance", () => {
  assert.equal(isCrossProtocolLocalhost("http://localhost:11434/v1", "https://example.run.app"), true);
  assert.equal(isCrossProtocolLocalhost("http://localhost:11434/v1", "http://localhost:3000"), false);

  const corsMsg = diagnoseOllamaError(new Error("Failed to fetch"), "http://localhost:11434/v1", "https://example.run.app");
  assert.match(corsMsg, /OLLAMA_ORIGINS="https:\/\/example\.run\.app"/);
  assert.match(corsMsg, /HTTPS/);
  assert.equal(formatAiError(new Error(corsMsg)), corsMsg);

  const iframeMsg = diagnoseOllamaError(new Error("Failed to fetch"), "http://localhost:11434/v1", "https://example.run.app", { isEmbedded: true });
  assert.match(iframeMsg, /own browser tab/);
  assert.match(iframeMsg, /127\.0\.0\.1:11434/);

  const cmds = buildOllamaSetupCommands("https://example.run.app");
  assert.match(cmds.macos, /launchctl setenv OLLAMA_ORIGINS "https:\/\/example\.run\.app"/);
  assert.match(cmds.linux, /Environment="OLLAMA_ORIGINS=https:\/\/example\.run\.app"/);
  assert.match(cmds.windows, /\$env:OLLAMA_ORIGINS="https:\/\/example\.run\.app"/);
});

test("normalizeLayaConfig clamps sampleChars, validates options, and builds candidates", () => {
  assert.deepEqual(normalizeLayaConfig(null), DEFAULT_LAYA_CONFIG);
  assert.equal(isCustomLayaModel(DEFAULT_LAYA_CONFIG), false);

  const custom = normalizeLayaConfig({
    modelId: "  my-org/laya-custom-ONNX  ",
    device: "invalid",
    dtype: "q8",
    sampleChars: 99999,
    simpleModel: "lfm3",
    complexModel: "bogus",
    proseModel: "qwen2b"
  });

  assert.equal(custom.modelId, "my-org/laya-custom-ONNX");
  assert.equal(custom.device, "auto");
  assert.equal(custom.dtype, "q8");
  assert.equal(custom.sampleChars, 4000);
  assert.equal(custom.simpleModel, "lfm3");
  assert.equal(custom.complexModel, "qwen2b");
  assert.equal(custom.proseModel, "qwen2b");
  assert.equal(isCustomLayaModel(custom), true);
  assert.equal(getLayaDisplayLabel(custom), "Laya (laya-custom-ONNX)");
  assert.equal(getLayaSignature(custom), "my-org/laya-custom-ONNX|auto|q8");

  const wasmCandidates = buildLayaLoadCandidates({ device: "wasm", dtype: "fp16", hasGpu: true, hasF16: true });
  assert.deepEqual(wasmCandidates, [{ device: "wasm", dtype: "fp32" }]);

  const gpuCandidates = buildLayaLoadCandidates({ device: "auto", dtype: "auto", hasGpu: true, hasF16: true });
  assert.deepEqual(gpuCandidates, [
    { device: "webgpu", dtype: "fp16" },
    { device: "webgpu", dtype: "fp32" },
    { device: "wasm", dtype: "fp32" }
  ]);
});

test("pickAutoModel respects custom routingConfig targets", () => {
  const taskLabels = ["code", "prose", "list"];
  const pick = pickAutoModel({
    text: "short note",
    langRes: { labels: ["English"], scores: [0.9] },
    trickyRes: { labels: ["false"], scores: [0.9] },
    taskRes: { labels: [taskLabels[2]], scores: [0.9] },
    taskLabels,
    routingConfig: { simpleModel: "qwen2b", complexModel: "lfm3", proseModel: "qwen08b" }
  });
  assert.equal(pick.key, "qwen2b");
  assert.equal(normalizeLayaConfig({ modelId: "   " }).modelId, CLASSIFIER_ID);
});

test("sanitizeApiKey and buildProviderHeaders prevent non ISO-8859-1 header errors", () => {
  assert.equal(sanitizeApiKey("\u201Collama\u201D"), "ollama");
  assert.equal(sanitizeApiKey("  Bearer \u200Bsk-test-123\uFEFF  "), "sk-test-123");
  assert.equal(hasNonLatin1("ollama"), false);
  assert.equal(hasNonLatin1("ollama•"), true);

  // Local Ollama omits Authorization when key still has non-Latin1 chars instead of throwing.
  const localHeaders = buildProviderHeaders(
    { name: "Ollama (Local)", baseUrl: "http://localhost:11434/v1", apiKey: "ollama•key" },
    { isOllama: true, baseUrl: "http://localhost:11434/v1", includeContentType: false }
  );
  assert.equal("Authorization" in localHeaders, false);

  // Quoted/invisible local Ollama key sanitizes cleanly.
  const cleanLocalHeaders = buildProviderHeaders(
    { name: "Ollama (Local)", baseUrl: "http://localhost:11434/v1", apiKey: "\u201Collama\u201D\u200B" },
    { isOllama: true, baseUrl: "http://localhost:11434/v1", includeContentType: false }
  );
  assert.equal(cleanLocalHeaders.Authorization, "Bearer ollama");

  // Cloud providers reject remaining non-Latin1 chars with a clear message.
  assert.throws(
    () => buildProviderHeaders(
      { name: "Groq (Cloud)", baseUrl: "https://api.groq.com/openai/v1", apiKey: "gsk_•bad" },
      { isOllama: false, baseUrl: "https://api.groq.com/openai/v1" }
    ),
    /non-ASCII characters/
  );
});
