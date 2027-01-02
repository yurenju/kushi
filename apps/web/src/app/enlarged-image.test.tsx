// An image of a note being read on a phone, tapped: over the whole screen
// (放大), zoomed with two fingers, closed, and deleted from there (刪除圖片).
// What deleting does is in delete-image.test.tsx; how far it zooms in
// core/phone in @kushi/core.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { drawnIn, GREEN, imageFile, noticesShown, pasteFiles, RED } from "./note-images-testing.ts";
import { choosePointing } from "./shell/touch-screen.ts";
import { openAppOn } from "./tasks/testing.ts";
import {
  addressOf,
  beginWriting,
  emulateTouchScreen,
  showOnComputer,
  showOnPhone,
  touchDrag,
  touchPinch,
  touchTap,
  unmountApps,
} from "./testing.tsx";

beforeEach(async () => {
  await showOnPhone();
  choosePointing("touch");
  await mouse.move(0, 0);
});
afterEach(async () => {
  unmountApps();
  choosePointing("auto");
  localStorage.clear();
  await showOnComputer();
});

const lines = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => `第${from + index}行`).join("\n\n");
const LONG = `${lines(1, 30)}\n\n![[河邊.png]]\n\n${lines(31, 60)}\n`;

const vaultWith = (text: string) =>
  createMemoryVault({
    name: "筆記庫",
    files: { "旅行.md": text, "河邊.png": RED, "嵌入.md": "![[山.png]]", "山.png": GREEN },
  });

/** Opens `text` as a note, its `images` drawn. */
const open = async (text = "一\n![[河邊.png]]\n二\n", images = 1) => {
  const app = await openAppOn(vaultWith(text), "/n/旅行.md");
  await expect.poll(() => drawnIn()).toHaveLength(images);
  return app;
};

type App = Awaited<ReturnType<typeof open>>;

const centreOf = (element: Element | undefined) => {
  const { left, top, width, height } = (element ?? panic("not there")).getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
};
const tap = (element: Element | undefined) => {
  const { x, y } = centreOf(element);
  return mouse.click(x, y);
};
const tapImage = () => tap(drawnIn()[0]);
const line = (text: string) =>
  [...document.querySelectorAll(".kushi-line")].find((each) => each.textContent === text);
