import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import {
  changeDailyNotesFolder,
  emptySettingsFile,
  NewerSettingsFile,
  parseSettingsFile,
  type SettingsFile,
  settingsPath,
  UnreadableSettingsFile,
  writeSettingsFile,
} from "@kushi/core/core/settings/index.ts";
import type { FileVersion, NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import { match, panic } from "@kushi/core/lib/result/index.ts";
import type { Notices } from "../notice/notices.ts";
import type { ComingBack } from "../vault/coming-back.ts";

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
};

/** How often in a row a change starts over because the file changed again meanwhile. */
const WRITE_ATTEMPTS = 5;

const NOT_SAVED = "settings-not-saved";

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
  let shown: SettingsShown = { dailyNotesFolder: undefined, off: { _tag: "NotRead" } };
  const listeners = new Set<() => void>();

  const take = (read: FileRead) => {
    // Not readable for now: what was read before is still the best there is to go by.
    if (read._tag === "Off" && read.off._tag === "ReadFailed" && last._tag === "Read") return;
    last = read;
    shown =
      read._tag === "Read"
        ? { dailyNotesFolder: read.file.dailyNotes.folder, off: undefined }
        : { dailyNotesFolder: undefined, off: read.off };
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
  const write = async (folder: NotePath | undefined): Promise<boolean> => {
    // Set already, as far as is known: the file may have been changed since.
    if (last._tag === "Off" || last.file.dailyNotes.folder === folder) take(await readFile(vault));
    for (let attempt = 0; attempt < WRITE_ATTEMPTS && last._tag === "Read"; attempt += 1) {
      if (last.file.dailyNotes.folder === folder) return true;
      const file = changeDailyNotesFolder(last.file, folder, clock.now());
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

  const setDailyNotesFolder = (folder: NotePath | undefined): Promise<void> =>
    inTurn(async () => {
      notices.dismiss(NOT_SAVED);
      if (await write(folder)) return;
      notices.show({
        key: NOT_SAVED,
        tone: "danger",
        text: "設定沒有存進去。",
        actions: [
          { label: "再試一次", run: () => void setDailyNotesFolder(folder) },
          { label: "關閉", run: () => notices.dismiss(NOT_SAVED) },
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
    setDailyNotesFolder,
  };
};

/** The open vault's settings. The root route provides them along with the vault. */
export const VaultSettingsContext = createContext<VaultSettings | undefined>(undefined);

export const useVaultSettings = (): VaultSettings =>
  useContext(VaultSettingsContext) ?? panic("useVaultSettings outside an open vault");

/** What the vault's settings are now, read as what shows them comes on screen, if it is `wanted`. */
export const useSettingsShown = (wanted = true): SettingsShown => {
  const settings = useVaultSettings();
  useEffect(() => {
    if (wanted) void settings.read();
  }, [settings, wanted]);
  return useSyncExternalStore(settings.subscribe, settings.getSnapshot);
};

/**
 * Brings the settings up to date when the person comes back to Kushi or the
 * vault tells of a change made elsewhere, once they have been read at all.
 */
export const useSettingsOnComingBack = (
  settings: VaultSettings | undefined,
  comingBack: ComingBack | undefined,
): void => {
  useEffect(() => {
    if (settings === undefined || comingBack === undefined) return undefined;
    return comingBack.checkNote(async () => {
      if (settings.getSnapshot().off?._tag !== "NotRead") await settings.read();
    });
  }, [settings, comingBack]);
};
