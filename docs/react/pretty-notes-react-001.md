Last updated: 2026-12-30

# Pretty notes React

**Pretty notes React** (`pretty-notes-react/`) is a standalone React 19, TypeScript, and Tailwind CSS v4 rewrite of Pretty notes built side by side with the untouched vanilla application (`pretty-notes/` and `shared/`).

## Isolation & Persistence

- **Zero cross-imports**: `pretty-notes-react/` imports nothing from `pretty-notes/` or `shared/`. JSON layout configs (`science`, `math-lecture`, `language`, `history`, `project-brief`, `daily-log`) and sample presets (`presets.json`) live inside `pretty-notes-react/src/core/`.
- **Reused `localStorage` keys**: Reuses the existing `pn_*` keys and schemas so notes, templates, provider configs, appearance, notifications, Laya router settings, and WebGPU diagnostic snapshots stay compatible (`pn_notes`, `pn_active_id`, `pn_custom_templates`, `pn_test_text_new_note`, `pn_recent_slash`, `pn_mobile_font_size`, legacy `note`, `pn_backend`, `pn_laya_config`, `pn_providers`, `pn_appearance`, `pn_notif_prefs`, `pn_notif_history`, `pn_downloaded_models`, `pn_webgpu_last_error`).
- **Build & alias**: Registered as a third Vite entry (`prettyNotesReact: pretty-notes-react/index.html`) with `@tailwindcss/vite`, `@vitejs/plugin-react`, and the `@pnr` alias pointing to `pretty-notes-react/src`. Strict TypeScript checking lives in `pretty-notes-react/tsconfig.json`.

## Dependencies

- **Bundled npm packages**: `marked`, `dompurify` (with `@types/dompurify`), and `mermaid`.
- **Dynamic browser import**: `@huggingface/transformers` stays dynamically imported at runtime (`https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2`) for local WebGPU inference and Laya Multilingual routing.

## Shared Core Layout (`pretty-notes-react/src/core/`)

All modules stay under the 500-line ceiling (targeting under 350 lines) and separate pure logic from runtime/storage orchestration:

- `data/` — `html.ts` (canonical `escapeHtml` + bounded `createLruCache`), `samples.ts`, `templates.ts`, `toast-deck.ts`.
- `storage/` — `keys.ts`, `preferences.ts`, `adapter.ts` (includes `createDebouncedSaver` with `flush()`), `notes.ts`, `inspector.ts`, `backup.ts` (JSON backup serialize/validate/merge and workspace clear helpers).
- `ai/` — `constants.ts`, `laya-config.ts`, `laya-router.ts`, `ollama-config.ts`, `streaming.ts`, `webgpu-report.ts`, `webgpu-diagnostics.ts`, `webgpu-capture.ts`, `openai-compat.ts`, `routing.ts`, `runtime.ts`.
- `diff/` — `repair.ts` (`Uint32Array` LCS alignment), `summary.ts`, `selection-range.ts`.
- `editor/` — `table-editing.ts`, `list-editing.ts`, `markdown-blocks.ts`, `rich-html.ts`, `rich-document.ts`, `slash-registry.ts`, `slash-commands.ts`, `mermaid-pie-mindmap.ts`, `mermaid-flowchart.ts`, `mermaid-builder.ts`, `mermaid-theme.ts`, `preview.ts` (bundled `marked`/`dompurify`/`mermaid` + LRU SVG cache).
- `layouts/` — `config.ts`, `model.ts`, `scaffold.ts`, `suggest.ts` (rule-based + Laya layout suggestion engine) plus isolated layout JSON files (`science`, `math-lecture`, `language`, `history`, `project-brief`, `daily-log`).
- `motion/` — `gesture-math.ts`, `island-motion-math.ts`, `phone-shell-math.ts` (compact Table/Mermaid summaries, segment splice helpers, hide-on-typing/reading island visibility, edge-back & header-note swipe thresholds).
- `index.ts` — barrel export.

## Core Improvements Over Vanilla

- **Typed `Uint32Array` LCS alignment** (`diff/repair.ts`) for lower memory overhead on large notes.
- **Canonical `escapeHtml` and bounded `createLruCache`** (`data/html.ts`), reused for Mermaid SVG caching in `editor/preview.ts`.
- **Debounced storage saver with explicit `flush()`** (`storage/adapter.ts`).
- **Modular AI runtime** split across `runtime.ts` (classifier, WebGPU model loader, routing, runner selection), `webgpu-capture.ts` (`shader-f16` cache, retry helper, diagnostics capture), and `openai-compat.ts` (abort helpers and OpenAI-compatible client with 3-iteration retry loop).

