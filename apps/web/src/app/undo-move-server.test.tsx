// 復原 of renames and moves in a vault on a Kushi server: on the notice, and
// on the entries of the activity log (活動紀錄), whoever made them.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { kushiServerAdapter } from "../adapters/kushi-server-vault.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import {
  createMemoryServerVault,
  ServerUnreachable,
  type ServerVault,
} from "@kushi/core/sync/index.ts";
import { addressOf, renderApp, showFileTreeIn, unmountApps } from "./testing.tsx";
import { copyMark } from "./vault/file-names.ts";

beforeEach(() => showFileTreeIn("日記本"));
afterEach(() => {
  unmountApps();
});

const NOW = new Date(2026, 11, 10, 9, 5);

/** An app at `path` on a vault of a server that can be made unreachable. */
const open = async (
  path: string,
  files: Readonly<Record<string, string>>,
  before: (agent: ServerVault) => Promise<unknown> = async () => undefined,
) => {
  let now = NOW.getTime() - 60_000;
  const memory = createMemoryServerVault({ files }, { now: () => (now += 1_000) });
  const agent = memory.asIntegrationKey("整理筆記");
  await before(agent);
  let isReachable = true;
  let held: Promise<void> | undefined;
  const offline = async () => err(new ServerUnreachable("offline"));
  const server: ServerVault = {
    ...memory,
    list: async () => (isReachable ? memory.list() : offline()),
    activity: async (query) => {
      await held;
      return isReachable ? memory.activity(query) : offline();
    },
    move: async (...args) => (isReachable ? memory.move(...args) : offline()),
  };
  const events = new EventTarget();
  const adapter = kushiServerAdapter("日記本", server, { copyMark, events });
  const app = await renderApp(path, fakeVaultSource({ start: { _tag: "Ready", ...adapter } }), {
    clock: createManualClock(NOW),
  });
  return {
    ...app,
    memory,
    agent,
    /** Holds every reading of the log from now on, until what it gives is called. */
    holdLog: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      held = promise;
      return resolve;
    },
    setReachable: (to: boolean) => {
      isReachable = to;
      events.dispatchEvent(new Event(to ? "online" : "offline"));
    },
  };
};

const must = <T,>(result: { _tag: "Ok"; value: T } | { _tag: "Err"; error: unknown }): T =>
  result._tag === "Ok" ? result.value : panic("expected Ok", result.error);
const moveOn = async (server: ServerVault, from: string, to: string) =>
  must(await server.move(notePath(from), notePath(to), { links: "rewrite" }));
const textOn = async (server: ServerVault, path: string) => {
  const read = await server.read(notePath(path));
  return read._tag === "Ok" ? new TextDecoder().decode(read.value.content) : undefined;
};

const noticeText = () =>
  Array.from(document.querySelectorAll(".notice-text"), (notice) => notice.textContent).join("");
const noticeButton = (name: string) => page.getByRole("status").getByRole("button", { name });
/** Each entry of the log: what it says, and whether it can be undone. */
const entries = () =>
  [...document.querySelectorAll(".activity-entry")].map((entry) => [
    entry.querySelector(".activity-what")?.textContent,
    entry.querySelector("button") !== null,
  ]);
const entry = (text: string) => page.getByRole("listitem").filter({ hasText: text });
const undoOf = (text: string) => entry(text).getByRole("button", { name: "復原" });

const FILES = { "a.md": "[[想法]]\n", "想法.md": "想\n", "專案/計畫.md": "" };

test("the notice's 復原 renames it back on the server", async () => {
  const { memory } = await open("/", FILES);
  await userEvent.click(page.getByRole("treeitem", { name: "想法", exact: true }));
  await userEvent.keyboard("{F2}靈感{Enter}");
  await expect.poll(noticeText).toBe("已改名為「靈感」。更新了 1 篇筆記的連結。");
  await userEvent.click(noticeButton("復原"));
  await expect.poll(noticeText).toBe("已改回「想法」。");
  expect(await textOn(memory, "a.md")).toBe("[[想法]]\n");
  expect(await textOn(memory, "想法.md")).toBe("想\n");
});

test("the notice's 復原 leaves alone what an agent put there since", async () => {
  const { memory, agent } = await open("/", FILES);
  await userEvent.click(page.getByRole("treeitem", { name: "想法", exact: true }));
  await userEvent.keyboard("{F2}靈感{Enter}");
  await expect.element(noticeButton("復原")).toBeVisible();
  await moveOn(agent, "靈感.md", "點子.md");
  must(await agent.create(notePath("靈感.md"), encodeUtf8("別的")));
  await userEvent.click(noticeButton("復原"));
  await expect.poll(noticeText).toBe("「靈感」沒有改回「想法」。找不到它，可能被刪除或移動了。");
  expect(await textOn(memory, "靈感.md")).toBe("別的");
  expect(await textOn(memory, "想法.md")).toBeUndefined();
});

