import * as fc from "fast-check";
import { afterEach, describe, expect, test, vi } from "vitest";
import { err, match, ok, panic, unreachable } from "../lib/result/index.ts";
import { decodeUtf8, encodeUtf8 } from "../lib/utf8/index.ts";
import { AlreadyExists, isWithin, type NotePath, parseNotePath } from "../core/vault/index.ts";
import { CannotHoldName } from "./local-folder.ts";
import { createMemoryLocalFolder, type MemoryLocalFolder } from "./memory-local-folder.ts";
import { createMemoryServerVault } from "./memory-server.ts";
import {
  EMPTY_MIRROR_BASE,
  isConflictCopyPath,
  type MirrorBase,
  type MirrorOptions,
  type MirrorReport,
  settleSent,
  syncMirror,
} from "./mirror.ts";
import { ServerFailed, type ServerVault, ServerUnreachable, Unauthenticated } from "./protocol.ts";
import {
  dropExpired,
  type KeepSent,
  noSentChanges,
  parseSentChanges,
  sentChangesText,
} from "./sent-changes.ts";
import { localStateText, parseLocalSyncState } from "./local-state.ts";
import { copyMark } from "../core/saving/copy-mark-testing.ts";

const path = (raw: string): NotePath =>
  match(parseNotePath(raw), { Ok: ({ value }) => value, Err: () => panic(`bad path ${raw}`) });

const text = (bytes: Uint8Array): string =>
  match(decodeUtf8(bytes), { Ok: ({ value }) => value, Err: () => panic("not UTF-8") });

/** Every file on the server, its text by path. */
const serverFiles = async (server: ServerVault): Promise<Record<string, string>> => {
  const listing = await server.list();
  if (listing._tag === "Err") return panic("list failed", listing.error);
  const files: Record<string, string> = {};
  for (const entry of listing.value.entries) {
    if (entry.kind !== "file") continue;
    const read = await server.read(entry.path);
    if (read._tag === "Err") return panic("read failed", read.error);
    files[entry.path] = text(read.value.content);
  }
  return files;
};

/** The version of the file at `raw` on the server, undefined when there is none. */
const versionOn = async (server: ServerVault, raw: string): Promise<string | undefined> => {
  const listed = await server.list();
  if (listed._tag === "Err") return panic("list failed", listed.error);
  const entry = listed.value.entries.find((e) => e.path === raw);
  return entry?.kind === "file" ? entry.version : undefined;
};

/** Writes `content` over the file at `raw` on the server, as another device would. */
const writeOnServer = async (server: ServerVault, raw: string, content: string) => {
  const version = await versionOn(server, raw);
  if (version === undefined) await server.create(path(raw), encodeUtf8(content));
  else await server.write(path(raw), encodeUtf8(content), version);
};

/** Deletes the file at `raw` on the server, as another device would. */
const deleteOnServer = async (server: ServerVault, raw: string) => {
  const version = (await versionOn(server, raw)) ?? panic(`${raw} is not on the server`);
  await server.deleteFile(path(raw), version);
};

/** Writes `content` at `raw` in the folder, over what is there. */
const put = async (local: MemoryLocalFolder, raw: string, content: string) =>
  local.write(path(raw), encodeUtf8(content), local.hashOf(path(raw)));

/** Deletes the file at `raw` from the folder. */
const remove = async (local: MemoryLocalFolder, raw: string) =>
  local.deleteFile(path(raw), local.hashOf(path(raw)) ?? panic(`${raw} is not there`));

const AT = new Date(2026, 11, 10, 9, 5);

const sync = async (
  local: MemoryLocalFolder,
  remote: ServerVault,
  base: MirrorBase,
  options: Partial<MirrorOptions> = {},
): Promise<MirrorReport> =>
  match(await syncMirror({ copyMark, local, remote, base, now: () => AT, ...options }), {
    Ok: ({ value }) => value,
    Err: ({ error }) => panic("sync failed", error),
  });

describe("a full mirror between a local folder and a vault on a server", () => {
  test("a file changed on both sides keeps the server's version, the local one goes to a conflict copy", async () => {
    const remote = createMemoryServerVault({ files: { "散步.md": "v0" } });
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, remote, EMPTY_MIRROR_BASE);

    await local.write(path("散步.md"), encodeUtf8("mine"), base.files["散步.md"]);
    await writeOnServer(remote, "散步.md", "theirs");

    const report = await sync(local, remote, base);

    const expected = { "散步.md": "theirs", "散步（Kushi 衝突 12-10 09.05）.md": "mine" };
    expect(local.files()).toEqual(expected);
    expect(await serverFiles(remote)).toEqual(expected);
    expect(report.conflictCopies).toEqual(["散步（Kushi 衝突 12-10 09.05）.md"]);
  });

  test("gives each file's modification time as the server has it, for downloads, uploads and moves", async () => {
    let time = 1000;
    const remote = createMemoryServerVault({ files: { "a.md": "甲" } }, { now: () => time });
    const local = createMemoryLocalFolder({});
    const first = await sync(local, remote, EMPTY_MIRROR_BASE);
    expect(first.modifiedAt).toEqual({ "a.md": 1000 });

    time = 2000;
    await local.rename(path("a.md"), path("新/a.md"), first.base.files["a.md"]);
    await local.write(path("b.md"), encodeUtf8("乙"), undefined);
    const second = await sync(local, remote, first.base);

    expect(second.modifiedAt).toEqual({ "b.md": 2000, "新/a.md": 1000 });
  });

  test("the conflict copy is logged on the server as one, of the file both sides changed", async () => {
    const remote = createMemoryServerVault({ files: { "散步.md": "v0" } });
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, remote, EMPTY_MIRROR_BASE);
    await local.write(path("散步.md"), encodeUtf8("mine"), base.files["散步.md"]);
    await writeOnServer(remote, "散步.md", "theirs");

    await sync(local, remote, base);

    const problems = await remote.activity({ problems: true });
    expect(
      problems._tag === "Ok" ? problems.value.entries.map((entry) => entry.event) : [],
    ).toEqual([
      { type: "conflictCopy", path: "散步（Kushi 衝突 12-10 09.05）.md", from: "散步.md" },
    ]);
  });

  test("a conflict copy the server did not take at first is still logged as one when it goes later", async () => {
    const memory = createMemoryServerVault({ files: { "散步.md": "v0" } });
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, memory, EMPTY_MIRROR_BASE);
    await local.write(path("散步.md"), encodeUtf8("mine"), base.files["散步.md"]);
    await writeOnServer(memory, "散步.md", "theirs");
    const failing: ServerVault = {
      ...memory,
      create: async (at, content, options) =>
        // A refusal that skips only the copy, which stays in the folder.
        at.includes("衝突") ? err(new AlreadyExists(at)) : memory.create(at, content, options),
    };
    const first = await sync(local, failing, base);
    // Saved and loaded again, as between two openings of the vault.
    const saved = parseLocalSyncState(
      JSON.parse(
        localStateText({
          cursor: first.cursor,
          base: first.base,
          skipped: first.skipped,
          reports: first.reports,
          unsentConflictCopies: first.unsentConflictCopies,
          modifiedAt: first.modifiedAt,
        }),
      ),
    );
    const loaded = saved ?? panic("not a sync state");

    await sync(local, memory, loaded.base, {
      unsentConflictCopies: loaded.unsentConflictCopies,
    });

    const problems = await memory.activity({ problems: true });
    expect(
      problems._tag === "Ok" ? problems.value.entries.map((entry) => entry.event) : [],
    ).toEqual([
      { type: "conflictCopy", path: "散步（Kushi 衝突 12-10 09.05）.md", from: "散步.md" },
    ]);
  });

  test("a file to mark as a conflict copy goes to the server marked so, once", async () => {
    const memory = createMemoryServerVault({ files: { "散步.md": "v0" } });
    const local = createMemoryLocalFolder({ "散步.md": "v0", "散步 copy.md": "mine" });

    const first = await sync(local, memory, EMPTY_MIRROR_BASE, {
      unsentConflictCopies: { "散步 copy.md": "散步.md" },
    });

    const problems = await memory.activity({ problems: true });
    expect(
      problems._tag === "Ok" ? problems.value.entries.map((entry) => entry.event) : [],
    ).toEqual([{ type: "conflictCopy", path: "散步 copy.md", from: "散步.md" }]);
    expect(first.unsentConflictCopies).toEqual({});
  });

  test("an attachment's conflict copy keeps its extension", async () => {
    const remote = createMemoryServerVault({ files: { "img/a.png": "v0" } });
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, remote, EMPTY_MIRROR_BASE);
    await local.write(path("img/a.png"), encodeUtf8("mine"), base.files["img/a.png"]);
    await writeOnServer(remote, "img/a.png", "theirs");

    await sync(local, remote, base);

    expect(local.files()["img/a（Kushi 衝突 12-10 09.05）.png"]).toBe("mine");
  });
});

describe("telling a file's conflict copy by its path", () => {
  test.each([
    ["日記/散步（Kushi 衝突 12-25 10.30）.md", "日記/散步.md"],
    ["日記/散步 (Kushi conflict 12-25 10.30).md", "日記/散步.md"],
    ["圖/點子 (Kushi conflict 12-25 10.30).canvas", "圖/點子.canvas"],
    ["img/a（Kushi 衝突 12-25 10.30 2）.png", "img/a.png"],
    ["img/a (Kushi conflict 12-25 10.30 2).png", "img/a.png"],
    ["img/a（Kushi 競合 12-25 10.30）.png", "img/a.png"],
  ])("%s is one of %s", (copy, file) => {
    expect(isConflictCopyPath(path(copy), path(file))).toBe(true);
  });

  test.each([
    ["img/a (Kushi conflict 12-25 10.30).jpg", "img/a.png"],
    ["a (Kushi conflict 12-25 10.30).png", "img/a.png"],
    ["img/a（匯入 12-17 15.02）.png", "img/a.png"],
    ["img/a（Kushi 筆記）.png", "img/a.png"],
  ])("%s is none of %s", (other, file) => {
    expect(isConflictCopyPath(path(other), path(file))).toBe(false);
  });
});

