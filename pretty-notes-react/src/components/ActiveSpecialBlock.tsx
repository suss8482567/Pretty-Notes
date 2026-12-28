import type { Dispatch, SetStateAction } from "react";
import { wrapMermaidFence } from "../core/editor/mermaid-builder.ts";
import { serializeMarkdownTable } from "../core/editor/table-editing.ts";
import type { ActiveEdit } from "./block-editor-helpers.ts";
import { MermaidVisualBuilder } from "./MermaidVisualBuilder.tsx";
import { SharedTableEditor } from "./SharedTableEditor.tsx";

export function ActiveSpecialBlock({
  activeEdit,
  setActiveEdit,
  onCommit,
  onCancelMermaid
}: {
  activeEdit: ActiveEdit;
  setActiveEdit: Dispatch<SetStateAction<ActiveEdit | null>>;
  onCommit: (override?: { value: string; skipSlashStrip?: boolean }) => void;
  onCancelMermaid: () => void;
}) {
  if (activeEdit.editorKind === "table" && activeEdit.tableState) {
    return (
      <div id="pnr-active-block" className="my-2">
        <SharedTableEditor
          table={activeEdit.tableState}
          rawMarkdown={activeEdit.value}
          rawMode={Boolean(activeEdit.tableRawMode)}
          variant="desktop"
          focusCell={activeEdit.focusCell}
          onChangeTable={nextTable =>
            setActiveEdit(prev =>
              prev ? { ...prev, tableState: nextTable, value: serializeMarkdownTable(nextTable), focusCell: null } : prev
            )
          }
          onChangeRaw={nextRaw => setActiveEdit(prev => (prev ? { ...prev, value: nextRaw } : prev))}
          onToggleRawMode={(nextRawMode, parsed) =>
            setActiveEdit(prev =>
              prev
                ? {
                    ...prev,
                    tableRawMode: nextRawMode,
                    ...(parsed ? { tableState: parsed, value: serializeMarkdownTable(parsed) } : {})
                  }
                : prev
            )
          }
          onDone={() => onCommit()}
        />
      </div>
    );
  }

  return (
    <div id="pnr-active-block" className="my-2 rounded-xl bg-panel border border-line p-3.5">
      <MermaidVisualBuilder
        initialDef={activeEdit.value}
        variant="desktop"
        onSave={nextDef => onCommit({ value: wrapMermaidFence(nextDef), skipSlashStrip: true })}
        onCancel={onCancelMermaid}
      />
    </div>
  );
}
