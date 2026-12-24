import { LAST_MOMENT } from "../../lib/moment/index.ts";
import type { NotePath } from "../vault/index.ts";

/** Fields of the file this version does not know: kept as they are, and written back. */
type UnknownFields = Readonly<Record<string, unknown>>;

/** What the settings file (`.kushi/settings.json`) holds: the settings that go with the vault, not the device. */
export type SettingsFile = {
  /** When any of it was last changed, in ISO 8601: of two files, the later is the one that counts. */
  readonly changedAt: string;
  readonly dailyNotes: {
    /** The folder the daily notes (每日筆記) are in; undefined while there is none. */
    readonly folder: NotePath | undefined;
    readonly unknown: UnknownFields;
  };
  readonly unknown: UnknownFields;
};

/** A vault whose settings were never changed, with no settings file. */
export const emptySettingsFile: SettingsFile = {
  changedAt: new Date(0).toISOString(),
  dailyNotes: { folder: undefined, unknown: {} },
  unknown: {},
};

/**
 * `file` with the daily notes in `folder` (undefined: in none), changed at
 * `at`, or just after its last change when the clock is behind: a change
 * made on top of another is always the later one, up to the last moment
 * there is a way to write.
 */
export const changeDailyNotesFolder = (
  file: SettingsFile,
  folder: NotePath | undefined,
  at: Date,
): SettingsFile => ({
  ...file,
  changedAt: new Date(
    Math.min(Math.max(at.getTime(), Date.parse(file.changedAt) + 1), LAST_MOMENT),
  ).toISOString(),
  dailyNotes: { ...file.dailyNotes, folder },
});
