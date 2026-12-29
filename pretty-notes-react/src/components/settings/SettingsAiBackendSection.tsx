import { useEffect, useState } from "react";
import { CLASSIFIER_ID, WEBGPU_BACKEND_OPTIONS, WEBGPU_MODELS } from "../../core/ai/constants.ts";
import {
  LAYA_DEVICE_OPTIONS,
  LAYA_DTYPE_OPTIONS,
  LAYA_PRESET_MODELS,
  LAYA_SAMPLE_MAX,
  LAYA_SAMPLE_MIN,
  getLayaDisplayLabel,
  isCustomLayaModel
} from "../../core/ai/laya-config.ts";
import { formatWebGpuReport, probeWebGPU } from "../../core/ai/webgpu-diagnostics.ts";
import { clearWebGpuLastError, loadWebGpuLastError } from "../../core/storage/adapter.ts";
import type { WebGpuFailureRecord, WebGpuModelKey, WebGpuProbeSnapshot } from "../../core/storage/keys.ts";
import { formatRelativeTime } from "../../core/storage/preferences.ts";
import { useAi, useNotifications } from "../../state/index.ts";
import { Icon } from "../icons.tsx";

const WEBGPU_ROUTE_KEYS = Object.keys(WEBGPU_MODELS) as WebGpuModelKey[];

