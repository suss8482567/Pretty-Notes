import { useEffect, useRef } from "react";
import { groupSlashCommands } from "../core/editor/slash-commands.ts";
import type { SlashCommand } from "../core/editor/slash-commands.ts";
import { Icon } from "./icons.tsx";

interface SlashMenuProps {
  open: boolean;
  items: readonly SlashCommand[];
  activeIndex: number;
  position: { top: number; left: number };
  onSelect: (item: SlashCommand) => void;
  onHover: (index: number) => void;
}

export function SlashMenu({
  open,
  items,
  activeIndex,
  position,
  onSelect,
  onHover
}: SlashMenuProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const active = listRef.current.querySelector<HTMLButtonElement>('[data-active="true"]');
    active?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  if (!open) return null;

  const groups = groupSlashCommands(items);
  let flatIdx = 0;

  return (
    <div
      id="pnr-slash-menu"
      role="listbox"
      aria-label="Insert block"
      onMouseDown={e => e.preventDefault()}
      style={{ top: `${position.top}px`, left: `${position.left}px` }}
      className="fixed z-40 w-[290px] max-h-[320px] overflow-y-auto pnr-glass-panel rounded-xl py-1.5"
    >
      <div ref={listRef}>
        {groups.length === 0 ? (
          <p className="px-3.5 py-5 text-center text-[13px] text-muted">
            No matching commands
          </p>
        ) : (
          groups.map((group, gIdx) => (
            <div key={group.id} className={gIdx > 0 ? "mt-1 pt-1 border-t border-line" : ""}>
              <p className="px-3 py-1 text-[11.5px] font-medium text-muted">
                {group.label}
              </p>
              {group.items.map(item => {
                const idx = flatIdx++;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    id={`pnr-slash-opt-${item.id}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    data-active={isActive ? "true" : "false"}
                    onMouseEnter={() => onHover(idx)}
                    onClick={() => onSelect(item)}
                    className={`w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                      isActive ? "bg-accent-soft text-ink" : "text-ink hover:bg-panel-hover/60"
                    }`}
                  >
                    <Icon name={item.icon} className="w-4 h-4 text-muted shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] font-medium leading-tight truncate">
                        {item.label}
                      </span>
                      <span className="block text-[11.5px] text-muted leading-tight truncate mt-0.5">
                        {item.desc}
                      </span>
                    </span>
                    {item.hint && (
                      <span className="text-[11px] text-muted font-mono shrink-0">
                        {item.hint}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
