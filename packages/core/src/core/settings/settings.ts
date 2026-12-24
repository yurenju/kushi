import { LAST_MOMENT } from "../../lib/moment/index.ts";
import type { DailyNotesSubfolders } from "../daily-notes/index.ts";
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
    /** The folders new daily notes go into below it; undefined while none was chosen, which is as `none`. */
    readonly subfolders: DailyNotesSubfolders | undefined;
    /** The note new daily notes start from (範本); undefined while they start blank. */
    readonly template: NotePath | undefined;
    readonly unknown: UnknownFields;
  };
  readonly unknown: UnknownFields;
};

/** A vault whose settings were never changed, with no settings file. */
export const emptySettingsFile: SettingsFile = {
  changedAt: new Date(0).toISOString(),
  dailyNotes: { folder: undefined, subfolders: undefined, template: undefined, unknown: {} },
  unknown: {},
};

/**
 * `file` with `change` made to its daily notes at `at`, or just after its
 * last change when the clock is behind: a change made on top of another is
 * always the later one, up to the last moment there is a way to write.
 */
const changeDailyNotes = (
  file: SettingsFile,
  change: Partial<SettingsFile["dailyNotes"]>,
  at: Date,
): SettingsFile => ({
  ...file,
  changedAt: new Date(
    Math.min(Math.max(at.getTime(), Date.parse(file.changedAt) + 1), LAST_MOMENT),
  ).toISOString(),
  dailyNotes: { ...file.dailyNotes, ...change },
});

/** `file` with the daily notes in `folder` (undefined: in none), as changed at `at`. */
export const changeDailyNotesFolder = (
  file: SettingsFile,
  folder: NotePath | undefined,
  at: Date,
): SettingsFile => changeDailyNotes(file, { folder }, at);

/** `file` with new daily notes going into `subfolders`, as changed at `at`. */
export const changeDailyNotesSubfolders = (
  file: SettingsFile,
  subfolders: DailyNotesSubfolders,
  at: Date,
): SettingsFile => changeDailyNotes(file, { subfolders }, at);

/** `file` with new daily notes starting from the note at `template` (undefined: blank), as changed at `at`. */
export const changeDailyNotesTemplate = (
  file: SettingsFile,
  template: NotePath | undefined,
  at: Date,
): SettingsFile => changeDailyNotes(file, { template }, at);
