Last updated: 2026-12-29

# AGENTS.md

## Project Overview

**Pretty notes** is a local-first Markdown notes workspace and multi-app launcher built with vanilla HTML, CSS, and ES modules on top of Vite. It combines an editorial writing surface with in-browser WebGPU AI models, external OpenAI-compatible AI providers, word-fidelity LCS diff review, interactive Markdown tables, live Mermaid diagrams, and customizable reading typography.

All notes, templates, provider configurations, appearance preferences, and notification logs persist locally in the browser's `localStorage`. No backend or database is required.

---

## Tech Stack

- **Frontend Runtime**: Vanilla JavaScript ES modules (`"type": "module"`), semantic HTML5 (`<dialog>`, Popover API), and modular CSS (`shared/styles/` plus app-specific stylesheets).
- **Build & Dev Server**: Vite (`vite.config.ts`) configured as a multi-page build (`index.html`, `pretty-notes/index.html`, and `pretty-notes-react/index.html`) running on port `3000`.
- **Type Checking & Tests**: TypeScript (`tsconfig.json` with `allowJs: true`, `noEmit: true` covering `pretty-notes/` and `vite.config.ts`) and Node's built-in test runner via `tsx --test`.
- **Browser Libraries (loaded via ESM CDN)**:
  - `@huggingface/transformers` for client-side WebGPU inference and Laya Multilingual decision routing (`onnx-community/laya-multilingual-ONNX`).
  - `marked` for Markdown parsing and tokenization.
  - `DOMPurify` for sanitizing rendered HTML and Mermaid SVG output.
  - `mermaid` for rendering flowcharts, mindmaps, timelines, and charts directly inside notes.

---

## Repository Structure

```text
.
├── index.html                  # Workspace Launcher & Global Settings entry point
├── package.json                # Dev, build, preview, clean, and lint scripts
├── tsconfig.json               # Type-checking configuration (allowJs + test files)
├── vite.config.ts              # Multi-entry Vite build + static asset copy plugin
├── metadata.json               # App name, description, and capabilities metadata
├── README.md                   # Human-facing project guide
├── CHANGELOG.md                # Dated list of notable changes
├── docs/                       # Detailed feature docs for agents
│   ├── ai/ai-features-001.md
│   ├── editor/editor-and-diff-review-001.md
│   ├── ui/motion-and-transitions-001.md
│   ├── ui/design-and-components-001.md
│   ├── templates/layouts-001.md
│   ├── data/storage-and-settings-001.md
│   └── react/pretty-notes-react-001.md
├── .agents/skills/             # Installed frontend skills
├── root/                       # Workspace Hub & Global Settings UI
│   ├── launcher.js             # Hub tabs, app cards, global settings forms
│   ├── react-launcher-card.js  # Standalone Pretty notes React launcher card (zero shared/vanilla imports)
│   └── launcher.css            # Launcher grid and settings styles
├── shared/                     # Shared foundation imported by root and workspace apps
│   ├── js/                     # AI runtime + constants + Laya router, app registry,
│   │                           # storage + inspector + UI, theme + preferences,
│   │                           # notifications + toast deck, providers UI, icons, HTML
│   ├── styles/                 # tokens.css (palettes, type, spacing) + components.css
│   └── tests/                  # Unit tests for shared settings, Laya router, toast deck
└── pretty-notes/               # Pretty notes application (/pretty-notes/)
    ├── index.html              # Notes workspace shell (desktop + mobile markup)
    ├── js/                     # Editor modules, AI + diff repair, storage, motion,
    │                           # slash commands, Mermaid builder, mobile gestures, preview,
    │                           # subject layout model, view, and controller
    ├── layouts/                # Six subject layout JSON configs (desktop only)
    ├── styles/                 # layout.css + components.css + layout-grid.css + mobile-islands.css
    └── tests/                  # Unit tests for pure editor, layout, and UI helpers
└── pretty-notes-react/         # Standalone React 19 + TS + Tailwind v4 rewrite (core + stores + desktop & phone shells + AI UX)
    ├── tsconfig.json           # Strict TS config for the React rewrite
    ├── src/core/               # Isolated TS core (reuses pn_* keys, zero vanilla imports)
    ├── src/state/              # Typed React Context stores (notes, appearance, notifications, ai)
    ├── src/components/         # Desktop shell, phone shell (<= 820px floating islands, rich editor, bottom sheets, notes screen), integrated Settings panel, block editor, desktop subject layout grid & bar, shared table & Mermaid visual builders (+ phone cards), templates dialog, toolbar, slash menu, AI bar, diff review, result panel, selection menu, toasts
    └── tests/                  # Unit tests for React core, state helpers, layouts/suggest, executeAiAction, templates, settings/backup, and phone shell
```

---

## Core Architecture & Features

Read the matching doc before changing a feature. Keep detailed facts in `docs/`, not here.

