// The app on a Kushi server's vault, and another device on the same one, for
// the tests of what comes of the changes both make.
import { expect } from "vitest";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import {
  createMemoryServerVault,
  type ServerFailed,
  ServerUnreachable,
  type ServerVault,
} from "@kushi/core/sync/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { kushiServerAdapter } from "../adapters/kushi-server-vault.ts";
import { memoryCache } from "../adapters/local-cache.ts";
import { renderApp } from "./testing.tsx";
import { copyMark } from "./vault/file-names.ts";

/** Opens the app at `path`, at `now`, on a Kushi server's vault that has `files`; the other device is "phone". */
export const openWithPhone = async (
  files: Readonly<Record<string, string>>,
  path: string,
  now: Date,
  options: Pick<NonNullable<Parameters<typeof renderApp>[2]>, "webpConverter"> = {},
) => {
  const memory = createMemoryServerVault({ files });
  let reachable = true;
  const guarded =
    <A extends unknown[], T>(call: (...args: A) => Promise<T>) =>
    async (...args: A) =>
      reachable ? call(...args) : err(new ServerUnreachable("offline"));
  /** What the app asked the server to read and to write, by path. */
  const [reads, writes]: [NotePath[], NotePath[]] = [[], []];
  /** What the app's own moves wait for (`beforeMove`), and how many it asked for. */
  let holdMove = async (): Promise<void> => undefined;
  let holdAnswer = async (): Promise<void> => undefined;
  let movesAsked = 0;
  /** What the app's own creates wait for (`beforeCreate`). */
  let holdCreate = async (_path: NotePath): Promise<ServerFailed | void> => undefined;
  const server: ServerVault = {
    ...memory,
    list: guarded(memory.list),
    changesSince: guarded(memory.changesSince),
    read: guarded((file) => {
      reads.push(file);
      return memory.read(file);
    }),
    readMany: guarded((paths) => {
      reads.push(...paths);
      return memory.readMany(paths);
    }),
    write: guarded((file, ...more) => {
      writes.push(file);
      return memory.write(file, ...more);
    }),
    create: async (file, ...more) => {
      const failed = await holdCreate(file);
      if (!reachable) return err(new ServerUnreachable("offline"));
      return failed === undefined ? memory.create(file, ...more) : err(failed);
    },
    move: guarded(async (...args) => {
      movesAsked += 1;
      await holdMove();
      const moved = await memory.move(...args);
      await holdAnswer();
      return moved;
    }),
    trash: guarded(memory.trash),
    readTrashed: guarded(memory.readTrashed),
    restoreTrashed: guarded(memory.restoreTrashed),
    report: guarded(memory.report),
  };
  const events = new EventTarget();
  const clock = createManualClock(now);
  const cache = memoryCache();
  const { vault, capabilities } = kushiServerAdapter("日記本", server, {
    copyMark,
    cache,
    events,
    now: clock.now,
  });
  const setReachable = (value: boolean) => {
    reachable = value;
    events.dispatchEvent(new Event(value ? "online" : "offline"));
  };
  const { router } = await renderApp(
    path,
    fakeVaultSource({ start: { _tag: "Ready", vault, capabilities } }),
    { clock, ...options },
  );
  await expect.poll(() => memory.subscribers()).toBe(1);

  const phone = memory.asDevice("phone");
  /** The text and version of the file on the server; undefined when there is none. */
  const onServer = async (file: NotePath) => {
    const read = await phone.read(file);
    return read._tag === "Ok"
      ? { text: new TextDecoder().decode(read.value.content), version: read.value.version }
      : undefined;
  };
  /** The other device writes what `change` makes of the file on the server. */
  const changeThere = async (file: NotePath, change: (text: string | undefined) => string) => {
    const there = await onServer(file);
    const bytes = encodeUtf8(change(there?.text));
    const written = await (there === undefined
      ? phone.create(file, bytes)
      : phone.write(file, bytes, there.version));
    if (written._tag === "Err") panic("the other device did not write", written.error);
  };
  /** The other device renames the file or the folder at `from`, the server rewriting what names it. */
  const renameThere = async (from: NotePath, to: NotePath) => {
    const moved = await phone.move(from, to, { links: "rewrite" });
    if (moved._tag === "Err") panic("the other device did not rename", moved.error);
  };
  const filesOnServer = async () => {
    const listing = await phone.list();
    return listing._tag === "Ok"
      ? listing.value.entries
          .flatMap(({ kind, path: each }) => (kind === "file" ? [each] : []))
          .toSorted()
      : panic("the server does not list", listing.error);
  };
  return {
    /** The server as the other device reaches it. */
    phone,
    vault,
    cache,
    clock,
    router,
    onServer,
    changeThere,
    renameThere,
    filesOnServer,
    reads,
    writes,
    /** Has the server make each of the app's own moves only once `wait` resolves. */
    beforeMove: (wait: () => Promise<void>) => {
      holdMove = wait;
    },
    /** Has the app told of each of its own moves only once `wait` resolves, the server having made it. */
    beforeMoveIsTold: (wait: () => Promise<void>) => {
      holdAnswer = wait;
    },
    movesAsked: () => movesAsked,
    /** Has the server make each file of the app's own only once `wait` resolves, or fail with what it resolves to. */
    beforeCreate: (wait: (path: NotePath) => Promise<ServerFailed | void>) => {
      holdCreate = wait;
    },
    goOffline: () => setReachable(false),
    comeBack: () => setReachable(true),
  };
};
