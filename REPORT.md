# Pretty-notes visual comparison and code audit

No code was changed, committed, or pushed. (Screenshots were taken in the audit run; see the findings below.)

## Live URL could not be viewed

The live dev URL redirected to Google sign-in in headless Chromium. All checks ran on a local Vite dev server started from main branch commit `7535ac4`: `/` (launcher), `/pretty-notes/` (vanilla), `/pretty-notes-react/` (React).

## Baseline checks

| Check | Result |
| --- | --- |
| `npm run lint` (tsc --noEmit) | pass, exit 0 |
| `tsc -p pretty-notes-react/tsconfig.json --noEmit` | pass, exit 0 |
| `npm run build` | pass, exit 0 |
| all tests (React + vanilla + shared) | 218 pass, 0 fail, 24 suites |

No `console.log`, `debugger` or `TODO` in `pretty-notes-react/src`. All React source files are imported except the entry `main.tsx`. No console errors on any page; only the expected `No available adapters.` warning when WebGPU/Laya is tried.

## Summary

- The React rewrite is the stronger desktop app: cleaner AI result side panel, real Mermaid visual builder, searchable template dialog, and layout apply that falls back to rules when WebGPU is absent.
- Main React defects: phone editor shows the title three times, backup "Replace" keeps old custom templates, keyboard users can delete with one Enter, the sample-note "Open in new note" default differs from vanilla, and several async paths have no error handling.
- Vanilla bugs: layout apply only checks `navigator.gpu` and freezes at "Downloading decision model 31%" with a disabled select when no adapter exists; the phone AI result header clips Copy at 390 px.
- Layout JSON and slash commands match between apps. Note, template and test-text storage formats are compatible.

## Part 1: Visual comparison

| Spot | Better | Why |
| --- | --- | --- |
| Launcher, desktop | React | Clear cards in light and dark; both cards and the settings link work. |
| Desktop editor, light/dark | React (slightly) | Same typography. React toolbar is icon-only and compact; vanilla uses labels. React adds Proofread, Extend, Custom. |
| Empty state | Tie | Same wording and spacing. |
| Templates dialog | React | Search, two-column cards, "Subject layouts (desktop grid)", "Suggest match", "New note"/"Apply to note". Vanilla is a compact list without search. |
| AI action bar and result | React | React result is a contained right side panel with Insert at end / Replace / Copy. Vanilla is a bottom overlay with Append / Replace note / Copy that covers content. |
| Table editor | Vanilla (slightly) | Vanilla wraps the grid in a card. React is a flat grid and shows "Done" twice (toolbar and table). |
| Mermaid (desktop) | React | React opens a visual builder (Mindmap center/branches, Raw code, Download SVG). Vanilla opens a raw code textarea only. React uses bundled mermaid v13 (horizontal mindmap); vanilla uses CDN v12 (vertical). |
| Subject layouts and layout grid | React | React checks for a usable WebGPU adapter and applies rule-based mapping at once ("3 sections in Other"). Vanilla hangs downloading the Laya model with the select disabled. React layout edit mode works. |
| Settings view | React | In-page settings with sections; vanilla uses `#settings`. React adds storage inspection, backups, notifications. |
| Dark theme | Tie | Both consistent; colors are close. |
| Phone shell and bottom bar, light/dark | React | React dock has labels ("AI", "Aa"); vanilla icons have none. React notes screen has a Workspace/Vanilla/Settings footer. |
| Phone editor | Vanilla | React repeats the title: island title, title field, and body H1. Vanilla shows date/meta then the H1 once. |
| Phone AI result sheet | React | React fits with an X and footer buttons. Vanilla clips "Copy" at the right edge at 390 px. |
| Phone Mermaid | React (with caveat) | Vanilla vertical chart is cropped; React mindmap nodes are small and wide in the 220 px card. |
| Phone table preview | Vanilla (slightly) | React clips the third column at the right edge (it scrolls). |
| Phone lists / format / more menus | Tie | React lacks Indent/Outdent in the list sub-bar (still in format bar). React "Delete note…" opens a sheet; vanilla has Hold to delete directly. |
| Phone templates sheet | React | Sheet fits and scrolls; same features. |

Not checked visually: WebGPU/local AI generation (no WebGPU in headless), Laya model download completion, and real touch gestures (pinch, swipe) on hardware. AI result and diff screens were driven with a mocked OpenAI-compatible stream.

## Part 2: Findings

### High

**H1. Phone editor shows the note title three times**
- `pretty-notes-react/src/components/phone/PhoneRichEditor.tsx:128`, `:355-380`, `:413`; `pretty-notes-react/src/core/editor/rich-html.ts:22`
- Wrong: `editableTitle` (from the body H1) is put in a title textarea, the body still contains the H1 and renders below, and the island shows the title too.
- Matters: Main phone screen looks broken.
- Fix: Remove the leading H1 from the rendered body when a title field is shown, or follow vanilla and keep the title only as the body H1.

**H2. Backup "Replace" keeps old custom templates when the backup has none**
- `pretty-notes-react/src/state/notes-store.tsx:410-421`
- Wrong: Templates are replaced only when `parsed.customTemplates` is non-empty, so replace mode leaves local templates behind.
- Matters: "Replace current library" does not restore the backup state.
- Fix: In replace mode always write the parsed list, even when empty. Keep the current merge for merge mode.

