// The daily cleanup (清理), which for now only tells what it would delete:
// run as the Cron Trigger does, and told by its diagnostic event.
import { env } from "cloudflare:workers";
import {
  createScheduledController,
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { accounts } from "../auth/session.ts";
import { captureLog } from "../diagnostics/testing.ts";
import handler from "../index.ts";
import { authorize, createVault, signedInOwner } from "../oauth/testing.ts";
import type { VaultObject } from "../vault/vault-object.ts";
import { cleanupObject } from "./cleanup-object.ts";

const DAY = 24 * 60 * 60 * 1000;
const PICTURE = "picture of a cat";
/** A reach of few at a time. */
const FEW = { pages: 10, objects: 2, hashes: 2 };
const IMAGE = notePath("images/cat.png");

type Vault = DurableObjectStub<VaultObject>;

let token = "";

// The cleanup looks at all the server has, so each test has one of its own.
beforeEach(async () => {
  await reset();
  token = (await authorize(await signedInOwner(), { access: "write", vaults: "all" })).access_token;
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

const newVault = async (): Promise<{ id: string; vault: Vault }> => {
  const id = await createVault(token, crypto.randomUUID());
  return { id, vault: env.VAULT.get(env.VAULT.idFromName(id)) };
};

/** Puts `content` at `path`; gives its hash and version. */
const put = async (vault: Vault, path: string, content: string) => {
  const created = await vault.create(notePath(path), encodeUtf8(content));
  return created._tag === "Ok" ? created.value : panic("It was not created.");
};

/** Deletes what is at `path`, whatever its version. */
const remove = async (vault: Vault, path: string) => {
  const read = await vault.read(notePath(path));
  const version = read._tag === "Ok" ? read.value.version : panic("There is nothing to delete.");
  expect(await vault.deleteFile(notePath(path), version)).toMatchObject({ _tag: "Ok" });
};

/** Runs it as Cloudflare does each day, and gives what it told. */
const clean = async () => {
  const log = captureLog();
  await handler.scheduled(createScheduledController(), env);
  const told = log.cleanups().at(-1) ?? panic("The cleanup told nothing.");
  vi.restoreAllMocks();
  return told;
};

/** What the cleanup remembers no vault uses. */
const remembered = () =>
  runInDurableObject(cleanupObject(env), (_cleanup, { storage: { sql } }) =>
    sql.exec("SELECT hash, size, since FROM unused ORDER BY hash").toArray(),
  );

test("a file deleted is used while it is in the trash, then unused, and due 30 days after that was seen", async () => {
  const { vault } = await newVault();
  await put(vault, IMAGE, PICTURE);
  expect(await clean()).toMatchObject({ outcome: "found", vaults: 1, attachments: 1, unused: 0 });

  await remove(vault, IMAGE);
  later(30 * DAY);
  expect(await clean()).toMatchObject({ unused: 0, versions: 0 });

  later(1);
  const size = PICTURE.length;
  const seen = { attachments: 1, bytes: size, unused: 1, unusedBytes: size, versions: 1 };
  expect(await clean()).toMatchObject({ ...seen, due: 0, dueBytes: 0 });

  later(30 * DAY - 1);
  expect(await clean()).toMatchObject({ ...seen, due: 0 });

  later(1);
  expect(await clean()).toMatchObject({ ...seen, due: 1, dueBytes: size });
});

test("an attachment another vault has is used", async () => {
  const [one, other] = [await newVault(), await newVault()];
  await put(one.vault, IMAGE, PICTURE);
  await put(other.vault, "kept.png", PICTURE);
  await remove(one.vault, IMAGE);
  later(31 * DAY);

  expect(await clean()).toMatchObject({ vaults: 2, attachments: 1, unused: 0 });
});

test("an attachment only the history of a file still there has is used", async () => {
  const { vault } = await newVault();
  const { version } = await put(vault, IMAGE, PICTURE);
  later(DAY);
  await vault.write(IMAGE, encodeUtf8("another cat"), version);

  expect(await clean()).toMatchObject({ attachments: 2, unused: 0 });

  // Its version is forgotten once 30 days old.
  later(31 * DAY);
  expect(await clean()).toMatchObject({ attachments: 2, unused: 1, versions: 0 });
});

test("used again, an attachment is not remembered as unused, and its days start over", async () => {
  const { vault } = await newVault();
  await put(vault, IMAGE, PICTURE);
  await remove(vault, IMAGE);
  later(31 * DAY);
  expect(await clean()).toMatchObject({ unused: 1 });

  await put(vault, "again.png", PICTURE);
  expect(await clean()).toMatchObject({ unused: 0 });
  expect(await remembered()).toEqual([]);

  await remove(vault, "again.png");
  later(31 * DAY);
  expect(await clean()).toMatchObject({ unused: 1, due: 0 });
});

test("the versions of a file deleted stay while its path has a file, or the trash one from there", async () => {
  const { vault } = await newVault();
  await put(vault, "note.md", "old");
  await put(vault, "gone.md", "gone");
  await remove(vault, "note.md");
  await remove(vault, "gone.md");
  later(20 * DAY);
  await put(vault, "gone.md", "gone again");
  await remove(vault, "gone.md");
  later(11 * DAY);
  await put(vault, "note.md", "new");
  // `gone.md` is in the trash from 11 days ago, and `note.md` is back.
  expect(await clean()).toMatchObject({ versions: 0 });

  later(20 * DAY);
  expect(await clean()).toMatchObject({ versions: 2 });
});

test("when a vault does not answer, nothing remembered changes, and the event says which", async () => {
  const [one, broken] = [await newVault(), await newVault()];
  await put(one.vault, IMAGE, PICTURE);
  await remove(one.vault, IMAGE);
  later(31 * DAY);
  await clean();
  const before = await remembered();
  expect(before).toHaveLength(1);
  // What it used would be unused now, and what was unused is used again.
  await put(one.vault, "again.png", PICTURE);
  await put(broken.vault, "its.png", "its own");
  await runInDurableObject(broken.vault, (_vault, { storage }) => {
    storage.sql.exec("DROP TABLE trash");
  });

  const told = await clean();

  expect(told).toMatchObject({ outcome: "stopped", reason: "vaultFailed", vault: broken.id });
  expect(told.unused).toBeUndefined();
  expect(await remembered()).toEqual(before);
});

test("when R2 does not list what it has, nothing remembered changes", async () => {
  const { vault } = await newVault();
  await put(vault, IMAGE, PICTURE);
  await remove(vault, IMAGE);
  later(31 * DAY);
  await clean();
  const before = await remembered();
  expect(before).toHaveLength(1);
  await put(vault, "again.png", PICTURE);
  vi.spyOn(env.ATTACHMENTS, "list").mockRejectedValue(new Error("R2 is down"));

  expect(await clean()).toMatchObject({ outcome: "stopped", reason: "bucketFailed" });
  expect(await remembered()).toEqual(before);
});

test("stopped on its way through R2, it starts over the next day", async () => {
  const { vault } = await newVault();
  for (const name of ["a", "b", "c"]) await put(vault, `${name}.png`, name);
  const cleanup = cleanupObject(env);
  await cleanup.run({ ...FEW, pages: 1 });
  vi.spyOn(env.ATTACHMENTS, "list").mockRejectedValue(new Error("R2 is down"));
  expect(await clean()).toMatchObject({ outcome: "stopped" });
  // Gone past already, and deleted since.
  for (const name of ["a", "b", "c"]) await remove(vault, `${name}.png`);
  later(31 * DAY);

  expect(await clean()).toMatchObject({ attachments: 3, unused: 3 });
});

test("a server that tells of no vault has nothing unused", async () => {
  const { vault } = await newVault();
  await put(vault, IMAGE, PICTURE);
  await runInDurableObject(accounts(env), (_accounts, { storage }) => {
    storage.sql.exec("DELETE FROM vaults");
  });

  expect(await clean()).toMatchObject({ outcome: "stopped", reason: "noVaultList", vaults: 0 });
  expect(await remembered()).toEqual([]);
});

test("the versions of a file in the trash stay when its folder is renamed", async () => {
  const { vault } = await newVault();
  const { version } = await put(vault, IMAGE, PICTURE);
  later(DAY);
  await vault.write(IMAGE, encodeUtf8("another cat"), version);
  await put(vault, "images/dog.png", "picture of a dog");
  await remove(vault, IMAGE);
  await vault.move(notePath("images"), notePath("pictures"), { links: "rewrite" });

  expect(await clean()).toMatchObject({ attachments: 3, unused: 0, versions: 0 });

  const [trashed] = await vault.trash();
  await vault.restoreTrashed(trashed?.id ?? panic("It is not in the trash."));
  expect(await vault.history(IMAGE)).toMatchObject({ value: [{}, {}, {}] });
  expect(await vault.history(notePath("pictures/dog.png"))).toMatchObject({ value: [{}] });
});

test("a thumbnail is no attachment; its size counts with its image's", async () => {
  const { vault } = await newVault();
  const { hash } = await put(vault, IMAGE, PICTURE);
  await env.ATTACHMENTS.put(`thumbnails/96x96-cover-webp/${hash}`, "small");
  const bytes = PICTURE.length + "small".length;
  expect(await clean()).toMatchObject({ attachments: 1, bytes, unused: 0, unusedBytes: 0 });

  await remove(vault, IMAGE);
  later(31 * DAY);

  expect(await clean()).toMatchObject({ attachments: 1, bytes, unused: 1, unusedBytes: bytes });
});

test("nothing in R2 or the vaults is deleted or written", async () => {
  const { vault } = await newVault();
  await put(vault, IMAGE, PICTURE);
  await put(vault, "note.md", "text");
  await remove(vault, IMAGE);
  await remove(vault, "note.md");
  const all = async () => ({
    stored: (await env.ATTACHMENTS.list()).objects.map(({ key, uploaded }) => [key, uploaded]),
    rows: await runInDurableObject(vault, (_vault, { storage: { sql } }) =>
      ["files", "history", "trash", "changes"].map((table) =>
        sql.exec(`SELECT * FROM ${table}`).toArray(),
      ),
    ),
  });
  const before = await all();

  for (const days of [31, 31, 31]) {
    later(days * DAY);
    await clean();
  }

  expect(await all()).toEqual(before);
});

test("too much for one go, it goes on by itself where it was, and tells of all at the end", async () => {
  const { vault } = await newVault();
  for (const name of ["a", "b", "c", "d", "e"]) await put(vault, `${name}.png`, name);
  for (const name of ["a", "b", "c", "d"]) await remove(vault, `${name}.png`);
  later(31 * DAY);
  const cleanup = cleanupObject(env);
  const go = { ...FEW, pages: 1 };
  const log = captureLog();

  await cleanup.run(go);
  expect(log.cleanups()).toMatchObject([{ outcome: "unfinished" }]);
  expect(await remembered()).toEqual([]);

  // By their hashes the order is d, c, b, e, a: one it has gone past is used again.
  await put(vault, "again.png", "d");
  await cleanup.run(go);
  expect(await remembered()).toEqual([]);
  expect(await runDurableObjectAlarm(cleanup)).toBe(true);

  const told = log.cleanups();
  expect(told.map(({ outcome }) => outcome)).toEqual(["unfinished", "unfinished", "found"]);
  expect(told.at(-1)).toMatchObject({ attachments: 5, unused: 3, unusedBytes: 3 });
  expect(await remembered()).toHaveLength(3);
});

test("a vault tells of the attachments it uses page by page, and all of them are used", async () => {
  const { vault } = await newVault();
  const hashes: string[] = [];
  for (const name of ["a", "b", "c"]) hashes.push((await put(vault, `${name}.png`, name)).hash);
  hashes.sort();

  const first = await vault.attachmentsInUse("", 2);
  expect(first).toMatchObject({ hashes: hashes.slice(0, 2), more: true });
  const rest = await vault.attachmentsInUse(first.hashes.at(-1) ?? "", 2);
  expect(rest).toMatchObject({ hashes: hashes.slice(2), more: false });

  const log = captureLog();
  await cleanupObject(env).run(FEW);
  expect(log.cleanups()).toMatchObject([{ outcome: "found", attachments: 3, unused: 0 }]);
});
