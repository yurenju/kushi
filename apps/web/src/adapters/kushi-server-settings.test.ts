// The settings file (`.kushi/settings.json`) of a vault on a Kushi server:
// kept on the device, and merged as the pending list (待送清單) sends it.
import { expect, test, vi } from "vitest";
import { settingsPath } from "@kushi/core/core/settings/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { err } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import {
  createMemoryServerVault,
  ServerFailed,
  ServerUnreachable,
  type ServerVault,
} from "@kushi/core/sync/index.ts";
import { unwrap } from "@kushi/core/sync/single-file-testing.ts";
import { kushiServerAdapter } from "./kushi-server-vault.ts";
import { memoryCache } from "./local-cache.ts";
import { copyMark } from "@kushi/core/core/saving/copy-mark-testing.ts";

const settings = (folder: string, more: object = {}) =>
  JSON.stringify({
    version: 1,
    changedAt: "2026-12-23T09:00:00.000Z",
    dailyNotes: { folder, ...more },
  });

test("the server failing to give it does not take the vault offline; it is asked for again", async () => {
  const memory = createMemoryServerVault({
    files: { "a.md": "", [settingsPath]: settings("日記") },
  });
  let failing = true;
  const reads = vi.fn<ServerVault["read"]>(async (path) =>
    failing ? err(new ServerFailed(500)) : memory.read(path),
  );
  const cache = memoryCache();
  const { vault } = kushiServerAdapter("日記本", { ...memory, read: reads }, { copyMark, cache });
  await vault.listTree();
  await vi.waitFor(() => expect(reads).toHaveBeenCalled());
  await vault.listTree();
  expect(vault.remote.online()).toBe(true);
  failing = false;
  await vault.listTree();
  await vi.waitFor(async () => expect(await cache.readNote(settingsPath)).toBeDefined());
});

test("changed at the same time on both, it is the same one whichever device sends last", async () => {
  const [here, there] = [settings("專案"), settings("日誌")];
  const results = [];
  for (const [mine, theirs] of [
    [here, there],
    [there, here],
  ] as const) {
    const memory = createMemoryServerVault({ files: { [settingsPath]: settings("日記") } });
    let reachable = true;
    const write: ServerVault["write"] = async (...args) =>
      reachable ? memory.write(...args) : err(new ServerUnreachable("offline"));
    const { vault } = kushiServerAdapter(
      "日記本",
      { ...memory, write },
      { copyMark, cache: memoryCache() },
    );
    await vault.listTree();
    const { version } = unwrap(await vault.readNote(settingsPath));
    reachable = false;
    unwrap(await vault.writeNote(settingsPath, mine, version));
    const phone = memory.asDevice("phone");
    const before = unwrap(await phone.read(settingsPath));
    unwrap(await phone.write(settingsPath, encodeUtf8(theirs), before.version));
    reachable = true;
    await vault.listTree();
    await vi.waitFor(() => expect(vault.remote.pending()).toBe(0));
    results.push(new TextDecoder().decode(unwrap(await phone.read(settingsPath)).content));
    const files = unwrap(await phone.list()).entries.filter(({ kind }) => kind === "file");
    expect(files.map(({ path }) => path)).toEqual([settingsPath]);
  }
  expect([here, there]).toContain(results[0]);
  expect(results[1]).toBe(results[0]);
});

test("the template it names is kept on the device, unopened, and again as it changes or another is chosen", async () => {
  const [daily, other] = [notePath("範本/每日.md"), notePath("範本/另一篇.md")];
  const memory = createMemoryServerVault({
    files: {
      [daily]: "一",
      [other]: "二",
      "a.md": "",
      [settingsPath]: settings("日記", { template: daily }),
    },
  });
  const cache = memoryCache();
  const { vault } = kushiServerAdapter("日記本", memory, { copyMark, cache });
  const kept = async (path: typeof daily) => (await cache.readNote(path))?.text;
  await vault.listTree();
  await vi.waitFor(async () => expect(await kept(daily)).toBe("一"));
  expect(await kept(other)).toBeUndefined();

  const phone = memory.asDevice("phone");
  const { version } = unwrap(await phone.read(daily));
  unwrap(await phone.write(daily, encodeUtf8("改過"), version));
  await vault.listTree();
  await vi.waitFor(async () => expect(await kept(daily)).toBe("改過"));

  // Chosen here, it does not wait for the vault to be listed again.
  const now = unwrap(await vault.readNote(settingsPath));
  const chosen = settings("日記", { template: other });
  unwrap(await vault.writeNote(settingsPath, chosen, now.version));
  await vi.waitFor(async () => expect(await kept(other)).toBe("二"));
});