// The property test ----------------------------------------------------------

const PATHS = ["a.md", "b.md", "d/c.md", "d/e/f.png"] as const;
/** Where moves go: the paths above, and others in folders not there yet. */
const TARGETS = [...PATHS, "g/c.md", "g/e/f.png", "h.md"] as const;
const FOLDERS = ["d", "d/e", "g", "g/e", "h"] as const;

type Side = "local" | "remote";

type Op =
  | { readonly side: Side; readonly type: "write"; readonly path: string; readonly text: string }
  | { readonly side: Side; readonly type: "delete"; readonly path: string }
  | { readonly side: Side; readonly type: "move"; readonly from: string; readonly to: string };

const sideArb = fc.constantFrom("local" as const, "remote" as const);

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    side: sideArb,
    type: fc.constant("write" as const),
    path: fc.constantFrom(...PATHS),
    text: fc.string({ maxLength: 6 }),
  }),
  fc.record({
    side: sideArb,
    type: fc.constant("delete" as const),
    path: fc.constantFrom(...PATHS),
  }),
  // A file renamed, or a folder renamed with what is in it. Files and
  // folders keep apart names, so no file stands where the other side has a
  // folder (a clash the mirror skips, see "kindClash").
  fc.record({
    side: sideArb,
    type: fc.constant("move" as const),
    from: fc.constantFrom(...TARGETS),
    to: fc.constantFrom(...TARGETS),
  }),
  fc.record({
    side: sideArb,
    type: fc.constant("move" as const),
    from: fc.constantFrom(...FOLDERS),
    to: fc.constantFrom(...FOLDERS),
  }),
);

/** Moves the file or folder at `from` to `to` on `side`, if it can be. */
const move = async (op: Op & { type: "move" }, local: MemoryLocalFolder, remote: ServerVault) => {
  const from = path(op.from);
  const to = path(op.to);
  if (isWithin(to, from)) return;
  if (op.side === "local") {
    await local.rename(from, to, local.hashOf(from));
  } else {
    await remote.move(from, to, { links: "keep" });
  }
};

/** Applies `op` to its side, as a user or another device would. */
const apply = async (op: Op, local: MemoryLocalFolder, remote: ServerVault) => {
  if (op.type === "move") return move(op, local, remote);
  const at = path(op.path);
  if (op.side === "local") {
    const current = local.hashOf(at);
    if (op.type === "write") await local.write(at, encodeUtf8(op.text), current);
    else if (current !== undefined) await local.deleteFile(at, current);
  } else if (op.type === "write") {
    await writeOnServer(remote, op.path, op.text);
  } else {
    const version = await versionOn(remote, op.path);
    if (version !== undefined) await remote.deleteFile(at, version);
  }
  return undefined;
};

describe("a mirror whose cursor the server no longer keeps", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("lists both sides again: what changed here is sent, and nothing is taken as deleted", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    const remote = createMemoryServerVault({ files: { "a.md": "v0", "b.md": "v0" } });
    const local = createMemoryLocalFolder({});
    const first = await sync(local, remote, EMPTY_MIRROR_BASE);
    await writeOnServer(remote, "b.md", "theirs");
    await local.write(path("a.md"), encodeUtf8("mine"), first.base.files["a.md"]);
    await local.write(path("新.md"), encodeUtf8("new here"), undefined);
    vi.setSystemTime(Date.now() + 91 * 24 * 60 * 60 * 1000);
    const expired = await remote.changesSince(first.cursor);

    const report = await sync(local, remote, first.base);

    const expected = { "a.md": "mine", "b.md": "theirs", "新.md": "new here" };
    expect(expired._tag === "Err" ? expired.error._tag : "Ok").toBe("CursorExpired");
    expect(await serverFiles(remote)).toEqual(expected);
    expect(local.files()).toEqual(expected);
    expect([report.deletedOnServer, report.deletedLocally]).toEqual([[], []]);
  });
});

describe("a mirror the server stops accepting the sign-in of", () => {
  test("stops the sync with Unauthenticated, rather than skipping the file", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "一" } });
    const remote: ServerVault = { ...memory, read: async () => err(new Unauthenticated()) };

    const synced = await syncMirror({
      copyMark,
      local: createMemoryLocalFolder({}),
      remote,
      base: EMPTY_MIRROR_BASE,
      now: () => AT,
    });

    expect(synced).toEqual(err(new Unauthenticated()));
  });
});

describe("a file the server would not take", () => {
  // Small limits, so the test need not hold 100 MB.
  const limits = { attachment: 10, note: 8, unhashedUpload: 10 };

  test("is left unsent and reported with its size and the limit; the other files sync", async () => {
    const remote = createMemoryServerVault({ files: {} }, { limits });
    const local = createMemoryLocalFolder({
      "a.md": "short",
      "錄影.mp4": "x".repeat(12),
      "長.md": "y".repeat(9),
    });

    const report = await sync(local, remote, EMPTY_MIRROR_BASE, { limits });

    expect(await serverFiles(remote)).toEqual({ "a.md": "short" });
    expect(report.unsynced).toEqual([
      { path: "錄影.mp4", reason: { _tag: "TooLarge", size: 12, limit: 10 } },
      { path: "長.md", reason: { _tag: "TooLarge", size: 9, limit: 8 } },
    ]);
    expect(report.base.files).not.toHaveProperty("錄影.mp4");
  });

  test("once it shrinks, the next sync sends it and reports nothing", async () => {
    const remote = createMemoryServerVault({ files: {} }, { limits });
    const local = createMemoryLocalFolder({ "錄影.mp4": "x".repeat(12) });
    const { base } = await sync(local, remote, EMPTY_MIRROR_BASE, { limits });

    await local.write(path("錄影.mp4"), encodeUtf8("small"), local.hashOf(path("錄影.mp4")));
    const report = await sync(local, remote, base, { limits });

    expect(report.unsynced).toEqual([]);
    expect(await serverFiles(remote)).toEqual({ "錄影.mp4": "small" });
  });

  test("refused by the server as too large, is reported with the server's limit", async () => {
    const remote = createMemoryServerVault({ files: {} }, { limits: { ...limits, attachment: 4 } });
    const local = createMemoryLocalFolder({ "a.png": "x".repeat(6), "b.md": "b" });

    const report = await sync(local, remote, EMPTY_MIRROR_BASE, { limits });

    expect(report.unsynced).toEqual([
      { path: "a.png", reason: { _tag: "TooLarge", size: 6, limit: 4 } },
    ]);
    expect(await serverFiles(remote)).toEqual({ "b.md": "b" });
  });
});

describe("a file the server fails on", () => {
  /** `memory`, but failing with `error` on any upload or read of the file at `broken`. */
  const failingOn = (
    memory: ServerVault,
    broken: string,
    error: ServerFailed | ServerUnreachable,
  ): ServerVault => ({
    ...memory,
    create: async (at, content) => (at === broken ? err(error) : memory.create(at, content)),
    write: async (at, content, expected) =>
      at === broken ? err(error) : memory.write(at, content, expected),
    read: async (at) => (at === broken ? err(error) : memory.read(at)),
  });

  test("with a 5xx, only that file fails: the others sync, the report lists it", async () => {
    const memory = createMemoryServerVault({ files: { "down.md": "theirs" } });
    const remote = failingOn(memory, "b.md", new ServerFailed(503));
    const local = createMemoryLocalFolder({ "a.md": "a", "b.md": "b", "c.md": "c" });

    const report = await sync(local, remote, EMPTY_MIRROR_BASE);

    expect(await serverFiles(memory)).toEqual({ "a.md": "a", "c.md": "c", "down.md": "theirs" });
    expect(local.files()["down.md"]).toBe("theirs");
    expect(report.unsynced).toEqual([
      { path: "b.md", reason: { _tag: "ServerFailed", status: 503 } },
    ]);
    expect(report.base.files).not.toHaveProperty("b.md");
  });

  test("with a 5xx on a download, only that file fails", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "a", "b.md": "b" } });
    const local = createMemoryLocalFolder({});

    const report = await sync(
      local,
      failingOn(memory, "b.md", new ServerFailed(500)),
      EMPTY_MIRROR_BASE,
    );

    expect(local.files()).toEqual({ "a.md": "a" });
    expect(report.unsynced).toEqual([
      { path: "b.md", reason: { _tag: "ServerFailed", status: 500 } },
    ]);
  });

  test("out of reach, the sync stops as before", async () => {
    const memory = createMemoryServerVault({ files: {} });
    const offline = new ServerUnreachable("connection refused");
    const remote = failingOn(memory, "b.md", offline);
    const local = createMemoryLocalFolder({ "a.md": "a", "b.md": "b" });

    const synced = await syncMirror({
      copyMark,
      local,
      remote,
      base: EMPTY_MIRROR_BASE,
      now: () => AT,
    });

    expect(synced).toEqual(err(offline));
  });
});

