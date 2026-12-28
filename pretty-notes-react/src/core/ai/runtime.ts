import { TF, WEBGPU_MODELS } from "./constants.ts";
import { buildLayaLoadCandidates, getLayaDisplayLabel, getLayaSignature } from "./laya-config.ts";
import { createLayaRunner } from "./laya-router.ts";
import type { LayaClassifier } from "./laya-router.ts";
import { callOpenAICompat, checkAborted, raceWithAbort } from "./openai-compat.ts";
import { buildAutoRoutingQuestions, pickAutoModel } from "./routing.ts";
import { createThinkFilter } from "./streaming.ts";
import type { StreamTokenCallback } from "./streaming.ts";
import {
  captureWebGpuFailure,
  detectWebGpuF16,
  ensureWebGpuFailureCaptured,
  getErrorDebugDetails,
  getWebGPUInfo,
  lookupCapturedReport,
  resetF16ProbeCache,
  runWithF16Fallback,
  tryCandidates
} from "./webgpu-capture.ts";
import { isWebGpuError } from "./webgpu-diagnostics.ts";
import type { GpuAdapterLike } from "./webgpu-diagnostics.ts";
import { loadLayaConfigState, recordDownloadedModel } from "../storage/adapter.ts";
import type { ProvidersMap, WebGpuModelKey } from "../storage/keys.ts";

export { buildAutoRoutingQuestions, formatAiError, getBackendDisplayLabel, pickAutoModel } from "./routing.ts";
export { callOpenAICompat, checkAborted, raceWithAbort } from "./openai-compat.ts";
export { ensureWebGpuFailureCaptured, getErrorDebugDetails, getWebGPUInfo, resetF16ProbeCache };

type GenFn = (
  system: string,
  user: string,
  maxTokens: number,
  signal?: AbortSignal | null,
  onToken?: StreamTokenCallback | null
) => Promise<string>;

interface ActiveGenEntry {
  key: WebGpuModelKey;
  dispose: () => void | Promise<void>;
  fn: GenFn;
}

interface TransformersModule {
  AutoConfig: { from_pretrained(id: string): Promise<Record<string, unknown>> };
  AutoTokenizer: { from_pretrained(id: string, opts?: Record<string, unknown>): Promise<any> };
  AutoModel: { from_pretrained(id: string, opts?: Record<string, unknown>): Promise<any> };
  Qwen3_5ForCausalLM: { from_pretrained(id: string, opts?: Record<string, unknown>): Promise<any> };
  pipeline(task: string, id: string, opts?: Record<string, unknown>): Promise<any>;
  Tensor: new (dtype: string, data: BigInt64Array | Uint8Array, dims: number[]) => unknown;
  InterruptableStoppingCriteria?: new () => { interrupt(): void };
  TextStreamer?: new (tokenizer: any, opts: Record<string, unknown>) => unknown;
}

let classifierInstance: LayaClassifier | null = null;
let classifierPromise: Promise<LayaClassifier> | null = null;
let classifierDtype = "fp16";
let classifierSignature = "";
let classifierModelId = "";
let classifierLabel = "";
let activeGen: ActiveGenEntry | null = null;
const genLoadPromises = new Map<WebGpuModelKey, Promise<GenFn>>();
let tfPromise: Promise<TransformersModule> | null = null;

const getTF = (): Promise<TransformersModule> =>
  tfPromise || (tfPromise = import(/* @vite-ignore */ TF) as Promise<TransformersModule>);

function makeProgressTracker(
  prefix: string,
  onStatus?: (msg: string) => void,
  signal?: AbortSignal | null
) {
  const files: Record<string, [number, number]> = {};
  return {
    callback: (p: { status?: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status === "progress" && p.total && p.file) {
        files[p.file] = [p.loaded ?? 0, p.total];
        if (!signal?.aborted) {
          let loaded = 0;
          let total = 0;
          for (const [a, b] of Object.values(files)) {
            loaded += a;
            total += b;
          }
          onStatus?.(`${prefix} ${Math.round((100 * loaded) / total)}%`);
        }
      } else if (p.status === "done" && !signal?.aborted) {
        onStatus?.(`${prefix} ready…`);
      }
    },
    getStats: () => {
      const entries = Object.values(files);
      return {
        fileCount: entries.length,
        totalBytes: entries.reduce((sum, [, total]) => sum + (Number(total) || 0), 0)
      };
    }
  };
}

