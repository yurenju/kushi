/**
 * The page's light or dark theme. With nothing stored, the page follows the
 * system (`prefers-color-scheme`); a viewer's override is kept in localStorage
 * and set as `data-theme` on `<html>`, which tokens.css reads.
 *
 * index.html applies the stored override before first paint with its own
 * copy of the key; keep the two in sync.
 */
import { readSetting, writeSetting } from "../storage/local-settings.ts";

export const THEME_STORAGE_KEY = "kushi-theme";

export type Theme = "light" | "dark";

/** What the person chose: a theme, or to follow the system's (跟隨系統). */
export type ThemeChoice = Theme | "system";

const isTheme = (value: unknown): value is Theme => value === "light" || value === "dark";

const darkQuery = () => matchMedia("(prefers-color-scheme: dark)");

const systemTheme = (): Theme => (darkQuery().matches ? "dark" : "light");

/** The stored override, or undefined when there is none or storage is unavailable. */
const storedTheme = (): Theme | undefined => {
  const stored = readSetting(THEME_STORAGE_KEY);
  return isTheme(stored) ? stored : undefined;
};

/**
 * Stores the override, or removes it. Without storage the choice is only
 * not remembered across loads; the theme still applies.
 */
const storeTheme = (theme: Theme | undefined): void => writeSetting(THEME_STORAGE_KEY, theme);

const setOverride = (theme: Theme | undefined): void => {
  const { dataset } = document.documentElement;
  if (theme === undefined) delete dataset["theme"];
  else dataset["theme"] = theme;
};

/** What is chosen now: the override on `<html>`, or to follow the system. */
export const themeChoice = (): ThemeChoice => {
  const override = document.documentElement.dataset["theme"];
  return isTheme(override) ? override : "system";
};

/**
 * Applies `choice` now and remembers it. A theme chosen stays, even while the
 * system's is the same one today.
 */
export const chooseTheme = (choice: ThemeChoice): void => {
  const override = choice === "system" ? undefined : choice;
  storeTheme(override);
  setOverride(override);
};

/** The theme on screen now: the one chosen, or else the system's. */
export const themeInEffect = (): Theme => {
  const choice = themeChoice();
  return choice === "system" ? systemTheme() : choice;
};

/**
 * Switches to the opposite of the theme on screen. Switching back to the
 * system's theme drops the override, so the page follows the system again
 * rather than staying pinned to a theme that happens to match it today.
 */
export const toggleTheme = (): void => {
  const target: Theme = themeInEffect() === "dark" ? "light" : "dark";
  chooseTheme(target === systemTheme() ? "system" : target);
};

/**
 * Applies here what is chosen in another tab, on whatever page this one is.
 * Returns the function that stops it.
 */
export const followOtherTabs = (): (() => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) setOverride(storedTheme());
  };
  addEventListener("storage", onStorage);
  return () => removeEventListener("storage", onStorage);
};

/**
 * Calls `onChange` whenever the theme in effect may have changed: the
 * override on `<html>`, or the system theme. Returns the unsubscribe function.
 */
export const subscribeToTheme = (onChange: () => void): (() => void) => {
  const attributes = new MutationObserver(onChange);
  attributes.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  const query = darkQuery();
  query.addEventListener("change", onChange);
  return () => {
    attributes.disconnect();
    query.removeEventListener("change", onChange);
  };
};
