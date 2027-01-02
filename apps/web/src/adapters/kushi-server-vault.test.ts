import { afterEach, describe, expect, test, vi } from "vitest";
import {
  type FileVersion,
  FileTooLarge,
  NoteTooLarge,
  filesIn,
  isNote,
  type Vault,
  type VaultEntry,
  type VaultFile,
} from "@kushi/core/core/vault/index.ts";
import {
  describeVaultContract,
  notePath,
  type VaultSeed,
} from "@kushi/core/core/vault/vault-contract.ts";
import { describeCapabilitiesContract } from "@kushi/core/sync/capabilities-contract.ts";
import { err, ok, panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import {
  createMemoryRecorder,
  diagnosticId,
  type EventTag,
} from "@kushi/core/sync/diagnostics/index.ts";
import { openForEditing, saveNote } from "@kushi/core/core/saving/index.ts";
import {
  createMemoryServerVault,
  type MemoryServerVault,
  ServerFailed,
  ServerUnreachable,
  type ServerVault,
  type SizeLimits,
  Unauthenticated,
} from "@kushi/core/sync/index.ts";
import { indexedDbAttachmentCache } from "./attachment-cache.ts";
import { kushiServerAdapter, kushiServerVault } from "./kushi-server-vault.ts";
import { type LocalCache, memoryCache } from "./local-cache.ts";
import type { RemoteVault } from "./remote-vault.ts";
import { copyMark } from "@kushi/core/core/saving/copy-mark-testing.ts";

const deleteDatabase = (name: string) =>
  new Promise((resolve) => {
    indexedDB.deleteDatabase(name).onsuccess = resolve;
  });

describeVaultContract(async (seed) =>
  kushiServerVault(
    seed.name,
    createMemoryServerVault({ files: seed.files, folders: seed.folders ?? [] }),
    { copyMark },
  ),
);

describeCapabilitiesContract(async (seed) =>
  kushiServerAdapter(
    seed.name,
    createMemoryServerVault({ files: seed.files, folders: seed.folders ?? [] }),
    { copyMark },
  ),
);

// The same vault, its requests told as part of an operation (`RemoteStatus.inOperation`).
const inOperation = (seed: VaultSeed) => {
  const server = createMemoryServerVault({ files: seed.files, folders: seed.folders ?? [] });
  const { vault } = kushiServerAdapter(seed.name, server, {
    copyMark,
    serverFor: () => ({ ...server }),
  });
  const operation = diagnosticId("operation-1") ?? panic("not an ID");
  return vault.remote.inOperation?.(operation) ?? panic("no inOperation");
};
describeVaultContract(async (seed) => inOperation(seed).vault);
describeCapabilitiesContract(async (seed) => inOperation(seed));

describe("watching a vault on a Kushi server", () => {
  test("tells of the paths another device changes, and not of what this device wrote", async () => {
    const server = createMemoryServerVault({ files: { "a.md": "一" } });
    const { vault, capabilities } = kushiServerAdapter("筆記", server, { copyMark });
    const told: string[] = [];
    const stop = capabilities.watch?.((path) => told.push(path)) ?? panic("no watch");
    await vi.waitFor(() => expect(server.subscribers()).toBe(1));

    const read = await vault.readNote(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");
    await vault.writeNote(notePath("a.md"), "二", read.value.version);
    await vault.createNote(notePath("這台寫的.md"), "");
    await server.create(notePath("別台寫的.md"), encodeUtf8(""));

    await vi.waitFor(() => expect(told).toEqual(["別台寫的.md"]));
    stop();
    return undefined;
  });
});

describe("whether a vault on a Kushi server has a change on its way", () => {
  test("while a write waits for the server's answer, told of as it starts and ends, not while the list is asked for", async () => {
    const server = createMemoryServerVault({ files: { "a.md": "一" } });
    const { promise: held, resolve: letThrough } = Promise.withResolvers<void>();
    const vault = kushiServerVault(
      "日記本",
      {
        ...server,
        write: async (...args) => {
          await held;
          return server.write(...args);
        },
      },
      { copyMark },
    );
    const told: boolean[] = [];
    vault.remote.subscribe(() => told.push(vault.remote.transferring()));
    await vault.listTree();
    const read = await vault.readNote(notePath("a.md"));
    const { version } = read._tag === "Ok" ? read.value : panic("a.md is not readable", read.error);
    expect(told.length).toBeGreaterThan(0);
    expect(told).not.toContain(true);

    const writing = vault.writeNote(notePath("a.md"), "二", version);
    await vi.waitFor(() => expect(told.at(-1)).toBe(true));
    letThrough();
    expect((await writing)._tag).toBe("Ok");
    expect(told.at(-1)).toBe(false);
  });
});

describe("watching a vault while this device moves", () => {
  test("does not tell of this device's own move, nor of the links it rewrote", async () => {
    const server = createMemoryServerVault({
      files: { "舊/a.md": "一", "b.md": "見 [[a]]", "c.md": "見 [[舊/a]]" },
    });
    const { capabilities } = kushiServerAdapter("筆記", server, { copyMark });
    const told: string[] = [];
    const stop = capabilities.watch?.((path) => told.push(path)) ?? panic("no watch");
    await vi.waitFor(() => expect(server.subscribers()).toBe(1));

    const renamed = await (capabilities.renameWithLinks ?? panic("no rename"))(
      notePath("舊/a.md"),
      notePath("新/甲.md"),
    );
    await server.create(notePath("別台寫的.md"), encodeUtf8(""));

    expect(renamed._tag).toBe("Ok");
    await vi.waitFor(() => expect(told).toEqual(["別台寫的.md"]));
    stop();
    return undefined;
  });
});

describe("trashing a file of a vault on a Kushi server", () => {
  const trashOf = async (server: ServerVault) => {
    const read = await server.trash();
    return read._tag === "Ok" ? read.value.map((file) => file.path) : read;
  };

  test("puts it in the server's trash, logged as deleted, not as another device's change", async () => {
    const server = createMemoryServerVault({ files: { "日記/a.md": "一" } });
    const { vault, capabilities } = kushiServerAdapter("筆記", server, { copyMark });
    const told: string[] = [];
    const stop = capabilities.watch?.((path) => told.push(path)) ?? panic("no watch");
    await vi.waitFor(() => expect(server.subscribers()).toBe(1));
    const read = await vault.readNote(notePath("日記/a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");

    const trashed = await (capabilities.trashFile ?? panic("no trashFile"))(
      notePath("日記/a.md"),
      read.value.version,
    );
    await server.create(notePath("別台寫的.md"), encodeUtf8(""));

    expect(trashed._tag).toBe("Ok");
    expect(await trashOf(server)).toEqual(["日記/a.md"]);
    const log = await server.activity();
    expect(log._tag === "Ok" ? log.value.entries.map((entry) => entry.event) : log).toContainEqual({
      type: "delete",
      path: "日記/a.md",
      kind: "file",
    });
    await vi.waitFor(() => expect(told).toEqual(["別台寫的.md"]));
    stop();
    return undefined;
  });
});

describe("the versions of a note, for the change history (修改紀錄)", () => {
  const path = notePath("a.md");
  const opened = async () => {
    const server = createMemoryServerVault({ files: {} });
    await server.asDevice("phone").create(path, encodeUtf8("一"));
    const { vault } = kushiServerAdapter("筆記", server, { copyMark });
    await vault.listTree();
    const history = vault.remote.history ?? panic("no history");
    const listed = async () => {
      const list = await history.list(path);
      return list._tag === "Ok" ? list.value : panic("not listed", list.error);
    };
    const save = async (text: string) => {
      const read = await vault.readNote(path);
      if (read._tag === "Err") return panic("not read", read.error);
      return vault.writeNote(path, text, read.value.version);
    };
    return { server, vault, history, listed, save };
  };

  test("are listed with who made them, and one can be read", async () => {
    const { history, listed, save } = await opened();
    await save("二");
    const versions = await listed();
    expect(versions.map(({ actor }) => actor?.name)).toEqual(["memory", "phone"]);
    expect(await history.read(path, versions[1]?.id ?? "")).toMatchObject({
      value: { content: encodeUtf8("一") },
    });
  });

  test("one restored is what the note holds here too, as if it was changed elsewhere", async () => {
    const { vault, history, listed, save } = await opened();
    await save("二");
    const [now, before] = await listed();
    const restored = await history.restore(path, before?.id ?? "", now?.hash ?? panic("no hash"));
    expect(restored._tag).toBe("Ok");
    await history.settle();
    expect(await vault.readNote(path)).toMatchObject({ value: { text: "一" } });
  });

  test("none is restored while what was written here cannot be sent", async () => {
    const memory = createMemoryServerVault({ files: {} });
    await memory.create(path, encodeUtf8("一"));
    let takesWrites = true;
    const server: ServerVault = {
      ...memory,
      write: async (...args) =>
        takesWrites ? memory.write(...args) : err(new ServerUnreachable("cut off")),
    };
    const { vault } = kushiServerAdapter("筆記", server, { copyMark });
    await vault.listTree();
    const history = vault.remote.history ?? panic("no history");
    const list = await history.list(path);
    const [now] = list._tag === "Ok" ? list.value : [];
    takesWrites = false;
    const read = await vault.readNote(path);
    if (read._tag === "Err") return panic("not read", read.error);
    await vault.writeNote(path, "一二", read.value.version);

    const restored = await history.restore(path, now?.id ?? "", now?.hash ?? panic("no hash"));

    expect(restored._tag).toBe("Err");
    expect(await vault.readNote(path)).toMatchObject({ value: { text: "一二" } });
    takesWrites = true;
    const after = await history.list(path);
    const newest = after._tag === "Ok" ? (after.value[0]?.id ?? "") : "";
    expect(await history.read(path, newest)).toMatchObject({
      value: { content: encodeUtf8("一二") },
    });
    return undefined;
  });

  test("one is not restored over what another device wrote since", async () => {
    const { server, history, listed, save } = await opened();
    await save("二");
    const [now, before] = await listed();
    const read = await server.read(path);
    if (read._tag === "Err") return panic("not read", read.error);
    await server.asDevice("phone").write(path, encodeUtf8("三"), read.value.version);
    expect(
      await history.restore(path, before?.id ?? "", now?.hash ?? panic("no hash")),
    ).toMatchObject({ error: { _tag: "VersionConflict" } });
    expect(await server.read(path)).toMatchObject({ value: { content: encodeUtf8("三") } });
    return undefined;
  });
});

describe("trashing files while the server cannot be reached (離線時刪除)", () => {
  const AT = new Date(2026, 11, 10, 9, 5);

  /**
   * `memory`, which `state.reachable` takes off the network and back. With
   * `state.loseNextAnswer` it goes off just after the server takes the next
   * write or create, the answer lost.
   */
  const cuttable = (memory: ServerVault) => {
    const state = { reachable: true, loseNextAnswer: false };
    const guarded =
      <A extends unknown[], T>(call: (...args: A) => Promise<T>) =>
      async (...args: A) =>
        state.reachable ? call(...args) : err(new ServerUnreachable("offline"));
    const losable =
      <A extends unknown[], T extends { readonly _tag: string }>(
        call: (...args: A) => Promise<T>,
      ) =>
      async (...args: A) => {
        const answer = await call(...args);
        if (!state.loseNextAnswer || answer._tag === "Err") return answer;
        Object.assign(state, { reachable: false, loseNextAnswer: false });
        return err(new ServerUnreachable("the answer was lost"));
      };
    const server: ServerVault = {
      ...memory,
      apiVersion: guarded(memory.apiVersion),
      list: guarded(memory.list),
      changesSince: guarded(memory.changesSince),
      read: guarded(memory.read),
      write: guarded(losable(memory.write)),
      create: guarded(losable(memory.create)),
      createFolder: guarded(memory.createFolder),
      deleteFile: guarded(memory.deleteFile),
      deleteFolder: guarded(memory.deleteFolder),
      trash: guarded(memory.trash),
      history: guarded(memory.history),
      report: guarded(memory.report),
    };
    return { server, state };
  };

  /** A vault holding `files`, listed, its notes read, and then cut off from its server. */
  const openCutOff = async (
    files: Record<string, string>,
    seed: { readonly folders?: readonly string[]; readonly limits?: SizeLimits } = {},
  ) => {
    const { limits } = seed;
    const memory = createMemoryServerVault(
      { files, folders: seed.folders ?? [] },
      limits === undefined ? {} : { limits },
    );
    const { server, state } = cuttable(memory);
    const cache = memoryCache();
    /** The vault as a page opens it, and what tells it the server is back. */
    const load = () => {
      const events = new EventTarget();
      const adapter = kushiServerAdapter("筆記", server, {
        copyMark,
        cache,
        events,
        now: () => AT,
      });
      const trash = async (raw: string, expected?: FileVersion) => {
        const version = expected ?? (await versionOf(adapter.vault, raw));
        return (adapter.capabilities.trashFile ?? panic("no trashFile"))(notePath(raw), version);
      };
      const reconnect = () => {
        state.reachable = true;
        events.dispatchEvent(new Event("online"));
      };
      return { ...adapter, trash, reconnect };
    };
    const opened = load();
    await opened.vault.listTree();
    for (const path of Object.keys(files)) await opened.vault.readNote(notePath(path));
    state.reachable = false;
    return { ...opened, memory, server, state, load };
  };

  const versionOf = async (vault: Vault, raw: string) => {
    const version = await vault.readVersion(notePath(raw));
    return version._tag === "Ok" ? version.value : panic(`${raw} has no version`, version.error);
  };

  const write = async (vault: Vault, raw: string, text: string) => {
    const written = await vault.writeNote(notePath(raw), text, await versionOf(vault, raw));
    return written._tag === "Ok" ? written.value : panic(`${raw} was not written`, written.error);
  };

  /** Every path `vault` lists, folders too, sorted. */
  const listedIn = async (vault: Vault) => {
    const pathsOf = (entries: readonly VaultEntry[]): string[] =>
      entries.flatMap((entry) =>
        entry.kind === "folder" ? [entry.path, ...pathsOf(entry.children)] : [entry.path],
      );
    const tree = await vault.listTree();
    return tree._tag === "Ok" ? pathsOf(tree.value).toSorted() : panic("not listed", tree.error);
  };

  /** Every path on the server, sorted. */
  const onServer = async (server: ServerVault) => {
    const listing = await server.list();
    return listing._tag === "Ok"
      ? listing.value.entries.map((entry) => entry.path).toSorted()
      : panic("the server does not list", listing.error);
  };

  const textOnServer = async (server: ServerVault, raw: string) => {
    const read = await server.read(notePath(raw));
    return read._tag === "Ok" ? new TextDecoder().decode(read.value.content) : read.error._tag;
  };

  const trashOn = async (server: ServerVault) => {
    const read = await server.trash();
    return read._tag === "Ok" ? read.value : panic("the trash does not read", read.error);
  };

  const trashedPaths = async (server: ServerVault) =>
    (await trashOn(server)).map((file) => file.path).toSorted();

  /** The text of the only file in the trash that was at `raw`, put back to read it. */
  const trashedText = async (server: ServerVault, raw: string) => {
    const [file, ...more] = (await trashOn(server)).filter((each) => each.path === raw);
    if (file === undefined || more.length > 0) return panic(`not one ${raw} in the trash`);
    const restored = await server.restoreTrashed(file.id);
    return restored._tag === "Ok" ? textOnServer(server, restored.value.path) : restored.error;
  };

  /** What clients reported (回報) of files not synced, oldest first. */
  const reportsOn = async (server: ServerVault) => {
    const read = await server.activity();
    if (read._tag === "Err") return panic("the activity log does not read", read.error);
    return read.value.entries
      .map((entry) => entry.event)
      .filter((event) => event.type === "unsynced" || event.type === "resolved")
      .toReversed();
  };

  /** Another device writes `text` over the note at `raw`. */
  const writeElsewhere = async (memory: MemoryServerVault, raw: string, text: string) => {
    const phone = memory.asDevice("phone");
    const read = await phone.read(notePath(raw));
    if (read._tag === "Err") return panic(`${raw} is not readable`, read.error);
    return phone.write(notePath(raw), encodeUtf8(text), read.value.version);
  };

  const allSent = (vault: RemoteVault) =>
    vi.waitFor(() => {
      expect(vault.remote.online()).toBe(true);
      expect(vault.remote.pending()).toBe(0);
      expect(vault.remote.syncing()).toBe(false);
    });

  const KEPT = { type: "unsynced", path: "a.md", reason: { _tag: "ChangedElsewhere" } };

  test("takes the file out of the list at once, and into the server's trash once back", async () => {
    const { vault, trash, reconnect, memory } = await openCutOff({ "a.md": "一", "b.md": "二" });

    expect((await trash("a.md"))._tag).toBe("Ok");

    expect(await listedIn(vault)).toEqual(["b.md"]);
    expect((await vault.readNote(notePath("a.md")))._tag).toBe("Err");
    expect(vault.remote.pending()).toBe(1);
    expect(await onServer(memory)).toEqual(["a.md", "b.md"]);

    reconnect();
    await allSent(vault);
    expect(await trashedPaths(memory)).toEqual(["a.md"]);
    expect(await listedIn(vault)).toEqual(["b.md"]);
    expect(await reportsOn(memory)).toEqual([]);
  });

  test("what was written meanwhile is among the versions of its note once the server is back", async () => {
    const { vault, reconnect } = await openCutOff({ "a.md": "一" });
    const history = vault.remote.history ?? panic("no history");
    await write(vault, "a.md", "一二");
    expect(await history.list(notePath("a.md"))).toMatchObject({
      error: { _tag: "ServerUnreachable" },
    });

    reconnect();
    const listed = await history.list(notePath("a.md"));

    const newest = listed._tag === "Ok" ? (listed.value[0]?.id ?? "") : "";
    expect(await history.read(notePath("a.md"), newest)).toMatchObject({
      value: { content: encodeUtf8("一二") },
    });
  });

  test("is in the trash as listed once the server is back, what waited sent first", async () => {
    const { vault, trash, reconnect } = await openCutOff({ "a.md": "一" });
    const inTrash = vault.remote.trash ?? panic("no trash");
    await trash("a.md");
    expect(await inTrash.list()).toMatchObject({ error: { _tag: "ServerUnreachable" } });

    reconnect();
    const listed = await inTrash.list();

    expect(listed).toMatchObject({ value: [{ path: "a.md", opening: "一" }] });
    expect(vault.remote.online()).toBe(true);
    const id = listed._tag === "Ok" ? (listed.value[0]?.id ?? "") : "";
    expect(await inTrash.read(id)).toMatchObject({ value: { content: encodeUtf8("一") } });
  });

  test("put back, is in the list at once, beside what has its name by then", async () => {
    const { vault, trash, reconnect } = await openCutOff({ "日記/a.md": "舊" });
    const inTrash = vault.remote.trash ?? panic("no trash");
    await trash("日記/a.md");
    reconnect();
    await allSent(vault);
    await vault.createNote(notePath("日記/a.md"), "新");
    const listed = await inTrash.list();

    const restored = await inTrash.restore(listed._tag === "Ok" ? (listed.value[0]?.id ?? "") : "");

    expect(restored).toMatchObject({ value: { path: "日記/a 2.md" } });
    await inTrash.settle();
    expect(await listedIn(vault)).toEqual(["日記", "日記/a 2.md", "日記/a.md"]);
    expect(await vault.readNote(notePath("日記/a 2.md"))).toMatchObject({ value: { text: "舊" } });
  });

  test("still waits after the page loads again, and then goes", async () => {
    const { trash, load, memory } = await openCutOff({ "a.md": "一", "b.md": "二" });
    await trash("a.md");

    const { vault, reconnect } = load();
    expect(await listedIn(vault)).toEqual(["b.md"]);
    expect(vault.remote.pending()).toBe(1);

    reconnect();
    await allSent(vault);
    expect(await trashedPaths(memory)).toEqual(["a.md"]);
  });

  test("keeps a file another device changed meanwhile, and reports it as not synced", async () => {
    const { vault, trash, reconnect, memory } = await openCutOff({ "a.md": "一" });
    await trash("a.md");
    await writeElsewhere(memory, "a.md", "手機");

    reconnect();
    await allSent(vault);

    expect(await textOnServer(memory, "a.md")).toBe("手機");
    expect(await trashedPaths(memory)).toEqual([]);
    expect(await listedIn(vault)).toEqual(["a.md"]);
    await vi.waitFor(async () => expect(await reportsOn(memory)).toEqual([KEPT]));
  });

  test("a file that stays is told to who watches the vault, though its change was pushed while it was off the list", async () => {
    const { vault, capabilities, trash, reconnect, memory } = await openCutOff({ "a.md": "一" });
    await trash("a.md");
    const listings: Promise<string[]>[] = [];
    const stop = capabilities.watch?.(() => listings.push(listedIn(vault))) ?? panic("no watch");
    await vi.waitFor(() => expect(memory.subscribers()).toBe(1));
    await writeElsewhere(memory, "a.md", "手機");
    await vi.waitFor(() => expect(listings).toHaveLength(1));
    expect(await listings[0]).toEqual([]);

    reconnect();

    await vi.waitFor(() => expect(listings).toHaveLength(2));
    expect(await listings[1]).toEqual(["a.md"]);
    stop();
  });

  test("a file another device deleted meanwhile is gone, with nothing to report", async () => {
    const { vault, trash, reconnect, memory } = await openCutOff({ "a.md": "一" });
    await trash("a.md");
    const phone = memory.asDevice("phone");
    const read = await phone.read(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");
    await phone.deleteFile(notePath("a.md"), read.value.version);

    reconnect();
    await allSent(vault);

    expect(await listedIn(vault)).toEqual([]);
    expect(await reportsOn(memory)).toEqual([]);
    return undefined;
  });

  test("a note whose links alone the server rewrote meanwhile is deleted all the same", async () => {
    const { vault, trash, reconnect, memory } = await openCutOff({
      "a.md": "見 [[b]]",
      "b.md": "",
    });
    await trash("a.md");
    await memory.asDevice("phone").move(notePath("b.md"), notePath("c.md"), { links: "rewrite" });

    reconnect();
    await allSent(vault);

    expect(await trashedPaths(memory)).toEqual(["a.md"]);
    expect(await listedIn(vault)).toEqual(["c.md"]);
    expect(await reportsOn(memory)).toEqual([]);
  });

  test("a file not at the version expected, or deleted already, is refused", async () => {
    const { vault, trash } = await openCutOff({ "a.md": "一" });
    const old = await versionOf(vault, "a.md");
    const latest = await write(vault, "a.md", "二");

    const refused = await trash("a.md", old);
    await trash("a.md", latest);
    const again = await trash("a.md", latest);

    expect(refused).toMatchObject({ error: { _tag: "ChangedOutside", path: "a.md" } });
    expect(again).toMatchObject({ error: { _tag: "FileNotFound", path: "a.md" } });
  });

  describe("together with other changes waiting at the same path", () => {
    test("a note edited, then deleted: the trash holds what was written last", async () => {
      const { vault, trash, reconnect, memory } = await openCutOff({ "a.md": "一" });
      await write(vault, "a.md", "離線改的");
      await trash("a.md");
      expect(await listedIn(vault)).toEqual([]);
      expect((await vault.readNote(notePath("a.md")))._tag).toBe("Err");

      reconnect();
      await allSent(vault);

      expect(await onServer(memory)).toEqual([]);
      expect(await trashedText(memory, "a.md")).toBe("離線改的");
      expect(await reportsOn(memory)).toEqual([]);
    });

    test("cut off between the two, and the page loaded again, the deletion still goes", async () => {
      const { vault, trash, reconnect, memory, server, state, load } = await openCutOff({
        "a.md": "一",
      });
      await write(vault, "a.md", "離線改的");
      await trash("a.md");
      // The connection drops just after the edit went.
      const { write: send } = server;
      Object.assign(server, {
        write: async (...args: Parameters<ServerVault["write"]>) => {
          const written = await send(...args);
          state.reachable = false;
          return written;
        },
      });
      reconnect();
      await vi.waitFor(() => expect(vault.remote.pending()).toBe(1));
      expect(await onServer(memory)).toEqual(["a.md"]);

      const reloaded = load();
      expect(await listedIn(reloaded.vault)).toEqual([]);
      reloaded.reconnect();
      await allSent(reloaded.vault);

      expect(await trashedText(memory, "a.md")).toBe("離線改的");
      expect(await reportsOn(memory)).toEqual([]);
    });

    test.each([
      ["edited", "a.md", (vault: Vault) => write(vault, "a.md", "離線改的")],
      ["created", "新.md", (vault: Vault) => vault.createNote(notePath("新.md"), "離線改的")],
    ])(
      "a note %s, then deleted, the server's answer to the first lost: it is deleted, with no copy made",
      async (_, raw, change) => {
        const { vault, trash, reconnect, memory, state } = await openCutOff({ "a.md": "一" });
        await change(vault);
        await trash(raw);
        state.loseNextAnswer = true;
        reconnect();
        await vi.waitFor(async () => expect(await textOnServer(memory, raw)).toBe("離線改的"));
        await vi.waitFor(() => expect(vault.remote.online()).toBe(false));

        reconnect();
        await allSent(vault);

        expect(await onServer(memory)).toEqual(raw === "a.md" ? [] : ["a.md"]);
        expect(await trashedText(memory, raw)).toBe("離線改的");
        expect(await reportsOn(memory)).toEqual([]);
      },
    );

    test.each([
      ["edited", "a.md", (vault: Vault) => write(vault, "a.md", "第一次")],
      ["created", "新.md", (vault: Vault) => vault.createNote(notePath("新.md"), "第一次")],
    ])(
      "a note %s, the server's answer lost, edited again, then deleted: the last text is in the trash",
      async (_, raw, change) => {
        const { vault, trash, memory, state } = await openCutOff({ "a.md": "一" });
        state.reachable = true;
        await vault.listTree();
        state.loseNextAnswer = true;
        await change(vault);
        expect(await textOnServer(memory, raw)).toBe("第一次");
        await write(vault, raw, "第二次");
        await trash(raw);

        state.reachable = true;
        await vault.listTree();
        await allSent(vault);

        expect(await onServer(memory)).toEqual(raw === "a.md" ? [] : ["a.md"]);
        expect(await trashedText(memory, raw)).toBe("第二次");
        expect(await reportsOn(memory)).toEqual([]);
      },
    );

    test("a note edited, then deleted, but changed elsewhere: both texts are kept, and reported", async () => {
      const { vault, trash, reconnect, memory } = await openCutOff({ "a.md": "一" });
      await write(vault, "a.md", "離線改的");
      await trash("a.md");
      await writeElsewhere(memory, "a.md", "手機");

      reconnect();
      await allSent(vault);

      const copy = "a（Kushi 衝突 12-10 09.05）.md";
      expect(await listedIn(vault)).toEqual(["a.md", copy].toSorted());
      expect(await textOnServer(memory, "a.md")).toBe("手機");
      expect(await textOnServer(memory, copy)).toBe("離線改的");
      await vi.waitFor(async () => expect(await reportsOn(memory)).toEqual([KEPT]));
    });

    test("a note created, then deleted, goes through the server into its trash", async () => {
      const { vault, trash, reconnect, memory } = await openCutOff({});
      await vault.createNote(notePath("新.md"), "寫了一點");
      await trash("新.md");
      expect(await listedIn(vault)).toEqual([]);

      reconnect();
      await allSent(vault);

      expect(await onServer(memory)).toEqual([]);
      expect(await trashedText(memory, "新.md")).toBe("寫了一點");
    });

    test("a note created, then deleted, where another device made one: that one stays, this one is in the trash", async () => {
      const { vault, trash, reconnect, memory } = await openCutOff({});
      await vault.createNote(notePath("新.md"), "這台的");
      await trash("新.md");
      await memory.asDevice("phone").create(notePath("新.md"), encodeUtf8("手機的"));

      reconnect();
      await allSent(vault);

      expect(await listedIn(vault)).toEqual(["新.md"]);
      expect(await textOnServer(memory, "新.md")).toBe("手機的");
      expect(await trashedText(memory, "新（Kushi 衝突 12-10 09.05）.md")).toBe("這台的");
      expect(await reportsOn(memory)).toEqual([]);
    });

    test("a note deleted, then a new one at its path, edited: the old one in the trash, the new one there", async () => {
      const { vault, trash, reconnect, memory } = await openCutOff({ "a.md": "舊的" });
      await trash("a.md");
      expect((await vault.createNote(notePath("a.md"), "新的"))._tag).toBe("Ok");
      await write(vault, "a.md", "新的，改過");
      const read = await vault.readNote(notePath("a.md"));
      expect(read._tag === "Ok" ? read.value.text : read).toBe("新的，改過");
      expect(await listedIn(vault)).toEqual(["a.md"]);

      reconnect();
      await allSent(vault);

      expect(await textOnServer(memory, "a.md")).toBe("新的，改過");
      expect(await trashedPaths(memory)).toEqual(["a.md"]);
      expect(await reportsOn(memory)).toEqual([]);
    });

    test("a note deleted, a new one at its path deleted too: both are in the trash", async () => {
      const { vault, trash, reconnect, memory } = await openCutOff({ "a.md": "舊的" });
      await trash("a.md");
      await vault.createNote(notePath("a.md"), "新的");
      await trash("a.md");

      reconnect();
      await allSent(vault);

      expect(await listedIn(vault)).toEqual([]);
      expect(await trashedPaths(memory)).toEqual(["a.md", "a.md"]);
    });

    test("a note deleted but changed elsewhere, with a new one at its path: the new one is a conflict copy", async () => {
      const { vault, trash, reconnect, memory } = await openCutOff({ "a.md": "舊的" });
      await trash("a.md");
      await vault.createNote(notePath("a.md"), "新的");
      await writeElsewhere(memory, "a.md", "手機");

      reconnect();
      await allSent(vault);

      expect(await textOnServer(memory, "a.md")).toBe("手機");
      expect(await textOnServer(memory, "a（Kushi 衝突 12-10 09.05）.md")).toBe("新的");
      await vi.waitFor(async () => expect(await reportsOn(memory)).toEqual([KEPT]));
    });

    test("a note the server will not take, once deleted, no longer holds up the list", async () => {
      // The server takes notes of 30 bytes at most; this device does not know it.
      const { vault, trash, reconnect, memory } = await openCutOff(
        { "a.md": "一", "b.md": "二" },
        { limits: { attachment: 1_000, note: 30, unhashedUpload: 1_000 } },
      );
      await write(vault, "a.md", "一".repeat(11));
      await vault.createNote(notePath("新.md"), "一".repeat(11));
      reconnect();
      await vi.waitFor(async () => expect(await reportsOn(memory)).toHaveLength(1));

      await trash("a.md");
      await trash("新.md");
      await write(vault, "b.md", "改");
      await allSent(vault);

      expect(await onServer(memory)).toEqual(["b.md"]);
      expect(await textOnServer(memory, "b.md")).toBe("改");
      expect(await trashedText(memory, "a.md")).toBe("一");
      await vi.waitFor(async () =>
        expect((await reportsOn(memory)).filter(({ path }) => path === "a.md")).toEqual([
          { type: "unsynced", path: "a.md", reason: { _tag: "TooLarge", size: 33, limit: 30 } },
          { type: "resolved", path: "a.md", how: "deleted" },
        ]),
      );
    });
  });

  test("a folder emptied file by file is removed too, with the empty folders in it", async () => {
    const { vault, trash, reconnect, memory } = await openCutOff(
      { "工作/a.md": "一", "工作/舊/b.md": "二", "c.md": "三" },
      { folders: ["工作/空的"] },
    );
    await vault.createNote(notePath("工作/新的/d.md"), "四");

    expect(await vault.removeEmptyFolder(notePath("工作/舊"))).toMatchObject({
      error: { _tag: "FolderNotEmpty" },
    });
    for (const file of ["工作/a.md", "工作/舊/b.md", "工作/新的/d.md"]) await trash(file);
    for (const folder of ["工作/舊", "工作/新的", "工作/空的", "工作"]) {
      expect((await vault.removeEmptyFolder(notePath(folder)))._tag).toBe("Ok");
    }
    expect(await listedIn(vault)).toEqual(["c.md"]);

    reconnect();
    await allSent(vault);

    expect(await onServer(memory)).toEqual(["c.md"]);
    expect(await trashedPaths(memory)).toEqual(
      ["工作/a.md", "工作/新的/d.md", "工作/舊/b.md"].toSorted(),
    );
  });

  test("a folder holding a file another device changed or added stays, with that file", async () => {
    const { vault, trash, reconnect, memory } = await openCutOff({
      "工作/a.md": "一",
      "工作/b.md": "二",
    });
    await trash("工作/a.md");
    await trash("工作/b.md");
    await vault.removeEmptyFolder(notePath("工作"));
    await writeElsewhere(memory, "工作/b.md", "手機");

    reconnect();
    await allSent(vault);

    expect(await listedIn(vault)).toEqual(["工作", "工作/b.md"]);
    expect(await trashedPaths(memory)).toEqual(["工作/a.md"]);
  });
});

describe("a note whose links the server rewrote", () => {
  test("listed twice at once, then changed on another device, is still a change outside", async () => {
    const server = createMemoryServerVault({ files: { "想法.md": "", "a.md": "見 [[想法]]" } });
    const { vault, capabilities } = kushiServerAdapter("筆記", server, { copyMark });
    await vault.listTree();
    const rename = capabilities.renameWithLinks ?? panic("no rename");
    await rename(notePath("想法.md"), notePath("靈感.md"));
    await Promise.all([vault.listTree(), vault.listTree()]);
    const read = await vault.readNote(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");
    await server.write(notePath("a.md"), encodeUtf8("在手機寫的"), read.value.version.token);

    const written = await vault.writeNote(notePath("a.md"), "這台寫的", read.value.version);

    expect(written._tag === "Err" && written.error._tag).toBe("ChangedOutside");
    return undefined;
  });
});

test("a rename says what the server did to the links in tasks' descriptions", async () => {
  const server = createMemoryServerVault({
    files: { "想法.md": "", ".kushi/tasks.json": '{ 壞了 "看 [[想法]]"' },
  });
  const { vault, capabilities } = kushiServerAdapter("筆記", server, { copyMark });
  await vault.listTree();
  const rename = capabilities.renameWithLinks ?? panic("no rename");
  expect(await rename(notePath("想法.md"), notePath("靈感.md"))).toEqual(
    ok({ rewritten: [], notRewritten: [], descriptions: { rewritten: 0, left: true } }),
  );
});

describe("a canvas (白板) whose files the server renamed", () => {
  const board = (file: string, x: number) =>
    `{"nodes":[{"id":"n","type":"file","file":"${file}","x":${x}}]}`;

  test("saved as it was read before, with a change, gets the new path, and is kept once", async () => {
    const server = createMemoryServerVault({
      files: { "想法.md": "", "板.canvas": board("想法.md", 1), "壞.canvas": '{"file":"想法.md"' },
    });
    const { vault, capabilities } = kushiServerAdapter("筆記", server, { copyMark });
    await vault.listTree();
    const read = await vault.readNote(notePath("板.canvas"));
    if (read._tag === "Err") return panic("板.canvas is not readable");
    const rename = capabilities.renameWithLinks ?? panic("no rename");

    expect(await rename(notePath("想法.md"), notePath("靈感.md"))).toEqual(
      ok({ rewritten: ["板.canvas"], notRewritten: ["壞.canvas"] }),
    );
    const written = await vault.writeNote(
      notePath("板.canvas"),
      board("想法.md", 2),
      read.value.version,
    );

    expect(written._tag).toBe("Ok");
    const there = await server.read(notePath("板.canvas"));
    expect(there._tag === "Ok" && new TextDecoder().decode(there.value.content)).toBe(
      board("靈感.md", 2),
    );
    return undefined;
  });
});

describe("a vault whose server no longer knows the cursor", () => {
  test("is listed again from scratch", async () => {
    const server = createMemoryServerVault({ files: { "a.md": "一" } });
    const vault = kushiServerVault("筆記", server, { copyMark });
    await vault.listTree();

    server.forgetCursors();
    await server.create(notePath("b.md"), encodeUtf8(""));
    const tree = await vault.listTree();

    expect(tree._tag === "Ok" ? tree.value.map((node) => node.name) : tree).toEqual([
      "a.md",
      "b.md",
    ]);
  });

  test("keeps the changes waiting to be sent, and sends them, rather than taking them as deleted", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } });
    let reachable = true;
    const offline = () => err(new ServerUnreachable("offline"));
    const server: ServerVault = {
      ...memory,
      list: async () => (reachable ? memory.list() : offline()),
      changesSince: async (cursor) => (reachable ? memory.changesSince(cursor) : offline()),
      write: async (path, content, expected) =>
        reachable ? memory.write(path, content, expected) : offline(),
      create: async (path, content) => (reachable ? memory.create(path, content) : offline()),
    };
    const events = new EventTarget();
    const { vault } = kushiServerAdapter("筆記", server, { copyMark, events });
    await vault.listTree();
    const a = await vault.readNote(notePath("a.md"));
    if (a._tag === "Err") return panic("a.md is not readable");

    reachable = false;
    await vault.writeNote(notePath("a.md"), "二", a.value.version);
    await vault.createNote(notePath("新.md"), "這台寫的");
    memory.forgetCursors();
    reachable = true;
    events.dispatchEvent(new Event("online"));
    const tree = await vault.listTree();

    expect(tree._tag === "Ok" ? tree.value.map((node) => node.name) : tree).toEqual([
      "a.md",
      "新.md",
    ]);
    const textOnServer = async (raw: string) => {
      const read = await memory.read(notePath(raw));
      return read._tag === "Ok" ? new TextDecoder().decode(read.value.content) : read;
    };
    await vi.waitFor(async () => {
      expect([await textOnServer("a.md"), await textOnServer("新.md")]).toEqual(["二", "這台寫的"]);
    });
    return undefined;
  });

  test("is watched again from a new listing", async () => {
    const server = createMemoryServerVault({ files: { "a.md": "一" } });
    const { capabilities } = kushiServerAdapter("筆記", server, {
      copyMark,
      reconnectWait: async () => {},
    });
    const told: string[] = [];
    const stop = capabilities.watch?.((path) => told.push(path)) ?? panic("no watch");
    await vi.waitFor(() => expect(server.subscribers()).toBe(1));

    server.forgetCursors();
    await vi.waitFor(() => expect(server.subscribers()).toBe(1));
    await server.create(notePath("b.md"), encodeUtf8(""));

    await vi.waitFor(() => expect(told).toContain("b.md"));
    stop();
    return undefined;
  });
});

describe("the capabilities of a vault on a Kushi server", () => {
  test("include the server's search and history", async () => {
    const server = createMemoryServerVault({ files: { "a.md": "今天天氣很好" } });
    const { capabilities } = kushiServerAdapter("筆記", server, { copyMark });

    const found = await (capabilities.search ?? panic("no search"))("天氣");
    const versions = await (capabilities.history ?? panic("no history")).list(notePath("a.md"));

    expect(found).toEqual(
      expect.objectContaining({ _tag: "Ok", value: [expect.objectContaining({ path: "a.md" })] }),
    );
    expect(versions._tag).toBe("Ok");
  });
});

describe("an edit waiting to be sent to a Kushi server", () => {
  test("stays waiting while the server no longer accepts the sign-in", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一", "b.md": "乙" } });
    let reachable = true;
    let signedIn = true;
    let refused = 0;
    const server: ServerVault = {
      ...memory,
      list: async () => (reachable ? memory.list() : err(new ServerUnreachable("offline"))),
      write: async (path, content, expected) =>
        !reachable
          ? err(new ServerUnreachable("offline"))
          : signedIn
            ? memory.write(path, content, expected)
            : ((refused += 1), err(new Unauthenticated())),
    };
    const events = new EventTarget();
    const { vault } = kushiServerAdapter("筆記", server, { copyMark, events });
    await vault.listTree();
    const a = await vault.readNote(notePath("a.md"));
    const b = await vault.readNote(notePath("b.md"));
    if (a._tag === "Err" || b._tag === "Err") return panic("a.md and b.md are not readable");

    reachable = false;
    await vault.writeNote(notePath("a.md"), "二", a.value.version);
    signedIn = false;
    reachable = true;
    events.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(refused).toBe(1));
    // Another change meanwhile waits with it, and is no failure to save.
    expect(await vault.writeNote(notePath("b.md"), "丙", b.value.version)).toEqual(
      expect.objectContaining({ _tag: "Ok" }),
    );
    expect(vault.remote.pending()).toBe(2);
    signedIn = true;
    events.dispatchEvent(new Event("online"));

    await vi.waitFor(async () => {
      const read = await memory.read(notePath("a.md"));
      expect(read._tag === "Ok" ? new TextDecoder().decode(read.value.content) : read).toBe("二");
    });
    return undefined;
  });
});

