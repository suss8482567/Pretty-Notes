import { esc } from "./html.js";
import { getIconSvg } from "./icons.js";
import { buildOllamaSetupCommands, isCrossProtocolLocalhost } from "./ollama-config.js";

function detectDefaultOs() {
  const ua = String(globalThis.navigator?.userAgent || "").toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("linux") && !ua.includes("android")) return "linux";
  return "macos";
}

export function mountOllamaGuide({ container, baseUrl = "", notify = null }) {
  if (!container) return;
  const pageOrigin = globalThis.location?.origin || "";
  const cmds = buildOllamaSetupCommands(pageOrigin);
  const httpsLocal = isCrossProtocolLocalhost(baseUrl, pageOrigin);
  let activeOs = detectDefaultOs();

  const wrap = document.createElement("details");
  wrap.className = "ollama-guide";

  function render() {
    const cmdText = cmds[activeOs];
    const osBtn = (key, label) =>
      `<button type="button" class="${activeOs === key ? "active" : ""}" data-ollama-os="${key}" aria-pressed="${activeOs === key ? "true" : "false"}">${label}</button>`;

    const isEmbedded = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    const httpsWarning = httpsLocal
      ? `<p class="ollama-note" role="note">This page is served over <strong>HTTPS</strong>${isEmbedded ? " inside a preview iframe" : ""}. ${isEmbedded ? `Open <a href="${esc(pageOrigin)}" target="_blank" rel="noopener">this app in its own tab</a> so Chromium can prompt for Local Network Access. ` : ""}Try <code>http://127.0.0.1:11434/v1</code> if <code>localhost</code> fails; Safari and Firefox may block local HTTP from HTTPS.</p>`
      : "";

    wrap.innerHTML = `
      <summary class="ollama-guide-summary">
        <span>How to set up local Ollama</span>
        <span class="muted">${esc(cmds.origin === "*" ? "Allow browser origin" : `Allow ${cmds.origin}`)}</span>
      </summary>
      <div class="ollama-guide-body">
        ${httpsWarning}
        <p class="muted m0">1. Pull a model if you have not yet: <code>${esc(cmds.pullModel)}</code></p>
        <div class="row row-between">
          <p class="muted m0">2. Allow this app in <code>OLLAMA_ORIGINS</code> and restart Ollama:</p>
          <div class="seg ollama-os-tabs" role="group" aria-label="Operating system">
            ${osBtn("macos", "macOS")}
            ${osBtn("linux", "Linux")}
            ${osBtn("windows", "Windows")}
          </div>
        </div>
        <div class="ollama-cmd-block">
          <pre class="storage-json-preview ollama-cmd"><code>${esc(cmdText)}</code></pre>
          <button type="button" class="ghost sm ollama-copy-btn" aria-label="Copy Ollama setup command">
            <span class="btn-icon">${getIconSvg("copy")}</span>
            <span>Copy</span>
          </button>
        </div>
        <p class="muted m0">3. Keep Base URL as <code>http://localhost:11434/v1</code> (bare <code>:11434</code> is normalized automatically) and click <strong>Fetch Models</strong> above.</p>
      </div>
    `;

    wrap.querySelectorAll("[data-ollama-os]").forEach(btn => {
      btn.addEventListener("click", () => {
        activeOs = btn.dataset.ollamaOs;
        render();
      });
    });

    wrap.querySelector(".ollama-copy-btn")?.addEventListener("click", async () => {
      const btn = wrap.querySelector(".ollama-copy-btn");
      try {
        await navigator.clipboard.writeText(cmdText);
        if (btn) btn.querySelector("span:last-child").textContent = "Copied";
        notify?.({
          level: "success",
          title: "Copied setup command",
          message: `Copied ${activeOs} Ollama command to clipboard.`,
          silentToast: true
        });
        setTimeout(() => {
          if (btn?.isConnected) btn.querySelector("span:last-child").textContent = "Copy";
        }, 1600);
      } catch {
        notify?.({
          level: "warning",
          title: "Clipboard unavailable",
          message: "Select and copy the command manually."
        });
      }
    });
  }

  render();
  container.appendChild(wrap);
}
