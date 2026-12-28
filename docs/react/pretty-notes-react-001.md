Last updated: 2026-12-28

# Pretty notes React (Scaffold & Shared Core)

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
- `storage/` — `keys.ts`, `preferences.ts`, `adapter.ts` (includes `createDebouncedSaver` with `flush()`), `notes.ts`, `inspector.ts`.
- `ai/` — `constants.ts`, `laya-config.ts`, `laya-router.ts`, `ollama-config.ts`, `streaming.ts`, `webgpu-report.ts`, `webgpu-diagnostics.ts`, `webgpu-capture.ts`, `openai-compat.ts`, `routing.ts`, `runtime.ts`.
- `diff/` — `repair.ts` (`Uint32Array` LCS alignment), `summary.ts`, `selection-range.ts`.
- `editor/` — `table-editing.ts`, `list-editing.ts`, `markdown-blocks.ts`, `rich-html.ts`, `rich-document.ts`, `slash-registry.ts`, `slash-commands.ts`, `mermaid-pie-mindmap.ts`, `mermaid-flowchart.ts`, `mermaid-builder.ts`, `mermaid-theme.ts`, `preview.ts` (bundled `marked`/`dompurify`/`mermaid` + LRU SVG cache).
- `layouts/` — `config.ts`, `model.ts`, `scaffold.ts` plus isolated layout JSON files.
- `motion/` — `gesture-math.ts`, `island-motion-math.ts`.
- `index.ts` — barrel export.

## Core Improvements Over Vanilla

- **Typed `Uint32Array` LCS alignment** (`diff/repair.ts`) for lower memory overhead on large notes.
- **Canonical `escapeHtml` and bounded `createLruCache`** (`data/html.ts`), reused for Mermaid SVG caching in `editor/preview.ts`.
- **Debounced storage saver with explicit `flush()`** (`storage/adapter.ts`).
- **Modular AI runtime** split across `runtime.ts` (classifier, WebGPU model loader, routing, runner selection), `webgpu-capture.ts` (`shader-f16` cache, retry helper, diagnostics capture), and `openai-compat.ts` (abort helpers and OpenAI-compatible client with 3-iteration retry loop).

## Styling Scaffold

`pretty-notes-react/src/index.css` sets up Tailwind CSS v4 with `@custom-variant dark`, `@theme` token mappings, Paper/Slate/Contrast palettes, and flat frosted-glass utilities (no nested boxes, no harsh sheen gradients).

## Unit Tests

Five test suites live in `pretty-notes-react/tests/` and run with Node's built-in test runner via `tsx --test`:

- `storage-and-prefs.test.ts`
- `ai-core.test.ts`
- `diff-and-selection.test.ts`
- `editor-and-mermaid.test.ts`
- `layouts-and-motion.test.ts`

## Remaining Work (Next Milestones)

- Typed React Context stores for appearance, notifications/toasts, settings/AI backends, and notes/templates.
- Desktop and mobile UI shells and editors (block editor, continuous rich editor, formatting toolbars, slash menu).
- Shared Table Editor, Mermaid visual builders, Subject Layout Grid, Diff Review viewer, Selection Toolbox, dialogs, bottom sheets, mobile islands, motion wiring, and integrated Settings view.
- Minimal **Pretty notes React** launcher card in `root/`.
- Real-browser verification and cleanup of the dated implementation plan file once the rewrite is complete.
