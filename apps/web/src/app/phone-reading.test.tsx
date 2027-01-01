// 閱讀 and 編輯 in the phone layout: with a finger, a text opens to be read and is written in once asked to.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { clickAtEnd, splitRight } from "./panes-testing.ts";
import { choosePointing } from "./shell/touch-screen.ts";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import {
  addressOf,
  emulateTouchScreen,
  showOnComputer,
  showOnPhone,
  textsOf,
  touchDrag,
  touchTap,
  unmountApps,
} from "./testing.tsx";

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

const LONG = Array.from({ length: 60 }, (_, index) => `第${index + 1}行`).join("\n\n");
const FILES: Readonly<Record<string, string>> = {
  "茶.md": "# 泡茶\n先燒水\n- [ ] 買茶葉\n\n去 [[長文]] 看",
  "長文.md": LONG,
  "日記/2026-12-01.md": "",
  ".kushi/settings.json": JSON.stringify({
    version: 1,
    changedAt: "2026-12-20T09:00:00.000Z",
    dailyNotes: { folder: "日記" },
  }),
};
const open = (path: string, files: Readonly<Record<string, string>> = {}) =>
  openAppOn(vaultOf({ ...FILES, ...files }), path);

/** The file at `path` of the vault, once what waits to be saved is. */
const saved = (app: Awaited<ReturnType<typeof open>>, path: string) => () => {
  app.clock.advance(1000);
  return app.vault.textOf(path);
};

const button = (name: string) => page.getByRole("button", { name, exact: true });
const text = () => document.querySelector<HTMLElement>(".kushi-editor-text") ?? panic("no editor");
const isWritten = () => text().isContentEditable;
const shown = (words: string) => expect.element(page.getByText(words).first()).toBeVisible();
/** Where `word` of the text is in the window. */
const middleOf = (word: string) => {
  const walker = document.createTreeWalker(text(), NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const at = node.textContent?.indexOf(word) ?? -1;
    if (at === -1) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + word.length);
    const { left, top, width, height } = range.getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  }
  return panic(`no ${word}`);
};
const tap = (word: string) => {
  const { x, y } = middleOf(word);
  return mouse.click(x, y);
};
const doubleTap = (word: string) => {
  const { x, y } = middleOf(word);
  return mouse.doubleClick(x + 1, y);
};
/** 完成, which typing has faded out: the mouse brings it back, as pulling the page down does. */
const done = async () => {
  await mouse.move(200, 400);
  await mouse.move(210, 410);
  await userEvent.click(button("完成"));
};
const scrollTo = async (word: string) => {
  const { y } = middleOf(word);
  window.scrollBy({ top: y - 300, behavior: "instant" });
  await new Promise(requestAnimationFrame);
};

