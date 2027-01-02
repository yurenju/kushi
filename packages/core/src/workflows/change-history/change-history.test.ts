import { describe, expect, test } from "vitest";
import { notePath } from "../../core/vault/vault-contract.ts";
import { err, panic, type Result } from "../../lib/result/index.ts";
import { decodeUtf8, encodeUtf8 } from "../../lib/utf8/index.ts";
import { createMemoryServerVault, ServerUnreachable } from "../../sync/index.ts";
import { NotSent, restoreOver, type ServerHistory } from "../../sync/server-history.ts";
import { createChangeHistory } from "./change-history.ts";
import { restoreVersion } from "./restore-version.ts";

const NOTE = notePath("檸檬樹.md");
const MINUTE = 60 * 1000;

const must = <T>(result: Result<T, unknown>): T =>
  result._tag === "Ok" ? result.value : panic("expected Ok", result.error);

/** The history of a note saved with each of `texts`, an hour apart, by the device "memory". */
const historyOf = async (...texts: readonly string[]) => {
  let now = new Date(2027, 0, 1, 9, 0).getTime();
  const server = createMemoryServerVault({ files: {} }, { now: () => now });
  const save = async (text: string, as = server.asDevice("memory")) => {
    now += 60 * MINUTE;
    const content = encodeUtf8(text);
    const file = await as.read(NOTE);
    return must(
      file._tag === "Ok"
        ? await as.write(NOTE, content, file.value.version)
        : await as.create(NOTE, content),
    );
  };
  for (const text of texts) await save(text);

  let reached = true;
  let reads = 0;
  const unreachable = () => err(new ServerUnreachable(new TypeError("Failed to fetch")));
  /** What the device had yet to send, sent when asked for the list, as the vaults do. */
  let unsent: string | undefined;
  const sendUnsent = async () => {
    const text = unsent;
    unsent = undefined;
    if (text !== undefined) await save(text);
  };
  const history: ServerHistory = {
    list: async (path) => {
      if (!reached) return unreachable();
      await sendUnsent();
      return server.history(path);
    },
    read: async (path, id) => {
      if (!reached) return unreachable();
      reads += 1;
      return server.readVersion(path, id);
    },
    restore: async (path, id, hash) => {
      if (!reached) return unreachable();
      await sendUnsent();
      return restoreOver(server, path, id, hash);
    },
    settle: async () => undefined,
  };
  return {
    server,
    save,
    asked: history,
    history: createChangeHistory(history, NOTE),
    setReached: (is: boolean) => {
      reached = is;
    },
    setUnsent: (text: string) => {
      unsent = text;
    },
    reads: () => reads,
    text: async () => must(decodeUtf8(must(await server.read(NOTE)).content)),
  };
};

/** The version at `index` of the list read, the newest at 0. */
const versionAt = ({ history }: Awaited<ReturnType<typeof historyOf>>, index: number) =>
  history.state().versions?.[index] ?? panic(`no version ${index} is read`);

