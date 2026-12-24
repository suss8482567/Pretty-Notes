Last updated: 2026-12-24

# Design and components

This doc covers the visual system, shared glass surfaces, layout structure, mobile glass islands, shared controls, and dialogs for the workspace launcher and Pretty notes.

## Files

- `shared/styles/tokens.css` — palettes, semantic colors, typography stacks, spacing, radii, elevation, shared glass tokens, base element styles, focus rings, reduced-motion and reduced-transparency rules.
- `shared/styles/components.css` — shared buttons, inputs, selects, dialogs, popovers, settings groups, toasts.
- `shared/styles/glass.css` — ambient page background, shared dialog/toast glass, and placeholder readability.
- `root/launcher.css` — workspace launcher layout, env strip, app cards, settings sections, provider cards, storage rows, hub view transition.
- `root/glass.css` — glass treatment for the launcher topbar, env strip, app cards, settings panels, and active settings nav link.
- `pretty-notes/styles/layout.css` — app shell, rail, topbar, editor workspace, review panel, AI panel, mobile drawer, motion styles.
- `pretty-notes/styles/components.css` — toolbar, tables, slash menu, mobile topbar and dock, sheets, dialogs, chips, toast placement.
- `pretty-notes/styles/glass.css` — glass treatment for the notes shell, sidebar and note list, topbar, toolbars, editor page background, AI panel, menus, popovers, and layout cards.
- `pretty-notes/styles/desktop-chrome.css` — desktop-only (`>= 821px`) spacing and alignment rules unifying sidebar gutters (`16px`), studio chrome gutters (`20px`), top/bottom bar divider heights, sub-bar heights, and layout card padding/gaps.
- `pretty-notes/styles/mobile-islands.css` — mobile glass FABs, glass action island and tool islands, and the full-screen notes screen.
- `shared/js/icons.js`, `pretty-notes/js/icons.js` — inline SVG icon registry and hydration.
- `shared/js/html.js` — `esc` and `installClosedByFallback`.
- `shared/js/theme.js`, `shared/js/preferences.js` — runtime appearance state.

## Visual language

Pretty notes and the workspace launcher use an editorial, archival-ink look on glass surfaces:

- **Palettes**: Paper (warm off-white / warm charcoal), Slate (cool blue-gray), and Contrast (pure white / near black). Each palette defines light and dark values with CSS `light-dark()`.
- **Accent**: archival cobalt blue (`#244cd2` on Paper light, `#2454e8` on Slate light, `#1742c6` on Contrast light, with lighter dark-mode variants).
- **Headings**: `Literata` serif for display and reading headings.
- **Body/UI**: `Source Sans 3` sans; `JetBrains Mono` for code and editor defaults.
- **Icons**: monochrome line icons with `stroke-width="1.75"`, rounded caps and joins, `fill="none"`, `currentColor`. Use `getIconSvg(name)` with `hydrateIcons(root)` for `[data-icon]` placeholders.
- **Spacing**: 4px-based spacing scale through `--space-chrome`, `--space-panel`, and related tokens. Density setting changes `--space-chrome`, `--space-panel`, and `--control-h`.
- **Radii**: `--radius-sm: 6px`, `--radius-md: 10px`, `--radius-lg: 14px`. Mobile islands use larger radii (24–32px and full pills).
- **Elevation**: `--shadow-popover` and `--shadow-modal` for dialogs and popovers. Glass surfaces use layered shadows (`--glass-shadow`, `--glass-panel-shadow`, `--glass-raised-shadow`, `--glass-bar-shadow`) with inset top highlights.
- **Focus**: `:focus-visible` uses a 2px accent outline with 2px offset.

### Palette tokens

`shared/styles/tokens.css` defines:

- Background and surfaces: `--bg`, `--rail`, `--panel`, `--panel2`, `--panel-hover`
- Text: `--ink`, `--dim`, `--on`
- Lines: `--line`, `--line-strong`
- Accent: `--accent`, `--accent-soft`
- Feedback: `--fix`, `--del`, `--mod`, `--ok`, `--ok-soft`, `--warn`, `--warn-soft`, `--err`, `--err-soft`
- Layout: `--space-chrome`, `--space-panel`, `--control-h`, `--radius-*`, `--measure`, `--editor-size`, `--editor-font`, `--preview-font`
- Motion: `--ease-out`, `--ease-in-out`, `--ease-drawer`

