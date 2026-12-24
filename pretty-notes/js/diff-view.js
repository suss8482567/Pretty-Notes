import { esc } from "./diff-repair.js";
import { describeEdit } from "./diff-summary.js";

/**
 * Renders the completed LCS diff review inside `#review`.
 * Plain edit description appears first, followed by the diff and flat per-change rows.
 */
export function renderDiffReview({
  reviewEl,
  sumEl,
  scopeEl,
  legendEl,
  barEl,
  diffEl,
  flagsEl,
  autoCleanBtn,
  res,
  action,
  reviewMode,
  origText,
  finalText,
  scopeWordCount,
  showAllFlags,
  onToggleFlag,
  onToggleFallback,
  onShowAllFlags
}) {
  if (reviewEl) delete reviewEl.dataset.streaming;
  if (barEl) barEl.hidden = false;

  const allFlags = res.flatMap(r => r.flags);
  const fallbackRuns = res.filter(r => r.fallback || r.fallbackOverridden);
  const fallbackCount = res.filter(r => r.fallback).length;
  const fallbackOverriddenCount = res.filter(r => r.fallbackOverridden).length;
  const restructured = res.some(r => r.restructured);
  const hasFix = res.some(r => r.parts.some(p => p.k === "fix"));
  const hasMod = res.some(r => r.parts.some(p => p.k === "mod"));
  const hasDel = res.some(r => r.parts.some(p => p.k === "del"));

  const summary = describeEdit({
    action,
    reviewMode,
    origText,
    finalText,
    flags: allFlags,
    fallbackCount,
    fallbackOverriddenCount,
    restructured,
    scopeWordCount
  });

  if (scopeEl) {
    scopeEl.textContent = summary.scopeLabel;
    scopeEl.hidden = !summary.scopeLabel;
  }

  if (sumEl) {
    sumEl.textContent = summary.extraNote
      ? `${summary.description} ${summary.extraNote}.`
      : summary.description;
  }

  if (legendEl) {
    const showLegend = hasDel || hasMod || hasFix;
    legendEl.hidden = !showLegend;
    const restoredItem = legendEl.querySelector('[data-legend="fix"]');
    const addedItem = legendEl.querySelector('[data-legend="mod"]');
    const removedItem = legendEl.querySelector('[data-legend="del"]');
    if (removedItem) removedItem.hidden = !hasDel;
    if (addedItem) addedItem.hidden = !hasMod;
    if (restoredItem) restoredItem.hidden = !hasFix;
  }

  if (diffEl) {
    diffEl.classList.remove("is-streaming");
    diffEl.innerHTML = res.map(r => r.parts.map(p => (
      p.k === "fix" ? `<ins class="fix">${esc(p.t)}</ins>`
        : p.k === "mod" ? `<ins class="mod">${esc(p.t)}</ins>`
          : p.k === "del" ? `<del>${esc(p.t)}</del>`
            : esc(p.t)
    )).join("")).join("\n\n");
  }

  if (autoCleanBtn) {
    autoCleanBtn.hidden = allFlags.length === 0;
  }

  if (flagsEl) {
    if (!allFlags.length && !fallbackRuns.length) {
      flagsEl.innerHTML = "";
      flagsEl.hidden = true;
    } else {
      flagsEl.hidden = false;
      const fallbackHtml = fallbackRuns.map(r => {
        const idx = typeof r.runIdx === "number" ? r.runIdx : res.indexOf(r);
        const labelPrefix = res.length > 1 ? `Section ${idx + 1}` : "Draft";
        if (r.fallbackOverridden) {
          return `<li class="flag-row flag-fallback"><span class="flag-text"><span class="flag-state">${labelPrefix} using full model draft</span></span><button type="button" class="ghost flag-btn fallback-btn" data-run="${idx}">Restore original</button></li>`;
        }
        if (r.hasModelDraft === false) {
          return `<li class="flag-row flag-fallback"><span class="flag-text"><span class="flag-state">${labelPrefix} left unchanged (empty model reply)</span></span></li>`;
        }
        return `<li class="flag-row flag-fallback"><span class="flag-text"><span class="flag-state">${labelPrefix} left unchanged (draft drifted too far)</span></span><button type="button" class="ghost flag-btn fallback-btn" data-run="${idx}">Use model draft</button></li>`;
      }).join("");

      const visible = showAllFlags ? allFlags : allFlags.slice(0, 60);
      let html = fallbackHtml + visible.map(x => {
        const desc = x.type === "changed"
          ? `<span class="flag-del">“${esc(x.was)}”</span> <span class="flag-arrow" aria-hidden="true">→</span> <span class="flag-add">“${esc(x.now)}”</span>`
          : x.type === "removed"
            ? `<span class="flag-del">“${esc(x.was)}”</span> removed`
            : `<span class="flag-add">“${esc(x.now)}”</span> added`;
        const stateLabel = x.choice === "orig" ? "Restored" : "Kept";
        const btnLabel = x.choice === "orig" ? "Keep model" : "Restore original";
        return `<li class="flag-row"><span class="flag-text">${desc}<span class="flag-sep" aria-hidden="true">·</span><span class="flag-state">${stateLabel}</span></span><button type="button" class="ghost flag-btn" data-run="${x.runIdx}" data-flag="${x.flagIdx}">${btnLabel}</button></li>`;
      }).join("");
      if (allFlags.length > 60 && !showAllFlags) {
        html += `<li class="flag-row flag-more"><button type="button" id="showallflags" class="ghost sm">Show all ${allFlags.length} changes</button></li>`;
      }
      flagsEl.innerHTML = html;

      flagsEl.querySelectorAll(".flag-btn:not(.fallback-btn)").forEach(b => {
        b.onclick = () => onToggleFlag(Number(b.dataset.run), Number(b.dataset.flag));
      });
      if (onToggleFallback) {
        flagsEl.querySelectorAll(".fallback-btn").forEach(b => {
          b.onclick = () => onToggleFallback(Number(b.dataset.run));
        });
      }
      const sab = flagsEl.querySelector("#showallflags");
      if (sab) sab.onclick = onShowAllFlags;
    }
  }

  return summary;
}

