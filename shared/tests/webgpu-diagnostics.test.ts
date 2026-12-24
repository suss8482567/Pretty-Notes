import test from "node:test";
import assert from "node:assert/strict";
import {
  ensureWebGpuFailureCaptured,
  formatAiError,
  getErrorDebugDetails,
  getWebGPUInfo,
  loadGen,
  resetF16ProbeCache
} from "../js/ai-runtime.js";
import { GLOBAL_KEYS } from "../js/storage.js";
import {
  buildWebGpuFailureRecord,
  deriveWebGpuDiagnosis,
  formatWebGpuReport,
  isShaderOrPipelineError,
  isWebGpuError,
  probeShaderF16,
  probeWebGPU
} from "../js/webgpu-diagnostics.js";

function installMockBrowserEnv({
  hasF16 = true,
  f16CompileError = "",
  adapterInfo = { vendor: "nvidia", description: "RTX" },
  onF16DeviceRequest = null as null | (() => void)
} = {}) {
  const store = new Map<string, string>();
  const consoleGroups: string[] = [];
  const consoleInfos: string[] = [];
  let destroyedCount = 0;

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
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/158.0.0.0",
      gpu: {
        requestAdapter: async () => ({
          info: adapterInfo,
          features: { has: (f: string) => f === "shader-f16" && hasF16, size: hasF16 ? 12 : 8 },
          limits: { maxBufferSize: 1024 * 1024 * 1024, maxStorageBufferBindingSize: 512 * 1024 * 1024, maxComputeInvocationsPerWorkgroup: 1024 },
          requestDevice: async (desc?: { requiredFeatures?: string[] }) => {
            if (desc?.requiredFeatures?.includes("shader-f16")) {
              onF16DeviceRequest?.();
            }
            return {
              pushErrorScope: () => {},
              popErrorScope: async () => null,
              createShaderModule: () => ({
                getCompilationInfo: async () => ({
                  messages: f16CompileError ? [{ type: "error", message: f16CompileError }] : []
                })
              }),
              destroy: () => { destroyedCount++; }
            };
          }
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
    getDestroyedCount: () => destroyedCount,
    restore() {
      resetF16ProbeCache();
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

test("isWebGpuError and isShaderOrPipelineError match Chrome 158 Laya and LFM3 shader errors", () => {
  const layaErr = new Error('Failed to create a WebGPU compute pipeline: [Invalid ShaderModule "Cos"] is invalid due to a previous error.');
  const lfm3Err = new Error("No cached or pending pipeline for deferred dispatch: Mul");
  const wgslErr = new Error("extension 'f16' is not allowed in the current environment");

  assert.equal(isWebGpuError(layaErr), true);
  assert.equal(isWebGpuError(lfm3Err), true);
  assert.equal(isWebGpuError(wgslErr), true);
  assert.equal(isShaderOrPipelineError(layaErr), true);
  assert.equal(isShaderOrPipelineError(lfm3Err), true);
  assert.equal(isShaderOrPipelineError(wgslErr), true);

  assert.equal(isWebGpuError(new Error("WebGPU isn't available in this browser")), true);
  assert.equal(isWebGpuError("No available adapters."), true);
  assert.equal(isWebGpuError("requestAdapter failed: GPU process crashed"), true);
  assert.equal(isWebGpuError("requestDevice() lost"), true);
  assert.equal(isWebGpuError("Dawn: failed to create adapter"), true);
  assert.equal(isWebGpuError(new Error("wrapped load error", { cause: new Error("WebGPU device lost") })), true);

  assert.equal(isShaderOrPipelineError(new Error("HTTP 429 rate limit exceeded")), false);
  assert.equal(isWebGpuError("HTTP 429 rate limit exceeded"), false);
  assert.equal(isWebGpuError("Missing API key"), false);
  assert.equal(isWebGpuError("Meeting at dawn"), false);
});

test("formatAiError preserves calm user-facing WebGPU message", () => {
  assert.equal(
    formatAiError(new Error("requestAdapter() threw DOMException: GPU process crashed")),
    "Local AI needs WebGPU, which isn't available in this browser. Connect a provider in Global Settings."
  );
  assert.equal(
    formatAiError(new Error("No cached or pending pipeline for deferred dispatch: Mul")),
    "Local AI needs WebGPU, which isn't available in this browser. Connect a provider in Global Settings."
  );
});

test("probeShaderF16 detects blocked f16 compilation, error scopes, and valid f16 shaders", async () => {
  const noFeature = await probeShaderF16({ features: { has: () => false } });
  assert.equal(noFeature.supported, false);
  assert.equal(noFeature.reason, "feature-missing");

  let destroyedBlocked = false;
  const blockedAdapter = {
    features: { has: (f: string) => f === "shader-f16" },
    requestDevice: async () => ({
      pushErrorScope: () => {},
      popErrorScope: async () => null,
      createShaderModule: () => ({
        getCompilationInfo: async () => ({
          messages: [{ type: "error", message: "extension 'f16' is not allowed in the current environment" }]
        })
      }),
      destroy: () => { destroyedBlocked = true; }
    })
  };
  const blocked = await probeShaderF16(blockedAdapter);
  assert.equal(blocked.supported, false);
  assert.equal(blocked.reason, "shader-compile-error");
  assert.match(blocked.error, /extension 'f16' is not allowed/);
  assert.equal(destroyedBlocked, true);

  let destroyedScope = false;
  const scopeFailAdapter = {
    features: { has: (f: string) => f === "shader-f16" },
    requestDevice: async () => ({
      pushErrorScope: () => {},
      popErrorScope: async () => ({ message: "Validation error: f16 disabled" }),
      createShaderModule: () => ({
        getCompilationInfo: async () => ({ messages: [] })
      }),
      destroy: () => { destroyedScope = true; }
    })
  };
  const scoped = await probeShaderF16(scopeFailAdapter);
  assert.equal(scoped.supported, false);
  assert.equal(scoped.reason, "validation-error");
  assert.equal(destroyedScope, true);

  let destroyedOk = false;
  const okAdapter = {
    features: { has: (f: string) => f === "shader-f16" },
    requestDevice: async () => ({
      pushErrorScope: () => {},
      popErrorScope: async () => null,
      createShaderModule: () => ({
        getCompilationInfo: async () => ({ messages: [] })
      }),
      destroy: () => { destroyedOk = true; }
    })
  };
  const ok = await probeShaderF16(okAdapter);
  assert.equal(ok.supported, true);
  assert.equal(ok.reason, "ok");
  assert.equal(destroyedOk, true);
});

test("getWebGPUInfo reports hasF16 false when adapter advertises shader-f16 but compile fails, and caches per session", async () => {
  let f16Requests = 0;
  const env = installMockBrowserEnv({
    hasF16: true,
    f16CompileError: "extension 'f16' is not allowed in the current environment",
    onF16DeviceRequest: () => { f16Requests++; }
  });
  try {
    resetF16ProbeCache();
    const first = await getWebGPUInfo();
    const second = await getWebGPUInfo();
    assert.equal(first.hasF16, false);
    assert.equal(second.hasF16, false);
    assert.equal(f16Requests, 1);
    assert.equal(env.getDestroyedCount(), 1);
  } finally {
    env.restore();
  }
});

test("deriveWebGpuDiagnosis explains insecure context, missing navigator.gpu, null adapter, fallback adapter, and blocked f16", () => {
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

  const blockedF16 = deriveWebGpuDiagnosis({
    secureContext: true,
    hasNavigatorGpu: true,
    defaultAdapter: {
      ok: true,
      features: {
        shaderF16: true,
        shaderF16Usable: false,
        shaderF16Error: "extension 'f16' is not allowed in the current environment",
        featureCount: 12
      }
    }
  });
  assert.equal(blockedF16.status, "ok");
  assert.match(blockedF16.summary, /non-f16/i);
  assert.ok(blockedF16.hints.some(h => /extension 'f16' is not allowed/.test(h)));
});

test("probeWebGPU captures adapter info, shader-f16 usability, limits, and destroys test device", async () => {
  let destroyedCount = 0;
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
          pushErrorScope: () => {},
          popErrorScope: async () => null,
          createShaderModule: () => ({
            getCompilationInfo: async () => ({ messages: [] })
          }),
          destroy() {
            destroyedCount++;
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
  assert.equal(snap.defaultAdapter?.features?.shaderF16Usable, true);
  assert.equal(snap.deviceCheck?.ok, true);
  assert.equal(destroyedCount, 2);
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

test("loadGen skips q4f16 immediately when f16 probe fails", async () => {
  const env = installMockBrowserEnv({
    hasF16: true,
    f16CompileError: "extension 'f16' is not allowed in the current environment"
  });
  try {
    resetF16ProbeCache();
    const requestedDtypes: string[] = [];
    const mockTf = {
      pipeline: async (_task: string, _id: string, opts: { dtype: string }) => {
        requestedDtypes.push(opts.dtype);
        const g = async () => [{ generated_text: [{ content: "ok from q4" }] }];
        g.dispose = async () => {};
        return g;
      }
    };
    const fn = await loadGen("lfm3", null, () => {}, { tfLoader: async () => mockTf, bypassCache: true });
    const out = await fn("sys", "user", 64, null);
    assert.equal(out, "ok from q4");
    assert.deepEqual(requestedDtypes, ["q4"]);
  } finally {
    env.restore();
  }
});

test("loadGen retries once with q4 when q4f16 fails during inference with a pipeline error", async () => {
  const env = installMockBrowserEnv({ hasF16: true });
  try {
    resetF16ProbeCache();
    const requestedDtypes: string[] = [];
    let q4f16Disposed = false;
    const mockTf = {
      pipeline: async (_task: string, _id: string, opts: { dtype: string }) => {
        requestedDtypes.push(opts.dtype);
        if (opts.dtype === "q4f16") {
          const g = async () => {
            throw new Error("No cached or pending pipeline for deferred dispatch: Mul");
          };
          g.dispose = async () => { q4f16Disposed = true; };
          return g;
        }
        const g = async () => [{ generated_text: [{ content: "recovered on q4" }] }];
        g.dispose = async () => {};
        return g;
      }
    };

    const fn = await loadGen("lfm3", null, () => {}, { tfLoader: async () => mockTf, bypassCache: true });
    const out = await fn("sys", "user", 128, null);
    assert.equal(out, "recovered on q4");
    assert.equal(q4f16Disposed, true);
    assert.deepEqual(requestedDtypes, ["q4f16", "q4"]);

    // Subsequent call in the same session should now see hasF16 === false from cache
    const info = await getWebGPUInfo();
    assert.equal(info.hasF16, false);
  } finally {
    env.restore();
  }
});

test("loadGen logs both f16 and q4 attempts when inference-time retry also fails", async () => {
  const env = installMockBrowserEnv({ hasF16: true });
  try {
    resetF16ProbeCache();
    const mockTf = {
      pipeline: async (_task: string, _id: string, opts: { dtype: string }) => {
        if (opts.dtype === "q4f16") {
          const g = async () => {
            throw new Error("No cached or pending pipeline for deferred dispatch: Mul");
          };
          g.dispose = async () => {};
          return g;
        }
        const g = async () => {
          throw new Error("WebGPU device is lost during q4 fallback");
        };
        g.dispose = async () => {};
        return g;
      }
    };

    const fn = await loadGen("lfm3", null, () => {}, { tfLoader: async () => mockTf, bypassCache: true });
    let caught: unknown = null;
    try {
      await fn("sys", "user", 128, null);
    } catch (e) {
      caught = e;
    }

    assert.ok(caught);
    const saved = JSON.parse(env.store.get(GLOBAL_KEYS.webgpuLastError) || "{}");
    assert.equal(saved.stage, "inference");
    assert.equal(saved.attempts?.length, 2);
    assert.equal(saved.attempts[0].dtype, "q4f16");
    assert.match(saved.attempts[0].error, /deferred dispatch: Mul/);
    assert.equal(saved.attempts[1].dtype, "q4");
    assert.match(saved.attempts[1].error, /q4 fallback/);
    assert.match(getErrorDebugDetails(caught), /deferred dispatch: Mul/);
    assert.match(getErrorDebugDetails(caught), /q4 fallback/);
  } finally {
    env.restore();
  }
});

test("loadGen captures realistic LFM3 WebGPU model-load rejection into pn_webgpu_last_error and notification details", async () => {
  const env = installMockBrowserEnv({ hasF16: true });
  try {
    resetF16ProbeCache();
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

test("loadGen preserves diagnostic details for primitive string rejections and AbortError skip", async () => {
  const env = installMockBrowserEnv({ hasF16: true });
  try {
    resetF16ProbeCache();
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

    const abortErr = Object.assign(new Error("Cancelled."), { name: "AbortError" });
    assert.equal(await ensureWebGpuFailureCaptured("ai-action", abortErr), "");
  } finally {
    env.restore();
  }
});
