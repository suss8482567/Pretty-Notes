import {
  LFM3_OTHER_LANGUAGE_OPTION,
  LFM3_SUPPORTED_LANGUAGES,
  TF,
  WEBGPU_MODELS
} from "./ai-constants.js";
import {
  buildLayaLoadCandidates,
  getLayaDisplayLabel,
  getLayaSignature
} from "./laya-config.js";
import { createLayaRunner } from "./laya-router.js";
import {
  buildProviderHeaders,
  diagnoseOllamaError,
  isOllamaProvider,
  normalizeProviderBaseUrl,
  sanitizeApiKey,
  shouldRetryWithoutReasoningEffort
} from "./ollama-config.js";
import { loadLayaConfigState, recordDownloadedModel, saveWebGpuLastError } from "./storage.js";
import {
  buildWebGpuFailureRecord,
  formatWebGpuReport,
  isWebGpuError,
  probeWebGPU
} from "./webgpu-diagnostics.js";

let classifierInstance = null;
let classifierPromise = null;
let classifierDtype = "fp16";
let classifierSignature = "";
let classifierModelId = "";
let classifierLabel = "";
let activeGen = null;
const genLoadPromises = new Map();
let tfPromise = null;
const capturedReportByObj = new WeakMap();
let lastPrimitiveCapture = { key: "", report: "", ts: 0 };

function errorLookupKey(err) {
  return String(err?.message || err || "").trim();
}

function rememberCapturedReport(err, report) {
  if (!report) return;
  if (err && typeof err === "object") {
    capturedReportByObj.set(err, report);
    try {
      err.webgpuReport = report;
    } catch {
      // Ignore frozen or non-extensible error objects.
    }
    return;
  }
  const key = errorLookupKey(err);
  if (key) {
    lastPrimitiveCapture = { key, report, ts: Date.now() };
  }
}

function lookupCapturedReport(err) {
  if (!err) return "";
  if (typeof err === "object") {
    if (capturedReportByObj.has(err)) return capturedReportByObj.get(err) || "";
    if (typeof err.webgpuReport === "string" && err.webgpuReport.trim()) return err.webgpuReport;
    return "";
  }
  const key = errorLookupKey(err);
  if (key && lastPrimitiveCapture.key === key && Date.now() - lastPrimitiveCapture.ts < 30000) {
    return lastPrimitiveCapture.report;
  }
  return "";
}

function summarizeAttemptError(err) {
  const name = err?.name && err.name !== "Error" ? `${err.name}: ` : "";
  return `${name}${String(err?.message || err || "Unknown error").trim()}`.slice(0, 300);
}

export const checkAborted = signal => {
  if (signal?.aborted) throw new DOMException("Cancelled.", "AbortError");
};

export function raceWithAbort(promise, signal, onAbort = null) {
  if (!signal) return promise;
  if (signal.aborted) {
    try {
      onAbort?.();
    } catch {
      // Ignore abort hook errors.
    }
    return Promise.reject(new DOMException("Cancelled.", "AbortError"));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const handleAbort = () => {
      if (settled) return;
      settled = true;
      try {
        onAbort?.();
      } catch {
        // Ignore abort hook errors.
      }
      reject(new DOMException("Cancelled.", "AbortError"));
    };
    signal.addEventListener("abort", handleAbort, { once: true });
    Promise.resolve(promise).then(
      val => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", handleAbort);
        resolve(val);
      },
      err => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", handleAbort);
        reject(err);
      }
    );
  });
}

const getTF = () => tfPromise || (tfPromise = import(/* @vite-ignore */ TF));

function makeProgressTracker(prefix, onStatus, signal) {
  const files = {};
  return {
    callback: p => {
      if (p.status === "progress" && p.total) {
        files[p.file] = [p.loaded, p.total];
        if (!signal?.aborted) {
          let l = 0;
          let t = 0;
          for (const [a, b] of Object.values(files)) {
            l += a;
            t += b;
          }
          onStatus?.(`${prefix} ${Math.round((100 * l) / t)}%`);
        }
      } else if (p.status === "done" && !signal?.aborted) {
        onStatus?.(`${prefix} ready…`);
      }
    },
    getStats: () => {
      const entries = Object.values(files);
      const totalBytes = entries.reduce((sum, [, total]) => sum + (Number(total) || 0), 0);
      return { fileCount: entries.length, totalBytes };
    }
  };
}

