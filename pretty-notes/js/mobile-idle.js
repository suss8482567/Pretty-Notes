import { IDLE_HIDE_DELAY_MS } from "./island-motion-math.js";

/**
 * Gently hides both top and bottom mobile islands after a calm reading pause
 * and wakes them immediately on any user interaction (tap, scroll, key, focus).
 */
export function createMobileIdleController({
  topbarEl,
  dockEl,
  delayMs = IDLE_HIDE_DELAY_MS,
  canHide = () => false,
  onWake = () => {},
  onIdleChange = () => {}
}) {
  let idle = false;
  let timerId = null;

  const applyIdle = (nextIdle) => {
    const val = Boolean(nextIdle);
    if (idle === val) return;
    idle = val;
    const attr = val ? "true" : "false";
    if (topbarEl) topbarEl.dataset.idle = attr;
    if (dockEl) dockEl.dataset.idle = attr;
    onIdleChange(val);
  };

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const schedule = () => {
    clearTimer();
    if (!canHide()) return;
    timerId = setTimeout(() => {
      timerId = null;
      if (canHide()) {
        applyIdle(true);
      }
    }, delayMs);
  };

  const wake = ({ reschedule = true } = {}) => {
    const wasIdle = idle;
    if (wasIdle) {
      applyIdle(false);
      onWake();
    }
    if (reschedule) {
      schedule();
    } else {
      clearTimer();
    }
  };

  const sync = () => {
    if (!canHide()) {
      wake({ reschedule: false });
      return;
    }
    if (!idle && timerId === null) {
      schedule();
    }
  };

  // Capture-phase passive listeners ensure waking works even when tapping empty reading canvas
  // without intercepting or blocking the user's actual interaction.
  const onActivity = () => wake({ reschedule: true });
  const events = ["pointerdown", "touchstart", "wheel", "keydown", "scroll"];
  for (const type of events) {
    document.addEventListener(type, onActivity, { capture: true, passive: true });
  }

  // Defer initial timer one tick so caller module bindings (media queries/state) finish initializing.
  const initTimerId = setTimeout(() => schedule(), 0);

  return {
    wake,
    sync,
    isIdle: () => idle,
    destroy() {
      clearTimeout(initTimerId);
      clearTimer();
      for (const type of events) {
        document.removeEventListener(type, onActivity, { capture: true });
      }
    }
  };
}
