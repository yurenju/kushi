/**
 * The page's light or dark theme. With nothing stored, the page follows the
 * system (`prefers-color-scheme`); a viewer's override is kept in localStorage
 * and set as `data-theme` on `<html>`, which tokens.css reads.
 *
 * index.html applies the stored override before first paint with its own
 * copy of the key; keep the two in sync.
 */
import { match, tryCatch } from "../../lib/result/index.ts";

export const THEME_STORAGE_KEY = "kushi-theme";

export type Theme = "light" | "dark";

const isTheme = (value: unknown): value is Theme => value === "light" || value === "dark";

const darkQuery = () => matchMedia("(prefers-color-scheme: dark)");

const systemTheme = (): Theme => (darkQuery().matches ? "dark" : "light");

/** localStorage threw: site data is blocked, or the quota is full. */
class StorageUnavailable {
  readonly _tag = "StorageUnavailable";
  constructor(readonly cause: unknown) {}
}

/** The stored override, or undefined when there is none or storage is unavailable. */
const storedTheme = (): Theme | undefined =>
  match(
    tryCatch(
      () => localStorage.getItem(THEME_STORAGE_KEY),
      (cause) => new StorageUnavailable(cause),
    ),
    {
      Ok: ({ value }) => (isTheme(value) ? value : undefined),
      Err: () => undefined,
    },
  );

/**
 * Stores the override, or removes it. Without storage the choice is only
 * not remembered across loads; the theme still applies.
 */
const storeTheme = (theme: Theme | undefined): void => {
  tryCatch(
    () =>
      theme === undefined
        ? localStorage.removeItem(THEME_STORAGE_KEY)
        : localStorage.setItem(THEME_STORAGE_KEY, theme),
    (cause) => new StorageUnavailable(cause),
  );
};

const setOverride = (theme: Theme | undefined): void => {
  const { dataset } = document.documentElement;
  if (theme === undefined) delete dataset["theme"];
  else dataset["theme"] = theme;
};

/** The theme on screen now: the override on `<html>`, or else the system's. */
export const themeInEffect = (): Theme => {
  const override = document.documentElement.dataset["theme"];
  return isTheme(override) ? override : systemTheme();
};

/**
 * Switches to the opposite of the theme on screen. Switching back to the
 * system's theme drops the override, so the page follows the system again
 * rather than staying pinned to a theme that happens to match it today.
 */
export const toggleTheme = (): void => {
  const target: Theme = themeInEffect() === "dark" ? "light" : "dark";
  const override = target === systemTheme() ? undefined : target;
  storeTheme(override);
  setOverride(override);
};

/**
 * Calls `onChange` whenever the theme in effect may have changed: the
 * override on `<html>`, the system theme, or the stored override in another
 * tab (which is applied here too). Returns the unsubscribe function.
 */
export const subscribeToTheme = (onChange: () => void): (() => void) => {
  const attributes = new MutationObserver(onChange);
  attributes.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  const query = darkQuery();
  query.addEventListener("change", onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) setOverride(storedTheme());
  };
  addEventListener("storage", onStorage);
  return () => {
    attributes.disconnect();
    query.removeEventListener("change", onChange);
    removeEventListener("storage", onStorage);
  };
};