function createInterruptibleStoppingCriteria(T, signal) {
  if (!signal || !T?.InterruptableStoppingCriteria) return null;
  try {
    const criteria = new T.InterruptableStoppingCriteria();
    const stop = () => {
      try {
        criteria.interrupt();
      } catch {
        // Ignore stopping criteria cleanup errors.
      }
    };
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
    return {
      criteria,
      cleanup: () => signal.removeEventListener("abort", stop)
    };
  } catch {
    return null;
  }
}

export async function loadClassifier(onStatus, signal = null) {
  checkAborted(signal);
  const layaCfg = loadLayaConfigState();
  const desiredSig = getLayaSignature(layaCfg);
  const modelId = layaCfg.modelId;
  const modelLabel = getLayaDisplayLabel(layaCfg);

  if (classifierInstance && classifierSignature === desiredSig) {
    recordDownloadedModel({
      id: classifierModelId,
      key: "classifier",
      label: classifierLabel,
      kind: "classifier",
      dtype: classifierDtype
    });
    return classifierInstance;
  }

  if (classifierInstance && classifierSignature !== desiredSig) {
    try {
      await classifierInstance.dispose?.();
    } catch {
      // Ignore disposal errors when switching Laya model.
    }
    classifierInstance = null;
    classifierSignature = "";
  }

  const safeStatus = msg => {
    if (!signal?.aborted) onStatus?.(msg);
  };

  if (!classifierPromise || classifierSignature !== desiredSig) {
    const tracker = makeProgressTracker("Downloading decision model", msg => safeStatus(msg), signal);
    const activeSig = desiredSig;
    classifierSignature = activeSig;
    classifierPromise = (async () => {
      safeStatus(`Loading ${modelLabel}…`);
      const T = await getTF();

      let hasGpu = false;
      let hasF16 = false;
      if (layaCfg.device !== "wasm" && navigator.gpu) {
        try {
          const adapter = await navigator.gpu.requestAdapter();
          hasGpu = Boolean(adapter);
          hasF16 = Boolean(adapter?.features.has("shader-f16"));
        } catch {
          hasGpu = false;
        }
      }

      const candidates = buildLayaLoadCandidates({
        device: layaCfg.device,
        dtype: layaCfg.dtype,
        hasGpu,
        hasF16
      });

      const config = await T.AutoConfig.from_pretrained(modelId);
      const tokenizer = await T.AutoTokenizer.from_pretrained(modelId, {
        progress_callback: tracker.callback
      });

      let model;
      let usedDtype = candidates[0].dtype;
      const attempts = [];
      for (let i = 0; i < candidates.length; i++) {
        try {
          usedDtype = candidates[i].dtype;
          model = await T.AutoModel.from_pretrained(modelId, {
            config,
            dtype: candidates[i].dtype,
            device: candidates[i].device,
            progress_callback: tracker.callback
          });
          break;
        } catch (e) {
          attempts.push({
            device: candidates[i].device,
            dtype: candidates[i].dtype,
            error: summarizeAttemptError(e)
          });
          if (i === candidates.length - 1) {
            e && typeof e === "object" && attempts.length && (e.__webgpuAttempts = attempts);
            throw e;
          }
        }
      }

      const clf = createLayaRunner({
        model,
        tokenizer,
        config,
        Tensor: T.Tensor
      });
      classifierDtype = usedDtype;
      classifierModelId = modelId;
      classifierLabel = modelLabel;

      const stats = tracker.getStats();
      recordDownloadedModel({
        id: modelId,
        key: "classifier",
        label: modelLabel,
        kind: "classifier",
        dtype: usedDtype,
        ...stats
      });
      if (classifierSignature === activeSig) {
        classifierInstance = clf;
      } else {
        await clf.dispose?.();
      }
      classifierPromise = null;
      return clf;
    })().catch(async e => {
      if (classifierSignature === activeSig) {
        classifierPromise = null;
        classifierSignature = "";
      }
      if (e?.name !== "AbortError" && isWebGpuError(e)) {
        const attempts = e && typeof e === "object" && Array.isArray(e.__webgpuAttempts) ? e.__webgpuAttempts : null;
        await captureWebGpuFailure("classifier-load", e, { attempts });
      }
      throw e;
    });
  }

  return raceWithAbort(classifierPromise, signal);
}

