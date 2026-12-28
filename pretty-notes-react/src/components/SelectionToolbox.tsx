import { useEffect, useRef } from "react";
import type { AiActionId } from "../core/ai/prompts.ts";
import { Icon } from "./icons.tsx";

export interface SelectionMenuState {
  open: boolean;
  x: number;
  y: number;
  hasSelection: boolean;
  isEditable: boolean;
  wordCount: number;
}

export const CLOSED_SELECTION_MENU: SelectionMenuState = {
  open: false,
  x: 0,
  y: 0,
  hasSelection: false,
  isEditable: false,
  wordCount: 0
};

interface SelectionToolboxProps {
  menu: SelectionMenuState;
  onClose: () => void;
  onRunAi: (action: AiActionId) => void;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  onSelectAll: () => void;
  onBypassNative: () => void;
}

export function SelectionToolbox({
  menu,
  onClose,
  onRunAi,
  onCopy,
  onCut,
  onPaste,
  onSelectAll,
  onBypassNative
}: SelectionToolboxProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu.open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      const el = menuRef.current;
      if (!el) return;
      const items = [...el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        items[(idx + 1) % items.length].focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        items[(idx - 1 + items.length) % items.length].focus();
      } else if (e.key === "Home") {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === "End") {
        e.preventDefault();
        items[items.length - 1].focus();
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menu.open, onClose]);

  if (!menu.open) return null;

  const menuW = 212;
  const menuH = menu.isEditable ? 310 : 240;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const left = Math.max(8, Math.min(vw - menuW - 8, menu.x));
  const top = Math.max(8, Math.min(vh - menuH - 8, menu.y));

  const scopeHint = menu.hasSelection ? ` (${menu.wordCount}w)` : "";

  return (
    <div
      ref={menuRef}
      id="pnr-selection-toolbox"
      role="menu"
      aria-label="Selection actions"
      style={{ left, top }}
      className="pnr-glass-panel fixed z-50 w-[212px] rounded-xl p-1.5 flex flex-col gap-0.5 select-none"
    >
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onRunAi("pretty");
        }}
        className="w-full px-2.5 py-1.5 rounded-lg text-left text-[13px] font-medium text-ink hover:bg-panel-hover focus:bg-panel-hover focus:outline-none flex items-center gap-2.5 cursor-pointer"
      >
        <Icon name="sparkles" className="w-3.5 h-3.5 text-accent" />
        <span className="truncate">Pretty{scopeHint}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onRunAi("polish");
        }}
        className="w-full px-2.5 py-1.5 rounded-lg text-left text-[13px] text-ink hover:bg-panel-hover focus:bg-panel-hover focus:outline-none flex items-center gap-2.5 cursor-pointer"
      >
        <Icon name="wand" className="w-3.5 h-3.5 text-muted" />
        <span className="truncate">Polish{scopeHint}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onRunAi("proofread");
        }}
        className="w-full px-2.5 py-1.5 rounded-lg text-left text-[13px] text-ink hover:bg-panel-hover focus:bg-panel-hover focus:outline-none flex items-center gap-2.5 cursor-pointer"
      >
        <Icon name="proofread" className="w-3.5 h-3.5 text-muted" />
        <span className="truncate">Proofread{scopeHint}</span>
      </button>

      <div role="separator" className="h-px bg-line my-1 mx-1" />

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onCopy();
        }}
        className="w-full px-2.5 py-1.5 rounded-lg text-left text-[13px] text-ink hover:bg-panel-hover focus:bg-panel-hover focus:outline-none flex items-center gap-2.5 cursor-pointer"
      >
        <Icon name="copy" className="w-3.5 h-3.5 text-muted" />
        <span>Copy</span>
      </button>

      {menu.isEditable && (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onCut();
            }}
            className="w-full px-2.5 py-1.5 rounded-lg text-left text-[13px] text-ink hover:bg-panel-hover focus:bg-panel-hover focus:outline-none flex items-center gap-2.5 cursor-pointer"
          >
            <Icon name="cut" className="w-3.5 h-3.5 text-muted" />
            <span>Cut</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onPaste();
            }}
            className="w-full px-2.5 py-1.5 rounded-lg text-left text-[13px] text-ink hover:bg-panel-hover focus:bg-panel-hover focus:outline-none flex items-center gap-2.5 cursor-pointer"
          >
            <Icon name="paste" className="w-3.5 h-3.5 text-muted" />
            <span>Paste</span>
          </button>
        </>
      )}

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onSelectAll();
        }}
        className="w-full px-2.5 py-1.5 rounded-lg text-left text-[13px] text-ink hover:bg-panel-hover focus:bg-panel-hover focus:outline-none flex items-center gap-2.5 cursor-pointer"
      >
        <Icon name="text" className="w-3.5 h-3.5 text-muted" />
        <span>Select all</span>
      </button>

      <div role="separator" className="h-px bg-line my-1 mx-1" />

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onBypassNative();
        }}
        className="w-full px-2.5 py-1.5 rounded-lg text-left text-[12.5px] text-muted hover:text-ink hover:bg-panel-hover focus:bg-panel-hover focus:outline-none flex items-center gap-2.5 cursor-pointer"
      >
        <Icon name="external" className="w-3.5 h-3.5" />
        <span>Browser menu</span>
      </button>
    </div>
  );
}
