export function App() {
  return (
    <main className="min-h-dvh bg-canvas text-ink flex flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-xl p-6 rounded-xl border border-line bg-panel">
        <h1 className="font-serif text-2xl font-semibold tracking-tight text-balance">
          Pretty notes React
        </h1>
        <p className="mt-2 text-sm text-muted leading-relaxed">
          Scaffold and standalone shared core are ready for review. The workspace UI, editors, layouts, and integrated settings will be built next.
        </p>
        <p className="mt-4 text-xs text-muted tabular-nums">
          Storage schema: pn_* · Bundles: marked, dompurify, mermaid · Dynamic: @huggingface/transformers
        </p>
        <div className="mt-6 flex items-center gap-4 text-sm">
          <a href="../" className="text-accent hover:underline underline-offset-4">
            Workspace launcher
          </a>
          <a href="../pretty-notes/" className="text-muted hover:text-ink hover:underline underline-offset-4">
            Vanilla Pretty notes
          </a>
        </div>
      </div>
    </main>
  );
}
