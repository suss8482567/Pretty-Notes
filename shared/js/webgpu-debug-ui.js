import { esc } from "./html.js";
import { getIconSvg } from "./icons.js";
import { formatRelativeTime } from "./preferences.js";
import {
  GLOBAL_KEYS,
  clearWebGpuLastError,
  loadWebGpuLastError
} from "./storage.js";
import { formatWebGpuReport, probeWebGPU } from "./webgpu-diagnostics.js";

function formatMb(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "Unavailable";
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function buildProbeRows(probe) {
  if (!probe) return [];
  const rows = [
    ["Status", probe.summary || probe.status, probe.status],
    ["Secure context", `${probe.secureContext ? "Yes" : "No"}${probe.protocol ? ` (${probe.protocol})` : ""}`],
    ["Origin", `${probe.origin || "Unknown"}${probe.isEmbedded ? " · inside iframe" : ""}`],
    ["navigator.gpu", probe.hasNavigatorGpu ? "Present" : "Missing"]
  ];

  if (probe.defaultAdapter) {
    if (probe.defaultAdapter.ok) {
      const info = probe.defaultAdapter.info || {};
      const desc = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(" / ");
      rows.push(["Default adapter", desc || `Available${info.isFallbackAdapter ? " (fallback)" : ""}`]);
      const f16 = probe.defaultAdapter.features;
      const f16Text = f16?.shaderF16
        ? (f16.shaderF16Usable === false
            ? `Advertised, blocked${f16.shaderF16Error ? ` (${f16.shaderF16Error})` : ""}`
            : f16.shaderF16Usable === true
              ? "Supported (verified)"
              : "Supported")
        : "Not supported";
      rows.push([
        "shader-f16",
        `${f16Text} (${f16?.featureCount ?? 0} features)`
      ]);
      if (probe.defaultAdapter.limits) {
        rows.push([
          "Key limits",
          `Buffer ${formatMb(probe.defaultAdapter.limits.maxBufferSize)} · Storage ${formatMb(probe.defaultAdapter.limits.maxStorageBufferBindingSize)} · Workgroup ${probe.defaultAdapter.limits.maxComputeInvocationsPerWorkgroup ?? "n/a"}`
        ]);
      }
    } else if (probe.defaultAdapter.error) {
      rows.push(["Default adapter", `Threw: ${probe.defaultAdapter.error}`]);
    } else {
      rows.push(["Default adapter", "Returned null"]);
    }
  }

  if (probe.fallbackAdapter) {
    rows.push([
      "Fallback adapter",
      probe.fallbackAdapter.ok
        ? "Available (software)"
        : probe.fallbackAdapter.error
          ? `Threw: ${probe.fallbackAdapter.error}`
          : "Returned null"
    ]);
  }

  if (probe.deviceCheck) {
    rows.push([
      "Device creation",
      probe.deviceCheck.ok ? "Succeeded" : `Failed: ${probe.deviceCheck.error}`
    ]);
  }

  return rows;
}

export function mountWebGpuDiagnostics({ container, notify = null, onChanged = null } = {}) {
  if (!container) return { refresh() {} };

  let lastError = loadWebGpuLastError();
  let liveProbe = null;
  let running = false;
  let copiedState = false;

  const details = document.createElement("details");
  details.className = "webgpu-diag";

  function getActiveReportText() {
    if (liveProbe) return formatWebGpuReport(liveProbe);
    if (lastError) return formatWebGpuReport(lastError);
    return "";
  }

  function renderSummaryRight() {
    if (running) return "Checking…";
    if (liveProbe?.status === "ok") return "Ready";
    if (liveProbe?.status === "error" || liveProbe?.status === "unavailable") return "Unavailable";
    if (lastError?.ts) {
      const ts = Date.parse(lastError.ts);
      return Number.isFinite(ts) ? `Last error ${formatRelativeTime(ts)}` : "Last error recorded";
    }
    return "On-demand check";
  }

  function render() {
    const activeProbe = liveProbe || lastError?.probe || null;
    const rows = buildProbeRows(activeProbe);
    const reportText = getActiveReportText();
    const hints = Array.isArray(activeProbe?.hints) ? activeProbe.hints : [];

    const rowsHtml = rows.length
      ? `<dl class="webgpu-diag-rows">${rows.map(([label, val, status]) => `
          <div class="webgpu-diag-row">
            <dt>${esc(label)}</dt>
            <dd${status ? ` class="webgpu-diag-status" data-status="${esc(status)}"` : ""}>${esc(val)}</dd>
          </div>
        `).join("")}</dl>`
      : `<p class="muted m0">Run a check to inspect WebGPU support, adapter details, and device creation in this browser.</p>`;

    const hintsHtml = hints.length
      ? `<ul class="webgpu-diag-hints">${hints.map(h => `<li>${esc(h)}</li>`).join("")}</ul>`
      : "";

    const errorMetaHtml = !liveProbe && lastError
      ? `<p class="muted m0">Showing last recorded error at stage <code>${esc(lastError.stage)}</code>: ${esc(lastError.errorMessage)}</p>`
      : "";

    const reportHtml = reportText
      ? `<pre class="webgpu-diag-report"><code>${esc(reportText)}</code></pre>`
      : "";

    details.innerHTML = `
      <summary class="webgpu-diag-summary">
        <span class="webgpu-diag-summary-left">WebGPU diagnostics</span>
        <span class="muted">${esc(renderSummaryRight())}</span>
      </summary>
      <div class="webgpu-diag-body">
        <div class="webgpu-diag-actions">
          <button type="button" class="ghost sm" id="webgpuRunCheckBtn"${running ? " disabled" : ""}>
            <span class="btn-icon">${getIconSvg("refresh")}</span>
            <span>${running ? "Checking…" : "Run Check"}</span>
          </button>
          ${reportText ? `
            <button type="button" class="ghost sm" id="webgpuCopyReportBtn">
              <span class="btn-icon">${getIconSvg("copy")}</span>
              <span>${copiedState ? "Copied" : "Copy Report"}</span>
            </button>
          ` : ""}
          ${lastError ? `<button type="button" class="ghost sm" id="webgpuClearErrorBtn">Clear Last Error</button>` : ""}
        </div>
        ${errorMetaHtml}
        ${rowsHtml}
        ${hintsHtml}
        ${reportHtml}
      </div>
    `;

    details.querySelector("#webgpuRunCheckBtn")?.addEventListener("click", async () => {
      if (running) return;
      running = true;
      copiedState = false;
      render();
      try {
        liveProbe = await probeWebGPU({ timeoutMs: 3000, checkDevice: true });
      } catch (err) {
        liveProbe = {
          ts: new Date().toISOString(),
          secureContext: Boolean(globalThis.isSecureContext),
          hasNavigatorGpu: Boolean(globalThis.navigator?.gpu),
          status: "error",
          summary: String(err?.message || err || "Probe failed"),
          hints: []
        };
      } finally {
        running = false;
        render();
      }
    });

    details.querySelector("#webgpuCopyReportBtn")?.addEventListener("click", async () => {
      const text = getActiveReportText();
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        copiedState = true;
        render();
        setTimeout(() => {
          copiedState = false;
          if (details.isConnected) render();
        }, 1500);
      } catch {
        notify?.({
          level: "warning",
          title: "Clipboard unavailable",
          message: "Select and copy the diagnostic report manually."
        });
      }
    });

    details.querySelector("#webgpuClearErrorBtn")?.addEventListener("click", () => {
      clearWebGpuLastError();
      lastError = null;
      copiedState = false;
      render();
      onChanged?.();
    });
  }

  window.addEventListener("storage", e => {
    if (e.key === GLOBAL_KEYS.webgpuLastError) {
      lastError = loadWebGpuLastError();
      render();
    }
  });

  render();
  container.appendChild(details);

  return {
    refresh() {
      lastError = loadWebGpuLastError();
      render();
    }
  };
}
