import { useEffect, useMemo, useRef, useState } from "react";
import {
  BUILTIN_TEMPLATES,
  buildTemplatePreviewSnippet,
  combineTemplates,
  filterTemplates
} from "../core/data/templates.ts";
import type { TemplateItem } from "../core/data/templates.ts";
import { LAYOUTS } from "../core/layouts/config.ts";
import { deriveTitle } from "../core/storage/notes.ts";
import { useNotes, useNotifications } from "../state/index.ts";
import { Icon } from "./icons.tsx";
import { filterSubjectLayouts, LayoutTemplatesSection } from "./LayoutTemplatesSection.tsx";

interface TemplatesDialogProps {
  open: boolean;
  onClose: () => void;
  onInsertAtCursor: (template: TemplateItem) => void;
  onNewNoteFromTemplate: (template: TemplateItem) => void;
  onApplyLayoutToNote: (layoutId: string) => void;
  onNewLayoutNote: (layoutId: string) => void;
}

export function TemplatesDialog({
  open,
  onClose,
  onInsertAtCursor,
  onNewNoteFromTemplate,
  onApplyLayoutToNote,
  onNewLayoutNote
}: TemplatesDialogProps) {
  const { activeNote, customTemplates, saveCustomTemplate, deleteCustomTemplate } = useNotes();
  const { notify } = useNotifications();

  const [searchQuery, setSearchQuery] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveName, setSaveName] = useState("");

  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
      setIsSaving(false);
      setSaveName("");
      requestAnimationFrame(() => searchInputRef.current?.focus());
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const allTemplates = useMemo(
    () => combineTemplates(BUILTIN_TEMPLATES, customTemplates),
    [customTemplates]
  );

  const filteredTemplates = useMemo(
    () => filterTemplates(allTemplates, searchQuery),
    [allTemplates, searchQuery]
  );

  const filteredLayoutsCount = useMemo(
    () => filterSubjectLayouts(LAYOUTS, searchQuery).length,
    [searchQuery]
  );

  const handleStartSave = () => {
    if (!activeNote.body.trim()) {
      notify({ level: "warning", message: "Cannot save an empty note as a template." });
      return;
    }
    const derived = deriveTitle(activeNote.body, activeNote.title || "Custom template");
    setSaveName(derived);
    setIsSaving(true);
  };

  const handleConfirmSave = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = saveName.trim();
    if (!clean) return;
    saveCustomTemplate(clean, activeNote.body, "Saved from active note");
    setIsSaving(false);
    setSaveName("");
  };

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby="pnr-templates-title"
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="pnr-glass-panel rounded-2xl p-0 text-ink w-[min(900px,calc(100vw-3rem))] max-h-[min(84dvh,780px)] m-auto backdrop:bg-black/35 backdrop:[backdrop-filter:blur(3px)]"
    >
      <div className="flex flex-col max-h-[min(84dvh,780px)]">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-line flex flex-col gap-3 shrink-0">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="pnr-templates-title"
                className="font-serif text-[19px] font-semibold tracking-tight text-ink"
              >
                Templates
              </h2>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={isSaving ? () => setIsSaving(false) : handleStartSave}
                  aria-expanded={isSaving}
                  className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Icon name="plus" className="w-3.5 h-3.5" />
                  <span>Save note as template</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close templates"
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
                >
                  <Icon name="x" className="w-4 h-4" />
                </button>
              </div>
            </div>

            <p className="text-[13px] text-muted">
              Insert a Markdown template at the cursor or start a fresh note.
            </p>
          </div>

          {/* Inline save template input */}
          {isSaving && (
            <form
              onSubmit={handleConfirmSave}
              className="flex items-center gap-2 pt-1 pb-0.5"
            >
              <input
                type="text"
                value={saveName}
                onChange={e => setSaveName(e.target.value)}
                placeholder="Template name…"
                autoFocus
                className="flex-1 h-8 px-3 rounded-lg bg-panel-alt/60 border border-line text-[13px] text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
              />
              <button
                type="submit"
                aria-label="Confirm save template"
                className="h-8 px-3 rounded-lg bg-accent text-accent-ink text-[12.5px] font-medium hover:opacity-90 transition-opacity cursor-pointer"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setIsSaving(false)}
                aria-label="Cancel save template"
                className="h-8 px-2.5 rounded-lg text-[12.5px] text-muted hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
            </form>
          )}

          {/* Search bar */}
          <div className="relative">
            <Icon
              name="search"
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search templates by name or keyword…"
              aria-label="Search templates"
              className="w-full h-9 pl-9 pr-8 rounded-lg bg-panel-alt/45 border border-line text-[13.5px] text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear template search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink cursor-pointer"
              >
                <Icon name="x" className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* List / Grid of Subject Layouts & Markdown Templates */}
        <div className="flex-1 overflow-y-auto p-6">
          <LayoutTemplatesSection
            searchQuery={searchQuery}
            onApplyLayoutToNote={onApplyLayoutToNote}
            onNewLayoutNote={onNewLayoutNote}
            onClose={onClose}
          />

          {filteredTemplates.length === 0 && filteredLayoutsCount === 0 ? (
            <div className="py-12 text-center">
              <p className="text-[14px] text-muted">
                {searchQuery
                  ? `No templates or layouts match "${searchQuery.trim()}"`
                  : "No templates available"}
              </p>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="mt-2 text-[13px] text-accent hover:underline underline-offset-4 cursor-pointer"
                >
                  Clear search
                </button>
              )}
            </div>
          ) : filteredTemplates.length > 0 ? (
            <div>
              <h3 className="text-[12px] font-bold uppercase tracking-[0.07em] text-muted mb-3">
                Markdown templates
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-stretch">
                {filteredTemplates.map(tpl => {
                const previewLines = buildTemplatePreviewSnippet(tpl.body, 4);

                return (
                  <div
                    key={tpl.id}
                    className="p-4 rounded-xl bg-panel-alt/45 hover:bg-panel-alt/70 transition-colors flex flex-col justify-between gap-3 text-left"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-serif text-[15px] font-semibold text-ink leading-snug">
                          {tpl.name}
                        </span>
                        {tpl.isCustom && (
                          <span className="text-[11px] font-medium text-accent tracking-wide uppercase">
                            Custom
                          </span>
                        )}
                      </div>

                      {tpl.desc && (
                        <p className="text-[12px] text-muted leading-snug mt-1 line-clamp-1">
                          {tpl.desc}
                        </p>
                      )}

                      <div className="mt-2.5 pnr-sample-preview h-[76px] overflow-hidden text-[11px] leading-relaxed text-muted/90 font-mono select-none">
                        {previewLines.map((line, idx) => (
                          <p key={idx} className="truncate">
                            {line}
                          </p>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 pt-2.5 border-t border-line/60">
                      <button
                        type="button"
                        onClick={() => {
                          onInsertAtCursor(tpl);
                          onClose();
                        }}
                        aria-label={`Insert ${tpl.name} at cursor`}
                        className="text-[12.5px] font-medium text-accent hover:underline underline-offset-4 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Icon name="plus" className="w-3.5 h-3.5" />
                        <span>Insert at cursor</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onNewNoteFromTemplate(tpl);
                          onClose();
                        }}
                        aria-label={`New note from ${tpl.name}`}
                        className="text-[12.5px] font-medium text-muted hover:text-ink inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Icon name="brand" className="w-3.5 h-3.5" />
                        <span>New note</span>
                      </button>

                      {tpl.isCustom && (
                        <button
                          type="button"
                          onClick={() => deleteCustomTemplate(tpl.id)}
                          aria-label={`Delete custom template ${tpl.name}`}
                          className="ml-auto text-[12.5px] font-medium text-muted hover:text-err inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Icon name="trash" className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
