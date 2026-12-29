import { useEffect, useMemo, useRef, useState } from "react";
import type { AiActionId } from "../../core/ai/prompts.ts";
import {
  filterSlashCommands,
  groupSlashCommands,
  loadRecentSlashCommands,
  recordRecentSlashCommand
} from "../../core/editor/slash-commands.ts";
import { Icon } from "../icons.tsx";
import type { IconName } from "../icons.tsx";
import { PhoneBottomSheet } from "./PhoneBottomSheet.tsx";

const SLASH_ICONS: Record<string, IconName> = {
  h1: "h1",
  h2: "h2",
  h3: "h3",
  list: "list",
  checklist: "checklist",
  numbered: "numbered",
  quote: "quote",
  code: "code",
  divider: "divider",
  layout: "layout",
  table: "table",
  mindmap: "mindmap",
  flowchart: "flowchart",
  chart: "chart",
  calendar: "calendar",
  sparkles: "sparkles",
  wand: "wand",
  summary: "summary"
};

export function PhoneSlashSheet({
  open,
  initialQuery,
  isAiAvailable,
  onClose,
  onPickCommand
}: {
  open: boolean;
  initialQuery: string;
  isAiAvailable: boolean;
  onClose: () => void;
  onPickCommand: (cmdId: string, kind: "insert" | "dialog" | "ai", aiAction?: AiActionId) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery, open]);

  const groups = useMemo(() => {
    const recentIds = loadRecentSlashCommands();
    const filtered = filterSlashCommands(query, {
      context: "empty",
      recentIds,
      aiAvailable: isAiAvailable
    });
    return groupSlashCommands(filtered);
  }, [isAiAvailable, query]);

  return (
    <PhoneBottomSheet open={open} onClose={onClose} title="Insert block" tall>
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Icon
            name="search"
            className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Filter headings, lists, tables, AI…"
            className="w-full h-11 pl-9 pr-3 rounded-xl bg-panel-alt/65 border border-line text-[16px] text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-accent"
          />
        </div>

        {groups.length === 0 ? (
          <p className="py-8 text-center text-[14px] text-muted">No matching blocks</p>
        ) : (
          <div className="flex flex-col gap-4">
            {groups.map(group => (
              <div key={group.id}>
                <h3 className="text-[11.5px] font-bold uppercase tracking-[0.07em] text-muted mb-1">
                  {group.label}
                </h3>
                <div className="flex flex-col divide-y divide-line/50">
                  {group.items.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        recordRecentSlashCommand(item.id);
                        onClose();
                        onPickCommand(item.id, item.kind, item.aiAction);
                      }}
                      className="min-h-12 py-2.5 w-full text-left flex items-center justify-between gap-3 text-ink cursor-pointer"
                    >
                      <div className="inline-flex items-start gap-3 min-w-0">
                        <Icon
                          name={SLASH_ICONS[item.icon] ?? "sparkles"}
                          className="w-4.5 h-4.5 text-muted mt-0.5 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-medium truncate">{item.label}</div>
                          <div className="text-[12px] text-muted truncate">{item.desc}</div>
                        </div>
                      </div>
                      <span className="text-[12px] font-mono text-muted shrink-0">{item.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </PhoneBottomSheet>
  );
}
