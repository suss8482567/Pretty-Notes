import { WEBGPU_BACKEND_OPTIONS } from "./ai-constants.js";
import { esc } from "./html.js";
import {
  buildProviderHeaders,
  diagnoseOllamaError,
  isOllamaProvider,
  normalizeProviderBaseUrl,
  pickDefaultFetchedModel,
  sanitizeApiKey
} from "./ollama-config.js";
import { mountOllamaGuide } from "./ollama-guide-ui.js";
import { GLOBAL_KEYS, loadProvidersState, loadSelectedBackend, saveJSON } from "./storage.js";

export function renderBackendOptions(selectEl, providers, selectedBackend) {
  if (!selectEl) return selectedBackend;
  selectEl.innerHTML = "";

  const grpLocal = document.createElement("optgroup");
  grpLocal.label = "In-Browser WebGPU";
  for (const opt of WEBGPU_BACKEND_OPTIONS) {
    const o = document.createElement("option");
    o.value = opt.value;
    o.textContent = opt.label;
    grpLocal.appendChild(o);
  }
  selectEl.appendChild(grpLocal);

  const grpExt = document.createElement("optgroup");
  grpExt.label = "External / Local Servers";
  for (const [k, p] of Object.entries(providers)) {
    const o = document.createElement("option");
    o.value = `ext:${k}`;
    const ready = !p.needsKey || !!p.apiKey;
    o.textContent = `${p.name}: ${p.model || "unset"}${ready ? "" : " (needs key)"}`;
    grpExt.appendChild(o);
  }
  selectEl.appendChild(grpExt);

  if ([...selectEl.options].some(o => o.value === selectedBackend)) {
    selectEl.value = selectedBackend;
    return selectedBackend;
  }
  selectEl.value = "auto";
  return "auto";
}

