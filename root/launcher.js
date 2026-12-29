import { summarizeGlobalConfig, summarizeWorkspaceApps } from "../shared/js/app-registry.js";
import { esc } from "../shared/js/html.js";
import { getIconSvg, hydrateIcons } from "../shared/js/icons.js";
import { mountLayaSettings } from "../shared/js/laya-settings-ui.js";
import { setupNotifications } from "../shared/js/notifications.js";
import { mountAiSettings } from "../shared/js/providers-ui.js";
import { mountStorageSettings } from "../shared/js/storage-ui.js";
import { mountAppearanceEditor } from "../shared/js/theme.js";
import { mountWebGpuDiagnostics } from "../shared/js/webgpu-debug-ui.js";
import { renderReactLauncherCard } from "./react-launcher-card.js";

const $ = id => document.getElementById(id);

const SECTION_IDS = new Set(["sec-backend", "sec-ai", "sec-appearance", "sec-notifications", "sec-storage"]);

let currentView = "apps";
let currentSection = "sec-backend";

const notifications = setupNotifications();

function isReducedMotionPreferred() {
  return document.documentElement.dataset.motion === "reduced"
    || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
}

function renderEnvStrip() {
  const cfg = summarizeGlobalConfig();
  const strip = $("globalEnvStrip");
  if (!strip) return;

  strip.innerHTML = `
    <div class="env-cell">
      <span class="env-cell-label">Default AI</span>
      <span class="env-cell-value" title="${esc(cfg.backendLabel)}">${esc(cfg.backendLabel)}</span>
    </div>
    <div class="env-cell">
      <span class="env-cell-label">Appearance</span>
      <span class="env-cell-value">${esc(cfg.themeLabel)}</span>
    </div>
    <div class="env-cell">
      <span class="env-cell-label">Notifications</span>
      <span class="env-cell-value">${esc(cfg.notificationsLabel)}</span>
    </div>
    <div class="env-cell">
      <span class="env-cell-label">Storage &amp; Models</span>
      <span class="env-cell-value tabular">${esc(cfg.storageLabel)} · ${esc(cfg.providersLabel)}</span>
    </div>
    <div class="env-action">
      <button type="button" id="jumpSettingsBtn" class="ghost sm">
        <span class="btn-icon">${getIconSvg("sliders")}</span>
        <span>Global Settings</span>
      </button>
    </div>
  `;

  $("jumpSettingsBtn")?.addEventListener("click", () => switchView("settings"));
}

function renderAppsGrid() {
  const apps = summarizeWorkspaceApps();
  const grid = $("appsGrid");
  if (!grid) return;

  grid.innerHTML = apps.map(app => {
    const isReady = app.status === "ready" && Boolean(app.href);
    const statusLabel = isReady ? "Ready" : "Planned";
    const actionHtml = isReady
      ? `<a class="btn-link sm" href="${esc(app.href)}"><span>Open ${esc(app.name)}</span><span class="btn-icon">${getIconSvg("arrowRight")}</span></a>`
      : `<span class="muted">Reuses Global Settings &amp; Storage</span>`;

    const cardHtml = `
      <article class="app-card${isReady ? "" : " is-planned"}">
        <div class="grid" style="gap:10px">
          <div class="app-card-top">
            <div class="app-card-ident">
              <span class="app-icon">${getIconSvg(app.icon)}</span>
              <div>
                <h2>${esc(app.name)}</h2>
                <span class="app-status-label">${esc(statusLabel)}</span>
              </div>
            </div>
          </div>
          <p class="app-desc">${esc(app.description)}</p>
        </div>

        <div class="grid" style="gap:12px">
          <div class="app-meta">
            <span class="app-meta-primary tabular">${esc(app.metaSummary)}</span>
            <span class="app-meta-secondary">${esc(app.detailText)}</span>
          </div>
          <div class="app-card-foot">
            ${actionHtml}
          </div>
        </div>
      </article>
    `;
    return app.id === "pretty-notes"
      ? `${cardHtml}${renderReactLauncherCard()}`
      : cardHtml;
  }).join("");
}

function updateNavActiveState() {
  document.querySelectorAll("[data-sec-link]").forEach(link => {
    const active = link.dataset.secLink === currentSection;
    link.classList.toggle("is-active", active);
    link.setAttribute("aria-current", active ? "true" : "false");
  });
}

function applyViewDom(nextView, targetSection = null) {
  currentView = nextView === "settings" ? "settings" : "apps";
  const showSettings = currentView === "settings";

  const tabApps = $("tabApps");
  const tabSettings = $("tabSettings");
  const panelApps = $("panelApps");
  const panelSettings = $("panelSettings");

  tabApps.setAttribute("aria-selected", showSettings ? "false" : "true");
  tabApps.tabIndex = showSettings ? -1 : 0;
  tabSettings.setAttribute("aria-selected", showSettings ? "true" : "false");
  tabSettings.tabIndex = showSettings ? 0 : -1;

  panelApps.hidden = showSettings;
  panelSettings.hidden = !showSettings;

  if (showSettings && targetSection && SECTION_IDS.has(targetSection)) {
    currentSection = targetSection;
    updateNavActiveState();
    requestAnimationFrame(() => {
      document.getElementById(targetSection)?.scrollIntoView({ behavior: isReducedMotionPreferred() ? "auto" : "smooth", block: "start" });
    });
  } else if (!showSettings) {
    renderEnvStrip();
    renderAppsGrid();
  } else {
    updateNavActiveState();
  }
}