function formatMb(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "Unavailable";
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export function SettingsAiBackendSection({ onStorageMutated }: { onStorageMutated: () => void }) {
  const {
    providers,
    selectedBackend,
    layaConfig,
    setSelectedBackend,
    updateLayaConfig,
    resetLayaConfig
  } = useAi();
  const { notify } = useNotifications();

  const [modelInput, setModelInput] = useState(layaConfig.modelId);
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagRunning, setDiagRunning] = useState(false);
  const [liveProbe, setLiveProbe] = useState<WebGpuProbeSnapshot | null>(null);
  const [lastError, setLastError] = useState<WebGpuFailureRecord | null>(() => loadWebGpuLastError());
  const [copiedDiag, setCopiedDiag] = useState(false);

  useEffect(() => {
    setModelInput(layaConfig.modelId);
  }, [layaConfig.modelId]);

  const activeDeviceMeta = LAYA_DEVICE_OPTIONS.find(o => o.value === layaConfig.device)?.desc ?? "";
  const activeDtypeMeta = LAYA_DTYPE_OPTIONS.find(o => o.value === layaConfig.dtype)?.desc ?? "";
  const activeProbe = liveProbe ?? lastError?.probe ?? null;
  const reportText = liveProbe ? formatWebGpuReport(liveProbe) : lastError ? formatWebGpuReport(lastError) : "";

  const commitModelInput = () => {
    const clean = modelInput.trim() || CLASSIFIER_ID;
    setModelInput(clean);
    if (clean !== layaConfig.modelId) {
      updateLayaConfig({ modelId: clean });
      notify({
        level: "success",
        title: "Laya model updated",
        message: `${getLayaDisplayLabel({ ...layaConfig, modelId: clean })} will load on the next AI action.`,
        silentToast: true
      });
    }
  };

  const handleRunWebGpuCheck = async () => {
    if (diagRunning) return;
    setDiagRunning(true);
    setCopiedDiag(false);
    try {
      const snap = await probeWebGPU({ timeoutMs: 3000, checkDevice: true });
      setLiveProbe(snap);
    } catch (err) {
      setLiveProbe({
        ts: new Date().toISOString(),
        secureContext: Boolean(globalThis.isSecureContext),
        origin: globalThis.location?.origin || "",
        protocol: globalThis.location?.protocol || "",
        isEmbedded: false,
        userAgent: globalThis.navigator?.userAgent || "",
        hasNavigatorGpu: Boolean((globalThis.navigator as { gpu?: unknown } | undefined)?.gpu),
        defaultAdapter: null,
        fallbackAdapter: null,
        deviceCheck: null,
        status: "error",
        summary: String((err as { message?: string })?.message || err || "Probe failed"),
        hints: []
      });
    } finally {
      setDiagRunning(false);
    }
  };

  const handleCopyDiag = async () => {
    if (!reportText) return;
    try {
      await navigator.clipboard.writeText(reportText);
      setCopiedDiag(true);
      setTimeout(() => setCopiedDiag(false), 1600);
    } catch {
      notify({
        level: "warning",
        title: "Clipboard unavailable",
        message: "Select and copy the diagnostic report manually."
      });
    }
  };

  const lastErrorLabel = (() => {
    if (diagRunning) return "Checking…";
    if (liveProbe?.status === "ok") return "Ready";
    if (liveProbe?.status === "error" || liveProbe?.status === "unavailable") return "Unavailable";
    if (lastError?.ts) {
      const parsed = Date.parse(lastError.ts);
      return Number.isFinite(parsed) ? `Last error ${formatRelativeTime(parsed)}` : "Last error recorded";
    }
    return "On-demand check";
  })();

  return (
    <section
      id="sec-ai-backend"
      aria-labelledby="sec-ai-backend-heading"
      className="pt-8 border-t border-line scroll-mt-6"
    >
      <div className="mb-5">
        <h2 id="sec-ai-backend-heading" className="font-serif text-[20px] font-semibold tracking-tight text-ink">
          AI backend
        </h2>
        <p className="text-[13.5px] text-muted mt-1">
          Choose between in-browser WebGPU models, automatic Laya routing, or an external provider.
        </p>
      </div>

      {/* Default backend */}
      <div className="mb-7">
        <label htmlFor="pnr-default-backend" className="block text-[12.5px] font-semibold text-ink mb-2">
          Default AI Backend
        </label>
        <select
          id="pnr-default-backend"
          value={selectedBackend}
          onChange={e => {
            setSelectedBackend(e.target.value);
            notify({
              level: "success",
              title: "Default AI updated",
              message: "Saved default AI backend preference."
            });
          }}
          className="w-full max-w-md h-9 px-3 rounded-lg bg-panel-alt/55 border border-line text-[13.5px] text-ink focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
        >
          <optgroup label="In-Browser WebGPU">
            {WEBGPU_BACKEND_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="External / Local Servers">
            {Object.entries(providers).map(([key, p]) => {
              const ready = !p.needsKey || Boolean(p.apiKey);
              return (
                <option key={key} value={`ext:${key}`}>
                  {p.name}: {p.model || "unset"}
                  {ready ? "" : " (needs key)"}
                </option>
              );
            })}
          </optgroup>
        </select>
      </div>

      {/* Laya Decision Router */}
      <div className="pt-6 border-t border-line/70 grid gap-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-[15px] font-semibold text-ink">Laya Decision Router</h3>
            <p className="text-[13px] text-muted mt-0.5">
              Used by Auto routing, Diff Review auto cleanup, template matching, and layout header classification.
            </p>
            <p className="text-[12px] text-muted tabular-nums mt-1">
              {isCustomLayaModel(layaConfig) ? "Custom repo" : "Default"} · {layaConfig.device} · {layaConfig.dtype} · {layaConfig.sampleChars} chars sample
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetLayaConfig();
              notify({
                level: "info",
                title: "Laya defaults restored",
                message: "Reset Laya model ID, device, precision, and routing targets."
              });
            }}
            className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Reset Laya
          </button>
        </div>

        <div>
          <label htmlFor="pnr-laya-model-id" className="block text-[12.5px] font-semibold text-ink mb-2">
            Model Repository (Hugging Face ONNX)
          </label>
          <div className="flex items-center gap-2">
            <input
              id="pnr-laya-model-id"
              type="text"
              list="pnr-laya-presets"
              value={modelInput}
              onChange={e => setModelInput(e.target.value)}
              onBlur={commitModelInput}
              onKeyDown={e => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitModelInput();
                }
              }}
              placeholder={CLASSIFIER_ID}
              spellCheck={false}
              autoComplete="off"
              className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-panel-alt/55 border border-line font-mono text-[12.5px] text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
            />
            <datalist id="pnr-laya-presets">
              {LAYA_PRESET_MODELS.map(m => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </datalist>
            <button
              type="button"
              disabled={layaConfig.modelId === CLASSIFIER_ID && modelInput === CLASSIFIER_ID}
              onClick={() => {
                setModelInput(CLASSIFIER_ID);
                updateLayaConfig({ modelId: CLASSIFIER_ID });
                notify({ level: "info", title: "Laya model reset", message: `Restored ${CLASSIFIER_ID}.`, silentToast: true });
              }}
              className="h-9 px-3 rounded-lg text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              Use Default
            </button>
          </div>
          <p className="text-[12px] text-muted mt-1.5">
            Default: <code className="font-mono text-[11.5px]">{CLASSIFIER_ID}</code>. Reloads on the next AI action.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <fieldset className="border-0 p-0 m-0">
            <legend className="text-[12.5px] font-semibold text-ink mb-2">Compute Device</legend>
            <div className="grid grid-cols-3 gap-2">
              {LAYA_DEVICE_OPTIONS.map(opt => {
                const active = layaConfig.device === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateLayaConfig({ device: opt.value })}
                    className={`min-h-9 py-1.5 px-2.5 leading-tight rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer border ${
                      active
                        ? "bg-accent-soft text-accent border-accent/45"
                        : "bg-panel-alt/55 text-muted border-line hover:text-ink hover:bg-panel-hover/70"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[12px] text-muted mt-1.5">{activeDeviceMeta}</p>
          </fieldset>

          <fieldset className="border-0 p-0 m-0">
            <legend className="text-[12.5px] font-semibold text-ink mb-2">Quantization / Precision</legend>
            <div className="grid grid-cols-4 gap-2">
              {LAYA_DTYPE_OPTIONS.map(opt => {
                const active = layaConfig.dtype === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateLayaConfig({ dtype: opt.value })}
                    className={`min-h-9 py-1.5 px-2 leading-tight rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer border ${
                      active
                        ? "bg-accent-soft text-accent border-accent/45"
                        : "bg-panel-alt/55 text-muted border-line hover:text-ink hover:bg-panel-hover/70"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[12px] text-muted mt-1.5">{activeDtypeMeta}</p>
          </fieldset>
        </div>

        <div>
          <div className="flex items-center justify-between text-[12.5px] mb-1.5">
            <label htmlFor="pnr-laya-sample" className="font-semibold text-ink">
              Routing sample length
            </label>
            <span className="text-muted tabular-nums">{layaConfig.sampleChars} characters</span>
          </div>
          <input
            id="pnr-laya-sample"
            type="range"
            min={LAYA_SAMPLE_MIN}
            max={LAYA_SAMPLE_MAX}
            step={100}
            value={layaConfig.sampleChars}
            onChange={e => updateLayaConfig({ sampleChars: Number(e.target.value) })}
            className="w-full accent-accent cursor-pointer"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(
            [
              ["simpleModel", "Simple notes / memos"],
              ["complexModel", "Code, tables, other langs"],
              ["proseModel", "Prose (supported langs)"]
            ] as const
          ).map(([field, label]) => (
            <label key={field} className="block">
              <span className="block text-[12px] text-muted mb-1">{label}</span>
              <select
                value={layaConfig[field]}
                onChange={e => updateLayaConfig({ [field]: e.target.value as WebGpuModelKey })}
                className="w-full h-9 px-2.5 rounded-lg bg-panel-alt/55 border border-line text-[13px] text-ink focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer"
              >
                {WEBGPU_ROUTE_KEYS.map(key => (
                  <option key={key} value={key}>
                    {WEBGPU_MODELS[key].label} (WebGPU)
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </div>

      {/* On-demand WebGPU Diagnostics */}
      <details
        open={diagOpen}
        onToggle={e => setDiagOpen(e.currentTarget.open)}
        className="mt-6 pt-5 border-t border-line/70"
      >
        <summary className="list-none flex items-center justify-between gap-3 py-1 cursor-pointer text-[13.5px] font-medium text-ink hover:text-accent transition-colors">
          <span className="inline-flex items-center gap-2">
            <Icon name="chevronDown" className={`w-4 h-4 text-muted transition-transform ${diagOpen ? "rotate-180" : ""}`} />
            <span>WebGPU diagnostics</span>
          </span>
          <span className="text-[12px] text-muted tabular-nums">{lastErrorLabel}</span>
        </summary>

        <div className="mt-3 pl-4 border-l-2 border-line grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={diagRunning}
              onClick={() => void handleRunWebGpuCheck()}
              className="h-8 px-3 rounded-lg bg-panel-alt/70 hover:bg-panel-hover text-[12.5px] font-medium text-ink inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Icon name="refresh" className={`w-3.5 h-3.5 ${diagRunning ? "animate-spin" : ""}`} />
              <span>{diagRunning ? "Checking…" : "Run Check"}</span>
            </button>
            {reportText && (
              <button
                type="button"
                onClick={() => void handleCopyDiag()}
                className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Icon name="copy" className="w-3.5 h-3.5" />
                <span>{copiedDiag ? "Copied" : "Copy Report"}</span>
              </button>
            )}
            {lastError && (
              <button
                type="button"
                onClick={() => {
                  clearWebGpuLastError();
                  setLastError(null);
                  setCopiedDiag(false);
                  onStorageMutated();
                }}
                className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-muted hover:text-err hover:bg-err-soft/50 cursor-pointer"
              >
                Clear Last Error
              </button>
            )}
          </div>

          {!liveProbe && lastError && (
            <p className="text-[12.5px] text-muted">
              Showing last recorded error at stage <code className="font-mono text-[11.5px]">{lastError.stage}</code>: {lastError.errorMessage}
            </p>
          )}

          {activeProbe ? (
            <dl className="grid gap-1.5 text-[12.5px]">
              <div className="flex gap-3">
                <dt className="w-32 shrink-0 text-muted">Status</dt>
                <dd className={activeProbe.status === "ok" ? "text-ok font-medium" : "text-warn font-medium"}>
                  {activeProbe.summary || activeProbe.status}
                </dd>
              </div>
              <div className="flex gap-3">
                <dt className="w-32 shrink-0 text-muted">navigator.gpu</dt>
                <dd className="text-ink">{activeProbe.hasNavigatorGpu ? "Present" : "Missing"}</dd>
              </div>
              {activeProbe.defaultAdapter?.ok && (
                <div className="flex gap-3">
                  <dt className="w-32 shrink-0 text-muted">Limits</dt>
                  <dd className="text-ink tabular-nums">
                    Buffer {formatMb(activeProbe.defaultAdapter.limits?.maxBufferSize)} · Storage {formatMb(activeProbe.defaultAdapter.limits?.maxStorageBufferBindingSize)}
                  </dd>
                </div>
              )}
            </dl>
          ) : (
            <p className="text-[12.5px] text-muted">
              Run a check to inspect WebGPU support, adapter details, and shader-f16 verification in this browser.
            </p>
          )}

          {activeProbe?.hints && activeProbe.hints.length > 0 && (
            <ul className="list-disc pl-5 text-[12.5px] text-muted grid gap-1">
              {activeProbe.hints.map((hint, idx) => (
                <li key={idx}>{hint}</li>
              ))}
            </ul>
          )}

          {reportText && (
            <pre className="p-3 rounded-lg bg-panel-alt/65 font-mono text-[11.5px] text-ink overflow-x-auto max-h-48">
              <code>{reportText}</code>
            </pre>
          )}
        </div>
      </details>
    </section>
  );
}