**H3. Hold-to-delete breaks keyboard and screen reader use; Enter deletes at once**
- `pretty-notes-react/src/components/phone/PhoneActionSheets.tsx:323-336`
- Wrong: Only pointer down/up start the hold. Enter deletes immediately. Space or a screen-reader click does nothing. No hint for assistive tech.
- Matters: Keyboard and screen-reader users cannot delete safely; one Enter key deletes.
- Fix: Let Enter/Space start the same hold timer, add a normal click path with confirm or undo, and add `aria-describedby` for the hint.

### Medium

**M1. Sample-note default differs from vanilla on a shared key**
- `notes-store.tsx:79`, `:111`, `:378`; vanilla `pretty-notes/js/sample-notes-dialog.js:60`
- Wrong: React defaults `pn_test_text_new_note` to `true`, vanilla to `false`. On a fresh browser React opens samples in a new note; vanilla replaces the current note.
- Matters: Same shared key, different behavior.
- Fix: Use fallback `false` to match vanilla.

**M2. Laya suggest/apply paths hide GPU errors and have no catch at call sites**
- `state/layout-actions.ts:191-203`; `DesktopShell.tsx:186-204`, `:247-272`; `phone/PhoneShell.tsx:401-416`
- Wrong: `runSuggestLayout` loads Laya without `requireWebGpu`, so a GPU error is dropped silently (the dialog path `runMatchLayoutsForDialog` reports it and falls back). `handleApplyLayout` and `handleSuggestLayout` use `try/finally` with no `catch`; phone uses `.then()` only.
- Matters: Failures are hidden or become unhandled promise rejections; phone gets no feedback.
- Fix: Return the error from `runSuggestLayout` and notify, and add `catch` with a toast to all three call sites.

**M3. Storage settings can throw unhandled errors**
- `components/settings/SettingsStorageSection.tsx:55-73`, `:74-76`
- Wrong: `handlePurgeModel` has no `catch` (unhandled rejection if Cache API fails). `handleDeleteKey` reads `localStorage.getItem` outside its guard.
- Matters: In private mode or blocked caches the action fails with a console error and no message.
- Fix: Add `catch` and error toast; wrap all `localStorage` calls in `try`.

**M4. Phone pinch zoom saves on every move and does not block browser zoom**
- `components/phone/PhoneRichEditor.tsx:331-350`
- Wrong: `onTouchMove` has no `preventDefault()` and calls `saveJSON` on each move. Vanilla prevents default and saves on pinch end.
- Matters: Page zoom can fight text-size zoom; high storage write rate.
- Fix: Prevent default for two-finger moves and save once on `touchend`.

**M5. AI result panel has dead edit controls**
- `components/AiResultPanel.tsx:62-66`; `MarkdownBlockView.tsx:62-88`
- Wrong: The panel passes `onClickEdit={() => {}}` and `onToggleTask={() => {}}`. The hover "Edit block" button and click-to-edit still show but do nothing; task checkboxes do nothing.
- Matters: Visible controls that do nothing look broken.
- Fix: Add a read-only mode that hides the edit button and disables click/task handlers, or wire them up.

**M6. Storage quota errors are silent for notes**
- `core/storage/adapter.ts:29-37` (used by `notes-store.tsx`)
- Wrong: `saveJSON` swallows all errors. Vanilla also swallows them, but a full storage silently loses edits on reload.
- Matters: Data loss without warning.
- Fix: Return success/failure and show a persistent error toast on failure.

### Low

**L1. `notesRef` is stale after duplicate and undo-delete** — `notes-store.tsx:251-256`, `:261-271`. Both call `setNotes(next)` without `notesRef.current = next`. A same-tick follow-up reads old notes. Fix: set the ref.

**L2. Clear-notes Undo does not restore `pn_test_text_new_note`** — `notes-store.tsx:455-476`. The key is removed, state is set to `true` without saving, and Undo ignores it. Fix: snapshot and restore it.

**L3. Mermaid edit state differs between two consumers** — `components/BlockEditor.tsx:93-94`. `onEditingChange` reports false for the Mermaid builder, `setIsEditing` reports true. Fix: pass the same value.

**L4. Notification side effects** — `state/notifications-store.tsx:190-193`, `:77-96`. `saveJSON` runs inside a `setHistory` updater (can run twice in StrictMode); each tone creates a new AudioContext. Fix: persist in an effect; reuse one context.

**L5. Phone menu and progress dialog a11y gaps** — `components/phone/PhoneTopIsland.tsx:127-128`, `:197-310`. `role="menu"` has no focus move, Escape, or arrow keys; progress `role="dialog"` has no focus trap. Fix: move and restore focus, handle Escape/arrows.

**L6. Slash menu listbox has no active-descendant link** — `components/SlashMenu.tsx:39-64`. Focus stays in the textarea; no `aria-activedescendant` or `aria-controls`. Fix: add both on the textarea.

**L7. Click-to-edit block is not keyboard reachable** — `components/MarkdownBlockView.tsx:62-66`. The wrapper has no `tabIndex` or key handler. The hover Edit button is focusable, so impact is small. Fix: add `tabIndex={0}`, `role="button"` and Enter/Space.

**L8. Legacy `note` key is never removed after migration** — `core/storage/notes.ts:187-203`; vanilla `js/storage.js:163-177`. Both migrate the legacy draft but leave the key; it can come back after clearing notes. Fix: remove the key after migration.

### Vanilla issues found during the comparison

- `pretty-notes/js/layout-apply.js:81`: checks only `navigator.gpu`, not a usable adapter. Without one it starts the Laya download and stays at "Downloading decision model 31%" with the layout select disabled. React handles this correctly with `hasUsableWebGpuAdapter`.
- Vanilla phone AI result sheet clips the Copy button at 390 px.