export function mountAiSettings({
  backendSelect = null,
  providerCardsContainer,
  notify = null,
  onChanged = null
}) {
  let providers = loadProvidersState();
  let selectedBackend = loadSelectedBackend();

  function syncBackendSelect() {
    selectedBackend = renderBackendOptions(backendSelect, providers, selectedBackend);
  }

  function renderCards() {
    if (!providerCardsContainer) return;
    providerCardsContainer.innerHTML = "";

    for (const [key, p] of Object.entries(providers)) {
      const ollama = isOllamaProvider(p);
      const isDefault = selectedBackend === `ext:${key}`;
      const ready = (!p.needsKey || !!p.apiKey) && !!p.model?.trim() && !!p.baseUrl?.trim();
      const statusText = isDefault
        ? "Active default"
        : ready
          ? "Ready"
          : p.needsKey && !p.apiKey
            ? "Needs API key"
            : "Needs model ID";

      const card = document.createElement("div");
      card.className = "provider-item grid";
      card.innerHTML = `
        <h4>
          <span>${esc(p.name)} <span class="muted tabular" style="font-weight:500">· ${esc(statusText)}</span></span>
          <button type="button" class="${isDefault ? "sm" : "ghost sm"} use-btn" aria-pressed="${isDefault ? "true" : "false"}">${isDefault ? "Default" : "Set as Default"}</button>
        </h4>
        <div class="row">
          <input type="url" class="p-url field-grow" value="${esc(p.baseUrl)}" placeholder="${ollama ? "http://localhost:11434/v1" : "Base URL (/v1)"}" aria-label="${esc(p.name)} Base URL">
          <input type="password" class="p-key field-grow-sm" value="${esc(p.apiKey || "")}" placeholder="${p.needsKey ? "API Key" : ollama ? "API Key (not needed locally)" : "API Key (optional)"}" aria-label="${esc(p.name)} API Key" autocomplete="off" spellcheck="false">
          <button type="button" class="ghost sm toggle-key-btn" aria-pressed="false" aria-label="Show ${esc(p.name)} API key">Show</button>
        </div>
        <div class="row">
          <input type="text" class="p-model field-grow" list="dl-${key}" value="${esc(p.model)}" placeholder="${ollama ? "qwen3:4b" : "Model ID"}" aria-label="${esc(p.name)} Model ID">
          <datalist id="dl-${key}"></datalist>
          <button type="button" class="ghost sm fetch-btn" aria-label="Fetch models for ${esc(p.name)}">Fetch Models</button>
        </div>
        <div class="muted p-msg" role="status" aria-live="polite"></div>
      `;

      const saveFields = () => {
        const rawUrl = card.querySelector(".p-url").value.trim();
        const normalizedUrl = normalizeProviderBaseUrl(rawUrl, { isOllama: ollama });
        p.baseUrl = normalizedUrl;
        card.querySelector(".p-url").value = normalizedUrl;
        const cleanedKey = sanitizeApiKey(card.querySelector(".p-key").value);
        p.apiKey = cleanedKey;
        card.querySelector(".p-key").value = cleanedKey;
        p.model = card.querySelector(".p-model").value.trim();
        saveJSON(GLOBAL_KEYS.providers, providers);
        syncBackendSelect();
        onChanged?.({ providers, selectedBackend });
      };

      const keyInput = card.querySelector(".p-key");
      const toggleKeyBtn = card.querySelector(".toggle-key-btn");
      toggleKeyBtn.onclick = () => {
        const reveal = keyInput.type === "password";
        keyInput.type = reveal ? "text" : "password";
        toggleKeyBtn.textContent = reveal ? "Hide" : "Show";
        toggleKeyBtn.setAttribute("aria-pressed", reveal ? "true" : "false");
        toggleKeyBtn.setAttribute("aria-label", `${reveal ? "Hide" : "Show"} ${p.name} API key`);
      };

      card.querySelectorAll("input").forEach(inp => {
        inp.onchange = () => {
          saveFields();
          renderCards();
        };
      });

      card.querySelector(".use-btn").onclick = () => {
        saveFields();
        selectedBackend = `ext:${key}`;
        saveJSON(GLOBAL_KEYS.backend, selectedBackend);
        syncBackendSelect();
        renderCards();
        onChanged?.({ providers, selectedBackend });
        notify?.({
          level: "success",
          title: "Default AI updated",
          message: `Switched default backend to ${p.name} (${p.model || "unset"}).`
        });
      };

      card.querySelector(".fetch-btn").onclick = async () => {
        saveFields();
        const msg = card.querySelector(".p-msg");
        const fetchBtn = card.querySelector(".fetch-btn");
        if (!p.baseUrl) {
          msg.textContent = "Enter a Base URL first.";
          return;
        }
        msg.textContent = "Fetching models…";
        fetchBtn.disabled = true;
        try {
          const headers = buildProviderHeaders(p, {
            isOllama: ollama,
            baseUrl: p.baseUrl,
            includeContentType: false,
            origin: globalThis.location?.origin || ""
          });
          const r = await fetch(`${p.baseUrl}/models`, { headers });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const data = await r.json();
          const ids = (data.data || data.models || []).map(m => m.id || m.name).filter(Boolean).slice(0, 80);
          const dl = card.querySelector(`#dl-${key}`);
          dl.innerHTML = ids.map(id => `<option value="${esc(id)}">`).join("");

          if (!ids.length) {
            msg.textContent = ollama
              ? "Connected to Ollama, but no models are installed. Run: ollama pull qwen3:4b"
              : "Connected, but no models were returned.";
            return;
          }

          const pick = pickDefaultFetchedModel(ids, p.model);
          if (pick.switched) {
            const prevModel = p.model;
            p.model = pick.model;
            card.querySelector(".p-model").value = pick.model;
            saveFields();
            msg.textContent = prevModel
              ? `Loaded ${ids.length} model(s). Switched from "${prevModel}" (not found) to "${pick.model}".`
              : `Loaded ${ids.length} model(s). Selected "${pick.model}".`;
          } else {
            msg.textContent = `Connected · ${ids.length} model(s) available.`;
          }
        } catch (err) {
          const isEmbedded = (() => {
            try {
              return window.self !== window.top;
            } catch {
              return true;
            }
          })();
          msg.textContent = ollama
            ? diagnoseOllamaError(err, p.baseUrl, globalThis.location?.origin || "", { isEmbedded })
            : `Failed: ${err.message}`;
        } finally {
          fetchBtn.disabled = false;
        }
      };

      if (ollama) {
        mountOllamaGuide({ container: card, baseUrl: p.baseUrl, notify });
      }

      providerCardsContainer.appendChild(card);
    }
  }

  if (backendSelect) {
    backendSelect.onchange = () => {
      selectedBackend = backendSelect.value;
      saveJSON(GLOBAL_KEYS.backend, selectedBackend);
      renderCards();
      onChanged?.({ providers, selectedBackend });
      notify?.({
        level: "success",
        title: "Default AI updated",
        message: "Shared default AI backend saved across workspace apps."
      });
    };
  }

  window.addEventListener("storage", e => {
    if (e.key === GLOBAL_KEYS.providers || e.key === GLOBAL_KEYS.backend) {
      providers = loadProvidersState();
      selectedBackend = loadSelectedBackend();
      syncBackendSelect();
      renderCards();
      onChanged?.({ providers, selectedBackend });
    }
  });

  syncBackendSelect();
  renderCards();

  return {
    refresh() {
      providers = loadProvidersState();
      selectedBackend = loadSelectedBackend();
      syncBackendSelect();
      renderCards();
    }
  };
}