describe("a note opens to be read", () => {
  test("a tap on its text, or its name, types nothing", async () => {
    const app = await open("/n/茶.md");
    await shown("先燒水");
    await tap("燒");
    expect(isWritten()).toBe(false);
    await userEvent.click(page.getByRole("textbox", { name: "筆記名稱" }));
    await userEvent.keyboard("丙{Enter}");
    expect(document.activeElement?.closest("[contenteditable=true], input")).toBeFalsy();
    expect(app.vault.textOf("茶.md")).toBe(FILES["茶.md"]);
    await expect.element(button("完成")).not.toBeInTheDocument();
  });

  test("編輯 writes in it where it is, with only 完成 around it; 完成 reads again, all saved", async () => {
    const app = await open("/n/長文.md");
    await shown("第1行");
    await scrollTo("第30行");
    const { scrollY } = window;
    await userEvent.click(button("編輯"));
    expect(document.activeElement).toBe(text());
    expect(isWritten()).toBe(true);
    await expect.element(page.getByText("正在編輯")).toBeVisible();
    expect(window.scrollY).toBe(scrollY);
    await expect.element(button("更多")).not.toBeInTheDocument();
    await expect.element(button("返回筆記清單")).not.toBeInTheDocument();
    await userEvent.keyboard("※");
    await done();
    expect(isWritten()).toBe(false);
    expect(Math.abs(window.scrollY - scrollY)).toBeLessThan(2);
    await expect.element(button("更多")).toBeVisible();
    await expect.poll(saved(app, "長文.md")).toContain("※");
    // In what was in sight.
    const lines = app.vault.textOf("長文.md")?.split("\n\n") ?? [];
    const line = lines.findIndex((one) => one.includes("※"));
    expect(line).toBeGreaterThan(15);
    expect(line).toBeLessThan(40);
  });

  test("two taps on a word write there; on a link they do not", async () => {
    const app = await open("/n/茶.md");
    const { router } = app;
    await shown("先燒水");
    await doubleTap("燒");
    expect(document.activeElement).toBe(text());
    await userEvent.keyboard("※");
    await done();
    await expect.poll(saved(app, "茶.md")).toContain("先燒※水");
    await doubleTap("長文");
    await shown("第1行");
    expect(addressOf(router)).toBe("/n/長文.md");
    expect(isWritten()).toBe(false);
  });

  test("the system's back reads again, and then leaves", async () => {
    const { router } = await open("/");
    await userEvent.click(page.getByRole("link", { name: /^茶/ }));
    await shown("先燒水");
    await userEvent.click(button("編輯"));
    router.history.back();
    await expect.element(button("編輯")).toBeVisible();
    expect(isWritten()).toBe(false);
    expect(addressOf(router)).toBe("/n/茶.md");
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/");
  });

  test("back ends the naming of a new note too, and names it", async () => {
    const app = await open("/");
    await userEvent.click(button("新增筆記"));
    const name = page.getByRole("textbox", { name: "筆記名稱" });
    await expect.element(name).toHaveFocus();
    await userEvent.keyboard("咖啡");
    app.router.history.back();
    await expect.element(name).not.toHaveFocus();
    await expect.poll(() => addressOf(app.router)).toBe("/n/咖啡.md");
    expect(isWritten()).toBe(false);
  });

  test("two taps on a word marked as repeated write there too", async () => {
    await open("/n/茶.md", { "茶.md": "天氣很好，天氣很熱" });
    await expect.poll(() => text().textContent).toContain("天氣很好");
    await userEvent.click(button("更多"));
    await userEvent.click(page.getByRole("menuitem", { name: "標出重複的字詞" }));
    await expect.element(page.getByRole("button", { name: /^天氣/ })).toBeVisible();
    await doubleTap("天氣");
    expect(isWritten()).toBe(true);
  });

  test("with a keyboard, what is read keeps its words, and the focus goes on through it", async () => {
    await open("/n/茶.md", { "茶.md": "- 先燒水" });
    await expect.poll(() => text().textContent).toContain("先燒水");
    await userEvent.click(button("編輯"));
    await userEvent.keyboard("※");
    await done();
    expect(document.activeElement).toBe(text());
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    expect(text().textContent).toContain("※");
    await userEvent.keyboard("{Tab}");
    expect(document.activeElement).not.toBe(text());
  });

  test("編輯 says so where there is no text", async () => {
    await open("/day/2026-12-23", {
      ".kushi/settings.json": JSON.stringify({
        version: 1,
        changedAt: "2026-12-20T09:00:00.000Z",
      }),
    });
    // Forced: Playwright takes what is aria-disabled for not clickable.
    await userEvent.click(button("編輯"), { force: true });
    await expect.element(page.getByText("現在這裡沒有可以編輯的文字")).toBeVisible();
  });

  test("another note opened while it is written in is read", async () => {
    const { router } = await open("/n/茶.md");
    await shown("先燒水");
    await userEvent.click(button("編輯"));
    await router.navigate({ to: "/n/$", params: { _splat: "長文.md" } });
    await shown("第1行");
    expect(isWritten()).toBe(false);
    router.history.back();
    await shown("先燒水");
    expect(isWritten()).toBe(false);
  });

  test("a new note is written in at once, and still is once it is named", async () => {
    const app = await open("/");
    await userEvent.click(button("新增筆記"));
    await expect.element(page.getByRole("textbox", { name: "筆記名稱" })).toHaveFocus();
    await userEvent.keyboard("咖啡{Enter}");
    await expect.poll(() => document.activeElement).toBe(text());
    await userEvent.keyboard("手沖");
    await expect.poll(saved(app, "咖啡.md")).toBe("手沖");
    await expect.element(button("完成")).toBeVisible();
    await done();
    expect(isWritten()).toBe(false);
  });

  test("改名 in 更多 types its name, and the note is read after it", async () => {
    const app = await open("/n/茶.md");
    await shown("先燒水");
    await userEvent.click(button("更多"));
    await userEvent.click(page.getByRole("menuitem", { name: "改名" }));
    await expect.element(page.getByRole("textbox", { name: "筆記名稱" })).toHaveFocus();
    await userEvent.keyboard("紅茶{Enter}");
    await expect.poll(saved(app, "紅茶.md")).toBe(FILES["茶.md"]);
    await expect.element(button("編輯")).toBeVisible();
    expect(isWritten()).toBe(false);
  });

  test("a day with no note yet goes on being written in once that makes it", async () => {
    const app = await open("/");
    await userEvent.click(page.getByRole("link", { name: "今天" }));
    await expect.element(button("編輯")).not.toHaveAttribute("aria-disabled");
    await userEvent.click(button("編輯"));
    await userEvent.keyboard("晴天");
    await expect.poll(saved(app, "日記/2026-12-23.md")).toBe("晴天");
    await expect.element(button("完成")).toBeVisible();
    await userEvent.keyboard("了");
    await expect.poll(saved(app, "日記/2026-12-23.md")).toBe("晴天了");
  });
});

