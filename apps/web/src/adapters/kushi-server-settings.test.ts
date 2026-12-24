// The settings file (`.kushi/settings.json`) of a vault on a Kushi server:
// kept on the device, and merged as the pending list (待送清單) sends it.
import { expect, test, vi } from "vitest";
import { settingsPath } from "@kushi/core/core/settings/index.ts";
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

const settings = (folder: string) =>
  JSON.stringify({
    version: 1,
    changedAt: "2026-12-23T09:00:00.000Z",
    dailyNotes: { folder },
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
  const { vault } = kushiServerAdapter("日記本", { ...memory, read: reads }, { cache });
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
    const { vault } = kushiServerAdapter("日記本", { ...memory, write }, { cache: memoryCache() });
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
