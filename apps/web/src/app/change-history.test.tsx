// The change history (修改紀錄) of a note on a server, on a computer.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import {
  button,
  heading,
  listed,
  MAC,
  NOTE,
  openHistory,
  session,
  shown,
  summary,
} from "./history/testing.ts";
import { treeRow } from "./panes-testing.ts";
import {
  addressOf,
  openCommandPalette,
  paletteRows,
  renderApp,
  runInPalette,
  showFileTreeIn,
  unmountApps,
} from "./testing.tsx";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const noteMenu = () => page.getByRole("button", { name: "這篇筆記的選單" });
const item = (name: string) => page.getByRole("menuitem", { name, exact: true });
const noteText = () =>
  Array.from(document.querySelectorAll(".kushi-line"), (line) => line.textContent).join("\n");

describe("修改紀錄 in the note's ⋯", () => {
  test("opens the changes of the newest time of writing, and Back returns to the note", async () => {
    const { router } = await openHistory(`/n/${NOTE}`);
    await expect.poll(noteText).toContain("半天假");
    await userEvent.click(noteMenu());
    await userEvent.click(item("修改紀錄"));

    await expect.element(heading()).toHaveTextContent("1 月 2 日 19:39");
    await expect.poll(summary).toBe("Mac 上的 Chrome · 加了 16 字");
    expect(addressOf(router)).toBe(`/history/${NOTE}`);
    await expect.poll(shown).toEqual(["(3 段沒有改)", "[+那天我請了半天假，就坐在陽台上。+]"]);

    await userEvent.click(session("21:04"));
    await expect.element(heading()).toHaveTextContent("1 月 1 日 21:04");
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
  });

  test("is in the command palette too", async () => {
    await openHistory(`/n/${NOTE}`);
    await expect.poll(noteText).toContain("半天假");
    await openCommandPalette();
    expect(paletteRows()).toContain("修改紀錄");
  });

  test.each([false, undefined])(
    "is not there on a server that does not say who made a version (%s), and the address leads to none",
    async (hasChangeHistory) => {
      await openHistory(`/n/${NOTE}`, { hasChangeHistory });
      await expect.poll(noteText).toContain("半天假");
      await userEvent.click(noteMenu());
      await expect.element(item("搬移到…")).toBeVisible();
      expect(item("修改紀錄").query()).toBeNull();
    },
  );

  test("its address goes back to / for a vault on this computer, and on an old server", async () => {
    const vault = createMemoryVault({ name: "日記本", files: { [NOTE]: "檸檬樹" } });
    const local = await renderApp(
      `/history/${NOTE}`,
      fakeVaultSource({ start: { _tag: "Ready", vault } }),
    );
    await expect.poll(() => addressOf(local.router)).toBe("/");
    unmountApps();
    const old = await openHistory(undefined, { hasChangeHistory: false });
    await expect.poll(() => addressOf(old.router)).toBe("/");
  });
});

describe("the list", () => {
  test("has a row for each time of writing, by day, with who wrote and how much", async () => {
    await openHistory();
    await expect.poll(listed).toEqual([
      ["今天 · 1 月 2 日", ["19:39（現在）", "Mac 上的 Chrome", "加了 16 字"]],
      [
        "昨天 · 1 月 1 日",
        ["21:04", "整合金鑰「Claude」", "加了 1 字"],
        ["14:18–14:52", "Mac 上的 Chrome", "加了 18 字，刪了 3 字"],
      ],
      ["2026 年 12 月 31 日", ["16:50", "Kushi · iPhone 上的 Safari", "加了 23 字"]],
    ]);
  });

  test("splits a time of writing into its versions, and puts them away again", async () => {
    await openHistory();
    await userEvent.click(button("分成 3 個版本看"));
    await expect
      .poll(() => listed()[1]?.slice(2))
      .toEqual([
        ["14:18–14:52", "Mac 上的 Chrome", "加了 18 字，刪了 3 字"],
        ["14:52", "加了 18 字"],
        ["14:31", "刪了 8 字"],
        ["14:18", "加了 5 字"],
      ]);
    // What was there in between is seen only there.
    await userEvent.click(session("14:31"));
    await expect
      .poll(shown)
      .toEqual(["陽台上那棵檸檬樹，是[-搬家時-]前一個房客留下來的。", "[-乾了才澆。-]"]);
    await userEvent.click(button("收起"));
    expect(listed()[1]).toHaveLength(3);
  });

  test("reads what a row needs only once it is in sight", async () => {
    await page.viewport(1000, 400);
    const written = Array.from(
      { length: 40 },
      (_, index) =>
        [
          new Date(2026, 11, 1 + Math.floor(index / 2), 8 + (index % 2) * 2),
          MAC,
          `${"甲".repeat(index)}乙`,
        ] as const,
    );
    const { reads } = await openHistory(undefined, { written });
    await expect.poll(() => listed()[0]?.[1]?.[2]).toBe("加了 1 字");
    expect(new Set(reads).size).toBeLessThan(15);
    await page.viewport(1280, 800);
  });
});

