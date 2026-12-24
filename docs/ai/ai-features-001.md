Last updated: 2026-12-24

# AI features

This doc explains how Pretty notes loads models, routes requests, calls external providers, runs AI actions, and builds the diff review.

## Files

- `shared/js/ai-constants.js` — CDN URLs, local model IDs, backend choices, Laya router constants, default external providers.
- `shared/js/laya-config.js` — Laya customization defaults, normalizer, display label, and device/dtype load candidates.
- `shared/js/laya-settings-ui.js` — Global Settings panel for customizing the Laya model, device, precision, sample length, and routing targets.
- `shared/js/ollama-config.js` — pure Ollama URL normalization, `reasoning_effort` retry check, embedding-aware model picker, setup commands, and diagnostics.
- `shared/js/ollama-guide-ui.js` — collapsible OS-specific Ollama CORS setup guide with copy button inside the Ollama provider card.
- `shared/js/ai-runtime.js` — model loading, abort handling, auto routing, external API calls (with SSE streaming), local `TextStreamer` streaming, runner selection, error and label formatting, silent WebGPU diagnostic capture.
- `shared/js/ai-streaming.js` — pure SSE frame parsing, incremental `<think>...</think>` filter, non-stream fallback check, and abort-safe stream reader.
- `shared/js/webgpu-diagnostics.js` — pure WebGPU error detection (including shader/pipeline errors), WGSL `shader-f16` compile probe (`probeShaderF16`), non-throwing capability probe, failure record builder, and report formatter.
- `shared/js/webgpu-debug-ui.js` — collapsed on-demand WebGPU diagnostics disclosure mounted in Global Settings (`#sec-backend`).
- `shared/styles/webgpu-debug.css` — flat hairline styles for the WebGPU diagnostics panel and collapsed Activity Log `Details` disclosure.
- `shared/js/laya-router.js` — Laya Multilingual encoder, batch collator, softmax scoring, and runner.
- `pretty-notes/js/ai-runtime.js` — re-exports the shared AI runtime for the notes app.
- `pretty-notes/js/constants.js` — `PROMPTS` system prompts for every AI mode.
- `pretty-notes/js/diff-repair.js` — word alignment, repair rules, final text building, and chunking.
- `pretty-notes/js/diff-summary.js` — pure plain-language edit description builder (never mentions capitalisation changes).
- `pretty-notes/js/diff-view.js` — cleaner diff review renderer and live streaming preview helpers for `#review` and `#aiPanel`.
- `pretty-notes/styles/diff-review.css` — flat, zero-nested-box diff review and streaming preview styles.
- `pretty-notes/js/app.js` — `runAction`, `show`, `mode`, streaming preview wiring, accept/discard/undo, auto cleanup, mobile task state.
- `pretty-notes/js/selection-range.js` — pure selection-to-Markdown range matching, line-prefix expansion, and splicing helpers.
- `pretty-notes/js/selection-geometry.js` — DOM selection bounding-rect and context extraction helpers.
- `pretty-notes/js/selection-clipboard.js` — Clipboard API and fallback helpers for copy, cut, paste, and select all inside textareas, rich editors, and read-only blocks.
- `pretty-notes/js/selection-toolbox-ui.js` — renders and positions the desktop vertical context menu and mobile horizontal pill toolbox (`#selectionToolbox`).
- `pretty-notes/js/selection-pretty.js` — tracks active selections across desktop block editor, layout grid, and mobile rich editor, handles desktop right-click vs. mobile auto-open, suppresses native callouts with a bypass toggle, and syncs dock/sheet labels.
- `pretty-notes/styles/selection-pretty.css` — flat frosted glass context menu, mobile pill bar, `.suppress-native-callout`, and mobile sheet selection cue styles.
- `pretty-notes/js/dialogs.js` — template matching with the Laya classifier.
- `shared/js/providers-ui.js` — provider cards, backend select, model fetching.
- `pretty-notes/js/preview.js` — renders AI output Markdown in the result panel.

## Backends and local models

`shared/js/ai-constants.js` defines the browser libraries and model catalog:

- `TF` loads `@huggingface/transformers@4.3.2` from jsDelivr.
- `MARKED_CDN`, `PURIFY_CDN`, `MERMAID_CDN` point to the preview libraries.
- `WEBGPU_MODELS` has three local generation models:
  - `qwen2b`: `onnx-community/Qwen3.5-2B-ONNX-OPT`, label `Qwen3.5 2B`.
  - `qwen08b`: `onnx-community/Qwen3.5-0.8B-ONNX-OPT`, label `Qwen3.5 0.8B`.
  - `lfm3`: `daveycodez/LFM3-1.7B-Web-ONNX`, label `LFM3 1.7B`.
