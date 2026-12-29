import { LAYOUTS } from "../core/layouts/config.ts";
import type { LayoutSuggestion } from "../core/layouts/suggest.ts";
import { Icon } from "./icons.tsx";

interface LayoutBarProps {
  activeLayoutId: string;
  editMode: boolean;
  busy: boolean;
  suggesting: boolean;
  statusText: string;
  suggestion: LayoutSuggestion | null;
  onSelectLayout: (layoutId: string) => void;
  onToggleEditMode: () => void;
  onSuggestLayout: () => void;
  onApplySuggestion: (layoutId: string) => void;
  onDismissSuggestion: () => void;
}

export function LayoutBar({
  activeLayoutId,
  editMode,
  busy,
  suggesting,
  statusText,
  suggestion,
  onSelectLayout,
  onToggleEditMode,
  onSuggestLayout,
  onApplySuggestion,
  onDismissSuggestion
}: LayoutBarProps) {
  const isLayoutActive = activeLayoutId !== "plain";

  return (
    <div
      id="pnr-layout-bar"
      aria-label="Subject layout controls"
      className="pnr-layout-bar border-b border-line bg-[var(--glass-bar-bg)] [backdrop-filter:blur(16px)_saturate(150%)] [-webkit-backdrop-filter:blur(16px)_saturate(150%)] px-4 lg:px-5 shrink-0"
    >
      <div className="min-h-[var(--desk-bar-sub-h)] py-1.5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <label
            htmlFor="pnr-layout-select"
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase whitespace-nowrap"
          >
            <Icon name="layout" className="w-3.5 h-3.5 text-muted" />
            <span>Layout</span>
          </label>

          <select
            id="pnr-layout-select"
            aria-label="Note layout"
            disabled={busy}
            value={activeLayoutId}
            onChange={e => onSelectLayout(e.target.value)}
            className="h-8 pl-2.5 pr-7 rounded-lg border border-line bg-canvas text-[13px] font-medium text-ink focus:outline-none focus:ring-1 focus:ring-accent cursor-pointer disabled:opacity-55"
          >
            <option value="plain">Plain</option>
            {LAYOUTS.map(layout => (
              <option key={layout.id} value={layout.id}>
                {layout.name}
              </option>
            ))}
          </select>

          {isLayoutActive && (
            <button
              id="pnr-layout-edit-btn"
              type="button"
              aria-pressed={editMode}
              onClick={onToggleEditMode}
              className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                editMode
                  ? "bg-accent text-accent-ink"
                  : "text-ink hover:bg-panel-hover"
              }`}
            >
              <Icon name="edit" className="w-3.5 h-3.5" />
              <span>Edit boxes</span>
            </button>
          )}

          <button
            id="pnr-layout-suggest-btn"
            type="button"
            aria-label="Suggest layout"
            disabled={busy || suggesting}
            onClick={onSuggestLayout}
            className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap cursor-pointer disabled:opacity-55"
          >
            <Icon name="sparkles" className="w-3.5 h-3.5" />
            <span>{suggesting ? "Suggesting…" : "Suggest"}</span>
          </button>
        </div>

        <span
          aria-live="polite"
          className="text-[12.5px] text-muted truncate max-w-[340px]"
        >
          {busy ? "Matching sections…" : statusText}
        </span>
      </div>

      {suggestion && suggestion.layoutId !== activeLayoutId && (
        <div
          id="pnr-layout-suggestion"
          className="pb-2 pt-1 border-t border-line/70 flex items-center justify-between gap-3 flex-wrap text-[12.5px]"
        >
          <div className="flex items-center gap-2 min-w-0 text-ink">
            <Icon name="sparkles" className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="font-medium">Suggested: {suggestion.name}</span>
            {suggestion.reason && (
              <span className="text-muted truncate">· {suggestion.reason}</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => onApplySuggestion(suggestion.layoutId)}
              className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md bg-accent text-accent-ink text-[12px] font-medium hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer disabled:opacity-55"
            >
              <Icon name="check" className="w-3.5 h-3.5" />
              <span>Apply {suggestion.name}</span>
            </button>
            <button
              type="button"
              aria-label="Dismiss layout suggestion"
              onClick={onDismissSuggestion}
              className="h-7 w-7 inline-flex items-center justify-center rounded-md text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
            >
              <Icon name="x" className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
