import { useCallback, useEffect, useRef, useState } from "react";
import { useAi, useAppearance, useNotes, useNotifications } from "../../state/index.ts";
import { Icon } from "../icons.tsx";
import { SettingsAiBackendSection } from "./SettingsAiBackendSection.tsx";
import { SettingsAppearanceSection } from "./SettingsAppearanceSection.tsx";
import { SettingsBackupSection } from "./SettingsBackupSection.tsx";
import { SETTINGS_SECTIONS } from "./settings-nav.ts";
import type { SettingsSectionId } from "./settings-nav.ts";
import { SettingsNotificationsSection } from "./SettingsNotificationsSection.tsx";
import { SettingsProvidersSection } from "./SettingsProvidersSection.tsx";
import { SettingsStorageSection } from "./SettingsStorageSection.tsx";

interface SettingsPanelProps {
  initialSection?: SettingsSectionId;
  onClose: () => void;
}

export function SettingsPanel({
  initialSection = "sec-appearance",
  onClose
}: SettingsPanelProps) {
  const { reloadFromStorage: reloadAppearance, appearance } = useAppearance();
  const { reloadFromStorage: reloadNotifications } = useNotifications();
  const { reloadFromStorage: reloadNotes } = useNotes();
  const { reloadFromStorage: reloadAi } = useAi();

  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialSection);
  const [storageRevision, setStorageRevision] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const isReducedMotion = useCallback(() => {
    if (appearance.motion === "reduced") return true;
    return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  }, [appearance.motion]);

  const scrollToSection = useCallback(
    (sectionId: SettingsSectionId, instant = false) => {
      setActiveSection(sectionId);
      const container = scrollContainerRef.current;
      const target = document.getElementById(sectionId);
      if (!container || !target) return;
      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const top = Math.max(0, container.scrollTop + targetRect.top - containerRect.top - 28);
      container.scrollTo({
        top,
        behavior: instant || isReducedMotion() ? "auto" : "smooth"
      });
    },
    [isReducedMotion]
  );

  useEffect(() => {
    setActiveSection(initialSection);
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        scrollToSection(initialSection, true);
        const navBtn = document.querySelector<HTMLElement>(
          `nav[aria-label="Settings sections"] button[data-sec="${initialSection}"]`
        );
        navBtn?.scrollIntoView({ inline: "center", block: "nearest" });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      if (inner) cancelAnimationFrame(inner);
    };
  }, [initialSection, scrollToSection]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    if (container.scrollTop + container.clientHeight >= container.scrollHeight - 28) {
      setActiveSection("sec-backup");
      return;
    }
    const anchorY = container.getBoundingClientRect().top + 88;
    let currentId: SettingsSectionId = SETTINGS_SECTIONS[0].id;
    for (const sec of SETTINGS_SECTIONS) {
      const el = document.getElementById(sec.id);
      if (el && el.getBoundingClientRect().top <= anchorY) {
        currentId = sec.id;
      }
    }
    setActiveSection(currentId);
  }, []);

  const handleStorageMutated = useCallback(() => {
    reloadAppearance();
    reloadNotifications();
    reloadNotes();
    reloadAi();
    setStorageRevision(r => r + 1);
  }, [reloadAi, reloadAppearance, reloadNotes, reloadNotifications]);

  return (
    <section
      id="pnr-settings-panel"
      aria-label="Settings"
      className="pnr-editor-surface flex-1 min-h-0 flex flex-col overflow-hidden bg-canvas"
    >
      {/* Top strip inside the settings panel */}
      <div className="h-[var(--desk-bar-sub-h)] px-6 border-b border-line bg-[var(--glass-bar-bg)] [backdrop-filter:blur(16px)] [-webkit-backdrop-filter:blur(16px)] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="h-7 px-2.5 rounded-lg text-[13px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Icon name="arrowLeft" className="w-3.5 h-3.5 shrink-0" />
            <span>Back to notes</span>
          </button>
          <span aria-hidden="true" className="text-line-strong">/</span>
          <h1 className="text-[13.5px] font-semibold text-ink truncate">Settings</h1>
        </div>

        <span className="text-[12px] text-muted hidden sm:inline whitespace-nowrap">
          Saved locally in this browser
        </span>
      </div>

      {/* Compact section bar below 1024px desktop */}
      <nav
        aria-label="Settings sections"
        className="lg:hidden px-6 py-2 border-b border-line flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0"
      >
        {SETTINGS_SECTIONS.map(sec => {
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              data-sec={sec.id}
              onClick={() => scrollToSection(sec.id)}
              aria-current={active ? "true" : undefined}
              className={`h-8 px-3 rounded-lg text-[12.5px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active ? "bg-accent-soft text-accent" : "text-muted hover:text-ink hover:bg-panel-hover"
              }`}
            >
              <Icon name={sec.icon} className="w-3.5 h-3.5 shrink-0" />
              <span>{sec.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main single-panel scroll body */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 overflow-y-auto"
      >
        <div className="max-w-[1040px] mx-auto w-full px-6 md:px-8 py-8 flex gap-10 items-start">
          {/* Left jump nav */}
          <nav
            aria-label="Settings navigation"
            className="hidden lg:flex w-48 shrink-0 sticky top-6 self-start flex-col gap-0.5"
          >
            {SETTINGS_SECTIONS.map(sec => {
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => scrollToSection(sec.id)}
                  aria-current={active ? "true" : undefined}
                  className={`w-full text-left px-3 py-2 rounded-lg text-[13.5px] inline-flex items-center gap-2 transition-colors cursor-pointer ${
                    active
                      ? "bg-accent-soft/85 text-accent font-semibold"
                      : "text-muted hover:text-ink hover:bg-panel-hover/70 font-medium"
                  }`}
                >
                  <Icon name={sec.icon} className="w-4 h-4 shrink-0" />
                  <span className="truncate">{sec.label}</span>
                </button>
              );
            })}
          </nav>

          {/* All six sections in one calm column separated by hairline dividers */}
          <div className="flex-1 min-w-0 max-w-2xl pb-20 grid gap-8">
            <SettingsAppearanceSection />
            <SettingsAiBackendSection onStorageMutated={handleStorageMutated} />
            <SettingsProvidersSection />
            <SettingsNotificationsSection />
            <SettingsStorageSection
              refreshRevision={storageRevision}
              onStorageMutated={handleStorageMutated}
            />
            <SettingsBackupSection onImported={() => setStorageRevision(r => r + 1)} />
          </div>
        </div>
      </div>
    </section>
  );
}