- `WEBGPU_BACKEND_OPTIONS` lists `auto`, `qwen2b`, `qwen08b`, and `lfm3` for the backend select.
- `CLASSIFIER_ID` is `onnx-community/laya-multilingual-ONNX`; `CLASSIFIER_LABEL` is `Laya Multilingual Router`.
- `LFM3_SUPPORTED_LANGUAGES` lists 16 language names plus `LFM3_OTHER_LANGUAGE_OPTION`.

`DEFAULT_PROVIDERS` defines four OpenAI-compatible providers:

| Key | Name | Base URL | Default model | Notes |
| --- | --- | --- | --- | --- |
| `groq` | Groq (Cloud) | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` | Needs API key |
| `openrouter` | OpenRouter (Cloud) | `https://openrouter.ai/api/v1` | `meta-llama/llama-3.3-70b-instruct` | Needs API key; sends referer and title headers |
| `ollama` | Ollama (Local) | `http://localhost:11434/v1` | `qwen3:4b` | Optional key; sets `reasoning_effort: "none"` |
| `llamacpp` | llama.cpp (Local) | `http://localhost:8080/v1` | `default` | Optional key |

The backend value stored in `pn_backend` is either `auto`, a local model key (`qwen2b`, `qwen08b`, `lfm3`), or `ext:<providerKey>` (for example `ext:groq`).

## Request flow

`runAction(action, extraParam)` in `pretty-notes/js/app.js` starts every AI task:

1. Commit the active editor and read the note Markdown.
2. Stop an empty note with a warning toast.
3. Create a new `AbortController` and a request ID. Older requests become stale.
4. Set `activeAiTask` with note title, note ID, model label, stage, and percent. This drives the mobile task pill and popover.
5. Call `resolveRunner({ selectedBackend, providers, text, signal, onStatus, appTitle: "Pretty notes" })`.
6. Branch between diff-review actions and result-panel actions.
7. Catch errors and show `formatAiError(err)`, with an **Open Settings** action that goes to `../#settings`.

### `resolveRunner`

`resolveRunner` in `shared/js/ai-runtime.js` picks the backend:

- If `selectedBackend` starts with `ext:`, it looks up the provider and returns `{ isExternal: true, label, run }`. `run` calls `callOpenAICompat`.
- For local backends it validates the key, falls back to `auto` for unknown values, and calls `getWebGPUInfo()` first. This fails fast with a WebGPU message before loading the Laya classifier on browsers without WebGPU.
- For `auto`, it calls `routeModel(text, signal, onStatus)` and uses the returned model key.
- It calls `loadGen(key, signal, onStatus)` and returns `{ isExternal: false, label, run }`.
- If a local model is already loaded, `activeGen` is reused. Switching to another local model disposes the old one first.

`getWebGPUInfo` verifies `shader-f16` by compiling a tiny `enable f16;` WGSL compute shader via `probeShaderF16` (cached for the browser session, also used by `loadClassifier` and Settings **Run Check**). If the adapter advertises `shader-f16` but shader compilation fails or triggers a validation error, `hasF16` is reported as `false`.

`loadGen` loads the Transformers library, picks `["q4f16", "q4"]` when `hasF16` is `true` or `["q4"]` when `hasF16` is `false` (never falling back into `q4f16`), and loads Qwen models with `Qwen3_5ForCausalLM` and other models with a `text-generation` pipeline. Both disable thinking output and strip `<think>...</think>` blocks. If a `q4f16` model fails during inference with a WebGPU shader/pipeline error, it marks the session f16 cache false, disposes the broken instance, reloads once with `["q4"]`, and retries inference once (recording both attempts in the diagnostics snapshot if the retry also fails). `createInterruptibleStoppingCriteria` lets **Cancel** stop generation. When a model is ready, `recordDownloadedModel` updates `pn_downloaded_models`.

