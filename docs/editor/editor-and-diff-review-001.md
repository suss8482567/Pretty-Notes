Last updated: 2026-12-24

# Editor, preview, and diff review

This doc explains how notes are stored in app state, edited on desktop and mobile, inserted with slash commands, previewed with Markdown and Mermaid, and reviewed after AI edits.

For AI routing, prompts, diff math, and the Diff Review panel logic, see [docs/ai/ai-features-001.md](../ai/ai-features-001.md). For motion timing, see [docs/ui/motion-and-transitions-001.md](../ui/motion-and-transitions-001.md). For storage keys and settings, see [docs/data/storage-and-settings-001.md](../data/storage-and-settings-001.md).

## App state and editor lifecycle

`pretty-notes/js/app.js` owns the workspace state:

```js
const initialNotes = loadNotesState();
const state = {
  notes: initialNotes.notes,
  activeNoteId: initialNotes.activeNoteId,
  providers: loadProvidersState(),
  customTemplates: loadCustomTemplatesState(),
  selectedBackend: loadSelectedBackend()
};
```

Other module-level variables hold review and AI state: `runs`, `prev`, `final`, `reviewMode`, `showAllFlags`, `abortController`, `activeRequestId`, `lastAiRaw`, `lastDeleted`, `reviewNoteId`, `lastUndoNoteId`, `aiPanelNoteId`, `activeAiTask`, and `actionTargetNoteId`.

### Viewport modes

- `isMobileViewport()` checks `window.matchMedia("(max-width: 820px)")`.
- `syncActiveViewportEditorMode()` shows `#noteDocument` on desktop and `#mobileEditorShell` on mobile.
- On a viewport mode change, the outgoing editor commits, `loadActiveNoteIntoUI()` reloads the note, and the sidebar state is applied.
- `commitActiveEditor()` calls `mobileEditor.commit()` or `liveEditor.commit()`.
- `getActiveBodyMarkdown()` reads from the active editor.
- `editorFacade` wraps `commit`, `getValue`, `focus`, and `setValue` for dialogs and templates.

### Note actions

- `createAndOpenNote()` commits, creates an empty note with a new ID, unshifts it into `state.notes`, sets it active, saves, and loads it. On mobile it returns to the editor screen.
- `switchNoteById(noteId, { closeMobileRail })` commits, saves `pn_active_id`, closes pending review context, loads the note, and closes the mobile notes screen unless told not to.
- `stepActiveNote(delta)` moves to the previous or next note, wrapping around.
- `duplicateNoteById(noteId)` copies title and body, unshifts the copy, makes it active, saves, and sends a toast.
- `deleteNoteById(noteId)` saves a deep copy in `lastDeleted`. A single remaining note is cleared instead of removed. Otherwise the note is removed and the next note becomes active. The toast has **Undo Delete**, which restores the note at its old index.
- `exportNoteById(noteId)` calls `buildExportMarkdown`, builds a safe filename from the title, downloads `<title>.md`, and sends a toast.
- `applyTestTextPreset(preset, { openInNew })` loads a sample preset from `pretty-notes/samples/presets.json`. `#testTextNewNote` (`pn_test_text_new_note`) controls whether it opens in a new note.
- `setupMobileMoreMenu()` wires the mobile `⋯` menu to new note, sample notes, duplicate, export, hold-to-delete, workspace apps, and settings.
- `setupMobileDrawerGestures()` wires drawer gestures, bottom-sheet swipe dismiss, `aiPanel` swipe dismiss, pull-to-create in the notes list, long-press note actions, swipe-reveal rows, and topbar note swipe. Details are below.

### Mobile notes screen and dock

On mobile (`<= 820px`), the app has two screens:

- **Editor screen**: the current note with the top action island and bottom dock.
- **Notes screen**: the notes library full screen.

`setMobileScreen(screen)` toggles `.mobile-notes-screen` on `.app-shell`. The notes screen hides `.studio-col`, makes `#notesRail` fixed and full screen, and removes the backdrop. Opening a note calls `setMobileScreen("editor")`. `Escape` also returns to the editor. The CSS for this screen lives in `pretty-notes/styles/mobile-islands.css`.

