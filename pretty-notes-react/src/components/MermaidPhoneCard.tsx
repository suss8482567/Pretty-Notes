import { useEffect, useMemo, useRef, useState } from "react";
import {
  exportStandaloneMermaidSvg,
  getShortMermaidError,
  renderMermaidSvgSafe
} from "../core/editor/preview.ts";
import { clampPanOffset, clampRestScale, computePinchScale } from "../core/motion/gesture-math.ts";
import { summarizeMermaidCard } from "../core/motion/phone-shell-math.ts";
import { Icon } from "./icons.tsx";
import { MermaidVisualBuilder } from "./MermaidVisualBuilder.tsx";

interface MermaidPhoneCardProps {
  idPrefix: string;
  def: string;
  isEditing: boolean;
  themeKey: string;
  onStartEdit: () => void;
  onSave: (nextDef: string) => void;
  onCancel: () => void;
  onDelete: () => void;
  onExported?: (ok: boolean) => void;
}

export function MermaidPhoneCard({
  idPrefix,
  def,
  isEditing,
  themeKey,
  onStartEdit,
  onSave,
  onCancel,
  onDelete,
  onExported
}: MermaidPhoneCardProps) {
  const [svgHtml, setSvgHtml] = useState<string>("");
  const [renderError, setRenderError] = useState<string>("");
  const [zoom, setZoom] = useState({ scale: 1, x: 0, y: 0 });
  const stageRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<{
    mode: "pinch" | "pan" | null;
    startScale: number;
    startDist: number;
    startX: number;
    startY: number;
    panX: number;
    panY: number;
  } | null>(null);

  const label = useMemo(() => summarizeMermaidCard(def), [def]);

  useEffect(() => {
    setZoom({ scale: 1, x: 0, y: 0 });
  }, [def, themeKey]);

  useEffect(() => {
    if (isEditing) return;
    let cancelled = false;
    setRenderError("");
    renderMermaidSvgSafe(idPrefix, def)
      .then(svg => {
        if (cancelled) return;
        setSvgHtml(svg);
      })
      .catch(err => {
        if (cancelled) return;
        setSvgHtml("");
        setRenderError(`Check diagram syntax: ${getShortMermaidError(err)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [def, idPrefix, isEditing, themeKey]);

  if (isEditing) {
    return (
      <div className="rounded-xl bg-panel-alt p-3 flex flex-col gap-2 my-2">
        <MermaidVisualBuilder
          initialDef={def}
          variant="phone"
          onSave={onSave}
          onCancel={onCancel}
          onDelete={onDelete}
        />
      </div>
    );
  }

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      e.stopPropagation();
      const [a, b] = [e.touches[0], e.touches[1]];
      gestureRef.current = {
        mode: "pinch",
        startScale: zoom.scale,
        startDist: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY),
        startX: 0,
        startY: 0,
        panX: zoom.x,
        panY: zoom.y
      };
    } else if (e.touches.length === 1 && zoom.scale > 1.04) {
      gestureRef.current = {
        mode: "pan",
        startScale: zoom.scale,
        startDist: 1,
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        panX: zoom.x,
        panY: zoom.y
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    const stage = stageRef.current;
    if (!g || !stage) return;
    if (g.mode === "pinch" && e.touches.length === 2) {
      e.preventDefault();
      e.stopPropagation();
      const [a, b] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      const nextScale = computePinchScale({
        initialScale: g.startScale,
        startDistance: g.startDist,
        currentDistance: dist
      });
      const clamped = clampPanOffset({
        x: g.panX,
        y: g.panY,
        scale: nextScale,
        width: stage.clientWidth,
        height: stage.clientHeight
      });
      setZoom({ scale: nextScale, ...clamped });
    } else if (g.mode === "pan" && e.touches.length === 1 && zoom.scale > 1.04) {
      e.preventDefault();
      e.stopPropagation();
      const clamped = clampPanOffset({
        x: g.panX + (e.touches[0].clientX - g.startX),
        y: g.panY + (e.touches[0].clientY - g.startY),
        scale: zoom.scale,
        width: stage.clientWidth,
        height: stage.clientHeight
      });
      setZoom(prev => ({ ...prev, ...clamped }));
    }
  };

  const handleTouchEnd = () => {
    const g = gestureRef.current;
    gestureRef.current = null;
    if (!g || !stageRef.current) return;
    const settledScale = clampRestScale(zoom.scale, 1, 3);
    const settledPan = clampPanOffset({
      x: zoom.x,
      y: zoom.y,
      scale: settledScale,
      width: stageRef.current.clientWidth,
      height: stageRef.current.clientHeight
    });
    setZoom({ scale: settledScale, ...settledPan });
  };

  return (
    <div
      contentEditable={false}
      onClick={e => {
        if ((e.target as HTMLElement).closest("button")) return;
        onStartEdit();
      }}
      className="my-3 rounded-xl bg-panel/90 border border-line/75 p-3 flex flex-col gap-2 cursor-pointer select-none"
    >
      {renderError ? (
        <div role="alert" className="pnr-mmd-err m-0">
          {renderError}
        </div>
      ) : svgHtml ? (
        <div
          ref={stageRef}
          data-pnr-mmd-card="1"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onDoubleClick={e => {
            e.stopPropagation();
            setZoom(prev => (prev.scale > 1.04 ? { scale: 1, x: 0, y: 0 } : { scale: 1.85, x: 0, y: 0 }));
          }}
          className="overflow-hidden rounded-lg max-h-[220px] flex items-center justify-center touch-pan-y"
        >
          <div
            style={{
              transform: `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.scale})`,
              transformOrigin: "center center"
            }}
            className="pnr-mmd-svg p-1 w-full transition-transform duration-150 ease-out"
            dangerouslySetInnerHTML={{ __html: svgHtml }}
          />
        </div>
      ) : (
        <div className="p-4 text-center text-[13px] text-muted">Rendering diagram…</div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-line/60">
        <span className="text-[12.5px] font-medium text-muted inline-flex items-center gap-1.5 truncate">
          <Icon name="flowchart" className="w-3.5 h-3.5 text-muted shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {zoom.scale > 1.05 && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setZoom({ scale: 1, x: 0, y: 0 });
              }}
              className="min-h-9 px-2 rounded-lg text-[12.5px] font-medium text-accent cursor-pointer"
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              exportStandaloneMermaidSvg(def, `${idPrefix}.svg`)
                .then(ok => onExported?.(ok))
                .catch(() => onExported?.(false));
            }}
            aria-label={`Download ${label} SVG`}
            className="min-h-9 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-muted hover:text-ink transition-colors cursor-pointer"
          >
            <Icon name="download" className="w-3.5 h-3.5" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            onClick={onStartEdit}
            className="min-h-9 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-muted hover:text-ink transition-colors cursor-pointer"
          >
            <Icon name="edit" className="w-3.5 h-3.5" />
            <span>Edit</span>
          </button>
        </div>
      </div>
    </div>
  );
}
