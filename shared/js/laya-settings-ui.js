import { CLASSIFIER_ID, WEBGPU_MODELS } from "./ai-constants.js";
import { esc } from "./html.js";
import {
  DEFAULT_LAYA_CONFIG,
  LAYA_DEVICE_OPTIONS,
  LAYA_DTYPE_OPTIONS,
  LAYA_PRESET_MODELS,
  LAYA_SAMPLE_MAX,
  LAYA_SAMPLE_MIN,
  getLayaDisplayLabel,
  isCustomLayaModel,
  normalizeLayaConfig
} from "./laya-config.js";
import { GLOBAL_KEYS, loadLayaConfigState, saveJSON } from "./storage.js";

function webGpuOptionsHtml(selectedKey) {
  return Object.entries(WEBGPU_MODELS)
    .map(([key, m]) => `<option value="${esc(key)}"${key === selectedKey ? " selected" : ""}>${esc(m.label)} (WebGPU)</option>`)
    .join("");
}

export function mountLayaSettings({
  container,
  resetBtn = null,
  notify = null,
  onChanged = null
}) {
  let config = loadLayaConfigState();

  function save(next, toastTitle = "Laya settings saved") {
    config = normalizeLayaConfig(next);
    saveJSON(GLOBAL_KEYS.layaConfig, config);
    onChanged?.(config);
    renderSummary();
    if (toastTitle) {
      notify?.({
        level: "success",
        title: toastTitle,
        message: `${getLayaDisplayLabel(config)} · ${config.device} · ${config.dtype}.`,
        silentToast: true
      });
    }
  }

  function renderSummary() {
    const el = container?.querySelector("#layaActiveSummary");
    if (!el) return;
    const custom = isCustomLayaModel(config);
    el.textContent = `${custom ? "Custom repo" : "Default"} · ${config.device} · ${config.dtype} · ${config.sampleChars} chars sample`;
  }

  function render() {
    if (!container) return;

    const presetsHtml = LAYA_PRESET_MODELS.map(m => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join("");
    const deviceBtns = LAYA_DEVICE_OPTIONS.map(opt => `
      <button type="button" class="choice-btn" data-laya-device="${esc(opt.value)}" aria-pressed="${config.device === opt.value ? "true" : "false"}">
        <span>${esc(opt.label)}</span>
      </button>
    `).join("");

    const dtypeBtns = LAYA_DTYPE_OPTIONS.map(opt => `
      <button type="button" class="choice-btn" data-laya-dtype="${esc(opt.value)}" aria-pressed="${config.dtype === opt.value ? "true" : "false"}">
        <span>${esc(opt.label)}</span>
      </button>
    `).join("");

    const activeDeviceMeta = LAYA_DEVICE_OPTIONS.find(o => o.value === config.device)?.desc || "";
    const activeDtypeMeta = LAYA_DTYPE_OPTIONS.find(o => o.value === config.dtype)?.desc || "";

    container.innerHTML = `
      <div class="laya-head-row">
        <div>
          <strong class="laya-title">Laya Decision Router</strong>
          <p class="muted m0">Used by Auto routing, Diff Review auto cleanup, template matching, and layout header classification.</p>
        </div>
        <span id="layaActiveSummary" class="muted tabular"></span>
      </div>

      <fieldset class="pref-group">
        <legend>Model Repository (Hugging Face ONNX)</legend>
        <div class="row">
          <input
            type="text"
            id="layaModelIdInput"
            class="field-grow"
            list="layaModelPresets"
            value="${esc(config.modelId)}"
            placeholder="${esc(CLASSIFIER_ID)}"
            aria-label="Laya model Hugging Face ID"
            spellcheck="false"
            autocomplete="off"
          >
          <datalist id="layaModelPresets">${presetsHtml}</datalist>
          <button type="button" class="ghost sm" id="layaUseDefaultModelBtn"${config.modelId === CLASSIFIER_ID ? " disabled" : ""}>Use Default</button>
        </div>
        <p class="muted m0">Default: <code>${esc(CLASSIFIER_ID)}</code>. Switching models reloads Laya on the next AI action.</p>
      </fieldset>

      <fieldset class="pref-group">
        <legend>Compute Device</legend>
        <div class="choice-grid">${deviceBtns}</div>
        <p class="muted m0" id="layaDeviceHint">${esc(activeDeviceMeta)}</p>
      </fieldset>

      <fieldset class="pref-group">
        <legend>Quantization / Precision (dtype)</legend>
        <div class="choice-grid cols-4">${dtypeBtns}</div>
        <p class="muted m0" id="layaDtypeHint">${esc(activeDtypeMeta)}</p>
      </fieldset>

      <fieldset class="pref-group">
        <legend>Auto-Routing Input &amp; Target Models</legend>
        <div class="row row-between">
          <label for="layaSampleRange" class="field-label">Routing sample length</label>
          <span id="layaSampleValue" class="muted tabular">${config.sampleChars} characters</span>
        </div>
        <input
          type="range"
          id="layaSampleRange"
          class="laya-range"
          min="${LAYA_SAMPLE_MIN}"
          max="${LAYA_SAMPLE_MAX}"
          step="100"
          value="${config.sampleChars}"
          aria-label="Routing sample length in characters"
        >
        <div class="laya-routes-grid">
          <label class="laya-route-field">
            <span class="muted">Simple notes / quick memos</span>
            <select id="layaSimpleModel">${webGpuOptionsHtml(config.simpleModel)}</select>
          </label>
          <label class="laya-route-field">
            <span class="muted">Tricky code, tables, or other languages</span>
            <select id="layaComplexModel">${webGpuOptionsHtml(config.complexModel)}</select>
          </label>
          <label class="laya-route-field">
            <span class="muted">Tricky prose (supported languages)</span>
            <select id="layaProseModel">${webGpuOptionsHtml(config.proseModel)}</select>
          </label>
        </div>
      </fieldset>
    `;

    renderSummary();

    const modelInput = container.querySelector("#layaModelIdInput");
    const defaultBtn = container.querySelector("#layaUseDefaultModelBtn");
    modelInput?.addEventListener("change", () => {
      const nextId = modelInput.value.trim() || CLASSIFIER_ID;
      modelInput.value = nextId;
      if (defaultBtn) defaultBtn.disabled = nextId === CLASSIFIER_ID;
      save({ ...config, modelId: nextId }, "Laya model updated");
    });

    defaultBtn?.addEventListener("click", () => {
      if (modelInput) modelInput.value = CLASSIFIER_ID;
      defaultBtn.disabled = true;
      save({ ...config, modelId: CLASSIFIER_ID }, "Laya model reset");
    });

    container.querySelectorAll("[data-laya-device]").forEach(btn => {
      btn.addEventListener("click", () => {
        const device = btn.dataset.layaDevice;
        save({ ...config, device }, "Laya device updated");
        render();
      });
    });

    container.querySelectorAll("[data-laya-dtype]").forEach(btn => {
      btn.addEventListener("click", () => {
        const dtype = btn.dataset.layaDtype;
        save({ ...config, dtype }, "Laya precision updated");
        render();
      });
    });

    const sampleRange = container.querySelector("#layaSampleRange");
    const sampleValue = container.querySelector("#layaSampleValue");
    sampleRange?.addEventListener("input", () => {
      if (sampleValue) sampleValue.textContent = `${sampleRange.value} characters`;
    });
    sampleRange?.addEventListener("change", () => {
      save({ ...config, sampleChars: Number(sampleRange.value) });
    });

    container.querySelector("#layaSimpleModel")?.addEventListener("change", e => {
      save({ ...config, simpleModel: e.target.value });
    });
    container.querySelector("#layaComplexModel")?.addEventListener("change", e => {
      save({ ...config, complexModel: e.target.value });
    });
    container.querySelector("#layaProseModel")?.addEventListener("change", e => {
      save({ ...config, proseModel: e.target.value });
    });
  }

  resetBtn?.addEventListener("click", () => {
    save({ ...DEFAULT_LAYA_CONFIG }, "Laya defaults restored");
    render();
    notify?.({
      level: "info",
      title: "Laya defaults restored",
      message: "Reset Laya model ID, device, precision, and routing targets."
    });
  });

  window.addEventListener("storage", e => {
    if (e.key === GLOBAL_KEYS.layaConfig) {
      config = loadLayaConfigState();
      render();
      onChanged?.(config);
    }
  });

  render();

  return {
    refresh() {
      config = loadLayaConfigState();
      render();
    }
  };
}
