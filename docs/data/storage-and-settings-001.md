Last updated: 2026-12-24

# Storage and settings

This doc explains local persistence, the `localStorage` key map, appearance, notifications, and the workspace Global Settings page.

## Files

- `shared/js/storage.js` — shared key names, JSON helpers, state loaders, model tracking, file download.
- `pretty-notes/js/storage.js` — starter notes, note loading, title helpers, export Markdown, custom template loading.
- `shared/js/preferences.js` — appearance and notification defaults, normalizers, palette data, relative time, toast durations.
- `shared/js/theme.js` — applying appearance to the document and mounting the appearance editor.
- `shared/js/notifications.js` — toast center, activity log, notification prefs UI.
- `shared/js/toast-deck.js` — pure mobile toast deck helpers.
- `shared/js/storage-inspector.js` — key catalog, summaries, cache inspection, purge, backup JSON.
- `shared/js/storage-ui.js` — storage and downloaded model panel.
- `shared/js/providers-ui.js` — provider cards and backend selects.
- `shared/js/app-registry.js` — workspace app list and live summaries.
- `root/launcher.js`, `index.html`, `root/launcher.css` — workspace home and settings page.
- `pretty-notes/index.html`, `index.html` — inline head scripts apply appearance before first paint.

## Shared storage helpers

`shared/js/storage.js` exports:

- `GLOBAL_KEYS` — shared key names:
  - `appearance: "pn_appearance"`
  - `providers: "pn_providers"`
  - `backend: "pn_backend"`
  - `layaConfig: "pn_laya_config"`
  - `notifPrefs: "pn_notif_prefs"`
  - `notifHistory: "pn_notif_history"`
  - `downloadedModels: "pn_downloaded_models"`
  - `webgpuLastError: "pn_webgpu_last_error"`
- `loadJSON(key, fallback)` — `JSON.parse(localStorage.getItem(key))`; returns fallback on missing data or parse errors.
- `saveJSON(key, value)` — `localStorage.setItem(key, JSON.stringify(value))`; ignores quota and private-browsing errors.
- `generateId()` — `crypto.randomUUID()` with a timestamp/random fallback.
- `loadProvidersState()` — merges stored provider fields over `DEFAULT_PROVIDERS`, so new provider fields appear for existing users.
- `loadSelectedBackend()` — returns `"auto"` for missing, non-string, or blank values.
- `loadLayaConfigState()` — parses and normalizes `pn_laya_config`.
- `loadAppearanceState()` — parses and normalizes `pn_appearance`.
- `loadNotificationPrefsState()` — parses and normalizes `pn_notif_prefs`.
- `loadNotificationHistoryState()` — returns an array capped at 40 entries.
- `loadDownloadedModelsState()` — returns an object map or `{}`.
- `recordDownloadedModel(entry)` — upserts a model record by `id`, keeps the largest byte/file counts, keeps the first `downloadedAt`, and sets `lastUsedAt`.
- `removeDownloadedModelRecord(modelId)` — deletes a model record.
- `downloadText(filename, content, mime)` — creates a temporary object URL and clicks an anchor to download.

## Key map

All app data stays in browser `localStorage`.

| Key | Owner | Shape | Purpose |
| --- | --- | --- | --- |
| `pn_notes` | Pretty notes | Array of `{ id, body, updatedAt, title?, layout?, layoutAssignments?, layoutHeaderLabels? }` | Notes library |
| `pn_active_id` | Pretty notes | String | Active note ID |
| `pn_custom_templates` | Pretty notes | Array of `{ id, name, desc, body, custom: true }` | User-saved templates |
| `pn_test_text_new_note` | Pretty notes | Boolean | Whether sample notes open in a new note |
| `pn_recent_slash` | Pretty notes | Array of command IDs, max 5 | Recent slash-command ranking |
| `pn_mobile_font_size` | Pretty notes | Number 13–24 | Mobile pinch text size, default 16 |
| `note` | Pretty notes | String | Legacy single-draft key migrated on first load |
| `pn_backend` | Global | String | Default AI backend |
| `pn_laya_config` | Global | Object | Laya model ID, device, dtype, sample length, and routing target models |
| `pn_providers` | Global | Object keyed by provider key | External provider base URL, key, model |
| `pn_appearance` | Global | Object | Color scheme, palette, fonts, size, measure, density, motion, transparency, sidebar state |
| `pn_notif_prefs` | Global | Object | Toast toggles, position, duration, write-mode suppression, sound |
| `pn_notif_history` | Global | Array of up to 40 events | Activity log |
| `pn_downloaded_models` | Global | Object keyed by model ID | Tracked local model downloads |
| `pn_webgpu_last_error` | Global | Object | Last captured WebGPU diagnostic snapshot (for on-demand debugging) |

