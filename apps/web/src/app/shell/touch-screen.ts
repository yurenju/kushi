import { useLayoutEffect, useSyncExternalStore } from "react";
import { readSetting, writeSetting } from "../storage/local-settings.ts";

const query = matchMedia("(pointer: coarse)");

/**
 * Whether the browser says the main pointer is a finger, at this moment,
 * however wide the window. For what depends on the device itself, such as a
 * keyboard on the screen or its way to choose a date; what is sized for a finger follows `data-touch`.
 */
export const onTouchScreen = (): boolean => query.matches;

const POINTING_STORAGE_KEY = "kushi-pointing";

/** What the person says they point with on this device (操作方式): a finger, a mouse, or what the browser says. */
export type Pointing = "auto" | "touch" | "mouse";

const storedPointing = (): Pointing => {
  const stored = readSetting(POINTING_STORAGE_KEY);
  return stored === "touch" || stored === "mouse" ? stored : "auto";
};

// Kept here too: without storage a choice still applies, until the app is closed.
let chosen = storedPointing();

const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};
query.addEventListener("change", tell);
// Chosen in another tab, it applies in this one too.
addEventListener("storage", ({ key }) => {
  if (key !== POINTING_STORAGE_KEY && key !== null) return;
  chosen = storedPointing();
  tell();
});

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

const pointing = (): Pointing => chosen;

/** What is chosen now, followed as it changes. */
export const usePointing = (): Pointing => useSyncExternalStore(subscribe, pointing);

/** Applies `choice` now and remembers it on this device. */
export const choosePointing = (choice: Pointing): void => {
  chosen = choice;
  writeSetting(POINTING_STORAGE_KEY, choice === "auto" ? undefined : choice);
  tell();
};

/**
 * Whether the app is laid out for a finger now. The browser alone cannot be
 * relied on: a Surface without its keyboard says there is nothing but a
 * finger, whatever mouse is connected, so the person can say otherwise.
 */
const forTouch = (): boolean => (chosen === "auto" ? onTouchScreen() : chosen === "touch");

/** Whether the app is laid out for a finger now; renders again as that changes. */
export const useForTouch = (): boolean => useSyncExternalStore(subscribe, forTouch);

/** Has `data-touch` on the root while the app is laid out for a finger, for the touch sizes in CSS. */
export const useTouchSizes = (): void => {
  const touch = useForTouch();
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-touch", touch);
    return () => root.removeAttribute("data-touch");
  }, [touch]);
};
