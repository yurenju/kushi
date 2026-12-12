import { describe, expect, test } from "vitest";
import { createMemoryVault } from "./memory-vault.ts";
import { describeVaultContract, notePath } from "./vault-contract.ts";
import type { VaultEntry } from "./vault.ts";

describeVaultContract(async (seed) => createMemoryVault(seed));

const pathsIn = (entries: readonly VaultEntry[]): string[] =>
  entries.flatMap((entry) =>
    entry.kind === "folder" ? [entry.path, ...pathsIn(entry.children)] : [entry.path],
  );

const listedPaths = async (vault: ReturnType<typeof createMemoryVault>) => {
  const listed = await vault.listTree();
  return listed._tag === "Ok" ? pathsIn(listed.value).toSorted() : [];
};

describe("changes made outside Kushi", () => {
  test("a file written outside is listed and read, in a new folder too", async () => {
    const vault = createMemoryVault({ name: "v", files: { "a.md": "a" } });
    vault.writeOutside("新的/b.md", "# b\n");
    expect(await listedPaths(vault)).toEqual(["a.md", "新的", "新的/b.md"]);
    const read = await vault.readNote(notePath("新的/b.md"));
    expect(read._tag === "Ok" && read.value.text).toBe("# b\n");
  });

  test("a file deleted outside is no longer listed, nor its folder once empty", async () => {
    const vault = createMemoryVault({ name: "v", files: { "a.md": "a", "舊的/b.md": "b" } });
    vault.deleteOutside("舊的/b.md");
    expect(await listedPaths(vault)).toEqual(["a.md"]);
    expect((await vault.readNote(notePath("舊的/b.md")))._tag).toBe("Err");
  });
});
