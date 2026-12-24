import { useSyncExternalStore } from "react";
import { dayNamed, dayOfDailyNote } from "@kushi/core/core/daily-notes/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { useSettingsShown } from "../settings/vault-settings.ts";
import { useVaultListing } from "./vault-listing.ts";

/** The day whose daily note (每日筆記) the note at `path` is; undefined for any other note, or while that is not known. */
export const useDailyNoteDay = (path: NotePath): Day | undefined => {
  // The settings are read only for a note that could be one.
  const { dailyNotesFolder } = useSettingsShown(dayNamed(path) !== undefined);
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribe, listing.files);
  if (dailyNotesFolder === undefined) return undefined;
  return dayOfDailyNote(
    path,
    dailyNotesFolder,
    (files?.targets ?? []).map((target) => target.path),
  );
};
