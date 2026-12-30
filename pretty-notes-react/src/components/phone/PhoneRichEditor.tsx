import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from "react";
import { NOTE_KEYS } from "../../core/storage/keys.ts";
import type { NoteRecord } from "../../core/storage/keys.ts";
import { loadJSON, saveJSON } from "../../core/storage/adapter.ts";
import { formatDateTimeLabel } from "../../core/storage/notes.ts";
import { computeNoteStats } from "../../core/storage/preferences.ts";
import {
  createHistoryStack,
  hasLeadingMarkdownH1,
  joinDocumentSegments,
  serializeRichElementToMarkdown,
  splitDocumentSegments,
  textMarkdownToEditorHtml
} from "../../core/editor/rich-document.ts";
import type { DocumentSegment } from "../../core/editor/rich-document.ts";
import { getSlashInsertionSnippet } from "../../core/editor/slash-commands.ts";
import { computeFontPinchSize } from "../../core/motion/gesture-math.ts";
import {
  evaluateHeaderNoteSwipe,
  insertDocumentSegmentAfter,
  patchDocumentSegment,
  removeDocumentSegment
} from "../../core/motion/phone-shell-math.ts";
import type { SelectionScope } from "../../core/diff/selection-range.ts";
import { TablePhoneCard } from "../TablePhoneCard.tsx";
import { MermaidPhoneCard } from "../MermaidPhoneCard.tsx";
import {
  placeCaretAtEnd,
  runRichFormatCommand
} from "./phone-rich-ops.ts";
import type { PhoneRichFormatCommand } from "./phone-rich-ops.ts";
import {
  EMPTY_MOBILE_FORMAT_STATE,
  getActiveFormatsFromZone,
  getRichSelectionScope,
  removeTrailingSlashToken
} from "./phone-rich-selection.ts";
import type { MobileFormatState, SlashTriggerContext } from "./phone-rich-selection.ts";
import { PhoneRichTextZone } from "./PhoneRichTextZone.tsx";

export type { PhoneRichFormatCommand } from "./phone-rich-ops.ts";

export interface PhoneRichEditorHandle {
  undo: () => void;
  redo: () => void;
  commit: () => void;
  focusTitle: () => void;
  focusBody: () => void;
  blurAll: () => void;
  applyFormat: (cmd: PhoneRichFormatCommand) => void;
  insertSlashSnippet: (cmdId: string, slashCtx?: SlashTriggerContext | null) => void;
  getSelectionScope: () => SelectionScope | null;
}

interface PhoneRichEditorProps {
  note: NoteRecord;
  themeKey: string;
  reducedMotion: boolean;
  onUpdateBody: (body: string, opts?: { immediate?: boolean }) => void;
  onUpdateTitle: (title: string, opts?: { immediate?: boolean }) => void;
  onOpenTableSheet: (segIdx: number) => void;
  onOpenMermaidSheet: (segIdx: number) => void;
  onTriggerSlash: (ctx: SlashTriggerContext) => void;
  onSlashQueryChange: (ctx: SlashTriggerContext | null) => void;
  onStepNote: (delta: -1 | 1) => void;
  onEditingChange: (editing: boolean) => void;
  onTypingActivity: () => void;
  onFormatStateChange: (state: MobileFormatState) => void;
  onHistoryStateChange: (canUndo: boolean, canRedo: boolean) => void;
  onExportedSvg?: (ok: boolean) => void;
}

const MIN_MOBILE_FONT = 13;
const MAX_MOBILE_FONT = 24;