`shared/js/storage-inspector.js` classifies keys for the storage panel. Known keys show friendly labels and scopes. Unknown `pn_*` keys show as Workspace; `fc_*` keys show as Flashcards; other keys show as Other.

## Note persistence

`pretty-notes/js/storage.js` handles note data:

- `STARTER_NOTES` defines two first-run notes: a formatted workspace brief and an unformatted meeting scratchpad.
- `deriveTitle(body, explicitTitle)` returns the explicit title when present (max 60 characters). Otherwise it scans lines outside code fences, skips slash-only lines, table separators, dividers, and empty lines, strips heading/quote/list/task markers and inline formatting, converts table rows to cell text joined by ` · `, and limits auto titles to 34 characters with an ellipsis. Empty notes become `Untitled note`.
- `extractEditableTitle(note)` returns `note.title` when it is a string; otherwise it takes a leading `# Heading` from the first body line.
- `buildExportMarkdown(note)` returns the body, adding a `# Title` heading only when a stored title is not already the first line.
- `formatDateTimeLabel(ts)` formats month, day, and time for mobile metadata.
- `loadCustomTemplatesState()` returns only array entries that are objects with a string `id`; otherwise it returns `[]`.
- `loadNotesState()`:
  - Loads `pn_notes`. If it is not a non-empty array, it migrates a non-empty legacy `note` string, or clones `STARTER_NOTES`, then saves `pn_notes`.
  - Loads `pn_active_id`. If the ID does not match a note, it uses the first note ID.
  - Returns `{ notes, activeNoteId }`.
- Layout fields are optional on each note: `layout` (layout ID or missing/`"plain"`), `layoutAssignments` (section key to box ID), and `layoutHeaderLabels` (top-line key to header label). Old notes need no migration; unknown layout IDs safely render Plain. See [docs/templates/layouts-001.md](../templates/layouts-001.md).

Saving is eager. The desktop editor `onInput`, the mobile editor `onChange`, note create/duplicate/delete, AI accept/replace/undo, and template insert all call `saveJSON` immediately. There is no debounce or server sync.

## Appearance and typography

`shared/js/preferences.js` defines allowed values:

- Color scheme: `system`, `light`, `dark`.
- Palette: `paper`, `slate`, `contrast`.
- Editor font: `mono`, `sans`, `serif`.
- Preview font: `sans`, `serif`.
- Font size: `14`, `15`, `17`, `19`.
- Measure: `65ch`, `72ch`, `full`.
- Density: `compact`, `balanced`, `spacious`.
- Motion: `system`, `reduced`.
- Transparency: `system`, `solid`. `solid` forces the solid glass fallback on Safari and iOS, where `prefers-reduced-transparency` is not supported.
- `DEFAULT_APPEARANCE` also has `sidebarOpen: true`.

`normalizeAppearance(raw)` validates every field against these lists and falls back per field. It tolerates corrupt JSON objects and partial data.

`PALETTE_META_COLORS` and `PALETTE_SWATCHES` hold theme-color values and labels. `resolveColorScheme` resolves `system` with OS dark mode. `getThemeBgColor` picks the browser theme color. `getNextColorSchemeToggle` handles the quick toggle cycle between system, light, and dark.

`shared/js/theme.js`:

- `applyDocumentAppearance(state, systemPrefersDark, onThemeApplied)` sets:
  - `meta[name="color-scheme"]` and `meta[name="theme-color"]`
  - `data-palette`, `data-editor-font`, `data-preview-font`, `data-measure`, `data-density`, `data-motion`, `data-transparency` on `<html>`
  - `--editor-size` inline style
- `watchDocumentAppearance({ onThemeApplied })` loads state, listens to OS color-scheme changes, `storage` events for `pn_appearance`, and `pageshow`, and returns `{ getState, update, apply }`.
- `mountAppearanceEditor({ container, resetBtn, onApplied })` renders choice buttons for every appearance setting, saves on click, updates icons, and wires the reset button. Reset keeps `sidebarOpen`.

Both HTML entry points also run a small inline script in `<head>` that reads `pn_appearance` and sets the palette, font, measure, density, motion, transparency, `--editor-size`, and theme color before CSS paint. Keep that script in sync with `applyDocumentAppearance` when adding attributes.