describe("a vault on a Kushi server opened as this device has it", () => {
  /** A vault whose server holds every answer until let go, over what a visit before kept. */
  const visitedBefore = async (files: Readonly<Record<string, string>>) => {
    const memory = createMemoryServerVault({ files });
    const cache = memoryCache();
    const first = kushiServerAdapter("筆記", memory, { copyMark, cache });
    await first.vault.listTree();
    await first.vault.readNote(notePath("a.md"));
    await vi.waitFor(async () => expect(await cache.readNote(notePath("a.md"))).toBeDefined());
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const server: ServerVault = {
      ...memory,
      list: async () => (await answered, memory.list()),
      changesSince: async (...args) => (await answered, memory.changesSince(...args)),
      subscribe: async (...args) => (await answered, memory.subscribe(...args)),
      read: async (...args) => (await answered, memory.read(...args)),
    };
    return { memory, cache, server, answer: () => answer() };
  };

  test("tells its files and the notes read before with no answer from the server", async () => {
    const { cache, server } = await visitedBefore({ "a.md": "一", "目錄/b.md": "" });
    const { vault } = kushiServerAdapter("筆記", server, { copyMark, cache });

    const tree = await vault.lastTree?.();
    expect(tree?.map(({ path }) => path).toSorted()).toEqual(["a.md", "目錄"]);
    const read = await vault.readNote(notePath("a.md"));
    expect(read._tag === "Ok" ? read.value.text : read).toBe("一");
  });

  test("has no last list where this device kept none", async () => {
    const { server } = await visitedBefore({ "a.md": "一" });
    const { vault } = kushiServerAdapter("筆記", server, { copyMark, cache: memoryCache() });
    expect(await vault.lastTree?.()).toBeUndefined();
  });

  test("tells of a note it gave that another device changed, and of no other, once the server answered", async () => {
    const { memory, cache, server, answer } = await visitedBefore({ "a.md": "一", "b.md": "乙" });
    const now = await memory.read(notePath("a.md"));
    if (now._tag === "Err") return panic("a.md is on the server");
    await memory.write(notePath("a.md"), encodeUtf8("二"), now.value.version);
    const { vault, capabilities } = kushiServerAdapter("筆記", server, { copyMark, cache });
    const told: string[] = [];
    const stop = capabilities.watch?.((path) => told.push(path));
    await vault.readNote(notePath("a.md"));
    expect(told).toEqual([]);

    answer();
    await vault.listTree();
    await vi.waitFor(() => expect(told).toContain("a.md"));
    expect(told).not.toContain("b.md");
    const read = await vault.readNote(notePath("a.md"));
    expect(read._tag === "Ok" ? read.value.text : read).toBe("二");
    stop?.();
    return undefined;
  });

  test("goes on watching once the server takes its requests again", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } });
    let signedIn = true;
    const server: ServerVault = {
      ...memory,
      list: async () => (signedIn ? memory.list() : err(new Unauthenticated())),
      changesSince: async (...args) =>
        signedIn ? memory.changesSince(...args) : err(new Unauthenticated()),
      subscribe: async (...args) =>
        signedIn ? memory.subscribe(...args) : err(new Unauthenticated()),
    };
    const events = new EventTarget();
    const { vault, capabilities } = kushiServerAdapter("筆記", server, {
      copyMark,
      events,
      reconnectWait: async () => undefined,
    });
    await vault.listTree();
    const told: string[] = [];
    const stop = capabilities.watch?.((path) => told.push(path));
    await vi.waitFor(() => expect(memory.subscribers()).toBe(1));
    signedIn = false;
    memory.dropConnections();
    await vi.waitFor(() => expect(vault.remote.online()).toBe(false));
    await memory.create(notePath("b.md"), encodeUtf8(""));

    signedIn = true;
    events.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(told).toContain("b.md"));
    stop?.();
  });
});

