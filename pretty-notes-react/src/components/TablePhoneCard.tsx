import { useEffect, useMemo, useState } from "react";
import { renderMarkdownToSafeHtml } from "../core/editor/preview.ts";
import { parseMarkdownTable, serializeMarkdownTable } from "../core/editor/table-editing.ts";
import type { MarkdownTableModel } from "../core/editor/table-editing.ts";
import { summarizeTableCard } from "../core/motion/phone-shell-math.ts";
import { Icon } from "./icons.tsx";
import { SharedTableEditor } from "./SharedTableEditor.tsx";

interface TablePhoneCardProps {
  rawMarkdown: string;
  isEditing: boolean;
  onStartEdit: () => void;
  onUpdateRaw: (nextRaw: string) => void;
  onDone: () => void;
  onDelete: () => void;
}

export function TablePhoneCard({
  rawMarkdown,
  isEditing,
  onStartEdit,
  onUpdateRaw,
  onDone,
  onDelete
}: TablePhoneCardProps) {
  const [rawMode, setRawMode] = useState(false);
  const [localRaw, setLocalRaw] = useState(rawMarkdown);
  const parsed = useMemo(() => parseMarkdownTable(rawMarkdown), [rawMarkdown]);
  const summary = useMemo(() => summarizeTableCard(rawMarkdown), [rawMarkdown]);
  const previewHtml = useMemo(() => renderMarkdownToSafeHtml(rawMarkdown), [rawMarkdown]);

  useEffect(() => {
    setLocalRaw(rawMarkdown);
  }, [rawMarkdown]);

  useEffect(() => {
    if (!isEditing) setRawMode(false);
  }, [isEditing]);

  if (!parsed) {
    return (
      <div className="rounded-xl bg-panel p-3 text-[13px] font-mono text-ink overflow-x-auto my-2">
        <pre className="m-0 whitespace-pre-wrap">{rawMarkdown}</pre>
      </div>
    );
  }

  if (isEditing) {
    const handleTableChange = (next: MarkdownTableModel) => {
      const nextMd = serializeMarkdownTable(next);
      setLocalRaw(nextMd);
      onUpdateRaw(nextMd);
    };
    const handleRawChange = (nextRaw: string) => {
      setLocalRaw(nextRaw);
      onUpdateRaw(nextRaw);
    };
    const handleToggleRaw = (nextRawMode: boolean, parsedFromRaw?: MarkdownTableModel) => {
      if (!nextRawMode && parsedFromRaw) {
        const cleanMd = serializeMarkdownTable(parsedFromRaw);
        setLocalRaw(cleanMd);
        onUpdateRaw(cleanMd);
      }
      setRawMode(nextRawMode);
    };

    return (
      <div className="rounded-xl bg-panel-alt p-3 flex flex-col gap-2 my-2">
        <SharedTableEditor
          table={parsed}
          rawMarkdown={localRaw}
          rawMode={rawMode}
          variant="phone"
          onChangeTable={handleTableChange}
          onChangeRaw={handleRawChange}
          onToggleRawMode={handleToggleRaw}
          onDone={onDone}
          onDeleteTable={onDelete}
        />
      </div>
    );
  }

  return (
    <div
      contentEditable={false}
      onClick={e => {
        if ((e.target as HTMLElement).closest("button")) return;
        onStartEdit();
      }}
      className="my-3 rounded-xl bg-panel/90 border border-line/75 p-3 flex flex-col gap-2 cursor-pointer select-none"
    >
      <div
        tabIndex={0}
        role="region"
        aria-label={`${summary.label} preview`}
        className="pnr-prose pnr-table-scroll m-0 max-h-[200px] overflow-auto"
        dangerouslySetInnerHTML={{ __html: previewHtml }}
      />

      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-line/60">
        <span className="text-[12.5px] font-medium text-muted tabular-nums inline-flex items-center gap-1.5">
          <Icon name="table" className="w-3.5 h-3.5 text-muted shrink-0" />
          <span>{summary.label}</span>
        </span>
        <button
          type="button"
          onClick={onStartEdit}
          className="min-h-9 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-muted hover:text-ink transition-colors cursor-pointer"
        >
          <Icon name="edit" className="w-3.5 h-3.5" />
          <span>Edit table</span>
        </button>
      </div>
    </div>
  );
}