const enlarged = () => page.getByRole("dialog", { name: "放大的「河邊.png」" });
const picture = () => document.querySelector(".enlarged-image img") ?? panic("none is enlarged");
const button = (name: string) => page.getByRole("button", { name, exact: true });
const bar = () => document.querySelector(".phone-bar") ?? panic("no bar");
const isBarAway = () => getComputedStyle(bar()).opacity === "0";
/** Once what a tap would do late is done. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 400));

test("tapped, it is over the whole screen, all of it, with its name", async () => {
  await open();
  await tapImage();
  await expect.element(enlarged()).toBeVisible();
  await expect.element(enlarged().getByText("河邊.png")).toBeVisible();
  const { width, height } =
    document.querySelector(".enlarged-image")?.getBoundingClientRect() ?? {};
  expect([width, height]).toEqual([390, 844]);
  const shown = picture().getBoundingClientRect();
  expect(shown.left).toBeGreaterThanOrEqual(0);
  expect(shown.right).toBeLessThanOrEqual(390);
  await expect.element(button("刪除圖片")).toBeVisible();
});

describe("closed, the note is where it was", () => {
  test.each([
    ["by its button", () => userEvent.click(button("關閉"))],
    ["by the system's back", async ({ router }: App) => router.history.back()],
  ])("%s", async (_, close) => {
    const app = await open(LONG);
    line("第30行")?.scrollIntoView({ block: "center", behavior: "instant" });
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await settle();
    const { scrollY } = window;
    expect(scrollY).toBeGreaterThan(300);
    await tapImage();
    await expect.element(enlarged()).toBeVisible();
    await close(app);
    await expect.element(enlarged()).not.toBeInTheDocument();
    await settle();
    expect(window.scrollY).toBe(scrollY);
    expect(addressOf(app.router)).toBe("/n/旅行.md");
  });
});

test("deleted, the note is where it was", async () => {
  await open(LONG);
  line("第25行")?.scrollIntoView({ block: "start", behavior: "instant" });
  await settle();
  const { scrollY } = window;
  await tapImage();
  await userEvent.click(button("刪除圖片"));
  const confirm = page.getByRole("dialog").getByRole("button", { name: "刪除", exact: true });
  await expect.element(confirm).toBeEnabled();
  await userEvent.click(confirm);
  await expect.poll(() => drawnIn()).toHaveLength(0);
  await settle();
  expect(window.scrollY).toBe(scrollY);
});

test("with the phone turned, it is there, and the system's back closes it alone", async () => {
  const { router } = await open();
  await tapImage();
  await expect.element(enlarged()).toBeVisible();
  await showOnPhone(844, 390);
  await settle();
  await expect.element(enlarged()).toBeVisible();
  expect(picture().getBoundingClientRect().height).toBeLessThan(390);
  router.history.back();
  await expect.element(enlarged()).not.toBeInTheDocument();
  expect(addressOf(router)).toBe("/n/旅行.md");
});

test("one still being stored can be deleted once it is there", async () => {
  const vault = vaultWith("一\n");
  let store: () => void = () => undefined;
  const stored = new Promise<void>((resolve) => {
    store = resolve;
  });
  await openAppOn(
    {
      ...vault,
      createFile: async (path, bytes) => {
        await stored;
        return vault.createFile(path, bytes);
      },
    },
    "/n/旅行.md",
  );
  await beginWriting();
  pasteFiles([imageFile("橋.png")]);
  await expect.poll(() => drawnIn()).toHaveLength(1);
  await mouse.move(200, 500);
  await mouse.move(210, 510);
  await userEvent.click(button("完成"));
  await tapImage();
  await expect.element(button("圖片還在存進筆記庫")).toBeDisabled();
  store();
  await expect.element(button("刪除圖片")).toBeEnabled();
});

test("deleted from there after it is asked, the note is back, and 復原 brings the image back", async () => {
  const { vault, clock, router } = await open();
  await tapImage();
  await userEvent.click(button("刪除圖片"));
  const asks = page.getByRole("dialog", { name: "刪除「河邊.png」？" });
  // Back closes what is asked alone.
  router.history.back();
  await expect.element(asks).not.toBeInTheDocument();
  await expect.element(enlarged()).toBeVisible();
  await userEvent.click(button("刪除圖片"));
  await expect.element(asks.getByRole("button", { name: "刪除" })).toBeEnabled();
  await userEvent.click(asks.getByRole("button", { name: "刪除" }));
  await expect.element(enlarged()).not.toBeInTheDocument();
  await expect.poll(noticesShown).toEqual(["已刪除「河邊.png」。復原"]);
  expect(vault.textOf("旅行.md")).toBe("一\n二\n");
  expect(vault.textOf("河邊.png")).toBeUndefined();
  await userEvent.click(button("復原"));
  await expect.poll(noticesShown).toEqual(["已還原「河邊.png」。"]);
  clock.advance(1000);
  await expect.poll(() => vault.textOf("旅行.md")).toBe("一\n![[河邊.png]]\n二\n");
  await expect.poll(() => drawnIn()).toHaveLength(1);
});

test("a tap on it leaves the bars as they are, one on the text does not", async () => {
  await open();
  expect(isBarAway()).toBe(false);
  await tapImage();
  await userEvent.click(button("關閉"));
  await settle();
  expect(isBarAway()).toBe(false);
  await tap(line("二"));
  await expect.poll(isBarAway).toBe(true);
  await settle();
  await tapImage();
  await userEvent.click(button("關閉"));
  await settle();
  expect(isBarAway()).toBe(true);
});

describe("not enlarged", () => {
  test("while the note is written in: the caret goes there", async () => {
    await open();
    await beginWriting();
    await tapImage();
    await settle();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement?.classList.contains("kushi-editor-text")).toBe(true);
  });

  test("one of a note embedded in it, or not found", async () => {
    await open("![[嵌入]]\n\n![[沒有.png]]\n");
    await tapImage();
    await settle();
    const figures = [...document.querySelectorAll(".kushi-figure")];
    const wasAway = isBarAway();
    await tap(figures.find((each) => each.textContent?.includes("沒有.png")));
    await settle();
    expect(isBarAway()).toBe(wasAway);
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });

  test("with a mouse", async () => {
    choosePointing("mouse");
    await open();
    await tapImage();
    await settle();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });
});

test("a web image is, once it was loaded, and deleted without asking", async () => {
  const url = `${new URL("../editor/view/test-images/web-50x40.png", import.meta.url).href}?${crypto.randomUUID()}`;
  const { vault, clock } = await open(`一\n![湖](${url})\n二\n`, 0);
  const box = () => document.querySelector(".kushi-figure") ?? undefined;
  await expect.element(button(`載入 ${location.hostname} 的圖片`)).toBeVisible();
  const { x, y } = (box() ?? panic("no box")).getBoundingClientRect();
  await mouse.click(x + 3, y + 3);
  await settle();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(performance.getEntriesByName(url)).toEqual([]);
  await userEvent.click(button(`載入 ${location.hostname} 的圖片`));
  await expect.poll(() => drawnIn()).toHaveLength(1);
  await tapImage();
  await userEvent.click(button("刪除圖片"));
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  clock.advance(1000);
  await expect.poll(() => vault.textOf("旅行.md")).toBe("一\n二\n");
});

describe.runIf(inChromium)("with fingers", () => {
  beforeEach(emulateTouchScreen);

  test("two make it larger and smaller, and one drags it", async () => {
    await open();
    await touchTap(centreOf(drawnIn()[0]));
    await expect.element(enlarged()).toBeVisible();
    const widthNow = () => Math.round(picture().getBoundingClientRect().width);
    const whole = widthNow();
    await touchPinch(
      [
        { x: 150, y: 400 },
        { x: 250, y: 400 },
      ],
      [
        { x: 50, y: 400 },
        { x: 350, y: 400 },
      ],
    );
    expect(widthNow()).toBe(whole * 3);
    const { left } = picture().getBoundingClientRect();
    await touchDrag({ x: 200, y: 400 }, { x: 260, y: 400 });
    expect(picture().getBoundingClientRect().left - left).toBeCloseTo(60, 0);
    expect(window.visualViewport?.scale).toBe(1);
    await touchPinch(
      [
        { x: 50, y: 400 },
        { x: 350, y: 400 },
      ],
      [
        { x: 190, y: 400 },
        { x: 210, y: 400 },
      ],
    );
    expect(widthNow()).toBe(whole);
  });

  test("a long press is for the system", async () => {
    await open();
    await touchTap(centreOf(drawnIn()[0]), 700);
    await settle();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });
});
