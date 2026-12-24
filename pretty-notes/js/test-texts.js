export const TEST_TEXT_PRESETS = [
  {
    id: "unformatted-text",
    name: "Unformatted text only",
    desc: "Plain unformatted paragraphs ready to try with Pretty formatting.",
    body: `why quiet tools build writer trust

we spent three hours reviewing customer feedback from the autumn release and the clearest pattern across interviews was onboarding friction nearly half of new writers hesitated when staring at a blank screen yet trying a sample note got them writing within two minutes

fidelity builds confidence

when automated tools clean up messy notes preserving the authors exact phrasing matters more than chasing clever synonyms people immediately notice when a tool quietly replaces names technical terms or bilingual phrases across english french and spanish notes even small substitutions erode trust faster than leaving a typo behind good editing software acts like a careful typesetter it clarifies hierarchy and rhythm without rewriting what you meant to say

reading comfort and measure

several respondents asked for calmer reading typography when reviewing longer drafts on desktop screens setting line lengths between sixty five and seventy five characters pairing tabular nums metadata and using warm low glare surfaces supported sustained focus far better than wide stark white panes`
  },
  {
    id: "unformatted-all",
    name: "Unformatted all modes",
    desc: "Raw meeting notes with lists, tasks, numbers, and ideas to organize.",
    body: `q4 release readiness spec

nov 18 sync with maya liam and sora we are moving pretty notes from prototype into general release next tuesday focusing on zero data loss offline reliability and crisp rendering across paper slate and contrast palettes every client side key stays strictly in localstorage and word level lcs diffing verifies every edit before saving

launch checklist done bake live markdown and mermaid rendering directly into the note surface maya done verify word fidelity lcs diff review and four paired test text presets sora todo audit mermaid foreignobject sanitization and safari dialog light dismiss liam

release pipeline step 1 run unit tests with npx tsx test step 2 run typescript lint check and production vite build step 3 verify desktop and mobile viewports in headless chromium and deploy static bundle notes works offline via local webgpu or local servers ollama and llama server also supports groq and openrouter external providers with user owned keys

runtime latency comparison desktop webgpu model qwen3 0.6b or 1.7b average speed 420ms cold load memory or notes 85mb cache local ollama model qwen3 4b average speed 1.4s average memory or notes requires ollama origins external groq model llama 3.3 70b versatile average speed 610ms average memory or notes cloud openai compatible

sanitization helper export function sanitizeSvg taking DOMPurify and svg returning DOMPurify sanitize svg with svg svgFilters and html profiles plus foreignObject tag xmlns attribute and foreignobject html integration point enabled

architecture and content mix pretty notes branches into input meaning raw text formatted markdown and paired test presets processing meaning webgpu router external providers and lcs diff repair and output meaning live preview mermaid svg and markdown export effort breakdown prose and diff 45 percent lists and tasks 25 percent tables and code 15 percent mermaid and checks 15 percent`
  },
  {
    id: "formatted-text",
    name: "Formatted text only",
    desc: "A clean article draft with headings, emphasis, and a quote.",
    body: `# Why Quiet Tools Build Writer Trust

We spent three hours reviewing customer feedback from the autumn release, and the clearest pattern across interviews was onboarding friction. Nearly half of new writers hesitated when staring at a blank screen, yet trying a sample note got them writing within two minutes.

## Fidelity Builds Confidence

When automated tools clean up messy notes, **preserving the author's exact phrasing** matters more than chasing clever synonyms. People immediately notice when a tool quietly replaces names, technical terms, or bilingual phrases across English, French, and Spanish notes—even small substitutions erode trust faster than leaving a typo behind.

> Good editing software acts like a careful typesetter: it clarifies hierarchy and rhythm without rewriting what you meant to say.

### Reading Comfort and Measure

Several respondents asked for calmer reading typography when reviewing longer drafts on desktop screens. Setting line lengths between *sixty-five and seventy-five characters*, pairing \`tabular-nums\` metadata, and using warm, low-glare surfaces supported sustained focus far better than wide, stark white panes.`
  },
  {
    id: "formatted-all",
    name: "Formatted all modes",
    desc: "A rich sample note with checklists, tables, code, and diagrams.",
    body: `# Q4 Release Readiness Spec

Nov 18 sync with Maya, Liam, and Sora: we are moving Pretty notes from prototype into general release next Tuesday, focusing on **zero data loss**, offline reliability, and crisp rendering across Paper, Slate, and Contrast palettes.

> Every client-side key stays strictly in \`localStorage\`, and word-level LCS diffing verifies every edit before saving.

## Launch Checklist

- [x] Bake live Markdown and Mermaid rendering directly into the note surface (Maya)
- [x] Verify word-fidelity LCS diff review and four paired Test Text presets (Sora)
- [ ] Audit Mermaid \`foreignObject\` sanitization and Safari dialog light dismiss (Liam)

## Release Pipeline

1. Run unit tests with \`npx tsx --test\`.
2. Run TypeScript lint check and production Vite build.
3. Verify desktop and mobile viewports in headless Chromium and deploy static bundle.

- Works offline via local WebGPU or local servers (Ollama and \`llama-server\`)
- Supports Groq and OpenRouter external providers with user-owned keys

## Runtime Latency Comparison

| Runtime | Model | Average Speed | Memory / Notes |
| --- | --- | --- | --- |
| Desktop WebGPU | Qwen3 0.6B / 1.7B | 420ms cold load | 85MB cache |
| Local Ollama | \`qwen3:4b\` | 1.4s average | Requires \`OLLAMA_ORIGINS\` |
| External Groq | \`llama-3.3-70b-versatile\` | 610ms average | Cloud OpenAI-compatible |

## Sanitization Helper

\`\`\`javascript
export function sanitizeSvg(DOMPurify, svg) {
  return DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true, html: true },
    ADD_TAGS: ["foreignObject"],
    ADD_ATTR: ["xmlns"],
    HTML_INTEGRATION_POINTS: { foreignobject: true }
  });
}
\`\`\`

---

## Architecture & Content Mix

\`\`\`mermaid
mindmap
  root((Pretty notes))
    Input
      Raw Text
      Formatted Markdown
      Paired Test Presets
    Processing
      WebGPU Router
      External Providers
      LCS Diff Repair
    Output
      Live Preview
      Mermaid SVG
      Markdown Export
\`\`\`

\`\`\`mermaid
pie title Effort Breakdown
  "Prose & Diff" : 45
  "Lists & Tasks" : 25
  "Tables & Code" : 15
  "Mermaid & Checks" : 15
\`\`\`
`
  }
];

export function getTestTextPreset(id) {
  return TEST_TEXT_PRESETS.find(p => p.id === id) || null;
}