export async function loadClassifier(
  onStatus?: (msg: string) => void,
  signal: AbortSignal | null = null,
  options: { forceNonF16?: boolean; bypassF16Cache?: boolean } = {}
): Promise<LayaClassifier> {
  checkAborted(signal);
  const layaCfg = loadLayaConfigState();
  const effectiveDtype = options.forceNonF16 && layaCfg.dtype === "fp16" ? "fp32" : layaCfg.dtype;
  const desiredSig = getLayaSignature({ ...layaCfg, dtype: effectiveDtype });
  const modelId = layaCfg.modelId;
  const modelLabel = getLayaDisplayLabel(layaCfg);

  if (!options.forceNonF16 && classifierInstance && classifierSignature === desiredSig) {
    recordDownloadedModel({ id: classifierModelId, key: "classifier", label: classifierLabel, kind: "classifier", dtype: classifierDtype });
    return classifierInstance;
  }
  if (classifierInstance && (options.forceNonF16 || classifierSignature !== desiredSig)) {
    try { await classifierInstance.dispose?.(); } catch { /* ignore */ }
    classifierInstance = null;
    classifierSignature = "";
  }

  const safeStatus = (msg: string) => { if (!signal?.aborted) onStatus?.(msg); };
  if (options.forceNonF16 || !classifierPromise || classifierSignature !== desiredSig) {
    const tracker = makeProgressTracker("Downloading decision model", safeStatus, signal);
    const activeSig = desiredSig;
    classifierSignature = activeSig;
    classifierPromise = (async () => {
      safeStatus(`Loading ${modelLabel}…`);
      const T = await getTF();
      let hasGpu = false;
      let hasF16 = false;
      const gpu = (globalThis.navigator as { gpu?: { requestAdapter(): Promise<GpuAdapterLike | null> } })?.gpu;
      if (layaCfg.device !== "wasm" && gpu) {
        try {
          const adapter = await gpu.requestAdapter();
          hasGpu = Boolean(adapter);
          if (adapter && !options.forceNonF16) hasF16 = (await detectWebGpuF16(adapter, Boolean(options.bypassF16Cache))).supported;
        } catch { hasGpu = false; }
      }
      const candidates = buildLayaLoadCandidates({ device: layaCfg.device, dtype: effectiveDtype, hasGpu, hasF16 });
      const config = await T.AutoConfig.from_pretrained(modelId);
      const tokenizer = await T.AutoTokenizer.from_pretrained(modelId, { progress_callback: tracker.callback });
      const { result: model, dtype: usedDtype } = await tryCandidates(candidates, c =>
        T.AutoModel.from_pretrained(modelId, { config, dtype: c.dtype, device: c.device, progress_callback: tracker.callback })
      );
      const clf = createLayaRunner({ model, tokenizer, config, Tensor: T.Tensor });
      classifierDtype = usedDtype;
      classifierModelId = modelId;
      classifierLabel = modelLabel;
      recordDownloadedModel({ id: modelId, key: "classifier", label: modelLabel, kind: "classifier", dtype: usedDtype, ...tracker.getStats() });
      if (classifierSignature === activeSig) classifierInstance = clf;
      else await clf.dispose?.();
      classifierPromise = null;
      return clf;
    })().catch(async err => {
      if (classifierSignature === activeSig) {
        classifierPromise = null;
        classifierSignature = "";
      }
      if ((err as { name?: string })?.name !== "AbortError" && isWebGpuError(err)) {
        await captureWebGpuFailure("classifier-load", err);
      }
      throw err;
    });
  }
  return raceWithAbort(classifierPromise, signal);
}

function createInterruptibleStop(T: TransformersModule, signal?: AbortSignal | null) {
  if (!signal || !T.InterruptableStoppingCriteria) return null;
  try {
    const criteria = new T.InterruptableStoppingCriteria();
    const stop = () => { try { criteria.interrupt(); } catch { /* ignore */ } };
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
    return { criteria, cleanup: () => signal.removeEventListener("abort", stop) };
  } catch { return null; }
}

