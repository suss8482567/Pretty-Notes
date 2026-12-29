import { useEffect, useState } from "react";
import type { AppearanceState, PaletteId } from "../../core/storage/keys.ts";
import { PALETTE_SWATCHES } from "../../core/storage/preferences.ts";
import { useAppearance, useNotifications } from "../../state/index.ts";
import { Icon } from "../icons.tsx";
import type { IconName } from "../icons.tsx";

interface ChoiceOption<T extends string | number> {
  value: T;
  label: string;
  icon?: IconName;
  paletteId?: PaletteId;
}

function readSystemDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function ChoiceRow<T extends string | number>({
  legend,
  options,
  value,
  colsClass = "grid-cols-1 min-[440px]:grid-cols-3",
  onSelect
}: {
  legend: string;
  options: readonly ChoiceOption<T>[];
  value: T;
  colsClass?: string;
  onSelect: (next: T) => void;
}) {
  return (
    <fieldset className="border-0 p-0 m-0">
      <legend className="text-[12.5px] font-semibold text-ink mb-2">{legend}</legend>
      <div className={`grid ${colsClass} gap-2`}>
        {options.map(opt => {
          const active = opt.value === value;
          const swatch = opt.paletteId ? PALETTE_SWATCHES[opt.paletteId] : null;
          return (
            <button
              key={String(opt.value)}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(opt.value)}
              className={`min-h-9 px-3 py-1.5 rounded-lg text-[13px] font-medium transition-colors inline-flex items-center justify-center gap-2 cursor-pointer border ${
                active
                  ? "bg-accent-soft text-accent border-accent/45"
                  : "bg-panel-alt/55 text-muted border-line hover:text-ink hover:bg-panel-hover/70"
              }`}
            >
              {opt.icon && <Icon name={opt.icon} className="w-3.5 h-3.5 shrink-0" />}
              {swatch && (
                <span
                  aria-hidden="true"
                  className="w-3 h-3 rounded-full border border-line-strong shrink-0"
                  style={{
                    background: `linear-gradient(135deg, ${swatch.lightBg} 50%, ${swatch.darkBg} 50%)`
                  }}
                />
              )}
              <span className="truncate">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function SettingsAppearanceSection() {
  const { appearance, updateAppearance, resetAppearance } = useAppearance();
  const { notify } = useNotifications();
  const [sysDark, setSysDark] = useState<boolean>(() => readSystemDark());

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  const updateField = <K extends keyof AppearanceState>(key: K, val: AppearanceState[K]) => {
    updateAppearance({ [key]: val });
  };

  return (
    <section id="sec-appearance" aria-labelledby="sec-appearance-heading" className="scroll-mt-6">
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <h2 id="sec-appearance-heading" className="font-serif text-[20px] font-semibold tracking-tight text-ink">
            Appearance
          </h2>
          <p className="text-[13.5px] text-muted mt-1">
            Theme, surface palette, reading typography, and interface density synced across this browser.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            resetAppearance();
            notify({ level: "info", title: "Appearance reset", message: "Restored default theme, fonts, and density." });
          }}
          className="h-8 px-3 rounded-lg text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Reset defaults
        </button>
      </div>

      <div className="grid gap-5">
        <ChoiceRow
          legend="Color Scheme"
          value={appearance.colorScheme}
          onSelect={v => updateField("colorScheme", v)}
          options={[
            { value: "system", label: `System (${sysDark ? "dark" : "light"})`, icon: "monitor" },
            { value: "light", label: "Light", icon: "sun" },
            { value: "dark", label: "Dark", icon: "moon" }
          ]}
        />

        <ChoiceRow
          legend="Surface Palette"
          colsClass="grid-cols-3"
          value={appearance.palette}
          onSelect={v => updateField("palette", v)}
          options={[
            { value: "paper", label: PALETTE_SWATCHES.paper.label, paletteId: "paper" },
            { value: "slate", label: PALETTE_SWATCHES.slate.label, paletteId: "slate" },
            { value: "contrast", label: PALETTE_SWATCHES.contrast.label, paletteId: "contrast" }
          ]}
        />

        <ChoiceRow
          legend="Interface Density"
          colsClass="grid-cols-3"
          value={appearance.density}
          onSelect={v => updateField("density", v)}
          options={[
            { value: "compact", label: "Compact" },
            { value: "balanced", label: "Balanced" },
            { value: "spacious", label: "Spacious" }
          ]}
        />

        <ChoiceRow
          legend="Editor Typography"
          value={appearance.editorFont}
          onSelect={v => updateField("editorFont", v)}
          options={[
            { value: "mono", label: "Monospace" },
            { value: "sans", label: "Editorial Sans" },
            { value: "serif", label: "Book Serif" }
          ]}
        />

        <ChoiceRow
          legend="Preview Typography"
          colsClass="grid-cols-2"
          value={appearance.previewFont}
          onSelect={v => updateField("previewFont", v)}
          options={[
            { value: "sans", label: "Editorial Sans" },
            { value: "serif", label: "Book Serif" }
          ]}
        />

        <ChoiceRow
          legend="Text Size"
          colsClass="grid-cols-2 sm:grid-cols-4"
          value={appearance.fontSize}
          onSelect={v => updateField("fontSize", v)}
          options={[
            { value: 14, label: "14px Compact" },
            { value: 15, label: "15px Default" },
            { value: 17, label: "17px Relaxed" },
            { value: 19, label: "19px Large" }
          ]}
        />

        <ChoiceRow
          legend="Prose Width"
          value={appearance.measure}
          onSelect={v => updateField("measure", v)}
          options={[
            { value: "65ch", label: "65ch Narrow" },
            { value: "72ch", label: "72ch Editorial" },
            { value: "full", label: "Full Width" }
          ]}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <ChoiceRow
            legend="Motion"
            colsClass="grid-cols-2"
            value={appearance.motion}
            onSelect={v => updateField("motion", v)}
            options={[
              { value: "system", label: "System Default" },
              { value: "reduced", label: "Reduced Motion" }
            ]}
          />

          <ChoiceRow
            legend="Transparency"
            colsClass="grid-cols-2"
            value={appearance.transparency}
            onSelect={v => updateField("transparency", v)}
            options={[
              { value: "system", label: "Frosted Glass" },
              { value: "solid", label: "Solid Surfaces" }
            ]}
          />
        </div>
      </div>
    </section>
  );
}
