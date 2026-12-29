import { useCallback, useEffect, useState } from "react";
import { runWithEditorViewTransition } from "../layout-grid-helpers.ts";
import { isSettingsSectionId, resolveSettingsHashRoute } from "./settings-nav.ts";
import type { SettingsSectionId } from "./settings-nav.ts";

export function useSettingsRoute({
  onBeforeOpen
}: {
  onBeforeOpen?: () => void;
} = {}) {
  const initial =
    typeof window !== "undefined"
      ? resolveSettingsHashRoute(window.location.hash)
      : { open: false, section: "sec-appearance" as SettingsSectionId };

  const [settingsOpen, setSettingsOpen] = useState(initial.open);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>(initial.section);

  const openSettings = useCallback(
    (section?: string) => {
      onBeforeOpen?.();
      const targetSection = isSettingsSectionId(section) ? section : "sec-appearance";
      setSettingsSection(targetSection);
      if (settingsOpen) {
        requestAnimationFrame(() => {
          document.getElementById(targetSection)?.scrollIntoView({ block: "start" });
        });
        return;
      }
      runWithEditorViewTransition(() => {
        setSettingsOpen(true);
      });
    },
    [onBeforeOpen, settingsOpen]
  );

  const closeSettings = useCallback(() => {
    if (!settingsOpen) return;
    runWithEditorViewTransition(() => {
      setSettingsOpen(false);
    });
    if (typeof window !== "undefined" && window.location.hash) {
      const route = resolveSettingsHashRoute(window.location.hash);
      if (route.open) {
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
      }
    }
  }, [settingsOpen]);

  const toggleSettings = useCallback(() => {
    if (settingsOpen) closeSettings();
    else openSettings(settingsSection);
  }, [closeSettings, openSettings, settingsOpen, settingsSection]);

  useEffect(() => {
    const onOpenEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ section?: string }>).detail;
      openSettings(detail?.section);
    };
    const onHashChange = () => {
      const route = resolveSettingsHashRoute(window.location.hash);
      if (route.open) openSettings(route.section);
    };

    window.addEventListener("pnr:open-settings", onOpenEvent);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener("pnr:open-settings", onOpenEvent);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [openSettings]);

  return {
    settingsOpen,
    settingsSection,
    openSettings,
    closeSettings,
    toggleSettings
  };
}
