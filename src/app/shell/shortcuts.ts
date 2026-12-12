import { useEffect } from "react";

/** Whether the app runs on an Apple platform, where Cmd takes the role of Ctrl. */
const isApple = (): boolean => /Mac|iPhone|iPad/.test(navigator.userAgent);

/**
 * Whether the key belongs to an IME composition: shortcuts wait until it
 * ends (docs/agents/editor-input.md).
 */
const isComposing = (event: KeyboardEvent): boolean => event.isComposing || event.keyCode === 229;

/** ⌘\ on macOS, Ctrl+\ elsewhere, with no other modifier. */
const isSidebarShortcut = (event: KeyboardEvent): boolean => {
  const command = isApple() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  return (
    command &&
    !event.altKey &&
    !event.shiftKey &&
    (event.code === "Backslash" || event.key === "\\")
  );
};

/** Opens or closes the sidebar on ⌘\ or Ctrl+\, wherever the focus is. */
export const useSidebarShortcut = (toggle: () => void): void => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event) || !isSidebarShortcut(event)) return;
      event.preventDefault();
      toggle();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [toggle]);
};
