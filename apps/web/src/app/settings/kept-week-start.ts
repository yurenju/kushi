/**
 * The day weeks start on (一週從哪天開始) in a vault, as this device last
 * read it from the vault's settings, kept in localStorage: weeks are drawn
 * from it until the settings are read again, so that they do not change as
 * they come on screen.
 */
import {
  DEFAULT_WEEK_START,
  WEEK_STARTS,
  type WeekStartsOn,
} from "@kushi/core/core/tasks/index.ts";
import { readSetting, writeOfVault } from "../storage/local-settings.ts";

const storageKey = (vaultName: string) => `kushi-week-start:${vaultName}`;

/** What was last read in the vault `vaultName`; `DEFAULT_WEEK_START` when it never was. */
export const keptWeekStart = (vaultName: string): WeekStartsOn => {
  const stored = readSetting(storageKey(vaultName));
  return WEEK_STARTS.find((each) => each === stored) ?? DEFAULT_WEEK_START;
};

/** Keeps `startsOn` for the next time, if it is not what is kept. */
export const keepWeekStart = (vaultName: string, startsOn: WeekStartsOn): void => {
  if (keptWeekStart(vaultName) === startsOn) return;
  writeOfVault(vaultName, storageKey(vaultName), startsOn);
};
