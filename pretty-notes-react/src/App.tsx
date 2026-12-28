import { useEffect, useState } from "react";
import { AiProvider, AppearanceProvider, NotesProvider, NotificationsProvider } from "./state/index.ts";
import { DesktopShell } from "./components/DesktopShell.tsx";
import { MobileNotice } from "./components/MobileNotice.tsx";
import { ToastViewport } from "./components/ToastViewport.tsx";

const MOBILE_QUERY = "(max-width: 820px)";

function readIsMobile(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia(MOBILE_QUERY).matches;
}

function AppShell() {
  const [isMobile, setIsMobile] = useState<boolean>(() => readIsMobile());

  useEffect(() => {
    const mq = window.matchMedia?.(MOBILE_QUERY);
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  return (
    <>
      {isMobile ? <MobileNotice /> : <DesktopShell />}
      <ToastViewport />
    </>
  );
}

export function App() {
  return (
    <AppearanceProvider>
      <NotificationsProvider>
        <NotesProvider>
          <AiProvider>
            <AppShell />
          </AiProvider>
        </NotesProvider>
      </NotificationsProvider>
    </AppearanceProvider>
  );
}
