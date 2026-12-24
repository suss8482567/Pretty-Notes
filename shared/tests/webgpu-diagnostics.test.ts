import test from "node:test";
import assert from "node:assert/strict";
import {
  ensureWebGpuFailureCaptured,
  formatAiError,
  getErrorDebugDetails,
  loadGen
} from "../js/ai-runtime.js";
import { GLOBAL_KEYS } from "../js/storage.js";
import {
  buildWebGpuFailureRecord,
  deriveWebGpuDiagnosis,
  formatWebGpuReport,
  isWebGpuError,
  probeWebGPU
} from "../js/webgpu-diagnostics.js";

function installMockBrowserEnv({ hasF16 = true, adapterInfo = { vendor: "nvidia", description: "RTX" } } = {}) {
  const store = new Map<string, string>();
  const consoleGroups: string[] = [];
  const consoleInfos: string[] = [];

  const origStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const origNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const origSecure = Object.getOwnPropertyDescriptor(globalThis, "isSecureContext");
  const origGroup = console.groupCollapsed;
  const origInfo = console.info;
  const origGroupEnd = console.groupEnd;

  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => store.has(k) ? store.get(k)! : null,
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); }
    }
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/135.0.0.0",
      gpu: {
        requestAdapter: async () => ({
          info: adapterInfo,
          features: { has: (f: string) => f === "shader-f16" && hasF16, size: hasF16 ? 12 : 8 },
          limits: { maxBufferSize: 1024 * 1024 * 1024, maxStorageBufferBindingSize: 512 * 1024 * 1024, maxComputeInvocationsPerWorkgroup: 1024 }
        })
      }
    }
  });
  Object.defineProperty(globalThis, "isSecureContext", {
    configurable: true,
    value: true
  });
  console.groupCollapsed = (msg: string) => { consoleGroups.push(String(msg)); };
  console.info = (msg: string) => { consoleInfos.push(String(msg)); };
  console.groupEnd = () => {};

  return {
    store,
    consoleGroups,
    consoleInfos,
    restore() {
      if (origStorage) Object.defineProperty(globalThis, "localStorage", origStorage);
      else delete (globalThis as Record<string, unknown>).localStorage;
      if (origNav) Object.defineProperty(globalThis, "navigator", origNav);
      if (origSecure) Object.defineProperty(globalThis, "isSecureContext", origSecure);
      console.groupCollapsed = origGroup;
      console.info = origInfo;
      console.groupEnd = origGroupEnd;
    }
  };
}

