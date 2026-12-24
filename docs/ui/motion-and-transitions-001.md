Last updated: 2026-12-24

# Motion and transitions

This doc explains how animations work in Pretty notes and the workspace launcher: View Transitions, CSS discrete transitions, Web Animations API helpers, gesture settles, and reduced motion.

## Files

- `pretty-notes/js/motion.js` — timing constants, reduced-motion checks, View Transition wrapper, note-switch animation, height animation, row enter, checkbox pulse, drawer and sheet settles.
- `pretty-notes/js/island-motion-math.js` — pure damped harmonic oscillator spring sampler (`linear(...)`), delta-scaled morph durations, directional dock flow, non-uniform wave stagger, subbar rubber-band pull math, scroll-tuck state machine, sheet capsule-frame math, `SHEET_EASE_CLOSE`, `computeSheetDragPreview` (bounded dock-ward drag compression), and idle-hide policy.
- `pretty-notes/js/mobile-islands.js` — interruptible Dynamic-Island-style choreography controller for the mobile top FAB/action island and single morphing bottom glass capsule (`#mobDockCapsule`).
- `pretty-notes/js/mobile-sheet-morph.js` — unified open/close engine for `#templatesDlg`, `#aiWritingDlg`, and `#diagramsDlg` on mobile, expanding the bottom dock capsule into each sheet and contracting back on every close path with staged close opacity and overlapping dock reveal.
- `pretty-notes/js/selection-toolbox-motion.js` — center-out enter/exit (`transform-origin: center center`) and sub-mode capsule width + cross-blur morphing for the mobile selection island (`#selectionToolbox`).
- `pretty-notes/js/mobile-idle.js` — reading-mode idle auto-hide controller that smoothly hides both top and bottom islands after inactivity and wakes them on any interaction.
- `pretty-notes/js/gesture-math.js` — pure gesture thresholds and timing math.
- `pretty-notes/js/mobile-gestures.js` — pointer handlers that drive drawer settles, bounded dock-anchored island sheet drag compression, and non-island sheet settles.
- `pretty-notes/js/live-editor.js`, `pretty-notes/js/mobile-editor.js` — call height, row, checkbox, and slash-menu motion.
- `shared/styles/tokens.css` — motion easing tokens, `@view-transition`, reduced-motion CSS.
- `pretty-notes/styles/layout.css` — view-transition names and keyframes for the editor stage, plus `@starting-style` transitions.
- `pretty-notes/styles/components.css` — dialog, bottom sheet, popover, toast, slash menu, and mobile dock transitions.
- `pretty-notes/styles/mobile-island-motion.css` — mobile island spring easing (`linear(...)` with cubic-bezier fallback), single morphing capsule widths, scroll-reactive elevation/tuck, exact circular button states, and reduced-motion/transparency overrides.
- `pretty-notes/styles/mobile-sheet-idle.css` — mobile overrides for unified island↔sheet morphs (backdrop fade, hidden capsule while open) and reading-mode idle auto-hide.
- `shared/styles/components.css` — shared dialog and popover transitions.
- `root/launcher.js`, `root/launcher.css` — launcher tab View Transition and hub keyframes.
- `pretty-notes/tests/motion.test.ts`, `pretty-notes/tests/island-motion.test.ts`, `pretty-notes/tests/gesture-math.test.ts` — unit tests for pure motion, island spring physics, sheet morph/idle policy, and gesture logic.

## Motion tokens and reduced motion

`shared/styles/tokens.css` defines:

- `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`
- `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`
- `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`
- `@view-transition { navigation: auto; }`

`motion.js` exports matching JavaScript constants: `EASE_OUT`, `EASE_IN_OUT`, and `EASE_DRAWER`.

`shouldUseReducedMotion(doc, win)` returns true when either:

- `document.documentElement.dataset.motion === "reduced"` (the user chose Reduced Motion in settings), or
- `window.matchMedia("(prefers-reduced-motion: reduce)").matches` (OS setting).

The appearance setting is written to `data-motion` by `shared/js/theme.js`. Both HTML entry points also set it in their inline head script before paint. CSS disables view-transition animations under `prefers-reduced-motion` and under `:root[data-motion="reduced"]`. Individual CSS blocks and JS helpers also swap movement or scale for short opacity changes.

## View Transitions

### Shared wrapper

`runViewTransition({ update, getFocusTarget, doc, win })` in `motion.js`:

1. Runs `update()` directly, then focuses the target when the API is missing, the document is hidden, or reduced motion is on.
2. Otherwise calls `document.startViewTransition(update)`.
3. Focuses `getFocusTarget()` after `transition.finished`, whether it resolves or rejects.
4. Falls back to direct update and focus on any error.

### Editor and Diff Review swap

`mode(reviewing)` in `pretty-notes/js/app.js` uses `runViewTransition` to swap:

- `#workspace`, `#toolbar`, and `#backend` for `#review`, or back.
- Hidden states for the AI buttons, **Accept**, **Discard**, and **Cancel**.
- Focus target: `#review` when entering review; `#mobileEditorShell` on mobile or `#noteCanvas` on desktop when leaving.