`setMobileDockMode(mode)` switches the bottom dock between four mutually exclusive bars:

- `primary` — `#mobilePrimaryBar`: AI Writing, Templates, Lists, Diagrams, Formatting.
- `lists` — `#mobileListsBar`: checklist, bullet list, numbered list, outdent, indent.
- `format` — `#mobileFormatBar`: highlight, headings, bold, italic, underline, strike, lists, divider, quote, alignment, indent shift.
- `action` — `#mobileActionBar`: Diff Review status plus **Discard** and **Accept**.

The dock stores its mode in `data-dock-mode`. `syncMobileActionBar()` shows the action bar only while reviewing and no AI run is busy, and returns the dock to `primary` afterward. The mobile task pill/popover is described in `docs/ai/ai-features-001.md`.

`syncMobileTopControls()` shows undo/redo or **Done** while editing, disables history controls during review, and keeps the `⋯` button visible. `updateMobileFormatPressed(fmtState)` sets `aria-pressed` on format buttons.

## Desktop block editor

Files: `pretty-notes/js/live-editor.js`, `pretty-notes/js/markdown-blocks.js`, `pretty-notes/js/rich-editing.js`.

When a note has a subject layout, `#layoutGrid` replaces `#noteDocument` on desktop and the layout controller edits the Markdown body through section helpers. Plain notes keep this block editor. See [docs/templates/layouts-001.md](../templates/layouts-001.md).

`createLiveEditor({ container, onInput, onOpenTemplates, onOpenTestText, onRunAiAction, isAiAvailable, onEditingStateChange })` returns `{ getValue, setValue, focus, commit, refreshTheme, applyToolbar }`.

### Block splitting

- `parseBlocks(md)` uses `marked.lexer` once preview libraries load, then calls `buildBlocksFromTokens(tokens)` from `markdown-blocks.js`. If that returns nothing, it calls `splitFallbackBlocks(md)`.
- Blocks keep lossless separators, so joining block raws reproduces the note Markdown.
- `replaceBlockRaw(blocks, idx, editedText)` replaces one block while keeping the surrounding separators.
- `toggleTaskCheckboxInMarkdown(rawBlock, checkboxIndex, checked)` updates a task marker directly. Clicking a rendered checkbox does not open the block editor; it saves the new Markdown and pulses the checkbox with `animateCheckboxPulse`.

### Click-to-edit flow

- Rendered blocks carry `.note-block[data-block-idx]`.
- Clicking a block calls `openBlock(idx)`, unless the user is selecting text, clicked a link/button/input/label, or is already editing that block.
- `openBlock` parses a Markdown table when present, sets `activeEdit` (`mode: "block"`), re-renders, and animates the height change.
- Clicking outside the block, or pressing outside `#toolbar`, `#mobileQuickBar`, or `#slashMenu`, calls `commit()`.
- `openAppend()` creates an append editor at the end of the note.
- `commit()` closes the slash menu, serializes a table editor or textarea back into Markdown, replaces the block, re-parses blocks, notifies editing state, and re-renders. Table commits animate the before/after height.
- Empty notes show an empty editor (`mode: "empty"`).

### Interactive table editor

`buildVisualTableEditor(blockIdx)` builds the table editing grid:

- Parses the table with `parseMarkdownTable(raw)`.
- Uses wrapping `<textarea>` cells sized by `autoSizeTableCell`.
- Column widths use `computeColWidthCh(headers, rows, colIdx)`, clamped from 9 to 18 characters.
- Header cells have top-aligned tools: alignment cycle, add/remove column.
- Rows have add/remove row controls.
- Keyboard navigation moves between cells.
- Added rows call `animateRowEnter`.
- A raw Markdown toggle switches to source editing.
- Tables are wrapped in `.table-scroll` scroll regions by `wrapTablesInScrollRegions`.

Shared table helpers in `rich-editing.js`:

- `isMarkdownTableBlock`, `parseMarkdownTable`, `serializeMarkdownTable`
- `createDefaultTable(cols, rows)`
- `updateTableCell(table, rowIdx, colIdx, value)`
- `addTableRow`, `deleteTableRow`, `addTableColumn`, `deleteTableColumn`
- `cycleTableColumnAlignment(table, colIdx)`