test("isWebGpuError matches WebGPU and adapter/device failures without matching unrelated errors", () => {
  assert.equal(isWebGpuError(new Error("WebGPU isn't available in this browser")), true);
  assert.equal(isWebGpuError("No available adapters."), true);
  assert.equal(isWebGpuError("requestAdapter failed: GPU process crashed"), true);
  assert.equal(isWebGpuError("requestDevice() lost"), true);
  assert.equal(isWebGpuError("Dawn: failed to create adapter"), true);
  assert.equal(isWebGpuError(new Error("wrapped load error", { cause: new Error("WebGPU device lost") })), true);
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

test("formatWebGpuReport includes stage, error, adapter details, attempts, hints, and stack", () => {
  const err = new Error("No WebGPU adapter found.");
  const record = buildWebGpuFailureRecord({
    stage: "model-load",
    error: err,
    attempts: [
      { device: "webgpu", dtype: "q4f16", error: "CreateShaderModule failed" },
      { device: "webgpu", dtype: "q4", error: "No WebGPU adapter found." }
    ],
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
  assert.match(text, /Stage: model-load/);
  assert.match(text, /Attempts:/);
  assert.match(text, /webgpu \/ q4f16: CreateShaderModule failed/);
  assert.match(text, /No WebGPU adapter found\./);
  assert.match(text, /inside iframe/);
  assert.match(text, /Default adapter: null/);
  assert.match(text, /chrome:\/\/gpu/);
});

test("loadGen captures realistic LFM3 WebGPU model-load rejection into pn_webgpu_last_error and notification details", async () => {
  const env = installMockBrowserEnv();
  try {
    const mockTf = {
      pipeline: async (_task: string, _id: string, opts: { dtype: string }) => {
        if (opts.dtype === "q4f16") {
          throw new Error("no available backend found. ERR: [webgpu] Unsupported dtype q4f16");
        }
        throw new Error("no available backend found. ERR: [webgpu] Failed to create WebGPU session: out of memory");
      }
    };

    let caught: unknown = null;
    try {
      await loadGen("lfm3", null, () => {}, { tfLoader: async () => mockTf, bypassCache: true });
    } catch (e) {
      caught = e;
    }

    assert.ok(caught);
    assert.equal(
      formatAiError(caught),
      "Local AI needs WebGPU, which isn't available in this browser. Connect a provider in Global Settings."
    );

    const savedRaw = env.store.get(GLOBAL_KEYS.webgpuLastError);
    assert.ok(savedRaw, "pn_webgpu_last_error should be written");
    const saved = JSON.parse(savedRaw!);
    assert.equal(saved.stage, "model-load");
    assert.match(saved.errorMessage, /Failed to create WebGPU session: out of memory/);
    assert.equal(saved.attempts?.length, 2);
    assert.equal(saved.attempts[0].dtype, "q4f16");
    assert.equal(saved.attempts[1].dtype, "q4");

    const details = getErrorDebugDetails(caught);
    assert.match(details, /Stage: model-load/);
    assert.match(details, /q4f16/);
    assert.match(details, /Failed to create WebGPU session: out of memory/);
    assert.ok(env.consoleGroups.some(g => g.startsWith("[WebGPU] model-load:")));
  } finally {
    env.restore();
  }
});

test("loadGen preserves diagnostic details for primitive string rejections and inference failures", async () => {
  const env = installMockBrowserEnv();
  try {
    // 1. Primitive string rejection (as thrown by onnxruntime-web)
    const stringRejectTf = {
      pipeline: async () => {
        throw "Can't create a session. ERROR_CODE: 6, ERROR_MESSAGE: [webgpu] adapter lost";
      }
    };
    let strErr: unknown = null;
    try {
      await loadGen("lfm3", null, () => {}, { tfLoader: async () => stringRejectTf, bypassCache: true });
    } catch (e) {
      strErr = e;
    }
    assert.equal(typeof strErr, "string");
    assert.match(getErrorDebugDetails(strErr), /adapter lost/);
    assert.ok(env.store.get(GLOBAL_KEYS.webgpuLastError));

    // 2. Post-load inference failure (weights loaded, g() rejects with WebGPU error)
    env.store.delete(GLOBAL_KEYS.webgpuLastError);
    const inferenceFailTf = {
      pipeline: async () => {
        const g = async () => {
          throw new Error("WebGPU device is lost during compute dispatch");
        };
        g.dispose = async () => {};
        return g;
      }
    };
    const fn = await loadGen("lfm3", null, () => {}, { tfLoader: async () => inferenceFailTf, bypassCache: true });
    let infErr: unknown = null;
    try {
      await fn("sys", "user", 128, null);
    } catch (e) {
      infErr = e;
    }
    assert.ok(infErr);
    const infSaved = JSON.parse(env.store.get(GLOBAL_KEYS.webgpuLastError) || "{}");
    assert.equal(infSaved.stage, "inference");
    assert.match(infSaved.errorMessage, /WebGPU device is lost/);
    const ensured = await ensureWebGpuFailureCaptured("ai-action", infErr);
    assert.match(ensured, /Stage: inference/);

    // 3. AbortError must never be recorded
    const abortErr = Object.assign(new Error("Cancelled."), { name: "AbortError" });
    assert.equal(await ensureWebGpuFailureCaptured("ai-action", abortErr), "");
  } finally {
    env.restore();
  }
});
