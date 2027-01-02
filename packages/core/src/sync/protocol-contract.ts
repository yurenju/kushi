import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { panic } from "../lib/result/index.ts";
import { sha256Hex } from "../lib/sha256/index.ts";
import { decodeUtf8, encodeUtf8 } from "../lib/utf8/index.ts";
import { parseTasksFile, taskStorePath } from "../core/tasks/index.ts";
import { settingsPath } from "../core/settings/settings-file.ts";
import { notePath } from "../core/vault/vault-contract.ts";
import {
  API_VERSION,
  type ChangeEvent,
  CursorExpired,
  type Cursor,
  Forbidden,
  type Report,
  type ReportEvent,
  type ResolvedHow,
  type ActivityEntry,
  type ListEntry,
  type ServerVault,
  TooLarge,
} from "./protocol.ts";
import { applyChanges } from "./file-list.ts";
import type { SizeLimits } from "./limits.ts";

/** What a vault on the server holds before a contract test: files and empty folders. */
export type ProtocolSeed = {
  /** Content by path: text, stored as UTF-8, or bytes stored as they are. */
  readonly files: Readonly<Record<string, string | Uint8Array<ArrayBuffer>>>;
  /** Folders that exist even with nothing inside. */
  readonly folders?: readonly string[];
};

/**
 * Opens a vault on a server holding `seed`, fresh for each test: an
 * in-memory server, or a client talking HTTP to the real Worker.
 */
export type OpenServerVault = (seed: ProtocolSeed) => Promise<ServerVault>;

/**
 * What the contract needs beyond opening a vault, to see history kept per
 * device. The history tests fake `Date` and move it forward by up to a
 * month: an opener whose access tokens expire must get new ones.
 */
export type ProtocolHooks = {
  /** The same vault as `server`, opened by another device. */
  readonly anotherDevice: (server: ServerVault) => Promise<ServerVault>;
  /**
   * The size limits the server under test holds uploads to: made small, so
   * the tests need not send 100 MB. An upload without a hash stays within
   * `unhashedUpload`.
   */
  readonly limits: SizeLimits;
  /** The names the activity log gives the device `open` writes as, and `anotherDevice`. */
  readonly deviceNames: { readonly opened: string; readonly another: string };
  /** The same vault as `server`, written to through an integration key named `name`. */
  readonly integrationKey: (server: ServerVault, name: string) => Promise<ServerVault>;
};

const unwrap = <T>(result: { _tag: "Ok"; value: T } | { _tag: "Err"; error: unknown }): T =>
  result._tag === "Ok" ? result.value : panic("expected Ok", result.error);

/** Every entry, one line each, in path order: what the contract cares about, not the order. */
const lines = (entries: readonly ListEntry[]): string[] =>
  entries
    .map((entry) =>
      entry.kind === "file" ? `file ${entry.path} ${entry.hash}` : `folder ${entry.path}`,
    )
    .toSorted();

/** The UTF-8 bytes of `text`, the content of a write. */
const bytes = (text: string): Uint8Array<ArrayBuffer> => encodeUtf8(text);

/** The text of the file at `raw` on `server`. */
const textAt = async (server: ServerVault, raw: string): Promise<string> =>
  unwrap(decodeUtf8(unwrap(await server.read(notePath(raw))).content));

/** The listed entry at `raw`, or undefined when nothing is there. */
const listedAt = async (server: ServerVault, raw: string): Promise<ListEntry | undefined> =>
  unwrap(await server.list()).entries.find((entry) => entry.path === raw);

/** The version of the file at `raw`, as listed. */
const versionAt = async (server: ServerVault, raw: string): Promise<string> => {
  const entry = await listedAt(server, raw);
  return entry?.kind === "file" ? entry.version : panic(`no file at ${raw}`);
};

/** A subscription from `cursor`, collecting every change pushed to it. */
const subscribed = async (server: ServerVault, cursor: Cursor) => {
  const pushed: ChangeEvent[] = [];
  let last = cursor;
  const stop = unwrap(
    await server.subscribe(cursor, {
      changes: (changes) => {
        pushed.push(...changes.changes);
        last = changes.cursor;
      },
      lost: () => undefined,
    }),
  );
  return { pushed, cursor: () => last, stop };
};

/** The error of a result that must have failed. */
const failure = (result: { _tag: "Ok" } | { _tag: "Err"; error: unknown }): unknown =>
  result._tag === "Err" ? result.error : panic("expected Err");

// SHA-256 of the texts the tests use, from Node's `crypto.createHash("sha256")`.
const HASH_OF_EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const HASH_OF_ABC = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

const fromHex = (hex: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(hex.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16));

/** PNGs of one colour, 8 by 4 pixels, which `sharp` made. */
export const RED_PNG = fromHex(
  "89504e470d0a1a0a0000000d49484452000000080000000408020000003cafe9a70000000970485973000003e8000003e801b57b526b0000001249444154089963f8cfc080156117254b02005a5e1fe12384fcec0000000049454e44ae426082",
);
export const BLUE_PNG = fromHex(
  "89504e470d0a1a0a0000000d49484452000000080000000408020000003cafe9a70000000970485973000003e8000003e801b57b526b00000010494441540899636060f88f03514d02001a9e1fe1edcd81e90000000049454e44ae426082",
);

/** The width and height of a WebP of one still image; undefined for anything else. */
const webpSize = (content: Uint8Array): readonly [number, number] | undefined => {
  const ascii = (from: number, to: number) => String.fromCharCode(...content.subarray(from, to));
  if (ascii(0, 4) !== "RIFF" || ascii(8, 12) !== "WEBP") return undefined;
  const at = (offset: number) => content[offset] ?? 0;
  switch (ascii(12, 16)) {
    case "VP8 ":
      return [(at(26) | (at(27) << 8)) & 0x3fff, (at(28) | (at(29) << 8)) & 0x3fff];
    case "VP8L": {
      const bits = at(21) | (at(22) << 8) | (at(23) << 16) | (at(24) << 24);
      return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
    }
    default:
      return undefined;
  }
};

/**
 * The behaviour every implementation of the sync protocol shares. Call it
 * with a way to open a server vault: the in-memory server in Node, and an
 * HTTP client against the real Worker, so the fake and the real one are
 * held to the same rules.
 */