describe("復原 in the activity log", () => {
  test("pressed while older entries are being read: they show all the same", async () => {
    const { holdLog } = await open("/activity", FILES, async (agent) => {
      for (let n = 0; n < 60; n += 1) {
        must(await agent.create(notePath(`新/${n}.md`), encodeUtf8("")));
      }
      await moveOn(agent, "想法.md", "靈感.md");
    });
    const older = page.getByRole("button", { name: "顯示更早的紀錄" });
    await expect.element(older).toBeVisible();
    const release = holdLog();
    await userEvent.click(older);
    await userEvent.click(undoOf("把 想法.md 改名成 靈感.md"));
    release();
    await expect.poll(noticeText).toBe("已改回「想法」。");
    // Two renames, the 60 notes and their folder.
    await expect.poll(() => entries().length).toBe(63);
    await expect.element(older).not.toBeInTheDocument();
  });

  test("a rename an agent made: the last of two first, then the one before; each undo an entry of its own", async () => {
    const { memory } = await open("/activity", FILES, async (agent) => {
      await moveOn(agent, "想法.md", "靈感.md");
      await moveOn(agent, "靈感.md", "點子.md");
    });
    const [second, first] = [
      "把 靈感.md 改名成 點子.md，並更新了 1 篇筆記裡的連結",
      "把 想法.md 改名成 靈感.md，並更新了 1 篇筆記裡的連結",
    ];
    await expect.poll(entries).toEqual([
      [second, true],
      [first, false],
    ]);

    await userEvent.click(undoOf(second));

    await expect.poll(noticeText).toBe("已改回「靈感」。");
    await expect.poll(entries).toEqual([
      ["把 點子.md 改名成 靈感.md，並更新了 1 篇筆記裡的連結", true],
      [second, false],
      [first, true],
    ]);
    expect(await textOn(memory, "a.md")).toBe("[[靈感]]\n");
    // The button is gone, and the focus stays at its entry.
    await expect.element(entry(second)).toHaveFocus();

    await userEvent.click(undoOf(first));
    await expect.poll(noticeText).toBe("已改回「想法」。");
    await expect.poll(() => textOn(memory, "a.md")).toBe("[[想法]]\n");
  });

  test("a folder moved goes back", async () => {
    const { memory } = await open("/activity", FILES, (agent) =>
      moveOn(agent, "專案", "封存/專案"),
    );
    await userEvent.click(undoOf("把目錄 專案 搬到 封存/專案"));
    await expect.poll(noticeText).toBe("已搬回最上層。");
    expect(await textOn(memory, "專案/計畫.md")).toBe("");
  });

  test("the note open beside goes back to its address", async () => {
    const { router, agent } = await open("/n/想法.md", FILES);
    await moveOn(agent, "專案/計畫.md", "專案/規劃.md");
    await userEvent.click(page.getByRole("treeitem", { name: "想法", exact: true }));
    await userEvent.keyboard("{F2}靈感{Enter}");
    await expect.poll(() => addressOf(router)).toBe("/n/靈感.md");
    await router.navigate({ to: "/activity" });
    await userEvent.click(undoOf("把 想法.md 改名成 靈感.md"));
    await expect.poll(noticeText).toBe("已改回「想法」。");
    // Further back in the history, it is where it is now.
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/n/想法.md");
  });

  test("one moved again since the log was read is left alone, and the log shows it", async () => {
    const { memory, agent } = await open("/activity", FILES, (each) =>
      moveOn(each, "想法.md", "靈感.md"),
    );
    await expect.element(undoOf("把 想法.md 改名成 靈感.md")).toBeVisible();
    await moveOn(agent, "靈感.md", "點子.md");
    must(await agent.create(notePath("靈感.md"), encodeUtf8("別的")));
    await userEvent.click(undoOf("把 想法.md 改名成 靈感.md"));
    await expect.poll(noticeText).toBe("「靈感」沒有改回「想法」。找不到它，可能被刪除或移動了。");
    expect(noticeButton("再試一次").query()).toBeNull();
    expect(await textOn(memory, "靈感.md")).toBe("別的");
    await expect.poll(() => entries().map(([, canUndo]) => canUndo)).toEqual([false, true, false]);
  });

  test("offline it is off and says why; back online it can be pressed", async () => {
    const { setReachable, memory } = await open("/activity", FILES, (agent) =>
      moveOn(agent, "想法.md", "靈感.md"),
    );
    const undo = undoOf("把 想法.md 改名成 靈感.md");
    await expect.element(undo).toBeEnabled();
    setReachable(false);
    await expect.element(undo).toHaveAttribute("aria-disabled", "true");
    await expect.element(undo).toHaveAccessibleDescription(/離線時無法改名/);
    await expect.element(entry("靈感.md").getByText("離線時無法改名")).toBeVisible();
    await userEvent.click(undo, { force: true });
    expect(await textOn(memory, "靈感.md")).toBe("想\n");
    setReachable(true);
    await expect.element(undo).not.toHaveAttribute("aria-disabled");
    await userEvent.click(undo);
    await expect.poll(noticeText).toBe("已改回「想法」。");
  });

  test("the notice's 復原 offline says why, and can be tried again", async () => {
    const { setReachable } = await open("/", FILES);
    await userEvent.click(page.getByRole("treeitem", { name: "想法", exact: true }));
    await userEvent.keyboard("{F2}靈感{Enter}");
    await expect.element(noticeButton("復原")).toBeVisible();
    setReachable(false);
    await userEvent.click(noticeButton("復原"));
    await expect.poll(noticeText).toBe("「靈感」沒有改回「想法」。離線時無法改名。");
    setReachable(true);
    await expect
      .poll(async () => {
        await userEvent.click(noticeButton("再試一次"));
        return noticeText();
      })
      .toMatch(/^(正在改回|已改回)「想法」/);
    await expect.poll(noticeText).toBe("已改回「想法」。");
  });
});
