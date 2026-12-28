import { useEffect, useMemo, useState } from "react";
import { renderMarkdownToSafeHtml } from "../core/editor/preview.ts";
import { parseMarkdownTable, serializeMarkdownTable } from "../core/editor/table-editing.ts";
import type { MarkdownTableModel } from "../core/editor/table-editing.ts";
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
  const previewHtml = useMemo(() => renderMarkdownToSafeHtml(rawMarkdown), [rawMarkdown]);

  useEffect(() => {
    setLocalRaw(rawMarkdown);
  }, [rawMarkdown]);

  useEffect(() => {
    if (!isEditing) setRawMode(false);
  }, [isEditing]);

  if (!parsed) {
    return (
      <div className="rounded-xl bg-panel p-3 text-[13px] font-mono text-ink overflow-x-auto">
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
      <div className="rounded-xl bg-panel-alt p-3 flex flex-col gap-2">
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
      onClick={e => {
        if ((e.target as HTMLElement).closest("button")) return;
        onStartEdit();
      }}
      className="rounded-xl bg-panel p-3 flex flex-col gap-2 cursor-pointer"
    >
      <div
        tabIndex={0}
        role="region"
        aria-label="Interactive table card"
        className="pnr-prose pnr-table-scroll m-0"
        dangerouslySetInnerHTML={{ __html: previewHtml }}
      />

      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-[12.5px] text-muted tabular-nums">
          Table · {parsed.headers.length} × {parsed.rows.length + 1}
        </span>
        <button
          type="button"
          onClick={onStartEdit}
          className="min-h-9 px-2.5 inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
        >
          <Icon name="edit" className="w-3.5 h-3.5" />
          <span>Edit table</span>
        </button>
      </div>
    </div>
  );
}
