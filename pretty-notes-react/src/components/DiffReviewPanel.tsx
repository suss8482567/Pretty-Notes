import { useAi } from "../state/index.ts";
import { Icon } from "./icons.tsx";

const INITIAL_FLAG_LIMIT = 60;

export function DiffReviewPanel() {
  const {
    task,
    review,
    reviewView,
    cancelTask,
    setFlagChoice,
    toggleFallbackDraft,
    setKeepCase,
    toggleShowAllFlags,
    runAutoCleanup,
    acceptReview,
    discardReview
  } = useAi();

  const isStreaming = task.busy && task.streamingReview;

  if (isStreaming) {
    return (
      <main
        aria-label="Drafting AI edit"
        className="flex-1 overflow-y-auto px-6 lg:px-10 py-8"
      >
        <div className="mx-auto w-full max-w-[var(--measure)] flex flex-col gap-5">
          <div className="pb-4 border-b border-line flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-serif text-[21px] font-semibold tracking-tight text-ink">
                {task.label} in progress
              </h2>
              <p className="text-[13px] text-muted mt-1">
                {task.status || "Drafting changes…"}
              </p>
            </div>
            <button
              type="button"
              onClick={cancelTask}
              className="h-[var(--control-h)] px-3 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Icon name="stop" className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          </div>

          <pre className="whitespace-pre-wrap break-words font-mono text-[13.5px] leading-relaxed text-ink/90 min-h-[160px]">
            {task.streamingText || "Waiting for the first tokens…"}
          </pre>
        </div>
      </main>
    );
  }

  if (!reviewView) return null;

  const allFlags = reviewView.results.flatMap(r => r.flags);
  const visibleFlags = review.showAllFlags ? allFlags : allFlags.slice(0, INITIAL_FLAG_LIMIT);
  const fallbackRows = reviewView.results.filter(r => r.hasModelDraft && (r.fallback || r.fallbackOverridden));

  return (
    <main
      id="pnr-diff-review"
      aria-label="Diff review"
      className="flex-1 overflow-y-auto px-6 lg:px-10 py-8"
    >
      <div className="mx-auto w-full max-w-[var(--measure)] flex flex-col gap-6">
        <div className="pb-4 border-b border-line flex flex-col gap-3">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="min-w-0 flex-1">
              <h2 className="font-serif text-[21px] font-semibold tracking-tight text-ink text-balance">
                {reviewView.summary.lead}
              </h2>
              <p className="text-[13.5px] text-muted mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>{reviewView.summary.safety}</span>
                {reviewView.summary.scopeLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{reviewView.summary.scopeLabel}</span>
                  </>
                )}
                {reviewView.summary.extraNote && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{reviewView.summary.extraNote}</span>
                  </>
                )}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={discardReview}
                className="h-[var(--control-h)] px-3 rounded-lg text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap cursor-pointer"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={acceptReview}
                className="h-[var(--control-h)] px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-accent text-accent-ink text-[13px] font-medium hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
              >
                <Icon name="check" className="w-3.5 h-3.5" />
                <span>Accept</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-[13px] text-muted hover:text-ink cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={review.keepCase}
                  onChange={e => setKeepCase(e.target.checked)}
                  className="accent-accent w-4 h-4 rounded cursor-pointer"
                />
                <span>Keep my capitalisation</span>
              </label>

              {reviewView.totalFlags > 0 && (
                task.busy && !isStreaming ? (
                  <div className="inline-flex items-center gap-2 text-[12.5px]">
                    <span className="text-muted tabular-nums">
                      {task.status || "Running Auto cleanup…"}
                    </span>
                    <button
                      type="button"
                      onClick={cancelTask}
                      aria-label="Stop Auto cleanup"
                      className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md font-medium text-ink hover:bg-panel-hover transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Icon name="stop" className="w-3.5 h-3.5" />
                      <span>Stop</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={task.busy}
                    onClick={() => void runAutoCleanup()}
                    className="h-7 px-2 inline-flex items-center gap-1.5 rounded-md text-[12.5px] font-medium text-accent hover:bg-accent-soft disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Icon name="sparkles" className="w-3.5 h-3.5" />
                    <span>Auto cleanup</span>
                  </button>
                )
              )}
            </div>

            {(reviewView.hasRemoved || reviewView.hasAdded || reviewView.hasRestored) && (
              <div className="flex flex-wrap items-center gap-3 text-[12px] text-muted">
                {reviewView.hasRemoved && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-del" aria-hidden="true" />
                    <span>Removed</span>
                  </span>
                )}
                {reviewView.hasAdded && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-mod" aria-hidden="true" />
                    <span>Added</span>
                  </span>
                )}
                {reviewView.hasRestored && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-fix" aria-hidden="true" />
                    <span>Original restored</span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <section
          aria-label="Reviewed draft"
          className="pnr-diff-prose whitespace-pre-wrap break-words font-mono text-[13.5px] leading-[1.7] text-ink"
        >
          {reviewView.results.map((res, rIdx) => (
            <span key={rIdx}>
              {rIdx > 0 && "\n\n"}
              {res.parts.map((p, pIdx) => {
                if (p.k === "del") {
                  return (
                    <del key={pIdx} className="bg-del text-ink line-through decoration-err/70 rounded-[3px] px-0.5">
                      {p.t}
                    </del>
                  );
                }
                if (p.k === "mod") {
                  return (
                    <ins key={pIdx} className="bg-mod text-ink no-underline rounded-[3px] px-0.5">
                      {p.t}
                    </ins>
                  );
                }
                if (p.k === "fix") {
                  return (
                    <ins key={pIdx} className="bg-fix text-ink no-underline rounded-[3px] px-0.5">
                      {p.t}
                    </ins>
                  );
                }
                return <span key={pIdx}>{p.t}</span>;
              })}
            </span>
          ))}
        </section>

        {fallbackRows.length > 0 && (
          <section aria-label="Fallback drafts" className="pt-4 border-t border-line flex flex-col divide-y divide-line">
            {fallbackRows.map(row => (
              <div key={row.runIdx} className="py-3 flex items-center justify-between gap-4 flex-wrap">
                <p className="text-[13px] text-muted">
                  {row.fallbackOverridden
                    ? `Section ${row.runIdx + 1} is using the model draft despite heavy edits.`
                    : `Section ${row.runIdx + 1} stayed unchanged because the draft drifted too far.`}
                </p>
                <button
                  type="button"
                  onClick={() => toggleFallbackDraft(row.runIdx)}
                  className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-accent hover:bg-accent-soft transition-colors whitespace-nowrap cursor-pointer"
                >
                  {row.fallbackOverridden ? "Restore original" : "Use model draft"}
                </button>
              </div>
            ))}
          </section>
        )}

        {allFlags.length > 0 && (
          <section aria-label="Word changes" className="pt-4 border-t border-line">
            <h3 className="text-[13px] font-semibold text-ink mb-2 tabular-nums">
              {allFlags.length} {allFlags.length === 1 ? "word change" : "word changes"}
            </h3>

            <div className="divide-y divide-line">
              {visibleFlags.map(f => (
                <div
                  key={`${f.runIdx}-${f.flagIdx}`}
                  className="py-3 flex items-start justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 text-[13px] leading-snug">
                    <div className="flex flex-wrap items-baseline gap-2">
                      {f.was && (
                        <span className="bg-del/80 text-ink line-through decoration-err/70 rounded-[3px] px-1">
                          {f.was}
                        </span>
                      )}
                      {f.was && f.now && (
                        <span className="text-muted" aria-hidden="true">→</span>
                      )}
                      {f.now && (
                        <span className="bg-mod/80 text-ink rounded-[3px] px-1">
                          {f.now}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-muted mt-1 truncate">
                      {f.type === "added" ? f.modCtx : f.origCtx}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setFlagChoice(f.runIdx, f.flagIdx, "orig")}
                      aria-pressed={f.choice === "orig"}
                      className={`h-7 px-2.5 rounded-md text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        f.choice === "orig"
                          ? "bg-fix text-ink"
                          : "text-muted hover:text-ink hover:bg-panel-hover"
                      }`}
                    >
                      Restore original
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlagChoice(f.runIdx, f.flagIdx, "model")}
                      aria-pressed={f.choice === "model"}
                      className={`h-7 px-2.5 rounded-md text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        f.choice === "model"
                          ? "bg-mod text-ink"
                          : "text-muted hover:text-ink hover:bg-panel-hover"
                      }`}
                    >
                      Keep model
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {allFlags.length > INITIAL_FLAG_LIMIT && (
              <button
                type="button"
                onClick={toggleShowAllFlags}
                className="mt-3 text-[13px] font-medium text-accent hover:underline underline-offset-4 cursor-pointer"
              >
                {review.showAllFlags
                  ? "Show fewer changes"
                  : `Show all ${allFlags.length} changes`}
              </button>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
