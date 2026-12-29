import { useEffect, useMemo, useState } from "react";
import { parseMarkdownTable, serializeMarkdownTable } from "../../core/editor/table-editing.ts";
import type { MarkdownTableModel } from "../../core/editor/table-editing.ts";
import { summarizeMermaidCard, summarizeTableCard } from "../../core/motion/phone-shell-math.ts";
import { useAi, useAppearance, useNotes, useNotifications } from "../../state/index.ts";
import { Icon } from "../icons.tsx";
import { MarkdownBlockView } from "../MarkdownBlockView.tsx";
import { MermaidVisualBuilder } from "../MermaidVisualBuilder.tsx";
import { SharedTableEditor } from "../SharedTableEditor.tsx";
import { PhoneBottomSheet } from "./PhoneBottomSheet.tsx";

export function PhoneTableSheet({
  open,
  rawMarkdown,
  onClose,
  onUpdateRaw,
  onDelete
}: {
  open: boolean;
  rawMarkdown: string;
  onClose: () => void;
  onUpdateRaw: (nextRaw: string) => void;
  onDelete: () => void;
}) {
  const [rawMode, setRawMode] = useState(false);
  const [localRaw, setLocalRaw] = useState(rawMarkdown);
  const parsed = useMemo(() => parseMarkdownTable(localRaw), [localRaw]);
  const summary = useMemo(() => summarizeTableCard(localRaw), [localRaw]);

  useEffect(() => {
    setLocalRaw(rawMarkdown);
    if (!open) setRawMode(false);
  }, [open, rawMarkdown]);

  return (
    <PhoneBottomSheet
      open={open}
      onClose={onClose}
      title="Edit table"
      subtitle={summary.label}
      tall
    >
      {parsed ? (
        <SharedTableEditor
          table={parsed}
          rawMarkdown={localRaw}
          rawMode={rawMode}
          variant="phone"
          onChangeTable={(next: MarkdownTableModel) => {
            const nextMd = serializeMarkdownTable(next);
            setLocalRaw(nextMd);
            onUpdateRaw(nextMd);
          }}
          onChangeRaw={nextRaw => {
            setLocalRaw(nextRaw);
            onUpdateRaw(nextRaw);
          }}
          onToggleRawMode={(nextRawMode, parsedFromRaw) => {
            if (!nextRawMode && parsedFromRaw) {
              const cleanMd = serializeMarkdownTable(parsedFromRaw);
              setLocalRaw(cleanMd);
              onUpdateRaw(cleanMd);
            }
            setRawMode(nextRawMode);
          }}
          onDone={onClose}
          onDeleteTable={() => {
            onClose();
            onDelete();
          }}
        />
      ) : (
        <p className="text-[14px] text-muted">Could not parse this table block.</p>
      )}
    </PhoneBottomSheet>
  );
}

export function PhoneMermaidSheet({
  open,
  def,
  onClose,
  onSave,
  onDelete
}: {
  open: boolean;
  def: string;
  onClose: () => void;
  onSave: (nextDef: string) => void;
  onDelete: () => void;
}) {
  const title = useMemo(() => `Edit ${summarizeMermaidCard(def)}`, [def]);

  return (
    <PhoneBottomSheet open={open} onClose={onClose} title={title} tall>
      {open && (
        <MermaidVisualBuilder
          initialDef={def}
          variant="phone"
          onSave={nextDef => {
            onSave(nextDef);
            onClose();
          }}
          onCancel={onClose}
          onDelete={() => {
            onClose();
            onDelete();
          }}
        />
      )}
    </PhoneBottomSheet>
  );
}

export function PhoneAiResultSheet() {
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

  const isOpen =
    resultPanel.open && (!resultPanel.noteId || resultPanel.noteId === activeNoteId);

  const handleCopy = async () => {
    if (!resultPanel.raw.trim()) return;
    try {
      await navigator.clipboard.writeText(resultPanel.raw);
      notify({ message: "Copied AI output to clipboard.", level: "success" });
    } catch {
      notify({ message: "Could not copy automatically. Select text manually.", level: "warning" });
    }
  };

  return (
    <PhoneBottomSheet
      open={isOpen}
      onClose={resultPanel.streaming ? cancelTask : closeResultPanel}
      title={resultPanel.title || "AI result"}
      subtitle={resultPanel.streaming ? task.status || "Generating…" : "Generated output"}
      tall
    >
      <div className="flex flex-col gap-4">
        {resultPanel.streaming ? (
          <pre className="whitespace-pre-wrap break-words font-mono text-[13.5px] leading-relaxed text-ink">
            {resultPanel.raw || "Waiting for the first tokens…"}
          </pre>
        ) : resultPanel.raw.trim() ? (
          <MarkdownBlockView
            blockIdx={0}
            raw={resultPanel.raw}
            themeKey={themeKey}
            onClickEdit={() => {}}
            onToggleTask={() => {}}
          />
        ) : (
          <p className="text-[14px] text-muted">No output generated.</p>
        )}

        {!resultPanel.streaming && resultPanel.raw.trim() && (
          <div className="pt-3 border-t border-line flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  insertResultIntoNote();
                  closeResultPanel();
                }}
                className="min-h-11 px-4 rounded-xl bg-accent text-accent-ink text-[13.5px] font-semibold cursor-pointer"
              >
                Insert at end
              </button>
              <button
                type="button"
                onClick={replaceNoteWithResult}
                className="min-h-11 px-3 rounded-xl text-[13.5px] font-medium text-ink hover:bg-panel-hover cursor-pointer"
              >
                Replace note
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="min-h-11 px-3 rounded-xl inline-flex items-center gap-1.5 text-[13.5px] text-muted hover:text-ink cursor-pointer"
            >
              <Icon name="copy" className="w-4 h-4" />
              <span>Copy</span>
            </button>
          </div>
        )}
      </div>
    </PhoneBottomSheet>
  );
}