describe("a note over the size limit of a Kushi server", () => {
  const limits = { attachment: 1_000, note: 30, unhashedUpload: 1_000 };
  const tooLarge = "一".repeat(11);

  test("is refused as too large, with the limit, and not written", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } }, { limits });
    const { vault } = kushiServerAdapter("筆記", memory, { copyMark, limits });
    const read = await vault.readNote(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");

    const written = await vault.writeNote(notePath("a.md"), tooLarge, read.value.version);

    expect(written).toEqual(err(new NoteTooLarge(notePath("a.md"), 30)));
    return undefined;
  });

  test("a canvas is held to it as well, for each save of a larger one would stay in R2; one that large is read", async () => {
    const memory = createMemoryServerVault({ files: { "板.canvas": tooLarge } }, { limits });
    const { vault } = kushiServerAdapter("筆記", memory, { copyMark, limits });
    const path = notePath("板.canvas");
    const read = await vault.readNote(path);
    if (read._tag === "Err") return panic("板.canvas is not readable");
    expect(read.value.text).toBe(tooLarge);

    const { version } = read.value;
    expect(await vault.writeNote(path, `${tooLarge}。`, version)).toEqual(
      err(new NoteTooLarge(path, 30)),
    );
    expect((await vault.writeNote(path, "{}", version))._tag).toBe("Ok");
    return undefined;
  });

  test("is refused while the server cannot be reached too, rather than left waiting", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } }, { limits });
    let reachable = true;
    const server: ServerVault = {
      ...memory,
      list: async () => (reachable ? memory.list() : err(new ServerUnreachable("offline"))),
      write: async (path, content, expected) =>
        reachable ? memory.write(path, content, expected) : err(new ServerUnreachable("offline")),
      create: async (path, content, options) =>
        reachable ? memory.create(path, content, options) : err(new ServerUnreachable("offline")),
    };
    const { vault } = kushiServerAdapter("筆記", server, {
      copyMark,
      limits,
      events: new EventTarget(),
    });
    await vault.listTree();
    const read = await vault.readNote(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");

    reachable = false;
    const written = await vault.writeNote(notePath("a.md"), tooLarge, read.value.version);

    expect(written).toEqual(err(new NoteTooLarge(notePath("a.md"), 30)));
    expect(vault.remote.pending()).toBe(0);

    // Waiting, a new one would hold up everything after it.
    expect(await vault.createNote(notePath("b.md"), tooLarge)).toEqual(
      err(new NoteTooLarge(notePath("b.md"), 30)),
    );
    expect(vault.remote.pending()).toBe(0);
    return undefined;
  });
});

