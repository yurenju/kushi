/**
 * Storing the images put in notes and on canvases (白板), in `assets/` beside
 * the file they are put in. Unlike an import (匯入) it asks nothing and names
 * them itself. They are there to be linked to and drawn from the moment they
 * are added, before the vault has them: `coming`.
 */
import { createContext, useContext } from "react";
import {
  type LinkedFiles,
  linkTextToComing,
  type VaultFiles,
  withComing,
} from "@kushi/core/core/links/index.ts";
import {
  childPath,
  folderOf,
  matchKey,
  nextFreeName,
  numberedName,
  type NotePath,
  portableName,
  type ReadBytesError,
  type Vault,
  VaultAccessFailed,
} from "@kushi/core/core/vault/index.ts";
import {
  type AsyncResult,
  err,
  fromPromise,
  mapError,
  match,
  ok,
  panic,
  type Result,
} from "@kushi/core/lib/result/index.ts";
import {
  type Failure,
  failureOf,
  folderAt,
  type Recorder,
} from "@kushi/core/sync/diagnostics/index.ts";
import type { ExcludedPaths } from "@kushi/core/sync/excluded-paths.ts";
import { isOffline, remoteOf, vaultIn } from "../../adapters/remote-vault.ts";
import type { ImportRun } from "./import-progress.ts";
import { excludedPathsOf, existingIn, limitsFor, sameContent } from "./importing.ts";
import type { VaultListing } from "./vault-listing.ts";

/** Where they are stored, beside what they are put in. */
const FOLDER = "assets";

/** The image is larger than the vault takes: `limit` is the most, in bytes. */
export class ImageTooLarge {
  readonly _tag = "ImageTooLarge";
  constructor(readonly limit: number) {}
}

/** The vault's rules (`.kushi/ignore`) leave out images where it would go. */
export class ImageExcluded {
  readonly _tag = "ImageExcluded";
}

/** The vault is on a server that cannot be reached now. */
export class NotReached {
  readonly _tag = "NotReached";
}

/** It could not be read, or not be written. */
export class ImageNotWritten {
  readonly _tag = "ImageNotWritten";
  constructor(readonly cause: unknown) {}
}

export type NotStored = ImageTooLarge | ImageExcluded | NotReached | ImageNotWritten;

/** What became of an image: where it is, or why it is not. */
export type StoredImage = Result<NotePath, NotStored>;

/** An image about to be stored. */
export type ComingImage = {
  readonly file: File;
  /** Where it is until it is stored, which may be somewhere else. */
  readonly path: NotePath;
};

export type ImageStore = {
  /**
   * Why no image of `size` bytes put in the file at `beside` could be stored,
   * as far as that is known at once.
   */
  readonly refusal: (beside: NotePath, size: number) => NotStored | undefined;
  /**
   * Stores `files` beside the file at `beside`, in order, after those added
   * before. Returns them at once, each where nothing else is. `onStored` is
   * called as each is stored, or could not be: until it returns, the image
   * is also still where it was said to be. Resolves `done` after the last.
   */
  readonly add: (
    files: readonly File[],
    beside: NotePath,
    onStored: (image: ComingImage, stored: StoredImage) => void,
  ) => { readonly images: readonly ComingImage[]; readonly done: Promise<void> };
  /** What goes between `[[` and `]]` to link to the image at `path`, stored by now or not. */
  readonly linkTextOf: (path: NotePath) => string;
  /** `files` and the images coming, for links to be resolved against. */
  readonly withComing: (files: VaultFiles | undefined) => LinkedFiles | undefined;
  /** The bytes of the image coming at `path`; undefined when none is. */
  readonly bytesOf: (
    path: NotePath,
  ) => AsyncResult<Uint8Array<ArrayBuffer>, ReadBytesError> | undefined;
  /** Calls `listener` when an image is stored elsewhere than it was said to be. Returns a function that unsubscribes. */
  readonly onRenamed: (listener: (from: NotePath, to: NotePath) => void) => () => void;
};

