import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons.tsx";

const STARTER_PROMPTS = [
  "Turn action items into a checklist with owners",
  "Rewrite as a brief executive update",
  "Extract key questions we still need to answer"
];

interface CustomPromptDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (instruction: string) => void;
}

export function CustomPromptDialog({ open, onClose, onSubmit }: CustomPromptDialogProps) {
  const [instruction, setInstruction] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const handleSubmit = () => {
    const trimmed = instruction.trim();
    if (!trimmed) return;
    setInstruction("");
    onClose();
    onSubmit(trimmed);
  };

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby="pnr-custom-prompt-title"
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="pnr-glass-panel rounded-2xl p-0 text-ink w-[min(520px,calc(100vw-2.5rem))] m-auto backdrop:bg-black/35 backdrop:[backdrop-filter:blur(3px)]"
    >
      <form
        onSubmit={e => {
          e.preventDefault();
          handleSubmit();
        }}
        className="flex flex-col"
      >
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
          <div>
            <h2
              id="pnr-custom-prompt-title"
              className="font-serif text-[18px] font-semibold tracking-tight text-ink"
            >
              Custom AI instruction
            </h2>
            <p className="text-[12.5px] text-muted mt-0.5">
              Output opens in the side result panel so your note stays untouched.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close custom prompt dialog"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer shrink-0"
          >
            <Icon name="x" className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-3">
          <label htmlFor="pnr-custom-prompt-input" className="sr-only">
            Instruction
          </label>
          <textarea
            ref={inputRef}
            id="pnr-custom-prompt-input"
            rows={4}
            value={instruction}
            onChange={e => setInstruction(e.target.value)}
            onKeyDown={e => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Describe what you want to create or extract from this note…"
            className="w-full rounded-xl bg-panel/80 border border-line px-3.5 py-2.5 text-[14px] text-ink placeholder:text-muted focus:border-accent focus:outline-none resize-y leading-relaxed"
          />

          <div className="flex flex-col gap-1">
            {STARTER_PROMPTS.map(prompt => (
              <button
                key={prompt}
                type="button"
                onClick={() => {
                  setInstruction(prompt);
                  inputRef.current?.focus();
                }}
                className="text-left px-2.5 py-1.5 rounded-lg text-[12.5px] text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-line flex items-center justify-between gap-3">
          <span className="text-[12px] text-muted">Ctrl+Enter to run</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-[var(--control-h)] px-3 rounded-lg text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!instruction.trim()}
              className="h-[var(--control-h)] px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-accent text-accent-ink text-[13px] font-medium hover:opacity-90 disabled:opacity-45 transition-opacity cursor-pointer"
            >
              <Icon name="sparkles" className="w-3.5 h-3.5" />
              <span>Run</span>
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
