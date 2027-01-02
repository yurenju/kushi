// The trash page (垃圾桶), on a vault of a memory server opened as the app
// opens one on a Kushi server: from the vault menu to a file back in its place.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import {
  addressOf,
  chooseInVaultMenu,
  openCommandPalette,
  paletteRows,
  renderApp,
  unmountApps,
  vaultMenuButton,
} from "./testing.tsx";
import { bar, box, button, listed, names, notice, openTrash, SVG } from "./trash/testing.ts";

afterEach(() => {
  unmountApps();
});

/** The row of the file called `name` with `words` under it. */
const row = (name: string, words: string) =>
  page.getByRole("link", { name, exact: true }).filter({ hasText: words });
const shownText = () =>
  Array.from(document.querySelectorAll(".trashed-file .kushi-line"), (line) => line.textContent);

describe("the way in", () => {
  test("垃圾桶 in the vault menu opens the list, a file in it is looked at and restored", async () => {
    const { router, memory, textOf } = await openTrash("/");
    await chooseInVaultMenu("垃圾桶");
    await expect.element(page.getByRole("heading", { name: "垃圾桶", level: 1 })).toBeVisible();
    expect(addressOf(router)).toBe("/trash");

    await userEvent.click(row("未命名", "下週要問房東的事"));
    await expect.poll(shownText).toEqual(["下週要問房東的事，還有 [[想法]]"]);
    await expect.poll(() => addressOf(router)).toMatch(/^\/trash\/.+/);
    await expect
      .element(page.getByText("12 月 10 日 09:04 從最上層刪除，剩 30 天。"))
      .toBeVisible();

    await userEvent.click(button("還原"));
    await expect.poll(notice).toEqual(["已還原「未命名」到最上層。"]);
    expect(addressOf(router)).toBe("/trash");
    expect(await textOf("未命名.md")).toBe("下週要問房東的事，還有 [[想法]]");
    const left = await memory.trash();
    expect(left._tag === "Ok" && left.value.length).toBe(5);

    await userEvent.click(button("打開"));
    await expect.poll(() => addressOf(router)).toBe("/n/未命名.md");
  });

  test.each([["false", false] as const, ["unknown", undefined] as const])(
    "the menu and the commands have no 垃圾桶 where that the server has one is %s",
    async (_, hasTrashPage) => {
      await openTrash("/", { hasTrashPage });
      await userEvent.click(vaultMenuButton());
      await expect.element(page.getByRole("menuitem", { name: "活動紀錄" })).toBeVisible();
      expect(page.getByRole("menuitem", { name: "垃圾桶" }).query()).toBeNull();
      await userEvent.keyboard("{Escape}");
      await openCommandPalette();
      expect(paletteRows()).not.toContain("垃圾桶");
    },
  );

  test("its address leads to / on a server too old, and for a vault on this computer", async () => {
    const old = await openTrash("/trash", { hasTrashPage: false });
    await expect.poll(() => addressOf(old.router)).toBe("/");
    unmountApps();
    const vault = createMemoryVault({ name: "筆記庫", files: { "想法.md": "" } });
    const { router } = await renderApp(
      "/trash",
      fakeVaultSource({ start: { _tag: "Ready", vault } }),
    );
    await expect.poll(() => addressOf(router)).toBe("/");
  });

  test("the entry of a deletion in the activity log leads to it", async () => {
    const { router } = await openTrash("/activity");
    await userEvent.click(page.getByRole("link", { name: "垃圾桶" }).first());
    await expect.poll(() => addressOf(router)).toBe("/trash");
  });
});

