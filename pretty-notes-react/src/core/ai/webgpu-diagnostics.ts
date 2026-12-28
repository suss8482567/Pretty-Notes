import type {
  WebGpuAdapterInfo,
  WebGpuAttempt,
  WebGpuFailureRecord,
  WebGpuLimitsSnapshot,
  WebGpuProbeSnapshot
} from "../storage/keys.ts";
export { formatWebGpuReport } from "./webgpu-report.ts";

const WEBGPU_ERROR_PATTERNS = [
  "webgpu",
  "no available adapters",
  "no webgpu adapter",
  "requestadapter",
  "requestdevice",
  "shader-f16",
  "gpuadapter",
  "gpudevice",
  "dawn:",
  "dawn ",
  "shadermodule",
  "compute pipeline",
  "deferred dispatch",
  "no cached or pending pipeline",
  "extension 'f16'",
  "createcomputepipeline",
  "createshadermodule",
  "wgsl"
] as const;

const SHADER_OR_PIPELINE_PATTERNS = [
  "shadermodule",
  "compute pipeline",
  "deferred dispatch",
  "no cached or pending pipeline",
  "extension 'f16'",
  "'f16' is not allowed",
  "createcomputepipeline",
  "createshadermodule",
  "wgsl",
  "unsupported dtype q4f16",
  "unsupported dtype fp16"
] as const;

export const F16_PROBE_WGSL = `
enable f16;
@group(0) @binding(0) var<storage, read_write> pn_out: array<f16>;
@compute @workgroup_size(1)
fn main() {
  pn_out[0] = pn_out[0] + f16(1.0);
}
`.trim();

function collectErrorText(err: unknown): string {
  const obj = err as { message?: string; cause?: { message?: string } } | null | undefined;
  const parts = [
    obj?.message,
    obj?.cause?.message,
    typeof err === "string" ? err : obj?.message ? "" : String(err ?? "")
  ];
  return parts.filter(Boolean).join(" ").toLowerCase();
}

export function isWebGpuError(err: unknown): boolean {
  const raw = collectErrorText(err);
  return WEBGPU_ERROR_PATTERNS.some(token => raw.includes(token));
}

export function isShaderOrPipelineError(err: unknown): boolean {
  const raw = collectErrorText(err);
  if (SHADER_OR_PIPELINE_PATTERNS.some(token => raw.includes(token))) return true;
  return (
    raw.includes("f16") &&
    (raw.includes("shader") ||
      raw.includes("pipeline") ||
      raw.includes("extension") ||
      raw.includes("not allowed") ||
      raw.includes("unsupported"))
  );
}

function formatErrorBrief(err: unknown): string {
  if (!err) return "";
  const obj = err as { name?: string; message?: string };
  const name = obj?.name && obj.name !== "Error" ? `${obj.name}: ` : "";
  return `${name}${String(obj?.message || err).trim()}`;
}

