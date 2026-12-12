import { afterEach, expect, test } from "vitest";
import { describeVaultContract, type VaultSeed } from "../core/vault/vault-contract.ts";
import { parseNotePath } from "../core/vault/index.ts";
import { panic } from "../lib/result/index.ts";
import { fileSystemVault } from "./file-system-vault.ts";

// The origin private file system gives real FileSystemDirectoryHandles in
// Chromium and Firefox alike, with no directory picker to click through.
const scratch = async (): Promise<FileSystemDirectoryHandle> =>
  (await navigator.storage.getDirectory()).getDirectoryHandle("vault-tests", { create: true });

afterEach(async () => {
  await (await navigator.storage.getDirectory()).removeEntry("vault-tests", { recursive: true });
});

const folderAt = async (
  root: FileSystemDirectoryHandle,
  segments: readonly string[],
): Promise<FileSystemDirectoryHandle> => {
  let folder = root;
  for (const segment of segments)
    folder = await folder.getDirectoryHandle(segment, { create: true });
  return folder;
};

const writeBytes = async (root: FileSystemDirectoryHandle, path: string, bytes: BufferSource) => {
  const segments = path.split("/");
  const name = segments.pop() ?? panic("empty path");
  const folder = await folderAt(root, segments);
  const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
  await writable.write(bytes);
  await writable.close();
};

const seedFolder = async (seed: VaultSeed): Promise<FileSystemDirectoryHandle> => {
  const root = await (await scratch()).getDirectoryHandle(seed.name, { create: true });
  for (const [path, text] of Object.entries(seed.files)) {
    await writeBytes(root, path, new TextEncoder().encode(text));
  }
  for (const folder of seed.folders ?? []) await folderAt(root, folder.split("/"));
  return root;
};

describeVaultContract(async (seed) => fileSystemVault(await seedFolder(seed)));

test("a file that is not UTF-8 cannot be read as a note", async () => {
  const root = await seedFolder({ name: "v", files: {} });
  await writeBytes(root, "latin1.md", new Uint8Array([0x63, 0x61, 0x66, 0xe9]));
  const path = parseNotePath("latin1.md");
  if (path._tag === "Err") return panic("bad path");
  const result = await fileSystemVault(root).readNote(path.value);
  expect(result._tag === "Err" && result.error._tag).toBe("NotUtf8");
});

test("the version is the file's modification time and size", async () => {
  const root = await seedFolder({ name: "v", files: { "a.md": "abc" } });
  const file = await (await root.getFileHandle("a.md")).getFile();
  const path = parseNotePath("a.md");
  if (path._tag === "Err") return panic("bad path");
  const result = await fileSystemVault(root).readNote(path.value);
  expect(result._tag === "Ok" && result.value.version).toEqual({
    modifiedAt: file.lastModified,
    size: 3,
  });
});
