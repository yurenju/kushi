// 今天 with no folder for the daily notes, or one gone from the vault; and on a phone.
import { act } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { VaultAccessFailed } from "@kushi/core/core/vault/index.ts";
import { err } from "@kushi/core/lib/result/index.ts";
import { inChromium } from "../editor/view/testing.ts";
import { openAppOn, taskTitles } from "./tasks/testing.ts";
import { editor } from "./typing-testing.ts";
import {
  addressOf,
  comeBack,
  emulateTouchScreen,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import {
  DAY,
  diary,
  editorText,
  entry,
  filesOf,
  hint,
  NOTE,
  notices,
  ready,
  settings,
  SETTINGS,
  typeOn,
} from "./today-testing.ts";

afterEach(unmountApps);

const NEEDED = "選一個目錄放每日筆記，就能在這裡寫今天的筆記。";
const choose = () => page.getByRole("button", { name: "選擇目錄…" });
const dialog = () => page.getByRole("dialog", { name: "每日筆記放在哪個目錄？" });
const chooseFolder = async (name: string) => {
  await userEvent.click(choose());
  await userEvent.click(dialog().getByRole("option", { name, exact: true }));
};

describe("with no folder set", () => {
  test("the tasks are there to use, and 選擇目錄… where the note would be; chosen, it is written at once", async () => {
    const { vault, clock, router } = await openAppOn(diary({ [SETTINGS]: settings({}) }), "/");
    await userEvent.click(entry());
    await expect.element(page.getByText(NEEDED)).toBeVisible();
    expect(document.querySelector(".kushi-editor")).toBeNull();
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    await userEvent.click(page.getByRole("checkbox", { name: /訂旅館/ }));
    await expect.element(page.getByRole("checkbox", { name: /訂旅館/ })).toBeChecked();

    await userEvent.click(choose());
    await userEvent.keyboard("{Escape}");
    await expect.element(choose()).toHaveFocus();
    expect(vault.textOf(SETTINGS)).toBe(settings({}));

    await chooseFolder("日記");
    await ready();
    expect(addressOf(router)).toBe(DAY);
    expect(vault.textOf(SETTINGS)).toContain('"folder": "日記"');
    await typeOn("早安");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("早安");
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
  });

  test("a folder that has the day's note shows it", async () => {
    const { router } = await openAppOn(
      diary({ [SETTINGS]: settings({}), [NOTE]: "寫過了\n" }),
      DAY,
    );
    await chooseFolder("日記");
    await expect.poll(editorText).toBe("寫過了");
    expect(addressOf(router)).toBe(`/n/${NOTE}`);
  });

  test("for another day, it does not say 今天", async () => {
    await openAppOn(diary({ [SETTINGS]: settings({}) }), "/day/2026-12-25");
    await expect
      .element(page.getByText("選一個目錄放每日筆記，就能在這裡寫這一天的筆記。"))
      .toBeVisible();
  });
});

describe("with the folder gone from the vault", () => {
  test("it says so, never making it again, and another is chosen the same way", async () => {
    const vault = diary({ [SETTINGS]: settings({ folder: "日誌" }) });
    const before = await filesOf(vault);
    const { clock } = await openAppOn(vault, DAY);
    await expect.element(page.getByText(/^找不到「日誌」/)).toBeVisible();
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    clock.advance(5000);
    expect(await filesOf(vault)).toEqual(before);
    await chooseFolder("日記");
    await ready();
    await typeOn("早");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("早");
  });

  test("while writing, what is written stays, also left and come back to, and goes to the one chosen", async () => {
    const vault = diary({ [SETTINGS]: settings({ folder: "日誌" }), "日誌/a.md": "" });
    const { clock, router } = await openAppOn(vault, DAY);
    await ready();
    await typeOn("別弄丟");
    vault.deleteOutside("日誌/a.md");
    clock.advance(1000);
    await expect
      .poll(notices)
      .toContain("「2026-12-23」沒有存進去。找不到放每日筆記的目錄「日誌」。");
    await expect.element(choose()).toBeVisible();
    expect(editorText()).toBe("別弄丟");
    await router.navigate({ to: "/tasks" });
    await userEvent.click(entry());
    await expect.element(choose()).toBeVisible();
    await expect.poll(editorText).toBe("別弄丟");
    expect((await filesOf(vault)).filter((path) => path.startsWith("日誌"))).toEqual([]);

    await chooseFolder("日記");
    await expect.poll(() => vault.textOf(NOTE)).toBe("別弄丟");
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    expect(editorText()).toBe("別弄丟");
    await expect.poll(notices).toBe("");
  });
});

test("the folder unset with the empty editor open, then one chosen that has the day's note, shows it", async () => {
  const { vault, router } = await openAppOn(diary({ "日誌/2026-12-23.md": "在日誌\n" }), DAY);
  await ready();
  vault.writeOutside(SETTINGS, settings({}));
  comeBack();
  await expect.element(page.getByText(NEEDED)).toBeVisible();
  await chooseFolder("日誌");
  await expect.poll(editorText).toBe("在日誌");
  await expect.poll(() => addressOf(router)).toBe("/n/日誌/2026-12-23.md");
});

test("the vault not listed, the day and its tasks are there all the same", async () => {
  const vault = diary();
  vi.spyOn(vault, "listTree").mockImplementation(async () =>
    err(new VaultAccessFailed("no permission")),
  );
  await openAppOn(vault, DAY);
  await expect.element(page.getByRole("heading", { level: 1, name: "2026-12-23" })).toBeVisible();
  await expect.poll(taskTitles).toEqual(["訂旅館"]);
});

test("settings that cannot be read are said so, and 再試一次 reads them", async () => {
  const { vault } = await openAppOn(diary({ [SETTINGS]: "{ 壞了" }), DAY);
  await expect
    .element(page.getByRole("alert"))
    .toMatchTextContent(/讀不懂設定檔「\.kushi\/settings\.json」/);
  expect(choose().query()).toBeNull();
  await expect.poll(taskTitles).toEqual(["訂旅館"]);
  vault.writeOutside(SETTINGS, settings());
  await userEvent.click(page.getByRole("button", { name: "再試一次" }));
  await ready();
});

describe("on a phone", () => {
  const icon = () => page.getByRole("link", { name: "今天", exact: true });
  const back = () => page.getByRole("button", { name: "回到清單" });

  test("今天 is at the bottom of the list page; written and left with ‹ or the system's back", async () => {
    await showOnPhone();
    const { vault, clock, router } = await openAppOn(diary(), "/");
    await userEvent.click(icon());
    await expect.element(hint()).toBeVisible();
    expect(addressOf(router)).toBe(DAY);
    expect(textsOf(".folder-page-title")).toEqual(["2026-12-23"]);
    // The keyboard is not brought up over the tasks.
    await expect.poll(() => document.activeElement?.className).toBe("note-name");
    // The hint can be there a moment before the editor is.
    await expect.poll(() => document.querySelector(".kushi-editor-text")).not.toBeNull();
    await userEvent.click(page.elementLocator(editor()));
    await typeOn("早安");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("早安");
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
    // Still being typed in.
    await typeOn("。");
    expect(editorText()).toBe("早安。");
    // The keyboard put away, the top bar is back.
    act(() => editor().blur());
    await userEvent.click(back());
    expect(addressOf(router)).toBe("/");
    await expect.poll(() => vault.textOf(NOTE)).toBe("早安。");

    await userEvent.click(icon());
    await expect.poll(editorText).toBe("早安。");
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/");
    await expect.element(icon()).toBeVisible();
  });

  test.runIf(inChromium)(
    "at 320px it all fits, each at least 44px, and a folder is chosen too",
    async () => {
      await emulateTouchScreen();
      await showOnPhone(320, 640);
      const { router } = await openAppOn(diary({ [SETTINGS]: settings({}) }), "/");
      await expect.element(icon()).toBeVisible();
      const large = (selector: string, least: number) => {
        const all = Array.from(document.querySelectorAll(selector));
        expect(all.length).toBeGreaterThanOrEqual(least);
        for (const each of all) {
          const { width, height, left, right } = each.getBoundingClientRect();
          expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
          expect(left).toBeGreaterThanOrEqual(0);
          expect(right).toBeLessThanOrEqual(320);
        }
      };
      large(".top-bar .top-bar-button", 1);
      large(".phone-bar-button", 5);
      expect(document.documentElement.scrollWidth).toBe(320);
      await userEvent.click(icon());
      await expect.element(choose()).toBeVisible();
      large(".day-note-place button", 1);
      expect(document.documentElement.scrollWidth).toBe(320);
      await chooseFolder("日記");
      await expect.element(hint()).toBeVisible();
      await userEvent.click(back());
      expect(addressOf(router)).toBe("/");
    },
  );
});

test("the folder taken away or set on another device shows on coming back", async () => {
  const { vault } = await openAppOn(diary({ [SETTINGS]: settings({}) }), DAY);
  await expect.element(choose()).toBeVisible();
  vault.writeOutside(SETTINGS, settings());
  comeBack();
  await ready();
  vault.writeOutside(SETTINGS, settings({}));
  comeBack();
  await expect.element(page.getByText(NEEDED)).toBeVisible();
});
