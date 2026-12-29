import { useMemo, useState } from "react";
import { formatAiError } from "../core/ai/runtime.ts";
import { LAYOUTS } from "../core/layouts/config.ts";
import type { LayoutConfig } from "../core/layouts/config.ts";
import type { SuggestLayoutResult } from "../core/layouts/suggest.ts";
import { runMatchLayoutsForDialog, useAi, useNotes, useNotifications } from "../state/index.ts";
import { Icon } from "./icons.tsx";

interface LayoutTemplatesSectionProps {
  searchQuery: string;
  onApplyLayoutToNote: (layoutId: string) => void;
  onNewLayoutNote: (layoutId: string) => void;
  onClose: () => void;
}

export function filterSubjectLayouts(
  layouts: readonly LayoutConfig[],
  query: string
): LayoutConfig[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...layouts];
  return layouts.filter(layout => {
    const boxes = layout.boxes.map(b => b.name).join(" ");
    return `${layout.name} ${layout.description} ${boxes}`.toLowerCase().includes(q);
  });
}

export function LayoutTemplatesSection({
  searchQuery,
  onApplyLayoutToNote,
  onNewLayoutNote,
  onClose
}: LayoutTemplatesSectionProps) {
  const { activeNote } = useNotes();
  const { notify } = useNotifications();
  const { openSettings } = useAi();
  const [matching, setMatching] = useState(false);
  const [matchResult, setMatchResult] = useState<SuggestLayoutResult | null>(null);

  const filteredLayouts = useMemo(
    () => filterSubjectLayouts(LAYOUTS, searchQuery),
    [searchQuery]
  );

  if (filteredLayouts.length === 0) return null;

  const handleSuggestMatch = async () => {
    if (!activeNote.body.trim()) {
      notify({
        level: "warning",
        message: "Write some text in the active note before matching layouts.",
        dedupeKey: "layout-match-empty"
      });
      return;
    }
    setMatching(true);
    try {
      const outcome = await runMatchLayoutsForDialog({ markdown: activeNote.body });
      setMatchResult(outcome.result);
      if (outcome.aiError) {
        notify({
          level: "error",
          title: "AI unavailable",
          message: formatAiError(outcome.aiError),
          details: outcome.aiDebug || undefined,
          action: {
            label: "Open Settings",
            onClick: () => {
              onClose();
              openSettings("sec-ai-backend");
            }
          }
        });
      } else if (outcome.result.best) {
        notify({
          level: "success",
          message: `Best layout match: ${outcome.result.best.name}.`
        });
      } else {
        notify({
          level: "info",
          message: "No strong layout match found; pick any layout below."
        });
      }
    } finally {
      setMatching(false);
    }
  };

  const bestId = matchResult?.best?.layoutId ?? null;

  return (
    <section aria-labelledby="pnr-subject-layouts-heading" className="mb-7">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <h3
            id="pnr-subject-layouts-heading"
            className="text-[12px] font-bold uppercase tracking-[0.07em] text-muted"
          >
            Subject layouts<span className="hidden min-[821px]:inline"> (desktop grid)</span>
          </h3>
        </div>

        <button
          type="button"
          disabled={matching}
          onClick={() => void handleSuggestMatch()}
          className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[12.5px] font-medium text-accent hover:bg-accent-soft transition-colors whitespace-nowrap cursor-pointer disabled:opacity-55"
        >
          <Icon name="sparkles" className="w-3.5 h-3.5" />
          <span>{matching ? "Matching…" : "Suggest match"}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-stretch">
        {filteredLayouts.map(layout => {
          const isActive = activeNote.layout === layout.id;
          const isBestMatch = bestId === layout.id;
          const candidate = matchResult?.candidates.find(c => c.layoutId === layout.id);
          const boxSummary = layout.boxes.map(b => b.name).join(" · ");

          return (
            <div
              key={layout.id}
              data-layout-card={layout.id}
              className={`p-4 rounded-xl transition-colors flex flex-col justify-between gap-3 text-left ${
                isBestMatch
                  ? "bg-accent-soft/45 ring-1 ring-accent/50"
                  : "bg-accent-soft/22 hover:bg-accent-soft/38"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-serif text-[15px] font-semibold text-ink leading-snug">
                    {layout.name}
                  </span>
                  {isBestMatch ? (
                    <span className="text-[11px] font-semibold text-accent uppercase tracking-wide whitespace-nowrap">
                      Best match
                    </span>
                  ) : isActive ? (
                    <span className="text-[11px] font-semibold text-muted uppercase tracking-wide whitespace-nowrap">
                      Active
                    </span>
                  ) : candidate && candidate.ruleScore > 0 ? (
                    <span className="text-[11px] text-muted whitespace-nowrap">
                      {Math.round(candidate.score * 100)}% fit
                    </span>
                  ) : null}
                </div>

                <p className="text-[12px] text-muted leading-snug mt-1">
                  {layout.description}
                </p>

                <p className="text-[11.5px] text-muted/90 leading-relaxed mt-2">
                  {boxSummary}
                </p>
              </div>

              <div className="flex items-center gap-3 pt-2.5 border-t border-line/60">
                <button
                  type="button"
                  onClick={() => {
                    onApplyLayoutToNote(layout.id);
                    onClose();
                  }}
                  aria-label={`Apply ${layout.name} layout to note`}
                  className="text-[12.5px] font-medium text-accent hover:underline underline-offset-4 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Icon name="layout" className="w-3.5 h-3.5" />
                  <span>Apply to note</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onNewLayoutNote(layout.id);
                    onClose();
                  }}
                  aria-label={`New ${layout.name} layout note`}
                  className="text-[12.5px] font-medium text-muted hover:text-ink inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Icon name="brand" className="w-3.5 h-3.5" />
                  <span>New note</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
