import type { WebGpuFailureRecord, WebGpuProbeSnapshot } from "../storage/keys.ts";

function formatMb(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return "n/a";
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export function formatWebGpuReport(
  input: WebGpuFailureRecord | WebGpuProbeSnapshot | null | undefined
): string {
  if (!input || typeof input !== "object") return "No diagnostic data available.";
  const isFailureRecord = "stage" in input || "errorMessage" in input;
  const failure = isFailureRecord ? (input as WebGpuFailureRecord) : null;
  const probe = failure ? failure.probe : (input as WebGpuProbeSnapshot);
  const lines: string[] = [];

  lines.push(`Time: ${input.ts || probe?.ts || new Date().toISOString()}`);
  if (failure) {
    lines.push(`Stage: ${failure.stage}`);
    lines.push(
      `Error: ${failure.errorName ? `${failure.errorName}: ` : ""}${failure.errorMessage || "n/a"}`
    );
    if (Array.isArray(failure.attempts) && failure.attempts.length) {
      lines.push("Attempts:");
      for (const a of failure.attempts) {
        const label = [a.device, a.dtype].filter(Boolean).join(" / ") || "default";
        lines.push(`- ${label}: ${a.error || "failed"}`);
      }
    }
    if (failure.probeError) {
      lines.push(`Probe error: ${failure.probeError}`);
    }
  }

  if (probe) {
    lines.push(`Status: ${probe.summary || probe.status || "unknown"}`);
    lines.push(`Secure context: ${probe.secureContext ? "yes" : "no"} (${probe.protocol || "unknown"})`);
    if (probe.origin) {
      lines.push(`Origin: ${probe.origin}${probe.isEmbedded ? " (inside iframe)" : ""}`);
    }
    lines.push(`navigator.gpu: ${probe.hasNavigatorGpu ? "present" : "missing"}`);

    if (probe.defaultAdapter) {
      if (probe.defaultAdapter.ok) {
        const info = probe.defaultAdapter.info || {
          vendor: "",
          architecture: "",
          device: "",
          description: "",
          isFallbackAdapter: false
        };
        const desc = [info.vendor, info.architecture, info.device, info.description]
          .filter(Boolean)
          .join(" / ");
        lines.push(
          `Default adapter: ok${desc ? ` (${desc})` : ""}${info.isFallbackAdapter ? " [fallback]" : ""}`
        );
        const f16 = probe.defaultAdapter.features;
        const f16Label = f16?.shaderF16
          ? f16.shaderF16Usable === false
            ? `advertised but blocked${f16.shaderF16Error ? ` (${f16.shaderF16Error})` : ""}`
            : f16.shaderF16Usable === true
              ? "yes (shader verified)"
              : "yes"
          : "no";
        lines.push(`shader-f16: ${f16Label} (${f16?.featureCount ?? 0} features)`);
        if (probe.defaultAdapter.limits) {
          lines.push(
            `Limits: maxBufferSize=${formatMb(probe.defaultAdapter.limits.maxBufferSize)}, ` +
              `maxStorageBinding=${formatMb(probe.defaultAdapter.limits.maxStorageBufferBindingSize)}, ` +
              `maxWorkgroupInvocations=${probe.defaultAdapter.limits.maxComputeInvocationsPerWorkgroup ?? "n/a"}`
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
      lines.push(
        `requestDevice(): ${probe.deviceCheck.ok ? "ok" : `failed (${probe.deviceCheck.error})`}`
      );
    }

    if (probe.userAgent) lines.push(`UA: ${probe.userAgent}`);
    if (Array.isArray(probe.hints) && probe.hints.length) {
      lines.push("");
      lines.push("Checks:");
      for (const hint of probe.hints) lines.push(`- ${hint}`);
    }
  }

  if (failure?.errorStack) {
    lines.push("");
    lines.push("Stack:");
    lines.push(failure.errorStack);
  }

  return lines.join("\n");
}