describe("what changed", () => {
  test("of a time of writing is between what was before it and its last version", async () => {
    await openHistory();
    await userEvent.click(session("14:18–14:52"));
    await expect.element(heading()).toHaveTextContent("1 月 1 日 14:18–14:52");
    await expect
      .poll(shown)
      .toEqual([
        "陽台上那棵檸檬樹，是[-搬家時-]前一個房客留下來的。",
        "[+乾了才澆。+]",
        "[+春天的時候它終於長出新芽。+]",
      ]);
    expect(session("14:18–14:52").element().getAttribute("aria-current")).toBe("true");
  });

  test("is compared with now by 和現在比, which the newest does not have", async () => {
    const { router } = await openHistory();
    await expect.element(heading()).toHaveTextContent("1 月 2 日 19:39");
    expect(button("和現在比").query()).toBeNull();
    await userEvent.click(session("21:04"));
    await userEvent.click(button("和現在比"));
    await expect.poll(summary).toBe("整合金鑰「Claude」 · 從這一版到現在，加了 16 字");
    expect(shown()).toEqual(["(3 段沒有改)", "[+那天我請了半天假，就坐在陽台上。+]"]);
    expect(router.state.location.search).toMatchObject({ against: "now" });
    await userEvent.click(button("和前一次比"));
    await expect
      .poll(shown)
      .toEqual([
        "陽台上那棵檸檬樹，是前一個房客留下來的。",
        "乾了[+，+]才澆。",
        "春天的時候它終於長出新芽。",
      ]);
  });

  test("shows the paragraphs that did not change once they are asked for, with the focus on the first", async () => {
    await openHistory();
    await userEvent.click(button("3 段沒有改"));
    expect(shown()).toEqual([
      "陽台上那棵檸檬樹，是前一個房客留下來的。",
      "乾了，才澆。",
      "春天的時候它終於長出新芽。",
      "[+那天我請了半天假，就坐在陽台上。+]",
    ]);
    expect(document.activeElement?.textContent).toBe("陽台上那棵檸檬樹，是前一個房客留下來的。");
  });

  test("is said to a screen reader, which is not copied with it", async () => {
    await openHistory();
    await userEvent.click(session("14:18–14:52"));
    await expect.poll(() => shown().length).toBe(3);
    const view = document.querySelector(".history-difference");
    expect(view?.querySelector("p")?.textContent).toBe(
      "陽台上那棵檸檬樹，是刪除「搬家時」前一個房客留下來的。",
    );
    getSelection()?.selectAllChildren(view?.querySelector("p") ?? document.body);
    expect(getSelection()?.toString()).toBe("陽台上那棵檸檬樹，是搬家時前一個房客留下來的。");
  });

  test("is all of the note for its first version, and the only one", async () => {
    await openHistory(undefined, { written: [[new Date(2027, 0, 2, 9, 5), MAC, "一段\n\n兩段"]] });
    await expect.poll(shown).toEqual(["[+一段+]", "[+兩段+]"]);
    expect(listed()).toEqual([
      ["今天 · 1 月 2 日", ["09:05（現在）", "Mac 上的 Chrome", "加了 4 字"]],
    ]);
  });

  test("says when nothing differs, and when only white space does", async () => {
    const at = (hour: number) => new Date(2027, 0, 2, hour);
    await openHistory(undefined, {
      written: [
        [at(8), MAC, "一段"],
        [at(10), MAC, "兩段"],
        [at(12), MAC, "一段"],
        [at(14), MAC, "一段\n"],
        [at(16), MAC, "一段\n\n\n"],
      ],
    });
    await expect.poll(summary).toBe("Mac 上的 Chrome · 只有空白或空行不同");
    await userEvent.click(session("08:00"));
    await userEvent.click(button("和現在比"));
    await expect.poll(summary).toBe("Mac 上的 Chrome · 從這一版到現在，只有空白或空行不同");
    await userEvent.click(session("12:00"));
    await expect.poll(summary).toBe("Mac 上的 Chrome · 加了 2 字，刪了 2 字");
  });
});

describe("the note as it is now", () => {
  test("has what was typed just before in it", async () => {
    await openHistory(`/n/${NOTE}`);
    await expect.poll(noteText).toContain("半天假");
    document.querySelector<HTMLElement>(".kushi-editor-text")?.focus();
    await userEvent.keyboard("{Control>}{End}{/Control}然後呢？");
    await runInPalette("修改紀錄");
    await expect.poll(() => shown().at(-1)).toContain("然後呢？");
  });

  test("is read again once the person comes back", async () => {
    const { save, pass } = await openHistory();
    await expect.poll(() => listed()[0]).toHaveLength(2);
    pass(60 * 60 * 1000);
    await save("key:Claude", "重寫。");
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => listed()[0]).toHaveLength(3);
    await expect.element(heading()).toHaveTextContent("1 月 2 日 20:40");
  });
});

