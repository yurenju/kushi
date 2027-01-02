/** What the tests of the change history (修改紀錄) share: a note on a server, written over some days on two devices and by an agent. */
import { page } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { err, panic, type Result } from "@kushi/core/lib/result/index.ts";
import { decodeUtf8, encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import {
  createMemoryServerVault,
  ServerUnreachable,
  type ServerVault,
} from "@kushi/core/sync/index.ts";
import { browserOnSystem, deviceNameOf } from "@kushi/core/sync/device-name.ts";
import { fakeVaultSource } from "../../adapters/fake-vault-source.ts";
import { kushiServerAdapter } from "../../adapters/kushi-server-vault.ts";
import { renderApp } from "../testing.tsx";
import { copyMark } from "../vault/file-names.ts";

/** Where the clock stands: 2027-01-02 19:40 here. */
export const NOW = new Date(2027, 0, 2, 19, 40);

export const NOTE = "散文/檸檬樹.md";

export const MAC = browserOnSystem({ browser: "Chrome", system: "Mac" });
export const PHONE = deviceNameOf(
  "Kushi",
  browserOnSystem({ browser: "Safari", system: "iPhone" }),
);
/** An integration key (整合金鑰), by its name. */
export const AGENT = "key:Claude";

const FIRST = "陽台上那棵檸檬樹，是搬家時前一個房客留下來的。";
const SHORTER = "陽台上那棵檸檬樹，是前一個房客留下來的。";
const WATER = "乾了才澆。";
const WATER_FIXED = "乾了，才澆。";
const SPRING = "春天的時候它終於長出新芽。";
const DAY_OFF = "那天我請了半天假，就坐在陽台上。";

const text = (...paragraphs: readonly string[]) => paragraphs.join("\n\n");

/** How the note was written: when, on which device, and what it was then, oldest first. */
export const WRITTEN: readonly (readonly [at: Date, by: string, text: string])[] = [
  [new Date(2026, 11, 31, 16, 50), PHONE, FIRST],
  [new Date(2027, 0, 1, 14, 18), MAC, text(FIRST, WATER)],
  // Put aside for a while, and back later.
  [new Date(2027, 0, 1, 14, 31), MAC, text(SHORTER)],
  [new Date(2027, 0, 1, 14, 52), MAC, text(SHORTER, WATER, SPRING)],
  [new Date(2027, 0, 1, 21, 4), AGENT, text(SHORTER, WATER_FIXED, SPRING)],
  [new Date(2027, 0, 2, 19, 39), MAC, text(SHORTER, WATER_FIXED, SPRING, DAY_OFF)],
];

const must = <T>(result: Result<T, unknown>): T =>
  result._tag === "Ok" ? result.value : panic("expected Ok", result.error);

/** The app at `path`, on a server with the note as it was `written`, and `files` beside it. */
export const openHistory = async (
  path = `/history/${NOTE}`,
  options: {
    readonly written?: typeof WRITTEN;
    readonly files?: Readonly<Record<string, string>>;
    readonly hasChangeHistory?: boolean | undefined;
    /** Before the app opens: what else was done on the server. */
    readonly then?: (
      server: ReturnType<typeof createMemoryServerVault>,
      at: (time: Date) => void,
    ) => Promise<void>;
  } = {},
) => {
  const { written = WRITTEN, files = {} } = options;
  const hasChangeHistory = "hasChangeHistory" in options ? options.hasChangeHistory : true;
  let now = NOW.getTime();
  const memory = createMemoryServerVault({ files: {} }, { now: () => now, device: MAC });
  /** Saves `content` in the note as `by` does. */
  const save = async (by: string, content: string) => {
    const as = by.startsWith("key:")
      ? memory.asIntegrationKey(by.slice("key:".length))
      : memory.asDevice(by);
    const file = await as.read(notePath(NOTE));
    return must(
      file._tag === "Ok"
        ? await as.write(notePath(NOTE), encodeUtf8(content), file.value.version)
        : await as.create(notePath(NOTE), encodeUtf8(content)),
    );
  };
  for (const [at, by, content] of written) {
    now = at.getTime();
    await save(by, content);
  }
  await options.then?.(memory, (time) => {
    now = time.getTime();
  });
  now = NOW.getTime();
  for (const [raw, content] of Object.entries(files)) {
    must(await memory.create(notePath(raw), encodeUtf8(content)));
  }
  let isReachable = true;
  const reads: string[] = [];
  const guarded =
    <Args extends readonly unknown[], T>(run: (...args: Args) => Promise<T>) =>
    async (...args: Args) =>
      isReachable ? run(...args) : err(new ServerUnreachable("offline"));
  const server: ServerVault = {
    ...memory,
    list: guarded(memory.list),
    read: guarded(memory.read),
    write: guarded(memory.write),
    history: guarded(memory.history),
    readVersion: guarded((at, id) => {
      reads.push(id);
      return memory.readVersion(at, id);
    }),
    restoreVersion: guarded(memory.restoreVersion),
    activity: guarded(memory.activity),
  };
  const events = new EventTarget();
  const adapter = kushiServerAdapter("日常", server, {
    copyMark,
    events,
    standing: {
      trouble: () => undefined,
      hasChangeHistory: () => hasChangeHistory,
      subscribe: () => () => undefined,
    },
  });
  const app = await renderApp(path, fakeVaultSource({ start: { _tag: "Ready", ...adapter } }), {
    clock: createManualClock(NOW),
  });
  return {
    ...app,
    memory,
    save,
    /** The IDs of the versions read, as they were. */
    reads,
    /** The server cannot be reached from now on, or can again; the device is told. */
    setReachable: (reachable: boolean) => {
      isReachable = reachable;
      events.dispatchEvent(new Event(reachable ? "online" : "offline"));
    },
    /** Time goes on by so many milliseconds, for what is saved from now on. */
    pass: (ms: number) => {
      now += ms;
    },
    textOf: async (raw = NOTE) => must(decodeUtf8(must(await memory.read(notePath(raw))).content)),
  };
};

/** The list: each day's heading, then the lines of each row. */
export const listed = () =>
  [...document.querySelectorAll(".history-list section")].map((day) => [
    day.querySelector("h2")?.textContent,
    ...[...day.querySelectorAll(".history-session")].map((row) =>
      [...row.children].map((line) => line.textContent),
    ),
  ]);

/** What changed, as it reads: [-deleted-], [+added+], and the buttons in it in parentheses. */
export const shown = () =>
  [...document.querySelectorAll(".history-difference > *")].map((row) => {
    if (row instanceof HTMLButtonElement) return `(${row.textContent})`;
    return [...row.childNodes]
      .map((node) => {
        const words = [...node.childNodes]
          .filter((child) => child instanceof Text)
          .map((child) => child.textContent)
          .join("");
        if (node.nodeName === "INS") return `[+${words}+]`;
        return node.nodeName === "DEL" ? `[-${words}-]` : node.textContent;
      })
      .join("");
  });

export const heading = () => page.getByRole("heading", { level: 1 });
export const summary = () =>
  document.querySelector(".history-change .history-header p")?.textContent;
export const button = (name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
/** The row of the list whose time is `time`. */
export const session = (time: string) =>
  page
    .getByRole("navigation", { name: "修改紀錄" })
    .getByRole("button", { name: new RegExp(`^${time}`, "u") });
