import { useCallback, useEffect, useState } from "react";
import { clearWorkspaceStorage } from "../../core/storage/backup.ts";
import {
  formatBytes,
  inspectLocalStorageEntries,
  inspectModelCaches,
  purgeModelFromStorage
} from "../../core/storage/inspector.ts";
import type { ModelCacheSnapshot, StorageInspectorEntry } from "../../core/storage/inspector.ts";
import { formatRelativeTime } from "../../core/storage/preferences.ts";
import { useNotes, useNotifications } from "../../state/index.ts";
import { Icon } from "../icons.tsx";

export function SettingsStorageSection({
  refreshRevision,
  onStorageMutated
}: {
  refreshRevision: number;
  onStorageMutated: () => void;
}) {
  const { clearNotesData } = useNotes();
  const { notify } = useNotifications();

  const [lsEntries, setLsEntries] = useState<StorageInspectorEntry[]>([]);
  const [lsTotalBytes, setLsTotalBytes] = useState(0);
  const [models, setModels] = useState<ModelCacheSnapshot[]>([]);
  const [cacheAvailable, setCacheAvailable] = useState(false);
  const [storageEstimate, setStorageEstimate] = useState<{ usage: number; quota: number } | null>(null);
  const [inspectKey, setInspectKey] = useState<string | null>(null);
  const [purgingId, setPurgingId] = useState<string | null>(null);
  const [confirmScope, setConfirmScope] = useState<"notes" | "settings" | null>(null);

  const refresh = useCallback(async () => {
    try {
      const ls = inspectLocalStorageEntries();
      setLsEntries(ls.entries);
      setLsTotalBytes(ls.totalBytes);

      const modelReport = await inspectModelCaches();
      setModels(modelReport.models);
      setCacheAvailable(modelReport.cacheAvailable);
      setStorageEstimate(modelReport.storageEstimate);
    } catch (err) {
      notify({
        level: "error",
        title: "Could not inspect storage",
        message: err instanceof Error ? err.message : "Browser storage could not be read.",
        dedupeKey: "storage-inspect-error"
      });
    }
  }, [notify]);

  useEffect(() => {
    void refresh();
  }, [refresh, refreshRevision]);

  const downloadedCount = models.filter(m => m.isDownloaded).length;
  const quotaLine = storageEstimate
    ? `${formatBytes(storageEstimate.usage)} origin cache used${storageEstimate.quota ? ` of ${formatBytes(storageEstimate.quota)}` : ""}`
    : cacheAvailable
      ? "Browser Cache API available"
      : "Cache API unavailable in this context";

  const handlePurgeModel = async (modelId: string) => {
    setPurgingId(modelId);
    try {
      const removed = await purgeModelFromStorage(modelId);
      notify({
        level: "info",
        title: "Model cache removed",
        message:
          removed > 0
            ? `Cleared ${removed} cached file(s) for ${modelId}.`
            : `Removed tracking entry for ${modelId}.`
      });
      await refresh();
      onStorageMutated();
    } catch (err) {
      notify({
        level: "error",
        title: "Could not remove cache",
        message: err instanceof Error ? err.message : "Failed to clear cached model files."
      });
    } finally {
      setPurgingId(null);
    }
  };

  const handleDeleteKey = (key: string) => {
    let prev: string | null = null;
    try {
      if (typeof localStorage !== "undefined") {
        prev = localStorage.getItem(key);
        localStorage.removeItem(key);
      }
    } catch (err) {
      notify({
        level: "error",
        title: `Could not remove "${key}"`,
        message: err instanceof Error ? err.message : "Browser storage denied access."
      });
      return;
    }
    if (inspectKey === key) setInspectKey(null);
    void refresh();
    onStorageMutated();
    notify({
      level: "warning",
      title: `Removed "${key}"`,
      message: "Deleted key from browser localStorage.",
      action:
        prev !== null
          ? {
              label: "Undo",
              onClick: () => {
                try {
                  localStorage.setItem(key, prev);
                } catch (err) {
                  notify({
                    level: "error",
                    title: `Could not restore "${key}"`,
                    message: err instanceof Error ? err.message : "Browser storage is full or unavailable."
                  });
                  return;
                }
                void refresh();
                onStorageMutated();
              }
            }
          : undefined
    });
  };

  const handleConfirmClearNotes = () => {
    clearNotesData();
    setConfirmScope(null);
    void refresh();
  };

  const handleConfirmResetSettings = () => {
    clearWorkspaceStorage(typeof localStorage !== "undefined" ? localStorage : undefined, "settings");
    setConfirmScope(null);
    onStorageMutated();
    void refresh();
    notify({
      level: "info",
      title: "Settings reset",
      message: "Cleared appearance, AI backend, provider keys, and notification logs. Your notes were kept."
    });
  };

  const formatPrettyJson = (raw: string): string => {
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  };

  return (
    <section
      id="sec-storage"
      aria-labelledby="sec-storage-heading"
      className="pt-8 border-t border-line scroll-mt-6"
    >
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <h2 id="sec-storage-heading" className="font-serif text-[20px] font-semibold tracking-tight text-ink">
            Storage and models
          </h2>
          <p className="text-[13.5px] text-muted mt-1">
            Inspect downloaded AI model caches, view browser <code className="font-mono text-[12px]">localStorage</code> keys, or clear workspace data.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refresh()}
          className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Icon name="refresh" className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Model caches */}
      <div className="mb-7">
        <div className="mb-2.5">
          <h3 className="text-[14.5px] font-semibold text-ink">
            Downloaded In-Browser AI Models <span className="text-[12.5px] font-normal text-muted tabular-nums">({downloadedCount} / {models.length})</span>
          </h3>
          <p className="text-[12.5px] text-muted tabular-nums mt-0.5">{quotaLine}</p>
        </div>

        <div className="divide-y divide-line border-t border-line">
          {models.map(m => {
            const statusText = m.isDownloaded
              ? `Downloaded${m.dtype ? ` · ${m.dtype}` : ""}${m.bytes > 0 ? ` · ${formatBytes(m.bytes)}` : ""}${m.cachedFiles ? ` · ${m.cachedFiles} files` : ""}${m.lastUsedAt ? ` · Used ${formatRelativeTime(m.lastUsedAt)}` : ""}`
              : "Not downloaded";

            return (
              <div key={m.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-[13.5px] font-medium text-ink">{m.label}</span>
                    <code className="font-mono text-[11.5px] text-muted truncate">{m.id}</code>
                  </div>
                  <p className="text-[12px] text-muted tabular-nums mt-0.5">{statusText}</p>
                </div>

                <div className="shrink-0">
                  {m.isDownloaded ? (
                    <button
                      type="button"
                      disabled={purgingId === m.id}
                      onClick={() => void handlePurgeModel(m.id)}
                      className="h-8 px-2.5 rounded-lg text-[12.5px] font-medium text-err hover:bg-err-soft/60 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {purgingId === m.id ? "Removing…" : "Remove Cache"}
                    </button>
                  ) : (
                    <span className="text-[12px] text-muted">On demand</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* localStorage inspector */}
      <div className="pt-5 border-t border-line/70 mb-7">
        <div className="mb-2.5">
          <h3 className="text-[14.5px] font-semibold text-ink">
            Browser Local Storage <span className="text-[12.5px] font-normal text-muted tabular-nums">({lsEntries.length} keys · {formatBytes(lsTotalBytes)})</span>
          </h3>
          <p className="text-[12.5px] text-muted mt-0.5">
            Inspect or delete individual <code className="font-mono text-[11.5px]">pn_*</code> keys shared across Pretty notes apps.
          </p>
        </div>

        {lsEntries.length === 0 ? (
          <p className="text-[13px] text-muted py-2">No keys stored in localStorage yet.</p>
        ) : (
          <div className="divide-y divide-line border-t border-line">
            {lsEntries.map(entry => {
              const isOpen = inspectKey === entry.key;
              return (
                <div key={entry.key} className="py-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-[13.5px] font-medium text-ink">{entry.label}</span>
                        <span className="text-[12px] text-muted">{entry.scope}</span>
                        <code className="font-mono text-[11.5px] text-muted">{entry.key}</code>
                      </div>
                      <p className="text-[12px] text-muted tabular-nums mt-0.5">
                        {entry.summary} · {formatBytes(entry.bytes)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setInspectKey(isOpen ? null : entry.key)}
                        className="h-8 px-2.5 rounded-lg text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
                      >
                        {isOpen ? "Hide" : "Inspect"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteKey(entry.key)}
                        className="h-8 px-2.5 rounded-lg text-[12.5px] font-medium text-err hover:bg-err-soft/60 transition-colors cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <pre className="mt-2.5 p-3 rounded-lg bg-panel-alt/65 font-mono text-[11.5px] text-ink overflow-x-auto max-h-56">
                      <code>{formatPrettyJson(entry.raw)}</code>
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Clear data */}
      <div className="pt-5 border-t border-line/70">
        <h3 className="text-[14.5px] font-semibold text-ink">Clear data</h3>
        <p className="text-[12.5px] text-muted mt-0.5 mb-3">
          Clear saved notes or reset app preferences and provider keys back to defaults.
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setConfirmScope(s => (s === "notes" ? null : "notes"))}
            aria-expanded={confirmScope === "notes"}
            className="h-9 px-3.5 rounded-lg border border-err/35 text-[13px] font-medium text-err hover:bg-err-soft/55 transition-colors inline-flex items-center gap-2 cursor-pointer"
          >
            <Icon name="trash" className="w-3.5 h-3.5" />
            <span>Clear notes &amp; templates…</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmScope(s => (s === "settings" ? null : "settings"))}
            aria-expanded={confirmScope === "settings"}
            className="h-9 px-3.5 rounded-lg border border-line text-[13px] font-medium text-muted hover:text-err hover:border-err/35 hover:bg-err-soft/45 transition-colors cursor-pointer"
          >
            Reset all settings &amp; API keys…
          </button>
        </div>

        {confirmScope === "notes" && (
          <div className="mt-3 rounded-lg bg-err-soft/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-ink">
              Remove all saved notes and custom templates? An Undo toast lets you restore immediately.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmScope(null)}
                className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmClearNotes}
                className="h-8 px-3 rounded-lg bg-err text-[var(--pnr-on)] text-[12.5px] font-medium hover:opacity-90 cursor-pointer"
              >
                Confirm clear notes
              </button>
            </div>
          </div>
        )}

        {confirmScope === "settings" && (
          <div className="mt-3 rounded-lg bg-err-soft/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-ink">
              Reset appearance, AI backend, Laya router, provider API keys, and notification logs? Notes stay intact.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmScope(null)}
                className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmResetSettings}
                className="h-8 px-3 rounded-lg bg-err text-[var(--pnr-on)] text-[12.5px] font-medium hover:opacity-90 cursor-pointer"
              >
                Confirm reset settings
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