describe("reporting (回報) the files that did not sync", () => {
  // Small limits, so the test need not hold 100 MB.
  const limits = { attachment: 10, note: 8, unhashedUpload: 10 };

  /** A memory server whose activity log is at `AT`, as the sync's clock. */
  const serverAt = (seed: Record<string, string> = {}) =>
    createMemoryServerVault({ files: seed }, { limits, now: () => AT.getTime() });

  /** The reports in the activity log of `server`, newest first. */
  const reports = async (server: ServerVault): Promise<string[]> => {
    const read = await server.activity();
    if (read._tag === "Err") return panic("activity failed", read.error);
    return read.value.entries.flatMap(({ event }) =>
      event.type === "unsynced"
        ? [
            `unsynced ${event.path} ${event.reason._tag}${event.keptIn === undefined ? "" : ` in ${event.keptIn}`}`,
          ]
        : event.type === "resolved"
          ? [`resolved ${event.path} ${event.how}`]
          : [],
    );
  };

  /** Syncs again and again, each sync going on from where the last left off. */
  const syncing = (local: MemoryLocalFolder, remote: ServerVault) => {
    let last: MirrorReport | undefined;
    return async (options: Partial<MirrorOptions> = {}): Promise<MirrorReport> => {
      last = await sync(local, remote, last?.base ?? EMPTY_MIRROR_BASE, {
        limits,
        ...(last === undefined ? {} : { reports: last.reports }),
        ...options,
      });
      return last;
    };
  };

  test("a file too large is reported once, however many syncs leave it, and once more when it shrinks", async () => {
    const remote = serverAt();
    const local = createMemoryLocalFolder({ "錄影.mp4": "x".repeat(12) });
    const next = syncing(local, remote);

    await next({ folderName: "筆記" });
    await next({ folderName: "筆記" });
    await next({ folderName: "筆記" });
    const once = await reports(remote);
    await local.write(path("錄影.mp4"), encodeUtf8("small"), local.hashOf(path("錄影.mp4")));
    await next({ folderName: "筆記" });
    await next({ folderName: "筆記" });

    expect(once).toEqual(["unsynced 錄影.mp4 TooLarge in 筆記"]);
    expect(await reports(remote)).toEqual([
      "resolved 錄影.mp4 synced",
      "unsynced 錄影.mp4 TooLarge in 筆記",
    ]);
  });

  test("a file the server fails on is reported once while it is tried again, and once more when it syncs", async () => {
    const memory = serverAt();
    const broken = {
      ...memory,
      create: async () => err(new ServerFailed(503)),
    } satisfies ServerVault;
    const local = createMemoryLocalFolder({ "a.md": "a" });
    let base = EMPTY_MIRROR_BASE;
    let reported: MirrorReport["reports"] | undefined;
    const next = async (remote: ServerVault) => {
      const done = await sync(
        local,
        remote,
        base,
        reported === undefined ? {} : { reports: reported },
      );
      ({ base } = done);
      reported = done.reports;
    };

    await next(broken);
    await next(broken);
    await next(broken);
    const whileFailing = await reports(memory);
    await next(memory);

    expect(whileFailing).toEqual(["unsynced a.md ServerFailed"]);
    expect(await reports(memory)).toEqual(["resolved a.md synced", "unsynced a.md ServerFailed"]);
  });

  test("a file whose reason changes has the old reason resolved before the new one is reported", async () => {
    const memory = serverAt();
    const broken = {
      ...memory,
      create: async () => err(new ServerFailed(503)),
    } satisfies ServerVault;
    const local = createMemoryLocalFolder({ "a.md": "a" });
    const first = await sync(local, broken, EMPTY_MIRROR_BASE, { limits });
    await local.write(path("a.md"), encodeUtf8("x".repeat(12)), local.hashOf(path("a.md")));

    await sync(local, memory, first.base, { limits, reports: first.reports });

    expect(await reports(memory)).toEqual([
      "unsynced a.md TooLarge",
      "resolved a.md reasonChanged",
      "unsynced a.md ServerFailed",
    ]);
  });

  test("a file no longer synced, excluded or deleted, is reported resolved so", async () => {
    const remote = serverAt();
    const local = createMemoryLocalFolder({ "a.mp4": "x".repeat(12), "b.mp4": "y".repeat(12) });
    const next = syncing(local, remote);
    await next();

    await local.write(path(".kushi/ignore"), encodeUtf8("a.mp4\n"), undefined);
    await local.deleteFile(path("b.mp4"), local.hashOf(path("b.mp4")) ?? panic("no b.mp4"));
    await next();

    expect(await reports(remote)).toEqual([
      "resolved b.mp4 deleted",
      "resolved a.mp4 excluded",
      "unsynced b.mp4 TooLarge",
      "unsynced a.mp4 TooLarge",
    ]);
  });

  test("reports made while the server cannot take them wait, and go with the next sync", async () => {
    const remote = serverAt();
    const offline = {
      ...remote,
      report: async () => err(new ServerUnreachable("connection refused")),
    } satisfies ServerVault;
    const local = createMemoryLocalFolder({ "錄影.mp4": "x".repeat(12) });
    const first = await sync(local, offline, EMPTY_MIRROR_BASE, { limits });
    const unsentAfterFirst = first.reports.unsent.length;

    const second = await sync(local, remote, first.base, { limits, reports: first.reports });

    expect(unsentAfterFirst).toBe(1);
    expect(second.reports.unsent).toEqual([]);
    expect(await reports(remote)).toEqual(["unsynced 錄影.mp4 TooLarge"]);
  });

  test("what was reported is kept with the folder's sync state, so starting again reports nothing twice", async () => {
    const remote = serverAt();
    const local = createMemoryLocalFolder({ "錄影.mp4": "x".repeat(12) });
    const first = await sync(local, remote, EMPTY_MIRROR_BASE, { limits });
    const saved = localStateText({
      cursor: first.cursor,
      base: first.base,
      skipped: first.skipped,
      reports: first.reports,
      unsentConflictCopies: first.unsentConflictCopies,
      modifiedAt: first.modifiedAt,
    });

    const loaded = parseLocalSyncState(JSON.parse(saved)) ?? panic("not a sync state");
    await sync(local, remote, loaded.base, { limits, reports: loaded.reports });

    expect(await reports(remote)).toEqual(["unsynced 錄影.mp4 TooLarge"]);
  });
});