describe("the list", () => {
  test("has the deleted files by day, the last deleted first, each with its first words", async () => {
    await openTrash();
    await expect
      .element(page.getByText("「日常」裡刪除的檔案，留 30 天，之後永久刪除。"))
      .toBeVisible();
    await expect.poll(listed).toEqual([
      [
        "今天 · 12 月 10 日",
        ["未命名", "下週要問房東的事，還有 想法", "最上層 · 09:04 刪除 · 剩 30 天"],
        ["陽台.svg", "附件 · 09:04 刪除 · 剩 30 天"],
      ],
      [
        "昨天 · 12 月 9 日",
        ["未命名", "空白的筆記", "最上層 · 09:04 刪除 · 剩 29 天"],
        ["購物清單", "牛奶、雞蛋", "生活 · 09:04 刪除 · 剩 29 天"],
        ["房間.canvas", "生活 · 09:04 刪除 · 剩 29 天"],
      ],
      ["11 月 10 日", ["讀書筆記", "習慣", "書 · 21:05 刪除 · 剩不到一天"]],
    ]);
  });

  test("restores a file at once, its folder too, and a link to it leads there again", async () => {
    const { router, textOf } = await openTrash();
    await expect.element(button("還原「購物清單」")).toBeVisible();
    button("還原「購物清單」").element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(notice).toEqual(["已還原「購物清單」到「生活」。"]);
    expect(await textOf("生活/購物清單.md")).toBe("牛奶、雞蛋");
    expect(names()).not.toContain("購物清單");
    // The next row has the focus, for the keyboard to go on from.
    await expect.element(page.getByRole("link", { name: "房間.canvas" })).toHaveFocus();

    await userEvent.click(page.getByRole("navigation", { name: "筆記清單" }).getByText("想法"));
    const link = page.getByRole("main").getByText("購物清單", { exact: true });
    await expect.element(link).toBeVisible();
    await userEvent.click(link, { modifiers: ["ControlOrMeta"] });
    await expect.poll(() => addressOf(router)).toBe("/n/生活/購物清單.md");
  });

  test("a file whose name is taken is restored beside it, and the notice says so", async () => {
    const { textOf } = await openTrash("/trash", { files: { "生活/購物清單.md": "新的" } });
    await userEvent.click(button("還原「購物清單」"));
    await expect
      .poll(notice)
      .toEqual(["已還原成「購物清單 2」，因為「生活」裡已經有「購物清單」。"]);
    expect(await textOf("生活/購物清單.md")).toBe("新的");
    expect(await textOf("生活/購物清單 2.md")).toBe("牛奶、雞蛋");
  });

  test("says so when a file was where the folder is to be, and keeps the one deleted", async () => {
    await openTrash("/trash", { files: { 生活: "一個檔案" } });
    await userEvent.click(button("還原「購物清單」"));
    await expect
      .poll(notice)
      .toEqual([
        "沒有還原「購物清單」，它還在垃圾桶裡，因為原本的目錄「生活」的位置現在是一個檔案。",
      ]);
    expect(names()).toContain("購物清單");
  });

  test("a file restored elsewhere meanwhile is said to be gone, and leaves the list", async () => {
    const { restoreElsewhere } = await openTrash();
    await expect.element(button("還原「購物清單」")).toBeVisible();
    await restoreElsewhere("生活/購物清單.md");
    await userEvent.click(button("還原「購物清單」"));
    await expect
      .poll(notice)
      .toEqual(["「購物清單」已經不在垃圾桶裡，可能已經還原，或超過了 30 天。"]);
    await expect.poll(names).not.toContain("購物清單");
  });

  test("says when there is nothing in it", async () => {
    await openTrash("/trash", { deleted: [] });
    await expect.element(page.getByText("垃圾桶是空的。")).toBeVisible();
    expect(button("選取").query()).toBeNull();
  });
});

describe("several at once (選取)", () => {
  const FOLDER = [
    ["旅行/行程.md", "三天", 3000],
    ["旅行/京都/第一天.md", "錦市場", 3000],
    ["旅行/京都/第二天.md", "嵐山", 3000],
    ["別的.md", "不要", 1000],
  ] as const;

  test("a deleted folder is restored as it was with its files selected", async () => {
    const { textOf } = await openTrash("/trash", { deleted: FOLDER });
    await userEvent.click(button("選取"));
    await expect.element(bar().getByText("選了 0 個")).toBeVisible();
    await expect.element(bar().getByRole("button", { name: "還原" })).toBeDisabled();
    await userEvent.click(button("全選"));
    await userEvent.click(box("別的"));
    await expect.element(bar().getByText("選了 3 個")).toBeVisible();
    await userEvent.click(bar().getByRole("button", { name: "還原" }));
    await expect.poll(notice).toEqual(["已還原 3 個檔案。"]);
    expect(names()).toEqual(["別的"]);
    expect(bar().query()).toBeNull();
    await expect.element(page.getByRole("heading", { name: "垃圾桶", level: 1 })).toHaveFocus();
    expect(await textOf("旅行/行程.md")).toBe("三天");
    expect(await textOf("旅行/京都/第一天.md")).toBe("錦市場");
    expect(await textOf("旅行/京都/第二天.md")).toBe("嵐山");
  });

  test("those that cannot be restored stay selected, and the notice says why", async () => {
    await openTrash("/trash", {
      deleted: FOLDER,
      files: { "旅行/京都": "一個檔案", "別的.md": "" },
    });
    await userEvent.click(button("選取"));
    await userEvent.click(button("全選"));
    await userEvent.click(bar().getByRole("button", { name: "還原" }));
    await expect
      .poll(notice)
      .toEqual([
        "已還原 2 個檔案。",
        "有 2 個沒有還原，因為原本目錄的位置現在是一個檔案。",
        "已經有「別的」，所以還原的檔案叫「別的 2」。",
      ]);
    expect(names()).toEqual(["第二天", "第一天"]);
    await expect.element(box("第一天")).toBeChecked();
    await expect.element(box("第二天")).toBeChecked();
    await expect.element(bar().getByText("選了 2 個")).toBeVisible();
  });
});

