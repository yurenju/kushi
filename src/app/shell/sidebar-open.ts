/**
 * Whether the sidebar is open, kept in localStorage so the app opens the
 * way it was left. Open the first time (AppShell in docs/design-system.md).
 */
import { useCallback, useState } from "react";
import { match, tryCatch } from "../../lib/result/index.ts";

const SIDEBAR_STORAGE_KEY = "kushi-sidebar";

/** localStorage threw: site data is blocked, or the quota is full. */
class StorageUnavailable {
  readonly _tag = "StorageUnavailable";
  constructor(readonly cause: unknown) {}
}

/** The stored state; open when nothing is stored or storage is unavailable. */
const storedOpen = (): boolean =>
  match(
    tryCatch(
      () => localStorage.getItem(SIDEBAR_STORAGE_KEY),
      (cause) => new StorageUnavailable(cause),
    ),
    {
      Ok: ({ value }) => value !== "closed",
      Err: () => true,
    },
  );

/** Without storage the state is only not remembered across loads. */
const storeOpen = (open: boolean): void => {
  tryCatch(
    () => localStorage.setItem(SIDEBAR_STORAGE_KEY, open ? "open" : "closed"),
    (cause) => new StorageUnavailable(cause),
  );
};

/** The sidebar's state and a way to flip it, remembered across loads. */
export const useSidebarOpen = (): readonly [boolean, () => void] => {
  const [open, setOpen] = useState(storedOpen);
  const toggle = useCallback(() => {
    setOpen((was) => {
      storeOpen(!was);
      return !was;
    });
  }, []);
  return [open, toggle];
};
