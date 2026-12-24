# Changelog

Newest entries first. One short line per notable change: what changed and why it matters.

## 2026-12-24

- Workspace & AI runtime (WebGPU diagnostics): Added `shared/js/webgpu-diagnostics.js`, `shared/js/webgpu-debug-ui.js`, and `shared/styles/webgpu-debug.css` to silently capture WebGPU failure snapshots (`pn_webgpu_last_error`, collapsed console group, and optional collapsed **Details** disclosure in Notifications → Activity Log) plus a collapsed on-demand **WebGPU diagnostics** panel inside Global Settings → Default AI Backend. Why: debugging why WebGPU failed (HTTPS context, missing `navigator.gpu`, null/thrown adapter, fallback adapter, `shader-f16`, device creation, iframe) takes one click without adding technical noise to normal user toasts.
- Repo (`.gitignore`): Expanded ignore rules to exclude `.aistudio/`, `public/assets/aistudio/`, `.mp4` and other video recordings, `.playwright-cli/` artifacts, build/test caches, OS metadata, logs, and editor files. Why: keeps generated artifacts, local tooling output, and large recordings out of source control.
- Pretty notes (mobile selection island): Matched `#selectionToolbox` to `#mobDockCapsule` (`58px` frosted glass pill, `48×48px` buttons, `21px` icons), added center-out enter/exit and sub-mode width morphing (`selection-toolbox-motion.js`), and split actions into `main`, `format` (Bold/Italic/Underline/Strike/Highlight `aria-pressed` toggles), and `more` (Polish/Proofread/Select all/System toggle). Why: selection controls match the bottom island visually and physically, and formatting toggles stay interactive without dismissing the bar.
- Pretty notes (mobile bottom sheets): Fixed instant-looking sheet closes with `SHEET_EASE_CLOSE`, staged opacity keyframes, and overlapping dock capsule reveal, and replaced free downward drag translation with dock-anchored compression (`computeSheetDragPreview`) plus backdrop fading and clamped non-island drag. Why: closing sheets visibly retract into the dock instead of flashing out or diving off the bottom of the screen.

## 2026-12-23

- Pretty notes (selection toolbox): Switched the mobile selection pill bar to icon-only circular buttons (`38px`, `18px` icons) while keeping accessible labels and tooltips. Why: keeps the mobile bar compact so actions fit cleanly across small screens.
- Pretty notes (selection toolbox): Replaced the single floating **Pretty** button with a flat frosted-glass vertical right-click context toolbox on desktop and an auto-opening horizontal pill toolbox on mobile (`selection-toolbox-ui.js`, `selection-clipboard.js`, `selection-geometry.js`) offering selection-scoped **Pretty**, **Polish**, and **Proofread** alongside Copy/Cut/Paste/Select all, suppressing native callouts on mobile while keeping native menus accessible via `Shift + Right-click` / **Browser menu** (desktop) and **System** (mobile). Why: matches each platform's natural gesture and replaces cluttered browser menus without locking out native tools.

## 2026-12-22

- Pretty notes (AI selection): Added selection-only **Pretty** formatting (`selection-range.js`, `selection-pretty.js`, `selection-pretty.css`) across the desktop block editor, desktop subject layouts, and mobile rich editor with a floating **Pretty** button, synced **Pretty selection** dock/sheet labels, and diff splicing that leaves unselected text untouched. Why: users can format a single highlighted passage without running AI over the whole note.
- Workspace & AI runtime (headers): Added `sanitizeApiKey` and `buildProviderHeaders` to strip invisible Unicode characters, smart quotes, and accidental `Bearer ` prefixes, omit invalid `Authorization` headers on local Ollama endpoints, surface clear errors for cloud providers with non-ASCII characters, and add a **Show/Hide** toggle for provider API keys. Why: fixes `String contains non ISO-8859-1 code point` errors caused by hidden or pasted characters in masked key fields.
- Workspace & AI runtime (Ollama): Normalized bare/trailing/suffixed Ollama base URLs to `.../v1`, added automatic retry without `reasoning_effort` when older Ollama versions or non-thinking models reject it with HTTP 400/422, skipped embedding models when auto-picking fetched models, preserved actionable CORS/403/404/HTTPS-to-localhost errors, and added a collapsible macOS/Linux/Windows `OLLAMA_ORIGINS` setup guide with copy button inside the Ollama provider card. Why: local Ollama endpoints connect reliably and explain exact setup steps when blocked by CORS or HTTPS.
- Workspace (Global Settings): Added a dedicated **Default AI Backend** tab (`#sec-backend`) with Laya Router customization (`pn_laya_config`) for Hugging Face ONNX model ID, compute device, precision (`dtype`), routing sample length, and per-tier WebGPU routing target models, plus dynamic Storage & Models tracking and automatic classifier reload on change. Why: users can pick their default backend and tune the Laya router without editing code.

## 2026-12-21

