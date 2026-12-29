import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LayoutBoxConfig } from "../core/layouts/config.ts";
import { Icon } from "./icons.tsx";

interface LayoutMoveMenuProps {
  open: boolean;
  anchorEl: HTMLElement | null;
  boxes: readonly LayoutBoxConfig[];
  currentBoxId: string;
  onSelectBox: (targetBoxId: string) => void;
  onClose: () => void;
}

export function LayoutMoveMenu({
  open,
  anchorEl,
  boxes,
  currentBoxId,
  onSelectBox,
  onClose
}: LayoutMoveMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);

  const targets = boxes.filter(box => box.id !== currentBoxId);

  useLayoutEffect(() => {
    if (!open || !anchorEl) {
      setCoords(null);
      return;
    }
    const updatePosition = () => {
      const rect = anchorEl.getBoundingClientRect();
      const menuW = menuRef.current?.offsetWidth || 210;
      const menuH = menuRef.current?.offsetHeight || Math.min(320, targets.length * 36 + 38);
      const left = Math.max(12, Math.min(window.innerWidth - menuW - 12, rect.right - menuW));
      let top = rect.bottom + 6;
      if (top + menuH > window.innerHeight - 12) {
        top = Math.max(12, rect.top - menuH - 6);
      }
      setCoords({ left, top });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, anchorEl, targets.length]);

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      itemRefs.current[0]?.focus();
    });
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchorEl?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        anchorEl?.focus();
        return;
      }
      if (e.key === "Tab") {
        onClose();
        return;
      }
      const items = itemRefs.current.filter((el): el is HTMLButtonElement => Boolean(el));
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      let nextIdx = -1;
      if (e.key === "ArrowDown") nextIdx = idx < 0 ? 0 : (idx + 1) % items.length;
      else if (e.key === "ArrowUp") nextIdx = idx < 0 ? items.length - 1 : (idx - 1 + items.length) % items.length;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = items.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        items[nextIdx]?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, anchorEl, onClose]);

  if (!open || !targets.length) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Move section to box"
      style={
        coords
          ? { left: coords.left, top: coords.top }
          : { left: -9999, top: -9999 }
      }
      className="pnr-glass-panel pnr-popover-enter fixed min-w-[188px] max-w-[260px] rounded-xl p-1.5 z-50 flex flex-col gap-0.5"
    >
      <div className="px-2.5 py-1 text-[12px] font-medium text-muted select-none">
        Move section to
      </div>
      {targets.map((box, idx) => (
        <button
          key={box.id}
          ref={el => {
            itemRefs.current[idx] = el;
          }}
          type="button"
          role="menuitem"
          data-box-id={box.id}
          onClick={() => {
            onSelectBox(box.id);
            onClose();
          }}
          className="w-full min-h-[34px] px-2.5 py-1.5 rounded-lg text-left text-[13px] font-medium text-ink hover:bg-panel-hover focus:bg-panel-hover focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2 inline-flex items-center gap-2 transition-colors cursor-pointer"
        >
          <Icon name="arrowRight" className="w-3.5 h-3.5 text-muted shrink-0" />
          <span className="truncate">{box.name}</span>
        </button>
      ))}
    </div>,
    document.body
  );
}
