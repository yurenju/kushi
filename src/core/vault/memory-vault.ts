import { err, match, ok, panic } from "../../lib/result/index.ts";
import { childPath, type NotePath, nameOf, parseNotePath } from "./note-path.ts";
import {
  AlreadyExists,
  ChangedOutside,
  type FileVersion,
  FileNotFound,
  type Vault,
  VaultAccessFailed,
  type VaultEntry,
} from "./vault.ts";

/** The UTF-8 length of `text` in bytes, which is the size a file holding it has. */
const utf8Size = (text: string): number => {
  let size = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    size += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return size;
};

const parsePath = (raw: string): NotePath =>
  match(parseNotePath(raw), {
    Ok: ({ value }) => value,
    Err: () => panic(`"${raw}" is not a path a memory vault can hold`),
  });

/** Every folder above `path`, outermost first: `a/b/c.md` → `a`, `a/b`. */
const parentsOf = (path: string): string[] =>
  path
    .split("/")
    .slice(0, -1)
    .map((_, index, segments) => segments.slice(0, index + 1).join("/"));

/** What a memory vault starts with: its name, files (text by path) and empty folders. */
export type MemoryVaultSeed = {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  readonly folders?: readonly string[];
};

const sameVersion = (a: FileVersion, b: FileVersion): boolean =>
  a.modifiedAt === b.modifiedAt && a.size === b.size;

/**
 * A vault kept in memory, for tests and for looking at the app without a
 * real folder. Behaves like the adapters for real storage (see
 * `describeVaultContract`), and lets tests reach past Kushi: look at a
 * file, create, change or delete it as another app (Obsidian, git) would,
 * make writes fail.
 */
export type MemoryVault = Vault & {
  /** The text of the file at `path` now, or undefined when there is none. */
  readonly textOf: (path: string) => string | undefined;
  /** The version of the file at `path` now, or undefined when there is none. */
  readonly versionOf: (path: string) => FileVersion | undefined;
  /** Creates or overwrites the file at `path`, with its folders, as if from outside, giving it a new version. */
  readonly writeOutside: (path: string, text: string) => void;
  /** Deletes the file at `path` as if from outside; a folder left empty goes too. */
  readonly deleteOutside: (path: string) => void;
  /** From now on every write fails with VaultAccessFailed, until called with false. */
  readonly failWrites: (fail: boolean) => void;
};

export const createMemoryVault = (seed: MemoryVaultSeed): MemoryVault => {
  // A clock of its own: each change ticks it, so versions differ without real time.
  let clock = 0;
  const files = new Map<string, { text: string; version: FileVersion }>();
  const store = (path: string, text: string): FileVersion => {
    parsePath(path);
    clock += 1;
    const version = { modifiedAt: clock, size: utf8Size(text) };
    files.set(path, { text, version });
    return version;
  };
  for (const [path, text] of Object.entries(seed.files)) store(path, text);
  let writesFail = false;
  const explicitFolders = (seed.folders ?? []).map(parsePath);

  const folders = (): Set<string> =>
    new Set([...explicitFolders, ...[...explicitFolders, ...files.keys()].flatMap(parentsOf)]);

  const entriesIn = (parent: NotePath | undefined, allFolders: Set<string>): VaultEntry[] => {
    const isChild = (path: string) =>
      parent === undefined
        ? !path.includes("/")
        : path.startsWith(`${parent}/`) && !path.slice(parent.length + 1).includes("/");
    const folderEntries = [...allFolders].filter(isChild).map((raw): VaultEntry => {
      const path = childPath(parent, nameOf(parsePath(raw)));
      return { kind: "folder", name: nameOf(path), path, children: entriesIn(path, allFolders) };
    });
    const fileEntries = [...files.keys()].filter(isChild).map((raw): VaultEntry => {
      const path = parsePath(raw);
      return { kind: "file", name: nameOf(path), path };
    });
    return [...folderEntries, ...fileEntries];
  };

  return {
    name: seed.name,
    listTree: async () => ok(entriesIn(undefined, folders())),
    readNote: async (path) => {
      const file = files.get(path);
      return file === undefined ? err(new FileNotFound(path)) : ok({ ...file });
    },
    writeNote: async (path, text, expected) => {
      if (writesFail) return err(new VaultAccessFailed("writes fail in this memory vault"));
      const file = files.get(path);
      if (file === undefined) return err(new FileNotFound(path));
      if (!sameVersion(file.version, expected)) return err(new ChangedOutside(path));
      return ok(store(path, text));
    },
    createNote: async (path, text) => {
      if (writesFail) return err(new VaultAccessFailed("writes fail in this memory vault"));
      if (files.has(path) || folders().has(path)) return err(new AlreadyExists(path));
      const parent = parentsOf(path).at(-1);
      if (parent !== undefined && !folders().has(parent)) return err(new FileNotFound(path));
      return ok(store(path, text));
    },
    textOf: (path) => files.get(path)?.text,
    versionOf: (path) => files.get(path)?.version,
    writeOutside: (path, text) => {
      store(path, text);
    },
    deleteOutside: (path) => {
      if (!files.delete(path)) panic(`"${path}" is not a file in this memory vault`);
    },
    failWrites: (fail) => {
      writesFail = fail;
    },
  };
};