## Notifications and toast deck

`shared/js/notifications.js` exports `setupNotifications({ isEditing })`, which returns `{ notify, mountPanel, getPrefs, getHistory }`.

### Preferences

`DEFAULT_NOTIFICATION_PREFS`:

- `toastsEnabled: true`
- `position: "bottom-right"` (or `"top-right"`)
- `duration: "standard"` (`"short"`, `"standard"`, `"persistent"`)
- `suppressInWriteMode: false`
- `soundEnabled: false`

`getToastDurationMs(level, durationPref)` returns:

- `0` for errors or persistent duration.
- Short: 2800 ms for info/success, 4200 ms for warning.
- Standard: 4500 ms for info/success, 6500 ms for warning.

### Behavior

- `notify(payload)` adds a history record (max 40; optional `details` is stored on the record only and rendered as a collapsed `Details` disclosure in the Activity Log), saves `pn_notif_history`, calls `showToast` unless `silentToast` is true, and re-renders the settings panel.
- `showToast` respects `toastsEnabled`, `suppressInWriteMode` for non-errors while typing, and open `<dialog>` elements.
- Toast markup uses a popover region `#toastRegion`. The region uses `showPopover()` with a `display: flex` fallback.
- Up to 6 toasts stay in memory. The mobile deck shows at most 3 visible cards (`MAX_VISIBLE_TOASTS`) at `<= 600px`.
- Hover, focus, hold, expanded deck, or hidden tab pauses timers. `computeRemainingMs` keeps the exact remaining time across pauses.
- `dedupeKey` or a generated level/title/message key finds duplicates in the last 6000 ms. A duplicate refreshes the existing toast, moves it to the front, and pulses it.
- Mobile deck: newest toast is frontmost. Tap a collapsed deck to expand or collapse. Drag up to expand. Swipe sideways or swipe down on a collapsed card to dismiss. `shouldDismissToastBySwipe` uses distance and velocity thresholds.
- `syncKeyboardOffset` writes `--toast-kb-offset` from `visualViewport` on small screens so toasts stay above the keyboard.
- Sound uses a short Web Audio oscillator when enabled; blocked audio is ignored.
- Screen readers get messages through `ariaNotify` when available, or the `#ariaAnnouncer` live region.
- `mountPanel` builds controls for toggles, position, duration, a test toast, and the activity log with **Clear Log**.
- The module listens to `storage` events for prefs/history and `pageshow` to reload.

`shared/js/toast-deck.js` contains the pure helpers used by the above: `normalizeDedupeKey`, `findDuplicateToastIndex`, `computeRemainingMs`, `computeStackPositions`, and `shouldDismissToastBySwipe`. It has tests in `shared/tests/toast-deck.test.ts`.

## Workspace launcher and Global Settings

`root/launcher.js` controls `/`:

### Views and routes

- Tabs: `#tabApps` and `#tabSettings` with ARIA tab roles, arrow/Home/End keyboard navigation.
- Views: `#panelApps` and `#panelSettings`.
- Route helpers: `resolveRouteFromLocation()` reads `#settings`, `#sec-backend`, `#sec-ai`, `#sec-appearance`, `#sec-notifications`, `#sec-storage`, or `?view=settings`.
- `switchView(view, { updateHash, section })` uses `document.startViewTransition` when available and reduced motion is off, then calls `history.replaceState`.
- Settings links and scroll spy update `aria-current` on the nav. The scroll spy uses an anchor line at 148 px and marks the last section when near the page bottom.
- `hashchange` reroutes.
- `storage` and `pageshow` refresh the env strip, app grid, storage panel, and AI settings.

### App cards and config strip

`shared/js/app-registry.js`:

- `WORKSPACE_APPS` lists `pretty-notes` (ready, `./pretty-notes/`) and `flashcards` (planned).
- `summarizeWorkspaceApps(getItem, now)` reads `pn_notes` and `pn_active_id` and returns each app with `metaSummary` and `detailText`. For Pretty notes it shows note count, total words, relative update time, and the active note title.
- `summarizeGlobalConfig(getItem)` returns labels for the env strip:
  - Backend label from `getBackendDisplayLabel`.
  - Theme label: palette, color scheme, and font size.
  - Ready provider count.
  - Toast state and position.
  - Tracked model count.

`renderEnvStrip` and `renderAppsGrid` in `root/launcher.js` render these values with `esc` for HTML safety.