Palette overrides use `:root[data-palette="slate"]` and `:root[data-palette="contrast"]`. Typography overrides use `:root[data-editor-font="..."]`, `:root[data-preview-font="serif"]`, and `:root[data-measure="..."]`. Density overrides use `:root[data-density="compact"|"spacious"]`.

Color scheme is resolved through CSS: `:root` has `color-scheme: light dark`, and `:root:has(> head > meta[name="color-scheme"][content="dark"|"light"])` forces the declared scheme. The inline head script and `applyDocumentAppearance` keep the meta tag, theme-color meta, and data attributes in sync.

### Glass surfaces

Shared glass tokens live in `shared/styles/tokens.css`:

- Blur: `--glass-blur` (`blur(18px) saturate(160%)`).
- Backgrounds: `--glass-ambient-bg` (solid `var(--bg)` canvas without radial smudges), `--glass-bg` (floating mobile islands and FABs), `--glass-bar-bg` (topbar, toolbars, docks), `--glass-panel-bg` (dialogs, menus, toasts, cards), `--glass-side-bg` (notes sidebar), and `--glass-page-bg` (solid `var(--bg)` editor, review, and layout page background).
- Edges and states: `--glass-border`, `--glass-rim`, `--glass-highlight`, `--glass-hover`, and `--glass-active`, tuned per color scheme with `light-dark()` so dark mode uses subtle hairlines instead of bright white stripes.
- Shadows: `--glass-shadow`, `--glass-panel-shadow`, `--glass-raised-shadow`, and `--glass-bar-shadow` (`none`), using `light-dark()` colors for soft neutral depth in light mode and flat hairline separation on dark surfaces.
- Legacy `--mob-glass-*`, `--mob-island-*`, and `--mob-sheet-*` names alias the shared tokens.

All glass surfaces use clean, flat translucent fills mixed with `color-mix(in oklab, ...)` from the active palette tokens (`--panel`, `--panel2`, `--rail`, `--bg`) — no white-to-black sheen gradients, no diagonal gradients, and no radial color blobs. Readability comes first: dialog, menu, toast, and card backgrounds stay dense (90–92% panel), docked bars stay calm (76–78%), and floating mobile islands stay visibly frosted (58–62%) so scrolling note content blurs cleanly behind them. Placeholders and slash shortcuts use full opacity with `var(--dim)`.

`shared/styles/glass.css` sets the page background on `html` and glasses native dialogs and toasts. `root/glass.css` covers the launcher topbar, env strip, app cards, settings panels, and active settings nav link. `pretty-notes/styles/glass.css` covers the sidebar and note list, topbar, toolbar, layout bar, AI dock, editor page background, AI panel, review page, dialogs' inner heads, menus, popovers, and layout cards.

Glass blur declarations use literal `blur(20px) saturate(160%)` values (with the `-webkit-` prefix) rather than `var(--glass-blur)`, because Safari 18 on macOS Sonoma ignores `backdrop-filter` when the filter comes from a CSS variable. Keep `--glass-blur` as the documented token, but do not use it inside `backdrop-filter`.

With `prefers-reduced-transparency: reduce` or `prefers-contrast: more`, the shared tokens switch all glass backgrounds to solid `var(--panel)` with `--glass-blur: none`. `shared/styles/glass.css` also clears `-webkit-backdrop-filter` and `backdrop-filter` on every glass surface with `!important`, so no surface keeps a backdrop filter in this mode.

Safari and iOS Safari do not support `prefers-reduced-transparency`, so the solid fallback also triggers on `prefers-contrast: more` or `:root[data-transparency="solid"]`. The Appearance setting **Transparency → Solid Surfaces** sets that attribute for Safari and iOS users, and the inline head scripts apply it before first paint. `prefers-contrast: more` is an OS-level fallback, not a replacement for the in-app setting.

## Flattened chrome and no nested boxes

The UI follows a strict rule: **a box must not have nested boxes inside it**.

