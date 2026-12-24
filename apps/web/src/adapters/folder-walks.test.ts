// The two walks of a folder on this computer, the vault's (`listTree`) and
// the sync's (`list`): folders side by side, but not too many at once.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { panic } from "@kushi/core/lib/result/index.ts";
import { openFileSystemLocalFolder } from "./file-system-local-folder.ts";
import { fileSystemVault } from "./file-system-vault.ts";

const SCRATCH = "folder-walks-tests";
let root: FileSystemDirectoryHandle;

beforeEach(async () => {
  const opfs = await navigator.storage.getDirectory();
  const scratch = await opfs.getDirectoryHandle(SCRATCH, { create: true });
  root = await scratch.getDirectoryHandle(crypto.randomUUID(), { create: true });
});

afterEach(async () => {
  vi.restoreAllMocks();
  const opfs = await navigator.storage.getDirectory();
  await opfs.removeEntry(SCRATCH, { recursive: true });
});

/** Counts the folders being read at the same time, each held a while; the one named `failing` cannot be. */
const watchReading = (failing?: string) => {
  const reading = { now: 0, most: 0, begun: 0, onRead: () => {} };
  // oxlint-disable-next-line typescript/unbound-method -- called with the handle as `this` below
  const { values } = FileSystemDirectoryHandle.prototype;
  vi.spyOn(FileSystemDirectoryHandle.prototype, "values").mockImplementation(async function* (
    this: FileSystemDirectoryHandle,
  ) {
    reading.begun += 1;
    reading.now += 1;
    reading.most = Math.max(reading.most, reading.now);
    reading.onRead();
    await new Promise((resolve) => setTimeout(resolve, 5));
    reading.now -= 1;
    if (this.name === failing) {
      await Promise.reject(new DOMException("in use", "NoModificationAllowedError"));
    }
    yield* values.call(this);
    return undefined;
  });
  return reading;
};

const makeFolders = (names: readonly string[]) =>
  Promise.all(names.map((name) => root.getDirectoryHandle(name, { create: true })));
const MANY = Array.from({ length: 40 }, (_, index) => `f${index}`);

const walks: readonly (readonly [
  string,
  () => Promise<{ readonly _tag: "Ok"; readonly value: readonly unknown[] } | { _tag: "Err" }>,
])[] = [
  ["the vault's", () => fileSystemVault(root).listTree()],
  [
    "the sync's",
    async () => {
      const folder = await openFileSystemLocalFolder(root);
      return folder._tag === "Ok" ? folder.value.list() : panic("the folder cannot be opened");
    },
  ],
];

describe.each(walks)("%s walk", (_, walk) => {
  test("reads folders at the same time, 16 at most", async () => {
    await makeFolders(MANY);
    const reading = watchReading();
    expect((await walk())._tag).toBe("Ok");
    expect(reading.begun).toBeGreaterThan(40);
    expect(reading.most).toBe(16);
  });

  test("ends however deep the folders are", async () => {
    let folder = root;
    for (let depth = 0; depth < 40; depth += 1) {
      folder = await folder.getDirectoryHandle("d", { create: true });
    }
    const reading = watchReading();
    expect((await walk())._tag).toBe("Ok");
    expect(reading.begun).toBeGreaterThan(40);
  });

  test("fails when any folder cannot be read", async () => {
    await makeFolders(MANY);
    watchReading("f7");
    expect((await walk())._tag).toBe("Err");
  });
});

test("the sync's walk given up reads no more folders", async () => {
  await makeFolders(MANY);
  const folder = await openFileSystemLocalFolder(root);
  if (folder._tag === "Err") return panic("the folder cannot be opened");
  const giveUp = new AbortController();
  const reading = watchReading();
  reading.onRead = () => {
    if (reading.begun === 5) giveUp.abort();
  };

  expect((await folder.value.list(giveUp.signal))._tag).toBe("Err");

  expect(reading.begun).toBeLessThan(40);
  return undefined;
});