export const PhoneRichEditor = forwardRef<PhoneRichEditorHandle, PhoneRichEditorProps>(
  function PhoneRichEditor(
    {
      note,
      themeKey,
      reducedMotion,
      onUpdateBody,
      onUpdateTitle,
      onOpenTableSheet,
      onOpenMermaidSheet,
      onTriggerSlash,
      onSlashQueryChange,
      onStepNote,
      onEditingChange,
      onTypingActivity,
      onFormatStateChange,
      onHistoryStateChange,
      onExportedSvg
    },
    ref
  ) {
    const [mobileFontSize, setMobileFontSize] = useState<number>(() => {
      const saved = loadJSON<number>(NOTE_KEYS.mobileFontSize, 16);
      return Number.isFinite(saved) ? Math.min(MAX_MOBILE_FONT, Math.max(MIN_MOBILE_FONT, saved)) : 16;
    });
    const [pinchFeedbackVisible, setPinchFeedbackVisible] = useState(false);
    const [domRevision, setDomRevision] = useState(0);

    const flowRef = useRef<HTMLDivElement>(null);
    const titleRef = useRef<HTMLTextAreaElement>(null);
    const zoneRefs = useRef<Map<number, HTMLDivElement>>(new Map());
    const lastActiveZoneSegRef = useRef<number>(0);
    const lastSyncedNoteRef = useRef<{ id: string; body: string }>({ id: note.id, body: note.body });
    const blurTimerRef = useRef<number | null>(null);
    const pinchTimerRef = useRef<number | null>(null);
    const pinchStartRef = useRef<{ size: number; dist: number } | null>(null);
    const pinchDirtyRef = useRef(false);
    const mobileFontSizeRef = useRef(mobileFontSize);
    mobileFontSizeRef.current = mobileFontSize;
    const metaSwipeRef = useRef<{ x: number; y: number } | null>(null);
    const historyRef = useRef(createHistoryStack(80));
    const historyPushTimerRef = useRef<number | null>(null);

    const segments = useMemo<DocumentSegment[]>(
      () => splitDocumentSegments(note.body || ""),
      [note.body]
    );
    const segmentKey = useMemo(() => segments.map(s => s.type).join("|"), [segments]);
    const stats = useMemo(() => computeNoteStats(note.body || ""), [note.body]);
    const explicitTitle = typeof note.title === "string" ? note.title : "";
    const showSeparateTitle = Boolean(explicitTitle.trim()) || !hasLeadingMarkdownH1(note.body || "");

    const syncHistoryFlags = useCallback(() => {
      onHistoryStateChange(historyRef.current.canUndo(), historyRef.current.canRedo());
    }, [onHistoryStateChange]);

    useEffect(() => {
      const switched = lastSyncedNoteRef.current.id !== note.id;
      const bodyChangedExternally = lastSyncedNoteRef.current.body !== note.body;
      if (switched) {
        historyRef.current.reset({ title: typeof note.title === "string" ? note.title : "", body: note.body });
        lastSyncedNoteRef.current = { id: note.id, body: note.body };
        setDomRevision(r => r + 1);
        syncHistoryFlags();
      } else if (bodyChangedExternally) {
        lastSyncedNoteRef.current = { id: note.id, body: note.body };
        setDomRevision(r => r + 1);
      }
    }, [note, syncHistoryFlags]);

    useEffect(() => {
      segments.forEach((seg, idx) => {
        if (seg.type !== "text") return;
        const zone = zoneRefs.current.get(idx);
        if (zone) zone.innerHTML = textMarkdownToEditorHtml(seg.raw);
      });
    }, [domRevision, segmentKey]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
      const el = titleRef.current;
      if (!el || !showSeparateTitle) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }, [explicitTitle, note.id, showSeparateTitle]);

    useEffect(() => {
      const flow = flowRef.current;
      if (!flow) return;

      const onTouchStart = (e: TouchEvent) => {
        if (e.touches.length !== 2) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest("[data-pnr-mmd-card]")) return;
        const [a, b] = [e.touches[0], e.touches[1]];
        pinchStartRef.current = {
          size: mobileFontSizeRef.current,
          dist: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)
        };
        pinchDirtyRef.current = false;
      };

      const onTouchMove = (e: TouchEvent) => {
        if (e.touches.length !== 2 || !pinchStartRef.current) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest("[data-pnr-mmd-card]")) return;
        if (e.cancelable) e.preventDefault();
        const [a, b] = [e.touches[0], e.touches[1]];
        const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
        const next = computeFontPinchSize({
          startSize: pinchStartRef.current.size,
          startDistance: pinchStartRef.current.dist,
          currentDistance: dist,
          min: MIN_MOBILE_FONT,
          max: MAX_MOBILE_FONT
        });
        if (next !== mobileFontSizeRef.current) {
          mobileFontSizeRef.current = next;
          setMobileFontSize(next);
          pinchDirtyRef.current = true;
        }
        setPinchFeedbackVisible(true);
        if (pinchTimerRef.current) window.clearTimeout(pinchTimerRef.current);
        pinchTimerRef.current = window.setTimeout(() => setPinchFeedbackVisible(false), 1100);
      };

      const finishPinch = (e: TouchEvent) => {
        if (!pinchStartRef.current || e.touches.length >= 2) return;
        pinchStartRef.current = null;
        if (pinchDirtyRef.current) {
          pinchDirtyRef.current = false;
          saveJSON(NOTE_KEYS.mobileFontSize, mobileFontSizeRef.current);
        }
      };

      flow.addEventListener("touchstart", onTouchStart, { passive: true });
      flow.addEventListener("touchmove", onTouchMove, { passive: false });
      flow.addEventListener("touchend", finishPinch);
      flow.addEventListener("touchcancel", finishPinch);
      return () => {
        flow.removeEventListener("touchstart", onTouchStart);
        flow.removeEventListener("touchmove", onTouchMove);
        flow.removeEventListener("touchend", finishPinch);
        flow.removeEventListener("touchcancel", finishPinch);
        if (pinchDirtyRef.current) {
          pinchDirtyRef.current = false;
          saveJSON(NOTE_KEYS.mobileFontSize, mobileFontSizeRef.current);
        }
      };
    }, []);

    const serializeAllToMarkdown = useCallback((): string => {
      const merged: DocumentSegment[] = segments.map((seg, idx) => {
        if (seg.type !== "text") return seg;
        const zone = zoneRefs.current.get(idx);
        return zone ? { type: "text", raw: serializeRichElementToMarkdown(zone) } : seg;
      });
      return joinDocumentSegments(merged);
    }, [segments]);

    const commitZonesToNote = useCallback(
      (opts?: { immediate?: boolean; recordHistory?: boolean }) => {
        const nextMd = serializeAllToMarkdown();
        lastSyncedNoteRef.current = { id: note.id, body: nextMd };
        onUpdateBody(nextMd, { immediate: opts?.immediate });
        if (opts?.recordHistory !== false) {
          if (historyPushTimerRef.current) window.clearTimeout(historyPushTimerRef.current);
          historyPushTimerRef.current = window.setTimeout(() => {
            historyRef.current.push({ title: explicitTitle, body: nextMd });
            syncHistoryFlags();
          }, 260);
        }
      },
      [explicitTitle, note.id, onUpdateBody, serializeAllToMarkdown, syncHistoryFlags]
    );

    const refreshFormatState = useCallback(
      (segIdx?: number) => {
        const idx = segIdx ?? lastActiveZoneSegRef.current;
        onFormatStateChange(getActiveFormatsFromZone(zoneRefs.current.get(idx) ?? null));
      },
      [onFormatStateChange]
    );

    const handleFocusZone = useCallback(
      (segIdx: number) => {
        if (blurTimerRef.current) {
          window.clearTimeout(blurTimerRef.current);
          blurTimerRef.current = null;
        }
        lastActiveZoneSegRef.current = segIdx;
        onEditingChange(true);
        refreshFormatState(segIdx);
      },
      [onEditingChange, refreshFormatState]
    );

    const handleBlurWithin = useCallback(() => {
      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = window.setTimeout(() => {
        const flow = flowRef.current;
        const active = document.activeElement;
        if (!flow || !active || !flow.contains(active)) {
          onEditingChange(false);
          onFormatStateChange(EMPTY_MOBILE_FORMAT_STATE);
          commitZonesToNote({ immediate: true });
        }
      }, 120);
    }, [commitZonesToNote, onEditingChange, onFormatStateChange]);

    const applySnapshot = useCallback(
      (snap: { title: string; body: string } | null) => {
        if (!snap) return;
        lastSyncedNoteRef.current = { id: note.id, body: snap.body };
        onUpdateTitle(snap.title, { immediate: true });
        onUpdateBody(snap.body, { immediate: true });
        setDomRevision(r => r + 1);
        syncHistoryFlags();
      },
      [note.id, onUpdateBody, onUpdateTitle, syncHistoryFlags]
    );

    const getTargetZone = useCallback((): { zone: HTMLElement | null; segIdx: number } => {
      const idx = lastActiveZoneSegRef.current;
      const candidate = zoneRefs.current.get(idx);
      if (candidate) return { zone: candidate, segIdx: idx };
      for (const [k, el] of zoneRefs.current.entries()) return { zone: el, segIdx: k };
      return { zone: null, segIdx: 0 };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        undo: () => applySnapshot(historyRef.current.undo()),
        redo: () => applySnapshot(historyRef.current.redo()),
        commit: () => commitZonesToNote({ immediate: true }),
        focusTitle: () => {
          if (showSeparateTitle && titleRef.current) {
            titleRef.current.focus();
            const len = titleRef.current.value.length;
            titleRef.current.setSelectionRange?.(len, len);
            return;
          }
          const { zone } = getTargetZone();
          if (zone) {
            zone.focus();
            const heading = zone.querySelector<HTMLElement>("h1");
            placeCaretAtEnd(heading ?? zone);
          }
        },
        focusBody: () => {
          const { zone } = getTargetZone();
          if (zone) {
            zone.focus();
            placeCaretAtEnd(zone);
          }
        },
        blurAll: () => {
          titleRef.current?.blur();
          zoneRefs.current.forEach(z => z.blur());
          onEditingChange(false);
          onFormatStateChange(EMPTY_MOBILE_FORMAT_STATE);
        },
        applyFormat: cmd => {
          const { zone, segIdx } = getTargetZone();
          if (!zone) return;
          runRichFormatCommand(zone, cmd);
          commitZonesToNote({ immediate: true });
          refreshFormatState(segIdx);
        },
        insertSlashSnippet: (cmdId, slashCtx) => {
          const currentMd = serializeAllToMarkdown();
          if (slashCtx) removeTrailingSlashToken(slashCtx);
          const cleanedMd = slashCtx ? serializeAllToMarkdown() : currentMd;
          const snippet = getSlashInsertionSnippet(cmdId);
          if (!snippet) return;
          if (snippet.isBlock && snippet.blockKind) {
            const afterIdx = slashCtx?.segIdx ?? lastActiveZoneSegRef.current;
            const res = insertDocumentSegmentAfter(cleanedMd, afterIdx, snippet.text, snippet.blockKind);
            lastSyncedNoteRef.current = { id: note.id, body: res.markdown };
            historyRef.current.push({ title: explicitTitle, body: res.markdown });
            syncHistoryFlags();
            onUpdateBody(res.markdown, { immediate: true });
            setDomRevision(r => r + 1);
            if (snippet.blockKind === "table") onOpenTableSheet(res.insertedSegIdx);
            else onOpenMermaidSheet(res.insertedSegIdx);
            return;
          }
          const { zone, segIdx } = getTargetZone();
          if (!zone) return;
          const slashMap: Record<string, PhoneRichFormatCommand> = {
            h1: "h1", h2: "h2", h3: "h3", bullet: "ul", task: "task",
            numbered: "ol", quote: "blockquote", code: "code", divider: "hr"
          };
          if (slashMap[cmdId]) {
            runRichFormatCommand(zone, slashMap[cmdId]);
          } else {
            const sel = window.getSelection();
            if (sel && sel.rangeCount && zone.contains(sel.anchorNode)) {
              const range = sel.getRangeAt(0);
              range.deleteContents();
              const t = document.createTextNode(snippet.text);
              range.insertNode(t);
              range.setStartAfter(t);
              range.collapse(true);
              sel.removeAllRanges();
              sel.addRange(range);
            }
          }
          commitZonesToNote({ immediate: true });
          refreshFormatState(segIdx);
        },
        getSelectionScope: () => getRichSelectionScope(serializeAllToMarkdown(), [...zoneRefs.current.values()])
      }),
      [
        applySnapshot, commitZonesToNote, explicitTitle, getTargetZone, note.id,
        onEditingChange, onFormatStateChange, onOpenMermaidSheet, onOpenTableSheet,
        onUpdateBody, refreshFormatState, serializeAllToMarkdown, showSeparateTitle, syncHistoryFlags
      ]
    );

    return (
      <div
        ref={flowRef}
        className="pnr-mobile-flow mx-auto w-full max-w-[68ch] px-5 pt-[78px] pb-[128px] flex flex-col"
        style={{ "--mobile-editor-size": `${mobileFontSize}px` } as React.CSSProperties}
      >
        {showSeparateTitle && (
          <textarea
            ref={titleRef}
            rows={1}
            value={explicitTitle}
            placeholder="Untitled note"
            aria-label="Note title"
            onFocus={() => {
              if (blurTimerRef.current) {
                window.clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
              }
              onEditingChange(true);
            }}
            onBlur={handleBlurWithin}
            onChange={e => {
              onTypingActivity();
              onUpdateTitle(e.target.value);
            }}
            onKeyDown={e => {
              if (e.key === "Enter") {
                e.preventDefault();
                const firstZone = zoneRefs.current.get(0);
                if (firstZone) {
                  firstZone.focus();
                  placeCaretAtEnd(firstZone);
                }
              }
            }}
            className="w-full resize-none overflow-hidden bg-transparent border-0 p-0 font-serif text-[27px] font-bold leading-[1.2] tracking-[-0.02em] text-ink placeholder:text-muted/45 focus:outline-none"
          />
        )}

        <div
          onTouchStart={e => {
            if (e.touches.length === 1) {
              metaSwipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }
          }}
          onTouchEnd={e => {
            const start = metaSwipeRef.current;
            metaSwipeRef.current = null;
            if (!start || !e.changedTouches.length) return;
            const t = e.changedTouches[0];
            const dir = evaluateHeaderNoteSwipe({ dx: t.clientX - start.x, dy: t.clientY - start.y });
            if (dir !== 0) onStepNote(dir);
          }}
          className={`${showSeparateTitle ? "mt-2" : "mt-0"} mb-5 pb-3 border-b border-line/65 flex items-center justify-between gap-2 text-[12.5px] text-muted select-none touch-pan-y`}
        >
          <span className="truncate">
            Updated {formatDateTimeLabel(note.updatedAt)} · {stats.words}{" "}
            {stats.words === 1 ? "word" : "words"}
          </span>
          {pinchFeedbackVisible && (
            <span className="text-accent font-medium tabular-nums shrink-0">
              Text size · {mobileFontSize}px
            </span>
          )}
        </div>

        {segments.map((seg, idx) => {
          if (seg.type === "table") {
            return (
              <TablePhoneCard
                key={`tbl-${note.id}-${idx}`}
                rawMarkdown={seg.raw}
                isEditing={false}
                onStartEdit={() => onOpenTableSheet(idx)}
                onUpdateRaw={nextRaw =>
                  onUpdateBody(patchDocumentSegment(note.body, idx, nextRaw), { immediate: true })
                }
                onDone={() => {}}
                onDelete={() =>
                  onUpdateBody(removeDocumentSegment(note.body, idx), { immediate: true })
                }
              />
            );
          }

          if (seg.type === "mermaid") {
            return (
              <MermaidPhoneCard
                key={`mmd-${note.id}-${idx}`}
                idPrefix={`pnr-mob-${note.id}-${idx}`}
                def={seg.def}
                isEditing={false}
                themeKey={themeKey}
                onStartEdit={() => onOpenMermaidSheet(idx)}
                onSave={nextDef =>
                  onUpdateBody(patchDocumentSegment(note.body, idx, nextDef), { immediate: true })
                }
                onCancel={() => {}}
                onDelete={() =>
                  onUpdateBody(removeDocumentSegment(note.body, idx), { immediate: true })
                }
                onExported={onExportedSvg}
              />
            );
          }

          return (
            <PhoneRichTextZone
              key={`txt-${note.id}-${idx}`}
              segIdx={idx}
              reducedMotion={reducedMotion}
              setZoneRef={el => {
                if (el) zoneRefs.current.set(idx, el);
                else zoneRefs.current.delete(idx);
              }}
              onFocusZone={handleFocusZone}
              onBlurWithin={handleBlurWithin}
              onTypingActivity={onTypingActivity}
              onCommit={commitZonesToNote}
              onRefreshFormats={refreshFormatState}
              onTriggerSlash={onTriggerSlash}
              onSlashQueryChange={onSlashQueryChange}
            />
          );
        })}
      </div>
    );
  }
);
