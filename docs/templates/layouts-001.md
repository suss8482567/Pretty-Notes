Last updated: 2026-12-30

# Subject layouts (desktop only)

Subject layouts turn a note's Markdown into named boxes on a 3-column desktop grid. The note body stays plain Markdown. Export, search, old notes, and the plain editor continue to work without changes.

## Files

- `pretty-notes/layouts/*.json` — six layout configs: science, math lecture, language, history, project brief, daily log/meeting.
- `pretty-notes/js/layout-config.js` — loads the JSON configs at startup and exposes `LAYOUTS`, `PLAIN_LAYOUT`, `isLayoutId`, and `getLayoutConfig`.
- `pretty-notes/js/layout-model.js` — pure parsing, serialization, section mapping, header rules, and Laya matching. No DOM imports.
- `pretty-notes/js/layout-scaffold.js` — scaffold generator for new layout notes and the AI layout prompt instruction.
- `pretty-notes/js/layout-apply.js` — applying, switching, and clearing layouts: scaffold creation, `hasUsableWebGpuAdapter()` gating before Laya loading, `try/finally` busy-state cleanup, matching fallback, saving, and status messages.
- `pretty-notes/js/layout-view.js` — desktop grid renderer, inline section editor, drag targets, and Move menu.
- `pretty-notes/js/layout-controller.js` — note layout state, edit mode, drag/move handlers, inline section edits, and layout bar sync.
- `pretty-notes/styles/layout-grid.css` — layout bar, grid, boxes, sections, editor, drop target, and move menu styles. Hidden at `<= 820px`.
- `pretty-notes/tests/layout-model.test.ts` — config, parsing, mapping, switching, header, round-trip, scaffold, and prompt tests.

## Six layouts

All six layouts use a 3-column grid and end with a full-width **Other** box.

| ID | Name | Boxes (before Other) |
| --- | --- | --- |
| `science` | Science | Title, Date, Methods, Key Terms, Equations, Main Notes, Summary |
| `math-lecture` | Math Lecture | Header, Definitions, Properties, Examples, Notes, Homework |
| `language` | Language | Header, Vocabulary, Grammar, Examples, Notes |
| `history` | History | Header, Timeline, Key Figures, Causes, Effects, Summary |
| `project-brief` | Project Brief | Header, Goal, Decisions, Tasks, Notes |
| `daily-log` | Daily Log / Meeting | Title, Date, Attendees, Agenda, Notes, Action Items |

### JSON config schema

Each file has `id`, `name`, `description`, `columns` (always `3`), and `boxes`. Each box has:

- `id` — stable box ID.
- `name` — label shown in the grid and used by Laya and the AI prompt.
- `col`, `row` — 1-based grid position.
- `colSpan`, `rowSpan` — grid spans; all boxes stay inside 3 columns.
- `match` — rules:
  - `headerLabels` — header labels that fill this box (`title`, `topic`, `date`, `course`).
  - `headings` — heading aliases, matched case-insensitively after punctuation and Markdown cleanup.
  - `firstH1` — the first H1 heading fills this box when no heading alias matches.
  - `fallback: true` — the catch-all **Other** box.

The box `name` also acts as a heading alias. The test suite validates six files, 3-column bounds, unique IDs, no overlapping cells, match rules, and one final **Other** box.

## Note data

Notes stay in `pn_notes` under the same schema. Layout fields are optional:

- `layout` — layout ID, or missing/`"plain"` for Plain. Old notes need no migration.
- `layoutAssignments` — map of section key to box ID. Saves drag/move choices and Laya switching results.
- `layoutHeaderLabels` — map of top-line section key to `title`, `date`, `course`, `topic`, or `other`.

Unknown saved layout IDs fall back safely to Plain. Duplicating a note copies all three fields. Clearing the last note resets them. Undo Delete restores them.

## Parsing and header rules

`layout-model.js` is pure and testable with `tsx --test`.

- Top lines are the leading non-empty lines before the first heading or blank line, and outside code fences. Each top line becomes a `topline` section with its whole raw line intact.
- Rules detect `Title:`, `Topic:`, `Date:`, and `Course:` lines, including bold forms such as `**Date:** ...`.
- Unlabeled top lines can be classified by Laya. Laya receives the whole line and picks `Title`, `Date`, `Course`, `Topic`, or `Other`. It never extracts the value text. `classifyHeaderLinesWithLaya` returns the label map.
- Headings outside fenced code blocks start `heading` sections. Any remaining prose between top lines and the first heading becomes a `preamble` content section.
- Section keys are deterministic: `top:N`, `preamble:0`, or `heading:<slug>:<occurrence>`.
- `serializeLayoutDocument` rebuilds the original Markdown byte-for-byte. `replaceSectionText` replaces only one section's raw slice and keeps all gaps, other sections, tables, code fences, and trailing newlines intact. `appendSectionToMarkdown` adds a new section at the end without touching existing text.