### Text formatting and toolbar

`applyToolbar(btn)` handles toolbar buttons:

- `data-done-editing` commits.
- `data-action-insert="table"` adds a row when editing a table, or calls `insertAndOpenVisualTable`.
- `data-prefix`, `data-wrap`, `data-indent`, `data-block`, and `data-slash-trigger` are applied by `applySyntaxFormatting` when a textarea is active. Otherwise the editor opens append mode and applies the action.
- `data-block` with no active editor inserts a block directly (for example the Mermaid mindmap and pie buttons).

`setupToolbarRovingFocus()` adds arrow, Home, and End navigation for browsers without `focusgroup`. The toolbar uses `pointerdown` prevention so clicking a button does not blur the active textarea.

List editing helpers in `rich-editing.js`:

- `handleListEnter(value, selStart, selEnd)` continues a list or exits an empty list item.
- `handleListBackspace(value, selStart, selEnd)` removes a list prefix on backspace at the start of an item.
- `indentLines(value, selStart, selEnd, delta)` indents or outdents selected lines by 2 spaces.
- `toggleLinePrefix(value, selStart, selEnd, targetKind)` toggles headings, quotes, bullets, tasks, and numbered lists.

### Mermaid blocks on desktop

- Rendered Mermaid blocks open as source text when clicked.
- `renderMermaidInside(blockEl, def, index)` validates and renders a safe SVG with a cached result.
- When the theme changes, `refreshTheme()` clears the cache and re-renders.
- Source edits commit through the same `commit()` path as text blocks.

## Mobile rich editor

Files: `pretty-notes/js/mobile-editor.js`, `pretty-notes/js/rich-document.js`, `pretty-notes/js/rich-editing.js`, `pretty-notes/js/mermaid-builder.js`.

`createMobileEditor({ container, onChange, onOpenTemplates, onRunAiAction, isAiAvailable, onHistoryChange, onEditingStateChange, onFormatStateChange })` builds a continuous rich-text editor.

### Structure

`container` holds:

- `#mobileTitleInput` — borderless title input.
- `#mobileMetaRow` — formatted date and word count.
- `#mobileDocFlow` — rich-text zones and interactive cards.

The title input hides when the note starts with a `# Heading` and has no separate stored `note.title` (see `syncTitleVisibility`). The meta row uses `formatDateTimeLabel` and `computeNoteStats`.

### Markdown and rich-text sync

`rich-document.js` is pure and tested in `pretty-notes/tests/rich-document.test.ts`:

- `splitDocumentSegments(md)` splits Markdown into text segments, table segments, and Mermaid segments. It keeps regular fenced code blocks inside text segments. It always starts and ends with a text segment (empty if needed).
- `joinDocumentSegments(segments)` trims and joins non-empty segments with blank lines.
- `textMarkdownToEditorHtml(md)` converts text Markdown to editor HTML, including inline formatting, lists, tables, headings, and block attributes (`align`, `data-indent`).
- `serializeRichElementToMarkdown(rootEl)` converts editor DOM back to Markdown.
- `createHistoryStack(limit = 80)` holds title/body snapshots with `reset`, `push`, `undo`, `redo`, `canUndo`, `canRedo`, and `getCurrent`. Undo/redo buttons in the top island call the editor's `undo()` and `redo()`.

IME safety: `compositionstart` and `compositionend` guard input sync so text during composition is not serialized early.

### Editing and formatting

The editor applies inline and block formatting through DOM and rich-edit helpers:

- `applyFormat(command)` handles highlight, headings, bold, italic, underline, strike, lists, divider, quote, alignment, indentation, table insert, mindmap insert, flowchart insert, chart insert, and diagram AI insert.
- `getActiveFormats()` computes active state and calls `onFormatStateChange`.
- `emitFormatState()` updates `aria-pressed` states.
- `applyAlignment` sets `align` on selected blocks.
- `shiftParagraph(delta)` adds or removes `data-indent` up to 4 levels.
- `insertHorizontalDivider` adds an `<hr>`.
- `toggleInlineTag` handles bold/italic/underline/strike/highlight without leaving nested tags.
- `convertBlocksToTag` converts blocks to headings or paragraphs.
- `convertToList` converts blocks to bullet, numbered, or task lists.

