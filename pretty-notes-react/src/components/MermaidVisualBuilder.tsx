import { useEffect, useRef, useState } from "react";
import {
  createMermaidDraftState,
  getMermaidDiagramTitle,
  getMermaidDraftDef,
  switchMermaidDraftMode
} from "../core/editor/mermaid-builder.ts";
import type { MermaidDraftState } from "../core/editor/mermaid-builder.ts";
import { validateMermaidSyntax } from "../core/editor/preview.ts";
import { Icon } from "./icons.tsx";
import { MermaidVisualFields } from "./MermaidVisualFields.tsx";

interface MermaidVisualBuilderProps {
  initialDef: string;
  variant: "desktop" | "phone";
  onSave: (nextDef: string) => void | Promise<void>;
  onCancel: () => void;
  onDelete?: () => void;
}

export function MermaidVisualBuilder({
  initialDef,
  variant,
  onSave,
  onCancel,
  onDelete
}: MermaidVisualBuilderProps) {
  const [draft, setDraft] = useState<MermaidDraftState>(() => createMermaidDraftState(initialDef));
  const [errorMsg, setErrorMsg] = useState("");
  const [validating, setValidating] = useState(false);
  const rawTextareaRef = useRef<HTMLTextAreaElement>(null);
  const isPhone = variant === "phone";

  useEffect(() => {
    setDraft(createMermaidDraftState(initialDef));
    setErrorMsg("");
  }, [initialDef]);

  useEffect(() => {
    if ((draft.rawMode || !draft.model) && rawTextareaRef.current) {
      rawTextareaRef.current.focus();
    }
  }, [draft.rawMode, draft.model]);

  const titleLabel = getMermaidDiagramTitle(draft.model, draft.rawDef);

  const handleToggleMode = () => {
    const res = switchMermaidDraftMode(draft);
    setDraft(res.draft);
    setErrorMsg(res.error);
  };

  const handleSave = async () => {
    if (validating) return;
    const nextDef = getMermaidDraftDef(draft).trim();
    setValidating(true);
    const check = await validateMermaidSyntax(nextDef);
    setValidating(false);
    if (!check.valid) {
      setErrorMsg(`Check diagram syntax: ${check.message}`);
      return;
    }
    setErrorMsg("");
    await onSave(nextDef);
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="text-[12px] font-semibold text-muted">{titleLabel}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleToggleMode}
            className={`${isPhone ? "min-h-10 px-3" : "h-7 px-2.5"} inline-flex items-center gap-1.5 rounded-md text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap cursor-pointer`}
          >
            <Icon name={draft.rawMode ? "mindmap" : "code"} className="w-3.5 h-3.5" />
            <span>{draft.rawMode ? "Visual" : "Raw code"}</span>
          </button>
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              aria-label="Remove diagram"
              title="Remove diagram"
              className={`${isPhone ? "min-h-10 min-w-10" : "h-7 w-7"} inline-flex items-center justify-center rounded-md text-muted hover:text-err hover:bg-panel-hover transition-colors cursor-pointer`}
            >
              <Icon name="trash" className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {draft.rawMode || !draft.model ? (
        <textarea
          ref={rawTextareaRef}
          rows={Math.max(5, draft.rawDef.split("\n").length + 1)}
          value={draft.rawDef}
          aria-label="Mermaid diagram code"
          spellCheck={false}
          onChange={e => {
            setDraft(prev => ({ ...prev, rawDef: e.target.value }));
            setErrorMsg("");
          }}
          onKeyDown={e => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              void handleSave();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onCancel();
            }
          }}
          className={`w-full rounded-lg border-0 px-3 py-2.5 font-mono leading-relaxed text-ink resize-y focus:outline-none focus:ring-1 focus:ring-line-strong ${
            isPhone ? "bg-panel text-[15px]" : "bg-panel-alt text-[13.5px]"
          }`}
        />
      ) : (
        <MermaidVisualFields
          model={draft.model}
          variant={variant}
          onChange={nextModel => {
            setDraft(prev => ({ ...prev, model: nextModel }));
            setErrorMsg("");
          }}
        />
      )}

      {errorMsg && (
        <div role="alert" className="pnr-mmd-err m-0">
          {errorMsg}
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className={`${isPhone ? "min-h-10 px-3.5" : "h-7 px-3"} rounded-md text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer`}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={validating}
          onClick={() => void handleSave()}
          className={`${isPhone ? "min-h-10 px-4" : "h-7 px-3"} inline-flex items-center gap-1.5 rounded-md bg-accent text-accent-ink text-[12.5px] font-medium hover:opacity-90 disabled:opacity-60 transition-opacity whitespace-nowrap cursor-pointer`}
        >
          <Icon name="check" className="w-3.5 h-3.5" />
          <span>{validating ? "Checking…" : "Save"}</span>
        </button>
      </div>
    </div>
  );
}