export const describeProtocolContract = (open: OpenServerVault, hooks: ProtocolHooks): void => {
  describe("the sync protocol", () => {
    test("speaks this API version", async () => {
      const server = await open({ files: {} });
      expect(unwrap(await server.apiVersion())).toBe(API_VERSION);
    });

    test("lists every file with its hash, and every folder, empty ones and dot ones too", async () => {
      const server = await open({
        files: { "abc.md": "abc", "日記/空的.md": "", ".kushi/ignore": "abc" },
        folders: ["空的/裡面"],
      });
      expect(lines(unwrap(await server.list()).entries)).toEqual(
        [
          `file abc.md ${HASH_OF_ABC}`,
          "folder 日記",
          `file 日記/空的.md ${HASH_OF_EMPTY}`,
          "folder .kushi",
          `file .kushi/ignore ${HASH_OF_ABC}`,
          "folder 空的",
          "folder 空的/裡面",
        ].toSorted(),
      );
    });

    test("reads a file's bytes as they are, with the version and hash the list gives", async () => {
      const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff]);
      const server = await open({ files: { "附件/a.png": image, "abc.md": "abc" } });
      const listed = unwrap(await server.list()).entries;
      for (const [raw, content] of [
        ["附件/a.png", image],
        ["abc.md", bytes("abc")],
      ] as const) {
        const read = unwrap(await server.read(notePath(raw)));
        expect(read.content).toEqual(content);
        const entry = listed.find((each) => each.path === raw);
        expect(entry).toEqual(
          expect.objectContaining({
            kind: "file",
            path: raw,
            version: read.version,
            hash: read.hash,
          }),
        );
      }
    });

    test.each([
      ["a file that is not there", "missing.md"],
      ["a folder", "日記"],
    ])("reading %s fails with FileNotFound", async (_, raw) => {
      const server = await open({ files: { "日記/a.md": "" } });
      expect(failure(await server.read(notePath(raw)))).toEqual(
        expect.objectContaining({ _tag: "FileNotFound", path: raw }),
      );
    });

    test("reads many notes at once: each note's text, version and hash, skipping what is not a note there", async () => {
      const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff]);
      const server = await open({
        files: { "abc.md": "abc", "日記/空的.md": "", "附件/a.png": image },
        folders: ["空的"],
      });
      const listed = unwrap(await server.list()).entries;
      const read = unwrap(
        await server.readMany(
          ["abc.md", "日記/空的.md", "附件/a.png", "空的", "missing.md"].map(notePath),
        ),
      );
      expect(read.toSorted((a, b) => a.path.localeCompare(b.path))).toEqual(
        ["abc.md", "日記/空的.md"].map((raw) => {
          const entry = listed.find((each) => each.path === raw);
          return {
            path: raw,
            text: raw === "abc.md" ? "abc" : "",
            version: entry?.kind === "file" ? entry.version : panic(`no file at ${raw}`),
            hash: raw === "abc.md" ? HASH_OF_ABC : HASH_OF_EMPTY,
          };
        }),
      );
    });

    test("reads many notes at once, more than one page of them", async () => {
      const files = Object.fromEntries(
        Array.from({ length: 120 }, (_, index) => [`筆記 ${index}.md`, `第 ${index} 篇`]),
      );
      const server = await open({ files });
      const read = unwrap(await server.readMany(Object.keys(files).map(notePath)));
      expect(read.map((note) => `${note.path}: ${note.text}`).toSorted()).toEqual(
        Object.entries(files)
          .map(([path, text]) => `${path}: ${text}`)
          .toSorted(),
      );
    });

    test("has no changes after a cursor when nothing changed", async () => {
      const server = await open({ files: { "a.md": "一" } });
      const { cursor } = unwrap(await server.list());
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([]);
    });

    test("refuses a cursor it never gave with CursorExpired, for changes and for pushing", async () => {
      const server = await open({ files: { "a.md": "一" } });
      const { cursor } = unwrap(await server.list());
      const unknown = `${cursor}999`;

      const changes = await server.changesSince(unknown);
      const pushing = await server.subscribe(unknown, { changes: () => {}, lost: () => {} });
      if (pushing._tag === "Ok") pushing.value();

      expect(changes._tag === "Err" ? changes.error._tag : "Ok").toBe("CursorExpired");
      expect(pushing._tag === "Err" ? pushing.error._tag : "Ok").toBe("CursorExpired");
    });

    test("gives with the changes a cursor after them, from which only later changes follow", async () => {
      const server = await open({ files: {} });
      const listed = unwrap(await server.list());
      unwrap(await server.createFolder(notePath("一")));
      const first = unwrap(await server.changesSince(listed.cursor));
      expect(first.changes).toEqual([{ type: "create", entry: { kind: "folder", path: "一" } }]);
      expect(unwrap(await server.changesSince(first.cursor)).changes).toEqual([]);
      unwrap(await server.createFolder(notePath("二")));
      expect(unwrap(await server.changesSince(first.cursor)).changes).toEqual([
        { type: "create", entry: { kind: "folder", path: "二" } },
      ]);
    });

    test("writes a file at the version it holds, giving the new version and hash, logged as an edit", async () => {
      const server = await open({ files: { "日記/a.md": "一" } });
      const { cursor } = unwrap(await server.list());
      const before = await versionAt(server, "日記/a.md");
      const written = unwrap(await server.write(notePath("日記/a.md"), bytes("abc"), before));
      expect(written.hash).toBe(HASH_OF_ABC);
      expect(written.version).not.toBe(before);
      expect(await textAt(server, "日記/a.md")).toBe("abc");
      expect(await versionAt(server, "日記/a.md")).toBe(written.version);
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "write", path: "日記/a.md", ...written, reason: "edit" },
      ]);
    });

    test("writing with a version the file no longer has fails with VersionConflict, and writes nothing", async () => {
      const server = await open({ files: { "a.md": "一" } });
      const stale = await versionAt(server, "a.md");
      const current = unwrap(await server.write(notePath("a.md"), bytes("二"), stale)).version;
      const { cursor } = unwrap(await server.list());
      expect(failure(await server.write(notePath("a.md"), bytes("三"), stale))).toEqual(
        expect.objectContaining({ _tag: "VersionConflict", path: "a.md", current }),
      );
      expect(await textAt(server, "a.md")).toBe("二");
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([]);
    });

    test.each([
      ["a file that is not there", "missing.md"],
      ["a folder", "日記"],
    ])("writing %s fails with FileNotFound", async (_, raw) => {
      const server = await open({ files: { "日記/a.md": "" } });
      const version = await versionAt(server, "日記/a.md");
      expect(failure(await server.write(notePath(raw), bytes("x"), version))).toEqual(
        expect.objectContaining({ _tag: "FileNotFound", path: raw }),
      );
    });

    test("creates a file with the folders above it that are missing, each logged as created, folders first", async () => {
      const server = await open({ files: { "專案/a.md": "" } });
      const { cursor } = unwrap(await server.list());
      const created = unwrap(await server.create(notePath("專案/2026/十二月/b.md"), bytes("abc")));
      expect(created.hash).toBe(HASH_OF_ABC);
      expect(await textAt(server, "專案/2026/十二月/b.md")).toBe("abc");
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "create", entry: { kind: "folder", path: "專案/2026" } },
        { type: "create", entry: { kind: "folder", path: "專案/2026/十二月" } },
        {
          type: "create",
          entry: { kind: "file", path: "專案/2026/十二月/b.md", ...created },
        },
      ]);
    });

    test.each([
      ["a file", "a.md"],
      ["a folder", "日記"],
    ])(
      "creating a file where %s is fails with AlreadyExists, and changes nothing",
      async (_, raw) => {
        const server = await open({ files: { "a.md": "原本的", "日記/b.md": "" } });
        const before = unwrap(await server.list());
        expect(failure(await server.create(notePath(raw), bytes("新的")))).toEqual(
          expect.objectContaining({ _tag: "AlreadyExists", path: raw }),
        );
        expect(await textAt(server, "a.md")).toBe("原本的");
        expect(unwrap(await server.changesSince(before.cursor)).changes).toEqual([]);
      },
    );

    test("creating a file where a file stands in place of one of its folders fails with FileNotFound", async () => {
      const server = await open({ files: { "a.md": "" } });
      expect(failure(await server.create(notePath("a.md/b.md"), bytes("")))).toEqual(
        expect.objectContaining({ _tag: "FileNotFound", path: "a.md/b.md" }),
      );
      expect(lines(unwrap(await server.list()).entries)).toEqual([`file a.md ${HASH_OF_EMPTY}`]);
    });

    test("creates an empty folder, with the folders above it, which stays listed", async () => {
      const server = await open({ files: {} });
      const { cursor } = unwrap(await server.list());
      unwrap(await server.createFolder(notePath("外/裡")));
      expect(lines(unwrap(await server.list()).entries)).toEqual(["folder 外", "folder 外/裡"]);
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "create", entry: { kind: "folder", path: "外" } },
        { type: "create", entry: { kind: "folder", path: "外/裡" } },
      ]);
    });

    test.each([
      ["where a folder is", "日記", "AlreadyExists"],
      ["where a file is", "a.md", "AlreadyExists"],
      ["inside a file", "a.md/b", "FileNotFound"],
    ])("creating a folder %s fails with %s", async (_, raw, tag) => {
      const server = await open({ files: { "a.md": "", "日記/b.md": "" } });
      expect(failure(await server.createFolder(notePath(raw)))).toEqual(
        expect.objectContaining({ _tag: tag, path: raw }),
      );
    });

    test("deletes a file at the version it holds, leaving its folder, logged as deleted", async () => {
      const server = await open({ files: { "日記/a.md": "" } });
      const { cursor } = unwrap(await server.list());
      unwrap(await server.deleteFile(notePath("日記/a.md"), await versionAt(server, "日記/a.md")));
      expect(lines(unwrap(await server.list()).entries)).toEqual(["folder 日記"]);
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "delete", path: "日記/a.md" },
      ]);
    });

    test("deleting a file at a version it no longer has fails with VersionConflict, and deletes nothing", async () => {
      const server = await open({ files: { "a.md": "一" } });
      const stale = await versionAt(server, "a.md");
      const current = unwrap(await server.write(notePath("a.md"), bytes("二"), stale)).version;
      expect(failure(await server.deleteFile(notePath("a.md"), stale))).toEqual(
        expect.objectContaining({ _tag: "VersionConflict", path: "a.md", current }),
      );
      expect(await textAt(server, "a.md")).toBe("二");
    });

    test.each([
      ["a file that is not there", "missing.md"],
      ["a folder", "日記"],
    ])("deleting %s as a file fails with FileNotFound", async (_, raw) => {
      const server = await open({ files: { "日記/a.md": "" } });
      const version = await versionAt(server, "日記/a.md");
      expect(failure(await server.deleteFile(notePath(raw), version))).toEqual(
        expect.objectContaining({ _tag: "FileNotFound", path: raw }),
      );
    });

    test("deletes an empty folder, logged as deleted", async () => {
      const server = await open({ files: {}, folders: ["外/裡"] });
      const { cursor } = unwrap(await server.list());
      unwrap(await server.deleteFolder(notePath("外/裡")));
      expect(lines(unwrap(await server.list()).entries)).toEqual(["folder 外"]);
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "delete", path: "外/裡" },
      ]);
    });

    test.each([
      ["a file", { "外/a.md": "" }, []],
      ["a folder", {}, ["外/裡"]],
    ])("deleting a folder with %s in it fails with FolderNotEmpty", async (_, files, folders) => {
      const server = await open({ files, folders });
      expect(failure(await server.deleteFolder(notePath("外")))).toEqual(
        expect.objectContaining({ _tag: "FolderNotEmpty", path: "外" }),
      );
      expect(await listedAt(server, "外")).toEqual({ kind: "folder", path: "外" });
    });

    test.each([
      ["nothing", "missing"],
      ["a file", "a.md"],
    ])("deleting a folder where %s is fails with FileNotFound", async (_, raw) => {
      const server = await open({ files: { "a.md": "" } });
      expect(failure(await server.deleteFolder(notePath(raw)))).toEqual(
        expect.objectContaining({ _tag: "FileNotFound", path: raw }),
      );
    });
    describe("pushing changes (即時推送)", () => {
      test("pushes each change to a subscriber as it is made, with the cursor after it", async () => {
        const server = await open({ files: { "a.md": "一" } });
        const { cursor } = unwrap(await server.list());
        const subscriber = await subscribed(server, cursor);

        const written = unwrap(
          await server.write(notePath("a.md"), bytes("abc"), await versionAt(server, "a.md")),
        );

        await vi.waitFor(() =>
          expect(subscriber.pushed).toEqual([
            { type: "write", path: "a.md", ...written, reason: "edit" },
          ]),
        );
        expect(unwrap(await server.changesSince(subscriber.cursor())).changes).toEqual([]);
        subscriber.stop();
      });

      test("a subscriber from an older cursor first gets the changes it missed, in order", async () => {
        const server = await open({ files: {} });
        const { cursor } = unwrap(await server.list());
        unwrap(await server.createFolder(notePath("一")));

        const subscriber = await subscribed(server, cursor);
        unwrap(await server.createFolder(notePath("二")));

        await vi.waitFor(() =>
          expect(subscriber.pushed).toEqual([
            { type: "create", entry: { kind: "folder", path: "一" } },
            { type: "create", entry: { kind: "folder", path: "二" } },
          ]),
        );
        subscriber.stop();
      });

      test("pushes nothing more after the subscription is stopped", async () => {
        const server = await open({ files: {} });
        const { cursor } = unwrap(await server.list());
        const stopped = await subscribed(server, cursor);
        const still = await subscribed(server, cursor);

        stopped.stop();
        unwrap(await server.createFolder(notePath("一")));

        // Once the subscriber still there has the change, the stopped one would have it too.
        await vi.waitFor(() => expect(still.pushed).toHaveLength(1));
        expect(stopped.pushed).toEqual([]);
        still.stop();
      });
    });

    describe("search", () => {
      test("finds a substring of three characters or more, whatever its case, with the lines it is on", async () => {
        const server = await open({
          files: {
            "專案/kushi.md": "# Kushi\nSync with the Kushi Server\nnothing here",
            "other.md": "no match",
          },
        });
        expect(unwrap(await server.search("KUSHI SERVER"))).toEqual([
          {
            path: "專案/kushi.md",
            count: 1,
            matches: [{ line: 2, text: "Sync with the Kushi Server" }],
          },
        ]);
      });

      test.each([
        ["a two-character Chinese word", "天氣", "今天天氣很好"],
        ["two letters, whatever their case", "Ok", "it is OK now"],
        ["one character", "雨", "明天下雨"],
        ["a letter beyond ASCII, whatever its case", "É", "un café"],
      ])("finds %s, below what the index covers", async (_, query, line) => {
        const server = await open({ files: { "日記.md": `# 日記\n${line}`, "空.md": "沒有" } });
        expect(unwrap(await server.search(query))).toEqual([
          { path: "日記.md", count: 1, matches: [{ line: 2, text: line }] },
        ]);
      });

      test("folds the case of letters beyond ASCII in a longer query too", async () => {
        const server = await open({ files: { "été.md": "un ÉTÉ chaud" } });
        expect(unwrap(await server.search("été")).map((hit) => hit.path)).toEqual(["été.md"]);
      });

      test.each([
        ["three characters or more", "secret word"],
        ["fewer than three", "秘密"],
      ])("searches notes only, not attachments, for %s", async (_, query) => {
        const server = await open({
          files: {
            "note.md": `the ${query}`,
            "file.txt": `the ${query}`,
            "image.png": bytes(`the ${query}`),
            "latin1.md": new Uint8Array([0x63, 0x61, 0x66, 0xe9]),
          },
        });
        expect(unwrap(await server.search(query)).map((hit) => hit.path)).toEqual(["note.md"]);
      });

      test.each([
        ["three characters or more", "藍色的", "紅色的"],
        ["fewer than three", "藍色", "紅色"],
      ])("follows writes, creates and deletes, for %s", async (_, before, after) => {
        const server = await open({ files: { "a.md": before, "b.md": before } });
        const search = async (query: string) =>
          unwrap(await server.search(query)).map((hit) => hit.path);
        expect(await search(before)).toEqual(["a.md", "b.md"]);

        unwrap(await server.write(notePath("a.md"), bytes(after), await versionAt(server, "a.md")));
        unwrap(await server.deleteFile(notePath("b.md"), await versionAt(server, "b.md")));
        unwrap(await server.create(notePath("資料夾/c.md"), bytes(before)));

        expect(await search(before)).toEqual(["資料夾/c.md"]);
        expect(await search(after)).toEqual(["a.md"]);
      });

      test("puts the notes with the most hits first, then by path, each with its first five lines", async () => {
        const server = await open({
          files: {
            "one.md": "cat",
            "also-one.md": "a Cat",
            "many.md": "cat cat\nno\ncat\ncat\ncat\ncat\ncat",
          },
        });
        expect(unwrap(await server.search("cat"))).toEqual([
          {
            path: "many.md",
            count: 7,
            matches: [
              { line: 1, text: "cat cat" },
              { line: 3, text: "cat" },
              { line: 4, text: "cat" },
              { line: 5, text: "cat" },
              { line: 6, text: "cat" },
            ],
          },
          { path: "also-one.md", count: 1, matches: [{ line: 1, text: "a Cat" }] },
          { path: "one.md", count: 1, matches: [{ line: 1, text: "cat" }] },
        ]);
      });

      test("cuts a long line to the text around the match", async () => {
        const before = "前".repeat(100);
        const after = "後".repeat(100);
        const server = await open({ files: { "long.md": `${before}關鍵字${after}` } });
        expect(unwrap(await server.search("關鍵字"))).toEqual([
          {
            path: "long.md",
            count: 1,
            matches: [{ line: 1, text: `…${"前".repeat(40)}關鍵字${"後".repeat(40)}…` }],
          },
        ]);
      });

      test.each([
        ["an empty query", ""],
        ["a query across lines", "a\nb"],
      ])("finds nothing for %s", async (_, query) => {
        const server = await open({ files: { "a.md": "a\nb" } });
        expect(unwrap(await server.search(query))).toEqual([]);
      });

      test.each([['"quoted" OR NOT'], ["a*b"], ["(x)"]])(
        "takes %s as text to find, not as query syntax",
        async (query) => {
          const server = await open({ files: { "a.md": `see ${query} here`, "b.md": "x" } });
          expect(unwrap(await server.search(query)).map((hit) => hit.path)).toEqual(["a.md"]);
        },
      );
    });

    describe("the notes that may link to files (連結索引)", () => {
      const mayLinkTo = async (server: ServerVault, ...paths: string[]) =>
        unwrap(await server.mayLinkTo(paths.map(notePath))).toSorted();

      test("are those with a link of a file's name, however it is written", async () => {
        const server = await open({
          files: {
            "想法.md": "",
            "圖/a b.png": "",
            "wiki.md": "[[想法]]",
            "heading.md": "[[日記/想法#早上|點子]]",
            "embed.md": "![[想法.md]]",
            "markdown.md": "[那篇](../%E6%83%B3%E6%B3%95.md)",
            "image.md": "![](<圖/a b.png>)",
            "other.md": "[[別的]] 想法",
            "code.md": "`[[想法]]`\n\n```\n[[想法]]\n```",
          },
        });
        expect(await mayLinkTo(server, "想法.md")).toEqual(
          ["embed.md", "heading.md", "markdown.md", "wiki.md"].toSorted(),
        );
        expect(await mayLinkTo(server, "圖/a b.png")).toEqual(["image.md"]);
        expect(await mayLinkTo(server, "想法.md", "圖/a b.png")).toEqual(
          ["embed.md", "heading.md", "image.md", "markdown.md", "wiki.md"].toSorted(),
        );
        expect(await mayLinkTo(server)).toEqual([]);
      });

      test("follow what is written, moved and deleted, and need no file there", async () => {
        const server = await open({ files: { "a.md": "[[想法]]", "b.md": "" } });
        expect(await mayLinkTo(server, "想法.md")).toEqual(["a.md"]);
        unwrap(
          await server.write(notePath("b.md"), bytes("[[想法]]"), await versionAt(server, "b.md")),
        );
        unwrap(await server.write(notePath("a.md"), bytes(""), await versionAt(server, "a.md")));
        expect(await mayLinkTo(server, "想法.md")).toEqual(["b.md"]);
        unwrap(await server.move(notePath("b.md"), notePath("日記/b.md"), { links: "keep" }));
        expect(await mayLinkTo(server, "想法.md")).toEqual(["日記/b.md"]);
        unwrap(
          await server.deleteFile(notePath("日記/b.md"), await versionAt(server, "日記/b.md")),
        );
        expect(await mayLinkTo(server, "想法.md")).toEqual([]);
      });

      test("are found for hundreds of files at once", async () => {
        const server = await open({ files: { "a.md": "[[筆記 249]]", "b.md": "[[筆記 250]]" } });
        const paths = Array.from({ length: 250 }, (_, index) => `筆記 ${index}.md`);
        expect(await mayLinkTo(server, ...paths)).toEqual(["a.md"]);
      });
    });

    describe("thumbnails (縮圖)", () => {
      test("an image's thumbnail is a WebP 160 pixels square, with the hash of the image", async () => {
        const server = await open({ files: { "附件/a.png": RED_PNG } });

        const thumbnail = unwrap(await server.thumbnail(notePath("附件/a.png")));

        expect(webpSize(thumbnail.content)).toEqual([160, 160]);
        const listed = await listedAt(server, "附件/a.png");
        expect(listed).toEqual(expect.objectContaining({ hash: thumbnail.hash }));
      });

      test("an image that gets other content gets another thumbnail", async () => {
        const server = await open({ files: { "a.png": RED_PNG } });
        const path = notePath("a.png");
        const before = unwrap(await server.thumbnail(path));

        const written = unwrap(
          await server.write(path, BLUE_PNG, await versionAt(server, "a.png")),
        );
        const after = unwrap(await server.thumbnail(path));

        expect(after.hash).toBe(written.hash);
        expect(after.content).not.toEqual(before.content);
      });

      test.each([
        ["a file that is not there", "missing.png"],
        ["a folder", "附件"],
      ])("the thumbnail of %s fails with FileNotFound", async (_, raw) => {
        const server = await open({ files: { "附件/a.png": RED_PNG } });
        expect(failure(await server.thumbnail(notePath(raw)))).toEqual(
          expect.objectContaining({ _tag: "FileNotFound", path: raw }),
        );
      });

      test.each([
        ["a note", "a.md", "abc"],
        ["an attachment that is not an image", "a.pdf", "%PDF-1.7"],
        ["text named as an image", "a.png", "abc"],
        ["an empty file named as an image", "空的.png", ""],
        ["an SVG", "a.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>'],
        ["an AVIF", "a.avif", fromHex("0000001c667479706176696600000000617669666d6966316d696166")],
      ])("%s has none, which NoThumbnail says of its content", async (_, raw, content) => {
        const server = await open({ files: { [raw]: content } });
        const listed = await listedAt(server, raw);

        expect(failure(await server.thumbnail(notePath(raw)))).toEqual(
          expect.objectContaining({
            _tag: "NoThumbnail",
            path: raw,
            hash: listed?.kind === "file" ? listed.hash : "a file",
          }),
        );
      });

      test("an integration key gets none: it is Forbidden", async () => {
        const server = await open({ files: { "a.png": RED_PNG } });
        const key = await hooks.integrationKey(server, "排程");

        expect(failure(await key.thumbnail(notePath("a.png")))).toEqual(new Forbidden());
      });
    });
  });

  describe("moving", () => {
    const keep = { links: "keep" } as const;
    const rewrite = { links: "rewrite" } as const;

    test("moves a file with its version, creating the folders above, logged as folders created then one moveFile", async () => {
      const server = await open({ files: { "a.md": "abc", "專案/b.md": "" } });
      const { cursor } = unwrap(await server.list());
      const version = await versionAt(server, "a.md");
      expect(unwrap(await server.move(notePath("a.md"), notePath("專案/2026/a.md"), keep))).toEqual(
        { rewritten: [] },
      );
      expect(lines(unwrap(await server.list()).entries)).toEqual(
        [
          "folder 專案",
          "folder 專案/2026",
          `file 專案/2026/a.md ${HASH_OF_ABC}`,
          `file 專案/b.md ${HASH_OF_EMPTY}`,
        ].toSorted(),
      );
      expect(await versionAt(server, "專案/2026/a.md")).toBe(version);
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "create", entry: { kind: "folder", path: "專案/2026" } },
        { type: "moveFile", from: "a.md", to: "專案/2026/a.md" },
      ]);
    });

    test("moves a file only if it is still the version expected, else fails with VersionConflict and moves nothing", async () => {
      const server = await open({ files: { "a.md": "一" } });
      const stale = await versionAt(server, "a.md");
      const current = unwrap(await server.write(notePath("a.md"), bytes("二"), stale)).version;
      const { cursor } = unwrap(await server.list());
      expect(
        failure(
          await server.move(notePath("a.md"), notePath("b.md"), { ...keep, expected: stale }),
        ),
      ).toEqual(expect.objectContaining({ _tag: "VersionConflict", path: "a.md", current }));
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([]);
      unwrap(await server.move(notePath("a.md"), notePath("b.md"), { ...keep, expected: current }));
      expect(await textAt(server, "b.md")).toBe("二");
    });

    test.each([
      ["nothing is at the path moved", "missing.md", "b/c.md", "FileNotFound", "missing.md", {}],
      ["a file is at the new path", "a.md", "日記/b.md", "AlreadyExists", "日記/b.md", {}],
      ["a folder is at the new path", "a.md", "日記", "AlreadyExists", "日記", {}],
      [
        "a file stands where a folder above it should be",
        "a.md",
        "x.md/a.md",
        "FileNotFound",
        "x.md/a.md",
        {},
      ],
      ["a folder is moved at a version", "日記", "週記", "FileNotFound", "日記", { expected: "1" }],
    ])("moving fails when %s, and changes nothing", async (_, from, to, tag, path, extra) => {
      const server = await open({ files: { "a.md": "", "x.md": "", "日記/b.md": "" } });
      const before = unwrap(await server.list());
      expect(
        failure(await server.move(notePath(from), notePath(to), { ...keep, ...extra })),
      ).toEqual(expect.objectContaining({ _tag: tag, path }));
      expect(lines(unwrap(await server.list()).entries)).toEqual(lines(before.entries));
      expect(unwrap(await server.changesSince(before.cursor)).changes).toEqual([]);
    });

    test("moves a folder with everything in it, empty folders too, logged as one moveFolder", async () => {
      const server = await open({
        files: { "日記/a.md": "abc", "日記/2026/b.md": "", "日記本.md": "" },
        folders: ["日記/空的"],
      });
      const { cursor } = unwrap(await server.list());
      unwrap(await server.move(notePath("日記"), notePath("舊/日記"), keep));
      expect(lines(unwrap(await server.list()).entries)).toEqual(
        [
          "folder 舊",
          "folder 舊/日記",
          `file 舊/日記/a.md ${HASH_OF_ABC}`,
          "folder 舊/日記/2026",
          `file 舊/日記/2026/b.md ${HASH_OF_EMPTY}`,
          "folder 舊/日記/空的",
          `file 日記本.md ${HASH_OF_EMPTY}`,
        ].toSorted(),
      );
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "create", entry: { kind: "folder", path: "舊" } },
        { type: "moveFolder", from: "日記", to: "舊/日記" },
      ]);
    });

    test("a folder of 1,000 files moves as one moveFolder", async () => {
      const files = Object.fromEntries(
        Array.from({ length: 1000 }, (_, index) => [`大/${index}.md`, `[[${index + 1}]]`]),
      );
      const server = await open({ files });
      const { cursor } = unwrap(await server.list());
      expect(unwrap(await server.move(notePath("大"), notePath("小"), rewrite))).toEqual({
        rewritten: [],
      });
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "moveFolder", from: "大", to: "小" },
      ]);
      expect(await textAt(server, "小/999.md")).toBe("[[1000]]");
    }, 60_000);

    test("rewrites the links a rename changes in the same step, each note logged as written for renameLinks", async () => {
      const server = await open({
        files: {
          "想法.md": "",
          "日記/一.md": "見 [[想法]] 和 [[想法#第一節|別名]]",
          "日記/二.md": "見 [說明](../想法.md) 與 `[[想法]]`",
          "日記/三.md": "沒有連到它：[[一]]",
        },
      });
      const { cursor } = unwrap(await server.list());
      const unchanged = await versionAt(server, "日記/三.md");
      const moved = unwrap(await server.move(notePath("想法.md"), notePath("靈感.md"), rewrite));
      expect(await textAt(server, "日記/一.md")).toBe("見 [[靈感]] 和 [[靈感#第一節|別名]]");
      expect(await textAt(server, "日記/二.md")).toBe("見 [說明](../靈感.md) 與 `[[想法]]`");
      expect(await versionAt(server, "日記/三.md")).toBe(unchanged);
      const changes = unwrap(await server.changesSince(cursor)).changes;
      expect(changes[0]).toEqual({ type: "moveFile", from: "想法.md", to: "靈感.md" });
      const writes = changes.slice(1);
      expect(
        writes.map((change) => change.type === "write" && [change.path, change.reason]),
      ).toEqual(
        expect.arrayContaining([
          ["日記/一.md", "renameLinks"],
          ["日記/二.md", "renameLinks"],
        ]),
      );
      expect(writes).toHaveLength(2);
      expect(moved.rewritten.toSorted((a, b) => a.path.localeCompare(b.path))).toEqual(
        await Promise.all(
          ["日記/一.md", "日記/二.md"].map(async (path) => {
            const entry = await listedAt(server, path);
            return entry?.kind === "file"
              ? { path, version: entry.version, hash: entry.hash }
              : panic(path);
          }),
        ),
      );
    });

    test("rewrites a link a move would take from the file it pointed to, though that file did not move (ADR 0009)", async () => {
      const server = await open({
        files: { "日記/想法.md": "", "工作/深/想法.md": "", "a.md": "[[想法]]" },
      });
      unwrap(await server.move(notePath("工作/深/想法.md"), notePath("想法.md"), rewrite));
      expect(await textAt(server, "a.md")).toBe("[[日記/想法]]");
    });

    test("moving a folder rewrites the links into it from outside, and the moved notes' links out of it, after them in the log", async () => {
      const server = await open({
        files: {
          "日記/a.md": "[外](../外.md) [[日記/b]]",
          "日記/b.md": "[[./a]]",
          "外.md": "[[日記/a]] [[b]]",
        },
      });
      const { cursor } = unwrap(await server.list());
      unwrap(await server.move(notePath("日記"), notePath("舊/日記"), rewrite));
      expect(await textAt(server, "舊/日記/a.md")).toBe("[外](../../外.md) [[舊/日記/b]]");
      expect(await textAt(server, "舊/日記/b.md")).toBe("[[./a]]");
      expect(await textAt(server, "外.md")).toBe("[[舊/日記/a]] [[b]]");
      const changes = unwrap(await server.changesSince(cursor)).changes;
      expect(changes.slice(0, 2)).toEqual([
        { type: "create", entry: { kind: "folder", path: "舊" } },
        { type: "moveFolder", from: "日記", to: "舊/日記" },
      ]);
      expect(
        changes
          .slice(2)
          .flatMap((change) => (change.type === "write" ? [change.path] : []))
          .toSorted(),
      ).toEqual(["外.md", "舊/日記/a.md"]);
    });

    test("moving with the links kept leaves every note as it was", async () => {
      const server = await open({ files: { "想法.md": "", "a.md": "[[想法]]" } });
      const { cursor } = unwrap(await server.list());
      unwrap(await server.move(notePath("想法.md"), notePath("靈感.md"), keep));
      expect(await textAt(server, "a.md")).toBe("[[想法]]");
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "moveFile", from: "想法.md", to: "靈感.md" },
      ]);
    });

    test("follows the links as notes are created, written, moved and deleted", async () => {
      const server = await open({ files: { "想法.md": "", "a.md": "", "gone.md": "[[想法]]" } });
      unwrap(
        await server.write(notePath("a.md"), bytes("[[想法]]"), await versionAt(server, "a.md")),
      );
      unwrap(await server.create(notePath("b.md"), bytes("![[想法]]")));
      unwrap(await server.move(notePath("b.md"), notePath("子/b.md"), keep));
      unwrap(await server.deleteFile(notePath("gone.md"), await versionAt(server, "gone.md")));
      unwrap(await server.create(notePath("gone.md"), bytes("沒有連結")));
      const moved = unwrap(await server.move(notePath("想法.md"), notePath("靈感.md"), rewrite));
      expect(moved.rewritten.map((note) => note.path).toSorted()).toEqual(["a.md", "子/b.md"]);
      expect(await textAt(server, "a.md")).toBe("[[靈感]]");
      expect(await textAt(server, "子/b.md")).toBe("![[靈感]]");
    });

    test("a note that is not UTF-8 is moved, not rewritten", async () => {
      const latin1 = new Uint8Array([0x5b, 0x5b, 0x78, 0x5d, 0x5d, 0xe9]);
      const server = await open({ files: { "x.md": "", "latin1.md": latin1 } });
      expect(unwrap(await server.move(notePath("x.md"), notePath("y.md"), rewrite))).toEqual({
        rewritten: [],
      });
      expect(unwrap(await server.read(notePath("latin1.md"))).content).toEqual(latin1);
    });
  });

  describe("history (歷史版本) and the trash (垃圾桶)", () => {
    const MINUTE = 60 * 1000;
    const DAY = 24 * 60 * MINUTE;

    beforeEach(() => {
      // From now: a server may hold tokens issued at the real time.
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const later = async (ms: number) => {
      vi.setSystemTime(Date.now() + ms);
    };

    /** The text of every version of the file at `raw`, newest first. */
    const versionTexts = async (server: ServerVault, raw: string): Promise<string[]> =>
      Promise.all(
        unwrap(await server.history(notePath(raw))).map(async (version) =>
          unwrap(decodeUtf8(unwrap(await server.readVersion(notePath(raw), version.id)).content)),
        ),
      );

    const writeText = async (server: ServerVault, raw: string, text: string) =>
      unwrap(await server.write(notePath(raw), bytes(text), await versionAt(server, raw)));

    test("a new file's history is one version, its content, saved when it was created", async () => {
      const server = await open({ files: {} });
      const created = unwrap(await server.create(notePath("a.md"), bytes("abc")));
      expect(
        unwrap(await server.history(notePath("a.md"))).map(({ savedAt, hash }) => ({
          savedAt,
          hash,
        })),
      ).toEqual([{ savedAt: Date.now(), hash: created.hash }]);
      expect(await versionTexts(server, "a.md")).toEqual(["abc"]);
    });

    test("writes from one device within ten minutes of a version's start replace it; later ones start a new one", async () => {
      const server = await open({ files: {} });
      unwrap(await server.create(notePath("a.md"), bytes("一")));
      await later(4 * MINUTE);
      await writeText(server, "a.md", "二");
      await later(5 * MINUTE);
      await writeText(server, "a.md", "三");
      expect(await versionTexts(server, "a.md")).toEqual(["三"]);
      expect(unwrap(await server.history(notePath("a.md")))[0]?.savedAt).toBe(Date.now());
      // Ten minutes after the version started, though only one after the last write.
      await later(1 * MINUTE);
      await writeText(server, "a.md", "四");
      expect(await versionTexts(server, "a.md")).toEqual(["四", "三"]);
    });

    test("a write from another device starts a new version at once", async () => {
      const server = await open({ files: {} });
      const other = await hooks.anotherDevice(server);
      unwrap(await server.create(notePath("a.md"), bytes("一")));
      await writeText(other, "a.md", "二");
      await writeText(other, "a.md", "三");
      await writeText(server, "a.md", "四");
      expect(await versionTexts(server, "a.md")).toEqual(["四", "三", "一"]);
    });

    test("each version says who made it, as the activity log does: two devices and a key told apart", async () => {
      const server = await open({ files: { "a.md": "零" } });
      const other = await hooks.anotherDevice(server);
      const key = await hooks.integrationKey(server, "排程");
      await writeText(server, "a.md", "一");
      await later(1 * MINUTE);
      await writeText(other, "a.md", "二");
      await later(1 * MINUTE);
      await writeText(key, "a.md", "三");
      await later(1 * MINUTE);
      await writeText(server, "a.md", "四");

      const actors = unwrap(await server.history(notePath("a.md"))).map(({ actor }) => actor);

      const { opened, another } = hooks.deviceNames;
      expect(actors.map((actor) => actor && `${actor.kind} ${actor.name ?? "?"}`)).toEqual([
        `device ${opened}`,
        "integrationKey 排程",
        `device ${another}`,
        `device ${opened}`,
        // Nobody is known to have made what the vault held before.
        undefined,
      ]);
      const ids = actors.map((actor) => actor?.id);
      expect(ids[0]).toBe(ids[3]);
      expect(new Set(ids).size).toBe(4);
      const logged = unwrap(await server.activity()).entries.map(({ actor }) => actor);
      // The two saves of one device are one entry there.
      expect(logged).toEqual(actors.slice(0, 3));
    });

    test("an integration key cannot read a history", async () => {
      const server = await open({ files: {} });
      unwrap(await server.create(notePath("a.md"), bytes("一")));
      const key = await hooks.integrationKey(server, "排程");

      expect(failure(await key.history(notePath("a.md")))).toEqual(new Forbidden());
    });

    test("a file keeps its history when it moves, and a note whose links a move rewrote has the rewrite in its history", async () => {
      const server = await open({ files: {} });
      const other = await hooks.anotherDevice(server);
      unwrap(await server.create(notePath("想法.md"), bytes("一")));
      unwrap(await server.create(notePath("a.md"), bytes("[[想法]]")));
      await later(11 * MINUTE);
      await writeText(server, "想法.md", "二");
      unwrap(await other.move(notePath("想法.md"), notePath("舊/靈感.md"), { links: "rewrite" }));
      expect(await versionTexts(server, "舊/靈感.md")).toEqual(["二", "一"]);
      expect(await versionTexts(server, "a.md")).toEqual(["[[靈感]]", "[[想法]]"]);
      expect(failure(await server.history(notePath("想法.md")))).toEqual(
        expect.objectContaining({ _tag: "FileNotFound", path: "想法.md" }),
      );
    });

    test("a file that left the trash leaves no history to what is put at its path next", async () => {
      const server = await open({ files: {} });
      const moved = notePath("c.md");
      for (const path of ["a.md", "b.md"]) {
        unwrap(await server.create(notePath(path), bytes("秘密")));
        unwrap(await server.deleteFile(notePath(path), await versionAt(server, path)));
      }
      unwrap(await server.create(moved, bytes("搬來的")));
      await later(31 * DAY);

      unwrap(await server.create(notePath("a.md"), bytes("新的")));
      unwrap(await server.move(moved, notePath("b.md"), { links: "keep" }));

      expect(await versionTexts(server, "a.md")).toEqual(["新的"]);
      expect(await versionTexts(server, "b.md")).toEqual(["搬來的"]);
    });

    test("a file deleted and put back at its path keeps the history there", async () => {
      const server = await open({ files: {} });
      unwrap(await server.create(notePath("a.md"), bytes("一")));
      unwrap(await server.deleteFile(notePath("a.md"), await versionAt(server, "a.md")));
      unwrap(await server.create(notePath("a.md"), bytes("二")));
      await later(31 * DAY);
      await writeText(server, "a.md", "三");
      expect(await versionTexts(server, "a.md")).toEqual(["三", "二", "一"]);
    });

    test("a file in the trash keeps its history when a folder made at its path moves", async () => {
      const server = await open({ files: {} });
      unwrap(await server.create(notePath("a.md"), bytes("一")));
      unwrap(await server.deleteFile(notePath("a.md"), await versionAt(server, "a.md")));
      unwrap(await server.createFolder(notePath("a.md")));
      unwrap(await server.move(notePath("a.md"), notePath("b.md"), { links: "keep" }));
      await later(DAY);

      const [trashed] = unwrap(await server.trash());
      unwrap(await server.restoreTrashed(trashed?.id ?? panic("nothing in the trash")));

      expect(await versionTexts(server, "a.md")).toEqual(["一", "一"]);
    });

    test("a file in the trash keeps its history where it was when the folder it was in moves", async () => {
      const server = await open({ files: { "旅行/b.md": "留著" } });
      unwrap(await server.create(notePath("旅行/a.md"), bytes("一")));
      await later(11 * MINUTE);
      await writeText(server, "旅行/a.md", "二");
      const version = await versionAt(server, "旅行/a.md");
      unwrap(await server.deleteFile(notePath("旅行/a.md"), version));
      unwrap(await server.move(notePath("旅行"), notePath("日本"), { links: "keep" }));

      const [trashed] = unwrap(await server.trash());
      unwrap(await server.restoreTrashed(trashed?.id ?? panic("nothing in the trash")));

      expect(await versionTexts(server, "旅行/a.md")).toEqual(["二", "二", "一"]);
      expect(await versionTexts(server, "日本/b.md")).toEqual(["留著"]);
    });

    test("an attachment's version restored once the file is a note is kept no longer than an attachment's", async () => {
      const server = await open({ files: {} });
      unwrap(await server.create(notePath("a.txt"), bytes("一")));
      await later(11 * MINUTE);
      await writeText(server, "a.txt", "二");
      unwrap(await server.move(notePath("a.txt"), notePath("a.md"), { links: "keep" }));
      const [, first] = unwrap(await server.history(notePath("a.md")));
      unwrap(
        await server.restoreVersion(
          notePath("a.md"),
          first?.id ?? panic("no older version"),
          await versionAt(server, "a.md"),
        ),
      );
      await later(11 * MINUTE);
      await writeText(server, "a.md", "三");
      await later(31 * DAY);
      await writeText(server, "a.md", "四");
      expect(await versionTexts(server, "a.md")).toEqual(["四", "三"]);
    });

    test("an attachment's earlier version reads back byte for byte", async () => {
      const server = await open({ files: {} });
      const first = new Uint8Array([1, 2, 3, 0xff]);
      unwrap(await server.create(notePath("附件/a.png"), first));
      await later(11 * MINUTE);
      const version = await versionAt(server, "附件/a.png");
      unwrap(await server.write(notePath("附件/a.png"), new Uint8Array([4, 5]), version));

      const [, earlier] = unwrap(await server.history(notePath("附件/a.png")));
      const read = unwrap(await server.readVersion(notePath("附件/a.png"), earlier?.id ?? ""));

      expect(read.content).toEqual(first);
      expect(read.hash).toBe(earlier?.hash);
    });

    test("history and reading a version fail with FileNotFound when there is no such file or version", async () => {
      const server = await open({ files: { "a.md": "" } });
      expect(failure(await server.history(notePath("missing.md")))).toEqual(
        expect.objectContaining({ _tag: "FileNotFound", path: "missing.md" }),
      );
      expect(failure(await server.readVersion(notePath("a.md"), "no-such-version"))).toEqual(
        expect.objectContaining({ _tag: "FileNotFound", path: "a.md" }),
      );
    });

    test("restoring a version writes its content back as an edit, in a new version of its own", async () => {
      const server = await open({ files: {} });
      unwrap(await server.create(notePath("a.md"), bytes("好的")));
      await later(11 * MINUTE);
      await writeText(server, "a.md", "改壞的");
      const { cursor } = unwrap(await server.list());
      const [, good] = unwrap(await server.history(notePath("a.md")));
      const written = unwrap(
        await server.restoreVersion(
          notePath("a.md"),
          good?.id ?? panic("no older version"),
          await versionAt(server, "a.md"),
        ),
      );
      expect(await textAt(server, "a.md")).toBe("好的");
      expect(await versionAt(server, "a.md")).toBe(written.version);
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "write", path: "a.md", ...written, reason: "edit" },
      ]);
      // Within ten minutes, yet the version restored over stays.
      expect(await versionTexts(server, "a.md")).toEqual(["好的", "改壞的", "好的"]);
    });

    /** A tasks file with 買票, done, and a deleted task. */
    const TASKS_NOW = JSON.stringify({
      version: 1,
      tasks: [
        { id: "t-a1", set: { title: "買票", status: "done", day: null } },
        { id: "t-b2", set: { title: "訂房", status: "open", day: null, deleted: true } },
      ].map(({ id, set }) => ({
        id,
        ...set,
        changes: [{ id: `c-${id}`, at: "2026-12-20T01:00:00.000Z", set }],
      })),
    });
    const OLD = "\uFEFF- [ ] 舊的 ^t-a1\r\n- [x] 房 ^t-b2\n- [ ] 沒有 ^t-c3\n";

    test.each([
      [
        "say what their tasks do now, but those of no task or a deleted one",
        TASKS_NOW,
        OLD.replace("- [ ] 舊的", "- [x] 買票"),
      ],
      ["are as they were when the tasks cannot be read", "不是 JSON", OLD],
      ["are as they were when there are no tasks", undefined, OLD],
    ])("a note's version restored: its task lines %s", async (_, tasks, restored) => {
      const files = tasks === undefined ? {} : { [taskStorePath]: tasks };
      const server = await open({ files });
      unwrap(await server.create(notePath("a.md"), bytes(OLD)));
      await later(11 * MINUTE);
      await writeText(server, "a.md", "別的");
      const [, old] = unwrap(await server.history(notePath("a.md")));
      const written = unwrap(
        await server.restoreVersion(
          notePath("a.md"),
          old?.id ?? panic("no older version"),
          await versionAt(server, "a.md"),
        ),
      );
      const read = unwrap(await server.read(notePath("a.md")));
      expect(read.content).toEqual(bytes(restored));
      expect(read.hash).toBe(written.hash);
      expect(written.hash).toBe(sha256Hex(bytes(restored)));
    });

    test("restoring a version over a file no longer at the version expected fails with VersionConflict, and writes nothing", async () => {
      const server = await open({ files: { "a.md": "一" } });
      const stale = await versionAt(server, "a.md");
      const [first] = unwrap(await server.history(notePath("a.md")));
      const current = unwrap(await server.write(notePath("a.md"), bytes("二"), stale)).version;
      expect(
        failure(await server.restoreVersion(notePath("a.md"), first?.id ?? panic("none"), stale)),
      ).toEqual(expect.objectContaining({ _tag: "VersionConflict", path: "a.md", current }));
      expect(await textAt(server, "a.md")).toBe("二");
    });

    test("a deleted file goes to the trash, and comes back where it was, with its folders, logged as created", async () => {
      const server = await open({ files: { "日記/a.md": "abc", "b.md": "" } });
      unwrap(await server.deleteFile(notePath("日記/a.md"), await versionAt(server, "日記/a.md")));
      unwrap(await server.deleteFolder(notePath("日記")));
      const deletedAt = Date.now();
      await later(1 * MINUTE);
      unwrap(await server.deleteFile(notePath("b.md"), await versionAt(server, "b.md")));
      const trashed = unwrap(await server.trash());
      expect(trashed.map((file) => [file.path, file.deletedAt, file.hash])).toEqual([
        ["b.md", Date.now(), HASH_OF_EMPTY],
        ["日記/a.md", deletedAt, HASH_OF_ABC],
      ]);
      const { cursor } = unwrap(await server.list());
      const restored = unwrap(await server.restoreTrashed(trashed[1]?.id ?? panic("none")));
      expect(restored).toEqual(expect.objectContaining({ path: "日記/a.md", hash: HASH_OF_ABC }));
      expect(await textAt(server, "日記/a.md")).toBe("abc");
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "create", entry: { kind: "folder", path: "日記" } },
        {
          type: "create",
          entry: { kind: "file", ...restored },
        },
      ]);
      expect(unwrap(await server.trash()).map((file) => file.path)).toEqual(["b.md"]);
      expect(await versionTexts(server, "日記/a.md")).toContain("abc");
    });

    test("an attachment comes back from the trash byte for byte", async () => {
      const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff]);
      const server = await open({ files: { "a.png": image } });
      unwrap(await server.deleteFile(notePath("a.png"), await versionAt(server, "a.png")));
      const [trashed] = unwrap(await server.trash());
      unwrap(await server.restoreTrashed(trashed?.id ?? panic("none")));
      expect(unwrap(await server.read(notePath("a.png"))).content).toEqual(image);
    });

    test("putting a file back where something now stands fails with AlreadyExists, and it stays in the trash", async () => {
      const server = await open({ files: { "a.md": "舊的" } });
      unwrap(await server.deleteFile(notePath("a.md"), await versionAt(server, "a.md")));
      unwrap(await server.create(notePath("a.md"), bytes("新的")));
      const [trashed] = unwrap(await server.trash());
      expect(failure(await server.restoreTrashed(trashed?.id ?? panic("none")))).toEqual(
        expect.objectContaining({ _tag: "AlreadyExists", path: "a.md" }),
      );
      expect(unwrap(await server.trash())).toHaveLength(1);
      expect(await textAt(server, "a.md")).toBe("新的");
    });

    test("the trash tells each note's opening words, but nothing of other files", async () => {
      const server = await open({
        files: {
          "未命名.md": "---\ntags: [a]\n---\n\n# 未命名\n\n**買** [[牛奶]]和蛋\n第二行",
          "工作/未命名.md": "\n\n",
          "圖.md": "![](https://example.com/a.png)",
          "白板.canvas": "{}",
          "a.png": new Uint8Array([0x89, 0x50]),
        },
      });
      for (const raw of ["未命名.md", "工作/未命名.md", "圖.md", "白板.canvas", "a.png"]) {
        unwrap(await server.deleteFile(notePath(raw), await versionAt(server, raw)));
      }

      expect(unwrap(await server.trash()).some((file) => "opening" in file)).toBe(false);
      const trashed = unwrap(await server.trash({ openings: true }));

      expect(Object.fromEntries(trashed.map(({ path, opening }) => [path, opening]))).toEqual({
        "未命名.md": "買 牛奶和蛋",
        "工作/未命名.md": "",
        // Not blank, though there is no word in it to show.
        "圖.md": undefined,
        "白板.canvas": undefined,
        "a.png": undefined,
      });
    });

    test("a deleted file is read by its ID, and stays in the trash", async () => {
      const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff]);
      const server = await open({ files: { "a.md": "abc", "a.png": image } });
      for (const raw of ["a.md", "a.png"]) {
        unwrap(await server.deleteFile(notePath(raw), await versionAt(server, raw)));
      }
      // Another stands where it was: the one read is the one deleted.
      unwrap(await server.create(notePath("a.md"), bytes("新的")));
      const [png, note] = unwrap(await server.trash());

      expect(unwrap(await server.readTrashed(note?.id ?? panic("none")))).toEqual({
        content: bytes("abc"),
        hash: HASH_OF_ABC,
      });
      expect(unwrap(await server.readTrashed(png?.id ?? panic("none"))).content).toEqual(image);
      expect(unwrap(await server.trash())).toHaveLength(2);
    });

    test("reading what is not in the trash fails with NotInTrash", async () => {
      const server = await open({ files: { "a.md": "" } });
      unwrap(await server.deleteFile(notePath("a.md"), await versionAt(server, "a.md")));
      const [trashed] = unwrap(await server.trash());
      const id = trashed?.id ?? panic("none");
      unwrap(await server.restoreTrashed(id));
      for (const gone of ["no-such-file", id]) {
        expect(failure(await server.readTrashed(gone))).toEqual(
          expect.objectContaining({ _tag: "NotInTrash", id: gone }),
        );
      }
    });

    test("a deleted file is not read through an integration key: it is Forbidden", async () => {
      const server = await open({ files: { "a.md": "abc" } });
      unwrap(await server.deleteFile(notePath("a.md"), await versionAt(server, "a.md")));
      const [trashed] = unwrap(await server.trash());
      const key = await hooks.integrationKey(server, "排程");
      expect(failure(await key.readTrashed(trashed?.id ?? panic("none")))).toEqual(new Forbidden());
    });

    test("asked to rename, a file comes back under the first free number, and both are kept", async () => {
      const server = await open({
        files: { "生活/清單.md": "舊的", "生活/清單 2.md": "" },
        folders: ["生活/清單 3.md"],
      });
      const raw = "生活/清單.md";
      unwrap(await server.deleteFile(notePath(raw), await versionAt(server, raw)));
      unwrap(await server.create(notePath(raw), bytes("新的")));
      const [trashed] = unwrap(await server.trash());
      const { cursor } = unwrap(await server.list());

      const restored = unwrap(
        await server.restoreTrashed(trashed?.id ?? panic("none"), { rename: true }),
      );

      expect(restored.path).toBe("生活/清單 4.md");
      expect(await textAt(server, "生活/清單 4.md")).toBe("舊的");
      expect(await textAt(server, raw)).toBe("新的");
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([
        { type: "create", entry: { kind: "file", ...restored } },
      ]);
      expect(unwrap(await server.trash())).toEqual([]);
    });

    test("asked to rename, a file whose name is free keeps it", async () => {
      const server = await open({ files: { "日記/a.md": "abc" } });
      unwrap(await server.deleteFile(notePath("日記/a.md"), await versionAt(server, "日記/a.md")));
      unwrap(await server.deleteFolder(notePath("日記")));
      const [trashed] = unwrap(await server.trash());
      const id = trashed?.id ?? panic("none");
      expect(unwrap(await server.restoreTrashed(id, { rename: true })).path).toBe("日記/a.md");
    });

    test.each([{}, { rename: true }] as const)(
      "a file whose folder's place a file took stays in the trash (%o)",
      async (how) => {
        const server = await open({ files: { "日記/a.md": "abc" } });
        const raw = "日記/a.md";
        unwrap(await server.deleteFile(notePath(raw), await versionAt(server, raw)));
        unwrap(await server.deleteFolder(notePath("日記")));
        unwrap(await server.create(notePath("日記"), bytes("不是目錄")));
        const [trashed] = unwrap(await server.trash());
        expect(failure(await server.restoreTrashed(trashed?.id ?? panic("none"), how))).toEqual(
          expect.objectContaining({ _tag: "FileNotFound", path: raw }),
        );
        expect(unwrap(await server.trash())).toHaveLength(1);
      },
    );

    test("putting back what is not in the trash fails with NotInTrash", async () => {
      const server = await open({ files: {} });
      expect(failure(await server.restoreTrashed("no-such-file"))).toEqual(
        expect.objectContaining({ _tag: "NotInTrash", id: "no-such-file" }),
      );
    });

    test("the trash keeps a deleted file for 30 days", async () => {
      const server = await open({ files: { "a.md": "" } });
      unwrap(await server.deleteFile(notePath("a.md"), await versionAt(server, "a.md")));
      const [trashed] = unwrap(await server.trash());
      await later(29 * DAY);
      expect(unwrap(await server.trash())).toHaveLength(1);
      await later(1 * DAY + MINUTE);
      expect(unwrap(await server.trash())).toEqual([]);
      expect(failure(await server.restoreTrashed(trashed?.id ?? panic("none")))).toEqual(
        expect.objectContaining({ _tag: "NotInTrash" }),
      );
    });

    test("a note renamed to something else keeps the versions it had for good, and is found no more", async () => {
      const server = await open({ files: { "a.md": "帶雨傘" } });
      await later(11 * MINUTE);
      await writeText(server, "a.md", "帶雨傘和外套");
      unwrap(await server.move(notePath("a.md"), notePath("a.txt"), { links: "keep" }));
      expect(unwrap(await server.search("帶雨傘"))).toEqual([]);
      await later(31 * DAY);
      expect(await versionTexts(server, "a.txt")).toEqual(["帶雨傘和外套", "帶雨傘"]);
    });

    test("a note's versions are kept for good, an attachment's older ones for 30 days", async () => {
      const server = await open({ files: { "a.md": "一", "a.png": new Uint8Array([1]) } });
      await later(11 * MINUTE);
      await writeText(server, "a.md", "二");
      const png = await versionAt(server, "a.png");
      const written = unwrap(await server.write(notePath("a.png"), new Uint8Array([2]), png));
      await later(29 * DAY);
      expect(unwrap(await server.history(notePath("a.png")))).toHaveLength(2);
      await later(1 * DAY + MINUTE);
      expect(unwrap(await server.history(notePath("a.png"))).map(({ hash }) => hash)).toEqual([
        written.hash,
      ]);
      expect(await versionTexts(server, "a.md")).toEqual(["二", "一"]);
    });
  });

  describe("the task store (任務庫)", () => {
    const HOUR = 60 * 60 * 1000;
    const DAY = 24 * HOUR;
    const { limits } = hooks;
    const store = taskStorePath;
    const keep = { links: "keep" } as const;

    beforeEach(() => {
      // From now: a server may hold tokens issued at the real time.
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const later = (ms: number) => {
      vi.setSystemTime(Date.now() + ms);
    };

    const write = async (server: ServerVault, raw: string, content: string | Uint8Array) =>
      unwrap(
        await server.write(
          notePath(raw),
          typeof content === "string" ? bytes(content) : content.slice(),
          await versionAt(server, raw),
        ),
      );

    /** The bytes of every version of the file at `raw`, newest first. */
    const versions = async (server: ServerVault, raw: string) =>
      Promise.all(
        unwrap(await server.history(notePath(raw))).map(
          async ({ id }) => unwrap(await server.readVersion(notePath(raw), id)).content,
        ),
      );

    const foundIn = async (server: ServerVault, query: string) =>
      unwrap(await server.search(query)).map((hit) => hit.path);

    test.each([
      ["text", bytes('{"version":1,\r\n"tasks":["訂旅館 🏨"]}  \n\n')],
      ["text with a byte order mark", new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d])],
      ["text with a NUL inside", bytes("訂\u0000旅館")],
      ["nothing", new Uint8Array()],
      ["bytes that are not UTF-8", new Uint8Array([0x7b, 0xe9, 0xff, 0x00, 0x7d])],
    ])("%s reads back byte for byte, created and written over", async (_, content) => {
      const created = await open({ files: {} });
      const { hash } = unwrap(await created.create(store, content.slice()));
      expect(unwrap(await created.read(store))).toEqual(expect.objectContaining({ content, hash }));

      const written = await open({ files: { [taskStorePath]: "{}" } });
      await write(written, taskStorePath, content);
      expect(unwrap(await written.read(store))).toEqual(expect.objectContaining({ content, hash }));
      expect(await versions(written, taskStorePath)).toEqual([content]);
    });

    test("is written only at the version it holds", async () => {
      const server = await open({ files: { [taskStorePath]: "一" } });
      const old = await versionAt(server, taskStorePath);
      const { version } = await write(server, taskStorePath, "二");

      expect(failure(await server.write(store, bytes("三"), old))).toEqual(
        expect.objectContaining({ _tag: "VersionConflict", current: version }),
      );
      expect(failure(await server.create(store, bytes("三")))).toEqual(
        expect.objectContaining({ _tag: "AlreadyExists" }),
      );
      expect(await textAt(server, taskStorePath)).toBe("二");
    });

    test("is not a note: no search finds it, and a batch read leaves it out", async () => {
      const server = await open({ files: { [taskStorePath]: "訂京都的旅館", "a.md": "" } });
      expect(await foundIn(server, "京都的旅館")).toEqual([]);
      expect(await foundIn(server, "旅館")).toEqual([]);

      await write(server, taskStorePath, "改訂大阪的旅館");
      expect(await foundIn(server, "大阪的旅館")).toEqual([]);
      expect(await foundIn(server, "旅館")).toEqual([]);
      expect(
        unwrap(await server.readMany([store, notePath("a.md")])).map(({ path }) => path),
      ).toEqual(["a.md"]);
    });

    test("that cannot be read is left alone, and said to be, when a file it seems to link to moves", async () => {
      const server = await open({ files: { [taskStorePath]: "看 [[行李]]", "行李.md": "" } });
      const moved = await server.move(notePath("行李.md"), notePath("清單.md"), {
        links: "rewrite",
      });
      expect(unwrap(moved)).toEqual({
        rewritten: [],
        descriptions: { rewritten: 0, left: true },
      });
      expect(await textAt(server, taskStorePath)).toBe("看 [[行李]]");
    });

    test("has at most one history version a day, whichever device writes", async () => {
      const server = await open({ files: {} });
      const other = await hooks.anotherDevice(server);
      unwrap(await server.create(store, bytes("一")));
      later(HOUR);
      await write(other, taskStorePath, "二");
      later(22 * HOUR);
      await write(server, taskStorePath, "三");
      expect(await versions(server, taskStorePath)).toEqual([bytes("三")]);
      expect(unwrap(await server.history(store))[0]?.savedAt).toBe(Date.now());
      // A day after the version started.
      later(HOUR);
      await write(other, taskStorePath, "四");
      await write(server, taskStorePath, "五");
      expect(await versions(server, taskStorePath)).toEqual([bytes("五"), bytes("三")]);
    });

    test("keeps its older versions for 30 days", async () => {
      const server = await open({ files: { [taskStorePath]: "一" } });
      later(DAY);
      await write(server, taskStorePath, "二");
      later(29 * DAY - HOUR);
      expect(await versions(server, taskStorePath)).toEqual([bytes("二"), bytes("一")]);
      later(2 * HOUR);
      expect(await versions(server, taskStorePath)).toEqual([bytes("二")]);
    });

    test("restoring a version of it keeps the one restored over", async () => {
      const server = await open({ files: { [taskStorePath]: "好的" } });
      later(DAY);
      await write(server, taskStorePath, "改壞的");
      const [, good] = unwrap(await server.history(store));
      unwrap(
        await server.restoreVersion(
          store,
          good?.id ?? panic("no older version"),
          await versionAt(server, taskStorePath),
        ),
      );
      expect(await versions(server, taskStorePath)).toEqual(["好的", "改壞的", "好的"].map(bytes));
    });

    test("other files named the same, or beside it, keep an attachment's history", async () => {
      const others = ["tasks.json", ".kushi/other.json"];
      const server = await open({ files: Object.fromEntries(others.map((raw) => [raw, "一"])) });
      later(11 * 60 * 1000);
      for (const raw of others) {
        await write(server, raw, "二");
        expect(await versions(server, raw)).toEqual([bytes("二"), bytes("一")]);
      }
    });

    test("over a note's limit it is taken as an attachment is, and is written small again", async () => {
      const big = bytes("a".repeat(limits.note + 1));
      const right = bytes("b".repeat(limits.note));
      const server = await open({ files: {} });
      unwrap(await server.create(store, big.slice()));
      expect(unwrap(await server.read(store)).content).toEqual(big);

      later(DAY);
      await write(server, taskStorePath, right);
      expect(unwrap(await server.read(store)).content).toEqual(right);
      later(DAY);
      await write(server, taskStorePath, big);
      // The same day, so in the version the large content started.
      await write(server, taskStorePath, "小");
      expect(await textAt(server, taskStorePath)).toBe("小");
      expect(await versions(server, taskStorePath)).toEqual([bytes("小"), right, big]);

      const over = new Uint8Array(limits.attachment + 1);
      expect(
        failure(await server.write(store, over, await versionAt(server, taskStorePath))),
      ).toEqual(new TooLarge(store, limits.attachment));
    });

    test.each([
      ["small", "訂旅館"],
      ["over a note's limit", "訂".repeat(Math.ceil(limits.note / 3) + 1)],
    ])("deleted while %s, it comes back from the trash the same", async (_, text) => {
      const server = await open({ files: { [taskStorePath]: text } });
      unwrap(await server.deleteFile(store, await versionAt(server, taskStorePath)));
      const [trashed] = unwrap(await server.trash());
      unwrap(await server.restoreTrashed(trashed?.id ?? panic("not in the trash")));
      expect(await textAt(server, taskStorePath)).toBe(text);
      expect(await foundIn(server, "訂旅館")).toEqual([]);
    });

    test("moved away it is an attachment like any other, with its history, and back again", async () => {
      const server = await open({ files: { [taskStorePath]: "訂京都的旅館" } });
      const aside = notePath("舊/tasks.json");
      unwrap(await server.move(notePath(".kushi"), notePath("舊"), keep));
      expect(await textAt(server, aside)).toBe("訂京都的旅館");
      expect(await foundIn(server, "京都的旅館")).toEqual([]);
      expect(await foundIn(server, "旅館")).toEqual([]);

      later(HOUR);
      await write(server, aside, "訂大阪的旅館");
      expect(await versions(server, aside)).toEqual(["訂大阪的旅館", "訂京都的旅館"].map(bytes));
      unwrap(await server.move(aside, store, keep));
      expect(await textAt(server, taskStorePath)).toBe("訂大阪的旅館");
      await write(server, taskStorePath, "訂好了");
      expect(await versions(server, taskStorePath)).toEqual(["訂好了", "訂京都的旅館"].map(bytes));
    });

    test("a day's version is of the device that wrote it last, which goes on writing it once the file is moved away", async () => {
      const server = await open({ files: {} });
      const other = await hooks.anotherDevice(server);
      unwrap(await server.create(store, bytes("一")));
      await write(other, taskStorePath, "二");
      const aside = notePath("舊.json");
      unwrap(await server.move(store, aside, keep));

      await write(other, aside, "三");
      expect(await versions(server, aside)).toEqual([bytes("三")]);
      await write(server, aside, "四");
      expect(await versions(server, aside)).toEqual([bytes("四"), bytes("三")]);
    });

    test("a file moved to its place is written over without touching the last version of the one deleted there", async () => {
      const server = await open({ files: { "匯入.json": "匯入的" } });
      unwrap(await server.create(store, bytes("刪掉的")));
      unwrap(await server.deleteFile(store, await versionAt(server, taskStorePath)));
      unwrap(await server.move(notePath("匯入.json"), store, keep));

      await write(server, taskStorePath, "改過的");
      await write(server, taskStorePath, "又改過的");

      expect(await versions(server, taskStorePath)).toEqual(
        ["又改過的", "刪掉的", "匯入的"].map(bytes),
      );
    });

    test("an attachment moved to its place reads the same, and is written over", async () => {
      const server = await open({
        files: { "匯出.json": "一", "bytes.json": new Uint8Array([0xff]) },
      });
      unwrap(await server.move(notePath("匯出.json"), store, keep));
      expect(await textAt(server, taskStorePath)).toBe("一");
      await write(server, taskStorePath, "二");
      expect(await textAt(server, taskStorePath)).toBe("二");

      unwrap(await server.deleteFile(store, await versionAt(server, taskStorePath)));
      unwrap(await server.move(notePath("bytes.json"), store, keep));
      expect(unwrap(await server.read(store)).content).toEqual(new Uint8Array([0xff]));
    });

    test("renamed to a note it is found and its links are followed, and no longer once it is the task store again", async () => {
      const server = await open({ files: { [taskStorePath]: "帶雨傘 [[行李]]", "行李.md": "" } });
      const note = notePath("想法.md");
      unwrap(await server.move(store, note, keep));
      expect(await foundIn(server, "帶雨傘")).toEqual([note]);
      expect(await foundIn(server, "雨傘")).toEqual([note]);
      unwrap(await server.move(notePath("行李.md"), notePath("清單.md"), { links: "rewrite" }));
      expect(await textAt(server, note)).toBe("帶雨傘 [[清單]]");

      unwrap(await server.move(note, store, keep));
      expect(await foundIn(server, "帶雨傘")).toEqual([]);
      expect(await foundIn(server, "雨傘")).toEqual([]);
      unwrap(await server.move(notePath("清單.md"), notePath("行李.md"), { links: "rewrite" }));
      expect(await textAt(server, taskStorePath)).toBe("帶雨傘 [[清單]]");
    });
  });

  describe("canvases (白板)", () => {
    const MINUTE = 60 * 1000;
    const DAY = 24 * 60 * MINUTE;
    const { limits } = hooks;
    const canvas = notePath("點子.canvas");
    const keep = { links: "keep" } as const;
    const rewrite = { links: "rewrite" } as const;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const later = (ms: number) => {
      vi.setSystemTime(Date.now() + ms);
    };

    const write = async (server: ServerVault, raw: string, content: string | Uint8Array) =>
      unwrap(
        await server.write(
          notePath(raw),
          typeof content === "string" ? bytes(content) : content.slice(),
          await versionAt(server, raw),
        ),
      );

    /** The bytes of every version of the file at `raw`, newest first. */
    const versions = async (server: ServerVault, raw: string) =>
      Promise.all(
        unwrap(await server.history(notePath(raw))).map(
          async ({ id }) => unwrap(await server.readVersion(notePath(raw), id)).content,
        ),
      );

    const foundIn = async (server: ServerVault, query: string) =>
      unwrap(await server.search(query)).map((hit) => hit.path);

    /** A canvas with a card for each of `files`, and text of `padding` characters. */
    const showing = (files: readonly string[], padding = 0): string =>
      JSON.stringify(
        {
          nodes: [
            ...files.map((file, at) => ({
              id: `n${at}`,
              type: "file",
              file,
              x: at * 500,
              y: 0,
              width: 400,
              height: 400,
            })),
            { id: "t", type: "text", text: "字".repeat(padding), x: 0, y: 0, width: 1, height: 1 },
          ],
          edges: [],
        },
        null,
        "\t",
      );
    /** One over a note's limit: 3 bytes a character. */
    const BIG = Math.ceil(limits.note / 3);
    const cut = new Uint8Array([...bytes('{"nodes":[{"file":"想法.md"'), 0xe9, 0xff]);

    test.each([
      ["text", bytes(`${showing(["想法.md"])}\r\n \n`)],
      ["text with a byte order mark", new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d])],
      ["text that is no canvas", bytes("訂\u0000旅館")],
      ["nothing", new Uint8Array()],
      ["bytes that are not UTF-8", cut],
      ["more than a note holds", bytes(showing([], BIG))],
    ])("%s reads back byte for byte, created and written over", async (_, content) => {
      const created = await open({ files: {} });
      const { hash } = unwrap(await created.create(canvas, content.slice()));
      expect(unwrap(await created.read(canvas))).toEqual(
        expect.objectContaining({ content, hash }),
      );

      const written = await open({ files: { [canvas]: "{}" } });
      await write(written, canvas, content);
      expect(unwrap(await written.read(canvas))).toEqual(
        expect.objectContaining({ content, hash }),
      );
      expect((await versions(written, canvas))[0]).toEqual(content);
    });

    test("over a note's limit one is taken, up to an attachment's", async () => {
      const server = await open({ files: { [canvas]: "{}" } });
      const over = new Uint8Array(limits.attachment + 1);
      expect(failure(await server.write(canvas, over, await versionAt(server, canvas)))).toEqual(
        new TooLarge(canvas, limits.attachment),
      );
      await write(server, canvas, showing([], BIG));
      await write(server, canvas, "{}");
      expect(await textAt(server, canvas)).toBe("{}");
    });

    test("is not a note: no search finds it, and a batch read leaves it out", async () => {
      const server = await open({ files: { [canvas]: "訂京都的旅館", "a.md": "" } });
      await write(server, canvas, "改訂大阪的旅館");
      expect(await foundIn(server, "大阪的旅館")).toEqual([]);
      expect(await foundIn(server, "旅館")).toEqual([]);
      expect(
        unwrap(await server.readMany([canvas, notePath("a.md")])).map(({ path }) => path),
      ).toEqual(["a.md"]);
    });

    test("saved again and again, it keeps a version for an hour of each device, those of 30 days", async () => {
      const server = await open({ files: {} });
      const other = await hooks.anotherDevice(server);
      unwrap(await server.create(canvas, bytes("1")));
      later(49 * MINUTE);
      await write(server, canvas, "2");
      later(11 * MINUTE);
      await write(server, canvas, "3");
      await write(other, canvas, "4");
      expect(await versions(server, canvas)).toEqual(["4", "3", "2"].map(bytes));

      later(30 * DAY);
      expect(await versions(server, canvas)).toEqual(["4", "3"].map(bytes));
      later(MINUTE);
      expect(await versions(server, canvas)).toEqual([bytes("4")]);
    });

    test("a note renamed to one keeps the versions it had as a note, however old", async () => {
      const server = await open({ files: { "想法.md": "一" } });
      later(DAY);
      await write(server, "想法.md", "二");
      unwrap(await server.move(notePath("想法.md"), canvas, keep));
      await write(server, canvas, "三");
      expect(await versions(server, canvas)).toEqual(["三", "二", "一"].map(bytes));

      later(31 * DAY);
      await write(server, canvas, "四");
      expect(await versions(server, canvas)).toEqual(["四", "二", "一"].map(bytes));
    });

    test("one renamed to a note keeps the versions it has then", async () => {
      const server = await open({ files: { [canvas]: "一" } });
      later(DAY);
      await write(server, canvas, "二");
      unwrap(await server.move(canvas, notePath("想法.md"), keep));
      later(31 * DAY);
      await write(server, "想法.md", "三");
      expect(await versions(server, "想法.md")).toEqual(["三", "二", "一"].map(bytes));
    });

    test("an older version is put back, and what it went over kept", async () => {
      const server = await open({ files: { [canvas]: showing(["想法.md"]) } });
      later(DAY);
      await write(server, canvas, "{}");
      const [, good] = unwrap(await server.history(canvas));
      const id = good?.id ?? panic("no older version");
      unwrap(await server.restoreVersion(canvas, id, await versionAt(server, canvas)));
      expect(await textAt(server, canvas)).toBe(showing(["想法.md"]));
      expect(await versions(server, canvas)).toHaveLength(3);
    });

    test.each([
      ["small", showing(["想法.md"])],
      ["over a note's limit", showing(["想法.md"], BIG)],
    ])("deleted while %s, it comes back from the trash the same", async (_, text) => {
      const server = await open({ files: { [canvas]: text } });
      unwrap(await server.deleteFile(canvas, await versionAt(server, canvas)));
      const [trashed] = unwrap(await server.trash());
      unwrap(await server.restoreTrashed(trashed?.id ?? panic("not in the trash")));
      expect(await textAt(server, canvas)).toBe(text);
    });

    test("renamed to a note it is found, and no longer once it is a canvas again", async () => {
      const server = await open({ files: { [canvas]: "帶雨傘 [[行李]]", "行李.md": "" } });
      const note = notePath("想法.md");
      unwrap(await server.move(canvas, note, keep));
      expect(await foundIn(server, "帶雨傘")).toEqual([note]);
      unwrap(await server.move(note, canvas, keep));
      expect(await foundIn(server, "帶雨傘")).toEqual([]);
      unwrap(await server.move(notePath("行李.md"), notePath("清單.md"), rewrite));
      expect(await textAt(server, canvas)).toBe("帶雨傘 [[行李]]");
    });

    test("a file renamed is followed by every canvas that shows it, with the notes that link to it, each a write for the rename", async () => {
      const text = `\uFEFF${showing(["想法.md", "日記/想法.md", "沒有.md"])}\r\n`;
      const server = await open({
        files: {
          "想法.md": "",
          "日記/想法.md": "",
          "a.md": "[[/想法.md]] ![[想法.md]]",
          [canvas]: text,
          "別的.canvas": showing(["日記/想法.md"]),
        },
      });
      const { cursor } = unwrap(await server.list());
      const at = Date.now();
      later(DAY);

      const { rewritten, notRewritten } = unwrap(
        await server.move(notePath("想法.md"), notePath("舊/靈感.md"), rewrite),
      );

      expect(rewritten.map(({ path }) => path).toSorted()).toEqual(["a.md", canvas]);
      expect(notRewritten).toBeUndefined();
      const after = text.replace('"想法.md"', '"舊/靈感.md"');
      expect(await textAt(server, canvas)).toBe(after);
      const { changes } = unwrap(await server.changesSince(cursor));
      expect(changes).toContainEqual({
        type: "write",
        path: canvas,
        version: await versionAt(server, canvas),
        hash: sha256Hex(bytes(after)),
        modifiedAt: at,
        reason: "renameLinks",
      });
      expect(changes).toHaveLength(4);
      const again = unwrap(await server.move(notePath("舊/靈感.md"), notePath("想法.md"), rewrite));
      expect(again.rewritten.map(({ path }) => path)).toContain(canvas);
      expect(await textAt(server, canvas)).toBe(text);
    });

    test("an image renamed is followed on its card and as a group's background", async () => {
      const text = `{"nodes":[
        {"id":"g","type":"group","x":0,"y":0,"width":1,"height":1,"background":"附件/a.png"},
        {"id":"i","type":"file","file":"附件/a.png","x":0,"y":0,"width":1,"height":1}
      ]}`;
      const server = await open({ files: { "附件/a.png": new Uint8Array([1]), [canvas]: text } });
      unwrap(await server.move(notePath("附件/a.png"), notePath("附件/b.png"), rewrite));
      expect(await textAt(server, canvas)).toBe(text.replaceAll("附件/a.png", "附件/b.png"));
    });

    test("a folder moved with a canvas inside is followed there too, and by its history", async () => {
      const server = await open({
        files: { "舊/想法.md": "", "舊/圖.canvas": showing(["舊/想法.md", "b.md"]), "b.md": "" },
      });
      const { rewritten } = unwrap(await server.move(notePath("舊"), notePath("新/的"), rewrite));
      expect(rewritten.map(({ path }) => path)).toEqual(["新/的/圖.canvas"]);
      expect(await textAt(server, "新/的/圖.canvas")).toBe(showing(["新/的/想法.md", "b.md"]));
      expect(await versions(server, "新/的/圖.canvas")).toHaveLength(2);
    });

    test("a canvas moved alone, and one shown on itself", async () => {
      const server = await open({
        files: { [canvas]: showing(["b.md"]), "b.md": "", "自己.canvas": showing(["自己.canvas"]) },
      });
      expect(unwrap(await server.move(canvas, notePath("新/點子.canvas"), rewrite))).toEqual({
        rewritten: [],
      });
      expect(await textAt(server, "新/點子.canvas")).toBe(showing(["b.md"]));
      unwrap(await server.move(notePath("自己.canvas"), notePath("新/己.canvas"), rewrite));
      expect(await textAt(server, "新/己.canvas")).toBe(showing(["新/己.canvas"]));
    });

    test("with links kept, no canvas is touched", async () => {
      const server = await open({ files: { "想法.md": "", [canvas]: showing(["想法.md"]) } });
      expect(unwrap(await server.move(notePath("想法.md"), notePath("b.md"), keep))).toEqual({
        rewritten: [],
      });
      expect(await textAt(server, canvas)).toBe(showing(["想法.md"]));
    });

    test("one over a note's limit is followed too, and one that comes over it", async () => {
      const room = limits.note - bytes(showing(["a.md"])).byteLength;
      const files = {
        "a.md": "",
        "大.canvas": showing(["a.md"], BIG),
        "剛好.canvas": showing(["a.md"], Math.floor(room / 3)),
      };
      const server = await open({ files });
      const long = "很長的名字.md";
      const moved = unwrap(await server.move(notePath("a.md"), notePath(long), rewrite));
      expect(moved.rewritten.map(({ path }) => path).toSorted()).toEqual([
        "剛好.canvas",
        "大.canvas",
      ]);
      expect(await textAt(server, "大.canvas")).toBe(files["大.canvas"].replace("a.md", long));
      expect(await textAt(server, "剛好.canvas")).toBe(files["剛好.canvas"].replace("a.md", long));
    });

    test("one that cannot be read as a canvas stays as it is, and is told of where it may name what moved", async () => {
      const broken = '{"nodes":[{"file":"想法.md"},]}';
      const files = {
        "想法.md": "",
        "別的.md": "",
        "舊/壞.canvas": broken,
        "壞/位元組.canvas": cut,
      };
      const server = await open({ files });
      const none = unwrap(await server.move(notePath("別的.md"), notePath("c.md"), rewrite));
      expect(none).toEqual({ rewritten: [] });

      const moved = unwrap(await server.move(notePath("想法.md"), notePath("靈感.md"), rewrite));
      expect(moved.rewritten).toEqual([]);
      expect(moved.notRewritten?.toSorted()).toEqual(["壞/位元組.canvas", "舊/壞.canvas"]);
      expect(await textAt(server, "舊/壞.canvas")).toBe(broken);
      expect(unwrap(await server.read(notePath("壞/位元組.canvas"))).content).toEqual(cut);
    });

    test("of those over a note's limit a rename follows what fits in twice that, the first by path, each content counted once", async () => {
      const big = (more: number) => showing(["想法.md"], BIG + more);
      const files = {
        "c.canvas": big(3),
        "b.canvas": big(2),
        "d.canvas": big(1),
        "a.canvas": big(1),
        "e.canvas": showing(["想法.md"]),
        "想法.md": "",
      };
      const server = await open({ files });
      const moved = unwrap(await server.move(notePath("想法.md"), notePath("靈感.md"), rewrite));
      expect(moved.rewritten.map(({ path }) => path).toSorted()).toEqual([
        "a.canvas",
        "d.canvas",
        "e.canvas",
      ]);
      expect(moved.notRewritten?.toSorted()).toEqual(["b.canvas", "c.canvas"]);
      expect(await textAt(server, "b.canvas")).toBe(files["b.canvas"]);
    });

    test("one that cannot be read is told of however it writes the path of what moved", async () => {
      const server = await open({
        files: {
          "日記/Ideas.md": "",
          "別的/b.md": "",
          "1.canvas": String.raw`{"file":"日記\/Ideas.md",}`,
          "2.canvas": String.raw`{"file":"\u65e5\u8a18/Ideas.md",}`,
          "3.canvas": new Uint8Array([...bytes(String.raw`{"file":"日記\/IDEAS.md"`), 0xff]),
          "4.canvas": '{"file":"別的/b.md",}',
        },
      });
      const moved = unwrap(await server.move(notePath("日記"), notePath("舊"), rewrite));
      expect(moved.notRewritten?.toSorted()).toEqual(["1.canvas", "2.canvas", "3.canvas"]);
    });

    test("a rename that is refused leaves every canvas as it is", async () => {
      const server = await open({
        files: { "想法.md": "", "b.md": "", [canvas]: showing(["想法.md"]) },
      });
      const { cursor } = unwrap(await server.list());
      const refused = [
        await server.move(notePath("想法.md"), notePath("b.md"), rewrite),
        await server.move(notePath("想法.md"), notePath("c.md"), { ...rewrite, expected: "0" }),
        await server.move(notePath("沒有.md"), notePath("c.md"), rewrite),
      ];
      expect(refused.map(({ _tag }) => _tag)).toEqual(["Err", "Err", "Err"]);
      expect(await textAt(server, canvas)).toBe(showing(["想法.md"]));
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([]);
    });
  });

  describe("a move and what says where folders are", () => {
    const { limits } = hooks;
    const rewrite = { links: "rewrite" } as const;
    const change = (id: string, set: Record<string, unknown>) => ({
      id,
      at: "2026-12-01T00:00:00.000Z",
      set,
    });
    /** A tasks file with a task linked to each folder, whose ID and title are the folder. */
    const linkedTo = (...folders: readonly string[]) =>
      JSON.stringify({
        version: 1,
        tasks: folders.map((folder) => ({
          id: folder,
          changes: [change("made", { title: folder, folder })],
        })),
      });
    const settingsOf = (dailyNotes: object, taskFolders: object, version = 1) =>
      JSON.stringify({ version, changedAt: "2026-12-01T00:00:00.000Z", dailyNotes, taskFolders });
    /** What each task's folder is now, and the changes made since the first. */
    const linksOf = async (server: ServerVault) => {
      const file = unwrap(parseTasksFile(await textAt(server, taskStorePath)));
      return file.tasks.map(({ folder, changes }) => ({
        folder,
        made: changes.slice(1).map(({ set, by }) => ({ set, by })),
      }));
    };
    const followed = (folder: string) => ({ folder, made: [{ set: { folder }, by: undefined }] });

    test("the tasks linked to a folder moved, or inside it, follow in the same step, one change each", async () => {
      const server = await open({
        files: {
          "專案/菜/README.md": "",
          "a.md": "[[專案/菜/README]]",
          [taskStorePath]: linkedTo("專案/菜", "專案/菜/苗", "專案2/菜"),
        },
      });
      const { cursor } = unwrap(await server.list());
      const pushed = await subscribed(server, cursor);

      const moved = unwrap(await server.move(notePath("專案"), notePath("封存/專案"), rewrite));

      expect(moved.rewritten.map(({ path }) => path)).toEqual(["a.md"]);
      expect(await linksOf(server)).toEqual([
        followed("封存/專案/菜"),
        followed("封存/專案/菜/苗"),
        { folder: "專案2/菜", made: [] },
      ]);
      const { changes } = unwrap(await server.changesSince(cursor));
      expect(
        changes.map((each) => ("reason" in each ? [each.path, each.reason] : each.type)),
      ).toEqual(["create", "moveFolder", ["a.md", "renameLinks"], [taskStorePath, "edit"]]);
      expect(changes.at(-1)).toMatchObject({ version: await versionAt(server, taskStorePath) });
      await vi.waitFor(() => expect(pushed.pushed).toEqual(changes));
      pushed.stop();
      expect(await linksOf(await hooks.anotherDevice(server))).toEqual(await linksOf(server));
    });

    test("the settings follow a folder and a note moved, in every place they name", async () => {
      const files = {
        "生活/日記/a.md": "",
        "生活/範本.md": "",
        [settingsPath]: settingsOf(
          { folder: "生活/日記", template: "生活/範本.md", weekly: 1 },
          { folder: "專案", template: "生活/範本.md" },
        ),
      };
      const server = await open({ files });
      unwrap(await server.move(notePath("生活"), notePath("人生"), rewrite));
      unwrap(await server.move(notePath("人生/範本.md"), notePath("新.md"), rewrite));
      expect(JSON.parse(await textAt(server, settingsPath))).toMatchObject({
        dailyNotes: { folder: "人生/日記", template: "新.md", weekly: 1 },
        taskFolders: { folder: "專案", template: "新.md" },
      });
    });

    test.each([
      ["a file, even where a link says a folder is", "專案", "計畫", rewrite],
      ["the main note", "菜/README.md", "菜/說明.md", rewrite],
      ["something else", "別的", "另外", rewrite],
      ["a folder, outside Kushi", "菜", "舊", { links: "keep" }],
    ] as const)(
      "moving %s leaves the tasks and the settings as they are",
      async (_, from, to, how) => {
        const texts = {
          [taskStorePath]: linkedTo("專案", "菜"),
          [settingsPath]: settingsOf({ folder: "菜" }, {}),
        };
        const server = await open({
          files: { 專案: "", "菜/README.md": "", "別的/a.md": "", ...texts },
        });
        unwrap(await server.move(notePath(from), notePath(to), how));
        for (const [path, text] of Object.entries(texts)) {
          expect(await textAt(server, path)).toBe(text);
        }
      },
    );

    /** A tasks file with a task of each description, whose ID and title are its place. */
    const describedAs = (...descriptions: readonly string[]) =>
      JSON.stringify({
        version: 1,
        tasks: descriptions.map((description, index) => ({
          id: `d-${index}`,
          changes: [change("made", { title: `d-${index}`, description })],
        })),
      });
    const descriptionsOf = async (server: ServerVault) => {
      const file = unwrap(parseTasksFile(await textAt(server, taskStorePath)));
      return file.tasks.map(({ description }) => description);
    };

    test("the links in tasks' descriptions follow a file moved, from the vault's top level, one change each", async () => {
      const server = await open({
        files: {
          "想法.md": "",
          "日記/想法.md": "",
          "a.md": "[[想法]]",
          [taskStorePath]: describedAs(
            "[[想法#起頭|那篇]] [x](./想法.md)",
            "[[日記/想法]] `[[想法]]`",
            "",
          ),
        },
      });
      const { cursor } = unwrap(await server.list());

      const moved = unwrap(await server.move(notePath("想法.md"), notePath("舊/靈感.md"), rewrite));

      expect(moved.rewritten.map(({ path }) => path)).toEqual(["a.md"]);
      expect(moved.descriptions).toEqual({ rewritten: 1, left: false });
      expect(await descriptionsOf(server)).toEqual([
        "[[靈感#起頭|那篇]] [x](./舊/靈感.md)",
        "[[日記/想法]] `[[想法]]`",
        "",
      ]);
      const file = unwrap(parseTasksFile(await textAt(server, taskStorePath)));
      expect(file.tasks.map(({ changes }) => changes.length)).toEqual([2, 1, 1]);
      const { changes } = unwrap(await server.changesSince(cursor));
      expect(
        changes.map((each) => ("reason" in each ? [each.path, each.reason] : each.type)),
      ).toEqual(["create", "moveFile", ["a.md", "renameLinks"], [taskStorePath, "edit"]]);
    });

    test("the links in the text cards of a canvas follow, from where the canvas is, the rest as it was", async () => {
      const board = (...cards: readonly string[]) =>
        `{"nodes":[${cards.map((text) => `{"type":"text","text":"${text}","x":1.0}`).join(", ")}]}\n`;
      const other = board("[[別的]]", "`[[想法]]`");
      const server = await open({
        files: {
          "想法.md": "",
          "別的.md": "",
          "圖/一.canvas": board("看 [[想法|那篇]]", "![[想法]] [x](../想法.md#標題)"),
          "圖/二.canvas": other,
        },
      });
      const moved = unwrap(await server.move(notePath("想法.md"), notePath("深/靈感.md"), rewrite));
      expect(moved.rewritten.map(({ path }) => path)).toEqual(["圖/一.canvas"]);
      expect(await textAt(server, "圖/一.canvas")).toBe(
        board("看 [[靈感|那篇]]", "![[靈感]] [x](../深/靈感.md#標題)"),
      );
      expect(await textAt(server, "圖/二.canvas")).toBe(other);

      const itself = await server.move(notePath("圖/一.canvas"), notePath("一.canvas"), rewrite);
      expect(unwrap(itself).rewritten.map(({ path }) => path)).toEqual(["一.canvas"]);
      expect(await textAt(server, "一.canvas")).toBe(
        board("看 [[靈感|那篇]]", "![[靈感]] [x](./深/靈感.md#標題)"),
      );
    });

    test("a folder moved takes along a task's link to it and the links in its description, as one change", async () => {
      const both = JSON.stringify({
        version: 1,
        tasks: [
          {
            id: "t",
            changes: [change("made", { title: "菜", folder: "菜", description: "[[菜/苗]]" })],
          },
        ],
      });
      const server = await open({ files: { "菜/苗.md": "", "苗.md": "", [taskStorePath]: both } });
      const moved = unwrap(await server.move(notePath("菜"), notePath("舊/菜"), rewrite));
      expect(moved.descriptions).toEqual({ rewritten: 1, left: false });
      const file = unwrap(parseTasksFile(await textAt(server, taskStorePath)));
      expect(file.tasks[0]?.changes.slice(1)).toMatchObject([
        { set: { folder: "舊/菜", description: "[[舊/菜/苗]]" } },
      ]);
    });

    test("a file with parentheses in its name is found in a tasks file that cannot be read", async () => {
      for (const link of ["[x](<想法 (1).md>)", "[x](想法%20(1).md)", "[[想法 (1)]]"]) {
        const server = await open({
          files: { "想法 (1).md": "", [taskStorePath]: `{ 壞了 "${link}"` },
        });
        const moved = await server.move(notePath("想法 (1).md"), notePath("b.md"), rewrite);
        expect(unwrap(moved).descriptions).toEqual({ rewritten: 0, left: true });
      }
    });

    test("a canvas that cannot be read is told of when a text card may link to what moved", async () => {
      const server = await open({
        files: {
          "想法.md": "",
          "壞.canvas": '{"nodes":[{"text":"看 ![[想法]]"},]}',
          "無關.canvas": '{"nodes":[{"text":"看 [[別的]]"},]}',
        },
      });
      const moved = await server.move(notePath("想法.md"), notePath("b.md"), rewrite);
      expect(unwrap(moved)).toEqual({ rewritten: [], notRewritten: ["壞.canvas"] });
    });

    test("with no link in a description to change, the tasks are not written, nor told of", async () => {
      const tasks = describedAs("[[別的]] 想法");
      const server = await open({
        files: { "想法.md": "", "別的.md": "", [taskStorePath]: tasks },
      });
      expect(unwrap(await server.move(notePath("想法.md"), notePath("b.md"), rewrite))).toEqual({
        rewritten: [],
      });
      expect(await textAt(server, taskStorePath)).toBe(tasks);
    });

    const newer = (text: string) => text.replace('"version":1', '"version":99');
    test.each([
      ["not JSON", '{"description":"[[\\u60f3法|那篇]]",', true],
      ["not JSON, with a link escaped", '{"description":"[x](%E6%83%B3%E6%B3%95.md)",', true],
      ["not JSON, with a link in brackets", '{"description":"[x](<想法.md>)",', true],
      ["not JSON, with no such link", '{"description":"想法 [[別的]]",', false],
      ["not UTF-8", new Uint8Array([0x7b, 0xff]), true],
      ["of a newer Kushi", newer(describedAs("[[想法]]")), true],
      ["of a newer Kushi, with no such link", newer(describedAs("[[別的]]")), false],
      [
        "over the limit once followed",
        describedAs(`[[想法]]${"a".repeat(limits.note - 300)}`),
        true,
      ],
    ])("a tasks file %s stays as it is, and the move says so", async (name, tasks, left) => {
      const server = await open({
        files: { "想法.md": "", "別的.md": "", [taskStorePath]: tasks },
      });
      const long = name.startsWith("over") ? "長".repeat(100) : "靈感";
      const moved = unwrap(await server.move(notePath("想法.md"), notePath(`${long}.md`), rewrite));
      expect(moved.descriptions).toEqual(left ? { rewritten: 0, left: true } : undefined);
      expect(unwrap(await server.read(taskStorePath)).content).toEqual(
        typeof tasks === "string" ? bytes(tasks) : tasks,
      );
    });

    test("a link to a folder follows also where the descriptions would be over the limit", async () => {
      const tasks = JSON.stringify({
        version: 1,
        tasks: [
          { id: "f", changes: [change("made", { title: "f", folder: "菜" })] },
          {
            id: "d",
            changes: [
              change("made", {
                title: "d",
                description: `[[菜/苗]]${"a".repeat(limits.note * 0.4)}`,
              }),
            ],
          },
        ],
      });
      const server = await open({ files: { "菜/苗.md": "", "苗.md": "", [taskStorePath]: tasks } });
      const moved = unwrap(await server.move(notePath("菜"), notePath("舊"), rewrite));
      expect(moved.descriptions).toEqual({ rewritten: 0, left: true });
      expect(await linksOf(server)).toMatchObject([followed("舊"), { made: [] }]);
    });

    test("a move refused changes neither", async () => {
      const server = await open({
        files: { "菜/a.md": "", "b/a.md": "", [taskStorePath]: linkedTo("菜") },
      });
      const { cursor } = unwrap(await server.list());
      expect((await server.move(notePath("菜"), notePath("b"), rewrite))._tag).toBe("Err");
      expect(unwrap(await server.changesSince(cursor)).changes).toEqual([]);
    });

    test.each([
      ["not JSON", "{ 壞了 專案", "{ 壞了 專案"],
      ["not UTF-8", new Uint8Array([0x7b, 0xff]), new Uint8Array([0x7b, 0xff])],
      [
        "of a newer Kushi",
        linkedTo("專案").replace('"version":1', '"version":99'),
        settingsOf({ folder: "專案" }, {}, 99),
      ],
      [
        "over a note's limit",
        linkedTo("專案", "長".repeat(limits.note)),
        settingsOf({ folder: "專案" }, { note: "長".repeat(limits.note) }),
      ],
      ["over it once followed", linkedTo("專案"), settingsOf({ folder: "專案" }, {})],
    ])("files %s are left byte for byte, and the move is made", async (name, tasks, settings) => {
      const server = await open({
        files: { "專案/a.md": "", [taskStorePath]: tasks, [settingsPath]: settings },
      });
      const long = name === "over it once followed" ? "長".repeat(limits.note / 3 + 1) : "舊";
      unwrap(await server.move(notePath("專案"), notePath(long), rewrite));
      expect(await textAt(server, `${long}/a.md`)).toBe("");
      const kept = async (path: string) => unwrap(await server.read(notePath(path))).content;
      const given = (content: string | Uint8Array) =>
        typeof content === "string" ? bytes(content) : content;
      expect(await kept(taskStorePath)).toEqual(given(tasks));
      expect(await kept(settingsPath)).toEqual(given(settings));
    });

    test("with neither file, none is made", async () => {
      const server = await open({ files: { "菜/a.md": "" } });
      unwrap(await server.move(notePath("菜"), notePath("舊"), rewrite));
      expect(lines(unwrap(await server.list()).entries).map((line) => line.split(" ")[1])).toEqual([
        "舊/a.md",
        "舊",
      ]);
    });
  });

  describe("the titles of notes (筆記標題)", () => {
    const TITLED = "---\ntitle: 一年的陽台\n---\n內文";

    /** The title of every file listed, by path: undefined where nothing is told. */
    const titles = async (server: ServerVault): Promise<Record<string, unknown>> =>
      Object.fromEntries(
        unwrap(await server.list()).entries.flatMap((entry) =>
          entry.kind === "file" ? [[entry.path, entry.title]] : [],
        ),
      );
    /** What each change after `cursor` told of a title: undefined for nothing. */
    const told = async (server: ServerVault, cursor: Cursor) =>
      unwrap(await server.changesSince(cursor)).changes.flatMap((change) =>
        change.type === "write"
          ? [change.title]
          : change.type === "create" && change.entry.kind === "file"
            ? [change.entry.title]
            : [],
      );

    test("the file list tells each note's, null for one that has none, and nothing of other files", async () => {
      const server = await open({
        files: {
          "a.md": TITLED,
          "b.md": "內文",
          "c.md": "---\ntitle:\n  - 甲\n  - 乙\n---\n",
          "圖.png": new Uint8Array([0xff]),
          "板.canvas": "{}",
        },
      });
      expect(await titles(server)).toEqual({
        "a.md": "一年的陽台",
        "b.md": null,
        "c.md": null,
        "圖.png": undefined,
        "板.canvas": undefined,
      });
    });

    test("a note's changes tell it as it is created, changed and taken out, and so does each answer", async () => {
      const server = await open({ files: {} });
      const { cursor } = unwrap(await server.list());
      const path = notePath("a.md");
      const created = unwrap(await server.create(path, bytes(TITLED)));
      const changed = unwrap(
        await server.write(path, bytes("---\ntitle: 兩年\n---\n"), created.version),
      );
      const without = unwrap(await server.write(path, bytes("內文"), changed.version));
      unwrap(await server.create(notePath("圖.png"), new Uint8Array([0xff])));

      expect([created.title, changed.title, without.title]).toEqual(["一年的陽台", "兩年", null]);
      expect(await told(server, cursor)).toEqual(["一年的陽台", "兩年", null, undefined]);
      expect(await titles(server)).toEqual({ "a.md": null, "圖.png": undefined });
    });

    test("a note moved keeps it, on its own or with its folder; one that is no note any more has none", async () => {
      const server = await open({ files: { "草稿/a.md": TITLED, "b.md": TITLED } });
      const { entries, cursor } = unwrap(await server.list());
      unwrap(await server.move(notePath("草稿"), notePath("文章"), { links: "rewrite" }));
      unwrap(await server.move(notePath("文章/a.md"), notePath("文章/春.md"), { links: "keep" }));
      unwrap(await server.move(notePath("b.md"), notePath("b.txt"), { links: "keep" }));

      const now = { "文章/春.md": "一年的陽台", "b.txt": undefined };
      expect(await titles(server)).toEqual(now);
      const followed = applyChanges(entries, unwrap(await server.changesSince(cursor)).changes);
      expect(
        Object.fromEntries(
          followed.flatMap((entry) => (entry.kind === "file" ? [[entry.path, entry.title]] : [])),
        ),
      ).toEqual(now);
    });

    test("a note brought back, from the trash or to an older version, has the one it had", async () => {
      const server = await open({ files: { "a.md": TITLED } });
      const path = notePath("a.md");
      unwrap(await server.write(path, bytes("內文"), await versionAt(server, "a.md")));
      const oldest = unwrap(await server.history(path)).at(-1);
      const restored = unwrap(
        await server.restoreVersion(path, oldest?.id ?? "", await versionAt(server, "a.md")),
      );
      expect(restored.title).toBe("一年的陽台");
      unwrap(await server.deleteFile(path, restored.version));
      const [trashed] = unwrap(await server.trash());
      expect(unwrap(await server.restoreTrashed(trashed?.id ?? "")).title).toBe("一年的陽台");
      expect(await titles(server)).toEqual({ "a.md": "一年的陽台" });
    });
  });

  describe("modification times (修改時間)", () => {
    const MINUTE = 60 * 1000;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** Moves the clock a minute forward, and gives the time then. */
    const aMinuteLater = (): number => {
      vi.setSystemTime(Date.now() + MINUTE);
      return Date.now();
    };

    /** The modification time of every file listed, by path; undefined for a folder. */
    const modified = async (server: ServerVault): Promise<Record<string, number | undefined>> =>
      Object.fromEntries(
        unwrap(await server.list()).entries.map((entry) => [
          entry.path,
          "modifiedAt" in entry ? entry.modifiedAt : undefined,
        ]),
      );

    test("a file is modified when it is created, and again at each write; a folder has no time", async () => {
      const server = await open({ files: {} });
      const created = aMinuteLater();
      unwrap(await server.create(notePath("日記/a.md"), bytes("一")));
      unwrap(await server.create(notePath("附件/b.png"), new Uint8Array([0xff])));
      const before = await modified(server);
      const written = aMinuteLater();
      const version = await versionAt(server, "日記/a.md");
      const given = unwrap(await server.write(notePath("日記/a.md"), bytes("二"), version));

      expect(before).toEqual({
        日記: undefined,
        "日記/a.md": created,
        附件: undefined,
        "附件/b.png": created,
      });
      expect(await modified(server)).toEqual({ ...before, "日記/a.md": written });
      expect(given.modifiedAt).toBe(written);
    });

    test("moving a file or a folder keeps the time of every file moved", async () => {
      const server = await open({ files: {} });
      const created = aMinuteLater();
      unwrap(await server.create(notePath("a.md"), bytes("一")));
      unwrap(await server.create(notePath("日記/b.md"), bytes("二")));
      aMinuteLater();
      unwrap(await server.move(notePath("a.md"), notePath("改名.md"), { links: "rewrite" }));
      unwrap(await server.move(notePath("日記"), notePath("舊日記"), { links: "rewrite" }));

      expect(await modified(server)).toEqual({
        "改名.md": created,
        舊日記: undefined,
        "舊日記/b.md": created,
      });
    });

    test("a note whose links a move rewrote keeps its time, whether it moved itself or not", async () => {
      const server = await open({ files: {} });
      const created = aMinuteLater();
      unwrap(await server.create(notePath("外.md"), bytes("[[日記/a]]")));
      unwrap(await server.create(notePath("日記/a.md"), bytes("[外](../外.md)")));
      aMinuteLater();
      const { rewritten } = unwrap(
        await server.move(notePath("日記"), notePath("舊/日記"), { links: "rewrite" }),
      );

      expect(rewritten.map((note) => note.path).toSorted()).toEqual(["外.md", "舊/日記/a.md"]);
      expect(await modified(server)).toEqual({
        "外.md": created,
        舊: undefined,
        "舊/日記": undefined,
        "舊/日記/a.md": created,
      });
    });

    test("restoring a past version, or a file from the trash, is a write: modified now", async () => {
      const server = await open({ files: { "a.md": "一", "b.md": "二" } });
      const [first] = unwrap(await server.history(notePath("a.md")));
      unwrap(await server.deleteFile(notePath("b.md"), await versionAt(server, "b.md")));
      const [trashed] = unwrap(await server.trash());
      const restored = aMinuteLater();
      unwrap(
        await server.restoreVersion(
          notePath("a.md"),
          first?.id ?? panic("no version"),
          await versionAt(server, "a.md"),
        ),
      );
      unwrap(await server.restoreTrashed(trashed?.id ?? panic("not in the trash")));

      expect(await modified(server)).toEqual({ "a.md": restored, "b.md": restored });
    });

    test("a list kept up to date with the changes has the times the server lists", async () => {
      const server = await open({ files: { "a.md": "一", "想法.md": "", "連結.md": "[[想法]]" } });
      const listed = unwrap(await server.list());
      aMinuteLater();
      unwrap(await server.write(notePath("a.md"), bytes("二"), await versionAt(server, "a.md")));
      aMinuteLater();
      unwrap(await server.create(notePath("新的/b.md"), bytes("三")));
      aMinuteLater();
      unwrap(await server.move(notePath("想法.md"), notePath("靈感.md"), { links: "rewrite" }));

      const { changes } = unwrap(await server.changesSince(listed.cursor));

      const byPath = (one: ListEntry, other: ListEntry) => (one.path < other.path ? -1 : 1);
      expect(applyChanges(listed.entries, changes).toSorted(byPath)).toEqual(
        [...unwrap(await server.list()).entries].toSorted(byPath),
      );
    });
  });

  describe("size limits", () => {
    const { limits } = hooks;

    test("an attachment over its limit is refused as too large, with the limit, and nothing is stored", async () => {
      const server = await open({ files: { "附件/a.png": new Uint8Array([1]) } });
      const big = new Uint8Array(limits.attachment + 1);
      const version = await versionAt(server, "附件/a.png");

      const created = await server.create(notePath("附件/b.png"), big);
      const written = await server.write(notePath("附件/a.png"), big.slice(), version);

      expect(failure(created)).toEqual(new TooLarge(notePath("附件/b.png"), limits.attachment));
      expect(failure(written)).toEqual(new TooLarge(notePath("附件/a.png"), limits.attachment));
      expect(await listedAt(server, "附件/b.png")).toBeUndefined();
      expect(await versionAt(server, "附件/a.png")).toBe(version);
    });

    test("a note over its limit is refused as too large, with the note's limit", async () => {
      const server = await open({ files: { "a.md": "" } });
      const big = bytes("字".repeat(Math.floor(limits.note / 3) + 1));
      const version = await versionAt(server, "a.md");

      const created = await server.create(notePath("b.md"), big);
      const written = await server.write(notePath("a.md"), big.slice(), version);

      expect(failure(created)).toEqual(new TooLarge(notePath("b.md"), limits.note));
      expect(failure(written)).toEqual(new TooLarge(notePath("a.md"), limits.note));
      expect(await textAt(server, "a.md")).toBe("");
    });

    test("a note right at its limit is taken", async () => {
      const server = await open({ files: {} });
      const text = "a".repeat(limits.note);

      unwrap(await server.create(notePath("a.md"), bytes(text)));

      expect(await textAt(server, "a.md")).toBe(text);
    });

    test("an attachment right at its limit is taken, and reads back the same", async () => {
      const server = await open({ files: {} });
      const content = Uint8Array.from({ length: limits.attachment }, (_, at) => (at * 31) % 256);

      unwrap(await server.create(notePath("附件/a.pdf"), content));

      expect(unwrap(await server.read(notePath("附件/a.pdf"))).content).toEqual(content);
    });

    test("a .md file that is not UTF-8 is held to an attachment's limit, not a note's", async () => {
      const server = await open({ files: {} });
      const latin1 = new Uint8Array(limits.note + 1).fill(0xe9);

      unwrap(await server.create(notePath("latin1.md"), latin1));

      expect(unwrap(await server.read(notePath("latin1.md"))).content).toEqual(latin1);
    });
  });

  describe("the activity log (活動紀錄)", () => {
    const MINUTE = 60 * 1000;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const later = (ms: number) => {
      vi.setSystemTime(Date.now() + ms);
    };

    /**
     * Each entry as `<minutes after start> <who>: <what>`, newest first; a
     * merged entry's time as `<first>–<last>`, and the notes a rename
     * rewrote after it.
     */
    const described = (entries: readonly ActivityEntry[], start: number): string[] =>
      entries.map(({ at, since, actor, event }) => {
        const who = `${actor.kind === "device" ? "" : "key "}${actor.name ?? "?"}`;
        const what =
          event.type === "moveFile" || event.type === "moveFolder"
            ? `${event.type} ${event.from} -> ${event.to}${event.rewritten === undefined ? "" : ` rewrote ${event.rewritten.join(", ")}`}`
            : event.type === "write"
              ? `write ${event.path} ${event.reason}`
              : event.type === "conflictCopy"
                ? `conflictCopy ${event.path} of ${event.from}`
                : event.type === "unsynced"
                  ? `unsynced ${event.path} ${event.reason._tag}`
                  : event.type === "resolved"
                    ? `resolved ${event.path} ${event.how}`
                    : event.type === "imported"
                      ? `imported ${event.imported}, ${event.notImported} not`
                      : `${event.type} ${event.kind} ${event.path}`;
        const when = `${since === undefined ? "" : `${(since - start) / MINUTE}–`}${(at - start) / MINUTE}`;
        return `${when} ${who}: ${what}`;
      });

    /** Saves `text` to `path` on `server` over what is there. */
    const save = async (server: ServerVault, path: string, text: string) => {
      unwrap(await server.write(notePath(path), bytes(text), await versionAt(server, path)));
    };

    test("has nothing for what the vault held before", async () => {
      const server = await open({ files: { "a.md": "一", "日記/b.md": "" }, folders: ["空的"] });
      expect(unwrap(await server.activity())).toEqual({ entries: [], problems: 0 });
    });

    test("logs each change to a file or folder, newest first, with when and which device made it", async () => {
      const { opened } = hooks.deviceNames;
      const server = await open({ files: { "舊.md": "", "想法.md": "" } });
      const start = Date.now();
      unwrap(await server.create(notePath("日記/a.md"), bytes("一")));
      later(1 * MINUTE);
      await server.write(notePath("日記/a.md"), bytes("二"), await versionAt(server, "日記/a.md"));
      later(1 * MINUTE);
      unwrap(await server.move(notePath("日記/a.md"), notePath("封存/a.md"), { links: "keep" }));
      later(1 * MINUTE);
      unwrap(await server.move(notePath("封存"), notePath("舊的"), { links: "keep" }));
      later(1 * MINUTE);
      unwrap(await server.deleteFile(notePath("舊.md"), await versionAt(server, "舊.md")));
      later(1 * MINUTE);
      unwrap(await server.createFolder(notePath("空的")));
      later(1 * MINUTE);
      unwrap(await server.deleteFolder(notePath("空的")));

      expect(described(unwrap(await server.activity()).entries, start)).toEqual([
        `6 ${opened}: delete folder 空的`,
        `5 ${opened}: create folder 空的`,
        `4 ${opened}: delete file 舊.md`,
        `3 ${opened}: moveFolder 封存 -> 舊的`,
        `2 ${opened}: moveFile 日記/a.md -> 封存/a.md`,
        `1 ${opened}: write 日記/a.md edit`,
        `0 ${opened}: create file 日記/a.md`,
      ]);
    });

    test("merges saves to a file by one device, each less than ten minutes after the last, into one entry", async () => {
      const { opened } = hooks.deviceNames;
      const server = await open({ files: { "a.md": "" } });
      const start = Date.now();
      for (const text of ["一", "二", "三", "四"]) {
        await save(server, "a.md", text);
        later(9 * MINUTE);
      }
      later(1 * MINUTE);
      await save(server, "a.md", "五");

      expect(described(unwrap(await server.activity()).entries, start)).toEqual([
        `37 ${opened}: write a.md edit`,
        `0–27 ${opened}: write a.md edit`,
      ]);
    });

    test("merges saves by one device across what other devices, other files and reports log between them", async () => {
      const { opened, another } = hooks.deviceNames;
      const server = await open({ files: { "a.md": "", "b.md": "" } });
      const other = await hooks.anotherDevice(server);
      const start = Date.now();
      await save(server, "a.md", "一");
      later(1 * MINUTE);
      await save(other, "a.md", "二");
      later(1 * MINUTE);
      await save(server, "a.md", "三");
      later(1 * MINUTE);
      await save(server, "b.md", "四");
      later(1 * MINUTE);
      unwrap(
        await server.report([
          {
            id: "r1",
            at: Date.now(),
            event: { type: "resolved", path: notePath("錄影.mp4"), how: "synced" },
          },
        ]),
      );
      later(1 * MINUTE);
      await save(server, "a.md", "五");

      expect(described(unwrap(await server.activity()).entries, start)).toEqual([
        `0–5 ${opened}: write a.md edit`,
        `4 ${opened}: resolved 錄影.mp4 synced`,
        `3 ${opened}: write b.md edit`,
        `1 ${another}: write a.md edit`,
      ]);
    });

    test("pages over saves merged across other entries: each entry once, a merged one never split", async () => {
      const { opened, another } = hooks.deviceNames;
      const server = await open({ files: { "a.md": "", "b.md": "" } });
      const other = await hooks.anotherDevice(server);
      const start = Date.now();
      // a.md saved every 4 minutes for half an hour, b.md by both devices in between.
      for (let minute = 0; minute <= 32; minute += 4) {
        await save(server, "a.md", `a${minute}`);
        later(1 * MINUTE);
        await save(minute % 16 === 0 ? server : other, "b.md", `b${minute}`);
        later(3 * MINUTE);
      }
      const all = described(unwrap(await server.activity()).entries, start);

      for (const limit of [1, 2, 3]) {
        const read: string[] = [];
        let before: string | undefined;
        do {
          const page = unwrap(
            await server.activity(before === undefined ? { limit } : { limit, before }),
          );
          expect(page.entries.length).toBeLessThanOrEqual(limit);
          read.push(...described(page.entries, start));
          before = page.next;
        } while (before !== undefined);
        expect(read).toEqual(all);
      }
      expect(all).toEqual([
        `33 ${opened}: write b.md edit`,
        `0–32 ${opened}: write a.md edit`,
        `5–29 ${another}: write b.md edit`,
        `17 ${opened}: write b.md edit`,
        `1 ${opened}: write b.md edit`,
      ]);
    });

    test("logs a rename with the notes it rewrote the links of, and a file put back from the trash as created", async () => {
      const { opened } = hooks.deviceNames;
      const server = await open({
        files: { "想法.md": "", "b.md": "[[想法]]", "a.md": "[[想法]]", "c.md": "" },
      });
      const start = Date.now();
      unwrap(
        await server.move(notePath("想法.md"), notePath("靈感/點子.md"), { links: "rewrite" }),
      );
      unwrap(await server.deleteFile(notePath("c.md"), await versionAt(server, "c.md")));
      const [trashed] = unwrap(await server.trash());
      unwrap(await server.restoreTrashed(trashed?.id ?? panic("nothing in the trash")));
      expect(described(unwrap(await server.activity()).entries, start)).toEqual([
        `0 ${opened}: create file c.md`,
        `0 ${opened}: delete file c.md`,
        `0 ${opened}: moveFile 想法.md -> 靈感/點子.md rewrote a.md, b.md`,
      ]);
    });

    test("leaves the merging to what it reads: the change log keeps every save", async () => {
      const server = await open({ files: { "a.md": "" } });
      const { cursor } = unwrap(await server.list());
      for (const text of ["一", "二", "三"]) await save(server, "a.md", text);

      const changes = unwrap(await server.changesSince(cursor));
      expect(changes.changes.map((event) => event.type)).toEqual(["write", "write", "write"]);
      expect(unwrap(await server.activity()).entries).toHaveLength(1);
    });

    test("is the same for every device, each change named by the device that made it", async () => {
      const { opened, another } = hooks.deviceNames;
      const server = await open({ files: {} });
      const other = await hooks.anotherDevice(server);
      const start = Date.now();
      unwrap(await server.create(notePath("a.md"), bytes("一")));
      later(1 * MINUTE);
      unwrap(await other.deleteFile(notePath("a.md"), await versionAt(other, "a.md")));

      const seen = unwrap(await other.activity());
      expect(described(seen.entries, start)).toEqual([
        `1 ${another}: delete file a.md`,
        `0 ${opened}: create file a.md`,
      ]);
      expect(unwrap(await server.activity())).toEqual(seen);
    });

    test("names a change made through an integration key by the key's name", async () => {
      const server = await open({ files: {} });
      const key = await hooks.integrationKey(server, "早晨排程");
      const start = Date.now();
      unwrap(await key.create(notePath("a.md"), bytes("一")));
      expect(described(unwrap(await server.activity()).entries, start)).toEqual([
        "0 key 早晨排程: create file a.md",
      ]);
    });

    test("logs a file created as a conflict copy as one, with the file it was copied from", async () => {
      const { opened } = hooks.deviceNames;
      const server = await open({ files: { "日記/a.md": "一", "附件/b.png": bytes("一") } });
      const start = Date.now();
      unwrap(
        await server.create(notePath("日記/a 衝突副本.md"), bytes("二"), {
          conflictOf: notePath("日記/a.md"),
        }),
      );
      unwrap(
        await server.create(notePath("附件/b 衝突副本.png"), bytes("二"), {
          conflictOf: notePath("附件/b.png"),
        }),
      );
      expect(described(unwrap(await server.activity()).entries, start)).toEqual([
        `0 ${opened}: conflictCopy 附件/b 衝突副本.png of 附件/b.png`,
        `0 ${opened}: conflictCopy 日記/a 衝突副本.md of 日記/a.md`,
      ]);
    });

    test("tells a client following the change log that a create is a conflict copy, and of which file", async () => {
      const server = await open({ files: { "a.md": "一" } });
      const { cursor } = unwrap(await server.list());
      unwrap(
        await server.create(notePath("a 衝突副本.md"), bytes("二"), {
          conflictOf: notePath("a.md"),
        }),
      );
      const [created] = unwrap(await server.changesSince(cursor)).changes;
      expect(created).toMatchObject({
        type: "create",
        entry: { kind: "file", path: "a 衝突副本.md" },
        conflictOf: "a.md",
      });
    });

    test("reads only the problems when asked, and counts them on every page", async () => {
      const server = await open({ files: { "a.md": "一", "b.md": "一" } });
      unwrap(
        await server.create(notePath("a 衝突副本.md"), bytes("二"), {
          conflictOf: notePath("a.md"),
        }),
      );
      unwrap(await server.create(notePath("c.md"), bytes("三")));
      unwrap(
        await server.create(notePath("b 衝突副本.md"), bytes("二"), {
          conflictOf: notePath("b.md"),
        }),
      );
      unwrap(await server.create(notePath("d.md"), bytes("四")));
      const paths = (entries: readonly ActivityEntry[]) =>
        entries.map(({ event }) => ("path" in event ? event.path : event.type));

      const all = unwrap(await server.activity());
      const first = unwrap(await server.activity({ problems: true, limit: 1 }));
      const second = unwrap(
        await server.activity({ problems: true, limit: 1, before: first.next ?? "" }),
      );

      expect(paths(all.entries)).toEqual(["d.md", "b 衝突副本.md", "c.md", "a 衝突副本.md"]);
      expect([paths(first.entries), paths(second.entries)]).toEqual([
        ["b 衝突副本.md"],
        ["a 衝突副本.md"],
      ]);
      expect(second.next).toBeUndefined();
      expect([all.problems, first.problems, second.problems]).toEqual([2, 2, 2]);
    });

    test("reads a page at a time, each page going on from where the one before it ended", async () => {
      const server = await open({ files: {} });
      for (const name of ["a", "b", "c", "d", "e"]) {
        unwrap(await server.create(notePath(`${name}.md`), bytes(name)));
      }
      const paths = (entries: readonly ActivityEntry[]) =>
        entries.map(({ event }) => (event.type === "create" ? event.path : event.type));

      const first = unwrap(await server.activity({ limit: 2 }));
      const second = unwrap(await server.activity({ limit: 2, before: first.next ?? "" }));
      const last = unwrap(await server.activity({ limit: 2, before: second.next ?? "" }));

      expect([paths(first.entries), paths(second.entries), paths(last.entries)]).toEqual([
        ["e.md", "d.md"],
        ["c.md", "b.md"],
        ["a.md"],
      ]);
      expect(last.next).toBeUndefined();
      expect(paths(unwrap(await server.activity()).entries)).toEqual([
        "e.md",
        "d.md",
        "c.md",
        "b.md",
        "a.md",
      ]);
    });

    test("pages over merged entries, so saves that span a page stay one entry", async () => {
      const { opened } = hooks.deviceNames;
      const server = await open({ files: {} });
      const start = Date.now();
      unwrap(await server.create(notePath("a.md"), bytes("")));
      later(1 * MINUTE);
      for (const text of ["一", "二", "三", "四"]) {
        later(1 * MINUTE);
        await save(server, "a.md", text);
      }
      later(1 * MINUTE);
      unwrap(await server.create(notePath("b.md"), bytes("")));

      const pages: string[][] = [];
      let before: string | undefined;
      do {
        const page = unwrap(
          await server.activity(before === undefined ? { limit: 1 } : { limit: 1, before }),
        );
        pages.push(described(page.entries, start));
        before = page.next;
      } while (before !== undefined);

      expect(pages).toEqual([
        [`6 ${opened}: create file b.md`],
        [`2–5 ${opened}: write a.md edit`],
        [`0 ${opened}: create file a.md`],
      ]);
    });

    test("never merges a conflict copy, nor saves across one, and reads it alone with the problems", async () => {
      const { opened } = hooks.deviceNames;
      const server = await open({ files: { "a.md": "" } });
      const start = Date.now();
      for (const text of ["一", "二"]) {
        later(1 * MINUTE);
        await save(server, "a.md", text);
      }
      later(1 * MINUTE);
      unwrap(
        await server.create(notePath("a 衝突副本.md"), bytes("乙"), {
          conflictOf: notePath("a.md"),
        }),
      );
      for (const text of ["三", "四"]) {
        later(1 * MINUTE);
        await save(server, "a.md", text);
      }

      const all = unwrap(await server.activity());
      const problems = unwrap(await server.activity({ problems: true, limit: 1 }));

      expect(described(all.entries, start)).toEqual([
        `4–5 ${opened}: write a.md edit`,
        `3 ${opened}: conflictCopy a 衝突副本.md of a.md`,
        `1–2 ${opened}: write a.md edit`,
      ]);
      expect(described(problems.entries, start)).toEqual([
        `3 ${opened}: conflictCopy a 衝突副本.md of a.md`,
      ]);
      expect([all.problems, problems.problems, problems.next]).toEqual([1, 1, undefined]);
      // A page at a time, the saves on either side of it stay apart too.
      const paged: string[] = [];
      let before: string | undefined;
      do {
        const page = unwrap(
          await server.activity(before === undefined ? { limit: 1 } : { limit: 1, before }),
        );
        paged.push(...described(page.entries, start));
        before = page.next;
      } while (before !== undefined);
      expect(paged).toEqual(described(all.entries, start));
    });
  });

  describe("reports (回報) in the activity log", () => {
    const MINUTE = 60 * 1000;
    const DAY = 24 * 60 * MINUTE;
    const MB = 1024 * 1024;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const later = (ms: number) => {
      vi.setSystemTime(Date.now() + ms);
    };

    /** A report that `raw` did not sync, being too large, at `at`. */
    const tooLarge = (id: string, at: number, raw: string): Report => ({
      id,
      at,
      event: {
        type: "unsynced",
        path: notePath(raw),
        reason: { _tag: "TooLarge", size: 300 * MB, limit: 100 * MB },
        keptIn: "筆記",
      },
    });

    /** A report that `raw` synced after all, at `at`. */
    const synced = (id: string, at: number, raw: string): Report => ({
      id,
      at,
      event: { type: "resolved", path: notePath(raw), how: "synced" },
    });

    /** Each entry as `<minutes after start> <who>: <what>`, newest first. */
    const described = (entries: readonly ActivityEntry[], start: number): string[] =>
      entries.map(({ at, actor, event }) => {
        const what =
          event.type === "unsynced"
            ? `unsynced ${event.path} ${event.reason._tag}`
            : event.type === "resolved"
              ? `resolved ${event.path} ${event.how}`
              : "path" in event
                ? `${event.type} ${event.path}`
                : "to" in event
                  ? `${event.type} ${event.to}`
                  : event.type;
        return `${(at - start) / MINUTE} ${actor.name ?? "?"}: ${what}`;
      });

    test("logs what a device reports, by that device, merged with the changes by when it happened", async () => {
      const { opened, another } = hooks.deviceNames;
      const server = await open({ files: {} });
      const start = Date.now();
      unwrap(await server.create(notePath("a.md"), bytes("一")));
      later(2 * MINUTE);
      unwrap(await server.create(notePath("b.md"), bytes("二")));
      later(1 * MINUTE);
      const device = await hooks.anotherDevice(server);

      unwrap(
        await device.report([
          tooLarge("r1", start + 1 * MINUTE, "錄影.mp4"),
          synced("r2", Date.now(), "錄影.mp4"),
        ]),
      );
      const read = unwrap(await server.activity());

      expect(described(read.entries, start)).toEqual([
        `3 ${another}: resolved 錄影.mp4 synced`,
        `2 ${opened}: create b.md`,
        `1 ${another}: unsynced 錄影.mp4 TooLarge`,
        `0 ${opened}: create a.md`,
      ]);
      expect(read.entries[2]?.event).toEqual(tooLarge("r1", 0, "錄影.mp4").event);
    });

    test("logs a report sent again once", async () => {
      const server = await open({ files: {} });
      const start = Date.now();
      const sent = [tooLarge("r1", start, "錄影.mp4")];

      unwrap(await server.report(sent));
      unwrap(await server.report([...sent, synced("r2", start, "錄影.mp4")]));
      unwrap(await server.report(sent));

      expect(described(unwrap(await server.activity()).entries, start)).toEqual([
        `0 ${hooks.deviceNames.opened}: resolved 錄影.mp4 synced`,
        `0 ${hooks.deviceNames.opened}: unsynced 錄影.mp4 TooLarge`,
      ]);
    });

    test("logs a file deleted offline that stayed, being changed elsewhere", async () => {
      const server = await open({ files: {} });
      const event = {
        type: "unsynced",
        path: notePath("a.md"),
        reason: { _tag: "ChangedElsewhere" },
      } as const;

      unwrap(await server.report([{ id: "r1", at: Date.now(), event }]));

      const read = unwrap(await server.activity({ problems: true }));
      expect(read.entries.map((entry) => entry.event)).toEqual([event]);
    });

    test("logs each way a file can stop being not synced", async () => {
      const server = await open({ files: {} });
      const start = Date.now();
      const resolved = (id: string, how: ResolvedHow): Report => ({
        id,
        at: start,
        event: { type: "resolved", path: notePath("錄影.mp4"), how },
      });

      unwrap(
        await server.report([
          resolved("r1", "synced"),
          resolved("r2", "excluded"),
          resolved("r3", "deleted"),
          resolved("r4", "reasonChanged"),
        ]),
      );

      expect(described(unwrap(await server.activity()).entries, start)).toEqual(
        ["reasonChanged", "deleted", "excluded", "synced"].map(
          (how) => `0 ${hooks.deviceNames.opened}: resolved 錄影.mp4 ${how}`,
        ),
      );
    });

    test("logs a report from later than now as made now", async () => {
      const server = await open({ files: {} });
      const start = Date.now();

      unwrap(await server.report([tooLarge("r1", start + 1 * DAY, "錄影.mp4")]));

      expect(described(unwrap(await server.activity()).entries, start)).toEqual([
        `0 ${hooks.deviceNames.opened}: unsynced 錄影.mp4 TooLarge`,
      ]);
    });

    test("counts a file not synced as a problem, and reads it with the problems, but not its resolution", async () => {
      const server = await open({ files: { "a.md": "" } });
      const start = Date.now();
      unwrap(
        await server.create(notePath("a 衝突副本.md"), bytes("乙"), {
          conflictOf: notePath("a.md"),
        }),
      );
      later(1 * MINUTE);
      unwrap(
        await server.report([
          tooLarge("r1", Date.now(), "錄影.mp4"),
          synced("r2", Date.now(), "錄影.mp4"),
        ]),
      );

      const first = unwrap(await server.activity({ problems: true, limit: 1 }));
      const second = unwrap(
        await server.activity({ problems: true, limit: 1, before: first.next ?? "" }),
      );

      expect([described(first.entries, start), described(second.entries, start)]).toEqual([
        [`1 ${hooks.deviceNames.opened}: unsynced 錄影.mp4 TooLarge`],
        [`0 ${hooks.deviceNames.opened}: conflictCopy a 衝突副本.md`],
      ]);
      expect(second.next).toBeUndefined();
      expect([first.problems, second.problems]).toEqual([2, 2]);
    });

    test("logs an import's result with each file left out and why, a problem only when some were", async () => {
      const server = await open({ files: {} });
      const imported: ReportEvent = {
        type: "imported",
        folder: notePath("舊筆記"),
        imported: 117,
        notImported: 2,
        failed: [
          {
            path: notePath("舊筆記/錄音/0412.m4a"),
            reason: { _tag: "TooLarge", size: 140 * MB, limit: 100 * MB },
          },
          { path: notePath("舊筆記/掃描.pdf"), reason: { _tag: "Unreadable" } },
        ],
      };
      const whole: ReportEvent = { type: "imported", imported: 3, notImported: 0, failed: [] };

      unwrap(
        await server.report([
          { id: "r1", at: Date.now(), event: imported },
          { id: "r2", at: Date.now(), event: whole },
        ]),
      );

      const all = unwrap(await server.activity());
      const problems = unwrap(await server.activity({ problems: true }));
      // Reported at the same time, the one sent last reads first.
      expect(all.entries.map(({ event }) => event)).toEqual([whole, imported]);
      expect(problems.entries.map(({ event }) => event)).toEqual([imported]);
      expect(problems.problems).toBe(1);
    });

    test("reads reports and changes a page at a time alike", async () => {
      const { opened } = hooks.deviceNames;
      const server = await open({ files: {} });
      const start = Date.now();
      unwrap(await server.create(notePath("a.md"), bytes("一")));
      later(2 * MINUTE);
      unwrap(await server.create(notePath("b.md"), bytes("二")));
      unwrap(
        await server.report([
          tooLarge("r1", start + 1 * MINUTE, "錄影.mp4"),
          tooLarge("r2", Date.now(), "長.md"),
        ]),
      );

      const pages: string[][] = [];
      let before: string | undefined;
      do {
        const page = unwrap(
          await server.activity(before === undefined ? { limit: 1 } : { limit: 1, before }),
        );
        pages.push(described(page.entries, start));
        before = page.next;
      } while (before !== undefined);

      expect(pages).toEqual([
        [`2 ${opened}: unsynced 長.md TooLarge`],
        [`2 ${opened}: create b.md`],
        [`1 ${opened}: unsynced 錄影.mp4 TooLarge`],
        [`0 ${opened}: create a.md`],
      ]);
    });

    test("forgets a report made more than 90 days ago, and does not log one sent that late", async () => {
      const server = await open({ files: {} });
      const start = Date.now();
      unwrap(await server.report([tooLarge("r1", start, "錄影.mp4")]));
      later(91 * DAY);

      unwrap(await server.report([tooLarge("r2", start, "長.md")]));
      const read = unwrap(await server.activity());

      expect(read).toEqual({ entries: [], problems: 0 });
    });

    test("an integration key cannot report", async () => {
      const server = await open({ files: {} });
      const key = await hooks.integrationKey(server, "早晨排程");

      const reported = await key.report([tooLarge("r1", Date.now(), "錄影.mp4")]);

      expect(failure(reported)).toEqual(new Forbidden());
      expect(unwrap(await server.activity()).entries).toEqual([]);
    });
  });

  describe("keeping the change log (變更紀錄) 90 days", () => {
    const DAY = 24 * 60 * 60 * 1000;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const later = (ms: number) => {
      vi.setSystemTime(Date.now() + ms);
    };

    const cursorNow = async (server: ServerVault): Promise<Cursor> =>
      unwrap(await server.list()).cursor;

    /** The path of each entry of the activity log, newest first. */
    const activityPaths = async (server: ServerVault): Promise<string[]> =>
      unwrap(await server.activity()).entries.map(({ event }) =>
        "path" in event ? event.path : "from" in event ? event.from : event.type,
      );

    test("forgets the changes made more than 90 days ago: a cursor from before them is CursorExpired", async () => {
      const server = await open({ files: {} });
      const beforeA = await cursorNow(server);
      unwrap(await server.create(notePath("a.md"), bytes("一")));
      const afterA = await cursorNow(server);
      later(60 * DAY);
      unwrap(await server.create(notePath("b.md"), bytes("二")));
      later(31 * DAY);

      const fromBefore = await server.changesSince(beforeA);
      const pushingFromBefore = await server.subscribe(beforeA, {
        changes: () => undefined,
        lost: () => undefined,
      });
      const fromAfter = unwrap(await server.changesSince(afterA));

      expect(failure(fromBefore)).toEqual(new CursorExpired(beforeA));
      expect(pushingFromBefore._tag === "Err" ? pushingFromBefore.error._tag : "Ok").toBe(
        "CursorExpired",
      );
      expect(fromAfter.changes.map((event) => event.type)).toEqual(["create"]);
      expect(await activityPaths(server)).toEqual(["b.md"]);
    });

    test("a cursor that missed nothing still follows on once every change it saw is forgotten", async () => {
      const server = await open({ files: {} });
      unwrap(await server.create(notePath("a.md"), bytes("一")));
      const cursor = await cursorNow(server);
      later(91 * DAY);

      const nothingNew = unwrap(await server.changesSince(cursor));
      unwrap(await server.create(notePath("b.md"), bytes("二")));
      const followed = unwrap(await server.changesSince(nothingNew.cursor));

      expect(nothingNew.changes).toEqual([]);
      expect(followed.changes.map((event) => event.type)).toEqual(["create"]);
      expect(await activityPaths(server)).toEqual(["b.md"]);
    });

    test("a problem made more than 90 days ago is neither counted nor read with the problems", async () => {
      const server = await open({ files: { "a.md": "一", "b.md": "一" } });
      unwrap(
        await server.create(notePath("a 衝突副本.md"), bytes("二"), {
          conflictOf: notePath("a.md"),
        }),
      );
      later(60 * DAY);
      unwrap(
        await server.create(notePath("b 衝突副本.md"), bytes("二"), {
          conflictOf: notePath("b.md"),
        }),
      );
      later(31 * DAY);

      const problems = unwrap(await server.activity({ problems: true }));

      expect(
        problems.entries.map(({ event }) =>
          "path" in event ? event.path : "from" in event ? event.from : event.type,
        ),
      ).toEqual(["b 衝突副本.md"]);
      expect(problems.problems).toBe(1);
    });
  });
};