describe("the full mirror, whatever both sides do in between", () => {
  test("after a sync both sides hold the same files, and no side's change is lost", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.array(opArb, { maxLength: 8 }), { minLength: 1, maxLength: 4 }),
        async (rounds) => {
          const local = createMemoryLocalFolder({});
          const remote = createMemoryServerVault({ files: {} });
          let base = EMPTY_MIRROR_BASE;
          for (const ops of rounds) {
            const before = local.files();
            for (const op of ops) await apply(op, local, remote);
            const sideFiles = { local: local.files(), remote: await serverFiles(remote) };

            ({ base } = await sync(local, remote, base));

            const after = local.files();
            expect(await serverFiles(remote)).toEqual(after);
            // Every file a side holds right before the sync, changed since
            // the last one, is somewhere afterwards: at its path or in a copy.
            const values = Object.values(after);
            for (const side of ["local", "remote"] as const) {
              for (const [at, content] of Object.entries(sideFiles[side])) {
                if (before[at] === content) continue;
                expect(values).toContain(content);
              }
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

test("a file moved into .trash/ is deleted on the server, which keeps it in its own trash", async () => {
  const remote = createMemoryServerVault({ files: { "日記/想法.md": "想法", "a.md": "a" } });
  const local = createMemoryLocalFolder({});
  const { base } = await sync(local, remote, EMPTY_MIRROR_BASE);

  await local.rename(path("日記/想法.md"), path(".trash/日記/想法.md"), base.files["日記/想法.md"]);
  await sync(local, remote, base);

  expect(await serverFiles(remote)).toEqual({ "a.md": "a" });
  const trash = await remote.trash();
  expect(trash._tag === "Ok" && trash.value.map((file) => file.path)).toEqual(["日記/想法.md"]);
  expect(local.files()).toEqual({ "a.md": "a", ".trash/日記/想法.md": "想法" });
});

test("a sync counts only the files that differ between the two sides", async () => {
  const remote = createMemoryServerVault({ files: { "a.md": "a", "b.md": "b" } });
  const local = createMemoryLocalFolder({});
  const first = await sync(local, remote, EMPTY_MIRROR_BASE);
  await local.write(path("c.md"), encodeUtf8("c"), undefined);
  await local.write(path("d.md"), encodeUtf8("d"), undefined);
  await writeOnServer(remote, "a.md", "a2");
  const progress: [number, number][] = [];

  await sync(local, remote, first.base, {
    onProgress: (done, total) => progress.push([done, total]),
  });

  expect(progress).toEqual([
    [0, 3],
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
});

test("a sync leaves the excluded files out of its count", async () => {
  const remote = createMemoryServerVault({ files: { "a.md": "a" } });
  const local = createMemoryLocalFolder({ ".DS_Store": "x", ".git/HEAD": "ref" });
  const progress: [number, number][] = [];

  await sync(local, remote, EMPTY_MIRROR_BASE, {
    onProgress: (done, total) => progress.push([done, total]),
  });

  expect(progress).toEqual([
    [0, 1],
    [1, 1],
  ]);
});

test("a sync tells how many of the files it looks at it has gone through", async () => {
  const remote = createMemoryServerVault({ files: { "a.md": "a", "b.md": "b", "c.png": "c" } });
  const local = createMemoryLocalFolder({});
  const progress: [number, number][] = [];

  await syncMirror({
    copyMark,
    local,
    remote,
    base: EMPTY_MIRROR_BASE,
    now: () => AT,
    onProgress: (done, total) => progress.push([done, total]),
  });

  expect(progress).toEqual([
    [0, 3],
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
});

describe("what an earlier sync sent, but failed before its state was kept", () => {
  /** A folder and a server in sync holding `files`, and a sync that fails at the file z.md. */
  const failingLater = async (files: Record<string, string>) => {
    const memory = createMemoryServerVault({ files });
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, memory, EMPTY_MIRROR_BASE);
    const sent = noSentChanges();
    const failing: ServerVault = {
      ...memory,
      create: async (at, ...rest) =>
        at === "z.md" ? err(new ServerUnreachable("offline")) : memory.create(at, ...rest),
    };
    const failedSync = async () => {
      await local.write(path("z.md"), encodeUtf8("z"), undefined);
      const failed = await syncMirror({
        copyMark,
        local,
        remote: failing,
        base,
        now: () => AT,
        sent,
      });
      expect(failed._tag).toBe("Err");
    };
    const next = async () => {
      const report = await sync(local, memory, base, { sent });
      settleSent(sent, report);
      return report;
    };
    return { memory, local, sent, failedSync, next };
  };

  test("a file it deleted, put back since, stays, and goes to the server again", async () => {
    const { memory, local, failedSync, next } = await failingLater({ "a.md": "" });
    await remove(local, "a.md");
    await failedSync();
    expect(await serverFiles(memory)).toEqual({});
    await local.write(path("a.md"), encodeUtf8(""), undefined);

    await next();

    expect(local.files()).toEqual({ "a.md": "", "z.md": "z" });
    expect(await serverFiles(memory)).toEqual({ "a.md": "", "z.md": "z" });
  });

  test("a file it made, deleted since, does not come back", async () => {
    const { memory, local, failedSync, next } = await failingLater({});
    await local.write(path("a.md"), encodeUtf8("甲"), undefined);
    await failedSync();
    expect(await serverFiles(memory)).toEqual({ "a.md": "甲" });
    await remove(local, "a.md");

    await next();

    expect(local.files()).toEqual({ "z.md": "z" });
    expect(await serverFiles(memory)).toEqual({ "z.md": "z" });
  });

  test("a file it made, deleted here and changed on another device since, comes down", async () => {
    const { memory, local, failedSync, next } = await failingLater({});
    await local.write(path("a.md"), encodeUtf8("甲"), undefined);
    await failedSync();
    await remove(local, "a.md");
    await writeOnServer(memory, "a.md", "theirs");

    await next();

    expect(local.files()).toEqual({ "a.md": "theirs", "z.md": "z" });
  });

  test("once a sync got through, another device's delete is taken as one again", async () => {
    const { memory, local, sent, failedSync, next } = await failingLater({ "a.md": "甲" });
    await remove(local, "a.md");
    await failedSync();
    await local.write(path("a.md"), encodeUtf8("甲"), undefined);
    const { base } = await next();
    expect(sent).toEqual(noSentChanges());

    const version = (await versionOn(memory, "a.md")) ?? panic("a.md is not on the server");
    await memory.deleteFile(path("a.md"), version);
    await sync(local, memory, base, { sent });

    expect(local.files()).toEqual({ "z.md": "z" });
  });

  test("a delete the server failed on, but made, is remembered until a sync settles the file", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "甲" } });
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, memory, EMPTY_MIRROR_BASE);
    const sent = noSentChanges();
    const failing: ServerVault = {
      ...memory,
      deleteFile: async (...args) => {
        await memory.deleteFile(...args);
        return err(new ServerFailed(500));
      },
    };
    await remove(local, "a.md");
    const first = await sync(local, failing, base, { sent });
    settleSent(sent, first);
    await local.write(path("a.md"), encodeUtf8("甲"), undefined);

    await sync(local, memory, first.base, { sent, reports: first.reports });

    expect(local.files()).toEqual({ "a.md": "甲" });
    expect(await serverFiles(memory)).toEqual({ "a.md": "甲" });
  });

  test("a conflict copy the server failed on, but made, deleted since, does not come back", async () => {
    const memory = createMemoryServerVault({ files: { "a.md": "v0" } });
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, memory, EMPTY_MIRROR_BASE);
    const sent = noSentChanges();
    const failing: ServerVault = {
      ...memory,
      create: async (...args) => {
        await memory.create(...args);
        return err(new ServerFailed(500));
      },
    };
    await put(local, "a.md", "mine");
    await writeOnServer(memory, "a.md", "theirs");
    const first = await sync(local, failing, base, { sent });
    settleSent(sent, first);
    const copy = "a（Kushi 衝突 12-10 09.05）.md";
    expect(await serverFiles(memory)).toEqual({ "a.md": "theirs", [copy]: "mine" });
    // The person settles the conflict: theirs it is.
    await remove(local, copy);
    await put(local, "a.md", "theirs");

    const { reports, unsentConflictCopies } = first;
    await sync(local, memory, first.base, { sent, reports, unsentConflictCopies });

    expect(local.files()).toEqual({ "a.md": "theirs" });
    expect(await serverFiles(memory)).toEqual({ "a.md": "theirs" });
  });

  // Another device's content took the file's place here, in a sync that
  // failed too: what this device sent before is not what the file comes from.
  test("a file deleted here, replaced by another device's, then changed back there, is not taken for sent", async () => {
    const { memory, local, failedSync, next } = await failingLater({ "a.md": "v0" });
    await put(local, "a.md", "v1");
    await failedSync();
    await writeOnServer(memory, "a.md", "theirs");
    await remove(local, "a.md");
    await failedSync();
    expect(local.files()).toEqual({ "a.md": "theirs", "z.md": "z" });
    await writeOnServer(memory, "a.md", "v1");

    await next();

    const theirs = { "a.md": "v1", "z.md": "z" };
    expect(local.files()).toEqual(theirs);
    expect(await serverFiles(memory)).toEqual(theirs);
  });

  test("a file in conflict, replaced by another device's, then changed back there, keeps what was changed here", async () => {
    const { memory, local, failedSync, next } = await failingLater({ "a.md": "v0" });
    await put(local, "a.md", "v1");
    await failedSync();
    await writeOnServer(memory, "a.md", "theirs");
    await put(local, "a.md", "v2");
    await failedSync();
    await writeOnServer(memory, "a.md", "v1");

    await next();

    const copy = "a（Kushi 衝突 12-10 09.05）.md";
    expect(local.files()).toEqual({ "a.md": "v1", [copy]: "v2", "z.md": "z" });
    expect(await serverFiles(memory)).toEqual(local.files());
  });

  test("a file a folder renamed on another device put here, then changed there, comes down", async () => {
    const { memory, local, failedSync, next } = await failingLater({ "old/a.md": "v0" });
    await put(local, "new/a.md", "v1");
    await failedSync();
    await remove(local, "new/a.md");
    await local.deleteFolder(path("new"));
    await deleteOnServer(memory, "new/a.md");
    await memory.deleteFolder(path("new"));
    await memory.move(path("old"), path("new"), { links: "keep" });
    await failedSync();
    expect(local.files()).toEqual({ "new/a.md": "v0", "z.md": "z" });
    await writeOnServer(memory, "new/a.md", "v1");

    await next();

    const theirs = { "new/a.md": "v1", "z.md": "z" };
    expect(local.files()).toEqual(theirs);
    expect(await serverFiles(memory)).toEqual(theirs);
  });

  test("a file made anew on another device where a folder it renamed was comes down", async () => {
    const { memory, local, failedSync, next } = await failingLater({ "old/a.md": "v0" });
    await put(local, "old/a.md", "v1");
    await failedSync();
    await writeOnServer(memory, "old/a.md", "v0");
    await put(local, "old/a.md", "v0");
    await memory.move(path("old"), path("new"), { links: "keep" });
    await failedSync();
    expect(local.files()).toEqual({ "new/a.md": "v0", "z.md": "z" });
    await writeOnServer(memory, "old/a.md", "v1");

    await next();

    const both = { "new/a.md": "v0", "old/a.md": "v1", "z.md": "z" };
    expect(local.files()).toEqual(both);
    expect(await serverFiles(memory)).toEqual(both);
  });
});

/** What the folder keeps of what was sent, as text, and how a sync reads and writes it. */
const keepingSent = () => {
  const texts: string[] = [];
  return {
    /** Every text kept, the last being what is kept now. */
    kept: texts,
    keepSent: async (sent: Parameters<KeepSent>[0]) => {
      texts.push(sentChangesText(sent));
      return ok(undefined);
    },
    /** What a sync from `base` finds kept. */
    keptSent: (base: MirrorBase) => {
      const sent = parseSentChanges(texts.at(-1) ?? sentChangesText(noSentChanges()));
      if (sent === undefined) return panic("not what was kept", texts.at(-1));
      dropExpired(sent, { base });
      return sent;
    },
  };
};

describe.each([
  ["whose answers were lost", "lost"],
  ["that failed later, at another file", "later"],
  ["that Kushi closed on, waiting for the answer", "closed"],
] as const)("what this device changed again after a sync %s", (_how, end) => {
  /**
   * A folder and a server in sync holding `files`, and a sync the server
   * carried out, but whose state was never kept. Each sync knows only what
   * was kept of those before it, as one after Kushi started again does.
   */
  const interrupted = async (files: Record<string, string>) => {
    const memory = createMemoryServerVault({ files });
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, memory, EMPTY_MIRROR_BASE);
    const { kept, keepSent, keptSent } = keepingSent();
    const closed = Promise.withResolvers<"closed">();
    const answer = async <T>(done: T) => {
      if (end === "later") return done;
      if (end === "lost") return err(new ServerUnreachable("no answer"));
      closed.resolve("closed");
      return new Promise<never>(() => undefined);
    };
    const cut: ServerVault = {
      ...memory,
      create: async (at, ...rest) =>
        at === "z.md"
          ? err(new ServerUnreachable("offline"))
          : answer(await memory.create(at, ...rest)),
      write: async (...args) => answer(await memory.write(...args)),
      deleteFile: async (...args) => answer(await memory.deleteFile(...args)),
      move: async (...args) => answer(await memory.move(...args)),
    };
    const cutSync = async () => {
      if (end === "later") await put(local, "z.md", "z");
      const sent = keptSent(base);
      const failed = await Promise.race([
        syncMirror({ copyMark, local, remote: cut, base, now: () => AT, sent, keepSent }),
        closed.promise,
      ]);
      expect(failed).toEqual(
        end === "closed" ? "closed" : expect.objectContaining({ _tag: "Err" }),
      );
      if (failed !== "closed") await keepSent(sent);
      if (end === "later") await remove(local, "z.md");
    };
    /** The next sync, which gets through, and what both sides hold after it. */
    const next = async () => {
      const sent = keptSent(base);
      const report = await sync(local, memory, base, { sent, keepSent });
      settleSent(sent, report);
      await keepSent(sent);
      expect(await serverFiles(memory)).toEqual(local.files());
      return report;
    };
    return { memory, local, kept, keptSent, cutSync, next };
  };

  test("a file changed, then changed further, is sent as it is now, with no conflict copy", async () => {
    const { memory, local, cutSync, next } = await interrupted({ "a.md": "v0" });
    await put(local, "a.md", "v1");
    await cutSync();
    expect(await serverFiles(memory)).toEqual({ "a.md": "v1" });
    await put(local, "a.md", "v2");

    await next();

    expect(local.files()).toEqual({ "a.md": "v2" });
  });

  test("a file made, then changed, is sent as it is now, with no conflict copy", async () => {
    const { local, cutSync, next } = await interrupted({});
    await put(local, "a.md", "v1");
    await cutSync();
    await put(local, "a.md", "v2");

    await next();

    expect(local.files()).toEqual({ "a.md": "v2" });
  });

  test("a file changed, then changed back, stays changed back", async () => {
    const { local, cutSync, next } = await interrupted({ "a.md": "v0" });
    await put(local, "a.md", "v1");
    await cutSync();
    await put(local, "a.md", "v0");

    await next();

    expect(local.files()).toEqual({ "a.md": "v0" });
  });

  test("a file changed, then deleted, does not come back", async () => {
    const { local, cutSync, next } = await interrupted({ "a.md": "v0" });
    await put(local, "a.md", "v1");
    await cutSync();
    await remove(local, "a.md");

    await next();

    expect(local.files()).toEqual({});
  });

  test("a file changed, then moved, is only where it was moved to", async () => {
    const { local, cutSync, next } = await interrupted({ "a.md": "v0" });
    await put(local, "a.md", "v1");
    await cutSync();
    await renameIn(local, "a.md", "b.md");

    await next();

    expect(local.files()).toEqual({ "b.md": "v1" });
  });

  test("a file moved, then deleted, does not come back", async () => {
    const { memory, local, cutSync, next } = await interrupted({ "a.md": "甲" });
    await renameIn(local, "a.md", "b.md");
    await cutSync();
    expect(await serverFiles(memory)).toEqual({ "b.md": "甲" });
    await remove(local, "b.md");

    await next();

    expect(local.files()).toEqual({});
  });

  test("a file moved, then changed, is sent as it is now, with no conflict copy", async () => {
    const { local, cutSync, next } = await interrupted({ "a.md": "甲" });
    await renameIn(local, "a.md", "b.md");
    await cutSync();
    await put(local, "b.md", "乙");

    await next();

    expect(local.files()).toEqual({ "b.md": "乙" });
  });

  test("a file moved, then moved back, is only where it was", async () => {
    const { local, cutSync, next } = await interrupted({ "a.md": "甲" });
    await renameIn(local, "a.md", "b.md");
    await cutSync();
    await renameIn(local, "b.md", "a.md");

    await next();

    expect(local.files()).toEqual({ "a.md": "甲" });
  });

  test("a folder moved, the files in it then deleted, brings none of them back", async () => {
    const { memory, local, cutSync, next } = await interrupted({
      "舊/a.md": "甲",
      "舊/深/b.md": "乙",
    });
    await renameIn(local, "舊", "新");
    await cutSync();
    expect(await serverFiles(memory)).toEqual({ "新/a.md": "甲", "新/深/b.md": "乙" });
    await remove(local, "新/a.md");
    await remove(local, "新/深/b.md");

    await next();

    expect(local.files()).toEqual({});
  });

  test("a folder moved, then moved back, has its files only where they were", async () => {
    const files = { "舊/a.md": "甲", "舊/深/b.md": "乙" };
    const { local, cutSync, next } = await interrupted(files);
    await renameIn(local, "舊", "新");
    await cutSync();
    await renameIn(local, "新", "舊");

    await next();

    expect(local.files()).toEqual(files);
  });

  test("a file another device changed too keeps both contents", async () => {
    const { memory, local, cutSync, next } = await interrupted({ "a.md": "v0" });
    await put(local, "a.md", "v1");
    await cutSync();
    await writeOnServer(memory, "a.md", "theirs");
    await put(local, "a.md", "v2");

    await next();

    expect(local.files()).toEqual({ "a.md": "theirs", "a（Kushi 衝突 12-10 09.05）.md": "v2" });
  });

  test("a file changed back here, and changed on another device, keeps both contents", async () => {
    const { memory, local, cutSync, next } = await interrupted({ "a.md": "v0" });
    await put(local, "a.md", "v1");
    await cutSync();
    await writeOnServer(memory, "a.md", "theirs");
    await put(local, "a.md", "v0");

    await next();

    expect(local.files()).toEqual({ "a.md": "theirs", "a（Kushi 衝突 12-10 09.05）.md": "v0" });
  });

  test("a file changed back here, and deleted on another device, stays", async () => {
    const { memory, local, cutSync, next } = await interrupted({ "a.md": "v0" });
    await put(local, "a.md", "v1");
    await cutSync();
    await deleteOnServer(memory, "a.md");
    await put(local, "a.md", "v0");

    await next();

    expect(local.files()).toEqual({ "a.md": "v0" });
  });

  test("a file deleted here, and changed on another device, comes down", async () => {
    const { memory, local, cutSync, next } = await interrupted({ "a.md": "v0" });
    await put(local, "a.md", "v1");
    await cutSync();
    await writeOnServer(memory, "a.md", "theirs");
    await remove(local, "a.md");

    await next();

    expect(local.files()).toEqual({ "a.md": "theirs" });
  });

  test("once a sync got through, other devices' changes and deletes are taken as theirs again", async () => {
    const { memory, local, keptSent, cutSync, next } = await interrupted({
      "a.md": "v0",
      "b.md": "v0",
      "c.md": "丙",
    });
    await put(local, "a.md", "v1");
    await put(local, "b.md", "v1");
    await renameIn(local, "c.md", "d.md");
    await cutSync();
    await put(local, "a.md", "v2");
    await put(local, "b.md", "v2");
    const { base } = await next();
    // The very content this device sent before, now another device's.
    await writeOnServer(memory, "a.md", "v1");
    await deleteOnServer(memory, "b.md");
    await deleteOnServer(memory, "d.md");

    await sync(local, memory, base, { sent: keptSent(base) });

    expect(local.files()).toEqual({ "a.md": "v1" });
    expect(await serverFiles(memory)).toEqual({ "a.md": "v1" });
  });
});

describe.each([
  ["that failed later, at another file", "failed"],
  ["that Kushi closed on, later on", "closed"],
] as const)("what another device changed again after a sync %s, brought it here", (_how, end) => {
  /**
   * A folder and a server in sync holding `files`, and a sync that gets as
   * far as sending z.md. Each sync knows only what was kept of those before
   * it, as one after Kushi started again does.
   */
  const interrupted = async (files: Record<string, string>) => {
    const memory = createMemoryServerVault({ files });
    const phone = memory.asDevice("手機");
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, memory, EMPTY_MIRROR_BASE);
    const { keepSent, keptSent } = keepingSent();
    /** A sync from `from` that gets as far as `until` lets it. */
    const cutSync = async (
      from: MirrorBase,
      until: (stop: () => Promise<never>) => ServerVault,
    ) => {
      const stopped = Promise.withResolvers<"closed">();
      const stop = () => {
        stopped.resolve("closed");
        return new Promise<never>(() => undefined);
      };
      const sent = keptSent(from);
      const cut = await Promise.race([
        syncMirror({
          copyMark,
          local,
          remote: until(stop),
          base: from,
          now: () => AT,
          sent,
          keepSent,
        }),
        stopped.promise,
      ]);
      expect(cut).toEqual(end === "closed" ? "closed" : expect.objectContaining({ _tag: "Err" }));
      if (cut !== "closed") await keepSent(sent);
    };
    const offline = async () => err(new ServerUnreachable("offline"));
    /** Brings here what changed on the server, but keeps no sync state. */
    const bringHere = async () => {
      await put(local, "z.md", "z");
      await cutSync(base, (stop) => ({
        ...memory,
        create: async (at, ...rest) => {
          if (at !== "z.md") return memory.create(at, ...rest);
          return end === "closed" ? stop() : offline();
        },
      }));
      await remove(local, "z.md");
    };
    /** The next sync, which gets through. */
    const next = async (from = base) => {
      const sent = keptSent(from);
      const report = await sync(local, memory, from, { sent, keepSent });
      settleSent(sent, report);
      await keepSent(sent);
      expect(await serverFiles(memory)).toEqual(local.files());
      return report;
    };
    return { memory, phone, local, base, cutSync, offline, bringHere, next };
  };

  test("a file changed there, then changed back, is changed back here", async () => {
    const { phone, local, bringHere, next } = await interrupted({ "a.md": "v0" });
    await writeOnServer(phone, "a.md", "theirs");
    await bringHere();
    expect(local.files()).toEqual({ "a.md": "theirs" });
    await writeOnServer(phone, "a.md", "v0");

    await next();

    expect(local.files()).toEqual({ "a.md": "v0" });
  });

  test("a file changed there, then further, comes down with no conflict copy", async () => {
    const { phone, local, bringHere, next } = await interrupted({ "a.md": "v0" });
    await writeOnServer(phone, "a.md", "theirs");
    await bringHere();
    await writeOnServer(phone, "a.md", "theirs, further");

    await next();

    expect(local.files()).toEqual({ "a.md": "theirs, further" });
  });

  test.each([
    ["changed", { "a.md": "v0" }],
    ["made", {}],
  ])("a file %s there, then deleted, does not come back", async (_what, files) => {
    const { phone, local, bringHere, next } = await interrupted(files);
    await writeOnServer(phone, "a.md", "theirs");
    await bringHere();
    expect(local.files()).toEqual({ "a.md": "theirs" });
    await deleteOnServer(phone, "a.md");

    await next();

    expect(local.files()).toEqual({});
  });

  test("a file deleted there, then put back, is here again", async () => {
    const { phone, local, bringHere, next } = await interrupted({ "a.md": "v0" });
    await deleteOnServer(phone, "a.md");
    await bringHere();
    expect(local.files()).toEqual({});
    await writeOnServer(phone, "a.md", "v0");

    await next();

    expect(local.files()).toEqual({ "a.md": "v0" });
  });

  test("a folder moved there, then moved back, has its files only where they were", async () => {
    const { phone, local, bringHere, next } = await interrupted({ "舊/a.md": "v0" });
    await phone.move(path("舊"), path("新"), { links: "keep" });
    await bringHere();
    expect(local.files()).toEqual({ "新/a.md": "v0" });
    await phone.move(path("新"), path("舊"), { links: "keep" });

    await next();

    expect(local.files()).toEqual({ "舊/a.md": "v0" });
  });

  test("it is remembered over a further sync cut short, that brought nothing", async () => {
    const { phone, local, bringHere, next } = await interrupted({ "a.md": "v0" });
    await writeOnServer(phone, "a.md", "theirs");
    await bringHere();
    await bringHere();
    await writeOnServer(phone, "a.md", "v0");

    await next();

    expect(local.files()).toEqual({ "a.md": "v0" });
  });

  test("a file changed here too since keeps both contents", async () => {
    const { phone, local, bringHere, next } = await interrupted({ "a.md": "v0" });
    await writeOnServer(phone, "a.md", "theirs");
    await bringHere();
    await put(local, "a.md", "mine");
    await writeOnServer(phone, "a.md", "v0");

    await next();

    expect(local.files()).toEqual({ "a.md": "v0", "a（Kushi 衝突 12-10 09.05）.md": "mine" });
  });

  test("once a sync got through, changes on either side are taken as theirs again", async () => {
    const { phone, local, bringHere, next } = await interrupted({ "a.md": "v0", "b.md": "v0" });
    await writeOnServer(phone, "a.md", "theirs");
    await writeOnServer(phone, "b.md", "theirs");
    await bringHere();
    const { base } = await next();
    await writeOnServer(phone, "a.md", "v0");
    await put(local, "b.md", "v0");

    await next(base);

    expect(local.files()).toEqual({ "a.md": "v0", "b.md": "v0" });
  });

  test("a first download cut short leaves no conflict copy, and brings back no file", async () => {
    const files = { "a.md": "v0", "b.md": "v0", "c.md": "v0", "d.md": "v0" };
    const { memory, phone, local, cutSync, offline, next } = await interrupted(files);
    for (const raw of Object.keys(files)) await remove(local, raw);
    await cutSync(EMPTY_MIRROR_BASE, (stop) => ({
      ...memory,
      read: async (at) => {
        if (at !== "d.md") return memory.read(at);
        return end === "closed" ? stop() : offline();
      },
    }));
    expect(local.files()).toEqual({ "a.md": "v0", "b.md": "v0", "c.md": "v0" });
    await writeOnServer(phone, "a.md", "theirs");
    await deleteOnServer(phone, "b.md");

    await next(EMPTY_MIRROR_BASE);

    expect(local.files()).toEqual({ "a.md": "theirs", "c.md": "v0", "d.md": "v0" });
  });

  // Closed, it is not known whether the file here was changed before it came down, or after.
  test.runIf(end === "failed")(
    "a file brought here, then changed here, is sent with no conflict copy",
    async () => {
      const { phone, local, bringHere, next } = await interrupted({ "a.md": "v0" });
      await writeOnServer(phone, "a.md", "theirs");
      await bringHere();
      await put(local, "a.md", "theirs, and mine");

      await next();

      expect(local.files()).toEqual({ "a.md": "theirs, and mine" });
    },
  );

  test.runIf(end === "failed")(
    "a file brought here, then changed back here, stays changed back",
    async () => {
      const { phone, local, bringHere, next } = await interrupted({ "a.md": "v0" });
      await writeOnServer(phone, "a.md", "theirs");
      await bringHere();
      await put(local, "a.md", "v0");

      await next();

      expect(local.files()).toEqual({ "a.md": "v0" });
    },
  );
  test.runIf(end === "closed")(
    "a file not brought here yet, and unchanged here, comes down",
    async () => {
      const { memory, phone, local, base, cutSync, next } = await interrupted({ "a.md": "v0" });
      await writeOnServer(phone, "a.md", "theirs");
      await cutSync(base, (stop) => ({ ...memory, read: stop }));
      expect(local.files()).toEqual({ "a.md": "v0" });

      await next();

      expect(local.files()).toEqual({ "a.md": "theirs" });
    },
  );
});

