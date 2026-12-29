import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { computeSheetDragPreview } from "../../core/motion/island-motion-math.ts";
import { shouldDismissSheet } from "../../core/motion/gesture-math.ts";
import { Icon } from "../icons.tsx";

interface PhoneBottomSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  headerRight?: ReactNode;
  children: ReactNode;
  id?: string;
  tall?: boolean;
}

export function PhoneBottomSheet({
  open,
  title,
  subtitle,
  onClose,
  headerRight,
  children,
  id,
  tall = false
}: PhoneBottomSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    startY: number;
    startTime: number;
    dy: number;
    fromHandle: boolean;
  } | null>(null);
  const [dragStyle, setDragStyle] = useState<{
    translateY: number;
    scaleX: number;
    scaleY: number;
    borderRadius: number;
    dragging: boolean;
  } | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setDragStyle(null);
      dlg.showModal();
    } else if (!open && dlg.open) {
      setDragStyle(null);
      dlg.close();
    }
  }, [open]);

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>, fromHandle = false) => {
    if (e.touches.length !== 1) return;
    const scrollEl = bodyRef.current;
    if (!fromHandle && scrollEl && scrollEl.contains(e.target as Node) && scrollEl.scrollTop > 4) {
      return;
    }
    dragRef.current = {
      startY: e.touches[0].clientY,
      startTime: performance.now(),
      dy: 0,
      fromHandle
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - d.startY;
    if (!d.fromHandle && dy <= 0) return;
    if (!d.fromHandle && dy < 8) return;
    d.dy = dy;
    const h = dialogRef.current?.offsetHeight || 360;
    const preview = computeSheetDragPreview({ rawDy: dy, height: h });
    setDragStyle({
      translateY: preview.translateY,
      scaleX: preview.scaleX,
      scaleY: preview.scaleY,
      borderRadius: preview.borderRadius,
      dragging: true
    });
  };

  const handleTouchEnd = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    const h = dialogRef.current?.offsetHeight || 360;
    const elapsed = Math.max(16, performance.now() - d.startTime);
    const velocity = d.dy / elapsed;
    setDragStyle(null);
    if (shouldDismissSheet({ dy: d.dy, height: h, velocity })) {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      id={id}
      closedby="any"
      aria-label={title}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => {
        if (e.target === dialogRef.current) onClose();
      }}
      style={
        dragStyle
          ? {
              transform: `translate3d(0, ${dragStyle.translateY}px, 0) scale(${dragStyle.scaleX}, ${dragStyle.scaleY})`,
              transformOrigin: "bottom center",
              borderTopLeftRadius: `${dragStyle.borderRadius}px`,
              borderTopRightRadius: `${dragStyle.borderRadius}px`
            }
          : undefined
      }
      className={`pnr-phone-sheet pnr-glass-panel fixed inset-x-0 bottom-0 top-auto m-0 w-full max-w-none rounded-t-[26px] rounded-b-none border-b-0 p-0 text-ink overflow-hidden ${
        tall ? "max-h-[90dvh]" : "max-h-[82dvh]"
      } backdrop:bg-black/35 backdrop:[backdrop-filter:blur(3px)]`}
    >
      <div className={`flex flex-col ${tall ? "max-h-[90dvh]" : "max-h-[82dvh]"}`}>
        {/* Grab handle & header */}
        <div
          onTouchStart={e => handleTouchStart(e, true)}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className="px-5 pt-2.5 pb-3 border-b border-line/70 flex flex-col gap-2 shrink-0 touch-none select-none"
        >
          <div className="mx-auto w-10 h-1 rounded-full bg-line-strong/80" aria-hidden="true" />
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-serif text-[18px] font-semibold tracking-tight text-ink truncate">
                {title}
              </h2>
              {subtitle && (
                <p className="text-[12.5px] text-muted truncate mt-0.5">{subtitle}</p>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {headerRight}
              <button
                type="button"
                onClick={onClose}
                aria-label={`Close ${title}`}
                className="min-h-11 min-w-11 -mr-2 inline-flex items-center justify-center rounded-full text-muted hover:text-ink transition-colors cursor-pointer"
              >
                <Icon name="x" className="w-4.5 h-4.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable body */}
        <div
          ref={bodyRef}
          onTouchStart={e => handleTouchStart(e, false)}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
        >
          {children}
        </div>
      </div>
    </dialog>
  );
}
