import { esc } from "./html.js";
import { getIconSvg } from "./icons.js";
import { formatRelativeTime } from "./preferences.js";
import { downloadText } from "./storage.js";
import {
  buildStorageBackupJson,
  formatBytes,
  inspectLocalStorageEntries,
  inspectModelCaches,
  purgeModelFromStorage
} from "./storage-inspector.js";

export function mountStorageSettings({
  container,
  notify = null,
  onChanged = null
}) {
  let activeInspectKey = null;

  async function render() {
    if (!container) return;
    const ls = inspectLocalStorageEntries();
    const modelReport = await inspectModelCaches();
    const downloadedCount = modelReport.models.filter(m => m.isDownloaded).length;

    const quotaLine = modelReport.storageEstimate
      ? `${formatBytes(modelReport.storageEstimate.usage)} origin cache used${modelReport.storageEstimate.quota ? ` of ${formatBytes(modelReport.storageEstimate.quota)}` : ""}`
      : modelReport.cacheAvailable
        ? "Browser Cache API available"
        : "Cache API unavailable in this context";

    const modelsHtml = modelReport.models.map(m => {
      const statusText = m.isDownloaded
        ? `Downloaded${m.dtype ? ` · ${m.dtype}` : ""}${m.bytes > 0 ? ` · ${formatBytes(m.bytes)}` : ""}${m.cachedFiles ? ` · ${m.cachedFiles} files` : ""}${m.lastUsedAt ? ` · Used ${formatRelativeTime(m.lastUsedAt)}` : ""}`
        : "Not downloaded";

      return `
        <div class="storage-row">
          <div class="storage-row-main">
            <div class="storage-row-title">
              <strong>${esc(m.label)}</strong>
              <code class="storage-key-code">${esc(m.id)}</code>
            </div>
            <div class="muted tabular">${esc(statusText)}</div>
          </div>
          <div class="row">
            ${m.isDownloaded
              ? `<button type="button" class="ghost sm danger-ghost model-purge-btn" data-model-id="${esc(m.id)}">Remove Cache</button>`
              : `<span class="muted">On demand</span>`}
          </div>
        </div>
      `;
    }).join("");

    const entriesHtml = ls.entries.length
      ? ls.entries.map(entry => {
          let prettyRaw = entry.raw;
          try {
            prettyRaw = JSON.stringify(JSON.parse(entry.raw), null, 2);
          } catch {
            // Keep string raw if not JSON.
          }
          const isOpen = activeInspectKey === entry.key;
          return `
            <div class="storage-key-card">
              <div class="storage-row">
                <div class="storage-row-main">
                  <div class="storage-row-title">
                    <strong>${esc(entry.label)}</strong>
                    <span class="muted">${esc(entry.scope)}</span>
                    <code class="storage-key-code">${esc(entry.key)}</code>
                  </div>
                  <div class="muted tabular">${esc(entry.summary)} · ${esc(formatBytes(entry.bytes))}</div>
                </div>
                <div class="row">
                  <button type="button" class="ghost sm ls-inspect-btn" data-ls-key="${esc(entry.key)}" aria-expanded="${isOpen ? "true" : "false"}">${isOpen ? "Hide" : "Inspect"}</button>
                  <button type="button" class="ghost sm danger-ghost ls-del-btn" data-ls-key="${esc(entry.key)}">Delete</button>
                </div>
              </div>
              ${isOpen ? `<pre class="storage-json-preview"><code>${esc(prettyRaw)}</code></pre>` : ""}
            </div>
          `;
        }).join("")
      : `<p class="muted m0">No keys stored in <code>localStorage</code> yet.</p>`;

    container.innerHTML = `
      <div class="storage-group grid">
        <div class="row row-between">
          <div>
            <strong>Downloaded In-Browser AI Models (${downloadedCount} / ${modelReport.models.length})</strong>
            <div class="muted tabular">${esc(quotaLine)}</div>
          </div>
          <button type="button" class="ghost sm storage-refresh-btn">
            <span class="btn-icon">${getIconSvg("refresh")}</span><span>Refresh</span>
          </button>
        </div>
        <div class="storage-list">${modelsHtml}</div>
      </div>

      <div class="storage-group grid">
        <div class="row row-between">
          <div>
            <strong>Local Storage Across Apps (${ls.totalKeys} key${ls.totalKeys === 1 ? "" : "s"} · ${esc(formatBytes(ls.totalBytes))})</strong>
            <div class="muted">Inspect, export, or remove individual keys used by Workspace and its apps.</div>
          </div>
          <div class="row">
            <button type="button" class="ghost sm ls-export-btn">
              <span class="btn-icon">${getIconSvg("download")}</span><span>Export Backup</span>
            </button>
          </div>
        </div>
        <div class="storage-list">${entriesHtml}</div>
      </div>
    `;

    container.querySelector(".storage-refresh-btn")?.addEventListener("click", () => {
      render();
    });

    container.querySelector(".ls-export-btn")?.addEventListener("click", () => {
      const json = buildStorageBackupJson();
      const stamp = new Date().toISOString().slice(0, 10);
      downloadText(`workspace-storage-${stamp}.json`, json, "application/json;charset=utf-8");
      notify?.({
        level: "success",
        title: "Storage exported",
        message: `Downloaded backup (${ls.totalKeys} key${ls.totalKeys === 1 ? "" : "s"}).`
      });
    });

    container.querySelectorAll(".model-purge-btn").forEach(btn => {
      btn.addEventListener("click", async () => {
        const modelId = btn.dataset.modelId;
        btn.disabled = true;
        const removed = await purgeModelFromStorage(modelId);
        notify?.({
          level: "info",
          title: "Model cache removed",
          message: removed > 0
            ? `Cleared ${removed} cached file(s) for ${modelId}.`
            : `Removed tracking entry for ${modelId}.`
        });
        await render();
        onChanged?.();
      });
    });

    container.querySelectorAll(".ls-inspect-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.lsKey;
        activeInspectKey = activeInspectKey === key ? null : key;
        render();
      });
    });

    container.querySelectorAll(".ls-del-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.lsKey;
        const prev = localStorage.getItem(key);
        localStorage.removeItem(key);
        if (activeInspectKey === key) activeInspectKey = null;
        render();
        onChanged?.();
        notify?.({
          level: "warning",
          title: `Removed "${key}"`,
          message: "Deleted key from browser localStorage.",
          actionLabel: prev !== null ? "Undo" : "",
          onAction: prev !== null ? () => {
            localStorage.setItem(key, prev);
            render();
            onChanged?.();
          } : null
        });
      });
    });
  }

  window.addEventListener("storage", () => {
    render();
  });

  render();

  return { refresh: render };
}
