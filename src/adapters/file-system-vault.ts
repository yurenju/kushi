import {
  childPath,
  FileNotFound,
  type NotePath,
  NotUtf8,
  type Vault,
  VaultAccessFailed,
  type VaultEntry,
} from "../core/vault/index.ts";
import { type AsyncResult, fromPromise, gen, tryCatch } from "../lib/result/index.ts";

/** What File System Access throws when a path is missing or names the wrong kind of entry. */
const isMissing = (cause: unknown): boolean =>
  cause instanceof DOMException &&
  (cause.name === "NotFoundError" || cause.name === "TypeMismatchError");

const listFolder = async function* (
  folder: FileSystemDirectoryHandle,
  path: NotePath | undefined,
): AsyncGenerator<VaultEntry> {
  for await (const handle of folder.values()) {
    const entryPath = childPath(path, handle.name);
    if (handle.kind === "directory") {
      const children = [];
      for await (const child of listFolder(handle, entryPath)) children.push(child);
      yield { kind: "folder", name: handle.name, path: entryPath, children };
    } else {
      yield { kind: "file", name: handle.name, path: entryPath };
    }
  }
};

const collect = async (root: FileSystemDirectoryHandle): Promise<VaultEntry[]> => {
  const entries = [];
  for await (const entry of listFolder(root, undefined)) entries.push(entry);
  return entries;
};

/** Follows `path` from `root` to its file; a missing step is FileNotFound. */
const fileAt = async (
  root: FileSystemDirectoryHandle,
  path: NotePath,
): AsyncResult<File, FileNotFound | VaultAccessFailed> => {
  const segments = path.split("/");
  const name = segments.pop() ?? "";
  const toError = (cause: unknown) =>
    isMissing(cause) ? new FileNotFound(path) : new VaultAccessFailed(cause);
  let folder = root;
  for (const segment of segments) {
    const next = await fromPromise(() => folder.getDirectoryHandle(segment), toError);
    if (next._tag === "Err") return next;
    folder = next.value;
  }
  const handle = await fromPromise(() => folder.getFileHandle(name), toError);
  if (handle._tag === "Err") return handle;
  return fromPromise(() => handle.value.getFile(), toError);
};

/**
 * The vault in a folder on this computer, through File System Access (local
 * mode only: the API is Chromium's, see docs/agents/coding-standards.md).
 */
export const fileSystemVault = (root: FileSystemDirectoryHandle): Vault => ({
  name: root.name,
  listTree: () =>
    fromPromise(
      () => collect(root),
      (cause) => new VaultAccessFailed(cause),
    ),
  readNote: (path) =>
    gen(async function* () {
      const file = yield* await fileAt(root, path);
      const bytes = yield* await fromPromise(
        () => file.arrayBuffer(),
        (cause) => new VaultAccessFailed(cause),
      );
      // Strict UTF-8, and a BOM kept as U+FEFF so the text maps back to the same bytes.
      const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
      const text = yield* tryCatch(
        () => decoder.decode(bytes),
        () => new NotUtf8(path),
      );
      return { text, version: { modifiedAt: file.lastModified, size: file.size } };
    }),
});
