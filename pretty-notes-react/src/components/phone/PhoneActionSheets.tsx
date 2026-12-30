import { useEffect, useRef, useState } from "react";
import type { AiActionId } from "../../core/ai/prompts.ts";
import { deriveTitle } from "../../core/storage/notes.ts";
import type { NoteRecord } from "../../core/storage/keys.ts";
import { Icon } from "../icons.tsx";
import { PhoneBottomSheet } from "./PhoneBottomSheet.tsx";

const POLISH_TONES: ReadonlyArray<{ id: AiActionId; label: string }> = [
  { id: "polishGeneral", label: "General" },
  { id: "polishProfessional", label: "Professional" },
  { id: "polishSimple", label: "Simple" },
  { id: "polishFriendly", label: "Friendly" }
];

export function PhoneAiWritingSheet({
  open,
  backendLabel,
  isAiAvailable,
  selectionWordCount,
  canUndoAi,
  onClose,
  onRunAction,
  onOpenCustomPrompt,
  onUndoLastAi,
  onOpenSettings
}: {
  open: boolean;
  backendLabel: string;
  isAiAvailable: boolean;
  selectionWordCount: number;
  canUndoAi: boolean;
  onClose: () => void;
  onRunAction: (action: AiActionId) => void;
  onOpenCustomPrompt: () => void;
  onUndoLastAi: () => void;
  onOpenSettings: () => void;
}) {
  const [toneOpen, setToneOpen] = useState(false);

  return (
    <PhoneBottomSheet
      open={open}
      onClose={() => {
        setToneOpen(false);
        onClose();
      }}
      title="AI Writing"
      subtitle={
        selectionWordCount > 0
          ? `Applying to ${selectionWordCount} selected words · ${backendLabel}`
          : isAiAvailable
            ? `Model: ${backendLabel}`
            : `Provider not configured · ${backendLabel}`
      }
      headerRight={
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenSettings();
          }}
          className="min-h-10 px-2.5 rounded-xl text-[13px] font-medium text-accent cursor-pointer"
        >
          AI setup
        </button>
      }
    >
      <div className="flex flex-col divide-y divide-line/60">
        <button
          type="button"
          onClick={() => {
            onClose();
            onRunAction("pretty");
          }}
          className="min-h-12 py-2.5 w-full text-left inline-flex items-start gap-3 text-ink cursor-pointer"
        >
          <Icon name="sparkles" className="w-4.5 h-4.5 text-accent mt-0.5 shrink-0" />
          <div className="min-w-0">
            <div className="text-[15px] font-medium leading-snug">
              {selectionWordCount > 0 ? "Pretty selection" : "Pretty"}
            </div>
            <div className="text-[12.5px] text-muted">Structure text keeping every word verbatim</div>
          </div>
        </button>

        <div className="py-1">
          <div className="min-h-12 py-1.5 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onRunAction("polishGeneral");
              }}
              className="flex-1 min-w-0 text-left inline-flex items-start gap-3 text-ink cursor-pointer"
            >
              <Icon name="wand" className="w-4.5 h-4.5 text-muted mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-[15px] font-medium leading-snug">
                  {selectionWordCount > 0 ? "Polish selection" : "Polish"}
                </div>
                <div className="text-[12.5px] text-muted">Fix grammar and flow cleanly</div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setToneOpen(v => !v)}
              aria-expanded={toneOpen}
              className="min-h-10 px-2.5 text-[13px] font-medium text-accent shrink-0 cursor-pointer"
            >
              {toneOpen ? "Hide tones" : "Tone"}
            </button>
          </div>
          {toneOpen && (
            <div className="pl-7 pb-2 flex flex-wrap gap-x-4 gap-y-1">
              {POLISH_TONES.map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    onRunAction(t.id);
                  }}
                  className="min-h-10 text-[13.5px] font-medium text-accent hover:underline underline-offset-4 cursor-pointer"
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {(
          [
            { action: "proofread", icon: "check", title: "Proofread", desc: "Check spelling and punctuation" },
            { action: "summary", icon: "summary", title: "Summarize", desc: "Key takeaways in side output" },
            { action: "suggest", icon: "lightbulb", title: "Suggest", desc: "Ideas and missing angles" },
            { action: "extend", icon: "expand", title: "Extend note", desc: "Continue writing neatly" }
          ] as const
        ).map(item => (
          <button
            key={item.action}
            type="button"
            onClick={() => {
              onClose();
              onRunAction(item.action);
            }}
            className="min-h-12 py-2.5 w-full text-left inline-flex items-start gap-3 text-ink cursor-pointer"
          >
            <Icon name={item.icon} className="w-4.5 h-4.5 text-muted mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-[15px] font-medium leading-snug">{item.title}</div>
              <div className="text-[12.5px] text-muted">{item.desc}</div>
            </div>
          </button>
        ))}

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenCustomPrompt();
          }}
          className="min-h-12 py-2.5 w-full text-left inline-flex items-start gap-3 text-ink cursor-pointer"
        >
          <Icon name="message" className="w-4.5 h-4.5 text-muted mt-0.5 shrink-0" />
          <div className="min-w-0">
            <div className="text-[15px] font-medium leading-snug">Custom instruction…</div>
            <div className="text-[12.5px] text-muted">Run your own prompt on this note</div>
          </div>
        </button>

        {canUndoAi && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onUndoLastAi();
            }}
            className="min-h-12 py-2.5 w-full text-left inline-flex items-center gap-3 text-accent cursor-pointer"
          >
            <Icon name="undo" className="w-4.5 h-4.5 shrink-0" />
            <span className="text-[15px] font-medium">Undo last AI edit</span>
          </button>
        )}
      </div>
    </PhoneBottomSheet>
  );
}