function withTimeout<T>(promise: Promise<T>, label: string, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

export interface F16ProbeResult {
  supported: boolean;
  reason: string;
  error: string;
}

export interface GpuAdapterLike {
  features?: { has?(feature: string): boolean; size?: number };
  info?: Record<string, unknown>;
  isFallbackAdapter?: boolean;
  limits?: Record<string, unknown>;
  requestDevice?(desc?: { requiredFeatures?: string[] }): Promise<{
    createShaderModule?(desc: { code: string }): {
      getCompilationInfo?(): Promise<{ messages?: Array<{ type?: string; message?: string }> }>;
    };
    pushErrorScope?(filter: string): void;
    popErrorScope?(): Promise<{ message?: string } | null>;
    destroy?(): void;
  }>;
}

export async function probeShaderF16(
  adapter: GpuAdapterLike | null | undefined,
  { timeoutMs = 1500 }: { timeoutMs?: number } = {}
): Promise<F16ProbeResult> {
  if (!adapter?.features?.has?.("shader-f16")) {
    return { supported: false, reason: "feature-missing", error: "" };
  }
  if (typeof adapter.requestDevice !== "function") {
    return { supported: false, reason: "no-request-device", error: "adapter.requestDevice is unavailable" };
  }

  let device: Awaited<ReturnType<NonNullable<GpuAdapterLike["requestDevice"]>>> | null = null;
  try {
    device = await withTimeout(
      adapter.requestDevice({ requiredFeatures: ["shader-f16"] }),
      "requestDevice(shader-f16)",
      timeoutMs
    );
    if (!device || typeof device.createShaderModule !== "function") {
      return { supported: false, reason: "no-create-shader", error: "device.createShaderModule is unavailable" };
    }

    const hasErrorScope =
      typeof device.pushErrorScope === "function" && typeof device.popErrorScope === "function";
    if (hasErrorScope) {
      try {
        device.pushErrorScope?.("validation");
      } catch {
        // Ignore if error scope cannot be pushed.
      }
    }

    const mod = device.createShaderModule({ code: F16_PROBE_WGSL });
    if (mod && typeof mod.getCompilationInfo === "function") {
      const info = await withTimeout(mod.getCompilationInfo(), "getCompilationInfo()", timeoutMs);
      const firstErr = (Array.isArray(info?.messages) ? info.messages : []).find(m => m?.type === "error");
      if (firstErr) {
        if (hasErrorScope) {
          try {
            await withTimeout(device.popErrorScope!(), "popErrorScope()", timeoutMs);
          } catch {
            // Ignore cleanup pop failure.
          }
        }
        return {
          supported: false,
          reason: "shader-compile-error",
          error: String(firstErr.message || "f16 shader compilation failed").trim()
        };
      }
    }

    if (hasErrorScope) {
      const scopeErr = await withTimeout(device.popErrorScope!(), "popErrorScope()", timeoutMs);
      if (scopeErr) {
        return {
          supported: false,
          reason: "validation-error",
          error: String(scopeErr.message || scopeErr).trim()
        };
      }
    }

    return { supported: true, reason: "ok", error: "" };
  } catch (err) {
    return { supported: false, reason: "probe-error", error: formatErrorBrief(err) };
  } finally {
    try {
      device?.destroy?.();
    } catch {
      // Ignore cleanup errors.
    }
  }
}

function safeReadInfo(adapter: GpuAdapterLike): WebGpuAdapterInfo | null {
  const info = adapter?.info;
  if (!info || typeof info !== "object") return null;
  const pick = (key: string) => {
    const val = info[key];
    return typeof val === "string" && val.trim() ? val.trim() : "";
  };
  return {
    vendor: pick("vendor"),
    architecture: pick("architecture"),
    device: pick("device"),
    description: pick("description"),
    isFallbackAdapter: Boolean(adapter.isFallbackAdapter ?? info.isFallbackAdapter)
  };
}

function safeReadLimits(limits: Record<string, unknown> | undefined): WebGpuLimitsSnapshot | null {
  if (!limits || typeof limits !== "object") return null;
  const readNum = (key: string) => {
    const n = Number(limits[key]);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  return {
    maxBufferSize: readNum("maxBufferSize"),
    maxStorageBufferBindingSize: readNum("maxStorageBufferBindingSize"),
    maxComputeInvocationsPerWorkgroup: readNum("maxComputeInvocationsPerWorkgroup")
  };
}

export function deriveWebGpuDiagnosis(snapshot: WebGpuProbeSnapshot): {
  status: WebGpuProbeSnapshot["status"];
  summary: string;
  hints: string[];
} {
  const hints: string[] = [];
  if (!snapshot.secureContext) {
    hints.push("Open this app over HTTPS or http://localhost; browsers hide WebGPU on insecure HTTP origins.");
    return { status: "unavailable", summary: "Not a secure context (HTTPS or localhost required).", hints };
  }
  if (!snapshot.hasNavigatorGpu) {
    if (snapshot.isEmbedded) {
      hints.push("This app is running inside an iframe. Try opening it directly in its own browser tab.");
    }
    hints.push("Use a recent Chromium (Chrome/Edge), Safari 26+, or Firefox build with WebGPU enabled.");
    if (String(snapshot.userAgent || "").toLowerCase().includes("linux")) {
      hints.push("On Linux Chromium, WebGPU may require Vulkan drivers or the chrome://flags/#enable-unsafe-webgpu flag.");
    }
    return { status: "unavailable", summary: "Browser does not expose navigator.gpu.", hints };
  }
  if (snapshot.defaultAdapter?.error) {
    hints.push("Check browser console and chrome://gpu for GPU process crashes or driver issues.");
    if (snapshot.isEmbedded) hints.push("If embedded in a preview iframe, try opening the app in a standalone tab.");
    return { status: "error", summary: `requestAdapter() threw ${snapshot.defaultAdapter.error}`, hints };
  }
  if (!snapshot.defaultAdapter?.ok) {
    if (snapshot.fallbackAdapter?.ok) {
      hints.push("Only a software fallback adapter is available (hardware GPU may be blocklisted or disabled).");
      hints.push("Enable hardware acceleration in browser settings or inspect chrome://gpu.");
    } else {
      hints.push("No compatible GPU adapter was returned. Check chrome://gpu for blocklisted drivers or disabled hardware acceleration.");
      if (String(snapshot.userAgent || "").toLowerCase().includes("linux")) {
        hints.push("On Linux, verify Vulkan / Mesa drivers are installed and launch with WebGPU flags enabled.");
      }
      if (snapshot.isEmbedded) hints.push("If running inside an iframe, open the app directly in its own tab.");
    }
    return { status: "unavailable", summary: "requestAdapter() returned null (no compatible WebGPU adapter).", hints };
  }
  if (snapshot.deviceCheck && !snapshot.deviceCheck.ok) {
    hints.push("An adapter was found, but creating a GPU device failed. Check VRAM usage, driver updates, or reload the tab.");
    return { status: "error", summary: `requestDevice() failed: ${snapshot.deviceCheck.error || "unknown error"}`, hints };
  }
  const f16Flag = Boolean(snapshot.defaultAdapter?.features?.shaderF16);
  const f16Usable = snapshot.defaultAdapter?.features?.shaderF16Usable;
  if (f16Flag && f16Usable === false) {
    hints.push(
      `Adapter advertises shader-f16, but f16 shader compilation failed${snapshot.defaultAdapter.features?.shaderF16Error ? ` (${snapshot.defaultAdapter.features.shaderF16Error})` : ""}. Using non-f16 models automatically.`
    );
    return { status: "ok", summary: "WebGPU ready (shader-f16 blocked by browser; using non-f16).", hints };
  }
  if (!f16Flag) {
    hints.push("shader-f16 is missing; models will fall back to q4 / fp32 which uses more memory.");
  }
  return {
    status: "ok",
    summary: f16Flag ? "WebGPU ready (shader-f16 supported)." : "WebGPU ready (without shader-f16).",
    hints
  };
}

function detectEmbedded(win: Window | undefined): boolean {
  if (!win) return false;
  try {
    return win.self !== win.top;
  } catch {
    return true;
  }
}

export async function probeWebGPU(options: {
  navigator?: { userAgent?: string; gpu?: { requestAdapter?(opts?: { forceFallbackAdapter?: boolean }): Promise<GpuAdapterLike | null> } };
  window?: Window;
  location?: { origin?: string; protocol?: string };
  isSecureContext?: boolean;
  timeoutMs?: number;
  checkDevice?: boolean;
} = {}): Promise<WebGpuProbeSnapshot> {
  type NavigatorLike = {
    userAgent?: string;
    gpu?: { requestAdapter?(opts?: { forceFallbackAdapter?: boolean }): Promise<GpuAdapterLike | null> };
  };
  const nav: NavigatorLike | undefined = options.navigator ?? (globalThis.navigator as NavigatorLike | undefined);
  const win = options.window ?? globalThis.window;
  const loc = options.location ?? globalThis.location;
  const secureContext =
    typeof options.isSecureContext === "boolean"
      ? options.isSecureContext
      : Boolean(globalThis.isSecureContext);
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 2500;

  const snapshot: WebGpuProbeSnapshot = {
    ts: new Date().toISOString(),
    secureContext,
    origin: loc?.origin || "",
    protocol: loc?.protocol || "",
    isEmbedded: detectEmbedded(win),
    userAgent: String(nav?.userAgent || ""),
    hasNavigatorGpu: Boolean(nav?.gpu),
    defaultAdapter: null,
    fallbackAdapter: null,
    deviceCheck: null,
    status: "unknown",
    summary: "",
    hints: []
  };

  if (snapshot.hasNavigatorGpu && nav?.gpu?.requestAdapter) {
    let adapter: GpuAdapterLike | null = null;
    try {
      adapter = await withTimeout(nav.gpu.requestAdapter(), "requestAdapter()", timeoutMs);
      snapshot.defaultAdapter = adapter
        ? {
            ok: true,
            error: "",
            info: safeReadInfo(adapter),
            features: {
              shaderF16: Boolean(adapter.features?.has?.("shader-f16")),
              featureCount: Number(adapter.features?.size ?? 0)
            },
            limits: safeReadLimits(adapter.limits)
          }
        : { ok: false, error: "" };
    } catch (err) {
      snapshot.defaultAdapter = { ok: false, error: formatErrorBrief(err) };
    }

    if (!adapter && !snapshot.defaultAdapter?.error) {
      try {
        const fb = await withTimeout(
          nav.gpu.requestAdapter({ forceFallbackAdapter: true }),
          "requestAdapter({ forceFallbackAdapter: true })",
          timeoutMs
        );
        snapshot.fallbackAdapter = fb
          ? { ok: true, error: "", info: safeReadInfo(fb) }
          : { ok: false, error: "" };
      } catch (err) {
        snapshot.fallbackAdapter = { ok: false, error: formatErrorBrief(err) };
      }
    }

    if (adapter && options.checkDevice !== false && adapter.requestDevice) {
      try {
        const device = await withTimeout(adapter.requestDevice(), "requestDevice()", timeoutMs);
        snapshot.deviceCheck = { ok: true, error: "" };
        try {
          device?.destroy?.();
        } catch {
          // Ignore cleanup errors.
        }
      } catch (err) {
        snapshot.deviceCheck = { ok: false, error: formatErrorBrief(err) };
      }

      if (snapshot.defaultAdapter?.features?.shaderF16) {
        const f16Probe = await probeShaderF16(adapter, { timeoutMs: Math.min(timeoutMs, 1500) });
        snapshot.defaultAdapter.features.shaderF16Usable = f16Probe.supported;
        if (!f16Probe.supported && f16Probe.error) {
          snapshot.defaultAdapter.features.shaderF16Error = f16Probe.error;
        }
      }
    }
  }

  const diagnosis = deriveWebGpuDiagnosis(snapshot);
  snapshot.status = diagnosis.status;
  snapshot.summary = diagnosis.summary;
  snapshot.hints = diagnosis.hints;
  return snapshot;
}

export function buildWebGpuFailureRecord({
  stage = "unknown",
  error = null,
  probe = null,
  attempts = null,
  probeError = ""
}: {
  stage?: string;
  error?: unknown;
  probe?: WebGpuProbeSnapshot | null;
  attempts?: WebGpuAttempt[] | null;
  probeError?: string;
} = {}): WebGpuFailureRecord {
  const errObj = error instanceof Error ? error : null;
  const rawStack = errObj?.stack ? String(errObj.stack).split("\n").slice(0, 6).join("\n") : "";
  const cleanAttempts: WebGpuAttempt[] = Array.isArray(attempts)
    ? attempts.slice(0, 8).map(a => ({
        device: String(a?.device || "").trim(),
        dtype: String(a?.dtype || "").trim(),
        error: String(a?.error || "").trim().slice(0, 300)
      }))
    : [];
  const rawMessage =
    errObj?.message ||
    (error && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : error) ||
    "Unknown error";
  return {
    ts: new Date().toISOString(),
    stage: String(stage || "unknown"),
    errorName:
      errObj?.name ||
      (error && typeof error === "object" && "name" in error
        ? String((error as { name: unknown }).name)
        : error
          ? typeof error
          : "Error"),
    errorMessage: String(rawMessage).trim().slice(0, 600),
    errorStack: rawStack.slice(0, 900),
    ...(cleanAttempts.length ? { attempts: cleanAttempts } : {}),
    ...(probeError ? { probeError: String(probeError).trim().slice(0, 300) } : {}),
    probe: probe || null
  };
}
