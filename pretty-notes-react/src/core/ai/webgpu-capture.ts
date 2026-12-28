import {
  buildWebGpuFailureRecord,
  formatWebGpuReport,
  isShaderOrPipelineError,
  isWebGpuError,
  probeShaderF16,
  probeWebGPU
} from "./webgpu-diagnostics.ts";
import type { F16ProbeResult, GpuAdapterLike } from "./webgpu-diagnostics.ts";
import { saveWebGpuLastError } from "../storage/adapter.ts";
import type { WebGpuAttempt } from "../storage/keys.ts";

interface AttributedError extends Error {
  __webgpuAttempts?: WebGpuAttempt[];
  webgpuReport?: string;
}

const capturedReportByObj = new WeakMap<object, string>();
let lastPrimitiveCapture = { key: "", report: "", ts: 0 };
let cachedF16Probe: F16ProbeResult | null = null;
let cachedF16ProbePromise: Promise<F16ProbeResult> | null = null;

export const isF16Dtype = (dtype: string) => dtype === "q4f16" || dtype === "fp16";

export function resetF16ProbeCache(): void {
  cachedF16Probe = null;
  cachedF16ProbePromise = null;
}

export function setCachedF16Probe(result: F16ProbeResult): void {
  cachedF16Probe = result;
}

export async function detectWebGpuF16(adapter: GpuAdapterLike, bypassCache = false): Promise<F16ProbeResult> {
  if (!adapter?.features?.has?.("shader-f16")) {
    return { supported: false, reason: "feature-missing", error: "" };
  }
  if (!bypassCache && cachedF16Probe) return cachedF16Probe;
  if (!bypassCache && cachedF16ProbePromise) return cachedF16ProbePromise;
  const promise = probeShaderF16(adapter, { timeoutMs: 1500 })
    .then(res => {
      if (!bypassCache) cachedF16Probe = res;
      return res;
    })
    .finally(() => {
      if (!bypassCache) cachedF16ProbePromise = null;
    });
  if (!bypassCache) cachedF16ProbePromise = promise;
  return promise;
}

export function summarizeAttemptError(err: unknown): string {
  const obj = err as { name?: string; message?: string };
  const name = obj?.name && obj.name !== "Error" ? `${obj.name}: ` : "";
  return `${name}${String(obj?.message || err || "Unknown error").trim()}`.slice(0, 300);
}

function rememberCapturedReport(err: unknown, report: string): void {
  if (!report) return;
  if (err && typeof err === "object") {
    capturedReportByObj.set(err, report);
    try {
      (err as AttributedError).webgpuReport = report;
    } catch {
      // Ignore frozen error objects.
    }
    return;
  }
  const key = String(err ?? "").trim();
  if (key) lastPrimitiveCapture = { key, report, ts: Date.now() };
}

export function lookupCapturedReport(err: unknown): string {
  if (!err) return "";
  if (typeof err === "object") {
    const cached = capturedReportByObj.get(err);
    if (cached) return cached;
    const inline = (err as AttributedError).webgpuReport;
    return typeof inline === "string" ? inline : "";
  }
  const key = String(err).trim();
  return key && lastPrimitiveCapture.key === key && Date.now() - lastPrimitiveCapture.ts < 30000
    ? lastPrimitiveCapture.report
    : "";
}

export async function captureWebGpuFailure(
  stage: string,
  err: unknown,
  attempts: WebGpuAttempt[] | null = null
): Promise<string> {
  const errObj = err && typeof err === "object" ? (err as AttributedError) : null;
  const safeAttempts = Array.isArray(attempts)
    ? attempts
    : Array.isArray(errObj?.__webgpuAttempts)
      ? errObj.__webgpuAttempts
      : null;

  const persist = (probe: Awaited<ReturnType<typeof probeWebGPU>> | null, probeError = "") => {
    const record = buildWebGpuFailureRecord({ stage, error: err, probe, attempts: safeAttempts, probeError });
    const report = formatWebGpuReport(record);
    saveWebGpuLastError(record);
    rememberCapturedReport(err, report);
    return { record, report };
  };

  // Persist immediately before probing so diagnostics survive timeouts/interrupts.
  let latest = persist(null);
  try {
    const probe = await probeWebGPU({ timeoutMs: 1500, checkDevice: false });
    latest = persist(probe);
  } catch (probeErr) {
    latest = persist(null, String((probeErr as { message?: string })?.message || probeErr || ""));
  }
  try {
    if (typeof globalThis.console?.groupCollapsed === "function") {
      console.groupCollapsed(`[WebGPU] ${latest.record.stage}: ${latest.record.probe?.summary || latest.record.errorMessage}`);
      console.info(latest.report);
      console.groupEnd();
    }
  } catch { /* ignore */ }
  return latest.report;
}

