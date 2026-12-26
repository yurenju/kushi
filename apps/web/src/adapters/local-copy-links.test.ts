// Which notes of a Local Copy (本機副本) may link to files, told by the
// server's link index (連結索引), over a folder in the origin private file
// system and a memory server.
import { afterEach, describe, expect, test } from "vitest";
import { filesIn, isNote, moveToTrash, type VaultFile } from "@kushi/core/core/vault/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { copyMark } from "@kushi/core/core/saving/copy-mark-testing.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import {
  createMemoryServerVault,
  ServerUnreachable,
  type ServerVault,
} from "@kushi/core/sync/index.ts";
import { localCopyAdapter } from "./local-copy.ts";
import { synced, until } from "./local-copy-testing.ts";

const SCRATCH = "local-copy-links-tests";

afterEach(async () => {
  await (
    await navigator.storage.getDirectory()
  )
    .removeEntry(SCRATCH, { recursive: true })
    .catch(() => undefined);
});

/** A Local Copy of the vault on `server` in a new folder, where nothing syncs by itself after the first sync. */
const open = async (server: ServerVault) => {
  const scratch = await (
    await navigator.storage.getDirectory()
  ).getDirectoryHandle(SCRATCH, { create: true });
  const folder = await scratch.getDirectoryHandle(crypto.randomUUID(), { create: true });
  const { vault, capabilities } = localCopyAdapter({
    copyMark,
    name: "日記本",
    vaultId: "vault-1",
    folder,
    server,
    origin: `https://${folder.name}.test`,
    offlineAccess: { read: () => "folder", write: () => undefined },
    syncDelay: 60_000,
    retryEvery: 60_000,
    lookEvery: 60_000,
    events: new EventTarget(),
  });
  const list = async () => {
    const tree = await vault.listTree();
    if (tree._tag === "Err") return panic("list failed", tree.error);
    return filesIn(tree.value).filter(({ path }) => isNote(path));
  };
  /** The notes that may link to 想法.md, as listed now, or as `notes`; the error's tag when it cannot tell. */
  const mayLink = async (
    notes?: readonly VaultFile[],
  ): Promise<readonly string[] | "VaultAccessFailed"> => {
    const ask = capabilities.mayLinkTo ?? panic("no mayLinkTo");
    const found = await ask([notePath("想法.md")], notes ?? (await list()));
    return found._tag === "Ok" ? found.value.toSorted() : found.error._tag;
  };
  const writeOutside = async (name: string, text: string) => {
    const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
    await writable.write(text);
    await writable.close();
  };
  return { vault, list, mayLink, writeOutside };
};

const openSynced = async (server: ServerVault) => {
  const copy = await open(server);
  await synced(copy.vault);
  return copy;
};

const files = { "想法.md": "", "連.md": "[[想法]]", "甲.md": "甲", "乙.md": "乙" };

describe("the notes of a Local Copy that may link to a file (連結索引)", () => {
  test("in line with the server, are those its index has", async () => {
    const { mayLink } = await openSynced(createMemoryServerVault({ files }));
    expect(await mayLink()).toEqual(["連.md"]);
  });

  test("count one changed in Kushi and not synced yet, listed before the change or after", async () => {
    const { vault, list, mayLink } = await openSynced(createMemoryServerVault({ files }));
    const before = await list();
    const read = await vault.readNote(notePath("甲.md"));
    const { version } =
      read._tag === "Ok" ? read.value : panic("甲.md is not readable", read.error);
    await vault.writeNote(notePath("甲.md"), "[[想法]]", version);
    expect(await mayLink(before)).toEqual(["甲.md", "連.md"].toSorted());
    expect(await mayLink()).toEqual(["甲.md", "連.md"].toSorted());
  });

  test("count one another program wrote or made in the folder, not synced yet", async () => {
    const { mayLink, writeOutside } = await openSynced(createMemoryServerVault({ files }));
    await writeOutside("甲.md", "看 [[想法]]");
    await writeOutside("新.md", "[[想法]]");
    expect(await mayLink()).toEqual(["新.md", "甲.md", "連.md"].toSorted());
  });

  test("leave out one deleted here, not synced yet", async () => {
    const { vault, mayLink } = await openSynced(createMemoryServerVault({ files }));
    await moveToTrash(vault, notePath("連.md"));
    expect(await mayLink()).toEqual([]);
  });

  test("cannot be told while another device's rename of one is not in the folder yet", async () => {
    const server = createMemoryServerVault({ files });
    const { mayLink } = await openSynced(server);
    await server.move(notePath("連.md"), notePath("新連.md"), { links: "keep" });
    expect(await mayLink()).toBe("VaultAccessFailed");
  });

  test("cannot be told before the first sync is done", async () => {
    const server = createMemoryServerVault({ files });
    const held = Promise.withResolvers<void>();
    const copy = await open({
      ...server,
      read: async (path) => {
        await held.promise;
        return server.read(path);
      },
      readMany: async (paths) => {
        await held.promise;
        return server.readMany(paths);
      },
    });
    expect(await copy.mayLink()).toBe("VaultAccessFailed");
    held.resolve();
    await synced(copy.vault);
    expect(await copy.mayLink()).toEqual(["連.md"]);
  });

  test("cannot be told by a server that does not answer, or is known to be out of reach", async () => {
    const server = createMemoryServerVault({ files });
    let reachable = true;
    let asked = 0;
    const refused = () => err(new ServerUnreachable("offline"));
    const { vault, mayLink } = await openSynced({
      ...server,
      list: async () => (reachable ? server.list() : refused()),
      changesSince: async (cursor) => (reachable ? server.changesSince(cursor) : refused()),
      mayLinkTo: async () => {
        asked += 1;
        return refused();
      },
    });
    expect(await mayLink()).toBe("VaultAccessFailed");
    expect(asked).toBe(1);
    reachable = false;
    vault.remote.retryNow?.();
    await until(vault, () => !vault.remote.online());
    expect(await mayLink()).toBe("VaultAccessFailed");
    expect(asked).toBe(1);
  });
});
