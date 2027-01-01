// What is around a text read on a phone goes away as it is read on, and comes back (沉浸).
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { choosePointing } from "./shell/touch-screen.ts";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import { emulateTouchScreen, showOnPhone, touchDrag, unmountApps } from "./testing.tsx";

beforeEach(async () => {
  await showOnPhone();
  choosePointing("touch");
  await mouse.move(0, 0);
});
afterEach(() => {
  unmountApps();
  choosePointing("auto");
  localStorage.clear();
});

const LINES = Array.from({ length: 60 }, (_, index) => `第${index + 1}行`).join("\n\n");
const open = (path = "/n/長文.md") =>
  openAppOn(
    vaultOf({
      "長文.md": `# 開頭\n去 [[短文]] 看\n\n${LINES}\n\n## 結尾\n完`,
      "短文.md": "# 短\n只有一行",
      ".kushi/tasks.json": tasksFileText([
        { ...storedTask("打包", { description: LINES }), id: "pack" },
      ]),
    }),
    path,
  );

const bar = () => document.querySelector<HTMLElement>(".phone-bar") ?? panic("no buttons");
const topBar = () => document.querySelector<HTMLElement>(".pane .top-bar") ?? panic("no top bar");
/** Whether both are out of the way, or both there. */
const away = () => {
  const states = [bar(), topBar()].map((element) => {
    const { opacity, pointerEvents } = getComputedStyle(element);
    return opacity === "0" && pointerEvents === "none";
  });
  return states.every(Boolean) ? "away" : states.some(Boolean) ? "in between" : "there";
};
const wheel = async (by: number) => {
  await mouse.wheel(200, 400, 0, by);
};
const chevronOf = (words: string) =>
  Array.from(document.querySelectorAll(".kushi-line"))
    .find((line) => line.textContent?.includes(words))
    ?.querySelector(".kushi-fold-toggle") ?? panic(`no chevron at ${words}`);
const shown = (words: string) => expect.element(page.getByText(words).first()).toBeVisible();

test("read on, it goes with the chevrons; back a little or at the end it is there; the text stays", async () => {
  await open();
  await shown("第1行");
  expect(away()).toBe("there");
  await wheel(300);
  await expect.poll(away).toBe("away");
  expect(getComputedStyle(chevronOf("結尾")).opacity).toBe("0");
  const { scrollHeight } = document.documentElement;
  await wheel(-40);
  await expect.poll(away).toBe("there");
  expect(document.documentElement.scrollHeight).toBe(scrollHeight);
  await wheel(20_000);
  await expect.poll(away).toBe("there");
  await wheel(-20_000);
  await expect.poll(() => window.scrollY).toBe(0);
  await expect.poll(away).toBe("there");
});

test("a tap on the text or beside it has it go and come back; on a link, or with words selected, not", async () => {
  await open("/n/短文.md");
  await shown("只有一行");
  const line = page.getByText("只有一行").element().getBoundingClientRect();
  await mouse.click(line.left + 20, line.top + 10);
  await expect.poll(away).toBe("away");
  await new Promise((resolve) => setTimeout(resolve, 400));
  await mouse.click(300, 600);
  await expect.poll(away).toBe("there");
  getSelection()?.selectAllChildren(page.getByText("只有一行").element());
  await mouse.click(300, 600);
  await new Promise(requestAnimationFrame);
  expect(away()).toBe("there");
});

test("two taps write, with 正在編輯 there", async () => {
  await open("/n/短文.md");
  await shown("只有一行");
  const line = page.getByText("只有一行").element().getBoundingClientRect();
  await mouse.doubleClick(line.left + 20, line.top + 10);
  await expect.element(page.getByText("正在編輯")).toBeVisible();
  expect(getComputedStyle(topBar()).opacity).toBe("1");
});

test("scrolled by the app it stays; another page opens with it there", async () => {
  const { router } = await open();
  await shown("第1行");
  window.scrollTo({ top: 600, behavior: "instant" });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(away()).toBe("there");
  await wheel(100);
  await expect.poll(away).toBe("away");
  // Out of sight it is still there for Tab and a screen reader, and back with the focus.
  bar().querySelector("a")?.focus();
  await expect.poll(away).toBe("there");
  await wheel(100);
  await expect.poll(away).toBe("away");
  await router.navigate({ to: "/n/$", params: { _splat: "短文.md" } });
  await shown("只有一行");
  expect(away()).toBe("there");
});

test("at the top by something else than a scroll, as for a tap on the status bar, it is there", async () => {
  await open();
  await shown("第1行");
  await wheel(600);
  await expect.poll(away).toBe("away");
  await new Promise((resolve) => setTimeout(resolve, 400));
  window.scrollTo({ top: 0, behavior: "instant" });
  await expect.poll(away).toBe("there");
});

test("a folded heading keeps its chevron", async () => {
  await open();
  await shown("第1行");
  await userEvent.click(chevronOf("開頭"));
  await expect.poll(() => document.documentElement.scrollHeight).toBeLessThan(2000);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await mouse.click(200, 600);
  await expect.poll(away).toBe("away");
  expect(getComputedStyle(chevronOf("開頭")).opacity).toBe("1");
});

test("a task's page does so too, a list does not", async () => {
  await open("/tasks/pack");
  await shown("第1行");
  await wheel(300);
  await expect.poll(away).toBe("away");
});

test("the tasks stay with all around them", async () => {
  await open("/tasks");
  await shown("打包");
  await mouse.click(200, 700);
  await wheel(300);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(away()).toBe("there");
});

test.runIf(inChromium)("a finger does the same", async () => {
  await emulateTouchScreen();
  await open();
  await shown("第1行");
  await touchDrag({ x: 200, y: 600 }, { x: 200, y: 300 });
  await expect.poll(away).toBe("away");
  await touchDrag({ x: 200, y: 400 }, { x: 200, y: 460 });
  await expect.poll(away).toBe("there");
});
