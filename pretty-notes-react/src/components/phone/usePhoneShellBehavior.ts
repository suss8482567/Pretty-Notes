import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NoteRecord } from "../../core/storage/keys.ts";
import {
  canIdleHideIslands,
  IDLE_HIDE_DELAY_MS,
  nextIslandScrollState
} from "../../core/motion/island-motion-math.ts";
import { computeIslandVisibility, evaluateEdgeBackSwipe } from "../../core/motion/phone-shell-math.ts";
import type { PhoneDockMode, PhoneScreen } from "../../core/motion/phone-shell-math.ts";
import { stepNoteId } from "../../state/note-helpers.ts";
import { runWithEditorViewTransition } from "../layout-grid-helpers.ts";

export function usePhoneShellBehavior({
  notes,
  activeNoteId,
  selectNote,
  screen,
  setScreen,
  dockMode,
  setDockMode,
  editing,
  reviewing,
  reviewIsReviewing,
  sheetOpen,
  moreOpen,
  settingsOpen,
  taskBusy,
  onCommitAndBlur,
  onClearChrome
}: {
  notes: readonly NoteRecord[];
  activeNoteId: string;
  selectNote: (id: string) => void;
  screen: PhoneScreen;
  setScreen: (s: PhoneScreen) => void;
  dockMode: PhoneDockMode;
  setDockMode: (m: PhoneDockMode) => void;
  editing: boolean;
  reviewing: boolean;
  reviewIsReviewing: boolean;
  sheetOpen: boolean;
  moreOpen: boolean;
  settingsOpen: boolean;
  taskBusy: boolean;
  onCommitAndBlur: () => void;
  onClearChrome: () => void;
}) {
  const [typingHidden, setTypingHidden] = useState(false);
  const [readingIdle, setReadingIdle] = useState(false);
  const [scrolledDownTucked, setScrolledDownTucked] = useState(false);

  const typingTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const scrollStateRef = useRef({
    scrolled: false,
    tucked: false,
    accumulatedDelta: 0,
    lastScrollTop: 0
  });
  const edgeSwipeRef = useRef<{ x: number; y: number; time: number } | null>(null);

  useEffect(() => {
    if (reviewIsReviewing) {
      setDockMode("action");
      setTypingHidden(false);
    } else if (dockMode === "action") {
      setDockMode("primary");
    }
  }, [dockMode, reviewIsReviewing, setDockMode]);

  const handleTypingActivity = useCallback(() => {
    setTypingHidden(true);
    setReadingIdle(false);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      setTypingHidden(false);
    }, 1900);
  }, []);

  const revealIslands = useCallback(() => {
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    setTypingHidden(false);
    setReadingIdle(false);
  }, []);

  useEffect(() => {
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    const eligible = canIdleHideIslands({
      isMobile: true,
      editing,
      reviewing,
      dockMode,
      sheetOpen,
      popoverOpen: moreOpen,
      aiTaskActive: taskBusy,
      notesScreen: screen === "notes" || settingsOpen
    });
    if (!eligible) {
      setReadingIdle(false);
      return;
    }
    idleTimerRef.current = window.setTimeout(() => {
      setReadingIdle(true);
    }, IDLE_HIDE_DELAY_MS);
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [dockMode, editing, moreOpen, reviewing, screen, settingsOpen, sheetOpen, taskBusy]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, []);

  const handleStepNote = useCallback(
    (delta: -1 | 1) => {
      const nextId = stepNoteId(notes, activeNoteId, delta);
      if (!nextId || nextId === activeNoteId) return;
      revealIslands();
      runWithEditorViewTransition(() => {
        selectNote(nextId);
      });
    },
    [activeNoteId, notes, revealIslands, selectNote]
  );

  const navigateToNotes = useCallback(() => {
    onCommitAndBlur();
    revealIslands();
    onClearChrome();
    runWithEditorViewTransition(() => {
      setScreen("notes");
    });
  }, [onClearChrome, onCommitAndBlur, revealIslands, setScreen]);

  const navigateToEditor = useCallback(
    (noteId?: string) => {
      revealIslands();
      runWithEditorViewTransition(() => {
        if (noteId) selectNote(noteId);
        setScreen("editor");
      });
    },
    [revealIslands, selectNote, setScreen]
  );

  const islandVisibility = useMemo(
    () =>
      computeIslandVisibility({
        typingHidden,
        readingIdle,
        scrolledDownTucked,
        editing,
        sheetOpen,
        popoverOpen: moreOpen,
        reviewing,
        dockMode,
        notesScreen: screen === "notes",
        settingsOpen,
        aiTaskActive: taskBusy
      }),
    [
      dockMode,
      editing,
      moreOpen,
      readingIdle,
      reviewing,
      screen,
      scrolledDownTucked,
      settingsOpen,
      sheetOpen,
      taskBusy,
      typingHidden
    ]
  );

  const handleScroll = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      const next = nextIslandScrollState({
        ...scrollStateRef.current,
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        locked: editing || sheetOpen || moreOpen || taskBusy
      });
      scrollStateRef.current = next;
      setScrolledDownTucked(next.tucked);
      setReadingIdle(false);
    },
    [editing, moreOpen, sheetOpen, taskBusy]
  );

  const handleEdgeTouchStart = useCallback((clientX: number, clientY: number) => {
    edgeSwipeRef.current = { x: clientX, y: clientY, time: performance.now() };
  }, []);

  const handleEdgeTouchEnd = useCallback(
    (clientX: number, clientY: number) => {
      const start = edgeSwipeRef.current;
      edgeSwipeRef.current = null;
      if (!start || sheetOpen || moreOpen || reviewing) return;
      if (
        evaluateEdgeBackSwipe({
          startX: start.x,
          dx: clientX - start.x,
          dy: clientY - start.y,
          viewportWidth: window.innerWidth,
          elapsedMs: performance.now() - start.time
        })
      ) {
        navigateToNotes();
      }
    },
    [moreOpen, navigateToNotes, reviewing, sheetOpen]
  );

  return {
    typingHidden,
    setTypingHidden,
    setReadingIdle,
    islandVisibility,
    handleTypingActivity,
    revealIslands,
    handleStepNote,
    navigateToNotes,
    navigateToEditor,
    handleScroll,
    handleEdgeTouchStart,
    handleEdgeTouchEnd
  };
}