describe("a record of what came down that a sync state kept since holds, the file being as before", () => {
  type There = (server: ServerVault) => Promise<unknown>;
  type Here = (local: MemoryLocalFolder) => Promise<unknown>;
  const cases: Record<
    string,
    { files: Record<string, string>; first: There; back: There; since: Here; then: object }
  > = {
    "a file changed to what came down before is sent": {
      files: { "a.md": "v0" },
      first: async (server) => writeOnServer(server, "a.md", "theirs"),
      back: async (server) => writeOnServer(server, "a.md", "v0"),
      since: async (local) => put(local, "a.md", "theirs"),
      then: { "a.md": "theirs" },
    },
    "a file changed here is sent with no conflict copy": {
      files: { "a.md": "v0" },
      first: async (server) => writeOnServer(server, "a.md", "theirs"),
      back: async (server) => writeOnServer(server, "a.md", "v0"),
      since: async (local) => put(local, "a.md", "mine"),
      then: { "a.md": "mine" },
    },
    "a file deleted here does not come back": {
      files: { "a.md": "v0" },
      first: async (server) => deleteOnServer(server, "a.md"),
      back: async (server) => writeOnServer(server, "a.md", "v0"),
      since: async (local) => remove(local, "a.md"),
      then: {},
    },
    "a file made here as one that came down before stays": {
      files: {},
      first: async (server) => writeOnServer(server, "a.md", "theirs"),
      back: async (server) => deleteOnServer(server, "a.md"),
      since: async (local) => put(local, "a.md", "theirs"),
      then: { "a.md": "theirs" },
    },
  };

  test.each(Object.entries(cases))("%s", async (_what, { files, first, back, since, then }) => {
    const memory = createMemoryServerVault({ files });
    const local = createMemoryLocalFolder({});
    const synced = await sync(local, memory, EMPTY_MIRROR_BASE);
    const { kept, keepSent } = keepingSent();
    const sent = noSentChanges();
    const offline: ServerVault = {
      ...memory,
      create: async () => err(new ServerUnreachable("offline")),
    };
    const now = () => AT;
    await first(memory);
    await put(local, "z.md", "z");
    const { base, cursor } = synced;
    await syncMirror({ copyMark, local, remote: offline, base, cursor, now, sent, keepSent });
    await keepSent(sent);
    await remove(local, "z.md");
    await back(memory);
    // Its state is kept, but Kushi closes before what came down is cleared.
    const through = await sync(local, memory, base, { cursor, sent, keepSent });
    expect(local.files()).toEqual(files);
    await since(local);

    const left = parseSentChanges(kept.at(-1) ?? "") ?? panic("nothing was kept");
    expect(left.has("a.md")).toBe(true);
    dropExpired(left, through);
    await sync(local, memory, through.base, { cursor: through.cursor, sent: left });

    expect(local.files()).toEqual(then);
    expect(await serverFiles(memory)).toEqual(then);
  });
});

