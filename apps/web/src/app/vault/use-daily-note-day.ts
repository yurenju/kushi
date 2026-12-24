import { useMemo, useSyncExternalStore } from "react";
import { dayNamed, dayOfDailyNote } from "@kushi/core/core/daily-notes/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { useReadSettings, useSettingsShown } from "../settings/vault-settings.ts";
import { useVaultListing } from "./vault-listing.ts";

/** The day whose daily note (每日筆記) the note at `path` is; undefined for any other note, or while that is not known. */
export const useDailyNoteDay = (path: NotePath | undefined): Day | undefined => {
  const couldBe = path !== undefined && dayNamed(path) !== undefined;
  // The settings are read only for a note that could be one.
  useReadSettings(couldBe);
  const { dailyNotesFolder: folder, subfolders } = useSettingsShown();
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribe, listing.files);
  return useMemo(() => {
    // Not listed yet, there may be another note for the day before this one.
    if (!couldBe || folder === undefined || files === undefined) return undefined;
    return dayOfDailyNote(
      path,
      folder,
      subfolders,
      files.targets.map((target) => target.path),
    );
  }, [couldBe, path, folder, subfolders, files]);
};