- A dropdown or menu puts text options directly in the menu surface. Do not wrap each option in its own bordered card.
- An icon sits next to its label as text and whitespace. Do not put an icon in a separate bordered box.
- Use whitespace, type weight, and subtle hover/focus fills to group content, not stacked borders.
- Buttons with an icon use the shared `.btn-icon` wrapper, which only sizes the SVG; it is not a visible box. Visible nested surfaces are the problem.
- Popover menus such as `#mobileMoreMenu` use flat rows with icon + text and a single separator. Follow that pattern for new menus.
- Mobile sheets use `.mob-sheet-row` rows: icon, title, and description in one row. Keep them flat.
- Glass belongs on the outer surface only. Inner rows, fields, and buttons use flat translucent fills without a second blur, border, or inset highlight.

When adding a new surface, start with a single background and radius. Add a border only when the surface needs separation from an adjacent surface.

## Shared styles and controls

`shared/styles/components.css` contains the shared control system used by both entry points:

- `.btn-link` and button variants: default, `.ghost`, `.sm`, `.icon-btn`, `.danger-ghost`, `.hold-confirm-btn`
- `.btn-icon` sizing for inline SVG icons
- Fields, selects, labels, `.grid`, `.row`, `.row-between`, `.panel-surface`
- Shared dialog, popover, and scrim styles
- Toast region and toast card styles
- Settings helpers: `.pref-group`, `.pref-switch`, `.choice-grid`, `.choice-btn`
- `.sr-only`, `.muted`, `.tabular`

The global `[hidden] { display: none !important; }` rule in `tokens.css` keeps hidden panels and buttons hidden even when a component sets its own `display`.

`shared/js/html.js` exports `esc(str)` for escaping HTML text and `installClosedByFallback(root)` for light-dismiss dialog support in browsers that lack `closedby`.

## Workspace launcher (`/`)

`root/launcher.css` styles the workspace home in `index.html`:

- `.hub-topbar` with brand mark, tabbed `.seg.hub-tabs` (Apps / Global Settings), and an **Open Pretty notes** link. `root/glass.css` gives it the shared glass bar treatment.
- `.hub-main` with `.hub-view` panels for apps and settings on the ambient page background.
- `.env-strip` and `.env-cell` for the live config summary; the strip is one glass panel and its cells are flat.
- `.apps-grid` and `.app-card` for app launch cards. `.is-planned` marks apps that are not ready and uses a flat, lighter glass fill.
- `.settings-layout` with sticky `.settings-nav` and `.settings-sections`; each section has a `.sec-head` and a glass `.panel-surface`.
- Provider cards (`.provider-item`), storage rows (`.storage-row`, `.storage-key-card`, `.storage-json-preview`), and notification settings use the shared controls and flat inner fills.

The Apps view and Settings view share the same page. Switching tabs uses a View Transition on `.hub-view`. The settings nav highlights the current section with `.is-active` and `aria-current="true"`.

## Pretty notes shell

`pretty-notes/index.html` uses `.app-shell` with two main columns:

- `#notesRail` (`aside`) — brand, **New**, close button for mobile, search, note list, count footer.
- `.studio-col` — topbar, desktop toolbar, workspace (`#workspace` with `#noteCanvas` and `#mobileEditorShell`), review panel, AI panel, mobile bottom dock, and footer AI dock.

`#railBackdrop` covers the workspace behind the mobile drawer.

### Desktop layout

- The rail is a persistent left sidebar with a glass background and rim. `#toggleRail` collapses it by toggling `.rail-collapsed` on `.app-shell`; desktop state persists in `pn_appearance.sidebarOpen`. `Ctrl+\` toggles it.
- `#noteList` items stay flat rows inside the glass rail. The active note uses a single translucent fill and inset highlight, without a second blur or nested border.
- `#noteDocument` hosts the block editor on the translucent `.pane` page background. `#toolbar` holds formatting buttons in grouped clusters with separators on a glass bar.
- `#workspace`, `#review`, and `#aiPanel` are mutually arranged in `main`. `#review` replaces the workspace during Diff Review and uses the glass page background. `#aiPanel` appears beside or over the workspace for summary/suggest/extend/diagram results as a glass panel with a transparent head and body.
- `.aidock` at the bottom holds the backend select, AI action buttons, Cancel/Undo/Accept/Discard, and the live status text on a glass bar.
- Slash menu, sample menu, more menu, task popover, layout move menu, dialogs, and toasts use the dense glass panel fill with blur, rim, and deeper shadow.
- The content measure follows `--measure`; typography follows `--editor-size`, `--editor-font`, and `--preview-font`.