## State Layer (`pretty-notes-react/src/state/`)

Four typed React Context providers reuse the existing `pn_*` `localStorage` keys with zero imports from `pretty-notes/` or `shared/`:

- `appearance-store.tsx` — `AppearanceProvider` / `useAppearance()`: syncs `pn_appearance` (palette, color scheme + OS listener, `.dark` class, editor/preview fonts, font size, measure, density, motion, transparency, sidebarOpen), supports `reloadFromStorage()`, and listens to `storage` / `pageshow`.
- `notifications-store.tsx` — `NotificationsProvider` / `useNotifications()`: syncs `pn_notif_prefs` and `pn_notif_history` (max 40, persisted in an effect rather than inside state updaters), supports `reloadFromStorage()`, manages up to 6 active toasts with deduplication, pause/resume timers, Undo action callbacks, shared `AudioContext` chime, and live screen-reader announcements.
- `notes-store.tsx` — `NotesProvider` / `useNotes()`: syncs `pn_notes` (migrating and removing legacy `note`, including optional `layout`, `layoutAssignments`, and `layoutHeaderLabels`), `pn_active_id`, `pn_custom_templates`, and `pn_test_text_new_note` (default `false` matching vanilla), uses `createDebouncedSaver` with `flush()` on unload/note-switch/export and sticky quota error toasts (`saveJSON` returns `boolean`), keeps `notesRef` synchronous across mutations, and supports create, `updateNoteLayout` with lossless Plain reset, duplicate, export, delete with **Undo Delete**, `importNotesBackup()` (clearing or replacing custom templates in replace mode), `clearNotesData()` with **Undo** (including `pn_test_text_new_note`), `reloadFromStorage()`, and sample presets.
- `layout-actions.ts` — `hasUsableWebGpuAdapter()` probe, `runApplyLayout()`, `buildNewLayoutNotePatch()`, `runSuggestLayout()`, and `runMatchLayoutsForDialog()` with fast adapter checks and normal `AI unavailable` WebGPU failure capture returned cleanly to desktop and phone callers.
- `ai-store.tsx` — `AiProvider` / `useAi()`: syncs `pn_providers`, `pn_backend`, and `pn_laya_config`, supports `reloadFromStorage()` and in-app `openSettings(sectionId?)` (`pnr:open-settings`), passes active note layout into `executeAiAction` (`template` prompt), orchestrates streaming AI runs via `ai-runner.ts` and abortable Laya Auto cleanup (`raceWithAbort`) via `ai-diff-actions.ts`, scopes the Result panel and Diff Review to the originating note, clears partial streamed output on cancel/error, preserves `keepCase` across runs, re-verifies selection scope against the fresh committed body before starting a run (`Could not match selection`) and before Accept, merges Auto cleanup decisions without overwriting user toggles, supports stopping a running Auto cleanup in place, and matches vanilla error toasts with **Open Settings**.
- `note-helpers.ts` — pure helpers for note filtering, safe `.md` export filenames, note stepping, and toolbar syntax wrapping/unwrapping.

## Desktop Shell (`pretty-notes-react/src/components/`)

For viewports wider than `820px` (viewports `820px` wide or less switch in `App.tsx` to `PhoneShell`):