async function captureWebGpuFailure(stage, err, { attempts = null } = {}) {
  const safeAttempts = Array.isArray(attempts)
    ? attempts
    : (err && typeof err === "object" && Array.isArray(err.__webgpuAttempts) ? err.__webgpuAttempts : null);

  // Persist initial failure record synchronously before awaiting probeWebGPU so
  // pn_webgpu_last_error is never lost if probing hangs, fails, or is interrupted.
  let record = buildWebGpuFailureRecord({ stage, error: err, probe: null, attempts: safeAttempts });
  let report = formatWebGpuReport(record);
  saveWebGpuLastError(record);
  rememberCapturedReport(err, report);

  try {
    const probe = await probeWebGPU({ timeoutMs: 1500, checkDevice: false });
    record = buildWebGpuFailureRecord({ stage, error: err, probe, attempts: safeAttempts });
    report = formatWebGpuReport(record);
    saveWebGpuLastError(record);
    rememberCapturedReport(err, report);
  } catch (probeErr) {
    record = buildWebGpuFailureRecord({
      stage,
      error: err,
      probe: null,
      attempts: safeAttempts,
      probeError: String(probeErr?.message || probeErr || "")
    });
    report = formatWebGpuReport(record);
    saveWebGpuLastError(record);
    rememberCapturedReport(err, report);
  }

  try {
    if (globalThis.console?.groupCollapsed) {
      console.groupCollapsed(`[WebGPU] ${record.stage}: ${record.probe?.summary || record.errorMessage}`);
      console.info(report);
      console.groupEnd();
    }
  } catch {
    // Ignore console errors.
  }
  return report;
}

export function getErrorDebugDetails(err) {
  return lookupCapturedReport(err);
}

export async function ensureWebGpuFailureCaptured(stage, err) {
  if (!err || err?.name === "AbortError") return "";
  const existing = lookupCapturedReport(err);
  if (existing) return existing;
  if (isWebGpuError(err)) {
    return captureWebGpuFailure(stage, err);
  }
  return "";
}

export async function getWebGPUInfo() {
  if (!navigator.gpu) {
    const err = new Error("WebGPU isn't available in this browser (configure an external provider in Global Settings).");
    await captureWebGpuFailure("adapter-check", err);
    throw err;
  }
  let adapter = null;
  try {
    adapter = await navigator.gpu.requestAdapter();
  } catch (err) {
    await captureWebGpuFailure("adapter-check", err);
    throw err;
  }
  if (!adapter) {
    const err = new Error("No WebGPU adapter found.");
    await captureWebGpuFailure("adapter-check", err);
    throw err;
  }
  return { hasF16: adapter.features.has("shader-f16") };
}

