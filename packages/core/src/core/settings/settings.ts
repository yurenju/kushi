import { LAST_MOMENT } from "../../lib/moment/index.ts";
import type { DailyNotesSubfolders } from "../daily-notes/index.ts";
import type { MaxEdge } from "../images/index.ts";
import { noPublishing, type PublishingSettings } from "../publishing/index.ts";
import type { WeekStartsOn } from "../tasks/index.ts";
import { type Moved, type NotePath, pathAfter } from "../vault/index.ts";

/** Fields of the file this version does not know: kept as they are, and written back. */
type UnknownFields = Readonly<Record<string, unknown>>;

/** The vault's top level, where a folder is chosen to put others in: `/`, which is no path. */
export const VAULT_TOP = "/";

/** A folder to put others in, or the vault's top level. */
export type FolderPlace = NotePath | typeof VAULT_TOP;

/** The folder at `place`; undefined for the vault's top level, as `childPath` and others take it. */
export const folderAtPlace = (place: FolderPlace): NotePath | undefined =>
  place === VAULT_TOP ? undefined : place;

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
  readonly taskFolders: {
    /** Where the folders made for tasks (任務的目錄) go; undefined while nowhere was chosen. */
    readonly folder: FolderPlace | undefined;
    /** The note a new main note (主筆記) starts from (範本); undefined while they start blank. */
    readonly template: NotePath | undefined;
    readonly unknown: UnknownFields;
  };
  /** Where and how its notes are published (發布). */
  readonly publishing: PublishingSettings;
  readonly images: {
    /** The most pixels on the longer side of an image converted to WebP (轉成 WebP); undefined while none was chosen. */
    readonly maxEdge: MaxEdge | undefined;
    readonly unknown: UnknownFields;
  };
  /** The day weeks start on (一週從哪天開始); undefined while none was chosen. */
  readonly weekStartsOn: WeekStartsOn | undefined;
  readonly unknown: UnknownFields;
};

/** A vault whose settings were never changed, with no settings file. */
export const emptySettingsFile: SettingsFile = {
  changedAt: new Date(0).toISOString(),
  dailyNotes: { folder: undefined, subfolders: undefined, template: undefined, unknown: {} },
  taskFolders: { folder: undefined, template: undefined, unknown: {} },
  publishing: noPublishing,
  images: { maxEdge: undefined, unknown: {} },
  weekStartsOn: undefined,
  unknown: {},
};

/**
 * `file` with `change` made to it at `at`, or just after its
 * last change when the clock is behind: a change made on top of another is
 * always the later one, up to the last moment there is a way to write.
 */
const changed = (
  file: SettingsFile,
  change: {
    readonly dailyNotes?: Partial<SettingsFile["dailyNotes"]>;
    readonly taskFolders?: Partial<SettingsFile["taskFolders"]>;
    readonly publishing?: Partial<PublishingSettings>;
    readonly images?: Partial<SettingsFile["images"]>;
    readonly weekStartsOn?: WeekStartsOn;
  },
  at: Date,
): SettingsFile => ({
  ...file,
  changedAt: new Date(
    Math.min(Math.max(at.getTime(), Date.parse(file.changedAt) + 1), LAST_MOMENT),
  ).toISOString(),
  dailyNotes: { ...file.dailyNotes, ...change.dailyNotes },
  taskFolders: { ...file.taskFolders, ...change.taskFolders },
  publishing: { ...file.publishing, ...change.publishing },
  images: { ...file.images, ...change.images },
  weekStartsOn: change.weekStartsOn ?? file.weekStartsOn,
});

/** `file` with the daily notes in `folder` (undefined: in none), as changed at `at`. */
export const changeDailyNotesFolder = (
  file: SettingsFile,
  folder: NotePath | undefined,
  at: Date,
): SettingsFile => changed(file, { dailyNotes: { folder } }, at);

/** `file` with new daily notes going into `subfolders`, as changed at `at`. */
export const changeDailyNotesSubfolders = (
  file: SettingsFile,
  subfolders: DailyNotesSubfolders,
  at: Date,
): SettingsFile => changed(file, { dailyNotes: { subfolders } }, at);

/** `file` with new daily notes starting from the note at `template` (undefined: blank), as changed at `at`. */
export const changeDailyNotesTemplate = (
  file: SettingsFile,
  template: NotePath | undefined,
  at: Date,
): SettingsFile => changed(file, { dailyNotes: { template } }, at);

/** `file` with the folders made for tasks going into `folder` (undefined: none is chosen), as changed at `at`. */
export const changeTaskFoldersFolder = (
  file: SettingsFile,
  folder: FolderPlace | undefined,
  at: Date,
): SettingsFile => changed(file, { taskFolders: { folder } }, at);

/** `file` with new main notes starting from the note at `template` (undefined: blank), as changed at `at`. */
export const changeTaskFoldersTemplate = (
  file: SettingsFile,
  template: NotePath | undefined,
  at: Date,
): SettingsFile => changed(file, { taskFolders: { template } }, at);

/** `file` with `publishing` in how its notes are published (發布), as changed at `at`. */
export const changePublishing = (
  file: SettingsFile,
  publishing: Partial<PublishingSettings>,
  at: Date,
): SettingsFile => changed(file, { publishing }, at);

/** `file` with images converted to WebP `maxEdge` pixels long at most, as changed at `at`. */
export const changeMaxEdge = (file: SettingsFile, maxEdge: MaxEdge, at: Date): SettingsFile =>
  changed(file, { images: { maxEdge } }, at);

/** `file` with weeks starting on `weekStartsOn`, as changed at `at`. */
export const changeWeekStartsOn = (
  file: SettingsFile,
  weekStartsOn: WeekStartsOn,
  at: Date,
): SettingsFile => changed(file, { weekStartsOn }, at);

/**
 * `file` with its paths, the folders and the templates, following what was
 * `moved`, as one change made at `at`; `file` itself when they are not
 * among it.
 */
export const followMoves = (file: SettingsFile, moved: Moved, at: Date): SettingsFile => {
  const after = (path: NotePath | undefined) =>
    path === undefined ? undefined : pathAfter(path, moved);
  const { dailyNotes, taskFolders } = file;
  const { folder } = taskFolders;
  const now = {
    dailyNotes: { folder: after(dailyNotes.folder), template: after(dailyNotes.template) },
    taskFolders: {
      folder: folder === VAULT_TOP ? folder : after(folder),
      template: after(taskFolders.template),
    },
  };
  const isSame =
    now.dailyNotes.folder === dailyNotes.folder &&
    now.dailyNotes.template === dailyNotes.template &&
    now.taskFolders.folder === folder &&
    now.taskFolders.template === taskFolders.template;
  return isSame ? file : changed(file, now, at);
};
