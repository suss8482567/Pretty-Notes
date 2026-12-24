import { esc } from "./html.js";
import { getIconSvg } from "./icons.js";
import {
  formatRelativeTime,
  getToastDurationMs,
  normalizeNotificationPrefs
} from "./preferences.js";
import {
  GLOBAL_KEYS,
  loadNotificationHistoryState,
  loadNotificationPrefsState,
  saveJSON
} from "./storage.js";

import {
  computeRemainingMs,
  computeStackPositions,
  findDuplicateToastIndex,
  MAX_VISIBLE_TOASTS,
  normalizeDedupeKey,
  shouldDismissToastBySwipe
} from "./toast-deck.js";

const LEVEL_ICON = {
  info: "info",
  success: "success",
  warning: "warning",
  error: "error"
};

export function setupNotifications({ isEditing = null } = {}) {
  let prefs = loadNotificationPrefsState();
  let history = loadNotificationHistoryState();
  let activeToasts = [];
  let deckExpanded = false;
  let lastTriggerEl = null;
  let panelContainer = null;
  let onPanelChange = null;
  let viewportCleanup = null;

  const region = document.getElementById("toastRegion");
  const announcer = document.getElementById("ariaAnnouncer");

  const isMobileToastDeck = () => Boolean(window.matchMedia?.("(max-width: 600px)")?.matches);
  const isReducedMotion = () => (
    document.documentElement.dataset.motion === "reduced"
    || Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches)
  );

  function syncKeyboardOffset() {
    if (!region) return;
    if (!isMobileToastDeck() || !window.visualViewport) {
      region.style.removeProperty("--toast-kb-offset");
      return;
    }
    const vv = window.visualViewport;
    const kbHeight = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    region.style.setProperty("--toast-kb-offset", `${kbHeight}px`);
  }

  function bindViewportListeners() {
    if (viewportCleanup || !window.visualViewport) return;
    const handler = () => syncKeyboardOffset();
    window.visualViewport.addEventListener("resize", handler);
    window.visualViewport.addEventListener("scroll", handler);
    viewportCleanup = () => {
      window.visualViewport?.removeEventListener("resize", handler);
      window.visualViewport?.removeEventListener("scroll", handler);
      viewportCleanup = null;
    };
  }

  function syncRegionPrefs() {
    if (!region) return;
    region.dataset.position = prefs.position;
    region.dataset.expanded = deckExpanded ? "true" : "false";
    syncKeyboardOffset();
  }

  function syncDeckLayout() {
    if (!region) return;
    const positions = computeStackPositions(activeToasts.length, MAX_VISIBLE_TOASTS);
    region.dataset.count = String(activeToasts.length);
    region.dataset.expanded = deckExpanded && activeToasts.length > 1 ? "true" : "false";
    if (activeToasts.length <= 1) deckExpanded = false;

    const extraCount = Math.max(0, activeToasts.length - 1);
    activeToasts.forEach((entry, idx) => {
      const pos = positions[idx];
      entry.el.dataset.stackPos = String(pos);
      entry.el.hidden = pos < 0;
      const badge = entry.el.querySelector(".toast-stack-count");
      if (badge) {
        const showBadge = isMobileToastDeck() && pos === 0 && !deckExpanded && activeToasts.length >= 2;
        badge.hidden = !showBadge;
        badge.textContent = showBadge ? `+${extraCount}` : "";
      }
      if (deckExpanded) {
        pauseEntryTimer(entry);
      } else {
        startEntryTimer(entry);
      }
    });
  }

  function updateProgressVisual(entry, animate = true) {
    const bar = entry?.progressFill;
    if (!bar || entry.duration <= 0) {
      if (bar) bar.style.transform = "scaleX(0)";
      return;
    }
    const ratio = Math.max(0, Math.min(1, entry.remainingMs / entry.duration));
    bar.style.transition = "none";
    bar.style.transform = `scaleX(${ratio})`;
    if (animate && !entry.paused && !isReducedMotion()) {
      void bar.offsetWidth;
      bar.style.transition = `transform ${entry.remainingMs}ms linear`;
      bar.style.transform = "scaleX(0)";
    }
  }

  function pauseEntryTimer(entry) {
    if (!entry || entry.closed || entry.duration <= 0) return;
    clearTimeout(entry.timer);
    entry.timer = null;
    if (entry.startedAt > 0) {
      entry.remainingMs = computeRemainingMs(entry.remainingMs, entry.startedAt);
      entry.startedAt = 0;
    }
    entry.paused = true;
    updateProgressVisual(entry, false);
  }

  function startEntryTimer(entry) {
    if (!entry || entry.closed || entry.duration <= 0) return;
    const blocked = entry.hovered || entry.focused || entry.holding || deckExpanded || document.visibilityState !== "visible";
    if (blocked) {
      pauseEntryTimer(entry);
      return;
    }
    if (entry.timer) return;
    entry.paused = false;
    entry.startedAt = Date.now();
    const waitMs = Math.max(80, entry.remainingMs);
    updateProgressVisual(entry, true);
    entry.timer = setTimeout(() => {
      entry.timer = null;
      entry.startedAt = 0;
      entry.remainingMs = 0;
      dismissToast(entry, false);
    }, waitMs);
  }

  function announce(text) {
    if (!text) return;
    if (typeof document.ariaNotify === "function") {
      document.ariaNotify(text);
    } else if (announcer) {
      announcer.textContent = "";
      requestAnimationFrame(() => {
        announcer.textContent = text;
      });
    }
  }

  function playSubtleChime(level) {
    if (!prefs.soundEnabled) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = level === "error" ? 330 : level === "success" ? 587 : 440;
      gain.gain.setValueAtTime(0.03, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
      setTimeout(() => ctx.close?.(), 240);
    } catch {
      // Ignore blocked audio context errors without user gesture.
    }
  }

  function dismissToast(entry, restoreFocus = false) {
    if (!entry || entry.closed) return;
    entry.closed = true;
    clearTimeout(entry.timer);
    entry.timer = null;
    const el = entry.el;
    el.dataset.leaving = "true";

    const finalize = () => {
      el.remove();
      activeToasts = activeToasts.filter(t => t !== entry);
      if (activeToasts.length === 0 && region) {
        deckExpanded = false;
        try {
          if (region.matches(":popover-open")) region.hidePopover?.();
        } catch {
          region.style.display = "none";
        }
      } else {
        syncDeckLayout();
      }
      if (restoreFocus) {
        if (activeToasts.length > 0) {
          activeToasts[activeToasts.length - 1].closeBtn?.focus();
        } else if (lastTriggerEl && document.contains(lastTriggerEl)) {
          lastTriggerEl.focus();
        }
      }
    };

    setTimeout(finalize, isReducedMotion() ? 120 : 240);
  }

  function showToast({ level = "info", title, message = "", actionLabel = "", onAction = null, dedupeKey = "" }) {
    if (!region) return;
    if (!prefs.toastsEnabled) return;
    if (prefs.suppressInWriteMode && level !== "error" && isEditing?.()) return;
    if (document.querySelector("dialog[open]")) return;

    bindViewportListeners();
    syncKeyboardOffset();

    const normKey = normalizeDedupeKey({ dedupeKey, level, title, message });
    const dupIdx = findDuplicateToastIndex(activeToasts, { dedupeKey, level, title, message });
    if (dupIdx >= 0) {
      const existing = activeToasts[dupIdx];
      existing.updatedAt = Date.now();
      existing.level = level;
      existing.duration = getToastDurationMs(level, prefs.duration);
      existing.remainingMs = existing.duration;
      existing.startedAt = 0;
      existing.el.dataset.level = level;
      const titleEl = existing.el.querySelector(".toast-title");
      if (titleEl) titleEl.textContent = title;
      const msgEl = existing.el.querySelector(".toast-msg");
      if (msgEl) {
        msgEl.textContent = message;
      } else if (message) {
        const content = existing.el.querySelector(".toast-content");
        if (content) {
          const nextMsg = document.createElement("div");
          nextMsg.className = "toast-msg";
          nextMsg.textContent = message;
          content.appendChild(nextMsg);
        }
      }
      existing.onAction = onAction;
      const actionBtn = existing.el.querySelector(".toast-action-btn");
      if (actionBtn && actionLabel) {
        actionBtn.textContent = actionLabel;
      }
      // Promote refreshed toast to front of deck
      activeToasts.splice(dupIdx, 1);
      activeToasts.push(existing);
      region.appendChild(existing.el);
      clearTimeout(existing.timer);
      existing.timer = null;
      existing.el.dataset.pulse = "true";
      setTimeout(() => {
        delete existing.el.dataset.pulse;
      }, 260);
      syncDeckLayout();
      startEntryTimer(existing);
      return;
    }

    while (activeToasts.length >= 6) {
      dismissToast(activeToasts[0], false);
    }

    if (document.activeElement && !region.contains(document.activeElement)) {
      lastTriggerEl = document.activeElement;
    }

    const duration = getToastDurationMs(level, prefs.duration);
    const el = document.createElement("div");
    el.className = "toast-popover";
    el.dataset.level = level;
    el.dataset.stackPos = "0";

    const actionsHtml = actionLabel
      ? `<div class="toast-actions"><button type="button" class="ghost sm toast-action-btn">${esc(actionLabel)}</button></div>`
      : "";
    const progressHtml = duration > 0
      ? `<span class="toast-progress" aria-hidden="true"><span class="toast-progress-fill"></span></span>`
      : "";

    el.innerHTML = `
      <span class="toast-icon">${getIconSvg(LEVEL_ICON[level] || "info")}</span>
      <div class="toast-content">
        <div class="toast-title-row">
          <div class="toast-title">${esc(title)}</div>
          <span class="toast-stack-count tabular" hidden></span>
        </div>
        ${message ? `<div class="toast-msg">${esc(message)}</div>` : ""}
        ${actionsHtml}
      </div>
      <button type="button" class="ghost sm toast-close" aria-label="Dismiss notification">
        <span class="btn-icon">${getIconSvg("x")}</span>
      </button>
      ${progressHtml}
    `;

    region.appendChild(el);
    try {
      if (!region.matches(":popover-open")) region.showPopover?.();
    } catch {
      region.style.display = "flex";
    }

    const closeBtn = el.querySelector(".toast-close");
    const progressFill = el.querySelector(".toast-progress-fill");
    const now = Date.now();
    const entry = {
      el,
      closeBtn,
      progressFill,
      dedupeKey: normKey,
      level,
      createdAt: now,
      updatedAt: now,
      closed: false,
      timer: null,
      duration,
      remainingMs: duration,
      startedAt: 0,
      paused: false,
      hovered: false,
      focused: false,
      holding: false,
      onAction
    };

    el.addEventListener("mouseenter", () => {
      entry.hovered = true;
      pauseEntryTimer(entry);
    });
    el.addEventListener("mouseleave", () => {
      entry.hovered = false;
      startEntryTimer(entry);
    });
    el.addEventListener("focusin", () => {
      entry.focused = true;
      pauseEntryTimer(entry);
    });
    el.addEventListener("focusout", () => {
      entry.focused = el.contains(document.activeElement);
      if (!entry.focused) startEntryTimer(entry);
    });

    closeBtn.onclick = e => {
      e.stopPropagation();
      dismissToast(entry, true);
    };

    const actionBtn = el.querySelector(".toast-action-btn");
    if (actionBtn) {
      actionBtn.onclick = e => {
        e.stopPropagation();
        entry.onAction?.();
        dismissToast(entry, false);
      };
    }

    // Tap collapsed deck on mobile to expand / collapse smoothly
    el.addEventListener("click", e => {
      if (!isMobileToastDeck() || activeToasts.length <= 1) return;
      if (e.target.closest("button, a")) return;
      if (el.dataset.swiped === "true") {
        delete el.dataset.swiped;
        return;
      }
      deckExpanded = !deckExpanded;
      syncDeckLayout();
    });

    let swipe = null;
    el.addEventListener("pointerdown", e => {
      if (e.button > 0 || swipe || e.target.closest("button, a")) return;
      swipe = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
        dx: 0,
        dy: 0,
        active: false,
        axis: null
      };
      entry.holding = true;
      pauseEntryTimer(entry);
    });

    el.addEventListener("pointermove", e => {
      if (!swipe || e.pointerId !== swipe.pointerId) return;
      const dx = e.clientX - swipe.startX;
      const dy = e.clientY - swipe.startY;
      if (!swipe.active) {
        if (Math.hypot(dx, dy) < 8) return;
        swipe.axis = Math.abs(dy) > Math.abs(dx) ? "y" : "x";
        swipe.active = true;
        el.dataset.swiping = "true";
        el.setPointerCapture?.(e.pointerId);
      }
      swipe.dx = dx;
      swipe.dy = dy;

      if (swipe.axis === "y") {
        if (!deckExpanded && dy < -20 && activeToasts.length > 1) {
          el.style.transform = `translate3d(0, ${Math.max(-36, dy * 0.45)}px, 0)`;
        } else if (!deckExpanded && dy > 0) {
          const opacity = Math.max(0.2, 1 - dy / 140);
          el.style.transform = `translate3d(0, ${dy}px, 0)`;
          el.style.opacity = String(opacity);
        }
        return;
      }

      const opacity = Math.max(0.15, 1 - Math.abs(dx) / 220);
      el.style.transform = `translate3d(${dx}px, 0, 0)`;
      el.style.opacity = String(opacity);
    });

    const endToastSwipe = e => {
      if (!swipe || e.pointerId !== swipe.pointerId) return;
      const activeSwipe = swipe;
      swipe = null;
      entry.holding = false;
      delete el.dataset.swiping;
      if (!activeSwipe.active) {
        startEntryTimer(entry);
        return;
      }
      el.dataset.swiped = "true";
      setTimeout(() => delete el.dataset.swiped, 60);

      // Gentle upward drag on collapsed stack fans cards out
      if (isMobileToastDeck() && !deckExpanded && activeSwipe.axis === "y" && activeSwipe.dy < -24 && activeToasts.length > 1) {
        el.style.transform = "";
        el.style.opacity = "";
        deckExpanded = true;
        syncDeckLayout();
        return;
      }

      const elapsed = Math.max(1, performance.now() - activeSwipe.startTime);
      const decision = shouldDismissToastBySwipe({
        dx: activeSwipe.dx,
        dy: activeSwipe.dy,
        elapsedMs: elapsed,
        expanded: deckExpanded
      });
      if (decision.dismiss) {
        if (decision.axis === "y") {
          el.style.transform = "translate3d(0, 96px, 0) scale(0.96)";
        } else {
          el.style.transform = `translate3d(${decision.dir < 0 ? "-110%" : "110%"}, 0, 0)`;
        }
        el.style.opacity = "0";
        dismissToast(entry, false);
      } else {
        el.style.transform = "";
        el.style.opacity = "";
        startEntryTimer(entry);
      }
    };
    el.addEventListener("pointerup", endToastSwipe);
    el.addEventListener("pointercancel", endToastSwipe);

    activeToasts.push(entry);
    syncDeckLayout();
    startEntryTimer(entry);
    playSubtleChime(level);

    const spoken = `${title}${message ? `: ${message}` : ""}${actionLabel ? ". Actions available" : ""}`;
    announce(spoken);
  }

  function renderPanel() {
    if (!panelContainer) return;
    const historyHtml = history.length
      ? history.map(item => `
          <div class="notif-entry" data-level="${esc(item.level)}">
            <span class="notif-entry-icon">${getIconSvg(LEVEL_ICON[item.level] || "info")}</span>
            <div class="notif-entry-body">
              <div class="notif-entry-head">
                <span>${esc(item.title)}</span>
                <span class="muted tabular">${esc(formatRelativeTime(item.ts))}</span>
              </div>
              ${item.message ? `<div class="notif-entry-msg">${esc(item.message)}</div>` : ""}
              ${item.details ? `
                <details class="notif-details">
                  <summary class="notif-details-summary">Details</summary>
                  <div class="notif-details-body">
                    <pre class="webgpu-diag-report"><code>${esc(item.details)}</code></pre>
                    <button type="button" class="ghost sm np-copy-detail-btn" data-detail-id="${esc(item.id)}">Copy details</button>
                  </div>
                </details>
              ` : ""}
            </div>
          </div>
        `).join("")
      : `<p class="muted m0">No recent notifications yet.</p>`;

    panelContainer.innerHTML = `
      <fieldset class="pref-group">
        <legend>Delivery Preferences</legend>
        <label class="pref-switch">
          <span>Show toast popups</span>
          <input type="checkbox" data-pref-check="toastsEnabled" ${prefs.toastsEnabled ? "checked" : ""}>
        </label>
        <label class="pref-switch">
          <span>Suppress non-error toasts while typing</span>
          <input type="checkbox" data-pref-check="suppressInWriteMode" ${prefs.suppressInWriteMode ? "checked" : ""}>
        </label>
        <label class="pref-switch">
          <span>Subtle audio chime</span>
          <input type="checkbox" data-pref-check="soundEnabled" ${prefs.soundEnabled ? "checked" : ""}>
        </label>
        <div class="choice-grid cols-2">
          <button type="button" class="choice-btn np-pos" data-val="bottom-right" aria-pressed="${prefs.position === "bottom-right"}">Bottom Right</button>
          <button type="button" class="choice-btn np-pos" data-val="top-right" aria-pressed="${prefs.position === "top-right"}">Top Right</button>
        </div>
        <div class="choice-grid">
          <button type="button" class="choice-btn np-dur" data-val="short" aria-pressed="${prefs.duration === "short"}">Short (2.8s)</button>
          <button type="button" class="choice-btn np-dur" data-val="standard" aria-pressed="${prefs.duration === "standard"}">Standard (4.5s)</button>
          <button type="button" class="choice-btn np-dur" data-val="persistent" aria-pressed="${prefs.duration === "persistent"}">Sticky</button>
        </div>
        <div class="row row-between">
          <span class="muted">Errors always stay visible until dismissed.</span>
          <button type="button" class="ghost sm np-test-btn">Send Test Toast</button>
        </div>
      </fieldset>

      <div class="row row-between">
        <strong>Recent Activity (${history.length})</strong>
        <div class="row">
          <button type="button" class="ghost sm np-clear-btn" ${history.length ? "" : "disabled"}>Clear Log</button>
        </div>
      </div>
      <div class="notif-history">${historyHtml}</div>
    `;

    panelContainer.querySelectorAll("[data-pref-check]").forEach(cb => {
      cb.onchange = e => updatePrefs({ [cb.dataset.prefCheck]: e.target.checked });
    });

    panelContainer.querySelectorAll(".np-pos").forEach(b => {
      b.onclick = () => updatePrefs({ position: b.dataset.val });
    });
    panelContainer.querySelectorAll(".np-dur").forEach(b => {
      b.onclick = () => updatePrefs({ duration: b.dataset.val });
    });

    const testBtn = panelContainer.querySelector(".np-test-btn");
    if (testBtn) {
      testBtn.onclick = () => {
        notify({
          level: "info",
          title: "Sample notification",
          message: "Toast placement, timing, and focus handling are working."
        });
      };
    }

    const clearBtn = panelContainer.querySelector(".np-clear-btn");
    if (clearBtn) {
      clearBtn.onclick = () => {
        history = [];
        saveJSON(GLOBAL_KEYS.notifHistory, []);
        renderPanel();
        onPanelChange?.(prefs, history);
      };
    }

    panelContainer.querySelectorAll(".np-copy-detail-btn").forEach(btn => {
      btn.onclick = async () => {
        const entry = history.find(h => h.id === btn.dataset.detailId);
        if (!entry?.details) return;
        try {
          await navigator.clipboard.writeText(entry.details);
          btn.textContent = "Copied";
          setTimeout(() => {
            if (btn.isConnected) btn.textContent = "Copy details";
          }, 1400);
        } catch {
          btn.textContent = "Select text to copy";
        }
      };
    });
  }

  function updatePrefs(patch) {
    prefs = normalizeNotificationPrefs({ ...prefs, ...patch });
    saveJSON(GLOBAL_KEYS.notifPrefs, prefs);
    syncRegionPrefs();
    renderPanel();
    onPanelChange?.(prefs, history);
  }

  function notify({
    level = "info",
    title,
    message = "",
    actionLabel = "",
    onAction = null,
    silentToast = false,
    dedupeKey = "",
    details = ""
  }) {
    const cleanDetails = typeof details === "string" ? details.trim().slice(0, 4000) : "";
    const record = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      level,
      title,
      message,
      ...(cleanDetails ? { details: cleanDetails } : {})
    };
    history = [record, ...history].slice(0, 40);
    saveJSON(GLOBAL_KEYS.notifHistory, history);

    if (!silentToast) {
      showToast({ level, title, message, actionLabel, onAction, dedupeKey });
    }
    renderPanel();
    onPanelChange?.(prefs, history);
  }

  function mountPanel(container, { onUpdated = null } = {}) {
    panelContainer = container;
    onPanelChange = onUpdated;
    renderPanel();
  }

  function reloadFromStorage() {
    prefs = loadNotificationPrefsState();
    history = loadNotificationHistoryState();
    syncRegionPrefs();
    renderPanel();
  }

  window.addEventListener("storage", e => {
    if (e.key === GLOBAL_KEYS.notifPrefs || e.key === GLOBAL_KEYS.notifHistory) {
      reloadFromStorage();
      onPanelChange?.(prefs, history);
    }
  });
  window.addEventListener("pageshow", reloadFromStorage);
  window.addEventListener("resize", () => {
    syncKeyboardOffset();
    if (activeToasts.length) syncDeckLayout();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      for (const entry of activeToasts) startEntryTimer(entry);
    } else {
      for (const entry of activeToasts) pauseEntryTimer(entry);
    }
  });

  syncRegionPrefs();

  return {
    notify,
    mountPanel,
    getPrefs: () => prefs,
    getHistory: () => history
  };
}