export async function loadGen(key, signal, onStatus, options = {}) {
  checkAborted(signal);
  const tfLoader = typeof options.tfLoader === "function" ? options.tfLoader : getTF;
  const M = WEBGPU_MODELS[key];
  if (!options.bypassCache && activeGen?.key === key) {
    recordDownloadedModel({ id: M.id, key, label: M.label, kind: "webgpu" });
    return activeGen.fn;
  }

  const safeStatus = msg => {
    if (!signal?.aborted) onStatus?.(msg);
  };

  let task = options.bypassCache ? null : genLoadPromises.get(key);
  if (!task) {
    let lastAttempts = null;
    task = (async () => {
      const { hasF16 } = await getWebGPUInfo();
      navigator.storage?.persist?.();

      if (activeGen && activeGen.key !== key) {
        safeStatus(`Unloading ${WEBGPU_MODELS[activeGen.key].label}…`);
        try {
          await activeGen.dispose();
        } catch {
          // Ignore disposal errors when switching models.
        }
        activeGen = null;
      }

      safeStatus("Loading model library…");
      const T = await tfLoader();
      const dtypes = hasF16 ? ["q4f16", "q4"] : ["q4", "q4f16"];
      const tracker = makeProgressTracker(`Downloading ${M.label}`, msg => safeStatus(msg), signal);
      let usedDtype = dtypes[0];
      let entry;

      if (!M.qwen) {
        let g;
        const attempts = [];
        for (let i = 0; i < dtypes.length; i++) {
          try {
            usedDtype = dtypes[i];
            g = await T.pipeline("text-generation", M.id, {
              dtype: usedDtype,
              device: "webgpu",
              progress_callback: tracker.callback
            });
            break;
          } catch (e) {
            attempts.push({ device: "webgpu", dtype: usedDtype, error: summarizeAttemptError(e) });
            if (i === dtypes.length - 1) {
              if (e && typeof e === "object") {
                try {
                  e.__webgpuAttempts = attempts;
                } catch {
                  // Ignore frozen errors.
                }
              }
              lastAttempts = attempts;
              throw e;
            }
          }
        }
        entry = {
          key,
          dispose: () => g.dispose(),
          fn: async (system, user, n, runSignal) => {
            checkAborted(runSignal);
            const stop = createInterruptibleStoppingCriteria(T, runSignal);
            try {
              const genPromise = g(
                [{ role: "system", content: system }, { role: "user", content: user }],
                {
                  max_new_tokens: n,
                  do_sample: false,
                  tokenizer_encode_kwargs: { enable_thinking: false },
                  ...(stop ? { stopping_criteria: [stop.criteria] } : {})
                }
              );
              const res = await raceWithAbort(genPromise, runSignal);
              return res[0].generated_text.at(-1).content;
            } catch (err) {
              if (err?.name !== "AbortError") {
                await captureWebGpuFailure("inference", err, {
                  attempts: [{ device: "webgpu", dtype: usedDtype, error: summarizeAttemptError(err) }]
                });
              }
              throw err;
            } finally {
              stop?.cleanup();
            }
          }
        };
      } else {
        const tok = await T.AutoTokenizer.from_pretrained(M.id);
        let model;
        const attempts = [];
        for (let i = 0; i < dtypes.length; i++) {
          try {
            usedDtype = dtypes[i];
            model = await T.Qwen3_5ForCausalLM.from_pretrained(M.id, {
              device: "webgpu",
              dtype: { embed_tokens: usedDtype, decoder_model_merged: usedDtype },
              progress_callback: tracker.callback
            });
            break;
          } catch (e) {
            attempts.push({ device: "webgpu", dtype: usedDtype, error: summarizeAttemptError(e) });
            if (i === dtypes.length - 1) {
              if (e && typeof e === "object") {
                try {
                  e.__webgpuAttempts = attempts;
                } catch {
                  // Ignore frozen errors.
                }
              }
              lastAttempts = attempts;
              throw e;
            }
          }
        }
        entry = {
          key,
          dispose: () => model.dispose(),
          fn: async (system, user, n, runSignal) => {
            checkAborted(runSignal);
            const stop = createInterruptibleStoppingCriteria(T, runSignal);
            try {
              const inp = tok.apply_chat_template(
                [{ role: "system", content: system }, { role: "user", content: user }],
                { add_generation_prompt: true, return_dict: true, enable_thinking: false }
              );
              const genPromise = model.generate({
                ...inp,
                max_new_tokens: n,
                do_sample: false,
                ...(stop ? { stopping_criteria: [stop.criteria] } : {})
              });
              const out = await raceWithAbort(genPromise, runSignal);
              return tok.batch_decode(out.slice(null, [inp.input_ids.dims.at(-1), null]), { skip_special_tokens: true })[0]
                .replace(/<think>[\s\S]*?(<\/think>|$)/g, "");
            } catch (err) {
              if (err?.name !== "AbortError") {
                await captureWebGpuFailure("inference", err, {
                  attempts: [{ device: "webgpu", dtype: usedDtype, error: summarizeAttemptError(err) }]
                });
              }
              throw err;
            } finally {
              stop?.cleanup();
            }
          }
        };
      }

      const stats = tracker.getStats();
      recordDownloadedModel({
        id: M.id,
        key,
        label: M.label,
        kind: "webgpu",
        dtype: usedDtype,
        ...stats
      });

      activeGen = entry;
      genLoadPromises.delete(key);
      return entry.fn;
    })().catch(async e => {
      genLoadPromises.delete(key);
      if (e?.name !== "AbortError" && !lookupCapturedReport(e)) {
        await captureWebGpuFailure("model-load", e, { attempts: lastAttempts });
      }
      throw e;
    });

    genLoadPromises.set(key, task);
  }

  return raceWithAbort(task, signal);
}