const bytesIn = (file: File) =>
  fromPromise(
    async () => new Uint8Array(await file.arrayBuffer()),
    (cause) => new ImageNotWritten(cause),
  );

/** What is at each path of the vault, however it is written. */
type Taken = Map<string, { readonly path: NotePath; readonly isFile: boolean }>;

export const createImageStore = (options: {
  readonly vault: Vault;
  readonly listing: Pick<VaultListing, "files" | "folders" | "list">;
  readonly importRun: ImportRun;
  readonly recorder: Recorder;
}): ImageStore => {
  const { vault, listing, importRun, recorder } = options;
  const { limits } = limitsFor(vault);
  /** Straight on a server: nothing is stored while that cannot be reached. */
  const needsServer = () => {
    const remote = remoteOf(vault);
    return remote !== undefined && remote.localFolder === undefined;
  };
  /** The images the vault does not have, or is not known to have, by where they are. */
  const coming = new Map<NotePath, File>();
  const renamed = new Set<(from: NotePath, to: NotePath) => void>();
  /** The vault's rules as last read. */
  let excluded: ExcludedPaths | undefined;
  /** What was added before is stored first. */
  let before = Promise.resolve();

  /** How far all that is being stored has come, told as an import's is: the browser asks before the page goes. */
  let progress:
    | { readonly name: string; readonly done: number; readonly total: number }
    | undefined;
  let told: ReturnType<ImportRun["current"]>;
  const tell = () => {
    // An import that runs too is told of alone, until it ends.
    if (importRun.current() !== told && importRun.current() !== undefined) return;
    if (progress === undefined && importRun.current() === undefined) return;
    told = progress && {
      source: { name: progress.name, count: 1 },
      done: progress.done,
      total: progress.total,
    };
    importRun.set(told);
  };
  importRun.subscribe(() => {
    if (importRun.current() === undefined && progress !== undefined) tell();
  });

  /** The folder images beside the file at `path` go to: one there already, however its name is written. */
  const folderBeside = (path: NotePath, folders: readonly NotePath[]): NotePath => {
    const folder = childPath(folderOf(path), FOLDER);
    return folders.find((one) => matchKey(one) === matchKey(folder)) ?? folder;
  };

  const store = async (
    file: File,
    said: NotePath,
    into: {
      readonly vault: Vault;
      readonly folder: NotePath;
      readonly taken: Taken;
      readonly rules: ExcludedPaths;
    },
  ): Promise<StoredImage> => {
    const { taken, folder, rules } = into;
    if (limits !== undefined && file.size > limits.attachment) {
      return err(new ImageTooLarge(limits.attachment));
    }
    const bytes = await bytesIn(file);
    if (bytes._tag === "Err") return bytes;
    const name = portableName(file.name);
    const hashes = remoteOf(vault)?.hashes?.();
    for (let count = 1; ; count += 1) {
      const path = childPath(folder, numberedName(name, count));
      if (rules.isExcluded(path, "file")) return err(new ImageExcluded());
      const there = taken.get(matchKey(path));
      if (there === undefined) {
        // Said to be another one's, still to be stored.
        if (path !== said && coming.has(path)) continue;
        const made = await into.vault.createFile(path, bytes.value);
        if (made._tag === "Ok") {
          taken.set(matchKey(path), { path, isFile: true });
          return ok(path);
        }
        const { error } = made;
        if (error._tag === "FileTooLarge") return err(new ImageTooLarge(error.limit));
        if (error._tag !== "AlreadyExists") {
          return err(
            needsServer() && isOffline(vault) ? new NotReached() : new ImageNotWritten(error),
          );
        }
      }
      const at = there?.path ?? path;
      const isSame =
        there?.isFile !== false &&
        (await sameContent(
          into.vault,
          file,
          at,
          there === undefined ? undefined : hashes?.get(at),
        ));
      if (isSame) return ok(at);
    }
  };

  const storeAll = async (
    images: readonly ComingImage[],
    beside: NotePath,
    onStored: (image: ComingImage, stored: StoredImage) => void,
  ) => {
    const operation = recorder.start("FilesImported");
    const into = vaultIn(vault, operation.id);
    const [rules, tree] = await Promise.all([excludedPathsOf(into), into.listTree()]);
    excluded = rules;
    const existing = [...existingIn(tree._tag === "Ok" ? tree.value : [])].map(([path, kind]) => ({
      path: childPath(undefined, path),
      isFile: kind === "file",
    }));
    const taken: Taken = new Map(existing.map((entry) => [matchKey(entry.path), entry]));
    const folder = folderBeside(
      beside,
      existing.filter(({ isFile }) => !isFile).map(({ path }) => path),
    );
    const paths: NotePath[] = [];
    let why: Failure | undefined;
    for (const image of images) {
      const stored = await store(image.file, image.path, { vault: into, folder, taken, rules });
      match(stored, {
        Ok: ({ value }) => {
          paths.push(value);
          if (value === image.path) return;
          coming.set(value, image.file);
          for (const listener of renamed) listener(image.path, value);
        },
        Err: ({ error }) => {
          why ??= failureOf(error);
        },
      });
      onStored(image, stored);
      if (stored._tag === "Err" || stored.value !== image.path) coming.delete(image.path);
      if (progress !== undefined) progress = { ...progress, done: progress.done + 1 };
      tell();
    }
    const failed = images.length - paths.length;
    operation.end({
      outcome: failed === 0 ? "imported" : paths.length === 0 ? "failed" : "partly",
      ...why,
      path: folderAt(folder),
      files: paths.length,
      failed,
      skipped: 0,
      bytes: images.reduce((sum, { file }) => sum + file.size, 0),
    });
    if (paths.length > 0) await listing.list();
    // The vault has them now, or somebody took them away again.
    for (const path of paths) coming.delete(path);
  };

  return {
    refusal: (beside, size) => {
      if (needsServer() && isOffline(vault)) return new NotReached();
      if (limits !== undefined && size > limits.attachment)
        return new ImageTooLarge(limits.attachment);
      const inFolder = childPath(folderBeside(beside, listing.folders() ?? []), "image.png");
      return excluded?.isExcluded(inFolder, "file") === true ? new ImageExcluded() : undefined;
    },
    add: (files, beside, onStored) => {
      const folder = folderBeside(beside, listing.folders() ?? []);
      const taken = new Set(
        [...(listing.files()?.targets.map(({ path }) => path) ?? []), ...coming.keys()].map(
          matchKey,
        ),
      );
      const images = files.map((file) => {
        const isTaken = (name: string) => taken.has(matchKey(childPath(folder, name)));
        const path = childPath(folder, nextFreeName(portableName(file.name), isTaken));
        taken.add(matchKey(path));
        coming.set(path, file);
        return { file, path };
      });
      const [first] = images;
      if (first === undefined) return { images, done: Promise.resolve() };
      progress =
        progress === undefined
          ? { name: first.file.name, done: 0, total: images.length }
          : { ...progress, total: progress.total + images.length };
      tell();
      const done = before.then(() => storeAll(images, beside, onStored));
      before = done.then(() => {
        if (progress === undefined || progress.done < progress.total) return;
        progress = undefined;
        tell();
      });
      return { images, done };
    },
    linkTextOf: (path) => linkTextToComing(listing.files(), [...coming.keys()], path),
    withComing: (files) => files && withComing(files, [...coming.keys()]),
    bytesOf: (path) => {
      const file = coming.get(path);
      return (
        file &&
        bytesIn(file).then((read) => mapError(read, ({ cause }) => new VaultAccessFailed(cause)))
      );
    },
    onRenamed: (listener) => {
      renamed.add(listener);
      return () => renamed.delete(listener);
    },
  };
};

/** The vault shell provides it, for the notes and the canvases on screen. */
export const ImageStoreContext = createContext<ImageStore | undefined>(undefined);

export const useImageStore = (): ImageStore =>
  useContext(ImageStoreContext) ?? panic("useImageStore outside an open vault");
