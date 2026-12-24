/**
 * Pure WebGPU error detection, live capability probing, and diagnostic report formatting.
 * Safe to import in Node unit tests (no DOM dependencies).
 */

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
  "dawn "
];

export function isWebGpuError(err) {
  const parts = [
    err?.message,
    err?.cause?.message,
    typeof err === "string" ? err : err?.message ? "" : String(err ?? "")
  ];
  const raw = parts.filter(Boolean).join(" ").toLowerCase();
  return WEBGPU_ERROR_PATTERNS.some(token => raw.includes(token));
}

function safeReadInfo(adapter) {
  const info = adapter?.info;
  if (!info || typeof info !== "object") return null;
  const pick = key => {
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

function safeReadLimits(limits) {
  if (!limits || typeof limits !== "object") return null;
  const readNum = key => {
    const n = Number(limits[key]);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  return {
    maxBufferSize: readNum("maxBufferSize"),
    maxStorageBufferBindingSize: readNum("maxStorageBufferBindingSize"),
    maxComputeInvocationsPerWorkgroup: readNum("maxComputeInvocationsPerWorkgroup")
  };
}

function formatErrorBrief(err) {
  if (!err) return "";
  const name = err?.name && err.name !== "Error" ? `${err.name}: ` : "";
  return `${name}${String(err?.message || err).trim()}`;
}

export function deriveWebGpuDiagnosis(snapshot) {
  const hints = [];
  if (!snapshot.secureContext) {
    hints.push("Open this app over HTTPS or http://localhost; browsers hide WebGPU on insecure HTTP origins.");
    return {
      status: "unavailable",
      summary: "Not a secure context (HTTPS or localhost required).",
      hints
    };
  }
  if (!snapshot.hasNavigatorGpu) {
    if (snapshot.isEmbedded) {
      hints.push("This app is running inside an iframe. Try opening it directly in its own browser tab.");
    }
    hints.push("Use a recent Chromium (Chrome/Edge), Safari 26+, or Firefox build with WebGPU enabled.");
    if (String(snapshot.userAgent || "").toLowerCase().includes("linux")) {
      hints.push("On Linux Chromium, WebGPU may require Vulkan drivers or the chrome://flags/#enable-unsafe-webgpu flag.");
    }
    return {
      status: "unavailable",
      summary: "Browser does not expose navigator.gpu.",
      hints
    };
  }
  if (snapshot.defaultAdapter?.error) {
    hints.push("Check browser console and chrome://gpu for GPU process crashes or driver issues.");
    if (snapshot.isEmbedded) {
      hints.push("If embedded in a preview iframe, try opening the app in a standalone tab.");
    }
    return {
      status: "error",
      summary: `requestAdapter() threw ${snapshot.defaultAdapter.error}`,
      hints
    };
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
      if (snapshot.isEmbedded) {
        hints.push("If running inside an iframe, open the app directly in its own tab.");
      }
    }
    return {
      status: "unavailable",
      summary: "requestAdapter() returned null (no compatible WebGPU adapter).",
      hints
    };
  }
  if (snapshot.deviceCheck && !snapshot.deviceCheck.ok) {
    hints.push("An adapter was found, but creating a GPU device failed. Check VRAM usage, driver updates, or reload the tab.");
    return {
      status: "error",
      summary: `requestDevice() failed: ${snapshot.deviceCheck.error || "unknown error"}`,
      hints
    };
  }
  if (!snapshot.defaultAdapter?.features?.shaderF16) {
    hints.push("shader-f16 is missing; models will fall back to q4 / fp32 which uses more memory.");
  }
  return {
    status: "ok",
    summary: snapshot.defaultAdapter?.features?.shaderF16
      ? "WebGPU ready (shader-f16 supported)."
      : "WebGPU ready (without shader-f16).",
    hints
  };
}

function detectEmbedded(win) {
  if (!win) return false;
  try {
    return win.self !== win.top;
  } catch {
    return true;
  }
}

export async function probeWebGPU(options = {}) {
  const nav = options.navigator ?? globalThis.navigator;
  const win = options.window ?? globalThis.window;
  const loc = options.location ?? globalThis.location;
  const secureContext = typeof options.isSecureContext === "boolean"
    ? options.isSecureContext
    : Boolean(globalThis.isSecureContext);
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 2500;

  const withTimeout = (promise, label) => {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  };

  const snapshot = {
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

  if (snapshot.hasNavigatorGpu) {
    let adapter = null;
    try {
      adapter = await withTimeout(nav.gpu.requestAdapter(), "requestAdapter()");
      if (adapter) {
        snapshot.defaultAdapter = {
          ok: true,
          error: "",
          info: safeReadInfo(adapter),
          features: {
            shaderF16: Boolean(adapter.features?.has?.("shader-f16")),
            featureCount: Number(adapter.features?.size ?? 0)
          },
          limits: safeReadLimits(adapter.limits)
        };
      } else {
        snapshot.defaultAdapter = { ok: false, error: "" };
      }
    } catch (err) {
      snapshot.defaultAdapter = { ok: false, error: formatErrorBrief(err) };
    }

    if (!adapter && !snapshot.defaultAdapter?.error) {
      try {
        const fb = await withTimeout(
          nav.gpu.requestAdapter({ forceFallbackAdapter: true }),
          "requestAdapter({ forceFallbackAdapter: true })"
        );
        snapshot.fallbackAdapter = fb
          ? { ok: true, error: "", info: safeReadInfo(fb) }
          : { ok: false, error: "" };
      } catch (err) {
        snapshot.fallbackAdapter = { ok: false, error: formatErrorBrief(err) };
      }
    }

    if (adapter && options.checkDevice !== false) {
      try {
        const device = await withTimeout(adapter.requestDevice(), "requestDevice()");
        snapshot.deviceCheck = { ok: true, error: "" };
        try {
          device?.destroy?.();
        } catch {
          // Ignore cleanup errors.
        }
      } catch (err) {
        snapshot.deviceCheck = { ok: false, error: formatErrorBrief(err) };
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
} = {}) {
  const errObj = error instanceof Error ? error : null;
  const rawStack = errObj?.stack ? String(errObj.stack).split("\n").slice(0, 6).join("\n") : "";
  const cleanAttempts = Array.isArray(attempts)
    ? attempts.slice(0, 8).map(a => ({
        device: String(a?.device || "").trim(),
        dtype: String(a?.dtype || "").trim(),
        error: String(a?.error || "").trim().slice(0, 300)
      }))
    : [];
  const rawMessage = errObj?.message
    || (error && typeof error === "object" && "message" in error ? error.message : error)
    || "Unknown error";
  return {
    ts: new Date().toISOString(),
    stage: String(stage || "unknown"),
    errorName: errObj?.name || (error && typeof error === "object" && error.name ? String(error.name) : error ? typeof error : "Error"),
    errorMessage: String(rawMessage).trim().slice(0, 600),
    errorStack: rawStack.slice(0, 900),
    ...(cleanAttempts.length ? { attempts: cleanAttempts } : {}),
    ...(probeError ? { probeError: String(probeError).trim().slice(0, 300) } : {}),
    probe: probe || null
  };
}

function formatMb(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "n/a";
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export function formatWebGpuReport(input) {
  if (!input || typeof input !== "object") return "No diagnostic data available.";
  const isFailureRecord = "stage" in input || "errorMessage" in input;
  const probe = isFailureRecord ? input.probe : input;
  const lines = [];

  lines.push(`Time: ${input.ts || probe?.ts || new Date().toISOString()}`);
  if (isFailureRecord) {
    lines.push(`Stage: ${input.stage}`);
    lines.push(`Error: ${input.errorName ? `${input.errorName}: ` : ""}${input.errorMessage || "n/a"}`);
    if (Array.isArray(input.attempts) && input.attempts.length) {
      lines.push("Attempts:");
      for (const a of input.attempts) {
        const label = [a.device, a.dtype].filter(Boolean).join(" / ") || "default";
        lines.push(`- ${label}: ${a.error || "failed"}`);
      }
    }
    if (input.probeError) {
      lines.push(`Probe error: ${input.probeError}`);
    }
  }
  if (probe) {
    lines.push(`Status: ${probe.summary || probe.status || "unknown"}`);
    lines.push(`Secure context: ${probe.secureContext ? "yes" : "no"} (${probe.protocol || "unknown"})`);
    if (probe.origin) lines.push(`Origin: ${probe.origin}${probe.isEmbedded ? " (inside iframe)" : ""}`);
    lines.push(`navigator.gpu: ${probe.hasNavigatorGpu ? "present" : "missing"}`);

    if (probe.defaultAdapter) {
      if (probe.defaultAdapter.ok) {
        const info = probe.defaultAdapter.info || {};
        const desc = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(" / ");
        lines.push(`Default adapter: ok${desc ? ` (${desc})` : ""}${info.isFallbackAdapter ? " [fallback]" : ""}`);
        lines.push(`shader-f16: ${probe.defaultAdapter.features?.shaderF16 ? "yes" : "no"} (${probe.defaultAdapter.features?.featureCount ?? 0} features)`);
        if (probe.defaultAdapter.limits) {
          lines.push(
            `Limits: maxBufferSize=${formatMb(probe.defaultAdapter.limits.maxBufferSize)}, `
            + `maxStorageBinding=${formatMb(probe.defaultAdapter.limits.maxStorageBufferBindingSize)}, `
            + `maxWorkgroupInvocations=${probe.defaultAdapter.limits.maxComputeInvocationsPerWorkgroup ?? "n/a"}`
          );
        }
      } else if (probe.defaultAdapter.error) {
        lines.push(`Default adapter: threw (${probe.defaultAdapter.error})`);
      } else {
        lines.push("Default adapter: null");
      }
    }

    if (probe.fallbackAdapter) {
      if (probe.fallbackAdapter.ok) {
        lines.push("Fallback adapter: available (software)");
      } else if (probe.fallbackAdapter.error) {
        lines.push(`Fallback adapter: threw (${probe.fallbackAdapter.error})`);
      } else {
        lines.push("Fallback adapter: null");
      }
    }

    if (probe.deviceCheck) {
      lines.push(`requestDevice(): ${probe.deviceCheck.ok ? "ok" : `failed (${probe.deviceCheck.error})`}`);
    }

    if (probe.userAgent) lines.push(`UA: ${probe.userAgent}`);
    if (Array.isArray(probe.hints) && probe.hints.length) {
      lines.push("");
      lines.push("Checks:");
      for (const hint of probe.hints) lines.push(`- ${hint}`);
    }
  }

  if (isFailureRecord && input.errorStack) {
    lines.push("");
    lines.push("Stack:");
    lines.push(input.errorStack);
  }

  return lines.join("\n");
}