function switchView(nextView, { updateHash = true, section = null } = {}) {
  const targetView = nextView === "settings" ? "settings" : "apps";
  const perform = () => applyViewDom(targetView, section);

  if (currentView !== targetView && document.startViewTransition && !isReducedMotionPreferred()) {
    document.startViewTransition(perform);
  } else {
    perform();
  }

  if (updateHash) {
    const nextHash = section && SECTION_IDS.has(section)
      ? `#${section}`
      : targetView === "settings"
        ? "#settings"
        : "#apps";
    if (location.hash !== nextHash) {
      history.replaceState(null, "", nextHash);
    }
  }
}

function resolveRouteFromLocation() {
  const hash = (location.hash || "").replace(/^#/, "");
  const params = new URLSearchParams(location.search);
  const queryView = params.get("view");

  if (SECTION_IDS.has(hash)) {
    return { view: "settings", section: hash };
  }
  if (hash === "settings" || queryView === "settings") {
    return { view: "settings", section: null };
  }
  return { view: "apps", section: null };
}

function setupTabsKeyboardNav() {
  const tabs = [$("tabApps"), $("tabSettings")];
  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      switchView(tab.dataset.viewTab);
    });
    tab.addEventListener("keydown", e => {
      const idx = tabs.indexOf(tab);
      let next = null;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        next = tabs[(idx + 1) % tabs.length];
      } else if (e.key === "Home") {
        next = tabs[0];
      } else if (e.key === "End") {
        next = tabs[tabs.length - 1];
      }
      if (next) {
        e.preventDefault();
        next.focus();
        switchView(next.dataset.viewTab);
      }
    });
  });

  document.querySelectorAll("[data-sec-link]").forEach(link => {
    link.addEventListener("click", e => {
      e.preventDefault();
      const sec = link.dataset.secLink;
      switchView("settings", { section: sec });
    });
  });

  const sections = [...SECTION_IDS].map(id => document.getElementById(id)).filter(Boolean);
  const syncScrollSpy = () => {
    if (currentView !== "settings" || !sections.length) return;
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24) {
      if (currentSection !== "sec-storage") {
        currentSection = "sec-storage";
        updateNavActiveState();
      }
      return;
    }
    const anchorY = 148;
    let activeId = sections[0].id;
    for (const sec of sections) {
      if (sec.getBoundingClientRect().top <= anchorY) {
        activeId = sec.id;
      }
    }
    if (currentSection !== activeId) {
      currentSection = activeId;
      updateNavActiveState();
    }
  };

  window.addEventListener("scroll", syncScrollSpy, { passive: true });
  window.addEventListener("resize", syncScrollSpy, { passive: true });
}

/* ---------- Mount Global Settings Panels ---------- */
const storageSettings = mountStorageSettings({
  container: $("globalStorageBody"),
  notify: notifications.notify,
  onChanged: () => {
    renderEnvStrip();
    renderAppsGrid();
    aiSettings.refresh();
    layaSettings.refresh();
  }
});

const layaSettings = mountLayaSettings({
  container: $("globalLayaBody"),
  resetBtn: $("resetLayaBtn"),
  notify: notifications.notify,
  onChanged: () => {
    renderEnvStrip();
    storageSettings.refresh();
  }
});

const webGpuDiagnostics = mountWebGpuDiagnostics({
  container: $("globalWebGpuDiag"),
  notify: notifications.notify,
  onChanged: () => {
    storageSettings.refresh();
  }
});

const aiSettings = mountAiSettings({
  backendSelect: $("globalBackendSelect"),
  providerCardsContainer: $("globalProviderCards"),
  notify: notifications.notify,
  onChanged: () => {
    renderEnvStrip();
    storageSettings.refresh();
  }
});

mountAppearanceEditor({
  container: $("globalAppearanceBody"),
  resetBtn: $("resetAppearanceBtn"),
  onApplied: () => {
    renderEnvStrip();
    storageSettings.refresh();
  }
});

notifications.mountPanel($("globalNotificationsBody"), {
  onUpdated: () => {
    renderEnvStrip();
    storageSettings.refresh();
  }
});

/* ---------- Cross-Tab & Navigation Sync ---------- */
window.addEventListener("hashchange", () => {
  const route = resolveRouteFromLocation();
  switchView(route.view, { updateHash: false, section: route.section });
});

window.addEventListener("storage", () => {
  renderEnvStrip();
  renderAppsGrid();
  storageSettings.refresh();
  webGpuDiagnostics.refresh();
});

window.addEventListener("pageshow", () => {
  renderEnvStrip();
  renderAppsGrid();
  storageSettings.refresh();
  layaSettings.refresh();
  webGpuDiagnostics.refresh();
});

/* ---------- Init ---------- */
hydrateIcons();
setupTabsKeyboardNav();
renderEnvStrip();
renderAppsGrid();
const initial = resolveRouteFromLocation();
applyViewDom(initial.view, initial.section);
