import { expect, test } from "vitest";
import { childPath, type Vault, VaultAccessFailed } from "@kushi/core/core/vault/index.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { err } from "@kushi/core/lib/result/index.ts";
import { createNoteTexts } from "./note-texts.ts";
import { createVaultListing } from "./vault-listing.ts";

const PATH = childPath(undefined, "a.md");

test("what was typed in a note stays once it is closed until its text is read again, also when that fails first", async () => {
  const vault = createMemoryVault({ name: "v", files: { "a.md": "舊" } });
  let fails = false;
  const failing: Vault = {
    ...vault,
    readNote: async (path) => (fails ? err(new VaultAccessFailed("test")) : vault.readNote(path)),
  };
  const listing = createVaultListing(failing);
  let typed: string | undefined;
  const texts = createNoteTexts({
    vault: failing,
    capabilities: {},
    listing,
    openNotes: {
      get: () => undefined,
      unwrittenText: () => typed,
      subscribe: () => () => {},
    },
    wanted: () => [PATH],
    followsTyping: true,
  });
  texts.start();
  const shown = () => texts.of(PATH);
  await listing.list();
  await expect.poll(shown).toEqual({ _tag: "Read", text: "舊" });

  typed = "舊，加了";
  expect(shown()).toEqual({ _tag: "Read", text: "舊，加了" });
  fails = true;
  vault.writeOutside("a.md", "舊，加了");
  typed = undefined;
  await listing.list();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(shown()).toEqual({ _tag: "Read", text: "舊，加了" });

  fails = false;
  vault.writeOutside("a.md", "別處改的");
  await listing.list();
  await expect.poll(shown).toEqual({ _tag: "Read", text: "別處改的" });
});