### Mobile layout

At `<= 820px`:

- Desktop topbar groups hide; `.mobile-xiaomi-topbar` shows over the editor. It has the back button `#mobileBackBtn` and the right action island `.mob-action-island`.
- The mobile topbar is absolutely positioned over the editor (`z-index: 20`) and ignores pointer events outside its controls. `.mobile-editor-shell` and `#review` get 80px top padding, so content starts below the controls at rest and scrolls under them.
- The desktop toolbar, desktop-only buttons, and `.aidock` hide. The mobile editor and `#mobileBottomDock` show.
- The notes rail becomes a slide-in drawer over the workspace with `#railBackdrop`. Opening a note or pressing back/close returns to the editor. Edge swipe and drawer drag are handled by `setupMobileDrawerGestures`.
- The top action island contains the active AI task pill (`#mobileTaskBtn`, hidden unless a task runs), Undo, Redo, Done (only while editing), and the `⋯` More button (`#mobileMoreBtn`).
- Dialogs (`#templatesDlg`, `#diagramsDlg`, `#aiWritingDlg`, `#noteActionsDlg`, `#slashSheetDlg`) become bottom sheets with a `.sheet-grab-handle`.

### Mobile glass islands

`pretty-notes/styles/mobile-islands.css` (loaded after `components.css` and `glass.css`) scopes mobile layout and island glass to `@media (max-width: 820px)`. The glass tokens themselves now live in `shared/styles/tokens.css`; `--mob-*` names alias the shared tokens.

- Glass surfaces use the shared tinted panel gradient, bright rim, inset top highlight, layered shadows, and literal `blur(22px) saturate(180%)` (with `-webkit-` prefix).
- `#mobileBackBtn` gets `.mob-fab`: a 52×52 round floating button with 24px icon using the shared glass tokens.
- `.mob-action-island` is a 56px tall tinted glass pill floating over the scrolling note. It uses the shared panel-tinted gradient with a top sheen, a bright rim, inset highlights, a deep drop shadow, and `backdrop-filter: blur(22px) saturate(180%)`. Icon and text color use `var(--ink)`, so it matches the back button: dark icons on light glass in light mode, light icons on dark glass in dark mode.
- Its buttons are at least 48×48; the task pill uses 44px height. Hover uses a translucent ink fill, disabled buttons use 0.55 opacity, and the progress ring uses `currentColor`. The topbar and `.mob-top-right` use `pointer-events: none`; buttons and the island restore `pointer-events: auto`.
- With `prefers-reduced-transparency: reduce`, `prefers-contrast: more`, or Appearance → Transparency → Solid Surfaces, the back FAB, action island, bottom bars, page background, and all other glass surfaces become solid `var(--panel)` with no backdrop filter.
- Safe-area spacing: `body` pads in-flow chrome with all four `env(safe-area-inset-*)` values. The mobile bottom dock therefore adds only its 10px bottom gap, not a second safe-area inset. Mobile sheets use side margins of `max(10px, env(safe-area-inset-left|right))` and a bottom margin of `10px + env(safe-area-inset-bottom)`, and `.aiw-sheet-body` keeps only 16px bottom padding. The fixed notes rail pads all four safe insets once; `.rail-head` does not add another top inset. Full-screen notes mode disables the wasted full-screen backdrop blur.
- At desktop widths (`> 820px`), none of these mobile layout rules apply; the topbar stays in normal flow and uses the shared glass bar treatment from `pretty-notes/styles/glass.css`.
- `.mobile-bottom-dock` becomes a transparent wrapper. The `.mob-primary-bar`, `.mob-subbar`, and `.mob-action-bar` are separate floating glass islands with 32px radius, 68px minimum height, and 6px padding. They use the same tinted gradient, bright rim, top sheen, deep shadow, and `blur(22px) saturate(180%)` as the action island.
- Mobile bottom sheets (`dialog`) and the AI result panel use the bottom island footprint: `calc(100% - 20px)` width, 10px side insets, a 10px bottom offset plus safe area, 32px radius, a border on all sides, and the deeper sheet shadow. They keep this floating size and shape instead of full-width flush sheets.
- `.mob-dock-btn` is at least 58px tall with 24px icon. `.mob-fmt-btn` and `.mob-bar-close` are at least 56×56; dock close buttons are pill-shaped.
- The horizontal format and lists strips use `.mob-subbar-scroll`: no wrapping, horizontal scroll, mask/fade at the edge. Buttons can peek partly off-screen to signal that the strip scrolls.
- The app shell supports a full-screen notes library: `.app-shell.mobile-notes-screen` hides `.studio-col`, pins `#notesRail` to `inset: 0` with full width and no transform or border, hides `.rail-backdrop`, and resets rail child transforms/opacity. `setMobileScreen("notes" | "editor")` in `app.js` toggles this class.
- The mobile text-selection island (`#selectionToolbox.selection-toolbox--mobile` in `selection-pretty.css` and `selection-toolbox-ui.js`) matches `#mobDockCapsule`: `58px` pill height, `5px` padding, `999px` radius, `var(--glass-bg)` / `var(--glass-border)` / `var(--glass-shadow)`, `blur(18px) saturate(160%)`, `48×48px` borderless icon buttons, and `21×21px` SVG icons. Active toggles (`[aria-pressed="true"]`, `[aria-expanded="true"]`) use a flat `--accent-soft` fill with `--accent` ink. Sub-modes switch inline inside the single glass pill: `main` (Pretty, Copy, Cut/Paste when editable, Format toggle, More toggle), `format` (Back, Bold, Italic, Underline, Strike, Highlight toggles), and `more` (Back, Polish, Proofread, Select all, System menu toggle).

