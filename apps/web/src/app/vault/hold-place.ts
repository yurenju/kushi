/**
 * Holding a note where it was left while its page settles: the router
 * scrolls each page it comes to to its top, a browser restores its own idea
 * of where the page was, and what is above the text, or an image in it, may
 * come later and push it down.
 */

/** How long a page takes to settle, at most, in milliseconds. */
const SETTLES_MS = 1000;

const BY_THE_PERSON = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** Calls `listener` whenever the person does something that may scroll or edit. Returns a function that stops it. */
export const onPersonActs = (listener: () => void): (() => void) => {
  const options = { capture: true, passive: true };
  for (const type of BY_THE_PERSON) window.addEventListener(type, listener, options);
  return () => {
    for (const type of BY_THE_PERSON) window.removeEventListener(type, listener, options);
  };
};

/**
 * Has `show` put the note in `host` where it is to be, now and after
 * whatever moves it, until the person does something, or the page has had
 * time to settle. Returns a function that lets go.
 */
export const holdPlace = (host: HTMLElement, show: () => void): (() => void) => {
  show();
  const options = { capture: true, passive: true };
  document.addEventListener("scroll", show, options);
  const resized = new ResizeObserver(show);
  resized.observe(host);
  const page = host.closest("main");
  if (page !== null) resized.observe(page);
  const letGo = () => {
    document.removeEventListener("scroll", show, options);
    resized.disconnect();
    stopListening();
    clearTimeout(timer);
  };
  const stopListening = onPersonActs(letGo);
  const timer = setTimeout(letGo, SETTLES_MS);
  return letGo;
};

/**
 * Calls `then` once `host` is on screen, at once when it is, and before it is
 * drawn when it comes later. Returns a function that calls it off, or stops
 * what it began.
 */
export const onceOnScreen = (host: HTMLElement, then: () => () => void): (() => void) => {
  if (host.checkVisibility()) return then();
  let stop: (() => void) | undefined;
  // It has no size while a pane around it is hidden.
  const resized = new ResizeObserver(() => {
    if (stop !== undefined || !host.checkVisibility()) return;
    resized.disconnect();
    stop = then();
  });
  resized.observe(host);
  return () => {
    resized.disconnect();
    stop?.();
  };
};