Formatting includes `==highlight==`, rendered later by `preprocessRichMarkdown` as `<mark>`. Sanitizing allows `mark`, `u`, `s`, plus `align`, `data-indent`, and `data-checked` attributes.

### Interactive table cards

Tables become card segments, not plain text. `buildInteractiveTableCard(segIdx)`:

- Renders the table grid with wrapping auto-sized `<textarea>` cells.
- Uses `computeColWidthCh` for column widths.
- Supports add/delete rows and columns, alignment cycles, and keyboard cell navigation.
- Offers a raw Markdown mode.
- Commits through `commit()` and animates height changes.

### Visual Mermaid builders

`mermaid-builder.js` is pure and tested in `pretty-notes/tests/mermaid-builder.test.ts`.

Exports:

- `detectMermaidDiagramType(def)` — recognizes `pie`, `mindmap`, and `flowchart`/`graph`.
- Pie: `parseMermaidPie`, `serializeMermaidPie`, `getPiePercentages`.
- Mindmap: `parseMermaidMindmap`, `serializeMermaidMindmap`, `mutateMindmapIndent`, `mutateMindmapAddSibling`, `mutateMindmapAddChild`.
- Flowchart: `parseMermaidFlowchart`, `serializeMermaidFlowchart`, `moveFlowchartStep`.
- General: `parseMermaidBuilderModel`, `serializeMermaidBuilderModel`.

`buildInteractiveMermaidCard(segIdx, pendingMermaid)` and `renderVisualBuilderBody(bodyEl, errEl, refreshBuilder)` in `mobile-editor.js` use these helpers:

- **Pie chart**: edit title, slice labels, and values; percentages update live.
- **Mindmap**: edit labels, add/remove topics, add siblings/children, indent/outdent.
- **Flowchart**: edit steps, shapes, direction, edge labels, and order.
- **Flow**: raw code toggle, live validation with `validateMermaidSyntax`, error text from `getShortMermaidError`, **Cancel/Revert** to `origDef`, and **Done** to commit a valid draft.
- Rendered diagrams offer **Download SVG** via `exportStandaloneMermaidSvg`.
- Pinch zoom on diagrams uses `setupPinchZoomSurface` with `gesture-math.js` helpers.

### Mobile slash sheet and undo

- Typing `/` at the start of a block or after whitespace opens `#slashSheetDlg` through `maybeOpenMobileSlashSheet`.
- `renderMobileSlashList(query)` filters and groups commands, showing an empty state when nothing matches.
- `openMobileSlashSheet(zone, query, tokenLen)` saves selection and stores the pending slash token.
- `executeMobileSlashItem(item)` removes the token, inserts the snippet, handles block kinds, records recent usage, and closes the sheet.
- `#slashSheetSearch` filters the list live.
- Autosave runs on input through `onChange`, which updates `state.notes`, saves `pn_notes`, and refreshes header/sidebar metadata.
- Undo/redo history is snapshot-based. `pushHistorySnapshot` runs after edits or commits, and `syncMobileTopControls` updates button states.

### Mobile font size

- `setupTextPinchResize` adjusts the mobile editor text size from 13 to 24 px.
- The value is stored in `pn_mobile_font_size`, default `16`.
- During a pinch, the meta row shows `Text size · NNpx`, then returns to the date and word count after 1.2 seconds.

## Shared slash commands

Files: `pretty-notes/js/slash-commands.js`, `pretty-notes/js/rich-editing.js`.

### Registry and ranking

`SLASH_GROUPS` defines three groups: Structure, Visual & Rich, and AI Actions. `SLASH_COMMANDS` holds each command's `id`, `group`, `icon`, `label`, `desc`, `hint`, `keywords`, `aliases`, `kind`, and optional `emptyRank`.

`filterSlashCommands(query, { context, recentIds, aiAvailable })`:

