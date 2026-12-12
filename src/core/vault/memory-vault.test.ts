import { expect, test } from "vitest";
import { createMemoryVault } from "./memory-vault.ts";
import { describeVaultContract, notePath } from "./vault-contract.ts";

describeVaultContract(async (seed) => createMemoryVault(seed));

test("a change made outside Kushi gives the file new text and a new version", async () => {
  const vault = createMemoryVault({ name: "v", files: { "a.md": "一" } });
  const before = vault.versionOf("a.md");
  vault.changeOutside("a.md", "外面改的");
  expect(vault.textOf("a.md")).toBe("外面改的");
  expect(vault.versionOf("a.md")).not.toEqual(before);
  const read = await vault.readNote(notePath("a.md"));
  expect(read._tag === "Ok" && read.value.text).toBe("外面改的");
});

test("while writes fail, writing gives VaultAccessFailed and leaves the file as it was", async () => {
  const vault = createMemoryVault({ name: "v", files: { "a.md": "一" } });
  const version = vault.versionOf("a.md") ?? { modifiedAt: 0, size: 0 };
  vault.failWrites(true);
  const failed = await vault.writeNote(notePath("a.md"), "二", version);
  expect(failed._tag === "Err" && failed.error._tag).toBe("VaultAccessFailed");
  expect(vault.textOf("a.md")).toBe("一");
  vault.failWrites(false);
  const written = await vault.writeNote(notePath("a.md"), "二", version);
  expect(written._tag).toBe("Ok");
  expect(vault.textOf("a.md")).toBe("二");
});