- `DesktopShell.tsx` & `selection-clipboard.ts` — composes the workspace and integrated desktop Settings view (`useSettingsRoute`) with `Ctrl/Cmd+\` (toggle rail), `Ctrl/Cmd+K` (focus search), and `Alt+ArrowUp/Down` (step notes).
- `NotesRail.tsx` — collapsible flat glass library rail with search, note rows (inline Duplicate/Export/Delete), empty search state, and footer links (`Workspace`, `Vanilla`).
- `TopBar.tsx` — aligned `60px` (density-aware) header with sidebar toggle, click-to-rename note title, unboxed `words · min read · updated` metadata, **Samples**, **Duplicate**, **Export**, **Delete**, **Settings**, and light/dark toggle.
- `FormattingToolbar.tsx` — aligned `44px` grouped Markdown toolbar with `pointerdown` focus preservation, roving arrow focus, and **Done** while editing.
- `BlockEditor.tsx` & `MarkdownBlockView.tsx` — click-to-edit and keyboard-reachable (`tabIndex={0}`, Enter/Space) lossless Markdown block editor (syncing Mermaid edit state consistently across consumers) with direct task-checkbox toggling, list Enter/Backspace/Tab shortcuts, interactive visual Table and Mermaid editing, safe Mermaid SVG rendering + **Download SVG**, outside-click/Escape commit, and `readOnly` mode (disabling hover/edit affordances and checkboxes for AI result views).
- `SharedTableEditor.tsx` & `TablePhoneCard.tsx` — shared desktop/phone visual table grid (`Tab`/`Enter`/`ArrowUp`/`ArrowDown` cell navigation, column alignment cycle, add/remove rows and columns, **Markdown** <-> **Visual grid** toggle with syntax alert, **Done**) plus phone card preview wrapper.
- `MermaidVisualBuilder.tsx`, `MermaidVisualFields.tsx`, & `MermaidPhoneCard.tsx` — shared desktop/phone visual builders for **Pie** (title, slices with live percentage), **Mindmap** (center root, indented hierarchy controls), and **Flowchart** (TD/LR direction, step shapes, reorder, edge labels) with **Visual** <-> **Raw code** toggle, `validateMermaidSyntax()` on **Save**, and phone SVG preview card.
- `LayoutBar.tsx` — desktop bar (`> 820px`) above the editor with **Plain** + six subject layouts selector, **Edit boxes** toggle, **Suggest** layout action (reporting GPU failures with **Open Settings**) + inline suggestion banner (**Apply** / dismiss), and match status indicator.
- `SubjectLayoutGrid.tsx`, `LayoutSectionCard.tsx`, `LayoutMoveMenu.tsx`, & `layout-grid-helpers.ts` — 3-column CSS Grid (`#pnr-layout-grid`, collapsing to 1 column under `979px`, hidden `<= 820px`), equal-height boxes with bottom-aligned actions, HTML5 drag-and-drop between boxes in **Edit boxes** mode, accessible **Move** menu for keyboard/touch, inline section heading + Markdown editing (`Esc` cancels, `Ctrl/Cmd+Enter` or **Done** saves and migrates section key maps), header rule selector (`Auto` / `Title` / `Date` / `Course` / `Topic` / `Other`), **Add section** for empty boxes, View Transitions between Plain and laid-out notes, and shared `prose-effects.ts` for horizontal tables, interactive checkboxes, and Mermaid SVG export.
- `SlashMenu.tsx` — flat frosted-glass command popover positioned near the active textarea (`aria-controls` / `aria-activedescendant`) with live filtering, recent ranking, and keyboard navigation.
- `SampleNotesDialog.tsx` — native `<dialog>` gallery with downward-fading previews and **Open in new note** toggle (`pn_test_text_new_note` defaulting to `false`).
- `TemplatesDialog.tsx` & `LayoutTemplatesSection.tsx` — native `<dialog>` featuring the six **Subject layouts** (**Suggest match** with rule + Laya fallback and normal `AI unavailable` error toast opening integrated Settings, **Apply to note**, **New note**) above built-in and custom templates (`pn_custom_templates`).
- `settings/` (`SettingsPanel.tsx`, `settings-nav.ts`, `use-settings-route.ts`, `SettingsAppearanceSection.tsx`, `SettingsAiBackendSection.tsx`, `SettingsProvidersSection.tsx`, `SettingsNotificationsSection.tsx`, `SettingsStorageSection.tsx`, `SettingsBackupSection.tsx`) — single unified desktop Settings view (`#settings`, `#sec-*`, zero nested boxes) with sticky jump navigation and scroll-spy covering Appearance (theme, density, typography, prose width, motion, transparency), AI backend (default WebGPU/external backend, Laya Router configuration, on-demand WebGPU diagnostics), Providers (OpenRouter, Groq, Ollama, llama.cpp base URLs, `/models` fetch + Ollama CORS/Local Network guide, API keys stored strictly in browser `localStorage` with Show/Hide toggle), Notifications (delivery preferences + Activity Log), Storage and models (WebGPU cache inspection and `localStorage` inspector guarded with error toasts, inline two-step clear data with Undo), and Backup and restore (JSON export and validated merge/replace import with Undo and normal error toasts).
- `ToastViewport.tsx` — flat toast stack respecting position preference, pause/resume timers, and **Undo Delete** actions.
- `icons.tsx` — standalone monochrome 24×24 SVG icon component.

## Phone Shell (`pretty-notes-react/src/components/phone/`)

For viewports `820px` wide or less (`PhoneShell.tsx`):