describe("creating a file on a Kushi server", () => {
  test("a file the server takes as too large is refused as too large, with the limit", async () => {
    const limits = { attachment: 3, note: 3, unhashedUpload: 3 };
    const { vault } = kushiServerAdapter(
      "筆記",
      createMemoryServerVault({ files: {} }, { limits }),
      { copyMark },
    );

    const created = await vault.createFile(notePath("大.png"), new Uint8Array([1, 2, 3, 4]));

    expect(created).toEqual(err(new FileTooLarge(notePath("大.png"), 3)));
    expect(vault.remote.online()).toBe(true);
  });

  test("a server that fails on the file fails only that file, without asking the server again", async () => {
    const memory = createMemoryServerVault({ files: {} });
    const asked: string[] = [];
    const server: ServerVault = {
      ...memory,
      create: async () => err(new ServerFailed(500)),
      apiVersion: async () => {
        asked.push("apiVersion");
        return memory.apiVersion();
      },
    };
    const { vault } = kushiServerAdapter("筆記", server, { copyMark, events: new EventTarget() });
    await vault.listTree();

    const created = await vault.createFile(notePath("圖.png"), new Uint8Array([0xff]));

    expect(created._tag).toBe("Err");
    expect(vault.remote.online()).toBe(true);
    expect(asked).toEqual([]);
  });

  test("a server that cannot be reached takes the vault offline", async () => {
    const memory = createMemoryServerVault({ files: {} });
    const server: ServerVault = {
      ...memory,
      create: async () => err(new ServerUnreachable("offline")),
      apiVersion: async () => err(new ServerUnreachable("offline")),
    };
    const { vault } = kushiServerAdapter("筆記", server, { copyMark, events: new EventTarget() });
    await vault.listTree();

    const created = await vault.createFile(notePath("圖.png"), new Uint8Array([0xff]));

    expect(created._tag).toBe("Err");
    expect(vault.remote.online()).toBe(false);
  });
});

