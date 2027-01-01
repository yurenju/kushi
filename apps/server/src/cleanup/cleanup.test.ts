// The daily cleanup (清理): run as the Cron Trigger does, told by its
// diagnostic event, and seen in R2 and the vaults.
import { env, exports as worker } from "cloudflare:workers";
import {
  createScheduledController,
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { sha256Hex } from "@kushi/core/lib/sha256/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { HASH_HEADER } from "@kushi/core/sync/http-server-vault.ts";
import { accounts } from "../auth/session.ts";
import { captureLog } from "../diagnostics/testing.ts";
import handler from "../index.ts";
import {
  api,
  authorize,
  createVault,
  grantDirectly,
  ORIGIN,
  signedInOwner,
} from "../oauth/testing.ts";
import type { VaultObject } from "../vault/vault-object.ts";
import { cleanupObject } from "./claim.ts";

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

/** A token that works now that the clock has moved on. */
const freshToken = async () =>
  (await grantDirectly(token.split(":")[0] ?? "", { access: "write", vaults: "all" })).access_token;

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

const vaultAt = (id: string): Vault => env.VAULT.get(env.VAULT.idFromName(id));

const newVault = async (): Promise<{ id: string; vault: Vault }> => {
  const id = await createVault(token, crypto.randomUUID());
  return { id, vault: vaultAt(id) };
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

/** What R2 has, by key. */
const stored = async () => (await env.ATTACHMENTS.list()).objects.map(({ key }) => key);

/** Has `vault` delete the picture, and the cleanup see it unused 30 days ago: due now. */
const makeDue = async (vault: Vault): Promise<string> => {
  const { hash } = await put(vault, IMAGE, PICTURE);
  await remove(vault, IMAGE);
  later(31 * DAY);
  expect(await clean()).toMatchObject({ outcome: "done", unused: 1, due: 0, deleted: 0 });
  later(30 * DAY);
  return hash;
};

test("a file deleted is used while it is in the trash, then unused, and deleted 30 days after that was seen, not before", async () => {
  const { vault } = await newVault();
  const { hash } = await put(vault, IMAGE, PICTURE);
  expect(await clean()).toMatchObject({ outcome: "done", vaults: 1, attachments: 1, unused: 0 });

  await remove(vault, IMAGE);
  later(30 * DAY);
  expect(await clean()).toMatchObject({ unused: 0, versions: 0 });

  later(1);
  const size = PICTURE.length;
  const seen = { attachments: 1, bytes: size, unused: 1, unusedBytes: size };
  expect(await clean()).toMatchObject({ ...seen, versions: 1, due: 0, deleted: 0 });

  later(30 * DAY - 1);
  expect(await clean()).toMatchObject({ ...seen, versions: 0, due: 0, deleted: 0 });
  expect(await stored()).toEqual([hash]);

  later(1);
  const gone = { due: 1, dueBytes: size, deleted: 1, deletedBytes: size };
  expect(await clean()).toMatchObject({ ...seen, ...gone });
  expect(await stored()).toEqual([]);
  expect(await remembered()).toEqual([]);
  expect(await clean()).toMatchObject({ attachments: 0, unused: 0, deleted: 0 });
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
  // By now another one would be unused, and that one due.
  await put(one.vault, "other.png", "another picture");
  await remove(one.vault, "other.png");
  later(31 * DAY);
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
  await put(vault, "other.png", "another picture");
  await remove(vault, "other.png");
  later(31 * DAY);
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

test("what is in use is neither deleted nor written, however often it runs", async () => {
  const { vault } = await newVault();
  await put(vault, IMAGE, PICTURE);
  const { version } = await put(vault, "note.md", "text");
  later(DAY);
  await vault.write(notePath("note.md"), encodeUtf8("more"), version);
  const all = async () => ({
    stored: (await env.ATTACHMENTS.list()).objects.map(({ key, uploaded }) => [key, uploaded]),
    rows: await runInDurableObject(vault, (_vault, { storage: { sql } }) =>
      ["files", "history", "trash", "changes"].map((table) =>
        sql.exec(`SELECT * FROM ${table}`).toArray(),
      ),
    ),
  });
  const before = await all();

  for (const days of [28, 28, 28]) {
    later(days * DAY);
    await clean();
  }

  expect(await all()).toEqual(before);
});

test("an image goes with its thumbnail, whatever way that was made", async () => {
  const { vault } = await newVault();
  const { hash: kept } = await put(vault, "kept.png", "another picture");
  const hash = await makeDue(vault);
  const thumbnails = ["96x96-cover-webp", "older"].map((way) => `thumbnails/${way}/`);
  for (const place of thumbnails) {
    await env.ATTACHMENTS.put(place + hash, "small");
    await env.ATTACHMENTS.put(place + kept, "small");
  }

  expect(await clean()).toMatchObject({ deleted: 1, deletedBytes: PICTURE.length + 10 });

  expect(await stored()).toEqual([kept, ...thumbnails.map((place) => place + kept)]);
});

/** What a vault gives for the file at `path`, over HTTP, as an app reads it. */
const download = async (id: string, path: string) =>
  (await api(token, "GET", `/api/vaults/${id}/files?path=${encodeURIComponent(path)}`)).text();

/** Uploads the picture to `path` over HTTP, as an app does. */
const upload = async (id: string, path: string, withHash: boolean) => {
  const body = encodeUtf8(PICTURE);
  const response = await worker.default.fetch(
    `${ORIGIN}/api/vaults/${id}/files?path=${encodeURIComponent(path)}`,
    {
      method: "PUT",
      body,
      headers: {
        Authorization: `Bearer ${token}`,
        "Kushi-Api-Version": "1",
        "If-None-Match": "*",
        "Content-Length": String(body.byteLength),
        ...(withHash ? { [HASH_HEADER]: sha256Hex(body) } : {}),
      },
    },
  );
  expect(response.status).toBeLessThan(300);
};

/**
 * Has `during` happen while the cleanup goes through R2: after the vaults told
 * what they use, before it deletes. It runs inside the cleanup's object, so it
 * needs its own stubs of the vaults (`vaultAt`).
 */
const cleanDuring = async (during: () => Promise<unknown>) => {
  const list = env.ATTACHMENTS.list.bind(env.ATTACHMENTS);
  vi.spyOn(env.ATTACHMENTS, "list").mockImplementationOnce(async (options) => {
    await during();
    return list(options);
  });
  const told = await clean();
  expect(told.outcome).toBe("done");
  return told;
};

describe.each([
  ["with its hash", true],
  ["without its hash", false],
])("the same content uploaded again %s", (_how, withHash) => {
  test("while the cleanup looks is there to read, and not due", async () => {
    const { id, vault } = await newVault();
    await makeDue(vault);
    token = await freshToken();

    expect(await cleanDuring(() => upload(id, "again.png", withHash))).toMatchObject({
      outcome: "done",
      deleted: 0,
    });

    expect(await download(id, "again.png")).toBe(PICTURE);
    later(DAY);
    token = await freshToken();
    expect(await clean()).toMatchObject({ unused: 0 });
    expect(await download(id, "again.png")).toBe(PICTURE);
  });

  test("while R2 deletes it waits, and is stored anew", async () => {
    const { id, vault } = await newVault();
    await makeDue(vault);
    token = await freshToken();
    const deleteNow = env.ATTACHMENTS.delete.bind(env.ATTACHMENTS);
    // Plain values, looked at again and again: a promise settled from outside
    // the object crashes workerd.
    const order: string[] = [];
    let isHeld = true;
    vi.spyOn(env.ATTACHMENTS, "delete").mockImplementationOnce(async (keys) => {
      order.push("deleting");
      await vi.waitUntil(() => !isHeld);
      await deleteNow(keys);
      order.push("deleted");
    });

    const cleaning = cleanupObject(env).run();
    await vi.waitUntil(() => order.length > 0);
    const uploading = upload(id, "again.png", withHash).then(() => order.push("uploaded"));
    // Long enough for the upload to have ended, were it not waiting.
    await new Promise((resolve) => setTimeout(resolve, 200));
    isHeld = false;
    await Promise.all([cleaning, uploading]);

    expect(order).toEqual(["deleting", "deleted", "uploaded"]);
    expect(await download(id, "again.png")).toBe(PICTURE);
  });
});

test("the same content a vault stores itself while the cleanup looks is there to read", async () => {
  const { id, vault } = await newVault();
  await makeDue(vault);
  token = await freshToken();

  expect(await cleanDuring(() => put(vaultAt(id), "again.png", PICTURE))).toMatchObject({
    deleted: 0,
  });

  expect(await download(id, "again.png")).toBe(PICTURE);
});

test("put back from the trash or the history while the cleanup looks, an attachment is there to read", async () => {
  const { id, vault } = await newVault();
  const { version } = await put(vault, "old.png", "first");
  later(DAY);
  const second = await vault.write(notePath("old.png"), encodeUtf8("second"), version);
  await put(vault, IMAGE, PICTURE);
  await remove(vault, IMAGE);
  later(29 * DAY);
  token = await freshToken();

  await cleanDuring(async () => {
    const [trashed] = await vaultAt(id).trash();
    await vaultAt(id).restoreTrashed(trashed?.id ?? panic("It is not in the trash."));
  });
  expect(await download(id, IMAGE)).toBe(PICTURE);

  const current = second._tag === "Ok" ? second.value.version : panic("It was not written.");
  const versions = await vault.history(notePath("old.png"));
  const oldest = versions._tag === "Ok" ? versions.value.at(-1) : undefined;
  await cleanDuring(() =>
    vaultAt(id).restoreVersion(notePath("old.png"), oldest?.id ?? panic("No version."), current),
  );
  expect(await download(id, "old.png")).toBe("first");
});

test("when much of all there is would go at once, nothing does, and the event says so", async () => {
  const { vault } = await newVault();
  const names = Array.from({ length: 11 }, (_, index) => `${index}.png`);
  for (const name of names) await put(vault, name, name);
  for (const name of names) await remove(vault, name);
  for (let index = 0; index < 10; index += 1)
    await put(vault, `kept-${index}.png`, `kept ${index}`);
  later(31 * DAY);
  await clean();
  later(30 * DAY);

  const many = { attachments: 21, unused: 11, due: 11 };
  const told = await clean();
  expect(told).toMatchObject({ outcome: "stopped", reason: "tooMany", ...many });
  expect(told.deleted).toBeUndefined();
  expect(await stored()).toHaveLength(21);

  // One more in use, and it is no longer more than half.
  await put(vault, "one-more.png", "one more");
  expect(await clean()).toMatchObject({ outcome: "done", due: 11, deleted: 11 });
  expect(await stored()).toHaveLength(11);
});

test("when R2 does not delete, what is due stays so, and goes the next day", async () => {
  const { vault } = await newVault();
  await makeDue(vault);
  vi.spyOn(env.ATTACHMENTS, "delete").mockRejectedValueOnce(new Error("R2 is down"));

  const failed = { outcome: "stopped", reason: "deleteFailed", due: 1, deleted: 0 };
  expect(await clean()).toMatchObject(failed);
  expect(await remembered()).toHaveLength(1);

  later(DAY);
  expect(await clean()).toMatchObject({ outcome: "done", deleted: 1 });
});

test("when a vault does not answer, what is due stays", async () => {
  const [one, broken] = [await newVault(), await newVault()];
  const hash = await makeDue(one.vault);
  await runInDurableObject(broken.vault, (_vault, { storage }) => {
    storage.sql.exec("DROP TABLE trash");
  });

  expect(await clean()).toMatchObject({ outcome: "stopped", reason: "vaultFailed" });
  expect(await stored()).toEqual([hash]);
});

test.each(["vaultFailed", "bucketFailed"])(
  "stopped by %s, no history is gone either",
  async (reason) => {
    const [one, other] = [await newVault(), await newVault()];
    await put(one.vault, "note.md", "text");
    await remove(one.vault, "note.md");
    later(31 * DAY);
    if (reason === "bucketFailed") {
      vi.spyOn(env.ATTACHMENTS, "list").mockRejectedValue(new Error("R2 is down"));
    } else {
      await runInDurableObject(other.vault, (_vault, { storage }) => {
        storage.sql.exec("DROP TABLE trash");
      });
    }

    expect(await clean()).toMatchObject({ outcome: "stopped", reason });

    const versions = await runInDurableObject(one.vault, (_vault, { storage: { sql } }) =>
      sql.exec("SELECT path FROM history").toArray(),
    );
    expect(versions).toEqual([{ path: "note.md" }]);
  },
);

test("R2 deleting late what it said it did not, the same content uploaded meanwhile was written again", async () => {
  const { id, vault } = await newVault();
  const hash = await makeDue(vault);
  token = await freshToken();
  vi.spyOn(env.ATTACHMENTS, "delete").mockRejectedValueOnce(new Error("R2 took too long"));
  expect(await clean()).toMatchObject({ reason: "deleteFailed" });
  const before = await env.ATTACHMENTS.head(hash);

  await upload(id, "again.png", true);

  expect((await env.ATTACHMENTS.head(hash))?.version).not.toBe(before?.version);
  expect(await download(id, "again.png")).toBe(PICTURE);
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
  expect(told.map(({ outcome }) => outcome)).toEqual(["unfinished", "unfinished", "done"]);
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
  expect(log.cleanups()).toMatchObject([{ outcome: "done", attachments: 3, unused: 0 }]);
});