`pretty-notes/styles/layout.css` names the stage `editor-stage` with `view-transition-name: editor-stage` and defines:

- `pn-stage-out` — 160 ms `--ease-out`
- `pn-stage-in` — 220 ms `--ease-out`

Reduced-motion rules for `editor-stage` are at the end of `layout.css`.

### Workspace launcher tabs

`switchView` in `root/launcher.js` calls `document.startViewTransition(perform)` when the view changes and reduced motion is off. `root/launcher.css` gives `.hub-view` `view-transition-name: hub-view` with:

- `hub-fade-out` — 160 ms `--ease-out`
- `hub-fade-in` — 200 ms `--ease-out`

## CSS discrete transitions and `@starting-style`

Dialogs, bottom sheets, popovers, scrims, and the AI output panel use `transition-behavior: allow-discrete` with `@starting-style` blocks so enter and exit transitions work for elements that move to and from `display: none` or the top layer.

Where to look:

- `shared/styles/components.css` — shared dialog and popover enter/exit.
- `pretty-notes/styles/components.css` — notes dialogs, bottom sheets, slash menu, AI output panel, mobile sheets, toast deck, and dock.
- `pretty-notes/styles/layout.css` — panel transitions, AI result panel, mobile sheets, progress bars, and reduced-motion overrides.
- `root/launcher.css` — launcher hub view and panel transitions.

The slash menu uses a short (about 100 ms) opacity-only fade so typing `/` does not cause layout movement.

## Web Animations API helpers

All WAAPI helpers live in `pretty-notes/js/motion.js`. Each tags its animation with an `id` and cancels previous animations with the same prefix through `cancelTaggedAnimations(el, idPrefix)`. This makes repeated actions interruptible instead of stacking.

### `animateNoteSwitch(el, { doc, win })`

- Cancels previous `pn-note-switch` animations.
- Standard: opacity `0.62 -> 1`, `translateY(3px) -> 0`, 140 ms `EASE_OUT`.
- Reduced: opacity `0.75 -> 1`, 120 ms ease.

Called when the active note changes and animation is requested.

### `animateHeightDelta(el, fromHeight, { doc, win })`

- Measures the new height with `getBoundingClientRect()`.
- Returns `null` when either height is missing or the difference is under 4 px.
- Standard: animates `height` from old to new, opacity `0.9 -> 1`, 180 ms `EASE_IN_OUT`. `overflow: hidden` is set during the animation and restored on finish or cancel.
- Reduced: opacity `0.78 -> 1`, 120 ms ease.

Used after opening or committing a table or Mermaid card, and after mobile card edits.

### `animateRowEnter(rowEl, { doc, win })`

- Standard: opacity `0 -> 1`, `translateY(-4px) -> 0`, 150 ms `EASE_OUT`.
- Reduced: opacity `0 -> 1`, 120 ms ease.
- Used when a table row is added.

### `animateCheckboxPulse(cbEl, { doc, win })`

- Returns `null` under reduced motion.
- Cancels previous `pn-check` animations.
- Runs scale `1 -> 0.9 -> 1.06 -> 1` over 180 ms `EASE_OUT`.
- Used when a task checkbox is toggled.

## Drawer and sheet settles

These helpers animate an in-progress pointer gesture to its final open or closed position. They cancel previous tagged animations and call `onFinish` when the animation completes. Returning `{ cancel() }` lets pointer handlers stop a settle if the user grabs the element again.

### `computeDrawerSettleDuration({ currentDx, width, velocity, shouldClose })`

- Clamps `currentDx` between `-width` and `0`.
- Remaining distance is `width + currentDx` when closing, or `abs(currentDx)` when opening.
- Ratio is remaining / width.
- Speed factor is `1 + velocity * 0.65`, clamped to 0.55–2.2.
- Raw duration is `(120 + ratio * 160) / speedFactor`, clamped to 120–280 ms.

### `settleDrawerGesture(...)`

Used by `setupMobileDrawerGestures` in `mobile-gestures.js`:

- Clamps current drag from `-width` to `48px`.
- Animates the rail from current offset to `-width` (close) or `0` (open), using `EASE_DRAWER` (or 120 ms ease under reduced motion).
- Animates the backdrop opacity from the current drag ratio to 0 or 1 with `EASE_OUT`.
- Calls `onFinish()` when the animation finishes, then cancels the fill so the DOM class/state takes over.

The drawer's gesture thresholds live in `gesture-math.js`:

- `applyRubberBand(delta, maxStretch = 96, resistance = 0.22)` softens over-drag.
- `classifySwipeAxis(dx, dy, threshold = 8)` locks an axis after 8 px.
- `isLeftEdgeStart(clientX, edgeWidth = 32)` starts the closed-drawer swipe.
- `shouldCommitDrawerOpen` and `shouldCommitDrawerClose` combine distance and velocity.
- `setupMobileDrawerGestures` routes the final open/closed state to `onCommitState`. On mobile this switches the notes screen; on desktop it toggles the rail.

### `settleSheetGesture(...)`

Used by `setupSheetSwipeDismiss` for dialogs and `aiPanel`:

- Clamps downward drag from `-48px` to the sheet height.
- Closing moves the sheet to its full height; staying open moves it to `0`.
- Padding of 48 px allows a small upward snap-back.
- Duration uses the same 130–260 ms logic with speed factor `1 + velocity * 0.6`, clamped to 0.6–2.2. Reduced motion uses 120 ms ease.
- `shouldDismissSheet({ dy, height, velocity })` and `computeSheetSettleDuration(...)` in `gesture-math.js` hold the shared thresholds.

## Panel, sheet, and toast motion

- **AI result panel**: slides/fades in and out through CSS transitions in `layout.css`; on mobile it can be dragged down to dismiss with `settleSheetGesture`.
- **Bottom sheets**: `templatesDlg`, `aiWritingDlg`, and `diagramsDlg` share `mobile-sheet-morph.js` on mobile (`<= 820px`), expanding directly out of `#mobDockCapsule` with spring-eased geometry and cross-blurred content instead of sliding from the bottom. Closing runs geometry on `SHEET_EASE_CLOSE` (`cubic-bezier(0.22, 1, 0.36, 1)`) with a decoupled linear opacity fade (`1 → 0.96 → 0.48 → 0`), child fade over 68% of the duration, and dock capsule reveal starting at 36% so sheets stay legible while retracting with no blank gap. Dragging down uses `computeSheetDragPreview` to compress the sheet toward the dock (top follows the finger, bottom stays grounded within +6 px, corner radius tightens 26 → 36 px, and `--sheet-drag-backdrop` fades the scrim) instead of pushing the card off-screen; releasing below threshold springs back and releasing past threshold contracts from the live compressed rect into the dock. Desktop (`> 820px`) keeps standard centered modal dialogs. `noteActionsDlg` and `slashSheetDlg` clamp downward drag to 85% of sheet height and use extended exit transitions (`260ms` transform / `220ms` opacity) in `components.css`.
- **Mobile selection island**: `#selectionToolbox.selection-toolbox--mobile` uses `selection-toolbox-motion.js` to expand and contract from `transform-origin: center center` (280 ms spring enter, 200 ms shrink exit with decoupled linear opacity fade, interruptible on re-selection) and morph capsule width with cross-blurred content when toggling between `main`, `format`, and `more` sub-modes. Reduced motion uses short opacity fades only.
- **Toasts**: desktop toasts enter and leave with CSS opacity/transform transitions. Mobile toasts use the deck layout and swipe logic in `shared/js/notifications.js`; reduce motion swaps movement for a short opacity transition. Mobile deck swipe gestures pause and resume timers rather than using a WAAPI settle.
- **Mobile top and bottom islands**: `mobile-islands.js` drives interruptible spring-eased (`linear(...)` with cubic-bezier fallback) capsule width morphs on `#mobDockCapsule` (`primary` `296px` → `lists` `336px` → `format`/`action` full width) and `.mob-action-island` (right-anchored `Undo`/`Redo` ↔ `Done` and active AI task pill). Outgoing controls cross-blur out of flow (`data-leaving`) so transitions never jump, subbars support rubber-band pull-down close, reading mode subtly elevates and tucks the bottom dock on sustained downward scroll (locked during editing/review/subbars/sheets/popovers), and entering from the notes list plays a fast staggered wave. After ~3.2 s of inactivity in reading mode, `mobile-idle.js` smoothly fades and drifts both top and bottom islands away (`data-idle="true"`) and wakes them immediately on any tap, scroll, key, or edit; reduced motion swaps movement for short opacity fades.
- **Progress**: `.mob-task-progress-fill` and toast progress use CSS transforms; errors and persistent toasts stay visible until dismissed.

## Reduced motion checklist

When adding motion:

1. Check `shouldUseReducedMotion()` in JS, or add a `:root[data-motion="reduced"]` and `@media (prefers-reduced-motion: reduce)` override in CSS.
2. Replace translate/scale/height animations with a short opacity fade (about 120 ms).
3. Keep View Transitions disabled under reduced motion. `runViewTransition` already handles this.
4. Keep functional movement (scroll-into-view, focus moves) instant. `root/launcher.js` uses `behavior: "auto"` when reduced motion is on.
5. Add or update pure tests in `pretty-notes/tests/motion.test.ts`, `pretty-notes/tests/island-motion.test.ts`, or `gesture-math.test.ts` when timing or threshold logic changes.

## Tests

- `pretty-notes/tests/motion.test.ts` — covers `shouldUseReducedMotion`, `computeDrawerSettleDuration`, `animateNoteSwitch`, `animateHeightDelta`, `animateRowEnter`, `animateCheckboxPulse`, and settle helpers with stub elements.
- `pretty-notes/tests/island-motion.test.ts` — covers spring curve sampling, `linear()` syntax, delta-scaled morph durations, directional dock flow, non-uniform wave stagger, rubber-band subbar pull, and scroll-tuck hysteresis/locks.
- `pretty-notes/tests/gesture-math.test.ts` — covers drawer/sheet commit thresholds, rubber band, pinch scale, pan clamp, and analytic duration math.