function createLocalStreamer(T: TransformersModule, tokenizer: unknown, onToken?: StreamTokenCallback | null, signal?: AbortSignal | null) {
  if (typeof onToken !== "function" || !tokenizer || !T.TextStreamer) return null;
  const filter = createThinkFilter();
  try {
    const streamer = new T.TextStreamer(tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (chunk: string) => {
        if (signal?.aborted || !chunk) return;
        const clean = filter.push(chunk);
        if (clean) onToken(clean, filter.getText());
      }
    });
    return {
      streamer,
      flush: () => {
        if (signal?.aborted) return;
        const clean = filter.flush();
        if (clean) onToken(clean, filter.getText());
      }
    };
  } catch { return null; }
}

export async function loadGen(
  key: WebGpuModelKey,
  signal?: AbortSignal | null,
  onStatus?: (msg: string) => void,
  options: { bypassCache?: boolean; bypassF16Cache?: boolean; tfLoader?: () => Promise<TransformersModule> } = {}
): Promise<GenFn> {
  checkAborted(signal);
  const tfLoader = typeof options.tfLoader === "function" ? options.tfLoader : getTF;
  const M = WEBGPU_MODELS[key];
  if (!options.bypassCache && activeGen?.key === key) {
    recordDownloadedModel({ id: M.id, key, label: M.label, kind: "webgpu" });
    return activeGen.fn;
  }
  const safeStatus = (msg: string) => { if (!signal?.aborted) onStatus?.(msg); };

  let task = options.bypassCache ? undefined : genLoadPromises.get(key);
  if (!task) {
    task = (async () => {
      const { hasF16 } = await getWebGPUInfo({ bypassF16Cache: Boolean(options.bypassF16Cache) });
      globalThis.navigator?.storage?.persist?.();
      if (activeGen && activeGen.key !== key) {
        safeStatus(`Unloading ${WEBGPU_MODELS[activeGen.key].label}…`);
        try { await activeGen.dispose(); } catch { /* ignore */ }
        activeGen = null;
      }
      safeStatus("Loading model library…");
      const T = await tfLoader();
      const dtypes = hasF16 ? ["q4f16", "q4"] : ["q4"];
      const tracker = makeProgressTracker(`Downloading ${M.label}`, safeStatus, signal);
      const recordReady = (dtype: string) =>
        recordDownloadedModel({ id: M.id, key, label: M.label, kind: "webgpu", dtype, ...tracker.getStats() });

      const loadModel = (dtypeList: readonly string[]) =>
        tryCandidates(dtypeList.map(dtype => ({ device: "webgpu", dtype })), c =>
          M.qwen
            ? T.Qwen3_5ForCausalLM.from_pretrained(M.id, {
                device: "webgpu",
                dtype: { embed_tokens: c.dtype, decoder_model_merged: c.dtype },
                progress_callback: tracker.callback
              })
            : T.pipeline("text-generation", M.id, {
                dtype: c.dtype,
                device: "webgpu",
                progress_callback: tracker.callback
              })
        );

      const tok = M.qwen ? await T.AutoTokenizer.from_pretrained(M.id) : null;
      const initial = await loadModel(dtypes);
      let current = initial.result;
      let usedDtype = initial.dtype;
      let retriedNonF16 = false;

      const runOnce = async (system: string, user: string, n: number, runSignal?: AbortSignal | null, onToken?: StreamTokenCallback | null) => {
        const stop = createInterruptibleStop(T, runSignal);
        const stream = createLocalStreamer(T, M.qwen ? tok : current.tokenizer, onToken, runSignal);
        try {
          const messages = [{ role: "system", content: system }, { role: "user", content: user }];
          if (M.qwen) {
            const inp = tok.apply_chat_template(messages, { add_generation_prompt: true, return_dict: true, enable_thinking: false });
            const out = await raceWithAbort(
              current.generate({ ...inp, max_new_tokens: n, do_sample: false, ...(stop ? { stopping_criteria: [stop.criteria] } : {}), ...(stream ? { streamer: stream.streamer } : {}) }),
              runSignal
            );
            stream?.flush();
            return tok.batch_decode((out as any).slice(null, [inp.input_ids.dims.at(-1), null]), { skip_special_tokens: true })[0]
              .replace(/<think>[\s\S]*?(<\/think>|$)/g, "");
          }
          const res = await raceWithAbort(
            current(messages, { max_new_tokens: n, do_sample: false, tokenizer_encode_kwargs: { enable_thinking: false }, ...(stop ? { stopping_criteria: [stop.criteria] } : {}), ...(stream ? { streamer: stream.streamer } : {}) }),
            runSignal
          );
          stream?.flush();
          return (res as any)[0].generated_text.at(-1).content as string;
        } finally {
          stop?.cleanup();
        }
      };

      const entry: ActiveGenEntry = {
        key,
        dispose: () => current.dispose?.(),
        fn: async (system, user, n, runSignal, onToken = null) => {
          checkAborted(runSignal);
          return runWithF16Fallback({
            getDtype: () => (retriedNonF16 ? "q4" : usedDtype),
            runOnce: () => runOnce(system, user, n, runSignal, onToken),
            reloadNonF16: async () => {
              retriedNonF16 = true;
              try { await current?.dispose?.(); } catch { /* ignore */ }
              const fallback = await loadModel(["q4"]);
              current = fallback.result;
              usedDtype = fallback.dtype;
              recordReady(usedDtype);
            },
            onStatus: safeStatus,
            onResetStream: typeof onToken === "function" ? () => onToken("", "") : undefined,
            stage: "inference",
            statusMsg: "Retrying without f16…"
          });
        }
      };

      recordReady(usedDtype);
      activeGen = entry;
      genLoadPromises.delete(key);
      return entry.fn;
    })().catch(async err => {
      genLoadPromises.delete(key);
      if ((err as { name?: string })?.name !== "AbortError" && !lookupCapturedReport(err)) {
        await captureWebGpuFailure("model-load", err);
      }
      throw err;
    });
    genLoadPromises.set(key, task);
  }
  return raceWithAbort(task, signal);
}