describe("the change history of a note (修改紀錄)", () => {
  test("lists its versions, newest first, and compares two of them", async () => {
    const opened = await historyOf("一段", "一段話");
    const { history } = opened;
    await history.refresh();
    const now = versionAt(opened, 0);
    const before = versionAt(opened, 1);

    expect(await history.compare({ from: before, to: now })).toMatchObject({
      _tag: "Compared",
      difference: { added: 1, deleted: 0 },
    });
    expect(await history.compare({ from: undefined, to: now })).toMatchObject({
      _tag: "Compared",
      difference: { added: 3, deleted: 0 },
    });
  });

  test("reads each version once, however often it is compared", async () => {
    const opened = await historyOf("一", "二", "三");
    const { history, reads } = opened;
    await history.refresh();
    const third = versionAt(opened, 0);
    const second = versionAt(opened, 1);
    const first = versionAt(opened, 2);

    await Promise.all([
      history.compare({ from: second, to: third }),
      history.compare({ from: first, to: second }),
    ]);
    await history.compare({ from: second, to: third });

    expect(reads()).toBe(3);
  });

  test("a version written over since it was listed is not taken for what it was: the list is read again", async () => {
    const opened = await historyOf("一");
    const { history, server } = opened;
    await history.refresh();
    const stale = versionAt(opened, 0);
    const file = must(await server.read(NOTE));
    await server.write(NOTE, encodeUtf8("一二"), file.version);

    const compared = await history.compare({ from: undefined, to: stale });

    expect(compared).toEqual({ _tag: "Outdated" });
    const fresh = versionAt(opened, 0);
    expect(fresh.id).toBe(stale.id);
    expect(fresh.hash).not.toBe(stale.hash);
  });

  test("says why there is nothing to show, until it is read after all", async () => {
    const { history, setReached } = await historyOf("一");
    setReached(false);
    await history.refresh();
    expect(history.state()).toMatchObject({ versions: undefined, trouble: "offline" });

    setReached(true);
    await history.refresh();

    expect(history.state()).toMatchObject({ trouble: undefined });
    expect(history.state().versions).toHaveLength(1);
  });

  test("keeps what was read when the server can no longer be reached", async () => {
    const opened = await historyOf("一", "二");
    const { history, setReached } = opened;
    await history.refresh();
    const second = versionAt(opened, 0);
    const first = versionAt(opened, 1);
    await history.compare({ from: undefined, to: second });
    setReached(false);

    await history.refresh();

    expect(history.state().versions).toHaveLength(2);
    expect(await history.compare({ from: undefined, to: second })).toMatchObject({
      _tag: "Compared",
    });
    expect(await history.compare({ from: first, to: second })).toEqual({
      _tag: "NotRead",
      trouble: "offline",
    });
  });

  test("says when the note is no longer there", async () => {
    const { history, server } = await historyOf("一");
    await history.refresh();
    const file = must(await server.read(NOTE));
    await server.deleteFile(NOTE, file.version);

    await history.refresh();

    expect(history.state()).toMatchObject({ versions: undefined, trouble: "gone" });
  });
});

describe("restoring a version (還原)", () => {
  /** Restores the version at `index` of the list read. */
  const restoring = (opened: Awaited<ReturnType<typeof historyOf>>, index: number) =>
    restoreVersion(opened.asked, NOTE, versionAt(opened, index).id, versionAt(opened, 0).hash);

  test("makes it the content, and can be undone with the version before it", async () => {
    const opened = await historyOf("一", "二", "三");
    await opened.history.refresh();
    const before = versionAt(opened, 0);

    const restored = await restoring(opened, 2);
    if (restored._tag !== "Restored") return panic("expected Restored", restored);
    expect(await opened.text()).toBe("一");

    expect(await restoreVersion(opened.asked, NOTE, before.id, restored.hash)).toMatchObject({
      _tag: "Restored",
    });
    expect(await opened.text()).toBe("三");
    await opened.history.refresh();
    expect(opened.history.state().versions).toHaveLength(5);
    return undefined;
  });

  test("leaves what was written since the list was read", async () => {
    const opened = await historyOf("一", "二");
    await opened.history.refresh();
    await opened.save("別台寫的", opened.server.asDevice("other"));
    expect(await restoring(opened, 1)).toEqual({ _tag: "Changed" });
    expect(await opened.text()).toBe("別台寫的");
  });

  test("keeps what was typed here and not sent yet: that is there, and a version", async () => {
    const opened = await historyOf("一", "二");
    await opened.history.refresh();
    opened.setUnsent("剛打的");
    expect(await restoring(opened, 1)).toEqual({ _tag: "Changed" });
    expect(await opened.text()).toBe("剛打的");
  });

  test("says that something written here is not on the server yet", async () => {
    const opened = await historyOf("一", "二");
    await opened.history.refresh();
    const asked = { ...opened.asked, restore: async () => err(new NotSent(NOTE)) };
    expect(
      await restoreVersion(asked, NOTE, versionAt(opened, 1).id, versionAt(opened, 0).hash),
    ).toEqual({ _tag: "NotRestored", trouble: "unsent" });
  });

  test("says why it could not", async () => {
    const opened = await historyOf("一", "二");
    await opened.history.refresh();
    opened.setReached(false);
    expect(await restoring(opened, 1)).toEqual({ _tag: "NotRestored", trouble: "offline" });
    opened.setReached(true);
    must(await opened.server.deleteFile(NOTE, must(await opened.server.read(NOTE)).version));
    expect(await restoring(opened, 1)).toEqual({ _tag: "NotRestored", trouble: "gone" });
  });
});