export function PhoneDiagramsSheet({
  open,
  onClose,
  onInsertKind,
  onGenerateAiDiagram
}: {
  open: boolean;
  onClose: () => void;
  onInsertKind: (cmdId: "table" | "mindmap" | "flowchart" | "chart") => void;
  onGenerateAiDiagram: () => void;
}) {
  return (
    <PhoneBottomSheet open={open} onClose={onClose} title="Tables & Diagrams">
      <div className="flex flex-col divide-y divide-line/60">
        {(
          [
            { id: "table", icon: "table", label: "Insert table", desc: "Visual grid with rows, columns & Markdown mode" },
            { id: "mindmap", icon: "mindmap", label: "Insert mindmap", desc: "Hierarchical concept map" },
            { id: "flowchart", icon: "flowchart", label: "Insert flowchart", desc: "Steps, branches & decisions" },
            { id: "chart", icon: "chart", label: "Insert pie chart", desc: "Visual data breakdown" }
          ] as const
        ).map(item => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              onClose();
              onInsertKind(item.id);
            }}
            className="min-h-12 py-2.5 w-full text-left inline-flex items-start gap-3 text-ink cursor-pointer"
          >
            <Icon name={item.icon} className="w-4.5 h-4.5 text-muted mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-[15px] font-medium leading-snug">{item.label}</div>
              <div className="text-[12.5px] text-muted">{item.desc}</div>
            </div>
          </button>
        ))}

        <button
          type="button"
          onClick={() => {
            onClose();
            onGenerateAiDiagram();
          }}
          className="min-h-12 py-2.5 w-full text-left inline-flex items-start gap-3 text-accent cursor-pointer"
        >
          <Icon name="sparkles" className="w-4.5 h-4.5 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <div className="text-[15px] font-medium leading-snug">Generate diagram with AI</div>
            <div className="text-[12.5px] text-muted">Turn this note into a Mermaid chart</div>
          </div>
        </button>
      </div>
    </PhoneBottomSheet>
  );
}