- Scores exact ID or alias 100, exact label 96, label prefix 88, ID/alias prefix 84, keyword prefix 72, label contains 62, alias contains 58, keyword contains 48, description contains 36, and fuzzy subsequence 20.
- Adds a recent-use boost of `(5 - index) * 0.6`.
- Adds an empty-context bonus from `emptyRank`.
- Changes the hint to `Setup` for AI commands when AI is unavailable.
- With no query, keeps registry order except `context === "empty"`, which uses `emptyRank` plus recent ranking.

`groupSlashCommands(items)` keeps group order and drops empty groups.

`recordRecentSlashCommand(id)` stores the latest 5 IDs in `pn_recent_slash` (newest first, no duplicates). `loadRecentSlashCommands()` returns that list or `[]`. `getSlashInsertionSnippet(id, { today })` returns insert text and caret offset for headings, lists, quote, code, divider, date, table, mindmap, flowchart, and chart. Table and Mermaid snippets return `isBlock: true` and `blockKind`.

`stripSlashQuery(value, ctx)` removes the active `/query` token so typing a command does not pollute saved titles, snippets, or word counts.

### Slash detection rules

`getSlashCommandContext(value, selStart, selEnd, { allowInline, inCodeSpan })` in `rich-editing.js` decides whether a `/` token is an active command:

- Requires a collapsed caret and no `inCodeSpan` flag.
- Suppresses when the caret is inside an unclosed inline backtick span (odd backtick count, `hasUnclosedCodeSpan`).
- Matches line-start slash tokens, including indented list prefixes (`- `, `* `, `+ `, `1. `, task markers).
- With `allowInline`, matches `/` after whitespace anywhere on the line (for example `Meet tomorrow /date`).
- Rejects `/` directly after a non-whitespace character. This blocks URLs, domains, paths such as `./foo` and `a/b`, and mid-word slashes.
- Rejects numeric queries (`/2026`, `/2`) and Unix root names (`/usr`, `/etc`, `/var`, `/opt`, `/bin`, `/tmp`, `/home`, `/mnt`, `/proc`, `/sys`, `/dev`, `/srv`, `/lib`).

Desktop uses `getSlashCommandContext` in `live-editor.js` and positions `#slashMenu` near the caret using `visualViewport` bounds. Keyboard navigation and click indexing follow displayed item order.

## Markdown and Mermaid preview

File: `pretty-notes/js/preview.js`.

### Lazy libraries

`getPreviewLibs()` loads `marked`, `DOMPurify`, and `mermaid` from CDN once and caches the promise. Before returning, it checks the resolved dark mode and palette. If the theme key (`palette:dark` or `palette:light`) changed, it calls `mermaid.initialize(getMermaidInitConfig(...))`.

Mermaid config uses:

- `startOnLoad: false`
- `securityLevel: "strict"`
- `suppressErrorRendering: true`
- `theme: "base"`
- `themeVariables` from `getMermaidThemeVars(palette, isDark)`
- mindmap padding 20; flowchart padding 14 and `curve: "basis"`
- `htmlLabels: true` for live preview and `false` for standalone export

`getMermaidThemeVars` returns palette-matched colors for Paper, Slate, and Contrast in light and dark. `getResolvedIsDark()` reads the `color-scheme` meta tag, then OS preference. `getResolvedPalette()` reads `data-palette`.

### Safe rendering

- `pruneMermaidErrorNodes(knownId)` removes leaked Mermaid error SVGs and containers from `document.body`.
- `validateMermaidSyntax(def)` uses `mermaid.parse`, or a temp render with cleanup fallback. Returns `{ valid, message }`.
- `renderMermaidSvgSafe(idPrefix, def)` renders Mermaid, sanitizes with DOMPurify using `MERMAID_SVG_PURIFY_OPTS` (SVG and HTML profiles, `foreignObject` allowed), and always prunes error nodes in `finally`.
- `getShortMermaidError(err)` returns the first line of the error, trimmed to 140 characters.
- `exportStandaloneMermaidSvg(def, filename)` re-initializes Mermaid with `htmlLabels: false` and a system font stack, renders, restores the preview config, adds `xmlns`, expands the viewBox by 24 px on each side, removes inline `style`, inserts an explicit background `<rect>` with the palette background, sanitizes with the SVG profile, and downloads an XML-prefixed SVG file.

