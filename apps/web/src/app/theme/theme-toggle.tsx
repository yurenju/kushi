import { useSyncExternalStore } from "react";
import { subscribeToTheme, themeInEffect, toggleTheme } from "./theme.ts";
import { themeMessages } from "./theme.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * A quiet icon button that switches between the light and dark theme.
 * It is pressed while the dark theme is on screen.
 */
export const ThemeToggle = () => {
  const theme = useSyncExternalStore(subscribeToTheme, themeInEffect);
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={t(themeMessages.dark)}
      aria-pressed={theme === "dark"}
      onClick={toggleTheme}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 2a6 6 0 0 1 0 12Z" fill="currentColor" />
      </svg>
    </button>
  );
};
