// Deleting a vault and restoring it (最近刪除的筆記庫, ADR 0030), over the
// Worker's own routes, and what the daily cleanup does with it after 30 days.
import { env, exports as worker } from "cloudflare:workers";
import {
  createScheduledController,
  evictDurableObject,
  reset,
  runInDurableObject,
} from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { call, createIntegrationKey } from "../access/testing.ts";
import { ACCOUNT_MIGRATIONS } from "../auth/account-migrations.ts";
import { accounts } from "../auth/session.ts";
import { captureLog } from "../diagnostics/testing.ts";
import handler from "../index.ts";
import { mcpClient, parsed, registerMcpClient, VAULTS } from "../mcp/testing.ts";
import {
  api,
  authorize,
  type Browser,
  createVault,
  grantDirectly,
  ORIGIN,
  signedInOwner,
} from "../oauth/testing.ts";

const DAY = 24 * 60 * 60 * 1000;
const ALL = { access: "write", vaults: "all" } as const;
const NOTE = "/files?path=note.md";

let owner: Browser;
let token = "";

beforeEach(async () => {
  await reset();
  owner = await signedInOwner();
  token = (await authorize(owner, ALL)).access_token;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const vaultOf = (id: string) => env.VAULT.get(env.VAULT.idFromName(id));
const put = (id: string, path: string, content: string) =>
  vaultOf(id).create(notePath(path), encodeUtf8(content));
const remove = (id: string, by = token) => api(by, "DELETE", `/api/vaults/${id}`);
const restore = (id: string, by = token) => api(by, "POST", `/api/vaults/${id}/restore`);
const listed = async (by = token): Promise<unknown> => (await api(by, "GET", "/api/vaults")).json();

/** From here on the clock stands still, and `later` moves it. */
const stopClock = () => vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
/** So much later, with a token of then. */
const later = async (ms: number): Promise<string> => {
  vi.setSystemTime(Date.now() + ms);
  // The provider writes a token as `userId:grantId:secret`.
  return (await grantDirectly(token.split(":")[0] ?? "", ALL)).access_token;
};
const clean = async () => {
  const log = captureLog();
  await handler.scheduled(createScheduledController(), env);
  const told = log.cleanups().at(-1) ?? panic("The cleanup told nothing.");
  vi.restoreAllMocks();
  return told;
};

describe("a vault deleted", () => {
  test("is in nobody's list, and nothing reads or writes it", async () => {
    const id = await createVault(token, "測試");
    await put(id, "note.md", "a note");
    const key = await createIntegrationKey(owner, {
      name: "key",
      vaults: "all",
      abilities: ["read", "write"],
    });
    const agent = await registerMcpClient();
    const mcp = (await authorize(owner, ALL, agent)).access_token;

    expect((await remove(id)).status).toBe(204);

    expect(await listed()).toMatchObject({ vaults: [] });
    for (const bearer of [token, key.key, mcp]) {
      for (const [method, path] of [
        ["GET", "/list"],
        ["GET", NOTE],
        ["DELETE", NOTE],
      ] as const) {
        const response = await call(bearer, method, `/api/vaults/${id}${path}`, undefined, {
          "If-Match": "1",
        });
        expect(response.status).toBe(403);
      }
    }
    const client = await mcpClient(mcp);
    expect(parsed(await client.callTool({ name: "list_vaults", arguments: {} }), VAULTS)).toEqual({
      vaults: [],
    });
  });

  test("is told of to an app, with when and on which device; to a key and an MCP client it never was", async () => {
    const id = await createVault(token, "測試");
    await remove(id);

    const deletedAt: unknown = expect.any(Number);
    const by: unknown = expect.stringContaining("Kushi");
    const deletion = { deletedAt, by };
    expect(await listed()).toEqual({
      vaults: [],
      deleted: [{ id, name: "測試", ...deletion }],
      purged: [],
      trashPage: true,
      changeHistory: true,
    });
    expect(await (await api(token, "GET", `/api/vaults/${id}/list`)).json()).toEqual({
      error: "forbidden",
      deleted: deletion,
    });

    const key = await createIntegrationKey(owner, {
      name: "key",
      vaults: "all",
      abilities: ["read", "write"],
    });
    const mcp = (await authorize(owner, ALL, await registerMcpClient())).access_token;
    for (const bearer of [key.key, mcp]) {
      expect(await (await call(bearer, "GET", "/api/vaults")).json()).toEqual({ vaults: [] });
      const refused = await call(bearer, "GET", `/api/vaults/${id}/list`);
      expect(await refused.json()).toEqual({ error: "forbidden" });
    }
  });

  test("closes its live connections, and opens none with a ticket given before", async () => {
    const id = await createVault(token, "測試");
    const { ticket } = await (
      await api(token, "POST", `/api/vaults/${id}/live`)
    ).json<{ ticket: string }>();
    const opened = await vaultOf(id).fetch(
      `${ORIGIN}/live/vaults/${id}?ticket=${ticket}&cursor=0`,
      {
        headers: { Upgrade: "websocket" },
      },
    );
    const socket = opened.webSocket ?? panic("No socket.");
    const closed = new Promise<number>((resolve) => {
      socket.addEventListener("close", ({ code }) => resolve(code));
    });
    socket.accept();
    const late = await (
      await api(token, "POST", `/api/vaults/${id}/live`)
    ).json<{ ticket: string }>();

    await remove(id);

    expect(await closed).toBe(1008);
    const refused = await worker.default.fetch(
      `${ORIGIN}/live/vaults/${id}?ticket=${late.ticket}&cursor=0`,
      {
        headers: { Upgrade: "websocket" },
      },
    );
    expect(refused.status).toBe(403);
  });

  test("leaves its name free, and gets a number after it when restored", async () => {
    const first = await createVault(token, "測試");
    await remove(first);
    const second = await createVault(token, "測試");
    await remove(second);
    await createVault(token, "測試");

    expect(await (await restore(first)).json()).toEqual({ id: first, name: "測試 2" });
    expect(await (await restore(second)).json()).toEqual({ id: second, name: "測試 3" });
  });

  test("a name as long as one may be is cut to make room for the number", async () => {
    const long = "字".repeat(64);
    const id = await createVault(token, long);
    await remove(id);
    await createVault(token, long);
    expect(await (await restore(id)).json()).toEqual({ id, name: `${"字".repeat(62)} 2` });
  });
});

describe("who may delete and restore", () => {
  test("not an integration key, nor an MCP client, nor an app that only reads or was not given the vault", async () => {
    const id = await createVault(token, "測試");
    const other = await createVault(token, "another");
    const key = await createIntegrationKey(owner, {
      name: "key",
      vaults: "all",
      abilities: ["read", "append", "write"],
    });
    const mcp = (await authorize(owner, ALL, await registerMcpClient())).access_token;
    const reader = (await authorize(owner, { access: "read", vaults: "all" })).access_token;
    const elsewhere = (await authorize(owner, { access: "write", vaults: [other] })).access_token;
    const refused = [key.key, mcp, reader, elsewhere];

    for (const bearer of refused) expect((await remove(id, bearer)).status).toBe(403);
    expect(await listed()).toMatchObject({ deleted: [], vaults: [{ id }, { id: other }] });

    await remove(id);
    for (const bearer of refused) expect((await restore(id, bearer)).status).toBe(403);
    expect(await listed()).toMatchObject({ deleted: [{ id }] });
  });

  test("an app given only that vault", async () => {
    const id = await createVault(token, "測試");
    const only = (await authorize(owner, { access: "write", vaults: [id] })).access_token;
    expect((await remove(id, only)).status).toBe(204);
    expect((await restore(id, only)).status).toBe(200);
  });

  test("one that is not there, or not deleted, is neither deleted nor restored", async () => {
    const id = await createVault(token, "測試");
    expect((await remove("nothing")).status).toBe(403);
    expect((await restore(id)).status).toBe(404);
    await remove(id);
    expect((await remove(id)).status).toBe(403);
  });
});

test("what a vault has in it is told: dot entries not counted, and to an app only", async () => {
  const id = await createVault(token, "測試");
  await put(id, "a.md", "a");
  await put(
    id,
    "b.md",
    "---\npublished_to: 2026/b/index.md\npublished_url: https://example.com/b\n---\nb",
  );
  await put(id, "picture.png", "a picture");
  await put(id, ".kushi/ignore", "node_modules");
  const day = { title: "x", day: null, description: "", parent: null };
  const author = { actor: "device", clientName: "Kushi" };
  const added = [await vaultOf(id).addTask(day, author), await vaultOf(id).addTask(day, author)];
  expect(added).toMatchObject([{ _tag: "Ok" }, { _tag: "Ok" }]);
  expect(await (await api(token, "GET", `/api/vaults/${id}/contents`)).json()).toEqual({
    notes: 2,
    otherFiles: 1,
    tasks: 2,
    published: 1,
  });
  const mcp = (await authorize(owner, ALL, await registerMcpClient())).access_token;
  expect((await call(mcp, "GET", `/api/vaults/${id}/contents`)).status).toBe(403);
});

describe("a vault restored", () => {
  test("has all it had: notes, history, trash, also what was about to be forgotten when it was deleted", async () => {
    stopClock();
    const id = await createVault(token, "測試");
    await put(id, "note.md", "a note");
    const picture = await put(id, "old.png", "a picture");
    const { version } = picture._tag === "Ok" ? picture.value : panic("It was not created.");
    await vaultOf(id).deleteFile(notePath("old.png"), version);
    await put(id, "picture.png", "another picture");
    await put(id, ".kushi/tasks.json", "{}");
    await put(id, ".kushi/settings.json", "{}");
    token = await later(29 * DAY);
    const before = await vaultOf(id).list();
    await remove(id);
    token = await later(29 * DAY);

    // What only its trash has is used all the while.
    expect(await clean()).toMatchObject({ vaults: 1, purged: 0, attachments: 3, unused: 0 });
    expect((await restore(id)).status).toBe(200);

    expect(await vaultOf(id).list()).toEqual(before);
    expect(await vaultOf(id).history(notePath("note.md"))).toMatchObject({ value: [{}] });
    expect(await vaultOf(id).trash()).toMatchObject([{ path: "old.png" }]);
    expect(await clean()).toMatchObject({ unused: 0, versions: 0 });
    // And it says so, its own 30 days being over.
    expect(await vaultOf(id).trash()).toMatchObject([
      { path: "old.png", keptUntil: Date.now() + 30 * DAY },
    ]);

    // 30 days on, what was in the trash before is forgotten as ever.
    token = await later(30 * DAY + 1);
    expect(await vaultOf(id).trash()).toEqual([]);
  });

  test("and deleted again, it still keeps what it had the first time", async () => {
    stopClock();
    const id = await createVault(token, "測試");
    const picture = await put(id, "old.png", "a picture");
    const { version } = picture._tag === "Ok" ? picture.value : panic("It was not created.");
    await vaultOf(id).deleteFile(notePath("old.png"), version);
    for (let times = 0; times < 2; times += 1) {
      await remove(id);
      token = await later(25 * DAY);
      await restore(id);
    }
    expect(await vaultOf(id).trash()).toMatchObject([{ path: "old.png" }]);
  });
});

test("an account from before vaults could be deleted keeps its vaults, in the order they were made", async () => {
  const ids = [await createVault(token, "b"), await createVault(token, "a")];
  await runInDurableObject(accounts(env), (_accounts, { storage: { sql } }) => {
    sql.exec("DROP INDEX vaults_by_name");
    for (const column of ["deleted_at", "deleted_by", "purged_at"]) {
      sql.exec(`ALTER TABLE vaults DROP COLUMN ${column}`);
    }
    sql.exec("UPDATE schema_version SET version = ?", ACCOUNT_MIGRATIONS.length - 1);
  });
  await evictDurableObject(accounts(env));

  expect(await listed()).toMatchObject({ vaults: [{ id: ids[0] }, { id: ids[1] }] });
  expect((await api(token, "POST", "/api/vaults", { name: "a" })).status).toBe(409);
});

describe("30 days after it was deleted", () => {
  test("a vault cannot be restored, the cleanup deletes all in it, and its attachments are unused from then", async () => {
    stopClock();
    const id = await createVault(token, "測試");
    const kept = await createVault(token, "kept");
    await put(id, "note.md", "a note");
    await put(id, "picture.png", "a picture");
    await remove(id);
    token = await later(30 * DAY - 1);
    expect(await clean()).toMatchObject({ vaults: 2, purged: 0, unused: 0 });

    token = await later(1);
    expect((await restore(id)).status).toBe(404);
    expect(await listed()).toMatchObject({ deleted: [], purged: [] });

    expect(await clean()).toMatchObject({ vaults: 1, purged: 1, unused: 1, due: 0 });
    // As it starts the next time: with nothing in it.
    await evictDurableObject(vaultOf(id));
    expect(await vaultOf(id).list()).toMatchObject({ entries: [] });
    expect(await vaultOf(id).contents()).toEqual({
      notes: 0,
      otherFiles: 0,
      tasks: 0,
      published: 0,
    });
    await runInDurableObject(vaultOf(id), (_vault, { storage: { sql } }) => {
      for (const table of ["files", "history", "trash", "changes"]) {
        expect(sql.exec(`SELECT * FROM ${table}`).toArray()).toEqual([]);
      }
    });
    expect(await listed()).toEqual({
      vaults: [{ id: kept, name: "kept" }],
      deleted: [],
      purged: [id],
      trashPage: true,
      changeHistory: true,
    });
    expect(await clean()).toMatchObject({ purged: 0, unused: 1 });

    await later(30 * DAY);
    expect(await clean()).toMatchObject({ unused: 1, due: 1, deleted: 1 });
  });

  test("the only vault deleted, the cleanup still goes through the attachments", async () => {
    stopClock();
    const id = await createVault(token, "測試");
    await put(id, "picture.png", "a picture");
    await remove(id);
    await later(30 * DAY);
    expect(await clean()).toMatchObject({ outcome: "done", vaults: 0, purged: 1, unused: 1 });
  });
});
