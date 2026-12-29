import { useNotifications } from "../state/index.ts";
import type { ToastLevel } from "../core/storage/keys.ts";
import { Icon } from "./icons.tsx";
import type { IconName } from "./icons.tsx";

const LEVEL_META: Record<ToastLevel, { icon: IconName; label: string; colorClass: string }> = {
  info: { icon: "info", label: "Notice", colorClass: "text-accent" },
  success: { icon: "success", label: "Done", colorClass: "text-ok" },
  warning: { icon: "warning", label: "Warning", colorClass: "text-warn" },
  error: { icon: "error", label: "Error", colorClass: "text-err" }
};

export function ToastViewport() {
  const { prefs, toasts, announcement, dismissToast, pauseToast, resumeToast } = useNotifications();
  const isTop = prefs.position === "top-right";

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {toasts.length > 0 && (
        <div
          aria-label="Notifications"
          data-pos={prefs.position}
          className={`pnr-toast-viewport fixed right-5 z-50 flex flex-col gap-2.5 w-[340px] max-w-[calc(100vw-2.5rem)] pointer-events-none ${
            isTop ? "top-5" : "bottom-5"
          }`}
        >
          {toasts.map(toast => {
            const meta = LEVEL_META[toast.level];
            return (
              <div
                key={toast.id}
                role={toast.level === "error" ? "alert" : "status"}
                onMouseEnter={() => pauseToast(toast.id)}
                onMouseLeave={() => resumeToast(toast.id)}
                onFocus={() => pauseToast(toast.id)}
                onBlur={() => resumeToast(toast.id)}
                className="pnr-toast-item pointer-events-auto pnr-glass-panel rounded-xl px-4 py-3 flex items-start gap-2.5 text-[13.5px] text-ink"
              >
                <Icon name={meta.icon} className={`w-4 h-4 mt-0.5 ${meta.colorClass}`} />
                <div className="flex-1 min-w-0">
                  {toast.title ? (
                    <p className="font-semibold text-ink leading-snug">{toast.title}</p>
                  ) : (
                    <span className="sr-only">{meta.label}: </span>
                  )}
                  <p className="text-[13px] text-ink leading-snug break-words">{toast.message}</p>
                  {toast.action && (
                    <button
                      type="button"
                      onClick={() => {
                        toast.action?.onClick();
                        dismissToast(toast.id);
                      }}
                      className="mt-1.5 text-[13px] font-medium text-accent hover:underline underline-offset-4 cursor-pointer"
                    >
                      {toast.action.label}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="p-1 -mr-1 -mt-0.5 rounded text-muted hover:text-ink transition-colors shrink-0 cursor-pointer"
                >
                  <Icon name="x" className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