- Pretty notes (mobile sheets & idle reading): Unified **Templates**, **AI Writing**, and **Diagrams** onto one island-morph controller (`mobile-sheet-morph.js`) so each sheet expands directly out of the bottom dock capsule and contracts back on close button, Escape, backdrop tap, action pick, or swipe dismiss; added `mobile-idle.js` to gently hide both top and bottom islands after ~3.2 s idle in reading mode and wake them immediately on any interaction. Why: sheets feel physically connected to the dock instead of sliding separately from the bottom, and reading stays unobstructed.
- Pretty notes (mobile islands): Replaced instant dock swaps and top-bar jumps with a single morphing frosted glass dock capsule (`#mobDockCapsule`), spring-eased `linear(...)` physics (`island-motion-math.js`), interruptible cross-blur transitions (`mobile-islands.js`), directional subbar waves, rubber-band pull-down close, reading-mode scroll elevation/tuck, balanced circular subbar controls, and tactile icon kicks with full reduced-motion and solid-surface fallbacks. Why: top and bottom mobile islands feel fluid, physical, and responsive instead of snapping between states.
- Pretty notes (desktop): Added `pretty-notes/styles/desktop-chrome.css` to align top and bottom chrome divider lines across the sidebar seam (`60px` top, `56px` bottom), unify sidebar (`16px`) and studio (`20px`) horizontal gutters, match formatting toolbar and layout bar heights (`44px`), and give subject layout cards uniform `16px` padding and grid gaps. Why: the desktop workspace reads cleanly on one consistent grid with symmetrical margins.
- Pretty notes (layouts): Stretched subject layout cards to equal height per row with bottom-aligned actions, removed nested borders from card **Edit**/**Move**/**Add section** buttons, and stripped bullet dots from task list checkboxes (adding strikethrough for checked items). Why: desktop subject grids look cleaner, avoid nested boxes, and format checklists properly.
- Pretty notes (mobile): Made `.mobile-bottom-dock` float (`position: absolute` with `pointer-events: none`) so note content scrolls edge-to-edge behind the bottom glass island with no backing bar, raised `#aiPanel` and mobile toasts above it, and switched shared glass tokens to `color-mix(in oklab, ...)` at 58–62% island opacity with `blur(18px) saturate(160%)`. Why: the bottom island now genuinely reads as floating frosted glass over scrolling text with zero gradients.
- Workspace and Pretty notes: Replaced the harsh black-to-white sheen gradients, muddy radial page blobs, chalky white rims, and heavy black shadows with clean, flat frosted glass fills, scheme-aware hairline borders, soft neutral shadows, and sleeker mobile islands (46px top controls, 58px bottom dock). Why: desktop and mobile chrome now looks calm, readable, and native in both light and dark modes.
- Workspace and Pretty notes: Removed the gradient and top sheen from glass cards (app cards, panels, dialogs, layout cards) and used one flat translucent fill. Why: the user does not like the gradient on glass cards.
- Workspace and Pretty notes: Made glass blur work in Safari with literal filter values, added a Solid Surfaces option and contrast fallback where `prefers-reduced-transparency` is unsupported, and fixed double safe-area spacing on iPhone docks and sheets. Why: glass stays readable and fits the screen in Safari.
- Workspace and Pretty notes: Added glassmorphic surfaces across desktop and mobile. Why: the whole design now uses the shared tinted glass tokens, with readable contrast and a solid reduced-transparency fallback.
- Pretty notes: Fixed mobile action island icon colors, made slide-up sheets float with the island size and shape, and added tinted glass with a reduced-transparency fallback to the bottom island. Why: mobile chrome now follows light/dark themes and matches the island design.

## 2026-12-20

- Pretty notes: Added six desktop subject layouts with JSON box grids, header rules, Laya matching on layout switch, drag-to-box editing, and Plain fallback. Why: templates can arrange notes by subject while the Markdown body stays portable.
- Docs: Reworked docs into a five-part layout with dated files, agent pointers, and a human README. Why: docs are easier to find and keep current.
- Pretty notes: Moved the mobile action island over the scrolling note and gave it tinted glass styling. Why: the glass now reads as a floating layer, not a bar button.
- Pretty notes: Fixed startup errors from a bad saved AI backend or malformed custom template data. Why: the app opens safely when browser data is damaged.
- Pretty notes: Added glass FABs and islands, a bigger scrollable formatting island, and a separate notes screen on mobile. Why: controls are easier to reach and each screen has one job.
- Repo: Removed the unused `public/` folder and old prototype assets. Why: the repo is smaller and has no dead files.
- Pretty notes: Added mobile drawer gestures, pull-to-create, sheet swipe dismiss, hold-to-delete, pinch zoom, and richer mobile editor cards. Why: mobile editing feels native.
- Pretty notes: Added a shared slash-command menu and mobile insert sheet. Why: block insertion is faster on both layouts.
- Pretty notes: Added visual Mermaid builders for pie charts, mindmaps, and flowcharts, with validation and standalone SVG export. Why: diagram editing no longer needs raw syntax only.
- Notifications: Added a stacked mobile toast deck with dedupe, pause/resume timers, swipe dismiss, and keyboard offset. Why: multiple toasts stay readable on small screens.

## 2026-12-17

- Pretty notes: Added the mobile editor, rich document sync, and motion support. Why: the mobile layout works as a full editor.

## 2026-12-14

- Workspace: Added the workspace launcher, Global Settings, shared AI runtime, and the Pretty notes editor. Why: first working app release.