/**
 * Renders live streaming text inside `#review` while an AI diff action is generating.
 */
export function renderDiffStreamState({
  reviewEl,
  sumEl,
  scopeEl,
  legendEl,
  barEl,
  diffEl,
  flagsEl,
  autoCleanBtn,
  heading,
  streamText,
  scopeLabel = ""
}) {
  if (reviewEl) reviewEl.dataset.streaming = "true";
  if (scopeEl) {
    scopeEl.textContent = scopeLabel;
    scopeEl.hidden = !scopeLabel;
  }
  if (sumEl) sumEl.textContent = heading;
  if (legendEl) legendEl.hidden = true;
  if (barEl) barEl.hidden = true;
  if (autoCleanBtn) autoCleanBtn.hidden = true;
  if (flagsEl) {
    flagsEl.innerHTML = "";
    flagsEl.hidden = true;
  }
  if (diffEl) {
    diffEl.classList.add("is-streaming");
    const shouldStickBottom = diffEl.scrollHeight - diffEl.scrollTop - diffEl.clientHeight < 64;
    diffEl.textContent = streamText || "Waiting for response…";
    if (shouldStickBottom && reviewEl) {
      reviewEl.scrollTop = reviewEl.scrollHeight;
    }
  }
}

/**
 * Safely renders in-progress streamed output inside `#aiBody` using textContent.
 */
export function renderAiStreamText(bodyEl, text) {
  if (!bodyEl) return;
  let pre = bodyEl.querySelector(":scope > pre.ai-stream-pre");
  if (!pre) {
    bodyEl.innerHTML = "";
    pre = document.createElement("pre");
    pre.className = "ai-stream-pre";
    bodyEl.appendChild(pre);
  }
  const nearBottom = bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight < 64;
  pre.textContent = text || "Generating…";
  if (nearBottom) bodyEl.scrollTop = bodyEl.scrollHeight;
}