When editing mobile styles, keep breakpoint-specific rules in `mobile-islands.css` or the `@media (max-width: 820px)` section of the existing stylesheet. Do not grow `layout.css` or `components.css` with new feature blocks; add glass surface rules to `glass.css`.

### Mobile bottom dock states

The dock is a two-tier system:

- Primary island: AI Writing, Templates, Lists, Diagrams, Formatting.
- Sub-islands:
  - Lists bar: checklist, bullet list, numbered list, outdent, indent, plus close.
  - Format bar: highlight, H1–H3, bold, italic, underline, strike, bullet list, numbered list, divider, quote, align left/center/right, shift paragraph right/left, plus close.
  - Action bar: reserved for Diff Review. Shows the review summary and **Discard** / **Accept**.

Only one bar is visible at a time (`#mobilePrimaryBar`, `#mobileListsBar`, `#mobileFormatBar`, `#mobileActionBar`). Switching bars uses `setMobileDockMode` in `app.js`; it does not use motion. The AI action bar is never shown while a run is active.

## Pretty notes components

`pretty-notes/styles/components.css` styles:

- **Topbar and meta**: `.topbar-group`, `.note-meta`, `.active-title`, `.note-stats`, `.action-cluster`, `.mob-top-right`, `.mob-task-ring`, `.mob-task-pct`.
- **Slash menu**: `.slash-menu`, `.slash-group`, `.slash-group-label`, `.slash-item`, `.slash-item-icon`, `.slash-item-text`, `.slash-item-shortcut`, `.slash-empty`. The menu has a softened bottom scroll fade. Mobile sheet styles use `.slash-sheet-*`.
- **Block editor**: `.note-block`, `.is-editing`, textarea sizing, inline edit affordances, `.block-edit-trigger`, `.block-done-btn`, `.table-scroll`.
- **Interactive tables**: `.tbl-editor-grid`, `.tbl-cell`, header tools, alignment buttons, row controls, and mobile containment styles.
- **Mermaid**: `.mmd-wrap`, `.mmd-err`, `.mmd-dl`, mobile builder cards, and visual builder rows.
- **Diff review**: `#review`, `.rev-head`, `.rev-legend`, `.swatch.fix/.mod/.del`, `.rev-bar`, `#diff`, `#flags`, `ins` and `del` highlights.
- **AI panel and mobile task popover**: `#aiPanel`, `#aiHead`, `#aiBody`, `#mobileTaskPopover`, `.mob-task-pop-*`, `.mob-task-progress-*`.
- **Mobile sheets and rows**: `.sheet-grab-handle`, `.aiw-sheet-head`, `.aiw-sheet-body`, `.mob-sheet-row`, `.mob-sheet-text`, `.hold-confirm-btn` fill and content.
- **Mobile task controls**: `.mobile-bottom-dock`, `.mob-primary-bar`, `.mob-subbar`, `.mob-action-bar`, `.mob-subbar-scroll`, `.mob-dock-btn`, `.mob-fmt-btn`, `.mob-bar-close`.
- **Empty state**: `.empty-preview`, `.empty-quickbar`.
- **Sample notes dialog and more menu**: `#testTextDlg`, `.sn-head`, `.sn-grid`, `.sn-card`, `.sn-preview`, `.sn-meta`, `#mobileMoreMenu`, `.more-menu-item`, `.more-menu-sep`.

