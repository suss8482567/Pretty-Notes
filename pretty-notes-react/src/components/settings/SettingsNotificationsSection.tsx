import { useState } from "react";
import type { NotificationRecord, ToastDuration, ToastLevel, ToastPosition } from "../../core/storage/keys.ts";
import { formatRelativeTime } from "../../core/storage/preferences.ts";
import { useNotifications } from "../../state/index.ts";
import { Icon } from "../icons.tsx";
import type { IconName } from "../icons.tsx";

const LEVEL_ICON: Record<ToastLevel, { icon: IconName; color: string }> = {
  info: { icon: "info", color: "text-accent" },
  success: { icon: "success", color: "text-ok" },
  warning: { icon: "warning", color: "text-warn" },
  error: { icon: "error", color: "text-err" }
};

export function SettingsNotificationsSection() {
  const { prefs, history, updatePrefs, clearHistory, notify } = useNotifications();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyDetail = async (item: NotificationRecord) => {
    if (!item.details) return;
    try {
      await navigator.clipboard.writeText(item.details);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(prev => (prev === item.id ? null : prev)), 1500);
    } catch {
      notify({
        level: "warning",
        title: "Clipboard unavailable",
        message: "Select and copy the details manually."
      });
    }
  };

  return (
    <section
      id="sec-notifications"
      aria-labelledby="sec-notifications-heading"
      className="pt-8 border-t border-line scroll-mt-6"
    >
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <h2 id="sec-notifications-heading" className="font-serif text-[20px] font-semibold tracking-tight text-ink">
            Notifications
          </h2>
          <p className="text-[13.5px] text-muted mt-1">
            Control toast popups, sound chimes, and inspect recent alerts and diagnostics.
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            notify({
              level: "info",
              title: "Sample notification",
              message: "Toast popups and error reports appear here."
            })
          }
          className="h-8 px-3 rounded-lg bg-panel-alt/70 hover:bg-panel-hover text-[12.5px] font-medium text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Send Test Toast
        </button>
      </div>

      {/* Delivery toggles */}
      <div className="divide-y divide-line border-y border-line mb-5">
        <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
          <span className="text-[13.5px] text-ink">Show toast popups</span>
          <input
            type="checkbox"
            checked={prefs.toastsEnabled}
            onChange={e => updatePrefs({ toastsEnabled: e.target.checked })}
            className="accent-accent w-4 h-4 cursor-pointer"
          />
        </label>

        <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
          <span className="text-[13.5px] text-ink">Suppress non-error toasts while typing</span>
          <input
            type="checkbox"
            checked={prefs.suppressInWriteMode}
            onChange={e => updatePrefs({ suppressInWriteMode: e.target.checked })}
            className="accent-accent w-4 h-4 cursor-pointer"
          />
        </label>

        <label className="py-3 flex items-center justify-between gap-4 cursor-pointer">
          <span className="text-[13.5px] text-ink">Subtle audio chime</span>
          <input
            type="checkbox"
            checked={prefs.soundEnabled}
            onChange={e => updatePrefs({ soundEnabled: e.target.checked })}
            className="accent-accent w-4 h-4 cursor-pointer"
          />
        </label>
      </div>

      {/* Position and duration */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-7">
        <fieldset className="border-0 p-0 m-0">
          <legend className="text-[12.5px] font-semibold text-ink mb-2">Position</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["bottom-right", "Bottom right"],
                ["top-right", "Top right"]
              ] as Array<[ToastPosition, string]>
            ).map(([val, label]) => {
              const active = prefs.position === val;
              return (
                <button
                  key={val}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updatePrefs({ position: val })}
                  className={`h-9 px-3 rounded-lg text-[13px] font-medium transition-colors cursor-pointer border ${
                    active
                      ? "bg-accent-soft text-accent border-accent/45"
                      : "bg-panel-alt/55 text-muted border-line hover:text-ink hover:bg-panel-hover/70"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="border-0 p-0 m-0">
          <legend className="text-[12.5px] font-semibold text-ink mb-2">Duration</legend>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["short", "Short"],
                ["standard", "Standard"],
                ["persistent", "Persistent"]
              ] as Array<[ToastDuration, string]>
            ).map(([val, label]) => {
              const active = prefs.duration === val;
              return (
                <button
                  key={val}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updatePrefs({ duration: val })}
                  className={`h-9 px-2.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer border ${
                    active
                      ? "bg-accent-soft text-accent border-accent/45"
                      : "bg-panel-alt/55 text-muted border-line hover:text-ink hover:bg-panel-hover/70"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </fieldset>
      </div>

      {/* Activity log */}
      <div className="pt-5 border-t border-line/70">
        <div className="flex items-center justify-between gap-4 mb-3">
          <h3 className="text-[14.5px] font-semibold text-ink">
            Activity log <span className="text-[12.5px] font-normal text-muted tabular-nums">({history.length})</span>
          </h3>
          {history.length > 0 && (
            <button
              type="button"
              onClick={clearHistory}
              className="h-8 px-2.5 rounded-lg text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
            >
              Clear log
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <p className="text-[13px] text-muted py-2">No recent notifications yet.</p>
        ) : (
          <div className="divide-y divide-line border-t border-line max-h-80 overflow-y-auto">
            {history.map(item => {
              const meta = LEVEL_ICON[item.level] ?? LEVEL_ICON.info;
              return (
                <div key={item.id} className="py-3 flex items-start gap-2.5 text-[13px]">
                  <Icon name={meta.icon} className={`w-4 h-4 mt-0.5 shrink-0 ${meta.color}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-medium text-ink truncate">
                        {item.title || item.level}
                      </span>
                      <span className="text-[12px] text-muted tabular-nums whitespace-nowrap shrink-0">
                        {formatRelativeTime(item.ts)}
                      </span>
                    </div>
                    {item.message && (
                      <p className="text-[12.5px] text-muted mt-0.5 break-words">{item.message}</p>
                    )}
                    {item.details && (
                      <details className="mt-1.5">
                        <summary className="text-[12px] font-medium text-accent cursor-pointer hover:underline underline-offset-4">
                          Details
                        </summary>
                        <div className="mt-2 grid gap-2">
                          <pre className="p-2.5 rounded-lg bg-panel-alt/65 font-mono text-[11px] text-ink overflow-x-auto max-h-40">
                            <code>{item.details}</code>
                          </pre>
                          <div>
                            <button
                              type="button"
                              onClick={() => void handleCopyDetail(item)}
                              className="h-7 px-2.5 rounded text-[12px] font-medium text-muted hover:text-ink hover:bg-panel-hover inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Icon name="copy" className="w-3.5 h-3.5" />
                              <span>{copiedId === item.id ? "Copied" : "Copy details"}</span>
                            </button>
                          </div>
                        </div>
                      </details>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
