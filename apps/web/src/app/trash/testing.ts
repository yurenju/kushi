/** What the tests of the trash page (垃圾桶) share: a vault on a server with files deleted over some days. */
import { page } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { foldersAbove } from "@kushi/core/core/vault/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import {
  createMemoryServerVault,
  ServerUnreachable,
  type ServerVault,
} from "@kushi/core/sync/index.ts";
import { fakeVaultSource } from "../../adapters/fake-vault-source.ts";
import { kushiServerAdapter } from "../../adapters/kushi-server-vault.ts";
import { renderApp } from "../testing.tsx";
import { copyMark } from "../vault/file-names.ts";

/** Where the clock stands: 2026-12-10 09:05 here. */
export const NOW = new Date(2026, 11, 10, 9, 5);

const DAY = 24 * 60 * 60 * 1000;

/** A picture of 2 by 2 pixels. */
export const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2"/></svg>';

/** The files deleted when a test leaves them out, in this order, with how long before `NOW`. */
export const DELETED: readonly (readonly [path: string, text: string, ago: number])[] = [
  ["書/讀書筆記.md", "# 習慣\n\n第三章講的是習慣。", 29.5 * DAY],
  ["生活/房間.canvas", "{}", DAY + 3000],
  ["生活/購物清單.md", "牛奶、雞蛋", DAY + 2000],
  ["未命名.md", "", DAY + 1000],
  ["附件/陽台.svg", SVG, 2000],
  ["未命名.md", "下週要問房東的事，還有 [[想法]]", 1000],
];

/** The app at `path`, on a server with the files `deleted` in its trash, and `files` in the vault. */
export const openTrash = async (
  path = "/trash",
  options: {
    readonly deleted?: typeof DELETED;
    readonly files?: Readonly<Record<string, string>>;
    readonly hasTrashPage?: boolean | undefined;
  } = {},
) => {
  const { deleted = DELETED, files = { "想法.md": "看 [[購物清單]]" } } = options;
  const hasTrashPage = "hasTrashPage" in options ? options.hasTrashPage : true;
  let now = NOW.getTime();
  const memory = createMemoryServerVault({ files: {} }, { now: () => now });
  for (const [raw, text, ago] of deleted) {
    now = NOW.getTime() - ago;
    const made = await memory.create(notePath(raw), encodeUtf8(text));
    if (made._tag === "Err") return panic("a file to delete is made", made.error);
    const gone = await memory.deleteFile(notePath(raw), made.value.version);
    if (gone._tag === "Err") return panic("it is deleted", gone.error);
  }
  // Their folders are gone too, the innermost first.
  const folders = new Set(deleted.flatMap(([raw]) => foldersAbove(notePath(raw))));
  for (const folder of [...folders].toSorted((one, other) => other.length - one.length)) {
    await memory.deleteFolder(folder);
  }
  now = NOW.getTime();
  for (const [raw, text] of Object.entries(files)) {
    const made = await memory.create(notePath(raw), encodeUtf8(text));
    if (made._tag === "Err") return panic("a file is made", made.error);
  }
  let isReachable = true;
  const guarded =
    <Args extends readonly unknown[], T>(run: (...args: Args) => Promise<T>) =>
    async (...args: Args) =>
      isReachable ? run(...args) : err(new ServerUnreachable("offline"));
  const server: ServerVault = {
    ...memory,
    list: guarded(memory.list),
    trash: guarded(memory.trash),
    readTrashed: guarded(memory.readTrashed),
    restoreTrashed: guarded(memory.restoreTrashed),
  };
  const events = new EventTarget();
  const adapter = kushiServerAdapter("日常", server, {
    copyMark,
    events,
    standing: {
      trouble: () => undefined,
      hasTrashPage: () => hasTrashPage,
      subscribe: () => () => undefined,
    },
  });
  const app = await renderApp(path, fakeVaultSource({ start: { _tag: "Ready", ...adapter } }), {
    clock: createManualClock(NOW),
  });
  return {
    ...app,
    memory,
    /** The server cannot be reached from now on, or can again; the device is told. */
    setReachable: (reachable: boolean) => {
      isReachable = reachable;
      events.dispatchEvent(new Event(reachable ? "online" : "offline"));
    },
    /** As `setReachable(false)`, but nothing here knows of it yet. */
    cutOff: () => {
      isReachable = false;
    },
    textOf: async (raw: string) => {
      const read = await memory.read(notePath(raw));
      return read._tag === "Ok" ? new TextDecoder().decode(read.value.content) : undefined;
    },
    /** Restores the last deleted at `raw`, as another device does. */
    restoreElsewhere: async (raw: string) => {
      const listed = await memory.trash();
      const file = listed._tag === "Ok" ? listed.value.find((one) => one.path === raw) : undefined;
      await memory.restoreTrashed((file ?? panic("nothing deleted there")).id);
    },
  };
};

/** Each day of the list: its heading, then the lines of each row. */
export const listed = () =>
  [...document.querySelectorAll(".trash-day")].map((day) => [
    day.querySelector("h2")?.textContent,
    ...[...day.querySelectorAll(".trash-row")].map((row) =>
      [...row.querySelectorAll(".trash-row-name, .trash-row-opening, .trash-row-where")].map(
        (line) => line.textContent,
      ),
    ),
  ]);

/** The names of the files in the list, in its order. */
export const names = () =>
  [...document.querySelectorAll(".trash-row-name")].map((name) => name.textContent);

/** The notice on screen: its text, and the lines under it. */
export const notice = () =>
  [...document.querySelectorAll(".notice-text, .notice li")].map((line) => line.textContent);

export const button = (name: string) => page.getByRole("button", { name, exact: true });
export const box = (name: string) => page.getByRole("checkbox", { name, exact: true });
/** The bar under the list, while files are selected (選取). */
export const bar = () => page.getByRole("group", { name: "選取的檔案" });