### AI and provider settings

`shared/js/providers-ui.js`:

- `renderBackendOptions(selectEl, providers, selectedBackend)` fills a select with two optgroups:
  - In-Browser WebGPU: `auto`, `qwen2b`, `qwen08b`, `lfm3`.
  - External / Local Servers: `ext:<key>` for every provider, with `(needs key)` when no key is set.
  - If the saved value does not match an option, it selects `auto`.
- `mountAiSettings({ backendSelect, providerCardsContainer, notify, onChanged })` renders a card per provider with:
  - Base URL, API key, model ID fields.
  - Status: Active default, Ready, Needs API key, or Needs model ID.
  - **Set as Default** / **Default** button.
  - **Fetch Models** normalizes the base URL (appends `/v1` for bare Ollama URLs), calls `<baseUrl>/models` with Bearer auth when a key exists, fills a datalist with up to 80 IDs, prefers a non-embedding model when auto-selecting, and shows OS-specific `OLLAMA_ORIGINS` setup instructions plus `diagnoseOllamaError` hints for Ollama.
- The **Default AI Backend** tab (`#sec-backend`) pairs `#globalBackendSelect` with `mountLayaSettings` (`shared/js/laya-settings-ui.js`), letting users customize `pn_laya_config` and reset to defaults.
- Changes save `pn_providers`, `pn_backend`, and `pn_laya_config`. `storage` events reload state.

### Notification settings

`root/launcher.js` calls `notifications.mountPanel($("globalNotificationsBody"), ...)` and refreshes the env strip and storage panel after changes.

### Storage and models panel

`shared/js/storage-ui.js` mounts the panel with `mountStorageSettings({ container, notify, onChanged })`:

- Calls `inspectModelCaches()` to show a model catalog with:
  - Downloaded state, dtype, size, cached file count, last used time.
  - Storage estimate from `navigator.storage.estimate()`.
  - **Remove Cache** per downloaded model, which calls `purgeModelFromStorage(modelId)` and removes the tracking record.
- Calls `inspectLocalStorageEntries()` to list every key with:
  - Label, scope, key, summary, and estimated bytes (`(key.length + raw.length) * 2`).
  - **Inspect** toggles a formatted JSON preview.
  - **Delete** removes the key immediately and shows a warning toast with **Undo** that restores the previous raw string.
- **Export Backup** downloads `workspace-storage-YYYY-MM-DD.json` from `buildStorageBackupJson()`.
- **Refresh** re-renders. The panel also listens to `storage` events.

`shared/js/storage-inspector.js` key functions:

- `classifyLocalStorageKey(key)` — scope and label.
- `summarizeValue(key, raw)` — note count, template count, event count, model count, array length, field count, or character count.
- `inspectLocalStorageEntries(storage)` — sorted entries, total bytes, total keys.
- `getKnownModelCatalog()` — WebGPU models plus the Laya classifier.
- `inspectModelCaches()` — scans Cache API caches for model IDs, reads content-length headers when present, and reads storage estimates.
- `purgeModelFromStorage(modelId)` — deletes matching cached requests and removes the tracking record.
- `buildStorageBackupJson(storage)` — exports all keys with parsed JSON where possible, plus `exportedAt` and `origin`.

## Corrupt or missing data

- `loadJSON` returns the fallback on malformed JSON.
- `loadProvidersState` merges defaults over stored providers.
- `loadSelectedBackend` falls back to `"auto"` for blank or non-string values.
- `normalizeAppearance` and `normalizeNotificationPrefs` repair invalid fields individually.
- `loadNotificationHistoryState` returns `[]` for non-arrays and caps length at 40.
- `loadDownloadedModelsState` returns `{}` for arrays or non-objects.
- `loadNotesState` reseeds starter notes when `pn_notes` is not a non-empty array.
- `loadCustomTemplatesState` filters out non-object entries without string IDs.

## Tests

- `shared/tests/shared-settings.test.ts` — shared storage, appearance normalization, and app summaries.
- `shared/tests/toast-deck.test.ts` — dedupe keys, remaining time, stack positions, swipe dismiss rules.
- `pretty-notes/tests/preferences.test.ts` — note stats, title/snippet behavior, and preference helpers.
- `pretty-notes/tests/layout-model.test.ts` — layout config validation, Markdown section parsing, header rules, Laya matching, layout switching, lossless Plain round-trip, scaffolds, and AI layout prompt.
