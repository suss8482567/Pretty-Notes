import { useRef } from "react";
import { getSlashContextBeforeCaret, sanitizePastedHtml } from "./phone-rich-selection.ts";
import type { SlashTriggerContext } from "./phone-rich-selection.ts";
import { handleRichZoneKeyDown } from "./phone-rich-ops.ts";

interface PhoneRichTextZoneProps {
  segIdx: number;
  reducedMotion: boolean;
  setZoneRef: (el: HTMLDivElement | null) => void;
  onFocusZone: (segIdx: number) => void;
  onBlurWithin: () => void;
  onTypingActivity: () => void;
  onCommit: (opts?: { immediate?: boolean }) => void;
  onRefreshFormats: (segIdx: number) => void;
  onTriggerSlash: (ctx: SlashTriggerContext) => void;
  onSlashQueryChange: (ctx: SlashTriggerContext | null) => void;
}

export function PhoneRichTextZone({
  segIdx,
  reducedMotion,
  setZoneRef,
  onFocusZone,
  onBlurWithin,
  onTypingActivity,
  onCommit,
  onRefreshFormats,
  onTriggerSlash,
  onSlashQueryChange
}: PhoneRichTextZoneProps) {
  const isComposingRef = useRef(false);

  return (
    <div
      ref={setZoneRef}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={segIdx === 0 ? "Note content" : `Note section ${segIdx + 1}`}
      data-placeholder={segIdx === 0 ? "Start writing, or type / for headings, lists, and AI…" : ""}
      onFocus={() => onFocusZone(segIdx)}
      onBlur={onBlurWithin}
      onCompositionStart={() => {
        isComposingRef.current = true;
      }}
      onCompositionEnd={e => {
        isComposingRef.current = false;
        onTypingActivity();
        onCommit();
        onSlashQueryChange(getSlashContextBeforeCaret(e.currentTarget, segIdx));
      }}
      onInput={e => {
        if (isComposingRef.current) return;
        const zone = e.currentTarget;
        onTypingActivity();
        onCommit();
        onRefreshFormats(segIdx);
        const slash = getSlashContextBeforeCaret(zone, segIdx);
        onSlashQueryChange(slash);
        if (slash && slash.query === "" && (e.nativeEvent as InputEvent).data === "/") {
          onTriggerSlash(slash);
        }
      }}
      onKeyUp={() => onRefreshFormats(segIdx)}
      onMouseUp={() => onRefreshFormats(segIdx)}
      onKeyDown={e => {
        if (handleRichZoneKeyDown(e, e.currentTarget)) {
          onCommit({ immediate: true });
        }
      }}
      onChange={e => {
        const target = e.target as HTMLInputElement;
        if (target?.tagName === "INPUT" && target.type === "checkbox") {
          const li = target.closest("li");
          if (li) {
            li.dataset.checked = target.checked ? "true" : "false";
            li.classList.toggle("is-checked", target.checked);
            if (!reducedMotion && typeof li.animate === "function") {
              li.animate([{ transform: "scale(0.985)" }, { transform: "scale(1)" }], {
                duration: 180,
                easing: "cubic-bezier(0.23, 1, 0.32, 1)"
              });
            }
            onCommit({ immediate: true });
          }
        }
      }}
      onPaste={e => {
        const html = e.clipboardData?.getData("text/html");
        const plain = e.clipboardData?.getData("text/plain") ?? "";
        e.preventDefault();
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount) return;
        const range = sel.getRangeAt(0);
        range.deleteContents();
        if (html && html.trim()) {
          const temp = document.createElement("div");
          temp.innerHTML = sanitizePastedHtml(html);
          const frag = document.createDocumentFragment();
          let lastNode: Node | null = null;
          while (temp.firstChild) {
            lastNode = temp.firstChild;
            frag.appendChild(lastNode);
          }
          range.insertNode(frag);
          if (lastNode) {
            range.setStartAfter(lastNode);
            range.collapse(true);
          }
        } else {
          const node = document.createTextNode(plain);
          range.insertNode(node);
          range.setStartAfter(node);
          range.collapse(true);
        }
        sel.removeAllRanges();
        sel.addRange(range);
        onCommit({ immediate: true });
      }}
      className="pnr-rich-zone min-h-[2.4em] focus:outline-none text-ink"
    />
  );
}
