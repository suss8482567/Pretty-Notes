import { useEffect, useMemo, useRef } from "react";
import { buildSamplePreviewLines, TEST_TEXT_PRESETS } from "../core/data/samples.ts";
import type { SamplePreset } from "../core/data/samples.ts";
import { useNotes } from "../state/index.ts";
import { Icon } from "./icons.tsx";

interface SampleNotesDialogProps {
  open: boolean;
  onClose: () => void;
  onPickPreset: (preset: SamplePreset, openInNew: boolean) => void;
}

export function SampleNotesDialog({
  open,
  onClose,
  onPickPreset
}: SampleNotesDialogProps) {
  const { testTextNewNote, setTestTextNewNote } = useNotes();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  const cards = useMemo(
    () =>
      TEST_TEXT_PRESETS.map(preset => ({
        preset,
        lines: buildSamplePreviewLines(preset.body, 7)
      })),
    []
  );

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby="pnr-samples-title"
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="pnr-glass-panel rounded-2xl p-0 text-ink w-[min(920px,calc(100vw-3rem))] max-h-[min(82dvh,760px)] m-auto backdrop:bg-black/35 backdrop:[backdrop-filter:blur(3px)]"
    >
      <div className="flex flex-col max-h-[min(82dvh,760px)]">
        <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 id="pnr-samples-title" className="font-serif text-[19px] font-semibold tracking-tight text-ink">
              Sample notes
            </h2>
            <p className="text-[13px] text-muted mt-0.5">
              Pick a preset to test Markdown formatting, tables, and Mermaid diagrams.
            </p>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <label className="inline-flex items-center gap-2 text-[13px] text-muted hover:text-ink cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={testTextNewNote}
                onChange={e => setTestTextNewNote(e.target.checked)}
                className="accent-accent w-4 h-4 rounded cursor-pointer"
              />
              <span>Open in new note</span>
            </label>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sample notes"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
            >
              <Icon name="x" className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 items-stretch">
            {cards.map(({ preset, lines }) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  onPickPreset(preset, testTextNewNote);
                  onClose();
                }}
                className="group text-left p-4 rounded-xl bg-panel-alt/55 hover:bg-panel-hover/75 transition-colors flex flex-col justify-between gap-3 cursor-pointer"
              >
                <div className="pnr-sample-preview h-[112px] overflow-hidden text-[11.5px] leading-snug text-muted select-none">
                  {lines.map((line, i) => (
                    <p
                      key={i}
                      className={
                        line.kind === "h1"
                          ? "font-serif text-[13px] font-semibold text-ink mb-1 truncate"
                          : line.kind === "h2"
                            ? "font-semibold text-ink/90 mt-1 truncate"
                            : line.kind === "code" || line.kind === "code-meta"
                              ? "font-mono text-[10.5px] text-muted truncate"
                              : lines.length <= 2
                                ? "line-clamp-6"
                                : "truncate"
                      }
                    >
                      {line.text}
                    </p>
                  ))}
                </div>

                <div className="flex items-start gap-2.5 pt-1">
                  <Icon
                    name={preset.icon || "text"}
                    className="w-4 h-4 text-muted group-hover:text-accent mt-0.5 transition-colors shrink-0"
                  />
                  <div className="min-w-0">
                    <span className="block text-[13.5px] font-semibold text-ink leading-snug truncate">
                      {preset.name}
                    </span>
                    <span className="block text-[12px] text-muted leading-snug mt-0.5 line-clamp-2">
                      {preset.desc}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </dialog>
  );
}
