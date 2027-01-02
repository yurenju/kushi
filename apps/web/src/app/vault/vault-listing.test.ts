import { expect, test } from "vitest";
import {
  childPath,
  type Vault,
  VaultAccessFailed,
  type VaultFile,
} from "@kushi/core/core/vault/index.ts";
import { err } from "@kushi/core/lib/result/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { createVaultListing } from "./vault-listing.ts";

const PATH = childPath(undefined, "a.md");
const WRITTEN = { token: "written" };

/** A listing of a vault with one note, modified at 1; `hold` keeps the next listing from ending. */
const listingOfOne = () => {
  const vault = createMemoryVault({ name: "v", files: { "a.md": "" } }, () => 1);
  let gate: PromiseWithResolvers<void> | undefined;
  const held: Vault = {
    ...vault,
    listTree: async () => {
      const listed = await vault.listTree();
      await gate?.promise;
      return listed;
    },
  };
  const hold = () => {
    const holding = Promise.withResolvers<void>();
    gate = holding;
    return () => {
      gate = undefined;
      holding.resolve();
    };
  };
  const listing = createVaultListing(held);
  return {
    listing,
    hold,
    modifiedAt: () => listing.noteListFiles()?.map((file) => file.modifiedAt),
  };
};

test("a note written shows its new time without listing the vault, telling only who follows the times", async () => {
  const { listing } = listingOfOne();
  await listing.list();
  const told: string[] = [];
  listing.subscribe(() => told.push("listed"));
  listing.subscribeNoteListFiles(() => told.push("files"));
  listing.written(PATH, 5, WRITTEN);
  expect(listing.noteListFiles()).toEqual([
    { kind: "file", name: "a.md", path: "a.md", modifiedAt: 5, version: WRITTEN },
  ]);
  expect(told).toEqual(["files"]);
});

test("a listing under way when a note is written does not take its time back", async () => {
  const { listing, hold, modifiedAt } = listingOfOne();
  await listing.list();
  const release = hold();
  const under = listing.list();
  listing.written(PATH, 5, WRITTEN);
  release();
  await under;
  expect(modifiedAt()).toEqual([5]);
});

test("a listing started after a note is written gives the vault's own time", async () => {
  const { listing, modifiedAt } = listingOfOne();
  await listing.list();
  listing.written(PATH, 5, WRITTEN);
  await listing.list();
  expect(modifiedAt()).toEqual([1]);
});

/** What `listing` lists, folders and files, by path. */
const listedIn = (listing: ReturnType<typeof createVaultListing>) =>
  [...(listing.folders() ?? []), ...(listing.noteListFiles() ?? [])].map((one) =>
    typeof one === "string" ? one : one.path,
  );
const NEW_NOTE: VaultFile = {
  kind: "file",
  name: "README.md",
  path: notePath("專案/新/README.md"),
  modifiedAt: 5,
  version: WRITTEN,
};

test("a file added is listed at once with the folders it is in, and a listing under way does not take it off", async () => {
  const { listing, hold } = listingOfOne();
  await listing.list();
  const release = hold();
  const under = listing.list();
  listing.added(NEW_NOTE);
  const all = ["專案", "專案/新", "專案/新/README.md", "a.md"];
  expect(listedIn(listing)).toEqual(all);
  expect(listing.noteListFiles()).toContainEqual(NEW_NOTE);
  expect(listing.files()?.targets.map(({ path }) => path)).toContain(NEW_NOTE.path);
  release();
  await under;
  expect(listedIn(listing)).toEqual(all);
  // One started since tells: it is not there.
  await listing.list();
  expect(listedIn(listing)).toEqual(["a.md"]);
});

test("a file added and then moved or deleted is not put back by a listing under way", async () => {
  const { listing, hold } = listingOfOne();
  await listing.list();
  const release = hold();
  const under = listing.list();
  listing.added(NEW_NOTE);
  const other = { ...NEW_NOTE, name: "b.md", path: notePath("b.md") };
  listing.added(other);
  listing.removed(other.path);
  listing.moved(notePath("專案/新"), notePath("專案/舊"));
  release();
  await under;
  expect(listedIn(listing)).toEqual(["專案", "專案/舊", "專案/舊/README.md", "a.md"]);
});

test("the folders are every one of the vault, those with no notes included", async () => {
  const vault = createMemoryVault({
    name: "v",
    files: { "a/b/c.md": "", "圖片/d.png": "" },
    folders: ["空的"],
  });
  const listing = createVaultListing(vault);
  expect(listing.folders()).toBeUndefined();
  await listing.list();
  expect(listing.folders()?.toSorted()).toEqual(["a", "a/b", "圖片", "空的"].toSorted());
});

/** A vault last known to hold only 舊.md, whose listing and whose last tree each wait to be let go. */
const lastKnown = (listTree: Vault["listTree"]) => {
  const walk = Promise.withResolvers<void>();
  const last = Promise.withResolvers<void>();
  const vault: Vault = {
    ...createMemoryVault({ name: "v", files: {} }),
    listTree: async () => {
      await walk.promise;
      return listTree();
    },
    lastTree: async () => {
      await last.promise;
      const path = childPath(undefined, "舊.md");
      return [{ kind: "file", name: "舊.md", path, modifiedAt: 1 }];
    },
  };
  const listing = createVaultListing(vault);
  return {
    listing,
    walked: walk.resolve,
    known: last.resolve,
    names: () => listing.noteListFiles()?.map(({ name }) => name),
  };
};
const one = createMemoryVault({ name: "v", files: { "a.md": "" } });
const cannotList: Vault["listTree"] = async () => err(new VaultAccessFailed("gone"));