`loadClassifier` reads `pn_laya_config` (`modelId`, `device`, `dtype`) via `loadLayaConfigState()`. By default it uses `onnx-community/laya-multilingual-ONNX` and prefers WebGPU `fp16` when the `probeShaderF16` check succeeds, then WebGPU `fp32`, then WASM `fp32`. When `hasF16` is `false` (or `forceNonF16` is set), it uses `fp32` instead of `fp16`. In `routeModel`, if `fp16` fails during inference with a WebGPU shader/pipeline error, it marks the session f16 cache false, reloads once with `fp32`, and retries once (recording both attempts on failure). Changing the Laya config signature disposes the cached instance and reloads on the next call. It records the download with `recordDownloadedModel`.

### Abort handling

`checkAborted(signal)` throws a `DOMException` named `AbortError` when the signal is aborted. `raceWithAbort(promise, signal, onAbort)` rejects as soon as the signal aborts. `runAction` compares `reqId` with `activeRequestId` before every state change, so stale results do not touch the note or the UI.

### Auto routing with Laya

`buildAutoRoutingQuestions()` returns three questions:

1. A choice question for the note language from `LFM3_SUPPORTED_LANGUAGES` plus `Other`.
2. A `noul` (yes/no) question: is the document tricky?
3. A choice question for the note kind: code/tabular, multi-paragraph prose, or brief list/memo.

`pickAutoModel` uses the targets saved in `pn_laya_config` (defaults shown):

- `qwen08b` (`simpleModel`) for simple notes.
- `qwen2b` (`complexModel`) for tricky code, tables, or structured text.
- `lfm3` (`proseModel`) for tricky prose when the language is supported by LFM3.
- `qwen2b` (`complexModel`) for tricky prose in other languages.

`routeModel` samples up to `sampleChars` characters (default 1800, configurable 400–4000), calls `clf.decide(sample, questions)`, updates status (`Auto detected <language> -> selected <model>`), and returns the model key.

`shared/js/laya-router.js` contains the encoder, batch collator, temperature buckets, `softmax`, `resolveOptionTexts`, and `deriveQuestionInstruction`. `createLayaRunner` exposes `decide` and a single-prompt `clf(text, labels, opts)` helper used for template matching and auto cleanup.

### External API calls

`callOpenAICompat(p, system, user, maxTokens, signal, appTitle, onToken)` normalizes provider base URLs (for Ollama, bare `http://localhost:11434`, `localhost:11434`, trailing slashes, and `/chat/completions` or `/api/chat` suffixes normalize to `.../v1`) and posts to `<baseUrl>/chat/completions` with:

- `Content-Type: application/json`
- `Authorization: Bearer <apiKey>` when a key exists
- OpenRouter `HTTP-Referer` and `X-Title` headers when the base URL includes `openrouter.ai`
- `model`, `messages`, `temperature: 0.1`, `max_tokens`, and `stream: true` when `onToken` is provided
- `reasoning_effort: "none"` for Ollama; if Ollama returns HTTP 400/422 complaining about `reasoning_effort`, thinking, or unknown fields, it automatically retries once without `reasoning_effort`

When the response is `text/event-stream`, `readOpenAiSseStream` (`shared/js/ai-streaming.js`) parses SSE frames incrementally, strips `<think>...</think>` blocks without flashing partial tags, calls `onToken(delta, accumulated)`, and cancels the stream reader on abort. If a provider returns HTTP 400/422 complaining about `stream`, it retries once with `stream: false`; non-SSE JSON responses are handled seamlessly. Local WebGPU models stream via `@huggingface/transformers` `TextStreamer` (`skip_prompt: true`, `skip_special_tokens: true`) filtered through `createThinkFilter()`, falling back silently to normal non-streaming output if `TextStreamer` is unavailable. It throws clear errors for a missing key, missing model, non-OK HTTP status (with up to 140 characters of response text), API `error`, aborted requests, and actionable Ollama CORS/403/404/HTTPS-to-localhost failures.

### Errors and labels

`formatAiError(err)` maps raw errors to calm messages for:

- Actionable Ollama connection/CORS/403/404 messages (passed through directly).
- Missing WebGPU or GPU adapter.
- HTTP 429 and rate limits.
- Network failures and offline state.
- Missing or invalid API keys.
- Raw URLs, which are hidden behind a generic provider message.

`getBackendDisplayLabel(selectedBackend, providers)` returns `Auto (WebGPU Router)`, `<Model> (WebGPU)`, `<Provider>: <model>`, or the auto label as fallback.