describe("a conflict copy made on a Kushi server", () => {
  const AT = new Date(2026, 11, 10, 9, 5);
  const COPY = "a（Kushi 衝突 12-10 09.05）.md";

  /** The problems the server's activity log holds, newest first. */
  const problemsOn = async (server: ServerVault) => {
    const read = await server.activity({ problems: true });
    return read._tag === "Ok" ? read.value.entries.map((entry) => entry.event) : read;
  };

  test("by the waiting list, for an edit made offline that the server changed meanwhile, is logged as one", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } });
    let reachable = false;
    const offline = async () => err(new ServerUnreachable("offline"));
    const server: ServerVault = {
      ...memory,
      list: async () => (reachable ? memory.list() : offline()),
      write: async (...args) => (reachable ? memory.write(...args) : offline()),
      apiVersion: async () => (reachable ? memory.apiVersion() : offline()),
    };
    const events = new EventTarget();
    const { vault } = kushiServerAdapter("筆記", server, { copyMark, events, now: () => AT });
    reachable = true;
    await vault.listTree();
    const a = await vault.readNote(notePath("a.md"));
    if (a._tag === "Err") return panic("a.md is not readable");
    reachable = false;
    await vault.writeNote(notePath("a.md"), "這裡", a.value.version);
    const phone = memory.asDevice("phone");
    const listed = await phone.list();
    const version = listed._tag === "Ok" ? listed.value.entries[0] : undefined;
    await phone.write(
      notePath("a.md"),
      encodeUtf8("手機"),
      version?.kind === "file" ? version.version : "",
    );

    reachable = true;
    events.dispatchEvent(new Event("online"));

    await vi.waitFor(async () =>
      expect(await problemsOn(memory)).toEqual([
        { type: "conflictCopy", path: COPY, from: "a.md" },
      ]),
    );
    return undefined;
  });

  test("by the editor, for a note changed elsewhere since it was opened, is logged as one", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } });
    const { vault } = kushiServerAdapter("筆記", memory, { copyMark, events: new EventTarget() });
    const read = await vault.readNote(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");
    const opened = openForEditing(notePath("a.md"), read.value).saved;
    const phone = memory.asDevice("phone");
    const listed = await phone.list();
    const version = listed._tag === "Ok" ? listed.value.entries[0] : undefined;
    await phone.write(
      notePath("a.md"),
      encodeUtf8("手機"),
      version?.kind === "file" ? version.version : "",
    );

    const saved = await saveNote(vault, opened, "這裡", { at: AT, copyMark });

    expect(saved._tag === "Ok" ? saved.value._tag : saved).toBe("KeptBoth");
    expect(await problemsOn(memory)).toEqual([{ type: "conflictCopy", path: COPY, from: "a.md" }]);
    return undefined;
  });
});

describe("a report (回報) to the activity log of a vault on a Kushi server", () => {
  test("made while the server cannot be reached is sent once it can, once", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } });
    let reachable = true;
    const offline = async () => err(new ServerUnreachable("offline"));
    const server: ServerVault = {
      ...memory,
      list: async () => (reachable ? memory.list() : offline()),
      changesSince: async (cursor) => (reachable ? memory.changesSince(cursor) : offline()),
      apiVersion: async () => (reachable ? memory.apiVersion() : offline()),
      report: async (reports) => (reachable ? memory.report(reports) : offline()),
    };
    const events = new EventTarget();
    const { vault } = kushiServerAdapter("筆記", server, { copyMark, events });
    await vault.listTree();

    reachable = false;
    vault.remote.report?.({ type: "imported", imported: 3, notImported: 0, failed: [] });
    await vault.listTree();
    reachable = true;
    events.dispatchEvent(new Event("online"));

    await vi.waitFor(async () => {
      const page = await memory.activity();
      if (page._tag === "Err") return panic("the activity log reads", page.error);
      expect(page.value.entries.map((entry) => entry.event)).toEqual([
        { type: "imported", imported: 3, notImported: 0, failed: [] },
      ]);
      return undefined;
    });
    await vault.listTree();
    const again = await memory.activity();
    expect(again._tag === "Ok" ? again.value.entries.length : again).toBe(1);
    return undefined;
  });
});