test("while first listed, the vault is as last known, and then as it is", async () => {
  const { listing, walked, known, names } = lastKnown(one.listTree);
  const listed = listing.list();
  expect(names()).toBeUndefined();
  known();
  await expect.poll(names).toEqual(["舊.md"]);
  expect(listing.provisional()).toBe(true);

  walked();
  await listed;
  expect(names()).toEqual(["a.md"]);
  expect(listing.provisional()).toBe(false);
});

test("what the vault was last known to hold does not take the place of a listing done before", async () => {
  const { listing, walked, known, names } = lastKnown(one.listTree);
  walked();
  await listing.list();
  known();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(names()).toEqual(["a.md"]);
});

test("a note written before the vault as last known is there keeps its time", async () => {
  const { listing, known, names } = lastKnown(one.listTree);
  void listing.list();
  listing.written(childPath(undefined, "舊.md"), 5, WRITTEN);
  known();
  await expect.poll(names).toEqual(["舊.md"]);
  expect(listing.noteListFiles()?.[0]).toMatchObject({ modifiedAt: 5, version: WRITTEN });
});

test("a first listing that fails leaves the vault as last known", async () => {
  const { listing, walked, known, names } = lastKnown(cannotList);
  const listed = listing.list();
  known();
  await expect.poll(names).toEqual(["舊.md"]);
  walked();
  await listed;
  expect(names()).toEqual(["舊.md"]);
  expect([listing.failed(), listing.provisional()]).toEqual([true, true]);
});

test("a first listing that failed gives way to the vault as last known", async () => {
  const { listing, walked, known, names } = lastKnown(cannotList);
  walked();
  await listing.list();
  expect(listing.failed()).toBe(true);
  known();
  await expect.poll(names).toEqual(["舊.md"]);
  expect([listing.failed(), listing.provisional()]).toEqual([true, true]);
});

/** A listing of a vault with a folder and two notes; `hold` keeps the next listing from ending. */
const listingOfFolder = async () => {
  const vault = createMemoryVault({ name: "v", files: { "a.md": "", "日記/b.md": "" } });
  let gate = Promise.resolve();
  const listing = createVaultListing({
    ...vault,
    listTree: async () => {
      const listed = await vault.listTree();
      await gate;
      return listed;
    },
  });
  await listing.list();
  const hold = () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    gate = promise;
    return resolve;
  };
  const paths = () => listing.noteListFiles()?.map((file) => file.path);
  return { vault, listing, hold, paths };
};

test("a file deleted is off every list at once, its folder left", async () => {
  const { listing, paths } = await listingOfFolder();
  let told = 0;
  listing.subscribe(() => (told += 1));
  listing.removed(notePath("日記/b.md"));
  expect(told).toBe(1);
  expect(paths()).toEqual(["a.md"]);
  expect(listing.files()?.targets.map(({ path }) => path)).toEqual(["a.md"]);
  expect(listing.tree()).toMatchObject([
    { kind: "folder", path: "日記", children: [] },
    { path: "a.md" },
  ]);
});

test("a folder deleted takes all in it off", async () => {
  const { listing, paths } = await listingOfFolder();
  listing.removed(notePath("日記"));
  expect(paths()).toEqual(["a.md"]);
  expect(listing.folders()).toEqual([]);
});

test("a listing under way when a file is deleted does not bring it back; one started later may", async () => {
  const { listing, hold, paths } = await listingOfFolder();
  const release = hold();
  const under = listing.list();
  listing.removed(notePath("a.md"));
  release();
  await under;
  expect(paths()).toEqual(["日記/b.md"]);
  // Still in the vault here, as one put back since would be.
  await listing.list();
  expect(paths()?.toSorted()).toEqual(["a.md", "日記/b.md"]);
});

test("a listing for what Kushi itself deleted is not waited for to know what others changed", async () => {
  const { listing, hold } = await listingOfFolder();
  let seen = false;
  const release = hold();
  const own = listing.list("own");
  await listing.outsideSeen();
  const outside = listing.list();
  void listing.outsideSeen().then(() => (seen = true));
  await Promise.resolve();
  expect(seen).toBe(false);
  release();
  await Promise.all([own, outside]);
  await listing.outsideSeen();
  expect(seen).toBe(true);
});

test("a file renamed has its new name in every list at once, and the time it was written", async () => {
  const { listing, paths } = await listingOfFolder();
  listing.written(notePath("日記/b.md"), 5, WRITTEN);
  listing.moved(notePath("日記/b.md"), notePath("日記/c.md"));
  expect(paths()?.toSorted()).toEqual(["a.md", "日記/c.md"]);
  expect(listing.noteListFiles()?.find(({ path }) => path === "日記/c.md")?.modifiedAt).toBe(5);
  expect(
    listing
      .files()
      ?.targets.map(({ path }) => path)
      .toSorted(),
  ).toEqual(["a.md", "日記/c.md"]);
});

test("a listing under way when a folder is renamed does not put it back, nor what was deleted in it", async () => {
  const { listing, hold, paths } = await listingOfFolder();
  const release = hold();
  const under = listing.list();
  listing.removed(notePath("日記/b.md"));
  listing.moved(notePath("日記"), notePath("日誌"));
  release();
  await under;
  expect(listing.folders()).toEqual(["日誌"]);
  expect(paths()).toEqual(["a.md"]);
});