- `PhoneRichEditor.tsx`, `PhoneRichTextZone.tsx`, `phone-rich-ops.ts`, & `phone-rich-selection.ts` — touch-friendly continuous hybrid rich editor (`contenteditable` text segments synced cleanly with explicit title or leading Markdown H1 `hasLeadingMarkdownH1()` so the title renders once below metadata like vanilla, IME safety, DOMPurify paste sanitization, 80-step undo/redo history, interactive checkboxes with WAAPI pulse animation, `/` slash trigger, swipeable meta bar, and non-passive two-finger pinch-to-resize preventing browser zoom and saving once on pinch end to `pn_mobile_font_size`).
- **Compact visual cards + bottom-sheet editors** — inline `TablePhoneCard` (`isEditing={false}`, max-height scrollable preview + column×row summary) and `MermaidPhoneCard` (diagram type summary, pinch/double-tap zoom + Reset, standalone SVG export) open `SharedTableEditor` (`variant="phone"`) or `MermaidVisualBuilder` (`variant="phone"`) inside `PhoneBottomSheet` (`PhoneCardEditorSheets.tsx`).
- `PhoneTopIsland.tsx` — floating frosted-glass navigation capsule (**Back** to Notes Library + truncated swipeable title to switch next/previous note) paired with action island (AI busy status dialog with Tab focus trap and Escape restore, **Undo**, **Redo**, **Done** while editing, and **More** overflow menu with keyboard Arrow/Home/End/Escape focus management and zero nested boxes).
- `PhoneBottomDock.tsx` — single morphing glass dock switching between **primary** (AI Writing, Templates, Lists, Tables & Diagrams, `Aa` Formatting), expandable **lists** sub-bar, horizontally scrolling **format** sub-bar (`aria-pressed` feedback, `pointerdown` selection preservation, pull-down close rubber-banding), and **action** diff-review controls (**Discard** / **Accept**).
- `PhoneBottomSheet.tsx`, `PhoneActionSheets.tsx`, `PhoneSlashSheet.tsx`, & `PhoneCardEditorSheets.tsx` — native `<dialog closedby="any">` bottom sheets with swipe-down dismiss for AI Writing tools (with tones & selection scoping), Tables & Diagrams picker, filtered Slash command sheet, Note actions sheet (**Duplicate**, **Export Markdown**, **Hold to delete** supporting pointer hold, Enter/Space hold, and safe two-step **Cancel** / **Confirm delete** for keyboard & screen readers with `aria-describedby`), and mobile AI Result sheet, plus responsive bottom-sheet styling (`styles/phone-shell.css`) for `SampleNotesDialog`, `TemplatesDialog`, `CustomPromptDialog`, and mobile `DiffReviewPanel` / `ToastViewport` clearance.
- `PhoneNotesScreen.tsx` & `usePhoneShellBehavior.ts` — full-screen Notes Library with search, pull-down-to-create new note, edge swipe right from the left edge back to library, horizontal header/meta swipe to step notes, hide-on-typing island tucking (restored on pause, Done, blur, or tap), reading idle/scroll tucking, and integrated mobile `SettingsPanel` routing for error toast **Open Settings** links.

## Styling Scaffold

`pretty-notes-react/src/index.css` sets up Tailwind CSS v4 with `@custom-variant dark`, `@theme` token mappings, Paper/Slate/Contrast palettes, flat frosted-glass utilities, density-aware desktop chrome heights, `.pnr-layout-grid` + `@media (max-width: 979px)` / `@media (max-width: 820px)` rules, `view-transition-name: editor-surface` with reduced-motion guards, `.pnr-prose` / `.pnr-layout-prose` editorial Markdown styles (no nested boxes, no thick left accent borders), and imports `styles/phone-shell.css` for phone floating islands, `.pnr-mobile-flow` rich typography, iOS `16px` input safeguards, bottom-sheet modal adaptation, and mobile dock/toast clearance.

## Unit Tests

Ten test suites live in `pretty-notes-react/tests/` and run with Node's built-in test runner via `tsx --test`:

- `storage-and-prefs.test.ts`
- `ai-core.test.ts`
- `diff-and-selection.test.ts`
- `editor-and-mermaid.test.ts`
- `layouts-and-motion.test.ts`
- `state-helpers.test.ts`
- `ai-prompts-and-runner.test.ts`
- `templates.test.ts`
- `settings-and-backup.test.ts`
- `phone-shell.test.ts`

## AI UX & Selection Toolbox

Wired end-to-end on top of `core/ai/`, `core/diff/`, and `state/ai-store.tsx` + `state/ai-runner.ts` + `state/ai-diff-actions.ts` with zero cross-imports:

- `core/ai/prompts.ts` — `PROMPTS` (`pretty`, `polish*`, `proofread`, `extend`, `summary`, `suggest`, `diagram`, `template`, `custom`), `DIFF_REVIEW_ACTIONS`, `SELECTION_SCOPED_ACTIONS`, vanilla token budget (`min(4096, max(768, length + 512))` for diff actions, `1400` diagram, `1024` other panel actions), percent parser, `mergeAutoCleanupChoices()`, `resolveReviewAcceptBody()`, and `buildDiffReviewViewModel()`.
- `state/ai-runner.ts` — `executeAiAction()` streaming orchestrator handling chunking (external 4500/7000, local 1000/2200, single run for templates), abort guards, SSE/local streaming callbacks, and injectable `resolveRunnerFn` for unit tests (`ai-prompts-and-runner.test.ts`).
- `AiActionBar.tsx` — aligned `56px` bottom bar with `@container` responsiveness, **Pretty** (switching to **Pretty selection** when text is selected), portaled **Polish** tone menu (`General`, `Professional`, `Simple`, `Friendly`) with full Arrow/Home/End/Escape/Tab keyboard navigation, **Proofread**, **Summarize**, **Suggest**, **Extend**, **Diagram**, **Custom…**, **Undo**, backend label (hidden while the Result panel is open), and progress/cancel bar.
- `DiffReviewPanel.tsx` — replaces editor/toolbar while streaming or reviewing; shows plain-language `describeEdit()` summary, dynamic legend (`Removed`, `Added`, `Original restored`), hairline diff prose, fallback draft override (**Use model draft**), up to 60 change rows with **Restore original** / **Keep model** toggles (+ **Show all**), **Keep my capitalisation** checkbox (starts unchecked and preserves user choice), conditional **Auto cleanup** (merges decisions without overwriting concurrent user toggles), **Discard**, and **Accept** (re-verifies selected text against the committed note before splicing).
- `AiResultPanel.tsx` — flat side panel scoped strictly to the note that started the request (cleared on note switch, cancel, or error so partial output never enables Insert/Replace), rendering live streamed text or sanitized `readOnly` Markdown/Mermaid output (no dead block edit buttons or checkboxes) with **Insert at end**, **Replace** (closes panel; offers **Undo** only when previous note was non-empty), **Copy**, and **Close**.
- `CustomPromptDialog.tsx` — native `<dialog closedby="any">` with starter prompts and `Ctrl/Cmd+Enter` submit.
- `SelectionToolbox.tsx` — desktop right-click vertical frosted-glass context menu (`role="menu"`) with **Pretty**, **Polish**, **Proofread** (selection-scoped), **Copy**, **Cut** (editable only), **Paste** (editable only), **Select all**, **Browser menu** (12s native bypass; `Shift+Right-click` also bypasses), and full keyboard navigation.
- Block & slash commits — `BlockEditor.tsx` synchronously commits block edits (via `lastCommittedRef`, single slash strip) before slash AI commands run and passes exact `sourceStart`/`sourceEnd` offsets from `computeTextareaSelectionOffsets()` for textarea selections.
- Error toasts — keep vanilla titles (`AI unavailable`, `Auto cleanup unavailable`) with **Open Settings** navigating directly to the integrated Settings view (`#sec-ai-backend`) and keep WebGPU diagnostic details inside Activity Log only.

## Workspace Launcher Card (`root/`)

- `root/react-launcher-card.js` — standalone card module (zero imports from `pretty-notes/` or `shared/`, zero nested boxes, inline monochrome SVG icons separated from text by whitespace) rendering **Pretty notes React** (`"The new version, with layouts, templates and a phone shell."`) linked to `/pretty-notes-react/` with `rel="noopener"` using the same `.app-card` markup and styles as existing launcher entries.
- `root/launcher.js` — inserts `renderReactLauncherCard()` immediately after the vanilla `Pretty notes` card in `#appsGrid` while keeping `shared/js/app-registry.js`, the vanilla card, and the `Flashcards` card unchanged.

## Completed Polish & Hardware Follow-ups

- Final polish pass completed across desktop and phone viewports (light/dark themes, frosted-glass island legibility and `will-change` cleanup, GPU-composited `scaleX` progress/hold-to-delete bars, hover gating on `.pnr-mmd-dl`, reduced-motion-safe toast entrances, `EmptyNotePrompt` single-row layout, dark-mode destructive confirm contrast using `text-[var(--pnr-on)]`, flat Settings confirmations without `border-l-2`, sentence-case layout labels, stronger keyboard focus rings, single footer Settings button on `PhoneNotesScreen`, and readable phone table preview column widths).
- All dated plan files have been removed (none remain in the repository).
- Real-device checks still recommended outside headless emulation: physical iOS/Android touch gestures (edge swipe back, pull-to-create, sheet dismiss, safe areas, software keyboard resize) and live WebGPU hardware inference/Laya router downloads.
