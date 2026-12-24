import test from "node:test";
import assert from "node:assert/strict";
import { formatAiError } from "../js/ai-runtime.js";
import {
  buildWebGpuFailureRecord,
  deriveWebGpuDiagnosis,
  formatWebGpuReport,
  isWebGpuError,
  probeWebGPU
} from "../js/webgpu-diagnostics.js";

test("isWebGpuError matches WebGPU and adapter/device failures without matching unrelated errors", () => {
  assert.equal(isWebGpuError(new Error("WebGPU isn't available in this browser")), true);
  assert.equal(isWebGpuError("No available adapters."), true);
  assert.equal(isWebGpuError("requestAdapter failed: GPU process crashed"), true);
  assert.equal(isWebGpuError("requestDevice() lost"), true);
  assert.equal(isWebGpuError("Dawn: failed to create adapter"), true);
  assert.equal(isWebGpuError("HTTP 429 rate limit exceeded"), false);
  assert.equal(isWebGpuError("Missing API key"), false);
  assert.equal(isWebGpuError("Meeting at dawn"), false);
});

test("formatAiError preserves calm user-facing WebGPU message", () => {
  assert.equal(
    formatAiError(new Error("requestAdapter() threw DOMException: GPU process crashed")),
    "Local AI needs WebGPU, which isn't available in this browser. Connect a provider in Global Settings."
  );
});

test("deriveWebGpuDiagnosis explains insecure context, missing navigator.gpu, null adapter, and fallback adapter", () => {
  const insecure = deriveWebGpuDiagnosis({ secureContext: false, hasNavigatorGpu: false });
  assert.equal(insecure.status, "unavailable");
  assert.match(insecure.summary, /secure context/i);

  const missingGpu = deriveWebGpuDiagnosis({
    secureContext: true,
    hasNavigatorGpu: false,
    isEmbedded: true,
    userAgent: "Mozilla/5.0 X11; Linux x86_64"
  });
  assert.equal(missingGpu.status, "unavailable");
  assert.ok(missingGpu.hints.some(h => /iframe/i.test(h)));
  assert.ok(missingGpu.hints.some(h => /vulkan/i.test(h)));

  const fallbackOnly = deriveWebGpuDiagnosis({
    secureContext: true,
    hasNavigatorGpu: true,
    defaultAdapter: { ok: false, error: "" },
    fallbackAdapter: { ok: true, error: "" }
  });
  assert.equal(fallbackOnly.status, "unavailable");
  assert.ok(fallbackOnly.hints.some(h => /software fallback/i.test(h)));

  const thrown = deriveWebGpuDiagnosis({
    secureContext: true,
    hasNavigatorGpu: true,
    defaultAdapter: { ok: false, error: "AbortError: GPU lost" }
  });
  assert.equal(thrown.status, "error");
  assert.match(thrown.summary, /AbortError: GPU lost/);
});

test("probeWebGPU captures adapter info, shader-f16, limits, and destroys test device", async () => {
  let destroyed = false;
  const mockNav = {
    userAgent: "TestBrowser/1.0",
    gpu: {
      requestAdapter: async () => ({
        info: { vendor: "nvidia", architecture: "ada", description: "Test GPU" },
        features: { has: name => name === "shader-f16", size: 12 },
        limits: {
          maxBufferSize: 512 * 1024 * 1024,
          maxStorageBufferBindingSize: 256 * 1024 * 1024,
          maxComputeInvocationsPerWorkgroup: 1024
        },
        requestDevice: async () => ({
          destroy() {
            destroyed = true;
          }
        })
      })
    }
  };

  const snap = await probeWebGPU({
    navigator: mockNav,
    location: { origin: "https://example.test", protocol: "https:" },
    isSecureContext: true,
    checkDevice: true
  });

  assert.equal(snap.status, "ok");
  assert.equal(snap.defaultAdapter?.features?.shaderF16, true);
  assert.equal(snap.deviceCheck?.ok, true);
  assert.equal(destroyed, true);
});

test("probeWebGPU checks fallback adapter when default adapter returns null", async () => {
  const calls: unknown[] = [];
  const mockNav = {
    userAgent: "Linux",
    gpu: {
      requestAdapter: async (opts?: unknown) => {
        calls.push(opts ?? null);
        if (opts && typeof opts === "object" && "forceFallbackAdapter" in opts) {
          return { info: { isFallbackAdapter: true }, features: { has: () => false, size: 1 }, limits: {} };
        }
        return null;
      }
    }
  };

  const snap = await probeWebGPU({
    navigator: mockNav,
    location: { origin: "https://example.test", protocol: "https:" },
    isSecureContext: true
  });

  assert.equal(calls.length, 2);
  assert.equal(snap.defaultAdapter?.ok, false);
  assert.equal(snap.fallbackAdapter?.ok, true);
  assert.equal(snap.status, "unavailable");
});

test("formatWebGpuReport includes stage, error, adapter details, hints, and stack", () => {
  const err = new Error("No WebGPU adapter found.");
  const record = buildWebGpuFailureRecord({
    stage: "adapter-check",
    error: err,
    probe: {
      ts: "2026-12-24T12:00:00.000Z",
      secureContext: true,
      protocol: "https:",
      origin: "https://example.test",
      isEmbedded: true,
      hasNavigatorGpu: true,
      defaultAdapter: { ok: false, error: "" },
      fallbackAdapter: { ok: false, error: "" },
      status: "unavailable",
      summary: "requestAdapter() returned null (no compatible WebGPU adapter).",
      hints: ["Check chrome://gpu for blocklisted drivers."],
      userAgent: "TestUA"
    }
  });

  const text = formatWebGpuReport(record);
  assert.match(text, /Stage: adapter-check/);
  assert.match(text, /No WebGPU adapter found\./);
  assert.match(text, /inside iframe/);
  assert.match(text, /Default adapter: null/);
  assert.match(text, /chrome:\/\/gpu/);
});
