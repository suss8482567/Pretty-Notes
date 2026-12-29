import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { downloadText } from "../../core/storage/adapter.ts";
import { buildNotesBackupJson } from "../../core/storage/backup.ts";
import type { BackupImportMode } from "../../core/storage/backup.ts";
import { useNotes, useNotifications } from "../../state/index.ts";
import { Icon } from "../icons.tsx";

export function SettingsBackupSection({ onImported }: { onImported: () => void }) {
  const { notes, activeNoteId, customTemplates, flushSaves, importNotesBackup } = useNotes();
  const { notify } = useNotifications();

  const [importMode, setImportMode] = useState<BackupImportMode>("merge");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExportJson = () => {
    flushSaves();
    const json = buildNotesBackupJson({ notes, activeNoteId, customTemplates });
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `pretty-notes-backup-${stamp}.json`;
    downloadText(filename, json, "application/json;charset=utf-8");
    notify({
      level: "success",
      title: "Backup exported",
      message: `Downloaded ${filename} (${notes.length} note${notes.length === 1 ? "" : "s"}).`
    });
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const ok = importNotesBackup(text, importMode);
      if (ok) onImported();
    } catch {
      notify({
        level: "error",
        title: "Import failed",
        message: "Could not read the selected JSON file."
      });
    }
  };

  return (
    <section
      id="sec-backup"
      aria-labelledby="sec-backup-heading"
      className="pt-8 border-t border-line scroll-mt-6"
    >
      <div className="mb-5">
        <h2 id="sec-backup-heading" className="font-serif text-[20px] font-semibold tracking-tight text-ink">
          Backup and restore
        </h2>
        <p className="text-[13.5px] text-muted mt-1">
          Export your notes and custom templates as a JSON file, or restore them from a previous backup. API keys are never included in note backups.
        </p>
      </div>

      <div className="grid gap-6">
        {/* Export */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-line/70">
          <div>
            <h3 className="text-[14.5px] font-semibold text-ink">Export notes</h3>
            <p className="text-[12.5px] text-muted tabular-nums mt-0.5">
              Currently {notes.length} note{notes.length === 1 ? "" : "s"} and {customTemplates.length} custom template{customTemplates.length === 1 ? "" : "s"}.
            </p>
          </div>

          <button
            type="button"
            onClick={handleExportJson}
            className="h-9 px-3.5 rounded-lg bg-accent text-accent-ink text-[13px] font-medium hover:opacity-90 transition-opacity inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Icon name="download" className="w-4 h-4 shrink-0" />
            <span>Export notes as JSON</span>
          </button>
        </div>

        {/* Import */}
        <div className="grid gap-3">
          <div>
            <h3 className="text-[14.5px] font-semibold text-ink">Import notes</h3>
            <p className="text-[12.5px] text-muted mt-0.5">
              Supports Pretty notes JSON backups, raw note arrays, or full storage exports.
            </p>
          </div>

          <fieldset className="border-0 p-0 m-0">
            <legend className="text-[12px] font-medium text-muted mb-2">When importing notes</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-md">
              {(
                [
                  ["merge", "Merge with current notes"],
                  ["replace", "Replace current library"]
                ] as const
              ).map(([mode, label]) => {
                const active = importMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setImportMode(mode)}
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

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={e => void handleFileChange(e)}
              aria-label="Import notes JSON file"
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3.5 rounded-lg bg-panel-alt/70 hover:bg-panel-hover border border-line text-[13px] font-medium text-ink transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <Icon name="upload" className="w-4 h-4 shrink-0" />
              <span>Choose JSON file to import</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