## Mapping, switching, and Plain round-trip

`mapSectionsToBoxes(doc, layout, { assignments, headerLabels })` maps every section:

1. A saved assignment override goes to that box.
2. A labeled top line matches the box with the matching `headerLabels`.
3. A heading matches a box name or `headings` alias, then the `firstH1` rule.
4. Everything else goes to the **Other** box.

Each section appears in exactly one box. `unmatchedSectionKeys` lists sections in Other.

`matchSectionsWithLaya(doc, layout, classifier)` runs when a note switches layout or gets a layout:

- Top lines use rules first; unresolved lines use Laya with the five header labels.
- Other sections send the heading plus first lines to Laya with the new layout's box names plus Other. The selected label maps back to that box; Other or unknown labels go to Other.
- If WebGPU or the classifier is not available, or a call fails, matching falls back to the same rule-based mapping.
- Switching layouts never rewrites the Markdown body. All sections stay in the document and in the boxes, so switching to a layout and back to Plain keeps the exact text. Empty notes get a generated scaffold (`createLayoutScaffold`) with header lines and one heading per content box.

## Desktop UI

- `#layoutBar` sits at the top of `#noteCanvas` above the editor. It holds a layout select with Plain plus the six layouts, the `#layoutEditBtn` **Edit** button, and `#layoutStatus`.
- `#layoutGrid` replaces `#noteDocument` while a layout is active. `layout-controller.js` hides the plain editor and renders boxes using `grid-column` and `grid-row` spans from the config. Cards stretch to equal height per row with bottom-aligned actions.
- Box sections show rendered Markdown. A section heading that matches the box name is hidden in preview to avoid repeating the box label; the raw text still includes it. Task list checkboxes tag their parent `<li>` with `.task-list-item` (and `.is-checked` when checked) so they render without bullet dots and strike through completed items.
- Each section has a borderless **Edit** action (no nested box inside the card). Editing opens a Markdown textarea for that section. Input saves the note body through `replaceSectionText`; **Done** or `Ctrl+Enter` closes it, **Esc** or **Cancel** restores the body from before the edit. New headings keep their box assignment when the start offset is unchanged.
- Empty boxes show a borderless **Add section** action, which appends `## <Box Name>` and opens its editor.
- **Edit** toggles layout edit mode. In edit mode sections are draggable to another box, show a drag grip, and show **Move** with an accessible menu of other box names. Drag/drop and Move update `layoutAssignments` and save. Drag is disabled outside edit mode.
- Choosing **Plain** clears layout fields and returns to `liveEditor`. The Markdown body is unchanged.

### Templates dialog and AI Template

- The Templates dialog lists the six layouts first with **New note** and **Apply to note**. New note creates a layout note with a scaffold; Apply sets the layout on the active note using the same matching flow.
- Existing plain templates remain available. Filling a note from an old template resets it to Plain.
- `PROMPTS.template(tpl, layout)` calls `buildLayoutPromptInstruction(layout)`. When the note has a layout, the system prompt names every box and asks the AI to use those box names as section headings, with leftover text under Other. `runAction("template", ...)` passes the active note's layout config.

## Mobile behavior

Layouts are desktop only in v1. At `<= 820px`, `layout-grid.css` hides `#layoutBar` and `#layoutGrid`. The mobile editor still shows the normal plain Markdown editor for layout notes. `syncActiveNote` sends a short toast when a layout note opens on mobile: `"Layout is desktop only"`. No boxed mobile editor is built. A layout can still be set from the Templates dialog on mobile; it appears as plain Markdown there.

## Tests

`pretty-notes/tests/layout-model.test.ts` covers:

- Six layout configs, 3-column bounds, non-overlap, match rules, and final Other box.
- Top header lines, preamble, heading parsing, fenced heading safety, and exact serialization.
- Section replacement, section append, and header rule detection (including bold labels).
- Laya header labeling with whole-line input.
- Rule mapping, H1 title mapping, stored overrides, and unmatched sections in Other.
- Layout switching with a fake Laya classifier, new box names, and Other fallback.
- Deterministic fallback without Laya and exact Markdown preserved through layout switches and Plain round-trip.
- Scaffold coverage for every layout and AI prompt box names.
