/** Follow the visible part of the screen while editing a dialog or an inline logger. */
export function followLoggerViewport(logger: HTMLElement, content: HTMLElement): () => void {
  const doc = content.ownerDocument;
  const win = doc?.defaultView;
  if (!win) return () => {};
  const embedded = logger.classList.contains("temperans-embedded-log-modal");
  const fields = "input, textarea, [contenteditable=true]";
  const viewport = win.visualViewport;
  const keyboard = (win.navigator as Navigator & {
    virtualKeyboard?: EventTarget & { boundingRect: DOMRectReadOnly };
  }).virtualKeyboard;
  let initialHeight: number;
  let pane: HTMLElement | null = null;
  let frame: number | undefined;
  let listeners: AbortController | undefined;
  const clearLayout = () => {
    logger.classList.remove("is-keyboard-open");
    logger.style.removeProperty("--temperans-keyboard-height");
    logger.style.removeProperty("--temperans-keyboard-top");
    logger.style.removeProperty("--temperans-keyboard-inset");
  };
  const reset = () => {
    listeners?.abort();
    listeners = undefined;
    if (frame !== undefined) win.cancelAnimationFrame(frame);
    frame = undefined;
    clearLayout();
  };
  const update = () => {
    frame = undefined;
    const active = doc.activeElement;
    if (!content.isConnected || !active || !content.contains(active) || !active.matches(fields)) return reset();

    // A keyboard may shrink the layout, pan a zoomed viewport, or only report an inset.
    // Use the nearest boundary so the same keyboard is never subtracted twice.
    const top = viewport?.offsetTop ?? 0;
    const rect = keyboard?.boundingRect;
    const inset = parseFloat(win.getComputedStyle(doc.body).getPropertyValue("--keyboard-height")) || 0;
    const bottom = Math.min(
      top + (viewport?.height ?? win.innerHeight),
      rect?.height ? rect.top : Infinity,
      Math.max(initialHeight, win.innerHeight) - inset
    );
    const height = bottom - top;
    if (height <= 0) return;
    const constrained = height < win.innerHeight - 1 || initialHeight - win.innerHeight > 100;
    if (!constrained) {
      clearLayout();
    } else if (embedded) {
      // The host may already have shortened the note pane. Only compensate for overlap.
      const bounds = pane?.getBoundingClientRect();
      const covered = Math.min(win.innerHeight, bounds?.bottom ?? Infinity) - bottom;
      logger.style.setProperty("--temperans-keyboard-inset", Math.max(0, covered) + "px");
      logger.style.setProperty("--temperans-keyboard-top", Math.max(0, top - (bounds?.top ?? 0)) + "px");
    } else {
      logger.classList.add("is-keyboard-open");
      logger.style.setProperty("--temperans-keyboard-height", Math.max(0, height - 16) + "px");
      logger.style.setProperty("--temperans-keyboard-top", top + 8 + "px");
    }
    active.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  };
  const schedule = () => {
    if (frame === undefined) frame = win.requestAnimationFrame(update);
  };
  const start = () => {
    if (!doc.activeElement?.matches(fields)) return;
    if (!listeners) {
      initialHeight = win.innerHeight;
      listeners = new win.AbortController();
      const { signal } = listeners;
      content.addEventListener("focusout", schedule, { signal });
      win.addEventListener("resize", schedule, { signal });
      viewport?.addEventListener("resize", schedule, { signal });
      viewport?.addEventListener("scroll", schedule, { signal });
      keyboard?.addEventListener("geometrychange", schedule, { signal });
      const insets = new win.MutationObserver(schedule);
      for (const el of [doc.documentElement, doc.body]) {
        insets.observe(el, { attributeFilter: ["style"] });
      }
      // A note can be unloaded or re-rendered without sending a blur event.
      const resize = new win.ResizeObserver(schedule);
      resize.observe(content);
      if (embedded) {
        pane = logger.parentElement;
        while (pane && !/^(auto|scroll)$/.test(win.getComputedStyle(pane).overflowY)) pane = pane.parentElement;
        if (pane) resize.observe(pane);
      }
      signal.addEventListener("abort", () => {
        insets.disconnect();
        resize.disconnect();
      });
    }
    schedule();
  };
  content.addEventListener("focusin", start);
  return () => {
    content.removeEventListener("focusin", start);
    reset();
  };
}
