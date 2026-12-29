const SVG_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

const LAYOUT_ICON = `<svg ${SVG_ATTRS}><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18"/><path d="M10 10v10"/></svg>`;
const ARROW_RIGHT_ICON = `<svg ${SVG_ATTRS}><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>`;

const ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ESCAPE_MAP[ch]);
}

export const REACT_LAUNCHER_APP = {
  id: "pretty-notes-react",
  name: "Pretty notes React",
  href: "/pretty-notes-react/",
  statusLabel: "Ready",
  description: "The new version, with layouts, templates and a phone shell.",
  metaSummary: "Local browser storage",
  detailText: "Uses the same saved notes and settings",
  ctaLabel: "Open Pretty notes React"
};

export function renderReactLauncherCard(app = REACT_LAUNCHER_APP) {
  return `
      <article class="app-card">
        <div class="grid" style="gap:10px">
          <div class="app-card-top">
            <div class="app-card-ident">
              <span class="app-icon">${LAYOUT_ICON}</span>
              <div>
                <h2>${escapeHtml(app.name)}</h2>
                <span class="app-status-label">${escapeHtml(app.statusLabel)}</span>
              </div>
            </div>
          </div>
          <p class="app-desc">${escapeHtml(app.description)}</p>
        </div>

        <div class="grid" style="gap:12px">
          <div class="app-meta">
            <span class="app-meta-primary tabular">${escapeHtml(app.metaSummary)}</span>
            <span class="app-meta-secondary">${escapeHtml(app.detailText)}</span>
          </div>
          <div class="app-card-foot">
            <a class="btn-link sm" href="${escapeHtml(app.href)}" rel="noopener"><span>${escapeHtml(app.ctaLabel)}</span><span class="btn-icon">${ARROW_RIGHT_ICON}</span></a>
          </div>
        </div>
      </article>
    `;
}