- **Workspace launcher & Global Settings (`/`)**: app cards, live config strip, AI/provider settings, appearance, notifications, and storage tools. See [docs/data/storage-and-settings-001.md](docs/data/storage-and-settings-001.md).
- **Pretty notes editor (`/pretty-notes/`)**: desktop block editor, mobile rich-text editor, tables, Mermaid cards, slash commands, templates, and samples. See [docs/editor/editor-and-diff-review-001.md](docs/editor/editor-and-diff-review-001.md).
- **Subject layouts (desktop only)**: six 3-column note layouts from JSON configs, header rules with Laya backup, Laya section matching on layout switch, drag/Move box changes, inline section editing, and Plain fallback. See [docs/templates/layouts-001.md](docs/templates/layouts-001.md).
- **AI pipeline & diff review**: local WebGPU models, external OpenAI-compatible providers, Laya auto routing, prompts, and LCS word-fidelity review. See [docs/ai/ai-features-001.md](docs/ai/ai-features-001.md).
- **Motion & transitions**: View Transitions, CSS `@starting-style`, WAAPI height/row/checkbox animations, swipe settles, and reduced motion. See [docs/ui/motion-and-transitions-001.md](docs/ui/motion-and-transitions-001.md).
- **Design & components**: palettes, typography, icons, flattened chrome, mobile action island and formatting dock, shared controls, and dialogs. See [docs/ui/design-and-components-001.md](docs/ui/design-and-components-001.md).
- **Storage & settings**: `localStorage` keys, note persistence, appearance sync, notification prefs, and storage inspector. See [docs/data/storage-and-settings-001.md](docs/data/storage-and-settings-001.md).
- **Pretty notes React**: isolated React 19 + TS + Tailwind v4 rewrite side by side with the untouched vanilla app; core, typed stores, desktop shell (`> 820px`), phone shell (`<= 820px`), integrated Settings panel (with JSON backup/restore), desktop subject layout grid, AI bar, diff review, visual builders, templates dialog, workspace launcher card (`/`), and final polish pass are complete. See [docs/react/pretty-notes-react-001.md](docs/react/pretty-notes-react-001.md).

---

## Modularity & Anti-Monolith Rules

Keep files small, focused, and easy to migrate to React without rewriting business logic:

- **File size limits**:
  - Target **under 350 lines** per JS/TS/TSX module, React component, or hook. Treat **500 lines** as a hard ceiling. Split by feature or responsibility before crossing it.
  - Keep **CSS modules/files under ~400 lines**, split by feature or surface (for example `table-editor.css`, `mermaid-builder.css`, `toast-deck.css`, `mobile-dock.css`) instead of appending to giant stylesheets.
- **No growing existing monoliths**: Do not add new features inline into oversized files (`mobile-editor.js`, `app.js`, `live-editor.js`, `mobile-gestures.js`, `shared/js/notifications.js`, `pretty-notes/styles/components.css`, `pretty-notes/styles/layout.css`, `shared/styles/components.css`). Extract new logic or UI into a dedicated module and import it.
- **One concern per module**: Separate **pure logic/data** (parsers, math, formatters, validation, state reducers with no DOM imports, unit-testable with `tsx --test`), **state/storage orchestration**, and **UI rendering/DOM wiring**.
- **React-ready boundaries**: Write new UI helpers as self-contained modules with explicit inputs and callbacks. Avoid hidden module-level mutable state and cross-file DOM queries. Keep `localStorage` keys and schemas stable across refactors.
- **Incremental splitting**: When modifying an existing monolith substantially, opportunistically extract the touched feature into its own focused module instead of layering more code into the monolith.

---

## Working Rules

- **Plans**: Put dates in implementation plans. Delete the plan file after it is fully implemented.
- **Ask when unclear**: Stop before starting work when the goal is unclear, context is missing, docs conflict, or a doc needs refining.
- **Stop if blocked by process**: If a task is too much hassle or is not documented enough, stop and ask before starting. If a doc is not perfect, stop and ask to refine it.
- **Small extras**: Small polish, small fixes, and small extra features you think are needed are welcome. Ask first for bigger extras. Exception: when working from a plan file, stick strictly to the plan.
- **Use frontend skills**: Before writing or editing frontend code, use the skills in `.agents/skills/` often. Read and apply the relevant skills before writing code, even on small tasks. They are already installed. Do not run the install commands.
- **No nested boxes**: A box must not have nested boxes inside it. For example, a dropdown with options inside boxes, or an icon in a separate box, is a no-go. Put text only, with the icon next to it, separated by whitespace.
- **Changelog**: Notable changes go in `CHANGELOG.md`.

### Docs and meta files

- Every file in this layout (`AGENTS.md`, `README.md`, every `docs/**` file) starts with `Last updated: YYYY-MM-DD`. Update that date to today whenever you edit the file. In `CHANGELOG.md`, dates live on the entries instead.
- When a code change alters behavior, update the matching doc file and add a `CHANGELOG.md` line in the same task. Do not leave stale docs.
- Write detailed facts in `docs/`. Keep `AGENTS.md` short and pointer-based. Do not duplicate the same detail in both.
- `README.md` stays human-facing. Do not put agent instructions in it.
- `CHANGELOG.md` is short lines only: what changed and why it matters. No long prose. Newest entries go first.
- Only bump a doc's `-001` suffix on major rewrites. Small edits keep the suffix and only update its date.
- If a doc contradicts the code, fix the doc. If the intent is unclear, ask Suss.

---

## Common Commands

- **Start development server (port 3000)**: `npm run dev`
- **Production build**: `npm run build`
- **Type-check**: `npm run lint` (`tsc --noEmit`) and `npx tsc -p pretty-notes-react/tsconfig.json --noEmit`
- **Run unit tests**:
  ```bash
  npx tsx --test pretty-notes-react/tests/*.test.ts pretty-notes/tests/*.test.ts shared/tests/*.test.ts
  ```