describe("looking at one", () => {
  const open = async (name: string, options?: Parameters<typeof openTrash>[1]) => {
    const app = await openTrash("/trash", options);
    await userEvent.click(page.getByRole("link", { name, exact: true }).first());
    await expect.element(button("還原")).toBeVisible();
    return app;
  };

  test("a note cannot be typed in, and its links lead on", async () => {
    const { router, textOf } = await open("未命名");
    await expect.poll(shownText).toEqual(["下週要問房東的事，還有 [[想法]]"]);
    await userEvent.click(page.getByText(/^下週要問房東的事/));
    await userEvent.keyboard("改");
    expect(shownText()).toEqual(["下週要問房東的事，還有 [[想法]]"]);
    await userEvent.click(page.getByRole("main").getByText("想法", { exact: true }));
    await expect.poll(() => addressOf(router)).toBe("/n/想法.md");
    expect(await textOf("未命名.md")).toBeUndefined();
  });

  test("an image is drawn", async () => {
    await open("陽台.svg");
    const image = page.getByRole("img", { name: "陽台.svg" });
    await expect.element(image).toBeVisible();
    await expect
      .poll(() => {
        const element = image.element();
        return element instanceof HTMLImageElement ? element.naturalWidth : 0;
      })
      .toBe(2);
    expect(SVG).toContain("svg");
  });

  test("a canvas says it can be seen once restored", async () => {
    await open("房間.canvas");
    await expect.element(page.getByText("Canvas 要還原之後才能看。")).toBeVisible();
  });

  test("垃圾桶 above it leads back to the list", async () => {
    const { router } = await open("購物清單");
    const path = page.getByRole("navigation", { name: "麵包屑" });
    await expect.element(path).toHaveTextContent("垃圾桶 / 購物清單");
    await userEvent.click(path.getByRole("link", { name: "垃圾桶" }));
    await expect.poll(() => addressOf(router)).toBe("/trash");
  });

  test("one that is not there any more says so, and leads back to the list", async () => {
    const { router } = await openTrash("/trash/nothing");
    await expect.element(page.getByText(/^這個檔案已經不在垃圾桶裡/)).toBeVisible();
    await userEvent.click(page.getByRole("link", { name: "回到垃圾桶" }));
    await expect.poll(() => addressOf(router)).toBe("/trash");
  });
});

describe("offline", () => {
  test("says why there is no list, and shows it once it can be read", async () => {
    const { cutOff, setReachable, router } = await openTrash("/");
    await expect.element(vaultMenuButton()).toBeVisible();
    cutOff();
    await chooseInVaultMenu("垃圾桶");
    await expect
      .element(page.getByText("離線時看不到垃圾桶，因為刪除的檔案只存在伺服器上。"))
      .toBeVisible();
    await userEvent.click(button("再試一次"));
    await expect.element(button("再試一次")).toBeVisible();
    setReachable(true);
    await expect.poll(() => names().length).toBe(6);
    expect(addressOf(router)).toBe("/trash");
  });

  test("gone offline with the list on screen, nothing can be restored and it says why", async () => {
    const { setReachable } = await openTrash();
    await expect.element(button("還原「購物清單」")).toBeEnabled();
    setReachable(false);
    await expect.element(page.getByText("離線時不能還原。")).toBeVisible();
    await expect.element(button("還原「購物清單」")).toBeDisabled();
    await expect
      .element(button("還原「購物清單」"))
      .toHaveAccessibleDescription("離線時不能還原。");
    setReachable(true);
    await expect.element(button("還原「購物清單」")).toBeEnabled();
  });
});