export function PhoneNoteActionsSheet({
  note,
  open,
  onClose,
  onDuplicate,
  onExport,
  onDelete
}: {
  note: NoteRecord | null;
  open: boolean;
  onClose: () => void;
  onDuplicate: (noteId: string) => void;
  onExport: (noteId: string) => void;
  onDelete: (noteId: string) => void;
}) {
  const [holding, setHolding] = useState(false);
  const [confirmArmed, setConfirmArmed] = useState(false);
  const timerRef = useRef<number | null>(null);
  const holdSourceRef = useRef<"pointer" | "keyboard" | null>(null);
  const suppressNextClickRef = useRef(false);
  const cancelConfirmBtnRef = useRef<HTMLButtonElement>(null);

  const cancelHold = () => {
    setHolding(false);
    holdSourceRef.current = null;
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) {
      cancelHold();
      setConfirmArmed(false);
      suppressNextClickRef.current = false;
    }
  }, [open, note?.id]);

  useEffect(() => {
    if (confirmArmed) {
      requestAnimationFrame(() => cancelConfirmBtnRef.current?.focus());
    }
  }, [confirmArmed]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!note) return null;
  const noteTitle = deriveTitle(note.body, note.title || "");
  const deleteHintId = `pnr-del-hint-${note.id}`;

  const commitDelete = () => {
    cancelHold();
    setConfirmArmed(false);
    onClose();
    onDelete(note.id);
  };

  const startHold = (source: "pointer" | "keyboard") => {
    if (holdSourceRef.current === source && timerRef.current !== null) return;
    holdSourceRef.current = source;
    setHolding(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(commitDelete, 950);
  };

  return (
    <PhoneBottomSheet open={open} onClose={onClose} title={noteTitle} subtitle="Note actions">
      <div className="flex flex-col divide-y divide-line/60">
        <button
          type="button"
          onClick={() => {
            onClose();
            onDuplicate(note.id);
          }}
          className="min-h-12 py-2.5 w-full text-left inline-flex items-center gap-3 text-[15px] text-ink cursor-pointer"
        >
          <Icon name="copy" className="w-4.5 h-4.5 text-muted shrink-0" />
          <span>Duplicate note</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onClose();
            onExport(note.id);
          }}
          className="min-h-12 py-2.5 w-full text-left inline-flex items-center gap-3 text-[15px] text-ink cursor-pointer"
        >
          <Icon name="download" className="w-4.5 h-4.5 text-muted shrink-0" />
          <span>Export Markdown</span>
        </button>

        <div className="pt-3 mt-1">
          {confirmArmed ? (
            <div className="flex flex-col gap-2.5" role="region" aria-label="Confirm delete note">
              <p role="status" aria-live="polite" className="text-[13px] text-ink leading-snug">
                Delete "{noteTitle}"? You can undo right after deleting.
              </p>
              <div className="flex items-center gap-2">
                <button
                  ref={cancelConfirmBtnRef}
                  type="button"
                  onClick={() => setConfirmArmed(false)}
                  className="flex-1 min-h-11 px-4 rounded-xl text-[14px] font-medium text-muted hover:text-ink hover:bg-panel-hover/65 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={commitDelete}
                  aria-label={`Confirm delete "${noteTitle}"`}
                  className="flex-1 min-h-11 px-4 rounded-xl bg-err text-[var(--pnr-on)] text-[14px] font-semibold hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Icon name="trash" className="w-4 h-4 shrink-0" />
                  <span>Confirm delete</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <button
                type="button"
                aria-describedby={deleteHintId}
                onPointerDown={e => {
                  if (e.pointerType === "mouse" && e.button !== 0) return;
                  suppressNextClickRef.current = true;
                  startHold("pointer");
                }}
                onPointerUp={() => {
                  if (holdSourceRef.current === "pointer") cancelHold();
                }}
                onPointerLeave={() => {
                  if (holdSourceRef.current === "pointer") cancelHold();
                }}
                onPointerCancel={() => {
                  if (holdSourceRef.current === "pointer") cancelHold();
                }}
                onKeyDown={e => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  e.preventDefault();
                  if (!e.repeat) startHold("keyboard");
                }}
                onKeyUp={e => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  if (holdSourceRef.current === "keyboard") {
                    e.preventDefault();
                    cancelHold();
                    setConfirmArmed(true);
                  }
                }}
                onBlur={() => {
                  if (holdSourceRef.current) cancelHold();
                }}
                onClick={e => {
                  if (suppressNextClickRef.current) {
                    suppressNextClickRef.current = false;
                    return;
                  }
                  if (e.detail === 0 || holdSourceRef.current === null) {
                    cancelHold();
                    setConfirmArmed(true);
                  }
                }}
                className="min-h-12 w-full px-4 rounded-xl bg-err-soft text-err font-semibold text-[14.5px] inline-flex items-center justify-center gap-2 relative overflow-hidden select-none cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className={`absolute inset-0 bg-err/20 origin-left transition-transform ${
                    holding ? "scale-x-100 duration-950 ease-linear" : "scale-x-0 duration-150 ease-[var(--pnr-ease-out)]"
                  }`}
                />
                <Icon name="trash" className="w-4 h-4 relative z-10" />
                <span className="relative z-10">
                  {holding ? "Keep holding to delete…" : "Hold to delete note"}
                </span>
              </button>
              <p id={deleteHintId} className="mt-1.5 text-[11.5px] text-muted text-center">
                Hold with touch or Space/Enter, or press once to confirm deletion.
              </p>
            </>
          )}
        </div>
      </div>
    </PhoneBottomSheet>
  );
}