### Markdown rendering

- `preprocessRichMarkdown(md)` strips a leading zero-width mark, skips fenced code blocks, and converts `==highlight==` to `<mark>` outside inline code spans.
- `RICH_SANITIZE_OPTIONS` allows `mark`, `u`, `s`, `align`, `data-indent`, and `data-checked`.
- `renderMarkdownInto(container, mdText, emptyHandlers)`:
  - Shows an empty state with **Templates** and **Start writing** buttons when `emptyHandlers` is given.
  - Parses with `marked.parse(preprocessRichMarkdown(...))`, sanitizes with DOMPurify, and sets `innerHTML`.
  - Finds `pre > code.language-mermaid` blocks, renders each with `renderMermaidSvgSafe`, wraps it in `.mmd-wrap`, and adds a **Download SVG** button.
  - On Mermaid errors, inserts `.mmd-err` with `Check diagram syntax: ...`.

## Templates, custom templates, and samples

Files: `pretty-notes/js/constants.js`, `pretty-notes/js/dialogs.js`, `pretty-notes/js/test-texts.js`.

### Built-in templates

`BUILTIN_TEMPLATES` has six templates:

1. Meeting Notes
2. Study / Cornell Notes
3. Project Brief
4. Bug / Issue Report
5. Decision Matrix
6. Daily Log

Each has `id`, `name`, `desc`, and `body`. The separate subject layout configs live in `pretty-notes/layouts/`; see [docs/templates/layouts-001.md](../templates/layouts-001.md).

### Template dialog

`setupDialogs({ $, editor, state, notify, onNoteChanged, onRunTemplate, onApplyLayout })` returns `{ openTemplates }`.

`renderTemplatesList()` first shows the six subject layout cards (**New note** and **Apply to note**), then built-in and custom templates, sorted by recommendation score:

- **New note** creates a new note from the template when the current editor has content, or fills the current note when empty. This stays offline and is listed first.
- **Organize note** closes the dialog and calls `onRunTemplate(t.body)`, which runs `runAction("template", body)` and opens Diff Review.
- **Delete** appears only for custom templates.
- Template match scores at or above 0.2 add `.rec` and show `NN% match`.

`ensureSaveTplRow()` injects a hidden form for saving the current note as a template. Saving unshifts `{ id: "c-<timestamp>", name, desc: "Saved custom template", body, custom: true }` into `state.customTemplates`, saves `pn_custom_templates`, and shows a toast.

`saveTplBtn` commits the editor and asks for a name. `suggestTplBtn` uses `getWebGPUInfo`, `loadClassifier`, and the classifier with template descriptions as labels to fill `recommendedIds`.

`installClosedByFallback()` adds light-dismiss support for browsers without `closedby` support.

### Custom template loading

`loadCustomTemplatesState()` in `pretty-notes/js/storage.js` reads `pn_custom_templates`, keeps only entries that are objects with a string `id`, and returns `[]` for non-array data. `dialogs.js` expects `state.customTemplates` to be an array.

### Sample notes

Sample note presets live in `pretty-notes/samples/presets.json` (`id`, `name`, `desc`, optional `icon`, and `body`). `pretty-notes/js/test-texts.js` imports the JSON array as `TEST_TEXT_PRESETS`, exposes `getTestTextPreset(id)`, and provides the pure `buildSamplePreviewLines(body, maxLines)` helper for safe card previews. `pretty-notes/js/sample-notes-dialog.js` wires the native `<dialog id="testTextDlg" closedby="any">` modal (`pretty-notes/styles/sample-notes.css`): spacious multi-column grid on desktop and full-screen 2-column (flexing to 1 on narrow phones) gallery on mobile, each card showing a CSS `mask-image` downward-fading preview above its icon, title, and description. Mobile access is through the `⋯` menu. `pretty-notes/tests/test-texts-blocks.test.ts` validates the JSON schema and unique IDs rather than hardcoding specific preset names.

## Mobile gestures

Files: `pretty-notes/js/mobile-gestures.js`, `pretty-notes/js/gesture-math.js`.

`gesture-math.js` is pure and tested in `pretty-notes/tests/gesture-math.test.ts`.