describe("a change waiting that the server will not take (送不出去的修改)", () => {
  // The server takes notes of 30 bytes at most; this device does not know it.
  const limits = { attachment: 1_000, note: 30, unhashedUpload: 1_000 };
  const tooLarge = "一".repeat(11);

  /** What the server's activity log holds of `path`'s reports, oldest first. */
  const reportsOn = async (server: ServerVault) => {
    const read = await server.activity();
    if (read._tag === "Err") return read;
    return read.value.entries
      .map((entry) => entry.event)
      .filter((event) => event.type === "unsynced" || event.type === "resolved")
      .toReversed();
  };

  /** A server that `reachable` takes off the network and back, reports included. */
  const flaky = (memory: ServerVault) => {
    const state = { reachable: true, reports: true };
    const offline = async () => err(new ServerUnreachable("offline"));
    const server: ServerVault = {
      ...memory,
      list: async () => (state.reachable ? memory.list() : offline()),
      changesSince: async (cursor) => (state.reachable ? memory.changesSince(cursor) : offline()),
      write: async (...args) => (state.reachable ? memory.write(...args) : offline()),
      create: async (...args) => (state.reachable ? memory.create(...args) : offline()),
      apiVersion: async () => (state.reachable ? memory.apiVersion() : offline()),
      report: async (reports) =>
        state.reachable && state.reports ? memory.report(reports) : offline(),
    };
    return { server, state };
  };

  /** Writes `text` into `a.md` offline, so it waits, and comes back online. */
  const writeOffline = async (
    vault: RemoteVault,
    state: { reachable: boolean },
    events: EventTarget,
    text: string,
  ) => {
    await vault.listTree();
    const read = await vault.readNote(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");
    state.reachable = false;
    const written = await vault.writeNote(notePath("a.md"), text, read.value.version);
    if (written._tag === "Err") return panic("a.md was not written");
    state.reachable = true;
    events.dispatchEvent(new Event("online"));
    return written.value;
  };

  test("too large is reported once, when it starts", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } }, { limits });
    const { server, state } = flaky(memory);
    const events = new EventTarget();
    const { vault } = kushiServerAdapter("筆記", server, { copyMark, events });

    await writeOffline(vault, state, events, tooLarge);
    await vi.waitFor(async () => expect(await reportsOn(memory)).toHaveLength(1));
    await vault.listTree();
    await vault.createNote(notePath("b.md"), "乙");

    expect(await reportsOn(memory)).toEqual([
      {
        type: "unsynced",
        path: "a.md",
        reason: { _tag: "TooLarge", size: 33, limit: 30 },
      },
    ]);
    const problems = await memory.activity({ problems: true });
    expect(problems._tag === "Ok" ? problems.value.problems : problems).toBe(1);
    return undefined;
  });

  test("once sent after all, is reported resolved", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } }, { limits });
    const { server, state } = flaky(memory);
    const events = new EventTarget();
    const { vault } = kushiServerAdapter("筆記", server, { copyMark, events });
    const waiting = await writeOffline(vault, state, events, tooLarge);
    await vi.waitFor(async () => expect(await reportsOn(memory)).toHaveLength(1));

    await vault.writeNote(notePath("a.md"), "短", waiting);

    await vi.waitFor(async () =>
      expect(await reportsOn(memory)).toEqual([
        { type: "unsynced", path: "a.md", reason: { _tag: "TooLarge", size: 33, limit: 30 } },
        { type: "resolved", path: "a.md", how: "synced" },
      ]),
    );
    expect(vault.remote.pending()).toBe(0);
    return undefined;
  });

  test("is reported once the server can be reached, when it could not be then", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } }, { limits });
    const { server, state } = flaky(memory);
    const events = new EventTarget();
    const { vault } = kushiServerAdapter("筆記", server, { copyMark, events });
    state.reports = false;
    await writeOffline(vault, state, events, tooLarge);
    await vi.waitFor(async () => {
      await vault.listTree();
      expect(vault.remote.pending()).toBe(1);
    });
    expect(await reportsOn(memory)).toEqual([]);

    state.reports = true;
    state.reachable = false;
    await vault.listTree();
    state.reachable = true;
    events.dispatchEvent(new Event("online"));

    await vi.waitFor(async () =>
      expect(await reportsOn(memory)).toEqual([
        { type: "unsynced", path: "a.md", reason: { _tag: "TooLarge", size: 33, limit: 30 } },
      ]),
    );
    return undefined;
  });

  test("is not reported again once the page is loaded again", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } }, { limits });
    const { server, state } = flaky(memory);
    const cache = memoryCache();
    const events = new EventTarget();
    const before = kushiServerAdapter("筆記", server, { copyMark, events, cache }).vault;
    await writeOffline(before, state, events, tooLarge);
    await vi.waitFor(async () => expect(await reportsOn(memory)).toHaveLength(1));

    const { vault } = kushiServerAdapter("筆記", server, {
      copyMark,
      events: new EventTarget(),
      cache,
    });
    await vault.listTree();
    const read = await vault.readNote(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");
    const larger = await vault.writeNote(notePath("a.md"), "一".repeat(12), read.value.version);
    if (larger._tag === "Err") return panic("a.md was not written");
    await vault.listTree();

    expect(vault.remote.pending()).toBe(1);
    expect(await reportsOn(memory)).toEqual([
      { type: "unsynced", path: "a.md", reason: { _tag: "TooLarge", size: 33, limit: 30 } },
    ]);
    await vault.writeNote(notePath("a.md"), "短", larger.value);
    await vi.waitFor(async () => expect(await reportsOn(memory)).toHaveLength(2));
    return undefined;
  });
});

/** Each file `vault` lists at the top, with its title; undefined when that is not known. */
const titlesIn = async (vault: RemoteVault): Promise<Record<string, string | null | undefined>> => {
  const tree = await vault.listTree();
  if (tree._tag === "Err") return panic("the vault cannot be listed", tree.error);
  return Object.fromEntries(
    tree.value.flatMap((entry) => (entry.kind === "file" ? [[entry.path, entry.title]] : [])),
  );
};

/** `text` with the property `title`. */
const titled = (title: string, text = "內文") => `---\ntitle: ${title}\n---\n${text}`;

describe("the titles of notes (筆記標題) in the file list", () => {
  /** A vault on `server`, and what the cache of this device holds. */
  const open = (server: ServerVault, cache = memoryCache()) => ({
    cache,
    vault: kushiServerAdapter("筆記", server, {
      copyMark,
      cache,
      events: new EventTarget(),
    }).vault,
  });
  /** `memory`, counting how often it is asked for the whole list. */
  const counting = (memory: ServerVault) => {
    const asked = { lists: 0, reachable: true };
    const cutOff = () => err(new ServerUnreachable("offline"));
    const server: ServerVault = {
      ...memory,
      list: async () => {
        asked.lists += 1;
        return asked.reachable ? memory.list() : cutOff();
      },
      changesSince: async (cursor) => (asked.reachable ? memory.changesSince(cursor) : cutOff()),
      write: async (...args) => (asked.reachable ? memory.write(...args) : cutOff()),
      create: async (...args) => (asked.reachable ? memory.create(...args) : cutOff()),
    };
    return { asked, server };
  };
  /** `server` from before it told of titles. */
  const untitled = (server: ServerVault): ServerVault => {
    const without = <T extends object>(value: T): T => {
      const copy = { ...value };
      if ("title" in copy) delete copy.title;
      return copy;
    };
    return {
      ...server,
      list: async () => {
        const listing = await server.list();
        return listing._tag === "Ok"
          ? ok({ ...listing.value, entries: listing.value.entries.map(without) })
          : listing;
      },
      changesSince: async (cursor) => {
        const since = await server.changesSince(cursor);
        return since._tag === "Ok"
          ? ok({
              ...since.value,
              changes: since.value.changes.map((change) =>
                change.type === "create"
                  ? { ...change, entry: without(change.entry) }
                  : without(change),
              ),
            })
          : since;
      },
    };
  };

  test("are the server's, for notes never read here, and follow what other devices do", async () => {
    const memory = createMemoryServerVault({
      files: { "a.md": titled("一年的陽台"), "b.md": "沒有", "c.png": "圖" },
    });
    const { vault } = open(memory);
    expect(await titlesIn(vault)).toEqual({
      "a.md": "一年的陽台",
      "b.md": null,
      "c.png": undefined,
    });

    const phone = memory.asDevice("phone");
    const a = await phone.read(notePath("a.md"));
    if (a._tag === "Err") return panic("a.md is not there");
    await phone.write(notePath("a.md"), encodeUtf8("拿掉了"), a.value.version);
    await phone.create(notePath("d.md"), encodeUtf8(titled("新的")));
    await phone.move(notePath("b.md"), notePath("e.md"), { links: "rewrite" });
    expect(await titlesIn(vault)).toEqual({
      "a.md": null,
      "c.png": undefined,
      "d.md": "新的",
      "e.md": null,
    });
    return undefined;
  });

  test("offline, are the last ones known, and what was written here since", async () => {
    const { asked, server } = counting(
      createMemoryServerVault({ files: { "a.md": titled("一"), "b.md": titled("二") } }),
    );
    const { vault, cache } = open(server);
    await vault.listTree();
    const read = await vault.readNote(notePath("b.md"));
    if (read._tag === "Err") return panic("b.md is not readable");
    asked.reachable = false;
    await vault.writeNote(notePath("b.md"), titled("離線改的"), read.value.version);
    await vault.createNote(notePath("c.md"), titled("離線寫的"));

    const expected = { "a.md": "一", "b.md": "離線改的", "c.md": "離線寫的" };
    expect(await titlesIn(vault)).toEqual(expected);
    // The page loaded again, still offline.
    expect(await titlesIn(open(server, cache).vault)).toEqual(expected);
    return undefined;
  });

  test("a list kept from before the server told of them gets them once, and is asked for no more", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": titled("一"), "b.md": "沒有" } });
    const { cache, vault } = open(untitled(memory));
    expect(await titlesIn(vault)).toEqual({ "a.md": undefined, "b.md": undefined });

    const { asked, server } = counting(memory);
    expect(await titlesIn(open(server, cache).vault)).toEqual({ "a.md": "一", "b.md": null });
    expect(asked.lists).toBe(1);
    await open(server, cache).vault.listTree();
    expect(asked.lists).toBe(1);
  });

  test("a server that tells of none is asked once each time the page loads, and syncs as ever", async () => {
    const { asked, server } = counting(
      createMemoryServerVault({ files: { "a.md": titled("一") } }),
    );
    const cache = memoryCache();
    await open(untitled(server), cache).vault.listTree();
    const { vault } = open(untitled(server), cache);
    await vault.listTree();
    await vault.listTree();
    expect(asked.lists).toBe(2);
    const read = await vault.readNote(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");
    expect(await vault.writeNote(notePath("a.md"), titled("二"), read.value.version)).toMatchObject(
      {
        _tag: "Ok",
      },
    );
    return undefined;
  });
});

/** Each file `vault` lists at the top, with its modification time. */
const timesIn = async (vault: RemoteVault): Promise<Record<string, number | undefined>> => {
  const tree = await vault.listTree();
  if (tree._tag === "Err") return panic("the vault cannot be listed", tree.error);
  return Object.fromEntries(
    tree.value.flatMap((entry) => (entry.kind === "file" ? [[entry.path, entry.modifiedAt]] : [])),
  );
};