test("a change the server surely took, then changed back there, is changed back here", async () => {
  const memory = createMemoryServerVault({ files: { "a.md": "v0" } });
  const local = createMemoryLocalFolder({});
  const { base } = await sync(local, memory, EMPTY_MIRROR_BASE);
  const sent = noSentChanges();
  const offline: ServerVault = {
    ...memory,
    create: async () => err(new ServerUnreachable("offline")),
  };
  await writeOnServer(memory, "a.md", "theirs");
  await put(local, "z.md", "z");
  await syncMirror({ copyMark, local, remote: offline, base, now: () => AT, sent });
  await put(local, "a.md", "mine");
  await syncMirror({ copyMark, local, remote: offline, base, now: () => AT, sent });
  expect(await serverFiles(memory)).toEqual({ "a.md": "mine" });
  await writeOnServer(memory, "a.md", "theirs");

  await sync(local, memory, base, { sent });

  expect(local.files()).toEqual({ "a.md": "theirs", "z.md": "z" });
  expect(await serverFiles(memory)).toEqual(local.files());
});

test("a file brought here, changed, and failed on by the server is still known as sent later", async () => {
  const memory = createMemoryServerVault({ files: { "a.md": "v0" } });
  const local = createMemoryLocalFolder({});
  const { base } = await sync(local, memory, EMPTY_MIRROR_BASE);
  const sent = noSentChanges();
  await writeOnServer(memory, "a.md", "theirs");
  await put(local, "z.md", "z");
  const offline: ServerVault = {
    ...memory,
    create: async () => err(new ServerUnreachable("offline")),
  };
  await syncMirror({ copyMark, local, remote: offline, base, now: () => AT, sent });
  await put(local, "a.md", "mine");
  const failing: ServerVault = {
    ...memory,
    write: async (...args) => {
      await memory.write(...args);
      return err(new ServerFailed(500));
    },
  };
  const first = await sync(local, failing, base, { sent });
  settleSent(sent, first);
  dropExpired(sent, first);
  await put(local, "a.md", "mine, further");

  const { cursor, reports } = first;
  await sync(local, memory, first.base, { sent, cursor, reports });

  expect(local.files()).toEqual({ "a.md": "mine, further", "z.md": "z" });
  expect(await serverFiles(memory)).toEqual(local.files());
});

