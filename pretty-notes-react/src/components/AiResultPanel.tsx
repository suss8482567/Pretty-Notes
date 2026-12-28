import { useAi, useAppearance, useNotes, useNotifications } from "../state/index.ts";
import { Icon } from "./icons.tsx";
import { MarkdownBlockView } from "./MarkdownBlockView.tsx";

export function AiResultPanel() {
  const {
    resultPanel,
    task,
    cancelTask,
    closeResultPanel,
    insertResultIntoNote,
    replaceNoteWithResult
  } = useAi();
  const { activeNoteId } = useNotes();
  const { themeKey } = useAppearance();
  const { notify } = useNotifications();

  if (!resultPanel.open || (resultPanel.noteId && resultPanel.noteId !== activeNoteId)) return null;

  const handleCopy = async () => {
    if (!resultPanel.raw.trim()) return;
    try {
      await navigator.clipboard.writeText(resultPanel.raw);
      notify({ message: "Copied AI output to clipboard.", level: "success" });
    } catch {
      notify({ message: "Could not copy automatically. Select the text to copy.", level: "warning" });
    }
  };

  return (
    <aside
      id="pnr-ai-result"
      aria-label={resultPanel.title || "AI result"}
      className="w-[380px] shrink-0 h-full border-l border-line bg-[var(--glass-side-bg)] [backdrop-filter:blur(20px)_saturate(155%)] [-webkit-backdrop-filter:blur(20px)_saturate(155%)] flex flex-col"
    >
      <div className="h-[var(--desk-bar-top-h)] px-4 border-b border-line flex items-center justify-between gap-2 shrink-0">
        <span className="inline-flex items-center gap-2 font-serif text-[16px] font-semibold tracking-tight text-ink truncate">
          <Icon name="sparkles" className="w-4 h-4 text-accent shrink-0" />
          <span className="truncate">{resultPanel.title || "AI result"}</span>
        </span>
        <button
          type="button"
          onClick={resultPanel.streaming ? cancelTask : closeResultPanel}
          aria-label={resultPanel.streaming ? "Cancel generation" : "Close AI result panel"}
          className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer shrink-0"
        >
          <Icon name={resultPanel.streaming ? "stop" : "x"} className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-5">
        {resultPanel.streaming ? (
          <div className="flex flex-col gap-3">
            <p className="text-[12.5px] text-muted">{task.status || "Generating…"}</p>
            <pre className="whitespace-pre-wrap break-words font-mono text-[13px] leading-relaxed text-ink">
              {resultPanel.raw || "Waiting for the first tokens…"}
            </pre>
          </div>
        ) : resultPanel.raw.trim() ? (
          <MarkdownBlockView
            blockIdx={0}
            raw={resultPanel.raw}
            themeKey={themeKey}
            onClickEdit={() => {}}
            onToggleTask={() => {}}
          />
        ) : (
          <p className="text-[13.5px] text-muted">No output generated.</p>
        )}
      </div>

      {!resultPanel.streaming && resultPanel.raw.trim() && (
        <div className="h-[var(--desk-bar-foot-h)] px-4 border-t border-line flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={insertResultIntoNote}
              className="h-[var(--control-h)] px-3 rounded-lg bg-accent text-accent-ink text-[12.5px] font-medium hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
            >
              Insert at end
            </button>
            <button
              type="button"
              onClick={replaceNoteWithResult}
              className="h-[var(--control-h)] px-2.5 rounded-lg text-[12.5px] font-medium text-ink hover:bg-panel-hover transition-colors whitespace-nowrap cursor-pointer"
            >
              Replace
            </button>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copy AI output"
            title="Copy Markdown"
            className="h-[var(--control-h)] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[12.5px] text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap cursor-pointer"
          >
            <Icon name="copy" className="w-3.5 h-3.5" />
            <span>Copy</span>
          </button>
        </div>
      )}
    </aside>
  );
}
