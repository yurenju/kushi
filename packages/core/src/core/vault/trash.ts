/**
 * The trash (垃圾桶, ADR 0018) of a vault in a folder on this computer: its
 * `.trash/` folder, where Obsidian puts deleted files too. The vault does
 * not list it, as it does not list any dot entry.
 */
import {
  type AsyncResult,
  err,
  fail,
  gen,
  mapError,
  ok,
  unreachable,
} from "../../lib/result/index.ts";
import { moveOneFile } from "./moving.ts";
import {
  childPath,
  folderOf,
  isWithin,
  nameOf,
  type NotePath,
  splitExtension,
} from "./note-path.ts";
import {
  AlreadyExists,
  type FileVersion,
  type MoveFileError,
  type ReadVersionError,
  sameVersion,
  type Vault,
  VaultAccessFailed,
} from "./vault.ts";

const TRASH_FOLDER = childPath(undefined, ".trash");

/** Whether `path` is `.trash/` itself or anything in it. */
export const isInTrash = (path: string): boolean => isWithin(path, TRASH_FOLDER);

/** Why a file did not go to the trash; it is where it was. FileNotFound: nothing is at its path. */
export type TrashFileError = Exclude<MoveFileError, AlreadyExists>;

/** Where the file at `path` goes in `.trash/`: at its own path there, the `number`th to go from it. */
const pathInTrash = (path: NotePath, number: number): NotePath => {
  const [base, extension] = splitExtension(nameOf(path));
  const name = number === 1 ? nameOf(path) : `${base} ${number}${extension}`;
  const above = [TRASH_FOLDER, folderOf(path), name].filter((part) => part !== undefined);
  return childPath(undefined, above.join("/"));
};

/** What was put in `.trash/`: where it is there, and the version it has there. */
export type InFolderTrash = {
  readonly path: NotePath;
  /** Undefined when it could not be read. */
  readonly version: FileVersion | undefined;
};

/**
 * Moves the file at `path` into `.trash/`, keeping its path from the root.
 * Where something is there already, the name gets the first free number
 * before its extension: 想法 2.md, 想法 3.md…
 */
export const moveToTrash = async (
  vault: Vault,
  path: NotePath,
): AsyncResult<InFolderTrash, TrashFileError> => {
  for (let number = 1; ; number += 1) {
    const there = pathInTrash(path, number);
    const moved = await moveOneFile(vault, path, there);
    if (moved._tag === "Ok") {
      const version = await vault.readVersion(there);
      return ok({ path: there, version: version._tag === "Ok" ? version.value : undefined });
    }
    const { error } = moved;
    if (error._tag === "AlreadyExists") continue;
    // Not the file gone: a file in .trash/ stands where one of its folders has to be.
    if (error._tag === "FileNotFound" && error.path !== path) {
      return err(new VaultAccessFailed(error));
    }
    return err(error);
  }
};

/** What was put in the trash is not there any more, or is not known to be: another may have its name. */
export class GoneFromTrash {
  readonly _tag = "GoneFromTrash";
  constructor(
    /** Where the file was before it was deleted. */
    readonly path: NotePath,
  ) {}
}

/**
 * Why a file did not come back from the trash; it is still there, unless
 * gone. AlreadyExists: something is at its path, or a file where a folder
 * above it has to be.
 */
export type RestoreFileError = GoneFromTrash | AlreadyExists | VaultAccessFailed;

/** Puts `trashed`, which `moveToTrash` put in `.trash/`, back at `path`. Resolves to its version there. */
export const restoreFromTrash = (
  vault: Vault,
  trashed: InFolderTrash,
  path: NotePath,
): AsyncResult<FileVersion, RestoreFileError> => {
  const asRestoring = (error: MoveFileError | ReadVersionError): RestoreFileError => {
    switch (error._tag) {
      case "ChangedOutside":
        return new GoneFromTrash(path);
      case "FileNotFound":
        return error.path === trashed.path ? new GoneFromTrash(path) : new AlreadyExists(path);
      case "AlreadyExists":
      case "VaultAccessFailed":
        return error;
      default:
        return unreachable(error);
    }
  };
  return gen(async function* () {
    const { version } = trashed;
    const there = await vault.readVersion(trashed.path);
    if (there._tag === "Err" && there.error._tag === "FileNotFound" && version !== undefined) {
      // Moved back already, by a try that failed only after that.
      const back = await vault.readVersion(path);
      if (back._tag === "Ok" && sameVersion(back.value, version)) return back.value;
    }
    const now = yield* mapError(there, asRestoring);
    // Emptied, and filled again since: another file has the name.
    if (version === undefined || !sameVersion(now, version)) {
      return yield* fail(new GoneFromTrash(path));
    }
    yield* mapError(await vault.moveFile(trashed.path, path, version), asRestoring);
    return yield* mapError(await vault.readVersion(path), (error) =>
      error._tag === "FileNotFound" ? new GoneFromTrash(path) : error,
    );
  });
};