describe("what is kept of what a sync sends, and brings down", () => {
  const synced = async (files: Record<string, string>) => {
    const memory = createMemoryServerVault({ files });
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, memory, EMPTY_MIRROR_BASE);
    return { memory, local, base };
  };

  test("is written once, whole, before the first change goes out, however many there are", async () => {
    const { memory, local, base } = await synced({ "a.md": "v0", "b.md": "乙", "舊/c.md": "丙" });
    await put(local, "a.md", "v1");
    await remove(local, "b.md");
    await renameIn(local, "舊", "新");
    for (let nth = 0; nth < 30; nth += 1) await put(local, `${nth}.md`, `第 ${nth} 篇`);
    const { kept, keepSent, keptSent } = keepingSent();
    const keptBefore: number[] = [];
    const sending =
      <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
      async (...args: A) => {
        keptBefore.push(kept.length);
        return call(...args);
      };
    const server: ServerVault = {
      ...memory,
      create: sending(memory.create),
      write: sending(memory.write),
      deleteFile: sending(memory.deleteFile),
      move: sending(memory.move),
    };

    await sync(local, server, base, { sent: noSentChanges(), keepSent });

    expect(keptBefore).toEqual(Array.from({ length: 33 }, () => 1));
    expect(kept).toHaveLength(1);
    expect([...keptSent(base).keys()].toSorted()).toEqual(
      [
        ...Array.from({ length: 30 }, (_, nth) => `${nth}.md`),
        ...["a.md", "b.md", "新/c.md", "舊/c.md"],
      ].toSorted(),
    );
  });

  test("is written once with the conflict copies too, however many files are in conflict", async () => {
    const many = Array.from({ length: 30 }, (_, nth) => `${nth}.md`);
    const { memory, local, base } = await synced(
      Object.fromEntries(many.map((raw) => [raw, "v0"])),
    );
    for (const raw of many) {
      await put(local, raw, `${raw} 這裡的`);
      await writeOnServer(memory, raw, `${raw} 手機的`);
    }
    for (const raw of many) await put(local, `新/${raw}`, `${raw} 新的`);
    const { kept, keepSent, keptSent } = keepingSent();

    const { conflictCopies } = await sync(local, memory, base, { keepSent });

    expect(conflictCopies).toHaveLength(30);
    expect(kept).toHaveLength(1);
    expect([...keptSent(base).keys()].toSorted()).toEqual(
      [...many, ...conflictCopies, ...many.map((raw) => `新/${raw}`)].toSorted(),
    );
    expect(await serverFiles(memory)).toEqual(local.files());
  });

  test("is written once too before the first file here changes, however many come down", async () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, nth) => [`${nth}.md`, "v0"]));
    const { memory, local, base } = await synced({ ...many, "b.md": "乙" });
    for (const raw of Object.keys(many)) await writeOnServer(memory, raw, "theirs");
    await deleteOnServer(memory, "b.md");
    await put(local, "c.md", "丙");
    const { kept, keepSent } = keepingSent();
    const keptBefore: number[] = [];
    const changing =
      <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
      async (...args: A) => {
        keptBefore.push(kept.length);
        return call(...args);
      };
    const counted: MemoryLocalFolder = {
      ...local,
      write: changing(local.write),
      deleteFile: changing(local.deleteFile),
    };

    await sync(counted, memory, base, { keepSent });

    expect(keptBefore).toEqual(Array.from({ length: 31 }, () => 1));
    expect(kept).toHaveLength(1);
    expect(await serverFiles(memory)).toEqual(local.files());
  });

  test("is not written when nothing is sent, nor comes down", async () => {
    const { memory, local, base } = await synced({ "a.md": "v0", "b.md": "乙" });
    await put(local, "大.png", "太大了");
    const { kept, keepSent } = keepingSent();
    const limits = { attachment: 1, note: 100, unhashedUpload: 100 };

    const { unsynced } = await sync(local, memory, base, { keepSent, limits });

    expect(unsynced.map((file) => file.path)).toEqual(["大.png"]);
    expect(kept).toEqual([]);
  });

  test("has a file saved again while the sync ran as it is sent", async () => {
    const { memory, local, base } = await synced({ "a.md": "v0", "b.md": "v0" });
    await put(local, "a.md", "v1");
    await put(local, "b.md", "v1");
    const { keepSent, keptSent } = keepingSent();
    const closing: ServerVault = {
      ...memory,
      write: async (at, ...rest) => {
        await memory.write(at, ...rest);
        if (at === "a.md") await put(local, "b.md", "v2");
        return err(at === "a.md" ? new ServerFailed(500) : new ServerUnreachable("no answer"));
      },
    };
    await syncMirror({ copyMark, local, remote: closing, base, now: () => AT, keepSent });
    await put(local, "b.md", "v3");

    await sync(local, memory, base, { sent: keptSent(base) });

    expect(local.files()).toEqual({ "a.md": "v1", "b.md": "v3" });
    expect(await serverFiles(memory)).toEqual(local.files());
  });

  test("counts no more once the sync state holds it, though Kushi closed before it was cleared", async () => {
    const { memory, local, base } = await synced({ "a.md": "v0", "b.md": "乙" });
    await put(local, "a.md", "v1");
    await put(local, "c.md", "丙");
    await remove(local, "b.md");
    const { keepSent, keptSent } = keepingSent();
    const next = await sync(local, memory, base, { keepSent });
    const phone = memory.asDevice("手機");
    await writeOnServer(phone, "a.md", "v0");
    await writeOnServer(phone, "b.md", "手機的乙");
    await deleteOnServer(phone, "c.md");

    await sync(local, memory, next.base, { sent: keptSent(next.base) });

    expect(local.files()).toEqual({ "a.md": "v0", "b.md": "手機的乙" });
    expect(await serverFiles(memory)).toEqual(local.files());
  });

  // Another device's content took the file's place here, and Kushi closed
  // before the sync state told of it.
  test.each([
    ["deleted here", async (local: MemoryLocalFolder) => remove(local, "a.md")],
    ["in conflict", async (local: MemoryLocalFolder) => put(local, "a.md", "v2")],
  ])(
    "does not have a file %s as sent once another device's content replaces it",
    async (_how, change) => {
      const { memory, local, base } = await synced({ "a.md": "v0" });
      const { keepSent, keptSent } = keepingSent();
      const lost: ServerVault = {
        ...memory,
        write: async (...args) => {
          await memory.write(...args);
          return err(new ServerUnreachable("no answer"));
        },
      };
      await put(local, "a.md", "v1");
      await syncMirror({ copyMark, local, remote: lost, base, now: () => AT, keepSent });
      await writeOnServer(memory, "a.md", "theirs");
      await change(local);
      const closed = Promise.withResolvers<"closed">();
      const closing: MemoryLocalFolder = {
        ...local,
        write: async (at, ...rest) => {
          const written = await local.write(at, ...rest);
          if (at !== "a.md") return written;
          closed.resolve("closed");
          return new Promise<never>(() => undefined);
        },
      };
      const sent = keptSent(base);
      const now = () => AT;
      await Promise.race([
        syncMirror({ copyMark, local: closing, remote: memory, base, now, sent, keepSent }),
        closed.promise,
      ]);
      expect(local.files()["a.md"]).toBe("theirs");
      await writeOnServer(memory, "a.md", "v1");

      await sync(local, memory, base, { sent: keptSent(base) });

      expect(local.files()["a.md"]).toBe("v1");
      expect(await serverFiles(memory)).toEqual(local.files());
    },
  );

  test("has a file again that could not be replaced, though Kushi closed right after", async () => {
    const { memory, local, base } = await synced({ "a.md": "v0" });
    const { keepSent, keptSent } = keepingSent();
    const lost: ServerVault = {
      ...memory,
      write: async (...args) => {
        await memory.write(...args);
        return err(new ServerUnreachable("no answer"));
      },
    };
    await put(local, "a.md", "v1");
    await syncMirror({ copyMark, local, remote: lost, base, now: () => AT, keepSent });
    await writeOnServer(memory, "a.md", "theirs");
    await put(local, "a.md", "v2");
    await put(local, "z.md", "z");
    // Changed back by another program, just as the sync is to replace it.
    const changing: MemoryLocalFolder = {
      ...local,
      write: async (at, ...rest) => {
        if (at === "a.md") await put(local, "a.md", "v0");
        return local.write(at, ...rest);
      },
    };
    const closed = Promise.withResolvers<"closed">();
    const closing: ServerVault = {
      ...memory,
      create: async (at, ...rest) => {
        if (at !== "z.md") return memory.create(at, ...rest);
        closed.resolve("closed");
        return new Promise<never>(() => undefined);
      },
    };
    const sent = keptSent(base);
    const now = () => AT;
    await Promise.race([
      syncMirror({ copyMark, local: changing, remote: closing, base, now, sent, keepSent }),
      closed.promise,
    ]);
    expect(local.files()["a.md"]).toBe("v0");

    await sync(local, memory, base, { sent: keptSent(base) });

    expect(Object.values(local.files()).toSorted()).toEqual(["theirs", "v0", "v2", "z"]);
    expect(await serverFiles(memory)).toEqual(local.files());
  });
});

test.each([0, 1, 2, 3, 4, 5, 6, 7])(
  "a file changed three times, no answer coming back, is sent as it is now, whichever got there (%i)",
  async (arrived) => {
    const memory = createMemoryServerVault({ files: { "a.md": "v0" } });
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, memory, EMPTY_MIRROR_BASE);
    const sent = noSentChanges();
    for (const nth of [0, 1, 2]) {
      const cut: ServerVault = {
        ...memory,
        write: async (...args) => {
          if (Math.floor(arrived / 2 ** nth) % 2 === 1) await memory.write(...args);
          return err(new ServerUnreachable("no answer"));
        },
      };
      await put(local, "a.md", `v${nth + 1}`);
      await syncMirror({ copyMark, local, remote: cut, base, now: () => AT, sent });
    }
    await put(local, "a.md", "now");

    await sync(local, memory, base, { sent });

    expect(local.files()).toEqual({ "a.md": "now" });
    expect(await serverFiles(memory)).toEqual({ "a.md": "now" });
  },
);

/** What changed on the server since `cursor`, as `type from→to` or `type path` lines. */
const changesOn = async (server: ServerVault, cursor: string): Promise<string[]> => {
  const changes = await server.changesSince(cursor);
  if (changes._tag === "Err") return panic("changesSince failed", changes.error);
  return changes.value.changes.map((change) => {
    switch (change.type) {
      case "moveFile":
      case "moveFolder":
        return `${change.type} ${change.from}→${change.to}`;
      case "create":
        return `create ${change.entry.path}`;
      case "write":
      case "delete":
        return `${change.type} ${change.path}`;
      default:
        return unreachable(change);
    }
  });
};

/** Moves a file or folder in the local folder, as Obsidian would. */
const renameIn = async (local: MemoryLocalFolder, from: string, to: string) => {
  const renamed = await local.rename(path(from), path(to), local.hashOf(path(from)));
  if (renamed._tag === "Err") panic(`could not rename ${from}`, renamed.error);
};