describe("the modification times (修改時間) in the file list", () => {
  /** A server that can be cut off, its clock set by the test. */
  const serverAt = (files: Record<string, string>) => {
    const state = { time: 1000, reachable: true, lists: 0 };
    const memory = createMemoryServerVault({ files }, { now: () => state.time });
    const cutOff = () => err(new ServerUnreachable("offline"));
    const server: ServerVault = {
      ...memory,
      list: async () => {
        state.lists += 1;
        return state.reachable ? memory.list() : cutOff();
      },
      changesSince: async (cursor) => (state.reachable ? memory.changesSince(cursor) : cutOff()),
      write: async (path, content, expected) =>
        state.reachable ? memory.write(path, content, expected) : cutOff(),
      create: async (path, content) => (state.reachable ? memory.create(path, content) : cutOff()),
    };
    return { state, memory, server };
  };

  /** The listing `cache` holds, as kept before the server gave modification times. */
  const forgetTimes = async (cache: LocalCache) => {
    const listing = (await cache.readListing()) ?? panic("nothing cached");
    await cache.writeListing({
      ...listing,
      entries: listing.entries.map((entry) =>
        entry.kind === "file"
          ? { kind: "file", path: entry.path, version: entry.version, hash: entry.hash }
          : entry,
      ),
    });
  };

  const open = (server: ServerVault, cache: LocalCache, time: number) =>
    kushiServerAdapter("筆記", server, {
      copyMark,
      cache,
      events: new EventTarget(),
      now: () => new Date(time),
    }).vault;

  test("are the last ones known while the server cannot be reached, after the page loads again too", async () => {
    const { state, server } = serverAt({ "a.md": "一" });
    const cache = memoryCache();
    await open(server, cache, 0).listTree();

    state.reachable = false;

    expect(await timesIn(open(server, cache, 5000))).toEqual({ "a.md": 1000 });
  });

  test("a note written or created comes with the time the server gave it, whatever this device's clock", async () => {
    const { state, server } = serverAt({ "a.md": "一" });
    const vault = open(server, memoryCache(), 5);
    const read = await vault.readNote(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");
    state.time = 2000;

    expect(await vault.writeNote(notePath("a.md"), "一改", read.value.version)).toMatchObject({
      value: { modifiedAt: 2000 },
    });
    expect(await vault.createNote(notePath("b.md"), "二")).toMatchObject({
      value: { modifiedAt: 2000 },
    });
    return undefined;
  });

  test("of a note written or created offline is when it was, until the server gives its own", async () => {
    const { state, server } = serverAt({ "a.md": "一", "b.md": "二" });
    const cache = memoryCache();
    const vault = open(server, cache, 5000);
    await vault.listTree();
    const read = await vault.readNote(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");

    state.reachable = false;
    await vault.writeNote(notePath("a.md"), "改", read.value.version);
    await vault.createNote(notePath("新.md"), "");

    const offline = { "a.md": 5000, "b.md": 1000, "新.md": 5000 };
    expect(await timesIn(vault)).toEqual(offline);
    const reloaded = open(server, cache, 7000);
    expect(await timesIn(reloaded)).toEqual(offline);

    state.reachable = true;
    state.time = 9000;
    await reloaded.listTree();
    await vi.waitFor(async () =>
      expect(await timesIn(reloaded)).toEqual({ "a.md": 9000, "b.md": 1000, "新.md": 9000 }),
    );
    return undefined;
  });

  test("missing from a list kept before the server gave them are asked for", async () => {
    const { server } = serverAt({ "a.md": "一" });
    const cache = memoryCache();
    await open(server, cache, 0).listTree();
    await forgetTimes(cache);

    expect(await timesIn(open(server, cache, 0))).toEqual({ "a.md": 1000 });
  });

  test("a server that does not keep them is asked once, not each time", async () => {
    const { state, server } = serverAt({ "a.md": "一" });
    const old: ServerVault = {
      ...server,
      list: async () => {
        const listing = await server.list();
        if (listing._tag === "Err") return listing;
        return ok({
          ...listing.value,
          entries: listing.value.entries.map((entry) =>
            entry.kind === "file"
              ? { kind: "file", path: entry.path, version: entry.version, hash: entry.hash }
              : entry,
          ),
        });
      },
    };
    const cache = memoryCache();
    await open(old, cache, 0).listTree();
    state.lists = 0;

    const vault = open(old, cache, 0);
    expect(await timesIn(vault)).toEqual({ "a.md": undefined });
    await vault.listTree();

    expect(state.lists).toBe(1);
  });
});

describe("the notes of a vault on a Kushi server that may link to a file (連結索引)", () => {
  /** A device on a server holding notes, listed; `state` has the server fail on what it says. */
  const openListed = async () => {
    const memory = createMemoryServerVault({
      files: { "想法.md": "", "連.md": "[[想法]]", "甲.md": "甲" },
    });
    const state = { reachable: true, answersWrites: true, tooOld: false };
    const refused = () => err(new ServerUnreachable("offline"));
    const never = new Promise<never>(() => undefined);
    const server: ServerVault = {
      ...memory,
      changesSince: async (cursor) => (state.reachable ? memory.changesSince(cursor) : refused()),
      write: async (...args) => {
        if (!state.reachable) return refused();
        return state.answersWrites ? memory.write(...args) : never;
      },
      mayLinkTo: async (paths) =>
        state.reachable && !state.tooOld ? memory.mayLinkTo(paths) : refused(),
    };
    const { vault, capabilities } = kushiServerAdapter("筆記", server, { copyMark });
    const list = async () => {
      const tree = await vault.listTree();
      if (tree._tag === "Err") return panic("list failed", tree.error);
      return filesIn(tree.value).filter(({ path }) => isNote(path));
    };
    await list();
    const mayLink = async (notes?: readonly VaultFile[]) => {
      const ask = capabilities.mayLinkTo ?? panic("no mayLinkTo");
      const found = await ask([notePath("想法.md")], notes ?? (await list()));
      return found._tag === "Ok" ? found.value.toSorted() : found.error._tag;
    };
    const write = async (path: string, text: string) => {
      const read = await vault.readNote(notePath(path));
      if (read._tag === "Err") return panic(`${path} is not readable`, read.error);
      return vault.writeNote(notePath(path), text, read.value.version);
    };
    return { memory, vault, state, list, mayLink, write };
  };

  test("are those its index has, still listed here", async () => {
    const { memory, vault, mayLink } = await openListed();
    expect(await mayLink()).toEqual(["連.md"]);
    await memory.create(notePath(".藏/連.md"), encodeUtf8("[[想法]]"));
    expect(await mayLink()).toEqual(["連.md"]);
    const { version } = await vault
      .readVersion(notePath("連.md"))
      .then((read) => (read._tag === "Ok" ? { version: read.value } : panic("no version")));
    await vault.moveFile(notePath("連.md"), notePath("搬/連.md"), version);
    expect(await mayLink()).toEqual(["搬/連.md"]);
  });

  test("cannot be told while another device's rename of one is not listed here yet", async () => {
    const { memory, list, mayLink } = await openListed();
    const before = await list();
    await memory.move(notePath("連.md"), notePath("新連.md"), { links: "keep" });
    expect(await mayLink(before)).toBe("VaultAccessFailed");
    expect(await mayLink()).toEqual(["新連.md"]);
  });

  test("leave out one deleted here", async () => {
    const { vault, mayLink } = await openListed();
    const read = await vault.readVersion(notePath("連.md"));
    const version = read._tag === "Ok" ? read.value : panic("連.md has no version");
    await vault.moveFile(notePath("連.md"), notePath(".trash/連.md"), version);
    expect(await mayLink()).toEqual([]);
  });

  test("cannot be told offline; back online they count one still waiting to be sent", async () => {
    const { vault, state, list, mayLink, write } = await openListed();
    expect(await vault.readNote(notePath("甲.md"))).toMatchObject({ _tag: "Ok" });
    state.reachable = false;
    await write("甲.md", "[[想法]]");
    expect(await mayLink()).toBe("VaultAccessFailed");
    state.reachable = true;
    state.answersWrites = false;
    const notes = await list();
    expect(vault.remote.online()).toBe(true);
    expect(await mayLink(notes)).toEqual(["甲.md", "連.md"].toSorted());
  });

  test("cannot be told by a server too old to, which is not taken for one out of reach", async () => {
    const { vault, state, mayLink } = await openListed();
    state.tooOld = true;
    expect(await mayLink()).toBe("VaultAccessFailed");
    expect(vault.remote.online()).toBe(true);
  });
});

describe("reading many notes of a vault on a Kushi server (批次讀取)", () => {
  /** A device on a server holding `files`, listed; `asked` are the paths of each batch read sent. */
  const openListed = async (files: Readonly<Record<string, string>>) => {
    const memory = createMemoryServerVault({ files });
    const state = { reachable: true, beforeAnswer: async () => {} };
    const asked: string[][] = [];
    const refused = () => err(new ServerUnreachable("offline"));
    const server: ServerVault = {
      ...memory,
      changesSince: async (cursor) => (state.reachable ? memory.changesSince(cursor) : refused()),
      readMany: async (paths) => {
        asked.push([...paths]);
        if (!state.reachable) return refused();
        const read = await memory.readMany(paths);
        await state.beforeAnswer();
        return read;
      },
      read: async (path) => (state.reachable ? memory.read(path) : refused()),
    };
    const { vault, capabilities } = kushiServerAdapter("筆記", server, { copyMark });
    await vault.listTree();
    const readMany = async (...paths: string[]) => {
      const read = await (capabilities.readMany ?? panic("no readMany"))(paths.map(notePath));
      if (read._tag === "Err") return panic("the batch read failed", read.error);
      return {
        texts: Object.fromEntries(read.value.notes.map((note) => [note.path, note.text])),
        notDownloaded: read.value.notDownloaded,
      };
    };
    const opened = async (path: string) => {
      const read = await vault.readNote(notePath(path));
      return read._tag === "Ok" ? read.value.text : read.error._tag;
    };
    return { memory, vault, state, asked, readMany, opened };
  };

  const writeElsewhere = async (memory: MemoryServerVault, path: string, text: string) => {
    const read = await memory.read(notePath(path));
    if (read._tag === "Err") return panic(`no ${path} on the server`);
    return memory.write(notePath(path), encodeUtf8(text), read.value.version);
  };

  test("asks the server only for the notes not held at the version listed", async () => {
    const { memory, vault, asked, readMany } = await openListed({ "a.md": "一", "b.md": "二" });
    await readMany("a.md", "b.md");
    expect((await readMany("a.md", "b.md")).texts).toEqual({ "a.md": "一", "b.md": "二" });
    await writeElsewhere(memory, "b.md", "二改");
    await vault.listTree();
    expect((await readMany("a.md", "b.md")).texts).toEqual({ "a.md": "一", "b.md": "二改" });
    expect(asked).toEqual([["a.md", "b.md"], ["b.md"]]);
  });

  test("while the server cannot be reached gives the notes held, and says which are not", async () => {
    const { memory, vault, state, asked, readMany, opened } = await openListed({
      "a.md": "一",
      "b.md": "二",
      "c.md": "三",
    });
    await readMany("a.md", "b.md");
    await writeElsewhere(memory, "b.md", "二改");
    await vault.listTree();
    state.reachable = false;
    const given = { texts: { "a.md": "一", "b.md": "二" }, notDownloaded: ["c.md"] };
    // The first finds the server out of reach; the next knows, and does not ask.
    expect(await readMany("a.md", "b.md", "c.md")).toEqual(given);
    expect(await readMany("a.md", "b.md", "c.md")).toEqual(given);
    expect(asked).toHaveLength(2);
    expect(await opened("a.md")).toBe("一");
  });

  test("gives a note edited while the server cannot be reached as it was edited", async () => {
    const { vault, state, readMany } = await openListed({ "a.md": "一" });
    const read = await vault.readNote(notePath("a.md"));
    if (read._tag === "Err") return panic("a.md is not readable");
    state.reachable = false;
    await vault.listTree();
    const written = await vault.writeNote(notePath("a.md"), "離線改的", read.value.version);
    expect(written._tag).toBe("Ok");
    expect((await readMany("a.md")).texts).toEqual({ "a.md": "離線改的" });
    return undefined;
  });

  test("answered after the note was written here does not take the note kept back", async () => {
    const { vault, state, readMany, opened } = await openListed({ "a.md": "一", "b.md": "二" });
    const version = await vault.readVersion(notePath("a.md"));
    if (version._tag === "Err") return panic("no version");
    state.beforeAnswer = async () => {
      await vault.writeNote(notePath("a.md"), "一改", version.value);
    };
    await readMany("a.md", "b.md");
    state.reachable = false;
    expect(await opened("a.md")).toBe("一改");
    expect(await opened("b.md")).toBe("二");
    return undefined;
  });
});

describe("an attachment read while the server cannot be reached", () => {
  const databases: string[] = [];
  afterEach(async () => {
    await Promise.all(databases.splice(0).map(deleteDatabase));
  });

  /** A device with a vault of two attachments, whose server `setOffline` takes away. */
  const device = () => {
    const memory = createMemoryServerVault({
      files: { "a.png": new Uint8Array([1, 2]), "b.png": new Uint8Array([3]) },
    });
    const database = `attachments-test-${crypto.randomUUID()}`;
    databases.push(database);
    const cache = memoryCache();
    let offline = false;
    let failing = false;
    const unlessOffline =
      <A extends unknown[], T>(call: (...args: A) => Promise<T>) =>
      async (...args: A) =>
        offline ? err(new ServerUnreachable("offline")) : call(...args);
    const server: ServerVault = {
      ...memory,
      list: unlessOffline(memory.list),
      changesSince: unlessOffline(memory.changesSince),
      read: unlessOffline(async (path) =>
        failing ? err(new ServerFailed(500)) : memory.read(path),
      ),
    };
    return {
      memory,
      /** Opens the vault, as a page loaded anew would. */
      open: () =>
        kushiServerAdapter("筆記", server, {
          copyMark,
          cache,
          attachments: indexedDbAttachmentCache(database),
          events: new EventTarget(),
        }).vault,
      setOffline: (value: boolean) => {
        offline = value;
      },
      /** Whether the server fails on every file read, and on nothing else. */
      setFailing: (value: boolean) => {
        failing = value;
      },
    };
  };
  const [A, B, C] = [notePath("a.png"), notePath("b.png"), notePath("c.png")];

  test("is there when it was read before; another cannot be read, and one not listed is not found", async () => {
    const { open, setOffline } = device();
    const vault = open();
    await vault.listTree();
    await vault.readBytes(A);
    setOffline(true);
    for (const each of [vault, open()]) {
      expect(await each.readBytes(A)).toMatchObject({
        _tag: "Ok",
        value: new Uint8Array([1, 2]),
      });
      expect(await each.readBytes(B)).toMatchObject({ error: { _tag: "VaultAccessFailed" } });
      expect(await each.readBytes(C)).toMatchObject({ error: { _tag: "FileNotFound" } });
    }
  });

  test("the server failing on one attachment gives the one kept, if any, and stays online", async () => {
    const { open, setFailing } = device();
    const vault = open();
    await vault.listTree();
    await vault.readBytes(A);
    setFailing(true);
    expect(await vault.readBytes(A)).toMatchObject({ _tag: "Ok" });
    expect(await vault.readBytes(B)).toMatchObject({ error: { _tag: "VaultAccessFailed" } });
    expect(vault.remote.online()).toBe(true);
  });

  test("is not given as it was before another device changed it", async () => {
    const { memory, open, setOffline } = device();
    const vault = open();
    await vault.listTree();
    await vault.readBytes(A);
    const read = await memory.read(A);
    const { version } = read._tag === "Ok" ? read.value : panic("no a.png");
    await memory.write(A, new Uint8Array([9]), version);
    await vault.listTree();
    setOffline(true);
    expect(await vault.readBytes(A)).toMatchObject({ error: { _tag: "VaultAccessFailed" } });
  });
});

describe("the thumbnail of an image (縮圖)", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const openWith = (answer?: ServerVault["thumbnail"]) => {
    const memory = createMemoryServerVault({ files: { "a.png": PNG, "b.svg": "<svg/>" } });
    const asked: string[] = [];
    const { vault, capabilities } = kushiServerAdapter(
      "筆記",
      {
        ...memory,
        thumbnail: (path) => {
          asked.push(path);
          return (answer ?? memory.thumbnail)(path);
        },
      },
      { copyMark },
    );
    const thumbnail = (path: string) =>
      (capabilities.thumbnail ?? panic("no thumbnail"))(notePath(path));
    return { vault, asked, thumbnail };
  };

  test("is the server's, with the hash of the image; one that has none says so", async () => {
    const { vault, thumbnail } = openWith();
    await vault.listTree();
    const hashes = vault.remote.hashes?.();
    expect(await thumbnail("a.png")).toMatchObject({
      _tag: "Ok",
      value: { hash: hashes?.get(notePath("a.png")) },
    });
    expect(await thumbnail("b.svg")).toMatchObject({
      _tag: "Err",
      error: { _tag: "NoThumbnail", hash: hashes?.get(notePath("b.svg")) },
    });
    expect(await thumbnail("c.png")).toMatchObject({ error: { _tag: "FileNotFound" } });
  });

  test("a server that fails on one image is still online", async () => {
    const { vault, thumbnail } = openWith(async () => err(new ServerFailed(503)));
    expect(await thumbnail("a.png")).toMatchObject({ error: { _tag: "VaultAccessFailed" } });
    expect(vault.remote.online()).toBe(true);
  });

  test("is not asked for while the server cannot be reached", async () => {
    const { vault, asked, thumbnail } = openWith(async () => err(new ServerUnreachable("offline")));
    expect(await thumbnail("a.png")).toMatchObject({ error: { _tag: "VaultAccessFailed" } });
    expect(vault.remote.online()).toBe(false);
    expect(await thumbnail("a.png")).toMatchObject({ error: { _tag: "VaultAccessFailed" } });
    expect(asked).toHaveLength(1);
  });
});

describe("what is recorded (診斷紀錄) of the connection and of sending what waited", () => {
  /**
   * A vault read once, then written and deleted in offline as `offline` says;
   * `failing` has the server fail (503) on each write.
   */
  const offlineWith = async (
    files: Record<string, string>,
    offline: (vault: RemoteVault, trash: (raw: string) => Promise<unknown>) => Promise<unknown>,
  ) => {
    const memory = createMemoryServerVault({ files });
    const state = { reachable: true, failing: false };
    const reaching =
      <A extends unknown[], T>(call: (...args: A) => Promise<T>) =>
      async (...args: A) =>
        state.reachable ? call(...args) : err(new ServerUnreachable("offline"));
    const write = reaching(memory.write);
    const server: ServerVault = {
      ...memory,
      list: reaching(memory.list),
      changesSince: reaching(memory.changesSince),
      read: reaching(memory.read),
      deleteFile: reaching(memory.deleteFile),
      write: async (...args) => (state.failing ? err(new ServerFailed(503)) : write(...args)),
    };
    const recorder = createMemoryRecorder();
    const events = new EventTarget();
    const { vault, capabilities } = kushiServerAdapter("筆記", server, {
      copyMark,
      recorder,
      events,
    });
    await vault.listTree();
    for (const path of Object.keys(files)) await vault.readNote(notePath(path));
    state.reachable = false;
    await offline(vault, async (raw) => {
      const version = await vault.readVersion(notePath(raw));
      if (version._tag === "Err") return panic(`${raw} has no version`, version.error);
      return capabilities.trashFile?.(notePath(raw), version.value);
    });
    const reconnect = () => {
      state.reachable = true;
      events.dispatchEvent(new Event("online"));
    };
    const of = (tag: EventTag) => recorder.events.filter((event) => event._tag === tag);
    return { vault, memory, state, reconnect, of };
  };

  test("a request that did not get through tells why the server was lost", async () => {
    const { of } = await offlineWith({ "a.md": "一" }, (vault) => vault.listTree());
    expect(of("ConnectionChanged")).toMatchObject([
      { server: "unreachable", error: "ServerUnreachable", waiting: 0 },
    ]);
  });

  test("a change the server fails on stops the list, told with why and where", async () => {
    const { state, reconnect, of } = await offlineWith({ "a.md": "一" }, async (vault) => {
      const read = await vault.readNote(notePath("a.md"));
      if (read._tag === "Err") return panic("a.md is not readable");
      return vault.writeNote(notePath("a.md"), "二", read.value.version);
    });
    state.failing = true;
    reconnect();
    await vi.waitFor(() => expect(of("PendingSent")).toHaveLength(1));
    expect(of("PendingSent")).toMatchObject([
      {
        outcome: "stopped",
        error: "ServerFailed",
        status: 503,
        waiting: 1,
        sent: 0,
        refused: 0,
        left: 1,
        stoppedAt: { kind: "file", path: "a.md" },
      },
    ]);
    expect(of("ConnectionChanged").at(-1)).toMatchObject({
      server: "unreachable",
      error: "ServerFailed",
      status: 503,
      waiting: 1,
    });
  });

  test("a deletion the server refused, as another device changed the file, is not counted as sent", async () => {
    const { vault, memory, reconnect, of } = await offlineWith(
      { "a.md": "一", "b.md": "二" },
      async (_vault, trash) => {
        await trash("a.md");
        await trash("b.md");
      },
    );
    const phone = memory.asDevice("phone");
    const there = await phone.read(notePath("a.md"));
    if (there._tag === "Err") return panic("a.md is not readable");
    await phone.write(notePath("a.md"), encodeUtf8("手機"), there.value.version);
    reconnect();
    await vi.waitFor(() => expect(of("PendingSent")).toHaveLength(1));
    expect(of("PendingSent")).toMatchObject([
      { outcome: "sent", waiting: 2, sent: 1, refused: 1, left: 0 },
    ]);
    expect(vault.remote.pending()).toBe(0);
    return undefined;
  });
});