export function getErrorDebugDetails(err: unknown): string {
  return lookupCapturedReport(err);
}

export async function ensureWebGpuFailureCaptured(stage: string, err: unknown): Promise<string> {
  if (!err || (err as { name?: string })?.name === "AbortError") return "";
  const existing = lookupCapturedReport(err);
  if (existing) return existing;
  return isWebGpuError(err) ? captureWebGpuFailure(stage, err) : "";
}

export async function tryCandidates<T>(
  candidates: readonly { device: string; dtype: string }[],
  loader: (c: { device: string; dtype: string }) => Promise<T>
): Promise<{ result: T; dtype: string; attempts: WebGpuAttempt[] }> {
  const attempts: WebGpuAttempt[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    try {
      const result = await loader(cand);
      return { result, dtype: cand.dtype, attempts };
    } catch (err) {
      attempts.push({ device: cand.device, dtype: cand.dtype, error: summarizeAttemptError(err) });
      if (i === candidates.length - 1) {
        if (err && typeof err === "object") {
          try { (err as AttributedError).__webgpuAttempts = attempts; } catch { /* ignore */ }
        }
        throw err;
      }
    }
  }
  throw new Error("No compatible WebGPU dtype available.");
}

export async function runWithF16Fallback<T>({
  getDtype,
  runOnce,
  reloadNonF16,
  onStatus,
  onResetStream,
  stage,
  statusMsg
}: {
  getDtype: () => string;
  runOnce: () => Promise<T>;
  reloadNonF16: () => Promise<void>;
  onStatus?: (msg: string) => void;
  onResetStream?: () => void;
  stage: string;
  statusMsg: string;
}): Promise<T> {
  try {
    return await runOnce();
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError") throw err;
    const prevDtype = getDtype();
    const attempts: WebGpuAttempt[] = [{ device: "webgpu", dtype: prevDtype, error: summarizeAttemptError(err) }];
    if (isF16Dtype(prevDtype) && isShaderOrPipelineError(err)) {
      setCachedF16Probe({ supported: false, reason: "inference-pipeline-error", error: summarizeAttemptError(err) });
      onStatus?.(statusMsg);
      onResetStream?.();
      try {
        await reloadNonF16();
        return await runOnce();
      } catch (retryErr) {
        attempts.push({ device: "webgpu", dtype: getDtype() === prevDtype ? "q4" : getDtype(), error: summarizeAttemptError(retryErr) });
        if ((retryErr as { name?: string })?.name !== "AbortError") {
          await captureWebGpuFailure(stage, retryErr, attempts);
        }
        throw retryErr;
      }
    }
    if (isWebGpuError(err)) await captureWebGpuFailure(stage, err, attempts);
    throw err;
  }
}

export async function getWebGPUInfo(options: { bypassF16Cache?: boolean } = {}) {
  const gpu = (globalThis.navigator as { gpu?: { requestAdapter(): Promise<GpuAdapterLike | null> } })?.gpu;
  if (!gpu) {
    const err = new Error("WebGPU isn't available in this browser (configure an external provider in Settings).");
    await captureWebGpuFailure("adapter-check", err);
    throw err;
  }
  let adapter: GpuAdapterLike | null = null;
  try {
    adapter = await gpu.requestAdapter();
  } catch (err) {
    await captureWebGpuFailure("adapter-check", err);
    throw err;
  }
  if (!adapter) {
    const err = new Error("No WebGPU adapter found.");
    await captureWebGpuFailure("adapter-check", err);
    throw err;
  }
  const f16 = await detectWebGpuF16(adapter, Boolean(options.bypassF16Cache));
  return { hasF16: f16.supported, f16Reason: f16.reason, f16Error: f16.error };
}