export async function routeModel(
  text: string,
  signal?: AbortSignal | null,
  onStatus?: (msg: string) => void
): Promise<WebGpuModelKey> {
  const layaCfg = loadLayaConfigState();
  const sample = text.slice(0, layaCfg.sampleChars);
  let clf = await loadClassifier(onStatus, signal);
  checkAborted(signal);
  if (!signal?.aborted) onStatus?.("Routing input…");

  const { taskLabels, questions } = buildAutoRoutingQuestions();
  const decided = await runWithF16Fallback({
    getDtype: () => classifierDtype,
    runOnce: () => raceWithAbort(clf.decide(sample, questions), signal),
    reloadNonF16: async () => {
      clf = await loadClassifier(onStatus, signal, { forceNonF16: true, bypassF16Cache: true });
    },
    onStatus: msg => { if (!signal?.aborted) onStatus?.(msg); },
    stage: "classifier-inference",
    statusMsg: "Retrying router without f16…"
  });

  const [langRes, trickyRes, taskRes] = decided;
  checkAborted(signal);
  const { key, detectedLanguage } = pickAutoModel({ text, langRes, trickyRes, taskRes, taskLabels, routingConfig: layaCfg });
  if (!signal?.aborted) onStatus?.(`Auto detected ${detectedLanguage} → selected ${WEBGPU_MODELS[key].label}…`);
  return key;
}

export async function resolveRunner({
  selectedBackend,
  providers,
  text,
  signal,
  onStatus,
  appTitle = "Workspace"
}: {
  selectedBackend: string;
  providers: ProvidersMap;
  text: string;
  signal?: AbortSignal | null;
  onStatus?: (msg: string) => void;
  appTitle?: string;
}) {
  checkAborted(signal);
  if (selectedBackend.startsWith("ext:")) {
    const p = providers[selectedBackend.slice(4)];
    if (!p) throw new Error("Selected external provider is not configured. Check Settings.");
    return {
      isExternal: true,
      label: `${p.name} (${p.model})`,
      run: (sys: string, usr: string, maxTok: number, onToken: StreamTokenCallback | null = null) =>
        callOpenAICompat(p, sys, usr, maxTok, signal, appTitle, onToken)
    };
  }
  let key: WebGpuModelKey | "auto" =
    selectedBackend in WEBGPU_MODELS ? (selectedBackend as WebGpuModelKey) : "auto";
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
    run: (sys: string, usr: string, maxTok: number, onToken: StreamTokenCallback | null = null) =>
      fn(sys, usr, maxTok, signal, onToken)
  };
}
