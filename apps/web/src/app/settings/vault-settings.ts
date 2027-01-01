import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import {
  changeDailyNotesFolder,
  changeDailyNotesSubfolders,
  changeDailyNotesTemplate,
  changeMaxEdge,
  changePublishing,
  changeTaskFoldersFolder,
  changeTaskFoldersTemplate,
  changeWeekStartsOn,
  emptySettingsFile,
  type FolderPlace,
  followMoves,
  NewerSettingsFile,
  parseSettingsFile,
  type SettingsFile,
  settingsPath,
  UnreadableSettingsFile,
  writeSettingsFile,
} from "@kushi/core/core/settings/index.ts";
import { DEFAULT_MAX_EDGE, type MaxEdge } from "@kushi/core/core/images/index.ts";
import { noPublishing, type PublishingSettings } from "@kushi/core/core/publishing/index.ts";
import type { DailyNotesSubfolders } from "@kushi/core/core/daily-notes/index.ts";
import { DEFAULT_WEEK_START, type WeekStartsOn } from "@kushi/core/core/tasks/index.ts";
import type { FileVersion, Moved, NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import { match, panic } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import type { Notices } from "../notice/notices.ts";
import { keepWeekStart, keptWeekStart } from "./kept-week-start.ts";
import { settingsMessages } from "./settings.messages.ts";

/** Why the settings that go with the vault are not known, and cannot be changed, now. */
export type SettingsOff =
  /** Not read yet. */
  | { readonly _tag: "NotRead" }
  /** The vault could not give the file: offline, say. Never taken for a vault with no settings. */
  | { readonly _tag: "ReadFailed" }
  | NewerSettingsFile
  | UnreadableSettingsFile;

export type SettingsShown = {
  /** The folder the daily notes (每日筆記) are in; undefined while there is none, or it is not known. */
  readonly dailyNotesFolder: NotePath | undefined;
  /** The folders new daily notes go into below that; `none` too while that is not known. */
  readonly subfolders: DailyNotesSubfolders;
  /** The note new daily notes start from (範本); undefined while there is none, or it is not known. */
  readonly template: NotePath | undefined;
  /** Where the folders made for tasks (任務的目錄) go; undefined while nowhere is chosen, or it is not known. */
  readonly taskFolder: FolderPlace | undefined;
  /** The note new main notes (主筆記) start from; undefined while there is none, or it is not known. */
  readonly taskTemplate: NotePath | undefined;
  /** Where and how notes are published (發布); `noPublishing` too while it is not known. */
  readonly publishing: PublishingSettings;
  /** How large images converted to WebP (轉成 WebP) are at most; `DEFAULT_MAX_EDGE` too while it is not known. */
  readonly maxEdge: MaxEdge;
  /** The day weeks start on (一週從哪天開始); while it is not known, what this device last knew it to be. */
  readonly weekStartsOn: WeekStartsOn;
  /** Undefined while they can be changed. */
  readonly off: SettingsOff | undefined;
};

/**
 * The settings that go with the open vault (`.kushi/settings.json`), for all
 * that uses or changes them: one reading of the file, one way to write it.
 * What is shown is always what the file has. The file is made with the
 * first change, never before.
 */
export type VaultSettings = {
  readonly getSnapshot: () => SettingsShown;
  readonly subscribe: (listener: () => void) => () => void;
  /** Reads the file again. Resolves once `getSnapshot` tells. */
  readonly read: () => Promise<void>;
  /**
   * Has the daily notes in `folder`, or in none. Resolves once that is
   * written; when it cannot be, a notice says so and nothing changes.
   */
  readonly setDailyNotesFolder: (folder: NotePath | undefined) => Promise<void>;
  /** Has new daily notes go into `subfolders`, as `setDailyNotesFolder` does. */
  readonly setSubfolders: (subfolders: DailyNotesSubfolders) => Promise<void>;
  /** Has new daily notes start from the note at `template`, or blank, as `setDailyNotesFolder` does. */
  readonly setTemplate: (template: NotePath | undefined) => Promise<void>;
  /** Has the folders made for tasks go into `folder`, or has none chosen, as `setDailyNotesFolder` does. */
  readonly setTaskFolder: (folder: FolderPlace | undefined) => Promise<void>;
  /** Has new main notes start from the note at `template`, or blank, as `setDailyNotesFolder` does. */
  readonly setTaskTemplate: (template: NotePath | undefined) => Promise<void>;
  /**
   * Has what `change` gives of how notes are published so, as
   * `setDailyNotesFolder` does. It is given what the file has by then, maybe
   * more than once: made of its own outcome, it is to change nothing.
   */
  readonly setPublishing: (
    change: (now: PublishingSettings) => Partial<PublishingSettings>,
  ) => Promise<void>;
  /** Has images converted to WebP be `maxEdge` pixels long at most, as `setDailyNotesFolder` does. */
  readonly setMaxEdge: (maxEdge: MaxEdge) => Promise<void>;
  /** Has weeks start on `weekStartsOn`, as `setDailyNotesFolder` does. */
  readonly setWeekStartsOn: (weekStartsOn: WeekStartsOn) => Promise<void>;
  /**
   * Kushi moved or renamed these: the folders and the templates among them, or
   * inside one of them, follow, all in one change; with those moved before
   * that could not be written. Nothing is written, nor said, when neither
   * is, or the file is one this Kushi must not write.
   */
  readonly moved: (moves: Moved) => Promise<void>;
};

/** How often in a row a change starts over because the file changed again meanwhile. */
const WRITE_ATTEMPTS = 5;

const NOT_SAVED = "settings-not-saved";

/** A change to the settings: whether a file has it already, and the file with it, changed at `at`. */
type Change = {
  readonly isIn: (file: SettingsFile) => boolean;
  readonly change: (file: SettingsFile, at: Date) => SettingsFile;
};

/** For when there is nothing to change but what is still to follow. */
const NO_OTHER: Change = { isIn: () => true, change: (file) => file };

/** What the vault has at the settings file's path. */
type FileRead =
  | {
      readonly _tag: "Read";
      readonly file: SettingsFile;
      /** Undefined when there is no file. */
      readonly version: FileVersion | undefined;
    }
  | { readonly _tag: "Off"; readonly off: SettingsOff };

const readFile = async (vault: Vault): Promise<FileRead> =>
  match(await vault.readNote(settingsPath), {
    Ok: ({ value: { text, version } }): FileRead =>
      match(parseSettingsFile(text), {
        Ok: ({ value: file }): FileRead => ({ _tag: "Read", file, version }),
        Err: ({ error }): FileRead => ({ _tag: "Off", off: error }),
      }),
    Err: ({ error }): FileRead =>
      match(error, {
        FileNotFound: (): FileRead => ({
          _tag: "Read",
          file: emptySettingsFile,
          version: undefined,
        }),
        NotUtf8: (): FileRead => ({
          _tag: "Off",
          off: new UnreadableSettingsFile({ _tag: "NotJson" }),
        }),
        VaultAccessFailed: (): FileRead => ({ _tag: "Off", off: { _tag: "ReadFailed" } }),
      }),
  });

/** What came of a write: `Changed` when the file is not at the version it was to go over. */
type FileWritten =
  | { readonly _tag: "Written"; readonly version: FileVersion }
  | { readonly _tag: "Changed" }
  | { readonly _tag: "Failed" };

/** Writes `file` over the version `over`, or makes it when there was none. */
const writeFile = async (
  vault: Vault,
  file: SettingsFile,
  over: FileVersion | undefined,
): Promise<FileWritten> => {
  const text = writeSettingsFile(file);
  return match(
    over === undefined
      ? await vault.createNote(settingsPath, text)
      : await vault.writeNote(settingsPath, text, over),
    {
      Ok: ({ value: { token } }): FileWritten => ({ _tag: "Written", version: { token } }),
      Err: ({ error }) =>
        match(error, {
          AlreadyExists: (): FileWritten => ({ _tag: "Changed" }),
          ChangedOutside: (): FileWritten => ({ _tag: "Changed" }),
          // Gone since it was read, or its folder cannot be made: the next read tells.
          FileNotFound: (): FileWritten => ({ _tag: "Changed" }),
          NoteTooLarge: (): FileWritten => ({ _tag: "Failed" }),
          VaultAccessFailed: (): FileWritten => ({ _tag: "Failed" }),
        }),
    },
  );
};

export const createVaultSettings = (options: {
  readonly vault: Vault;
  readonly clock: Clock;
  readonly notices: Notices;
}): VaultSettings => {
  const { vault, clock, notices } = options;
  let last: FileRead = { _tag: "Off", off: { _tag: "NotRead" } };
  let shown: SettingsShown = {
    dailyNotesFolder: undefined,
    subfolders: "none",
    template: undefined,
    taskFolder: undefined,
    taskTemplate: undefined,
    publishing: noPublishing,
    maxEdge: DEFAULT_MAX_EDGE,
    weekStartsOn: keptWeekStart(vault.name),
    off: { _tag: "NotRead" },
  };
  const listeners = new Set<() => void>();

  const take = (read: FileRead) => {
    // Not readable for now: what was read before is still the best there is to go by.
    if (read._tag === "Off" && read.off._tag === "ReadFailed" && last._tag === "Read") return;
    last = read;
    const { dailyNotes, taskFolders, publishing, images } =
      read._tag === "Read" ? read.file : emptySettingsFile;
    const next: SettingsShown = {
      dailyNotesFolder: dailyNotes.folder,
      subfolders: dailyNotes.subfolders ?? "none",
      template: dailyNotes.template,
      taskFolder: taskFolders.folder,
      taskTemplate: taskFolders.template,
      publishing,
      maxEdge: images.maxEdge ?? DEFAULT_MAX_EDGE,
      weekStartsOn:
        read._tag === "Read" ? (read.file.weekStartsOn ?? DEFAULT_WEEK_START) : shown.weekStartsOn,
      off: read._tag === "Read" ? undefined : read.off,
    };
    if (read._tag === "Read") keepWeekStart(vault.name, next.weekStartsOn);
    // Read again and the same: nothing on screen is to be drawn again.
    if (
      next.off === undefined &&
      shown.off === undefined &&
      next.dailyNotesFolder === shown.dailyNotesFolder &&
      next.subfolders === shown.subfolders &&
      next.template === shown.template &&
      next.taskFolder === shown.taskFolder &&
      next.taskTemplate === shown.taskTemplate &&
      next.maxEdge === shown.maxEdge &&
      next.weekStartsOn === shown.weekStartsOn &&
      JSON.stringify(next.publishing) === JSON.stringify(shown.publishing)
    ) {
      return;
    }
    shown = next;
    for (const listener of listeners) listener();
  };

  /** What reads or writes the file goes one after another, so none takes the file for what it was before the other. */
  let turns: Promise<unknown> = Promise.resolve();
  const inTurn = (turn: () => Promise<void>): Promise<void> => {
    const done = turns.then(turn);
    turns = done;
    return done;
  };

  const read = () => inTurn(async () => take(await readFile(vault)));

  /** Writes the change, over what is in the file by then. Says whether it is there. */
  const write = async ({ isIn, change }: Change): Promise<boolean> => {
    // Set already, as far as is known: the file may have been changed since.
    if (last._tag === "Off" || isIn(last.file)) take(await readFile(vault));
    for (let attempt = 0; attempt < WRITE_ATTEMPTS && last._tag === "Read"; attempt += 1) {
      if (isIn(last.file)) return true;
      const file = change(last.file, clock.now());
      const written = await writeFile(vault, file, last.version);
      if (written._tag === "Failed") return false;
      if (written._tag === "Written") {
        take({ _tag: "Read", file, version: written.version });
        return true;
      }
      take(await readFile(vault));
    }
    return false;
  };

  /** What was moved and is not followed yet, oldest first: it could not be written. */
  let toFollow: readonly Moved[] = [];
  const following = (file: SettingsFile, at: Date) =>
    toFollow.reduce((followed, moved) => followMoves(followed, moved, at), file);
  const isFollowed = (file: SettingsFile) => following(file, clock.now()) === file;

  /** Makes `change`, over what is still to follow; a notice says so when it cannot be. */
  const set = (change: Change): Promise<void> =>
    inTurn(async () => {
      notices.dismiss(NOT_SAVED);
      const isWritten = await write({
        isIn: (file) => isFollowed(file) && change.isIn(file),
        change: (file, at) => change.change(following(file, at), at),
      });
      if (isWritten) {
        toFollow = [];
        return;
      }
      notices.show({
        key: NOT_SAVED,
        tone: "danger",
        text: t(settingsMessages.notSaved),
        actions: [
          { label: t(commonMessages.tryAgain), run: () => void set(change) },
          { label: t(commonMessages.close), run: () => notices.dismiss(NOT_SAVED) },
        ],
      });
    });

  return {
    getSnapshot: () => shown,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    setDailyNotesFolder: (folder) =>
      set({
        isIn: ({ dailyNotes }) => dailyNotes.folder === folder,
        change: (file, at) => changeDailyNotesFolder(file, folder, at),
      }),
    setSubfolders: (subfolders) =>
      set({
        isIn: ({ dailyNotes }) => (dailyNotes.subfolders ?? "none") === subfolders,
        change: (file, at) => changeDailyNotesSubfolders(file, subfolders, at),
      }),
    setTemplate: (template) =>
      set({
        isIn: ({ dailyNotes }) => dailyNotes.template === template,
        change: (file, at) => changeDailyNotesTemplate(file, template, at),
      }),
    setTaskFolder: (folder) =>
      set({
        isIn: ({ taskFolders }) => taskFolders.folder === folder,
        change: (file, at) => changeTaskFoldersFolder(file, folder, at),
      }),
    setTaskTemplate: (template) =>
      set({
        isIn: ({ taskFolders }) => taskFolders.template === template,
        change: (file, at) => changeTaskFoldersTemplate(file, template, at),
      }),
    setPublishing: (change) =>
      set({
        isIn: ({ publishing }) =>
          JSON.stringify({ ...publishing, ...change(publishing) }) === JSON.stringify(publishing),
        change: (file, at) => changePublishing(file, change(file.publishing), at),
      }),
    setMaxEdge: (maxEdge) =>
      set({
        isIn: ({ images }) => (images.maxEdge ?? DEFAULT_MAX_EDGE) === maxEdge,
        change: (file, at) => changeMaxEdge(file, maxEdge, at),
      }),
    setWeekStartsOn: (weekStartsOn) =>
      set({
        isIn: (file) => (file.weekStartsOn ?? DEFAULT_WEEK_START) === weekStartsOn,
        change: (file, at) => changeWeekStartsOn(file, weekStartsOn, at),
      }),
    moved: async (moves) => {
      let concerned = true;
      await inTurn(async () => {
        toFollow = [...toFollow, moves];
        // Most moves are of something else: what a notice says of another change stays.
        if (last._tag === "Off" || isFollowed(last.file)) take(await readFile(vault));
        const unwritable = last._tag === "Off" && last.off._tag !== "ReadFailed";
        concerned = last._tag === "Read" ? !isFollowed(last.file) : !unwritable;
        if (!concerned) toFollow = [];
      });
      if (concerned) await set(NO_OTHER);
    },
  };
};

/** The open vault's settings. The root route provides them along with the vault. */
export const VaultSettingsContext = createContext<VaultSettings | undefined>(undefined);

export const useVaultSettings = (): VaultSettings =>
  useContext(VaultSettingsContext) ?? panic("useVaultSettings outside an open vault");

/** Reads the vault's settings as what shows them comes on screen, if it is `wanted`. */
export const useReadSettings = (wanted = true): void => {
  const settings = useVaultSettings();
  useEffect(() => {
    if (wanted) void settings.read();
  }, [settings, wanted]);
};

/** What the vault's settings are now, as far as they have been read. */
export const useSettingsShown = (): SettingsShown => {
  const settings = useVaultSettings();
  return useSyncExternalStore(settings.subscribe, settings.getSnapshot);
};