### Icon usage

- HTML uses `<span class="btn-icon" data-icon="name" aria-hidden="true"></span>` and `hydrateIcons()` replaces each with SVG.
- Dynamic HTML uses `getIconSvg(name)` inside a wrapper with `aria-hidden="true"`.
- Decorative icons always get `aria-hidden="true"`. Icon-only buttons still need `aria-label` and `title`.
- Add new icons in `shared/js/icons.js` using the shared 24×24, `stroke-width="1.75"` format. `pretty-notes/js/icons.js` re-exports the same registry.

### Toolbars and controls

- Desktop toolbar groups buttons into `role="group"` clusters separated by `.tb-sep`. Keep new toolbar buttons labelled and use `data-*` attributes consumed by `liveEditor.applyToolbar`.
- Mobile controls use `.mob-top-btn`, `.mob-dock-btn`, or `.mob-fmt-btn`. Do not add a new outer card around icon buttons; the island is the only visible container.
- Buttons use shared `.ghost`, `.sm`, `.icon-btn`, and `.danger-ghost` classes before adding component-specific sizing.

## Dialogs and popovers

- **Templates** (`#templatesDlg`): template list with New note, Organize note, and Delete for custom templates; header actions Match note, Save template, Close; inline save row.
- **Insert diagram or table** (`#diagramsDlg`): bottom-sheet list of Interactive table, Mindmap diagram, Flowchart, Pie chart, and Generate diagram.
- **Writing tools** (`#aiWritingDlg`): model select, custom prompt form, quick actions (Pretty, Summarize, Proofread, Extend), and four Polish tone rows.
- **Note actions** (`#noteActionsDlg`): Open note, Duplicate, Export Markdown, Hold to delete. Opened by long-press on a note or from the row actions.
- **Insert** (`#slashSheetDlg`): search field and grouped slash command list.
- **More menu** (`#mobileMoreMenu`): popover menu with new note, sample notes, duplicate, export, hold-to-delete, workspace apps, and settings.
- **Sample notes** (`#testTextDlg`): spacious centered modal on desktop and full-screen 2-column (1-column below `350px`) gallery on mobile (`pretty-notes/styles/sample-notes.css`), showing downward-fading note previews over unboxed icon, title, and description metadata with an "Open in new note" checkbox.
- **Active AI task** (`#mobileTaskPopover`): popover showing note title, model, stage, progress, and Cancel.

Dialogs use native `<dialog>` with `showModal()` and `close()`. Clicking the backdrop or pressing Escape closes them (`closedby="any"` plus the fallback). Mobile sheets support swipe-down dismiss; see `docs/ui/motion-and-transitions-001.md`.

## Accessibility

- Semantic landmarks: `aside`, `header`, `main`, `nav`, `footer` where applicable.
- Tabs and settings navigation use `role="tablist"`, `aria-selected`, `aria-controls`, and `aria-current`.
- Toolbars use `role="toolbar"`, `aria-controls`, and keyboard support.
- Icons are hidden from assistive tech; controls carry text or `aria-label`.
- Toasts are announced through `#ariaAnnouncer` or `ariaNotify`.
- Color is never the only indicator: diff changes use `<ins>`/`<del>` and text labels; status messages use text.
- Focus-visible outlines use the accent color. Reduced motion is honored in CSS and JS.

## Tests

There is no visual snapshot test suite. Pure style-related logic is covered by:

- `pretty-notes/tests/preferences.test.ts` — palette and appearance normalization, stats.
- `pretty-notes/tests/motion.test.ts` — motion behavior and reduced motion.
- `pretty-notes/tests/gesture-math.test.ts` — mobile gesture thresholds.
- `shared/tests/shared-settings.test.ts` — appearance normalization and settings summaries.
