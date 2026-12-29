import { Icon } from "./icons.tsx";

export function EmptyNotePrompt({
  onStartWriting,
  onOpenSamples,
  onOpenTemplates,
  onInsertTable
}: {
  onStartWriting: () => void;
  onOpenSamples: () => void;
  onOpenTemplates?: () => void;
  onInsertTable?: () => void;
}) {
  return (
    <div className="py-16 max-w-2xl">
      <h1 className="font-serif text-2xl font-semibold tracking-tight text-ink">
        Start a fresh note
      </h1>
      <p className="mt-2 text-[15px] text-muted leading-relaxed">
        Write plain Markdown, type <code className="font-mono text-[13px] px-1 py-0.5 rounded bg-panel-alt">/</code> for headings, lists, tables, and diagrams, or load a sample note to explore.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onStartWriting}
          className="h-9 px-4 inline-flex items-center gap-2 rounded-lg bg-accent text-accent-ink text-[13.5px] font-medium hover:opacity-90 transition-opacity cursor-pointer"
        >
          <Icon name="edit" className="w-4 h-4" />
          <span>Start writing</span>
        </button>
        <button
          type="button"
          onClick={onOpenSamples}
          className="h-9 px-4 inline-flex items-center gap-2 rounded-lg text-[13.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
        >
          <Icon name="flask" className="w-4 h-4" />
          <span>Sample notes</span>
        </button>
        {onOpenTemplates && (
          <button
            type="button"
            onClick={onOpenTemplates}
            className="h-9 px-4 inline-flex items-center gap-2 rounded-lg text-[13.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
          >
            <Icon name="layout" className="w-4 h-4" />
            <span>Templates</span>
          </button>
        )}
        {onInsertTable && (
          <button
            type="button"
            onClick={onInsertTable}
            className="h-9 px-4 inline-flex items-center gap-2 rounded-lg text-[13.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
          >
            <Icon name="table" className="w-4 h-4" />
            <span>Insert table</span>
          </button>
        )}
      </div>
    </div>
  );
}
