import { useRef } from "react";
import type { KeyboardEvent } from "react";
import type { SyntaxToolbarAction } from "../state/note-helpers.ts";
import { Icon } from "./icons.tsx";
import type { IconName } from "./icons.tsx";

export type ToolbarCommand =
  | SyntaxToolbarAction
  | { kind: "insertBlock"; snippetId: "table" | "mindmap" | "flowchart" | "chart" }
  | { kind: "slash" };

interface ToolbarBtn {
  label: string;
  icon: IconName;
  command: ToolbarCommand;
}

const GROUPS: readonly (readonly ToolbarBtn[])[] = [
  [
    { label: "Heading 1", icon: "h1", command: { kind: "prefix", prefix: "h1" } },
    { label: "Heading 2", icon: "h2", command: { kind: "prefix", prefix: "h2" } },
    { label: "Heading 3", icon: "h3", command: { kind: "prefix", prefix: "h3" } }
  ],
  [
    { label: "Bold", icon: "bold", command: { kind: "wrap", marker: "**", placeholder: "bold" } },
    { label: "Italic", icon: "italic", command: { kind: "wrap", marker: "*", placeholder: "italic" } },
    { label: "Underline", icon: "underline", command: { kind: "wrap", marker: "<u>", placeholder: "underline" } },
    { label: "Strikethrough", icon: "strike", command: { kind: "wrap", marker: "<s>", placeholder: "text" } },
    { label: "Highlight", icon: "highlight", command: { kind: "wrap", marker: "==", placeholder: "highlight" } },
    { label: "Inline code", icon: "code", command: { kind: "wrap", marker: "`", placeholder: "code" } }
  ],
  [
    { label: "Bullet list", icon: "list", command: { kind: "prefix", prefix: "bullet" } },
    { label: "Numbered list", icon: "numbered", command: { kind: "prefix", prefix: "numbered" } },
    { label: "Checklist", icon: "checklist", command: { kind: "prefix", prefix: "task" } },
    { label: "Outdent", icon: "outdent", command: { kind: "indent", delta: -1 } },
    { label: "Indent", icon: "indent", command: { kind: "indent", delta: 1 } }
  ],
  [
    { label: "Blockquote", icon: "quote", command: { kind: "prefix", prefix: "quote" } },
    { label: "Divider", icon: "divider", command: { kind: "divider" } },
    { label: "Insert table", icon: "table", command: { kind: "insertBlock", snippetId: "table" } },
    { label: "Insert mindmap", icon: "mindmap", command: { kind: "insertBlock", snippetId: "mindmap" } },
    { label: "Insert pie chart", icon: "chart", command: { kind: "insertBlock", snippetId: "chart" } },
    { label: "Slash commands", icon: "slash", command: { kind: "slash" } }
  ]
];

interface FormattingToolbarProps {
  isEditing: boolean;
  onCommand: (command: ToolbarCommand) => void;
  onDoneEditing: () => void;
}

export function FormattingToolbar({
  isEditing,
  onCommand,
  onDoneEditing
}: FormattingToolbarProps) {
  const barRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
    const buttons = Array.from(barRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    if (!buttons.length) return;
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0) return;
    e.preventDefault();
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % buttons.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + buttons.length) % buttons.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = buttons.length - 1;
    buttons[nextIdx].focus();
  };

  return (
    <div
      ref={barRef}
      id="pnr-toolbar"
      role="toolbar"
      aria-label="Formatting"
      aria-controls="pnr-note-document"
      onKeyDown={handleKeyDown}
      onMouseDown={e => {
        // Keep focus inside the active textarea when clicking toolbar controls.
        e.preventDefault();
      }}
      className="h-[var(--desk-bar-sub-h)] px-5 border-b border-line bg-[var(--glass-bar-bg)] [backdrop-filter:blur(20px)_saturate(160%)] [-webkit-backdrop-filter:blur(20px)_saturate(160%)] flex items-center justify-between gap-2 overflow-x-auto shrink-0"
    >
      <div className="flex items-center gap-1 min-w-0">
        {GROUPS.map((group, gIdx) => (
          <div key={gIdx} role="group" className="flex items-center gap-0.5 shrink-0">
            {gIdx > 0 && <span aria-hidden="true" className="w-px h-4 bg-line mx-1.5" />}
            {group.map(btn => (
              <button
                key={btn.label}
                type="button"
                onClick={() => onCommand(btn.command)}
                aria-label={btn.label}
                title={btn.label}
                className="h-7 w-7 inline-flex items-center justify-center rounded-md text-muted hover:text-ink hover:bg-panel-hover transition-colors shrink-0 cursor-pointer"
              >
                <Icon name={btn.icon} className="w-[15px] h-[15px]" />
              </button>
            ))}
          </div>
        ))}
      </div>

      {isEditing && (
        <button
          type="button"
          onClick={onDoneEditing}
          className="h-7 px-3 inline-flex items-center gap-1.5 rounded-md bg-accent-soft text-accent text-[12.5px] font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Icon name="check" className="w-3.5 h-3.5" />
          <span>Done</span>
        </button>
      )}
    </div>
  );
}
