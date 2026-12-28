import { useNotes } from "../state/index.ts";
import { Icon } from "./icons.tsx";

export function MobileNotice() {
  const { notes } = useNotes();

  return (
    <main className="min-h-dvh bg-canvas text-ink flex flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-2 font-serif text-xl font-semibold tracking-tight text-ink">
          <Icon name="brand" className="w-5 h-5 text-accent" />
          <span>Pretty notes React</span>
        </div>

        <p className="mt-3 text-[15px] text-ink leading-relaxed">
          The desktop shell is ready. Open this page on a screen wider than 820px to use the notes library and click-to-edit Markdown workspace.
        </p>

        <p className="mt-2 text-[13px] text-muted leading-relaxed">
          The mobile rich-text editor, floating islands, and touch gestures will be added in a later step. Your notes are saved locally in this browser.
        </p>

        <p className="mt-4 text-[12px] text-muted tabular-nums">
          {notes.length} {notes.length === 1 ? "saved note" : "saved notes"}
          <span className="mx-1.5" aria-hidden="true">·</span>
          Shared pn_* storage
        </p>

        <div className="mt-6 flex items-center gap-5 text-[14px]">
          <a
            href="../pretty-notes/"
            className="text-accent font-medium hover:underline underline-offset-4 whitespace-nowrap"
          >
            Open vanilla app
          </a>
          <a
            href="../"
            className="text-muted hover:text-ink hover:underline underline-offset-4 whitespace-nowrap"
          >
            Workspace launcher
          </a>
        </div>
      </div>
    </main>
  );
}