When WebGPU checks or model loads fail, `ai-runtime.js` silently probes the environment, saves the structured snapshot to `pn_webgpu_last_error`, attaches `err.webgpuReport` (forwarded via `details` to the Activity Log only, never shown on toast popups), and logs a collapsed `[WebGPU]` group to the browser console. Normal toast copy stays unchanged; developers can expand **WebGPU diagnostics** in Global Settings → Default AI Backend (on-demand, never auto-run) or **Details** on the error entry in Notifications → Activity Log.

## AI modes and prompts

`pretty-notes/js/constants.js` defines `PROMPTS`:

- `pretty` — structure into Markdown and copy every word exactly.
- `polish`, `polishGeneral`, `polishProfessional`, `polishSimple`, `polishFriendly` — copy edits with different tones.
- `proofread` — fix spelling, punctuation, and clear grammar while keeping voice.
- `extend` — add detail and examples.
- `summary` — short overview, key points, and action items.
- `suggest` — 3 to 5 practical suggestions.
- `diagram` — output only one `mermaid` code block.
- `template(tpl, layout)` — reorganize the note into a template; when the note has a subject layout, `buildLayoutPromptInstruction` adds the layout's box names and asks the AI to use them as section headings.
- `custom(instruction)` — follow the user's instruction.

`DIFF_REVIEW_ACTIONS` sends these actions to the diff review panel: `pretty`, `polish`, `proofread`, all `polish*` variants, and `template`. Other actions (`summary`, `suggest`, `extend`, `diagram`, `custom`) show output in `#aiPanel`.

### Diff-review actions

For diff-review actions, `runAction` sets `reviewMode`:

