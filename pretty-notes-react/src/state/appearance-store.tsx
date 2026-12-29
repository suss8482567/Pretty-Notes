import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { GLOBAL_KEYS } from "../core/storage/keys.ts";
import type { AppearanceState } from "../core/storage/keys.ts";
import { loadAppearanceState, saveJSON } from "../core/storage/adapter.ts";
import {
  DEFAULT_APPEARANCE,
  getMetaColorScheme,
  getNextColorSchemeToggle,
  getThemeBgColor,
  normalizeAppearance,
  resolveColorScheme
} from "../core/storage/preferences.ts";

function readSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyAppearanceToDocument(
  state: AppearanceState,
  systemPrefersDark: boolean
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const resolved = resolveColorScheme(state.colorScheme, systemPrefersDark);
  const metaScheme = getMetaColorScheme(state.colorScheme);
  const bgColor = getThemeBgColor(state.palette, resolved);

  let schemeMeta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!schemeMeta) {
    schemeMeta = document.createElement("meta");
    schemeMeta.name = "color-scheme";
    document.head.appendChild(schemeMeta);
  }
  schemeMeta.content = metaScheme;

  let themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!themeMeta) {
    themeMeta = document.createElement("meta");
    themeMeta.name = "theme-color";
    document.head.appendChild(themeMeta);
  }
  themeMeta.content = bgColor;

  root.dataset.palette = state.palette;
  root.dataset.editorFont = state.editorFont;
  root.dataset.previewFont = state.previewFont;
  root.dataset.measure = state.measure;
  root.dataset.density = state.density;
  root.dataset.motion = state.motion;
  root.dataset.transparency = state.transparency;
  root.style.setProperty("--editor-size", `${state.fontSize}px`);

  if (resolved === "dark") root.classList.add("dark");
  else root.classList.remove("dark");
}

export interface AppearanceContextValue {
  appearance: AppearanceState;
  resolvedIsDark: boolean;
  themeKey: string;
  updateAppearance: (patch: Partial<AppearanceState>) => void;
  resetAppearance: () => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  cycleColorScheme: () => void;
  reloadFromStorage: () => void;
}

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearance] = useState<AppearanceState>(() => loadAppearanceState());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => readSystemPrefersDark());

  useEffect(() => {
    applyAppearanceToDocument(appearance, systemPrefersDark);
  }, [appearance, systemPrefersDark]);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onSchemeChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq?.addEventListener?.("change", onSchemeChange);

    const onStorage = (e: StorageEvent) => {
      if (e.key === GLOBAL_KEYS.appearance || e.key === null) {
        setAppearance(loadAppearanceState());
      }
    };
    const onPageShow = () => {
      setSystemPrefersDark(readSystemPrefersDark());
      setAppearance(loadAppearanceState());
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      mq?.removeEventListener?.("change", onSchemeChange);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  const updateAppearance = useCallback((patch: Partial<AppearanceState>) => {
    setAppearance(prev => {
      const next = normalizeAppearance({ ...prev, ...patch });
      saveJSON(GLOBAL_KEYS.appearance, next);
      return next;
    });
  }, []);

  const resetAppearance = useCallback(() => {
    setAppearance(prev => {
      const next = normalizeAppearance({ ...DEFAULT_APPEARANCE, sidebarOpen: prev.sidebarOpen });
      saveJSON(GLOBAL_KEYS.appearance, next);
      return next;
    });
  }, []);

  const toggleSidebar = useCallback(() => {
    setAppearance(prev => {
      const next = { ...prev, sidebarOpen: !prev.sidebarOpen };
      saveJSON(GLOBAL_KEYS.appearance, next);
      return next;
    });
  }, []);

  const setSidebarOpen = useCallback((open: boolean) => {
    setAppearance(prev => {
      if (prev.sidebarOpen === open) return prev;
      const next = { ...prev, sidebarOpen: open };
      saveJSON(GLOBAL_KEYS.appearance, next);
      return next;
    });
  }, []);

  const cycleColorScheme = useCallback(() => {
    setAppearance(prev => {
      const nextScheme = getNextColorSchemeToggle(prev.colorScheme, systemPrefersDark);
      const next = { ...prev, colorScheme: nextScheme };
      saveJSON(GLOBAL_KEYS.appearance, next);
      return next;
    });
  }, [systemPrefersDark]);

  const reloadFromStorage = useCallback(() => {
    setSystemPrefersDark(readSystemPrefersDark());
    setAppearance(loadAppearanceState());
  }, []);

  const resolvedScheme = resolveColorScheme(appearance.colorScheme, systemPrefersDark);
  const resolvedIsDark = resolvedScheme === "dark";
  const themeKey = `${appearance.palette}:${resolvedScheme}`;

  const value = useMemo<AppearanceContextValue>(
    () => ({
      appearance,
      resolvedIsDark,
      themeKey,
      updateAppearance,
      resetAppearance,
      toggleSidebar,
      setSidebarOpen,
      cycleColorScheme,
      reloadFromStorage
    }),
    [
      appearance,
      resolvedIsDark,
      themeKey,
      updateAppearance,
      resetAppearance,
      toggleSidebar,
      setSidebarOpen,
      cycleColorScheme,
      reloadFromStorage
    ]
  );

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useAppearance(): AppearanceContextValue {
  const ctx = useContext(AppearanceContext);
  if (!ctx) throw new Error("useAppearance must be used inside AppearanceProvider");
  return ctx;
}
