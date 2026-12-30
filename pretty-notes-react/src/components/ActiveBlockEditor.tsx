import type { KeyboardEvent, RefObject } from "react";
import {
  handleListBackspace,
  handleListEnter,
  indentLines
} from "../core/editor/list-editing.ts";
import type { SlashCommand } from "../core/editor/slash-commands.ts";
import { autoSizeTextarea } from "./block-editor-helpers.ts";
import type { SlashState } from "./block-editor-helpers.ts";

interface ActiveBlockEditorProps {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  placeholder: string;
  slash: SlashState;
  onValueChange: (val: string) => void;
  onCursorCheck: (val: string, el: HTMLTextAreaElement) => void;
  onSlashMove: (delta: number) => void;
  onSlashExecute: (item: SlashCommand) => void;
  onSlashClose: () => void;
  onCommit: () => void;
}

export function ActiveBlockEditor({
  textareaRef,
  value,
  placeholder,
  slash,
  onValueChange,
  onCursorCheck,
  onSlashMove,
  onSlashExecute,
  onSlashClose,
  onCommit
}: ActiveBlockEditorProps) {
  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;

    if (slash.open) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        onSlashMove(1);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        onSlashMove(-1);
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && slash.items.length > 0) {
        e.preventDefault();
        onSlashExecute(slash.items[slash.activeIndex] ?? slash.items[0]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        onSlashClose();
        return;
      }
    }

    if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key === "Enter")) {
      e.preventDefault();
      onCommit();
      return;
    }

    if (e.key === "Tab") {
      e.preventDefault();
      const res = indentLines(el.value, el.selectionStart, el.selectionEnd, e.shiftKey ? -2 : 2);
      onValueChange(res.value);
      requestAnimationFrame(() => {
        el.setSelectionRange(res.selectionStart, res.selectionEnd);
        autoSizeTextarea(el);
      });
      return;
    }

    if (e.key === "Enter" && !e.shiftKey) {
      const res = handleListEnter(el.value, el.selectionStart, el.selectionEnd);
      if (res.handled) {
        e.preventDefault();
        onValueChange(res.value);
        requestAnimationFrame(() => {
          el.setSelectionRange(res.selectionStart, res.selectionEnd);
          autoSizeTextarea(el);
        });
      }
      return;
    }

    if (e.key === "Backspace") {
      const res = handleListBackspace(el.value, el.selectionStart, el.selectionEnd);
      if (res.handled) {
        e.preventDefault();
        onValueChange(res.value);
        requestAnimationFrame(() => {
          el.setSelectionRange(res.selectionStart, res.selectionEnd);
          autoSizeTextarea(el);
        });
      }
    }
  };

  const activeSlashItem = slash.open ? slash.items[slash.activeIndex] : undefined;

  return (
    <div id="pnr-active-block" className="my-1">
      <textarea
        ref={textareaRef}
        value={value}
        placeholder={placeholder}
        aria-label="Markdown block editor"
        aria-controls={slash.open ? "pnr-slash-menu" : undefined}
        aria-expanded={slash.open ? true : undefined}
        aria-activedescendant={activeSlashItem ? `pnr-slash-opt-${activeSlashItem.id}` : undefined}
        spellCheck
        onChange={e => {
          const val = e.target.value;
          onValueChange(val);
          autoSizeTextarea(e.target);
          onCursorCheck(val, e.target);
        }}
        onKeyDown={handleKeyDown}
        onClick={e => onCursorCheck(e.currentTarget.value, e.currentTarget)}
        className="w-full min-h-[44px] resize-none overflow-hidden rounded-lg bg-panel px-3 py-2 border border-line-strong text-ink leading-relaxed [font-family:var(--editor-font)] [font-size:var(--editor-size)] focus:outline-none focus:border-accent transition-colors"
      />
      <div className="mt-1 flex items-center justify-between text-[11.5px] text-muted px-0.5">
        <span>Type / for commands · Esc or click outside to finish</span>
        <button
          type="button"
          onClick={() => onCommit()}
          className="text-accent font-medium hover:underline underline-offset-4 cursor-pointer"
        >
          Done
        </button>
      </div>
    </div>
  );
}