- `pretty` -> `"pretty"`
- `template` -> `"template"` (passes the active note's layout config to `PROMPTS.template`, so the prompt includes its box names)
- polish/proofread variants -> `"polish"`

It chunks the note with `chunk(text, target, hard)`. External providers use target 4500 and hard 7000; local models use target 1000 and hard 2200. Templates are sent as one run. Each chunk calls `runner.run(sys, chunk, budget)` with a token budget clamped from 768 to 4096 based on chunk size.

Each run stores `{ orig, out, choices, defaultChoice }`. `defaultChoice` is `"orig"` for Pretty and `"model"` for polish/template. When all chunks finish:

- If the note is still active, `show()` opens Diff Review.
- If the user moved to another note, a toast with **Review changes** appears. Its action switches back to the target note and opens Diff Review.

#### Selection toolbox and selection-only AI actions

Selecting text inside the desktop block editor (rendered blocks or an open block/append textarea), a desktop subject layout section, or the mobile rich editor activates selection-only scope for non-template diff-review actions (**Pretty**, **Polish**, **Proofread**, and polish variants):

- **Desktop (right-click context menu)**: Selecting text does not pop up a floating bar automatically. Right-clicking inside `#noteDocument` or `#layoutGrid` opens `#selectionToolbox` as a vertical flat frosted-glass menu (`role="menu"`) with **Pretty**, **Polish**, **Proofread** (scoped to the selection when highlighted), **Copy**, **Cut** (editable only), **Paste** (editable only), **Select all**, and **Browser menu**. Keyboard navigation supports ArrowUp/ArrowDown/Home/End/Escape. Holding `Shift + Right-click` or clicking **Browser menu** (one-shot 12 s bypass) keeps the native browser menu accessible.
- **Mobile / coarse pointer (selection pill bar)**: Selecting text automatically opens `#selectionToolbox` as a scrollable icon-only horizontal flat frosted-glass pill bar (`role="toolbar"`) near the selection with **Pretty**, **Polish**, **Proofread**, **Copy**, **Cut** (editable only), **Paste** (editable only), **Select all**, and **System** (each with `aria-label` and `title`). `.suppress-native-callout` (`-webkit-touch-callout: none`) and `contextmenu` suppression hide the default callout without disabling text selection handles; tapping **System** temporarily re-enables the native Android/browser menu for the next long-press (12 s bypass).
- The desktop dock **Pretty** button and mobile sheet button still sync to **Pretty selection**, and `#aiWritingDlg` shows a flat **Selection only · N words** cue with a **Clear** button.
- Running a scoped action keeps the selection intact before `commitActiveEditor()` runs, resolves the exact raw Markdown slice via `selection-range.js` (exact offsets for textareas; exact substring then normalized word-sequence match with heading/list marker expansion for rendered HTML), and fails safely with a warning toast if the selection cannot be matched instead of rewriting the whole note.
- Only the selected slice is sent to the AI model. Diff Review shows only that slice's diff with a `Selection only (N words)` prefix in `#sum`, and **Accept** splices the result back between the untouched `prefix` and `suffix` via `applySelectionReplacement`. **Undo** restores the full previous note body.
- Clearing the selection, pressing `Escape`, switching notes, entering Diff Review, or starting an AI run hides the toolbox and resets labels back to **Pretty**.

### Result-panel actions

`summary`, `suggest`, `extend`, `diagram`, and `custom` run one call. Local models get at most 6000 characters for notes over 10,000 characters. The token budget is 1400 for diagrams and 1024 for the other actions.

The result goes to `lastAiRaw`. If the target note is still active, the app shows `#aiPanel` and renders Markdown with `renderMarkdownInto`. If the user moved away, a toast with **View result** opens the result for that note later.

`#aiInsert` appends output to the target note. `#aiReplace` replaces the note and offers an **Undo** toast with the previous body. `#aiCopy` copies raw Markdown to the clipboard.

## Diff and repair

`pretty-notes/js/diff-repair.js` is pure logic and is unit-tested in `pretty-notes/tests/diff-repair.test.ts`.

### Word extraction and alignment

- `mask(s)` blanks out code fence language tags, task checkbox markers (`- [x]`), and rich HTML tags (including `<br>`) while preserving string length. This keeps tags, checkbox letters, and fence labels out of word comparisons.
- `stripAccentsQuotes(s)` removes accents and straight or curly quotes.
- `words(s)` returns word tokens with original text, start, end, and a normalized comparison key.
- `countBagMatches(a, b)` counts order-independent multiset word matches for pretty-mode drift checks and accurate `"Every word kept."` summaries.
- `align(a, b)` runs a Longest Common Subsequence (LCS) dynamic program and returns matched index pairs.

### `repair(run, runIdx, keepCase, reviewMode)`

`repair` compares the run's original text (`run.orig`) with the model output (`run.out`). It strips a wrapping Markdown fence (including CRLF/trailing spaces) if the whole output is fenced.

Safety guards (`shouldFallbackToOriginal`):

- Empty original or empty/punctuation-only output (`!A.length || !B.length`) always triggers fallback (or `restructured: true` in `template` mode).
- `template` mode accepts restructures when the word overlap is at least 0.35 on both sides. Otherwise it marks `restructured: true`.
- `polish` mode requires at least 0.35 LCS overlap on both sides.
- `pretty` mode uses bag-of-words overlap instead of strict 0.6 LCS so single-word edits, reordered sections, and Markdown table/list conversions with added headers become normal per-word flags (restored to original by default, preserving table `|` separators when headers are deleted). Short notes/selections (<= 6 words) with all original words intact, single-word additions/removals/changes, and new Markdown tables (`bagRecall >= 0.5 && bagPrecision >= 0.2`) do not fall back. Only truly unusable, empty, or heavily rewritten output (`bagRecall < 0.35` or `bagPrecision < 0.35`) falls back with `fallback: true`.
- Setting `run.useModelDraft = true` on a non-empty fallback chunk overrides fallback (`fallbackOverridden: true`) so the user can explicitly inspect and keep the model draft.

For each gap between matched words, the function creates a flag with:

- `was`, `now`, `type` (`added`, `removed`, or `changed`)
- `choice` (`orig` or `model`) and `flagIdx`
- `origCtx` and `modCtx` context snippets

The choice decides the edit:

- `orig` restores original text or re-inserts removed text.
- `model` keeps the model's edit.

Case handling:

- `keepCase` restores the original casing for matched words that differ only by case, accents, or quotes.
- In `pretty` mode without `keepCase`, `preserveCaseFromModel` restores the original casing style when the model changes only case.

`repair` returns marked parts (`fix`, `mod`, `del`, or plain), flags, case count, fallback state (`fallback`, `fallbackOverridden`, `hasModelDraft`), `runIdx`, and restructure state.

### Final text and chunks

- `buildFinal(parts)` joins parts into final Markdown and cleans whitespace left by deletions.
- `chunk(text, target, hard)` splits on newlines after a blank line past the target or any line past the hard limit. It drops empty chunks.

## Diff Review UI

`show()` in `pretty-notes/js/app.js` delegates rendering to `renderDiffReview` (`pretty-notes/js/diff-view.js`) and `describeEdit` (`pretty-notes/js/diff-summary.js`):

- Runs `repair` for every run, then `buildFinal`.
- Shows the plain-language edit description first in `#sum` (for example `"Added a heading and split the text into a list. Every word kept."`, `"Organized data into a table. Every word kept."`, `"Fixed spelling and punctuation. Voice unchanged."`, or `"Rewrote 3 sentences for clarity. All facts kept."`). Never counts or mentions capitalisation changes, and only emits `"Every word kept."` when every original word is actually present in `finalText` with no kept wording edits or fallback overrides.
- Keeps `#revScope` as a quiet unboxed metadata line when reviewing a selection-only edit.
- Renders a flat, hairline-separated diff surface (`#diff`, no nested boxes) with removed text in red (`<del>`), kept additions/edits in green (`<ins class="mod">`), restored originals in amber (`<ins class="fix">`), and unchanged text plain.
- Shows a dynamic legend (`Removed`, `Added`, and `Original restored` only when present).
- Shows up to 60 flat hairline change rows (`#flags`) with **Keep model** / **Restore original** buttons and a **Show all N changes** button when needed. When a chunk falls back with a non-empty model reply, renders a flat fallback row with **Use model draft** (toggling to **Restore original** when active).
- `#autoclean` appears only when real flags exist (`allFlags.length > 0`).
- `keepcase` checkbox reruns `show()`.
- During generation, diff-review actions stream into `#review` via `renderDiffStreamState` (with `#cancel` visible and review actions hidden), and result-panel actions stream into `#aiPanel` via `renderAiStreamText` before final Markdown rendering. Cancelling aborts the stream and leaves the note untouched.

Actions:

- **Accept** writes `final` to `reviewNoteId`, saves `pn_notes`, exits review, reloads the editor, shows the hidden Undo button, and sends a toast with **Undo**.
- **Discard** exits review and leaves the note unchanged.
- **Undo** restores `prev` for the last accepted note.
- Switching notes during review leaves the note unchanged and closes review.

`mode(reviewing)` swaps `#workspace` and `#toolbar` for `#review` through `runViewTransition`. On mobile it also sets the bottom dock to the action bar. The mobile action bar is reserved for Diff Review and is not shown while an AI task is running.

### Auto cleanup

`#autoclean` checks that real flags exist before loading WebGPU/Laya, then calls `applyAutoCleanup` (`pretty-notes/js/diff-repair.js`) with the Laya classifier to judge every current flag. For each flag it asks whether the edit is:

1. A harmless formatting artifact or obvious typo, or
2. A word change that alters the note.

It sets the flag choice to `model` for the first answer and `orig` for the second. It runs on WebGPU, updates status for each flag, supports **Cancel**, and requires a classifier download on first use. If unavailable, it shows an error toast with **Open Settings**.

## Templates and samples that use AI

- **Match note** in `pretty-notes/js/dialogs.js` calls `getWebGPUInfo()`, `loadClassifier`, and `clf(text.slice(0, 2000), labels, ...)` with template descriptions as labels. Scores are stored in `recommendedIds`; templates scoring at least 0.2 get a match label and sort to the top.
- **Organize note** on a template closes the dialog and calls `runAction("template", template.body)`, which opens Diff Review.
- **New note** from a template stays offline. It creates or fills a note directly.
- The AI Writing sheet on mobile offers `pretty`, `summary`, `proofread`, `extend`, the four polish tones, and a custom prompt.

## Mobile task island

While an AI task runs, the top-right action island shows a `#mobileTaskBtn` pill with a ring and percent text when a percent is available. `#mobileTaskPopover` shows the note title, model, stage text, progress bar, and **Cancel**. `syncMobileTaskIsland`, `syncMobileTopControls`, and `syncMobileActionBar` keep these states in sync.

`parsePercentFromStatus` reads `NN%` from status messages. `setStatusMessage` updates both the footer status and the task stage/percent.

## Tests and limits

- Pure diff logic is covered by `pretty-notes/tests/diff-repair.test.ts`.
- Selection-to-Markdown range matching and splicing are covered by `pretty-notes/tests/selection-range.test.ts`.
- Laya router math is covered by `shared/tests/laya-router.test.ts`.
- `shared/tests/shared-settings.test.ts` covers storage, appearance normalization, and app summaries.
- Local generation needs WebGPU. External providers need CORS and a valid key where required.
- Provider keys stay in `localStorage`; they are not encrypted.
- Only one local generation model stays loaded at a time.
- `pn_downloaded_models` tracks what loaded, but browser cache state is inspected in `shared/js/storage-inspector.js`.
