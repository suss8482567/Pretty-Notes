Last updated: 2026-12-29

# Pretty notes

Pretty notes is a calm, local-first Markdown notes app for your browser. Write rough notes, make them easy to read, add tables and diagrams, and keep your work on your own device.

The app also has a small workspace home page at `/`. From there you can open Pretty notes and set shared preferences once for every app in the workspace.

## What you can do

- **Write in clean Markdown.** Use a block editor on desktop or a continuous rich-text editor on mobile.
- **Make rough notes pretty.** The **Pretty** action adds headings, lists, and tables, and keeps every original word. Review every word change before you accept it.
- **Polish, proofread, summarize, and extend.** AI tools help you edit, shorten, or expand a note.
- **Add tables and diagrams.** Insert editable tables and Mermaid pie charts, mindmaps, flowcharts, and timelines.
- **Use templates and sample notes.** Start with a built-in template, save your own, or load a sample note to test the editor.
- **Make it yours.** Pick light or dark mode, Paper, Slate, or Contrast colors, fonts, text size, reading width, and motion settings.
- **Work on phone and desktop.** The mobile layout has touch gestures, a notes screen, a formatting dock, and a stacked notification deck.

Your notes, templates, provider keys, and settings stay in your browser's `localStorage`. Pretty notes has no account system and no server database.

## Run locally

You need Node.js and npm.

```bash
npm install
npm run dev
```

Then open http://localhost:3000 to see the workspace, http://localhost:3000/pretty-notes/ for the vanilla notes app, or http://localhost:3000/pretty-notes-react/ for the React rewrite.

Other scripts:

```bash
npm run build    # Build the static site into dist/
npm run preview  # Preview the built site
npm run lint     # Type-check the project
```

## Set up AI

Open **Global Settings** in the workspace. You can pick one default AI backend for all workspace apps.

**Local models in the browser.** These use WebGPU and download on first use. The **Auto** option picks a model for the note with a small local router. You can also choose a fixed model: Qwen3.5 2B, Qwen3.5 0.8B, or LFM3 1.7B. You need a browser with WebGPU support.

**Your own OpenAI-compatible provider.** Pretty notes includes fields for Groq, OpenRouter, Ollama, and llama.cpp. Enter a base URL, model ID, and API key where needed. Keys stay in your browser storage. For Ollama, start it with `OLLAMA_ORIGINS="*"` so the browser can call it. For llama.cpp, allow CORS in your server setup.

If no local model is available, connect an external provider in Global Settings.

## Project layout

- `index.html`, `root/` — workspace apps page and Global Settings.
- `pretty-notes/` — the notes app: editor logic, styles, and tests.
- `pretty-notes-react/` — standalone React 19, TypeScript, and Tailwind v4 rewrite (core, state stores, desktop shell, phone shell, integrated Settings with JSON backup/restore, subject layouts, templates dialog, visual table and Mermaid builders, AI action bar, streaming diff review, result panel, and selection menu).
- `shared/` — shared AI runtime, storage, theme, notifications, icons, and styles.
- `docs/` — detailed notes on how features work (written for agents and maintainers).
- `AGENTS.md` — short guide for agents. `CHANGELOG.md` — dated list of notable changes.

The vanilla app uses JavaScript, CSS, and HTML on Vite with CDN modules for Markdown, sanitizing, and Mermaid. The side-by-side React rewrite bundles `marked`, `dompurify`, and `mermaid` while keeping `@huggingface/transformers` dynamically loaded.
