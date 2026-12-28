import { useEffect, useState } from "react";
import {
  exportStandaloneMermaidSvg,
  getShortMermaidError,
  renderMermaidSvgSafe
} from "../core/editor/preview.ts";
import { Icon } from "./icons.tsx";
import { MermaidVisualBuilder } from "./MermaidVisualBuilder.tsx";

interface MermaidPhoneCardProps {
  idPrefix: string;
  def: string;
  isEditing: boolean;
  themeKey: string;
  onStartEdit: () => void;
  onSave: (nextDef: string) => void;
  onCancel: () => void;
  onDelete: () => void;
  onExported?: (ok: boolean) => void;
}

export function MermaidPhoneCard({
  idPrefix,
  def,
  isEditing,
  themeKey,
  onStartEdit,
  onSave,
  onCancel,
  onDelete,
  onExported
}: MermaidPhoneCardProps) {
  const [svgHtml, setSvgHtml] = useState<string>("");
  const [renderError, setRenderError] = useState<string>("");

  useEffect(() => {
    if (isEditing) return;
    let cancelled = false;
    setRenderError("");
    renderMermaidSvgSafe(idPrefix, def)
      .then(svg => {
        if (cancelled) return;
        setSvgHtml(svg);
      })
      .catch(err => {
        if (cancelled) return;
        setSvgHtml("");
        setRenderError(`Check diagram syntax: ${getShortMermaidError(err)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [def, idPrefix, isEditing, themeKey]);

  if (isEditing) {
    return (
      <div className="rounded-xl bg-panel-alt p-3 flex flex-col gap-2">
        <MermaidVisualBuilder
          initialDef={def}
          variant="phone"
          onSave={onSave}
          onCancel={onCancel}
          onDelete={onDelete}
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
      {renderError ? (
        <div role="alert" className="pnr-mmd-err m-0">
          {renderError}
        </div>
      ) : svgHtml ? (
        <div className="pnr-mmd-svg p-1 overflow-x-auto" dangerouslySetInnerHTML={{ __html: svgHtml }} />
      ) : (
        <div className="p-4 text-center text-[13px] text-muted">Rendering diagram…</div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-[12.5px] text-muted">Mermaid diagram</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              exportStandaloneMermaidSvg(def, `${idPrefix}.svg`)
                .then(ok => onExported?.(ok))
                .catch(() => onExported?.(false));
            }}
            className="min-h-9 px-2.5 inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
          >
            <Icon name="download" className="w-3.5 h-3.5" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={onStartEdit}
            className="min-h-9 px-2.5 inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
          >
            <Icon name="edit" className="w-3.5 h-3.5" />
            <span>Edit</span>
          </button>
        </div>
      </div>
    </div>
  );
}