describe("the layout changes", () => {
  test("wide, it is written in with a click; narrow again while it is, it still is, with what was typed", async () => {
    await open("/n/茶.md");
    await shown("先燒水");
    const editor = text();
    await showOnComputer();
    await expect.poll(isWritten).toBe(true);
    await doubleTap("燒");
    await userEvent.keyboard("{ArrowRight}※");
    await showOnPhone();
    await expect.element(button("完成")).toBeVisible();
    expect(text()).toBe(editor);
    expect(editor.textContent).toContain("※");
    expect(isWritten()).toBe(true);
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    expect(editor.textContent).not.toContain("※");
  });

  test("turned on its side and back with the keyboard away, it is still written in", async () => {
    await open("/n/茶.md");
    await shown("先燒水");
    await userEvent.click(button("編輯"));
    text().blur();
    await showOnComputer();
    await expect.element(button("完成")).not.toBeInTheDocument();
    await showOnPhone();
    await expect.element(button("完成")).toBeVisible();
    expect(isWritten()).toBe(true);
  });

  test("narrow, 更多 has nothing of the task in a pane that is out of sight", async () => {
    await showOnComputer();
    const { router } = await open("/n/茶.md", {
      ".kushi/tasks.json": tasksFileText([{ ...storedTask("打包行李"), id: "pack" }]),
    });
    await shown("先燒水");
    await splitRight();
    await router.navigate({ to: "/tasks/$task", params: { task: "pack" } });
    await expect.element(page.getByText("打包行李").first()).toBeVisible();
    await clickAtEnd(0, 1);
    await showOnPhone();
    await done();
    await userEvent.click(button("更多"));
    expect(textsOf(".bottom-sheet-title")).toEqual(["茶"]);
  });

  test("for a mouse, a narrow window has no 編輯: a click writes", async () => {
    choosePointing("mouse");
    await open("/n/茶.md");
    await shown("先燒水");
    await tap("燒");
    expect(document.activeElement).toBe(text());
    expect(isWritten()).toBe(true);
    await expect.element(button("編輯")).not.toBeInTheDocument();
    await expect.element(button("更多")).toBeVisible();
  });
});

describe("a task's page", () => {
  const TASK = {
    ...storedTask("打包行李", { day: "2026-12-23", description: "帶傘\n- [ ] 外套" }),
    id: "pack",
  };
  const openTask = () => open("/tasks/pack", { ".kushi/tasks.json": tasksFileText([TASK]) });

  test("its description is read first and its title typed in with a tap", async () => {
    const app = await openTask();
    await shown("帶傘");
    await tap("傘");
    expect(isWritten()).toBe(false);
    // The next one has the buttons back.
    await new Promise((resolve) => setTimeout(resolve, 400));
    await tap("傘");
    await userEvent.click(button("編輯"));
    await userEvent.keyboard("{End}※");
    await done();
    await expect.poll(saved(app, ".kushi/tasks.json")).toContain("帶傘※");
    await expect.poll(isWritten).toBe(false);
    await userEvent.click(page.getByRole("heading", { name: "打包行李" }));
    await expect.element(page.getByRole("textbox", { name: "任務的標題" })).toHaveFocus();
    expect(isWritten()).toBe(false);
  });

  test("a box checked while it is read is kept at once", async () => {
    const app = await openTask();
    await shown("帶傘");
    const editor = text();
    const mark = document.querySelector(".kushi-task-mark") ?? panic("no box");
    const { right, width } = getComputedStyle(mark, "::before");
    const box = mark.getBoundingClientRect();
    await mouse.click(
      box.right - parseFloat(right) - parseFloat(width) / 2,
      box.top + box.height / 2,
    );
    await expect.poll(saved(app, ".kushi/tasks.json")).toContain("[x] 外套");
    expect(isWritten()).toBe(false);
    // The same editor, with what can be undone in it.
    expect(text()).toBe(editor);
    await userEvent.click(button("編輯"));
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(saved(app, ".kushi/tasks.json")).toContain("[ ] 外套");
  });
});

// Fingers over CDP: only Chromium.
describe.runIf(inChromium)("with a finger", () => {
  beforeEach(emulateTouchScreen);

  test("a tap, a drag and a long press write nothing, two taps do", async () => {
    await open("/n/長文.md");
    await shown("第1行");
    await touchTap(middleOf("第2行"));
    await touchDrag({ x: 200, y: 600 }, { x: 200, y: 500 });
    await touchTap(middleOf("第6行"), 700);
    expect(isWritten()).toBe(false);
    document.getSelection()?.removeAllRanges();
    const at = middleOf("第5行");
    await touchTap(at);
    await touchTap(at);
    await expect.poll(isWritten).toBe(true);
    expect(document.activeElement).toBe(text());
  });
});
