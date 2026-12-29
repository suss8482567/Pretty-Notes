import { useEffect, useState } from "react";
import {
  buildOllamaSetupCommands,
  buildProviderHeaders,
  diagnoseOllamaError,
  isCrossProtocolLocalhost,
  isOllamaProvider,
  normalizeProviderBaseUrl,
  pickDefaultFetchedModel,
  sanitizeApiKey
} from "../../core/ai/ollama-config.ts";
import type { ProviderConfig } from "../../core/storage/keys.ts";
import { useAi, useNotifications } from "../../state/index.ts";
import { Icon } from "../icons.tsx";

const PREFERRED_PROVIDER_ORDER = ["openrouter", "groq", "ollama", "llamacpp"] as const;

type OsKey = "macos" | "linux" | "windows";

function detectDefaultOs(): OsKey {
  const ua = String(globalThis.navigator?.userAgent || "").toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("linux") && !ua.includes("android")) return "linux";
  return "macos";
}

function OllamaSetupGuide({ baseUrl }: { baseUrl: string }) {
  const { notify } = useNotifications();
  const [open, setOpen] = useState(false);
  const [activeOs, setActiveOs] = useState<OsKey>(() => detectDefaultOs());
  const [copied, setCopied] = useState(false);

  const pageOrigin = globalThis.location?.origin || "";
  const cmds = buildOllamaSetupCommands(pageOrigin);
  const httpsLocal = isCrossProtocolLocalhost(baseUrl, pageOrigin);
  const cmdText = cmds[activeOs];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(cmdText);
      setCopied(true);
      notify({
        level: "success",
        title: "Copied setup command",
        message: `Copied ${activeOs} Ollama command to clipboard.`,
        silentToast: true
      });
      setTimeout(() => setCopied(false), 1600);
    } catch {
      notify({
        level: "warning",
        title: "Clipboard unavailable",
        message: "Select and copy the command manually."
      });
    }
  };

  return (
    <details
      open={open}
      onToggle={e => setOpen(e.currentTarget.open)}
      className="mt-3"
    >
      <summary className="list-none flex items-center justify-between gap-3 py-1 cursor-pointer text-[12.5px] font-medium text-muted hover:text-ink transition-colors">
        <span className="inline-flex items-center gap-1.5">
          <Icon name="chevronDown" className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
          <span>How to set up local Ollama</span>
        </span>
        <span className="text-[12px] text-muted">
          {cmds.origin === "*" ? "Allow browser origin" : `Allow ${cmds.origin}`}
        </span>
      </summary>

      <div className="mt-2.5 pl-4 border-l-2 border-line grid gap-2.5 text-[12.5px] text-muted">
        {httpsLocal && (
          <p className="text-warn" role="note">
            This page is served over HTTPS. Try <code className="font-mono text-[11.5px]">http://127.0.0.1:11434/v1</code> if <code className="font-mono text-[11.5px]">localhost</code> fails, and allow Local Network Access when prompted.
          </p>
        )}
        <p>
          1. Pull a model: <code className="font-mono text-[11.5px] text-ink">{cmds.pullModel}</code>
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>2. Allow this origin in <code className="font-mono text-[11.5px] text-ink">OLLAMA_ORIGINS</code>:</span>
          <div className="flex items-center gap-1" role="group" aria-label="Operating system">
            {(
              [
                ["macos", "macOS"],
                ["linux", "Linux"],
                ["windows", "Windows"]
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={activeOs === k}
                onClick={() => setActiveOs(k)}
                className={`h-7 px-2.5 rounded text-[12px] font-medium cursor-pointer transition-colors ${
                  activeOs === k ? "bg-accent-soft text-accent" : "text-muted hover:text-ink hover:bg-panel-hover"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-start gap-2">
          <pre className="flex-1 min-w-0 p-2.5 rounded-lg bg-panel-alt/65 font-mono text-[11.5px] text-ink overflow-x-auto">
            <code>{cmdText}</code>
          </pre>
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copy Ollama setup command"
            className="h-8 px-2.5 rounded-lg text-[12px] font-medium text-muted hover:text-ink hover:bg-panel-hover inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Icon name="copy" className="w-3.5 h-3.5" />
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>
    </details>
  );
}

function ProviderRow({
  providerKey,
  provider,
  isDefault,
  onSetDefault,
  onCommitFields
}: {
  providerKey: string;
  provider: ProviderConfig;
  isDefault: boolean;
  onSetDefault: () => void;
  onCommitFields: (patch: Partial<ProviderConfig>) => ProviderConfig;
}) {
  const { notify } = useNotifications();
  const isOllama = isOllamaProvider(provider);

  const [baseUrl, setBaseUrl] = useState(provider.baseUrl);
  const [apiKey, setApiKey] = useState(provider.apiKey || "");
  const [model, setModel] = useState(provider.model);
  const [showKey, setShowKey] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => {
    setBaseUrl(provider.baseUrl);
    setApiKey(provider.apiKey || "");
    setModel(provider.model);
  }, [provider.apiKey, provider.baseUrl, provider.model]);

  const commitAll = (): ProviderConfig => {
    const cleanUrl = normalizeProviderBaseUrl(baseUrl, { isOllama });
    const cleanKey = sanitizeApiKey(apiKey);
    const cleanModel = model.trim();
    setBaseUrl(cleanUrl);
    setApiKey(cleanKey);
    setModel(cleanModel);
    return onCommitFields({ baseUrl: cleanUrl, apiKey: cleanKey, model: cleanModel });
  };

  const ready = (!provider.needsKey || Boolean(apiKey.trim())) && Boolean(model.trim()) && Boolean(baseUrl.trim());
  const stateLabel = isDefault
    ? "Active default"
    : ready
      ? "Ready"
      : provider.needsKey && !apiKey.trim()
        ? "Needs API key"
        : "Needs model ID";

  const handleFetchModels = async () => {
    const committed = commitAll();
    if (!committed.baseUrl) {
      setStatusMsg("Enter a Base URL first.");
      return;
    }
    setFetching(true);
    setStatusMsg("Fetching models…");
    try {
      const headers = buildProviderHeaders(committed, {
        isOllama,
        baseUrl: committed.baseUrl,
        includeContentType: false,
        origin: globalThis.location?.origin || ""
      });
      const resp = await fetch(`${committed.baseUrl}/models`, { headers });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as {
        data?: Array<{ id?: string; name?: string }>;
        models?: Array<{ id?: string; name?: string }>;
      };
      const ids = (data.data || data.models || [])
        .map(m => m.id || m.name || "")
        .filter(Boolean)
        .slice(0, 80);
      setFetchedModels(ids);

      if (!ids.length) {
        setStatusMsg(
          isOllama
            ? "Connected to Ollama, but no models are installed. Run: ollama pull qwen3:4b"
            : "Connected, but no models were returned."
        );
        return;
      }

      const pick = pickDefaultFetchedModel(ids, committed.model);
      if (pick.switched) {
        const prev = committed.model;
        setModel(pick.model);
        onCommitFields({ model: pick.model });
        setStatusMsg(
          prev
            ? `Loaded ${ids.length} model(s). Switched from "${prev}" to "${pick.model}".`
            : `Loaded ${ids.length} model(s). Selected "${pick.model}".`
        );
      } else {
        setStatusMsg(`Connected · ${ids.length} model(s) available.`);
      }
    } catch (err) {
      const isEmbedded = (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();
      setStatusMsg(
        isOllama
          ? diagnoseOllamaError(err, committed.baseUrl, globalThis.location?.origin || "", { isEmbedded })
          : `Failed: ${(err as { message?: string })?.message || String(err)}`
      );
    } finally {
      setFetching(false);
    }
  };

  return (
    <div className="py-5 first:pt-2 last:pb-2">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h3 className="text-[14.5px] font-semibold text-ink inline-flex items-center gap-2">
            <span>{provider.name}</span>
            <span
              className={`text-[12px] font-normal ${
                isDefault ? "text-accent" : ready ? "text-ok" : "text-muted"
              }`}
            >
              · {stateLabel}
            </span>
          </h3>
        </div>

        <button
          type="button"
          aria-pressed={isDefault}
          onClick={() => {
            commitAll();
            onSetDefault();
            notify({
              level: "success",
              title: "Default AI updated",
              message: `Switched default backend to ${provider.name} (${model.trim() || "unset"}).`
            });
          }}
          className={`h-8 px-3 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            isDefault
              ? "bg-accent text-accent-ink"
              : "text-muted hover:text-ink hover:bg-panel-hover"
          }`}
        >
          {isDefault ? "Default" : "Set as Default"}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        <label className="block">
          <span className="block text-[11.5px] text-muted mb-1">Base URL</span>
          <input
            type="url"
            value={baseUrl}
            onChange={e => setBaseUrl(e.target.value)}
            onBlur={() => commitAll()}
            placeholder={isOllama ? "http://localhost:11434/v1" : "https://.../v1"}
            aria-label={`${provider.name} Base URL`}
            className="w-full h-9 px-3 rounded-lg bg-panel-alt/55 border border-line text-[13px] text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
          />
        </label>

        <div>
          <span className="block text-[11.5px] text-muted mb-1">API Key (browser localStorage only)</span>
          <div className="flex items-center gap-1.5">
            <input
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={e => {
                setApiKey(e.target.value);
                onCommitFields({ apiKey: sanitizeApiKey(e.target.value) });
              }}
              onBlur={() => commitAll()}
              placeholder={provider.needsKey ? "API Key" : isOllama ? "API Key (not needed locally)" : "API Key (optional)"}
              aria-label={`${provider.name} API Key`}
              autoComplete="off"
              spellCheck={false}
              className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-panel-alt/55 border border-line text-[13px] text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
            />
            <button
              type="button"
              aria-pressed={showKey}
              aria-label={`${showKey ? "Hide" : "Reveal"} key for ${provider.name}`}
              onClick={() => setShowKey(s => !s)}
              className="h-9 px-2.5 rounded-lg text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Icon name={showKey ? "eyeOff" : "eye"} className="w-3.5 h-3.5" />
              <span>{showKey ? "Hide" : "Show"}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex items-end gap-2">
        <label className="flex-1 min-w-0 block">
          <span className="block text-[11.5px] text-muted mb-1">Model Name</span>
          <input
            type="text"
            list={`pnr-dl-${providerKey}`}
            value={model}
            onChange={e => {
              setModel(e.target.value);
              onCommitFields({ model: e.target.value.trim() });
            }}
            onBlur={() => commitAll()}
            placeholder={isOllama ? "qwen3:4b" : "Model ID"}
            aria-label={`${provider.name} Model Name`}
            className="w-full h-9 px-3 rounded-lg bg-panel-alt/55 border border-line font-mono text-[12.5px] text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
          />
          <datalist id={`pnr-dl-${providerKey}`}>
            {fetchedModels.map(id => (
              <option key={id} value={id} />
            ))}
          </datalist>
        </label>

        <button
          type="button"
          disabled={fetching}
          onClick={() => void handleFetchModels()}
          className="h-9 px-3 rounded-lg bg-panel-alt/70 hover:bg-panel-hover text-[12.5px] font-medium text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          {fetching ? "Fetching…" : "Fetch Models"}
        </button>
      </div>

      {statusMsg && (
        <p role="status" aria-live="polite" className="text-[12.5px] text-muted mt-2">
          {statusMsg}
        </p>
      )}

      {isOllama && <OllamaSetupGuide baseUrl={baseUrl} />}
    </div>
  );
}

export function SettingsProvidersSection() {
  const { providers, selectedBackend, setSelectedBackend, updateProvider } = useAi();

  const orderedKeys = [
    ...PREFERRED_PROVIDER_ORDER.filter(k => Boolean(providers[k])),
    ...Object.keys(providers).filter(k => !(PREFERRED_PROVIDER_ORDER as readonly string[]).includes(k))
  ];

  return (
    <section
      id="sec-providers"
      aria-labelledby="sec-providers-heading"
      className="pt-8 border-t border-line scroll-mt-6"
    >
      <div className="mb-4">
        <h2 id="sec-providers-heading" className="font-serif text-[20px] font-semibold tracking-tight text-ink">
          Providers
        </h2>
        <p className="text-[13.5px] text-muted mt-1">
          Configure OpenRouter, Groq, Ollama, or llama.cpp endpoints. API keys are stored only in this browser&apos;s <code className="font-mono text-[12px]">localStorage</code> and never sent anywhere except your selected provider.
        </p>
      </div>

      <div className="divide-y divide-line">
        {orderedKeys.map(key => {
          const provider = providers[key];
          return (
            <ProviderRow
              key={key}
              providerKey={key}
              provider={provider}
              isDefault={selectedBackend === `ext:${key}`}
              onSetDefault={() => setSelectedBackend(`ext:${key}`)}
              onCommitFields={patch => {
                updateProvider(key, patch);
                return { ...provider, ...patch };
              }}
            />
          );
        })}
      </div>
    </section>
  );
}