export function buildAutoRoutingQuestions() {
  const langOptions = [...LFM3_SUPPORTED_LANGUAGES, LFM3_OTHER_LANGUAGE_OPTION];
  const taskLabels = [
    "code, technical syntax, or structured tabular data",
    "multi-paragraph prose, detailed notes, or mixed topics",
    "a brief list, short reminder, or quick memo"
  ];
  return {
    langOptions,
    taskLabels,
    questions: [
      {
        type: "choice",
        instructions: "Respond: what language is this?",
        options: langOptions,
        descriptions: {
          [LFM3_OTHER_LANGUAGE_OPTION]: "another language not listed"
        }
      },
      {
        type: "noul",
        instructions: "Is this document tricky?",
        descriptions: {
          true: "yes, it contains code, tables, technical syntax, dense multi-paragraph prose, mixed topics, or messy unformatted text that needs careful structuring",
          false: "no, it is a short, simple note, brief list, reminder, or quick memo"
        }
      },
      {
        type: "choice",
        instructions: "What kind of note is this?",
        options: taskLabels
      }
    ]
  };
}

export function pickAutoModel({ text, langRes, trickyRes, taskRes, taskLabels, routingConfig = null }) {
  const detectedLanguage = langRes?.labels?.[0] || LFM3_OTHER_LANGUAGE_OPTION;
  const supportsLFM3 = detectedLanguage !== LFM3_OTHER_LANGUAGE_OPTION;
  const isTricky = trickyRes ? trickyRes.labels?.[0] === "true" : true;
  const top = taskRes?.labels?.[0];
  const hasCodeOrTable = /```|\|.+\|/.test(text);

  const simpleKey = routingConfig?.simpleModel && WEBGPU_MODELS[routingConfig.simpleModel] ? routingConfig.simpleModel : "qwen08b";
  const complexKey = routingConfig?.complexModel && WEBGPU_MODELS[routingConfig.complexModel] ? routingConfig.complexModel : "qwen2b";
  const proseKey = routingConfig?.proseModel && WEBGPU_MODELS[routingConfig.proseModel] ? routingConfig.proseModel : "lfm3";

  let key = simpleKey;
  if (isTricky) {
    if (top === taskLabels[0] || hasCodeOrTable) {
      key = complexKey;
    } else {
      key = supportsLFM3 ? proseKey : complexKey;
    }
  }
  return { key, detectedLanguage, supportsLFM3, isTricky };
}

export async function routeModel(text, signal, onStatus) {
  const layaCfg = loadLayaConfigState();
  const sample = text.slice(0, layaCfg.sampleChars);
  const clf = await loadClassifier(onStatus, signal);
  checkAborted(signal);
  if (!signal?.aborted) onStatus?.("Routing input…");

  const { taskLabels, questions } = buildAutoRoutingQuestions();
  let decided;
  try {
    decided = await raceWithAbort(clf.decide(sample, questions), signal);
  } catch (err) {
    if (err?.name !== "AbortError" && isWebGpuError(err)) {
      await captureWebGpuFailure("classifier-inference", err);
    }
    throw err;
  }
  const [langRes, trickyRes, taskRes] = decided;
  checkAborted(signal);

  const { key, detectedLanguage } = pickAutoModel({
    text,
    langRes,
    trickyRes,
    taskRes,
    taskLabels,
    routingConfig: layaCfg
  });
  if (!signal?.aborted) {
    onStatus?.(`Auto detected ${detectedLanguage} → selected ${WEBGPU_MODELS[key].label}…`);
  }
  return key;
}

export async function callOpenAICompat(p, system, user, maxTokens, signal, appTitle = "Workspace") {
  checkAborted(signal);
  const cleanedKey = sanitizeApiKey(p.apiKey);
  if (p.needsKey && !cleanedKey) throw new Error(`Add your ${p.name} API key in Global Settings.`);
  if (!p.model?.trim()) throw new Error(`Set a model ID for ${p.name} in Global Settings.`);

  const isOllama = isOllamaProvider(p);
  const baseUrl = normalizeProviderBaseUrl(p.baseUrl, { isOllama });
  if (!baseUrl) throw new Error(`Set a Base URL for ${p.name} in Global Settings.`);

  const headers = buildProviderHeaders(
    { ...p, apiKey: cleanedKey },
    {
      isOllama,
      baseUrl,
      includeContentType: true,
      origin: globalThis.location?.origin || "",
      appTitle
    }
  );

  const endpoint = `${baseUrl}/chat/completions`;
  const body = {
    model: p.model.trim(),
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    temperature: 0.1,
    max_tokens: maxTokens
  };
  if (isOllama) body.reasoning_effort = "none";

  const send = payload => fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal
  });

  let res;
  try {
    res = await send(body);
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    if (isOllama) {
      const isEmbedded = (() => {
        try {
          return globalThis.window?.self !== globalThis.window?.top;
        } catch {
          return true;
        }
      })();
      throw new Error(diagnoseOllamaError(err, baseUrl, globalThis.location?.origin || "", { isEmbedded }));
    }
    throw err;
  }

  checkAborted(signal);
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    if (isOllama && "reasoning_effort" in body && shouldRetryWithoutReasoningEffort(res.status, txt)) {
      const retryBody = { ...body };
      delete retryBody.reasoning_effort;
      res = await send(retryBody);
      checkAborted(signal);
      if (!res.ok) {
        const retryTxt = await res.text().catch(() => "");
        throw new Error(`${p.name} HTTP ${res.status}${retryTxt ? `: ${retryTxt.slice(0, 140)}` : ""}`);
      }
    } else if (isOllama && (res.status === 403 || res.status === 404)) {
      throw new Error(diagnoseOllamaError(`HTTP ${res.status}`, baseUrl, globalThis.location?.origin || ""));
    } else {
      throw new Error(`${p.name} HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ""}`);
    }
  }
  const data = await raceWithAbort(res.json(), signal);
  checkAborted(signal);
  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
  return (data.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?(<\/think>|$)/g, "");
}

export async function resolveRunner({ selectedBackend, providers, text, signal, onStatus, appTitle = "Workspace" }) {
  checkAborted(signal);
  if (selectedBackend.startsWith("ext:")) {
    const key = selectedBackend.slice(4);
    const p = providers[key];
    if (!p) throw new Error("Selected external provider is not configured. Check Global Settings.");
    return {
      isExternal: true,
      label: `${p.name} (${p.model})`,
      run: (sys, usr, maxTok) => callOpenAICompat(p, sys, usr, maxTok, signal, appTitle)
    };
  }
  let key = selectedBackend;
  if (!WEBGPU_MODELS[key] && key !== "auto") {
    key = "auto";
  }
  // Check WebGPU availability before loading the Laya classifier so browsers
  // without WebGPU fail fast instead of falling back to WASM and hitting rate limits.
  await getWebGPUInfo();
  checkAborted(signal);
  if (key === "auto") {
    key = await routeModel(text, signal, onStatus);
    checkAborted(signal);
  }
  const fn = await loadGen(key, signal, onStatus);
  checkAborted(signal);
  return {
    isExternal: false,
    label: WEBGPU_MODELS[key].label,
    run: (sys, usr, maxTok) => fn(sys, usr, maxTok, signal)
  };
}

export function formatAiError(err) {
  const raw = String(err?.message || err || "").trim();
  const lower = raw.toLowerCase();
  if (lower.includes("ollama")) {
    return raw;
  }
  if (isWebGpuError(raw)) {
    return "Local AI needs WebGPU, which isn't available in this browser. Connect a provider in Global Settings.";
  }
  if (
    lower.includes("429") ||
    lower.includes("rate limit") ||
    lower.includes("too many requests")
  ) {
    return "AI model server is temporarily rate-limited. Wait a moment or connect a provider in Global Settings.";
  }
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("load failed") ||
    lower.includes("offline")
  ) {
    return "Couldn't reach the AI service. Check your connection or provider settings.";
  }
  if (lower.includes("api key") || lower.includes("401") || lower.includes("unauthorized")) {
    return "Your AI provider needs a valid API key in Global Settings.";
  }
  if (raw.includes("http://") || raw.includes("https://")) {
    return "AI request failed. Try again or check your provider in Global Settings.";
  }
  return raw || "AI request failed. Check Global Settings and try again.";
}

export function getBackendDisplayLabel(selectedBackend, providers = {}) {
  if (!selectedBackend || selectedBackend === "auto") return "Auto (WebGPU Router)";
  if (WEBGPU_MODELS[selectedBackend]) return `${WEBGPU_MODELS[selectedBackend].label} (WebGPU)`;
  if (selectedBackend.startsWith("ext:")) {
    const p = providers[selectedBackend.slice(4)];
    if (p) return `${p.name}: ${p.model || "unset"}`;
  }
  return "Auto (WebGPU Router)";
}