describe("修改紀錄 in the activity log (活動紀錄)", () => {
  const ofNote = (name = "檸檬樹") =>
    page.getByRole("link", { name: `「${name}」的修改紀錄`, exact: true });

  test("opens the time of writing the entry is in, and Back returns to the log", async () => {
    const { router } = await openHistory("/activity");
    // 19:39, 21:04, then 14:52, 14:31 and 14:18; the first is 建立.
    await expect.poll(() => ofNote().all().length).toBe(5);
    await userEvent.click(ofNote().nth(3));
    await expect.element(heading()).toHaveTextContent("1 月 1 日 14:18–14:52");
    await expect.poll(shown).toHaveLength(3);
    router.history.back();
    await expect.element(heading()).toHaveTextContent("活動紀錄");
  });

  test("follows the note to where it is now", async () => {
    await openHistory("/activity", {
      then: async (server) => {
        await server.move(notePath(NOTE), notePath("散文/樹.md"), { links: "rewrite" });
        await server.createFolder(notePath("封存"));
        await server.move(notePath("散文"), notePath("封存/散文"), { links: "rewrite" });
      },
    });
    await userEvent.click(ofNote("樹").nth(1));
    await expect.element(heading()).toHaveTextContent("1 月 1 日 21:04");
    await expect.poll(summary).toBe("整合金鑰「Claude」 · 加了 1 字");
  });

  test("is not there for a note deleted, nor on a server that does not say who made a version", async () => {
    await openHistory("/activity", {
      then: async (server) => {
        const read = await server.read(notePath(NOTE));
        if (read._tag === "Ok") await server.deleteFile(notePath(NOTE), read.value.version);
      },
    });
    await expect.element(page.getByText("在垃圾桶裡", { exact: false })).toBeVisible();
    expect(ofNote().all()).toHaveLength(0);
    unmountApps();
    await openHistory("/activity", { hasChangeHistory: false });
    await expect.element(page.getByText("改了", { exact: false }).first()).toBeVisible();
    expect(ofNote().all()).toHaveLength(0);
  });

  test("says that no version is of that entry, and shows none", async () => {
    await openHistory(`/history/${NOTE}?by=device:nobody&saved=5`);
    await expect.element(page.getByText(/^伺服器沒有活動紀錄那一筆的版本/u)).toBeVisible();
    expect(shown()).toEqual([]);
    expect(document.querySelector('.history-list [aria-current="true"]')).toBeNull();
    await userEvent.click(session("21:04"));
    await expect.poll(shown).toHaveLength(3);
  });
});

describe("when it cannot be read", () => {
  test("says so offline, with 再試一次, and reads once the server is reached again", async () => {
    const { setReachable } = await openHistory(`/n/${NOTE}`);
    await expect.poll(noteText).toContain("半天假");
    setReachable(false);
    await userEvent.click(noteMenu());
    await userEvent.click(item("修改紀錄"));
    await expect.element(page.getByText("離線時看不到修改紀錄。")).toBeVisible();
    await userEvent.click(button("再試一次"));
    await expect.element(page.getByText("離線時看不到修改紀錄。")).toBeVisible();
    setReachable(true);
    await expect.element(heading()).toHaveTextContent("1 月 2 日 19:39");
  });

  test("keeps what was read when that happens halfway", async () => {
    const { setReachable } = await openHistory();
    await expect.poll(shown).toHaveLength(2);
    setReachable(false);
    await userEvent.click(session("21:04"));
    // Read for the list already.
    await expect.poll(shown).toHaveLength(3);
  });

  test("goes away with the note, deleted from here", async () => {
    showFileTreeIn("日常");
    const { router } = await openHistory();
    await expect.poll(shown).toHaveLength(2);
    await userEvent.click(treeRow("散文"));
    await userEvent.click(treeRow("檸檬樹"), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: /^刪除/u }));
    await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "刪除" }));
    await expect.poll(() => addressOf(router)).toBe("/");
    expect(document.querySelector(".history-page")).toBeNull();
  });

  test("says that the note is gone, and that a version is not there", async () => {
    await openHistory("/history/沒有這篇.md");
    await expect.element(page.getByText(/^這裡已經沒有這篇筆記了/u)).toBeVisible();
    unmountApps();
    await openHistory(`/history/${NOTE}?version=none`);
    await expect.element(page.getByText("這篇筆記的修改紀錄裡沒有這一次。")).toBeVisible();
    expect(listed()).toHaveLength(3);
  });
});