| Function | Purpose |
| --- | --- |
| `applyRubberBand(delta, maxStretch, resistance)` | Soft limit on drag past bounds |
| `classifySwipeAxis(dx, dy, threshold)` | Locks horizontal or vertical swipe |
| `isLeftEdgeStart(clientX, edgeWidth)` | Detects left-edge drawer starts |
| `shouldCommitDrawerOpen({ dx, width, velocity })` | Decides whether a drag opens the drawer |
| `shouldCommitDrawerClose({ dx, width, velocity })` | Decides whether a drag closes the drawer |
| `shouldDismissSheet({ dy, height, velocity })` | Decides whether a bottom sheet closes |
| `computeSheetSettleDuration(...)` | Duration for sheet settle |
| `computePinchScale(...)`, `clampRestScale(scale, min, max)` | Pinch zoom scale and rest bounds |
| `clampPanOffset({ x, y, scale, width, height })` | Keeps a zoomed diagram inside its frame |
| `computeFontPinchSize(...)` | Text size from pinch distance |

`mobile-gestures.js` exports:

- `setupMobileDrawerGestures({ shell, rail, backdrop, workspace, isMobile, onCommitState })` — left-edge and open-drawer drag with velocity settle. On commit it routes to `setMobileScreen` on mobile or `setSidebarOpen` on desktop.
- `setupSheetSwipeDismiss({ sheet, isMobile, isDialog, onDismiss })` — downward drag to dismiss dialogs and `aiPanel`.
- `attachHoldToConfirm(el, { holdMs, onConfirm })` — press-and-hold action with a fill indicator; used for hold-to-delete in the more menu and note actions sheet.
- `attachLongPress({ target, selector, delayMs, isEnabled, onLongPress })` — opens the note actions sheet on a 420 ms long press.
- `setupPullToCreate({ listEl, indicatorEl, isMobile, onCreate })` — pull down in the notes list to create a note.
- `setupPinchZoomSurface(...)` — pinch zoom and pan for rendered Mermaid SVGs.
- `setupTextPinchResize(...)` — pinch to change mobile editor font size.
- `setupTopbarNoteSwipe(...)` — swipe the topbar to move between notes.
- `installSwipeRevealBehavior(listEl)` — reveals note row actions with horizontal swipe.

## Accessibility and keyboard

- Dialogs use native `<dialog>` with `closedby="any"` and a fallback in `shared/js/html.js`.
- Popovers use the Popover API for task details, the more menu, and sample notes.
- The desktop toolbar uses `role="toolbar"` and `focusgroup="toolbar wrap"`, plus the roving focus fallback.
- Dialogs and sheets receive focus after opening; `renderViewTransition` routes focus back to the editor or review panel.
- Icon-only buttons have `aria-label` and `title`.
- Live regions `#status` and `ariaAnnouncer` announce AI and note events.
- Mobile format buttons set `aria-pressed` from the active editor selection.
- `prefers-reduced-motion` and `data-motion="reduced"` remove movement in motion code and CSS.

## Tests

- `pretty-notes/tests/diff-repair.test.ts` — word alignment, repair guards, final text, chunking.
- `pretty-notes/tests/rich-document.test.ts` — segment splitting/joining, Markdown to editor HTML, serialization, history stack.
- `pretty-notes/tests/rich-editing.test.ts` — table helpers, list editing, prefix toggles, slash context rules.
- `pretty-notes/tests/slash-commands.test.ts` — filtering, grouping, recent usage, snippets, slash query stripping.
- `pretty-notes/tests/mermaid-builder.test.ts` — pie, mindmap, and flowchart parse/serialize/mutations.
- `pretty-notes/tests/gesture-math.test.ts` — gesture thresholds and math.
- `pretty-notes/tests/motion.test.ts` — reduced motion, durations, animation helpers.
- `pretty-notes/tests/preferences.test.ts` — stats, titles, snippets.
- `pretty-notes/tests/test-texts-blocks.test.ts` — sample preset and block helpers.
- `pretty-notes/tests/layout-model.test.ts` — subject layout parsing, header rules, mapping, switching, scaffolds, and prompt text.