/** An empty local folder and a server holding `files`, after their first sync. */
const inSync = async (files: Record<string, string>) => {
  const remote = createMemoryServerVault({ files });
  const local = createMemoryLocalFolder({});
  const { base, cursor } = await sync(local, remote, EMPTY_MIRROR_BASE);
  return { remote, local, base, cursor };
};

test("a file another program saves while the sync downloads it is kept as a conflict copy", async () => {
  const { remote, local, base } = await inSync({ "a.md": "v0" });
  await writeOnServer(remote, "a.md", "server");
  let saved = false;
  const savedMeanwhile: ServerVault = {
    ...remote,
    read: async (at) => {
      if (!saved) {
        saved = true;
        await local.write(path("a.md"), encodeUtf8("obsidian"), local.hashOf(path("a.md")));
      }
      return remote.read(at);
    },
  };

  await sync(local, savedMeanwhile, base);

  const expected = { "a.md": "server", "a（Kushi 衝突 12-10 09.05）.md": "obsidian" };
  expect(local.files()).toEqual(expected);
  expect(await serverFiles(remote)).toEqual(expected);
});

describe("renames made outside Kushi", () => {
  test("a note renamed locally is moved on the server, keeping its history; links Obsidian rewrote go up as edits", async () => {
    const { remote, local, base, cursor } = await inSync({
      "舊.md": "內容",
      "連結.md": "見 [[舊]]",
    });
    const before = await versionOn(remote, "舊.md");
    await renameIn(local, "舊.md", "新.md");
    await local.write(path("連結.md"), encodeUtf8("見 [[新]]"), base.files["連結.md"]);

    await sync(local, remote, base);

    expect(await serverFiles(remote)).toEqual({ "新.md": "內容", "連結.md": "見 [[新]]" });
    expect(await changesOn(remote, cursor)).toEqual(["moveFile 舊.md→新.md", "write 連結.md"]);
    expect(await versionOn(remote, "新.md")).toBe(before);
  });

  test("a folder renamed locally is one folder move on the server", async () => {
    const { remote, local, base, cursor } = await inSync({
      "舊/a.md": "a",
      "舊/內/b.md": "b",
      "舊/c.png": "png",
      "x.md": "x",
    });
    await renameIn(local, "舊", "新");

    await sync(local, remote, base);

    const expected = { "新/a.md": "a", "新/內/b.md": "b", "新/c.png": "png", "x.md": "x" };
    expect(await serverFiles(remote)).toEqual(expected);
    expect(local.files()).toEqual(expected);
    expect(await changesOn(remote, cursor)).toEqual(["moveFolder 舊→新"]);
  });

  test("a folder moved on another device is renamed here in one step, nothing downloaded again", async () => {
    const { remote, local, base } = await inSync({
      "舊/a.md": "a",
      "舊/內/b.md": "b",
      "x.md": "x",
    });
    await remote.move(path("舊"), path("甲/新"), { links: "keep" });
    const done: string[] = [];
    const watchedServer: ServerVault = {
      ...remote,
      read: async (at) => {
        done.push(`read ${at}`);
        return remote.read(at);
      },
    };
    const watchedFolder: MemoryLocalFolder = {
      ...local,
      write: async (at, ...rest) => {
        done.push(`write ${at}`);
        return local.write(at, ...rest);
      },
      deleteFile: async (at, ...rest) => {
        done.push(`delete ${at}`);
        return local.deleteFile(at, ...rest);
      },
      rename: async (from, to, ...rest) => {
        done.push(`rename ${from}→${to}`);
        return local.rename(from, to, ...rest);
      },
    };

    await sync(watchedFolder, watchedServer, base);

    const expected = { "甲/新/a.md": "a", "甲/新/內/b.md": "b", "x.md": "x" };
    expect(local.files()).toEqual(expected);
    expect(await serverFiles(remote)).toEqual(expected);
    expect(done).toEqual(["rename 舊→甲/新"]);
  });
});

describe("excluded paths", () => {
  test("nothing excluded moves either way, and its going away deletes nothing", async () => {
    const onServer = {
      "a.md": "a",
      ".obsidian/app.json": "server's obsidian",
      "node_modules/x.js": "server's module",
    };
    const remote = createMemoryServerVault({ files: onServer });
    const local = createMemoryLocalFolder({
      "node_modules/y.js": "local module",
      ".git/HEAD": "ref",
    });

    const { base } = await sync(local, remote, EMPTY_MIRROR_BASE);
    await sync(local, remote, base);

    expect(local.files()).toEqual({
      "a.md": "a",
      "node_modules/y.js": "local module",
      ".git/HEAD": "ref",
    });
    expect(await serverFiles(remote)).toEqual(onServer);
  });

  test("a file moved into an excluded folder is deleted on the server, kept locally", async () => {
    const { remote, local, base } = await inSync({ "a.md": "a" });
    await renameIn(local, "a.md", "node_modules/a.md");

    await sync(local, remote, base);

    expect(await serverFiles(remote)).toEqual({});
    expect(local.files()).toEqual({ "node_modules/a.md": "a" });
  });

  test("moving into and out of an excluded folder is a delete and a create, never a rename", async () => {
    const remote = createMemoryServerVault({ files: { "a.md": "同" } });
    const local = createMemoryLocalFolder({ "node_modules/舊.md": "同" });
    const { base, cursor } = await sync(local, remote, EMPTY_MIRROR_BASE);
    await renameIn(local, "a.md", "node_modules/a.md");
    await renameIn(local, "node_modules/舊.md", "b.md");

    await sync(local, remote, base);

    expect(await serverFiles(remote)).toEqual({ "b.md": "同" });
    expect((await changesOn(remote, cursor)).toSorted()).toEqual(["create b.md", "delete a.md"]);
    expect(local.files()).toEqual({ "node_modules/a.md": "同", "b.md": "同" });
  });

  test("a file the rules come to exclude after it synced is deleted on neither side", async () => {
    const { remote, local, base } = await inSync({ "drafts/a.md": "draft", "b.md": "b" });
    await local.write(path(".kushi/ignore"), encodeUtf8("drafts/\n"), undefined);

    const next = await sync(local, remote, base);
    await sync(local, remote, next.base);

    const expected = { ".kushi/ignore": "drafts/\n", "drafts/a.md": "draft", "b.md": "b" };
    expect(local.files()).toEqual(expected);
    expect(await serverFiles(remote)).toEqual(expected);
  });
});

describe("file names this device cannot hold", () => {
  test("are skipped and told of, and stay on the server", async () => {
    const onServer = { "a.md": "a", "問題:冒號.md": "colon" };
    const remote = createMemoryServerVault({ files: onServer });
    const memory = createMemoryLocalFolder({});
    const local: MemoryLocalFolder = {
      ...memory,
      write: async (at, ...rest) =>
        at.includes(":") ? err(new CannotHoldName(at, "冒號")) : memory.write(at, ...rest),
    };

    const first = await sync(local, remote, EMPTY_MIRROR_BASE);
    await sync(local, remote, first.base);

    expect(first.skipped).toMatchObject([{ path: "問題:冒號.md", reason: "cannotHold" }]);
    expect(local.files()).toEqual({ "a.md": "a" });
    expect(await serverFiles(remote)).toEqual(onServer);
  });

  test("on a case-insensitive file system the second of two names differing in case is skipped", async () => {
    const onServer = { "Note.md": "upper", "note.md": "lower" };
    const remote = createMemoryServerVault({ files: onServer });
    const local = createMemoryLocalFolder({}, { caseSensitive: false });

    const { base, skipped } = await sync(local, remote, EMPTY_MIRROR_BASE);
    await sync(local, remote, base);

    expect(skipped).toMatchObject([{ reason: "caseClash" }]);
    expect(Object.keys(local.files())).toHaveLength(1);
    expect(await serverFiles(remote)).toEqual(onServer);
  });
});

describe("a sync cut short once it kept the changes made here in a conflict copy", () => {
  /** `散步.md` changed on both sides, and Kushi closed as the copy was on its way to the server. */
  const cutShort = async () => {
    const memory = createMemoryServerVault({ files: { "散步.md": "v0" } });
    const local = createMemoryLocalFolder({});
    const { base } = await sync(local, memory, EMPTY_MIRROR_BASE);
    await put(local, "散步.md", "mine");
    await writeOnServer(memory, "散步.md", "theirs");
    const { keepSent, keptSent } = keepingSent();
    const closed = Promise.withResolvers<"closed">();
    const closing: ServerVault = {
      ...memory,
      create: async () => {
        closed.resolve("closed");
        return new Promise<never>(() => undefined);
      },
    };
    await Promise.race([
      syncMirror({ copyMark, local, remote: closing, base, now: () => AT, keepSent }),
      closed.promise,
    ]);
    expect(local.files()).toEqual({ "散步.md": "mine", [COPY]: "mine" });
    return { memory, local, base, sent: keptSent(base) };
  };
  const COPY = "散步（Kushi 衝突 12-10 09.05）.md";
  const later = () => new Date(2026, 11, 10, 9, 6);

  test.each([
    ["", copyMark],
    [", the interface in another language since", (when: string) => ` (Kushi conflict ${when})`],
  ])("the next one makes no other copy of them%s", async (_, mark) => {
    const { memory, local, base, sent } = await cutShort();

    await sync(local, memory, base, { now: later, copyMark: mark, sent });

    expect(local.files()).toEqual({ "散步.md": "theirs", [COPY]: "mine" });
    expect(await serverFiles(memory)).toEqual(local.files());
  });

  test("what was changed further since goes to a copy of its own", async () => {
    const { memory, local, base, sent } = await cutShort();
    await put(local, "散步.md", "mine, further");

    await sync(local, memory, base, { now: later, sent });

    expect(local.files()).toEqual({
      "散步.md": "theirs",
      [COPY]: "mine",
      "散步（Kushi 衝突 12-10 09.06）.md": "mine, further",
    });
    expect(await serverFiles(memory)).toEqual(local.files());
  });
});
