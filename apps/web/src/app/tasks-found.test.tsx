// The tasks there are already, under 「新增任務」 of a daily note while a new one is typed (DailyTasks in docs/design-system.md).
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { finishMotion, holdMotion, inChromium, mouse, showMotion } from "../editor/view/testing.ts";
import {
  canBeTapped,
  emulateTouchScreen,
  showKeyboard,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import {
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { otherLanguageIn } from "./language-testing.ts";
import { commit, compose } from "./typing-testing.ts";

afterEach(unmountApps);

const made = (minute: number) => new Date(Date.UTC(2026, 11, 20, 1, minute)).toISOString();

/** 搬家, with 打包廚房, which has 買紙箱 and 包碗盤, and 找搬家公司; and some under none. Today is 2026-12-23. */
const moving = (): readonly StoredTask[] => {
  const home = storedTask("搬家", {}, made(0));
  const kitchen = storedTask("打包廚房", { parent: home.id }, made(1));
  return [
    home,
    kitchen,
    storedTask("買紙箱", { parent: kitchen.id, day: "2026-12-28" }, made(2)),
    storedTask("包碗盤", { parent: kitchen.id }, made(3)),
    storedTask("找搬家公司", { parent: home.id }, made(4)),
    storedTask("打包冬天的衣服 #家", {}, made(5)),
    storedTask("買票", { day: "2026-12-23" }, made(6)),
    storedTask("買過期的藥", { day: "2026-12-21" }, made(7)),
  ];
};

const openDay = async (day = "2026-12-23", tasks = moving()) => {
  await mouse.move(0, 0);
  const app = await openAppOn(
    vaultOf({ ".kushi/tasks.json": tasksFileText(tasks) }),
    `/day/${day}`,
  );
  await expect.element(input()).toBeVisible();
  // Read by then.
  if (day === "2026-12-23") await expect.poll(taskTitles).toContain("買票");
  return app;
};
type App = Awaited<ReturnType<typeof openDay>>;

const input = () => page.getByRole("combobox", { name: "新增任務" });
const list = () => page.getByRole("listbox", { name: "現有的任務" });
const option = (name: RegExp) => list().getByRole("option", { name });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const ROWS = ".found-tasks-page:not([data-leaving]) .found-task";
/** What is listed, each with how deep it is, and `>` before the one chosen. */
const listed = () =>
  Array.from(document.querySelectorAll<HTMLElement>(ROWS), (row) => {
    const isChosen = row.querySelector('[role="option"]')?.ariaSelected === "true";
    const depth = Number(row.style.getPropertyValue("--depth") || 0);
    return `${isChosen ? ">" : ""}${"  ".repeat(depth)}${row.querySelector(".found-task-title")?.textContent}`;
  });
const type = async (text: string) => {
  await userEvent.click(input());
  await userEvent.keyboard(text);
};
const dayOf = ({ vault, clock }: App, title: string) => {
  clock.advance(1000);
  return storedFile(vault).tasks.find((task) => task.title === title)?.day;
};
const press = (element: Element) => {
  if (element instanceof HTMLElement) element.click();
};
const rowOf = (title: string) =>
  [...document.querySelectorAll<HTMLElement>(ROWS)].find(
    (row) => row.querySelector(".found-task-title")?.textContent === title,
  ) ?? panic(`no ${title} in the list`);

describe("what is typed", () => {
  test("is added by Enter as ever, one after another, whatever is found", async () => {
    const app = await openDay();
    await type("買");
    await expect.poll(listed).toEqual([">新增「買」", "買紙箱", "買票", "買過期的藥"]);
    await userEvent.keyboard("票{Enter}搬家{Enter}");
    await expect.element(input()).toHaveFocus();
    await expect.element(input()).toHaveValue("");
    await expect.element(list()).not.toBeInTheDocument();
    expect(taskTitles()).toEqual(["買過期的藥", "買票", "買票", "搬家"]);
    app.clock.advance(1000);
    await expect.poll(() => storedFile(app.vault).tasks.length).toBe(moving().length + 2);
  });

  test("finds those to do, where they belong and their day beside them; nothing found, no list", async () => {
    await openDay();
    await type("打包");
    await expect.poll(listed).toEqual([">新增「打包」", "打包廚房", "打包冬天的衣服"]);
    await expect.element(input()).toHaveAttribute("aria-expanded", "true");
    expect(rowOf("打包廚房").textContent).toBe("打包廚房↑ 搬家沒排日期");
    expect(textsOf(`${ROWS} mark`)).toEqual(["打包", "打包"]);
    await userEvent.keyboard("星星");
    await expect.element(list()).not.toBeInTheDocument();
    await expect.element(input()).toHaveAttribute("aria-expanded", "false");
    await userEvent.clear(input());
    await userEvent.keyboard("買");
    expect(textsOf(".found-task-day")).toEqual(["12/28 週一", "已在清單裡", "已在清單裡"]);
  });

  test("is added by a press on that line too", async () => {
    await openDay();
    await type("打包");
    await userEvent.click(option(/^新增/));
    expect(taskTitles()).toContain("打包");
    await expect.element(input()).toHaveValue("");
    await expect.element(input()).toHaveFocus();
  });

  test("stays as the list is closed, by Esc or a press elsewhere; ↓ or a press in the box opens it again", async () => {
    await openDay();
    await type("打包{Escape}");
    await expect.element(list()).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(listed).toHaveLength(3);
    await userEvent.click(page.getByRole("heading", { name: "任務" }));
    await expect.element(list()).not.toBeInTheDocument();
    await expect.element(input()).toHaveValue("打包");
    await userEvent.click(input());
    await expect.poll(listed).toHaveLength(3);
  });

  test("still there from before, is looked for with ↓", async () => {
    const { router } = await openDay();
    await type("打包");
    await expect.element(list()).toBeVisible();
    await router.navigate({ to: "/day/$day", params: { day: "2026-12-24" } });
    await expect.element(list()).not.toBeInTheDocument();
    await router.navigate({ to: "/day/$day", params: { day: "2026-12-23" } });
    await expect.element(input()).toHaveValue("打包");
    input().element().focus();
    await expect.element(list()).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(listed).toHaveLength(3);
  });

  test("its caret is moved by ← and → while nothing else is chosen", async () => {
    await openDay();
    await type("打包{ArrowLeft}大");
    await expect.element(input()).toHaveValue("打大包");
  });
});

describe("one chosen", () => {
  test("is put on the day; the notice says where it was, and puts it back", async () => {
    const app = await openDay();
    await type("紙箱{ArrowDown}{Enter}");
    await expect.element(page.getByText("「買紙箱」排到今天了，原本是 12/28")).toBeVisible();
    expect(taskTitles()).toContain("買紙箱");
    await expect.element(input()).toHaveFocus();
    await expect.element(input()).toHaveValue("");
    await expect.poll(() => dayOf(app, "買紙箱")).toBe("2026-12-23");
    await userEvent.click(button("復原"));
    expect(taskTitles()).not.toContain("買紙箱");
    await expect.poll(() => dayOf(app, "買紙箱")).toBe("2026-12-28");
    await expect.element(input()).toHaveFocus();
  });

  test("with those under it stays on their own days; pressed, it is the same", async () => {
    const app = await openDay();
    await type("廚房");
    await userEvent.click(option(/^打包廚房/));
    await expect.element(page.getByText("「打包廚房」排到今天了")).toBeVisible();
    expect(taskTitles()).toEqual(["買過期的藥", "打包廚房", "買票"]);
    await expect.poll(() => dayOf(app, "打包廚房")).toBe("2026-12-23");
    expect(dayOf(app, "買紙箱")).toBe("2026-12-28");
    await userEvent.click(button("復原"));
    await expect.poll(() => dayOf(app, "打包廚房")).toBe(null);
  });

  test("is not moved when it is on the list already: the focus goes to it there", async () => {
    const app = await openDay();
    await type("過期{ArrowDown}{Enter}");
    await expect.element(page.getByRole("checkbox", { name: "買過期的藥" })).toHaveFocus();
    await expect.element(input()).toHaveValue("");
    expect(dayOf(app, "買過期的藥")).toBe("2026-12-21");
  });

  test("is what Enter takes with Shift too", async () => {
    const app = await openDay();
    await type("廚房{ArrowDown}{Shift>}{Enter}{/Shift}");
    await expect.poll(() => dayOf(app, "打包廚房")).toBe("2026-12-23");
    expect(taskTitles()).not.toContain("廚房");
  });

  test.each(["2026-12-22", "2026-12-30"])("is put on the day of the note, %s", async (day) => {
    const app = await openDay(day);
    await type("買票");
    await expect.element(list()).toBeVisible();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect
      .element(page.getByText(`「買票」排到 12/${day.slice(-2)} 了，原本是 12/23`))
      .toBeVisible();
    await expect.poll(() => dayOf(app, "買票")).toBe(day);
  });
});

describe("on a computer, what is under one and over it is shown in place", () => {
  test("with the keys alone; one Esc is back at what was found, the next closes it", async () => {
    await openDay();
    await type("廚房{ArrowDown}{ArrowRight}");
    expect(listed()).toEqual(["新增「廚房」", ">打包廚房", "  買紙箱", "  包碗盤"]);
    await expect
      .element(input())
      .toHaveAttribute("aria-activedescendant", option(/^打包廚房/).element().id);
    await userEvent.keyboard("{ArrowRight}{ArrowDown}");
    expect(listed().at(-1)).toBe(">  包碗盤");
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(listed()).toEqual(["新增「廚房」", ">打包廚房"]);
    await userEvent.keyboard("{ArrowLeft}");
    expect(listed()).toEqual(["新增「廚房」", "搬家", ">  打包廚房", "  找搬家公司"]);
    await userEvent.keyboard("{Escape}");
    expect(listed()).toEqual(["新增「廚房」", ">打包廚房"]);
    await userEvent.keyboard("{Escape}");
    await expect.element(list()).not.toBeInTheDocument();
  });

  test("with the mouse: the chevron, and ↑", async () => {
    const app = await openDay();
    await type("紙箱");
    await userEvent.click(button("看上一層「打包廚房」"));
    expect(listed()).toEqual(["新增「紙箱」", "打包廚房", ">  買紙箱", "  包碗盤"]);
    await userEvent.click(button("看上一層「搬家」"));
    expect(listed()).toHaveLength(6);
    await userEvent.click(button("收合「打包廚房」的子任務"));
    expect(listed()).toEqual(["新增「紙箱」", "搬家", ">  打包廚房", "  找搬家公司"]);
    await expect.element(input()).toHaveFocus();
    await userEvent.click(option(/^找搬家公司/));
    await expect.poll(() => dayOf(app, "找搬家公司")).toBe("2026-12-23");
  });

  test("typed on, it is looked for anew", async () => {
    await openDay();
    await type("廚{ArrowDown}{ArrowRight}房");
    expect(listed()).toEqual([">新增「廚房」", "打包廚房"]);
  });

  test("each is read out with its day, where it belongs and what is under it", async () => {
    await openDay();
    await type("廚房");
    await expect
      .element(option(/廚房/).last())
      .toHaveAccessibleName("打包廚房，沒排日期，屬於「搬家」，2 個子任務，已收合");
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    await expect.element(option(/2 個子任務，已展開$/)).toHaveAttribute("aria-selected", "true");
  });
});

describe("with what else is typed in the box", () => {
  test("a tag being typed has its own list, and only that one", async () => {
    await openDay();
    await type("打包 #");
    await expect.element(page.getByRole("listbox", { name: "標籤" })).toBeVisible();
    expect(page.getByRole("listbox").elements()).toHaveLength(1);
    await userEvent.keyboard("{Enter}");
    await expect.element(input()).toHaveValue("打包 #家 ");
    await expect.poll(listed).toEqual([">新增「打包 #家」", "打包冬天的衣服", "打包廚房"]);
    expect(page.getByRole("listbox").elements()).toHaveLength(1);
  });

  test.runIf(inChromium)("the keys are the input method's while it is composing", async () => {
    await openDay();
    await type("打包{ArrowDown}");
    const before = listed();
    await compose("ㄔㄨˊ");
    expect(listed()).toEqual(before);
    for (const key of ["ArrowDown", "ArrowLeft", "Enter", "Escape"]) {
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        isComposing: true,
      });
      input().element().dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(listed()).toEqual(before);
    await commit("廚");
    await expect.poll(listed).toEqual([">新增「打包廚」", "打包廚房"]);
  });

  test.runIf(inChromium)("a tag being composed brings up no list but its own", async () => {
    await openDay("2026-12-22", [storedTask("打包書 #家裡")]);
    await type("打包 #");
    await expect.element(page.getByRole("listbox", { name: "標籤" })).toBeVisible();
    await compose("ㄐ");
    await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
    await commit("家");
    await expect.element(page.getByRole("listbox", { name: "標籤" })).toBeVisible();
    expect(page.getByRole("listbox").elements()).toHaveLength(1);
    // Closed, no other comes in its place until the tag is done.
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
    await userEvent.keyboard(" ");
    await expect.element(list()).toBeVisible();
  });

  test.runIf(inChromium)("one pressed while composing leaves no list behind", async () => {
    const app = await openDay();
    await type("打包");
    await compose("ㄔㄨˊ");
    const row = rowOf("打包廚房");
    row.click();
    await expect.poll(() => dayOf(app, "打包廚房")).toBe("2026-12-23");
    await expect.element(list()).not.toBeInTheDocument();
  });
});

describe("in the phone layout, one list at a time", () => {
  test("‹ is back at the list seen before, as it was", async () => {
    await showOnPhone();
    const app = await openDay();
    await type("紙箱");
    await expect.poll(listed).toEqual([">新增「紙箱」", "買紙箱"]);
    await userEvent.click(button("看上一層「打包廚房」"));
    expect(listed()).toEqual(["打包廚房", ">  買紙箱", "  包碗盤"]);
    await userEvent.click(button("看上一層「搬家」"));
    expect(listed()).toEqual(["搬家", ">  打包廚房", "  找搬家公司"]);
    expect(textsOf(".found-tasks-back")).toEqual(["打包廚房"]);
    await userEvent.click(button("回到「打包廚房」"));
    expect(listed()).toEqual(["打包廚房", ">  買紙箱", "  包碗盤"]);
    expect(textsOf(".found-tasks-back")).toEqual(["搜尋結果"]);
    await userEvent.click(button("回到搜尋結果"));
    expect(listed()).toEqual([">新增「紙箱」", "買紙箱"]);
    await expect.element(input()).toHaveFocus();

    await userEvent.fill(input(), "廚房");
    await userEvent.click(button("展開「打包廚房」的子任務"));
    expect(listed()).toEqual(["打包廚房", ">  買紙箱", "  包碗盤"]);
    await userEvent.click(option(/^包碗盤/));
    await expect.poll(() => dayOf(app, "包碗盤")).toBe("2026-12-23");
  });

  test.runIf(inChromium)("it is above the keyboard, each of its rows for a finger", async () => {
    await showOnPhone();
    await emulateTouchScreen();
    await openDay();
    await type("買");
    await showKeyboard(420);
    // As a phone does for what is typed in.
    input().element().scrollIntoView({ block: "nearest" });
    await expect.poll(() => canBeTapped(input().element())).toBe(true);
    await expect
      .poll(() => [...document.querySelectorAll(ROWS)].map(canBeTapped))
      .toEqual([true, true, true, true]);
    for (const row of document.querySelectorAll(ROWS)) {
      expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
  });

  test("with no room left on its side, it goes to the other, on any level", async () => {
    await showOnPhone();
    await openDay();
    await type("紙箱");
    await userEvent.click(button("看上一層「打包廚房」"));
    const place = () => list().element().getBoundingClientRect();
    const box = () => input().element().getBoundingClientRect();
    expect(place().top).toBeGreaterThan(box().bottom);
    await showKeyboard(box().bottom + 20);
    await expect.poll(() => place().bottom).toBeLessThan(box().top);
  });

  test("the list gone back to is scrolled as it was", async () => {
    await showOnPhone(390, 400);
    const parents = ["甲", "乙", "丙", "丁", "戊"].map((name) => storedTask(`整理${name}`));
    const under = parents.map(({ id, title }) => storedTask(`${title}的櫃子`, { parent: id }));
    await openDay("2026-12-22", [...parents, ...under, storedTask("買票", { day: "2026-12-22" })]);
    await type("整理");
    await expect.element(list()).toBeVisible();
    const scroller = () => list().element();
    const scrollTop = 60;
    scroller().scrollTop = scrollTop;
    expect(scroller().scrollTop).toBe(scrollTop);
    // Not by the pointer, which scrolls to what it presses.
    press(button("展開「整理甲」的子任務").element());
    await expect.poll(listed).toEqual(["整理甲", ">  整理甲的櫃子"]);
    await userEvent.click(button("回到搜尋結果"));
    expect(scroller().scrollTop).toBe(scrollTop);
    // And stays so, whatever else is drawn anew.
    expect(listed()[0]).toBe(">新增「整理」");
    const ticket = page.getByRole("checkbox", { name: "買票" });
    press(ticket.element());
    await expect.element(ticket).toBeChecked();
    expect(scroller().scrollTop).toBe(scrollTop);
  });
});

describe("seen to move", () => {
  const top = (title: string) => rowOf(title).getBoundingClientRect().top;
  const left = (title: string) =>
    rowOf(title).querySelector(".found-task-title")?.getBoundingClientRect().left ?? 0;
  const height = () =>
    document.querySelector(".found-tasks")?.getBoundingClientRect().height ?? panic("no list");
  const gone = () => textsOf(".found-tasks-leaving .found-task-title");

  test("in place: those there go to their new places, the others fade in, the chevron turns", async () => {
    await openDay();
    await type("打包{ArrowDown}");
    await showMotion();
    const [was, wasHigh] = [top("打包冬天的衣服"), height()];
    await userEvent.keyboard("{ArrowRight}");
    holdMotion(0);
    expect(top("打包冬天的衣服")).toBeCloseTo(was);
    expect(height()).toBeCloseTo(wasHigh);
    expect(getComputedStyle(rowOf("買紙箱")).opacity).toBe("0");
    const chevron = () =>
      getComputedStyle(rowOf("打包廚房").querySelector("svg") ?? panic("no chevron")).rotate;
    expect(chevron()).toBe("0deg");
    holdMotion(0.1);
    const halfway = top("打包冬天的衣服");
    expect(halfway).toBeGreaterThan(was);

    // Folded on the way, it goes back from there.
    await userEvent.keyboard("{ArrowLeft}");
    holdMotion(0);
    expect(top("打包冬天的衣服")).toBeCloseTo(halfway);
    expect(gone()).toEqual(["買紙箱", "包碗盤"]);
    finishMotion();
    expect(top("打包冬天的衣服")).toBeCloseTo(was);
    await expect.poll(gone).toEqual([]);
    expect(height()).toBeCloseTo(wasHigh);
  });

  test("from a subtask up: it goes down and in, its parent over it", async () => {
    await openDay();
    await type("紙箱{ArrowDown}");
    await showMotion();
    const was = [top("買紙箱"), left("買紙箱")];
    await userEvent.keyboard("{ArrowLeft}");
    holdMotion(0);
    expect(top("買紙箱")).toBeCloseTo(was[0] ?? 0);
    expect(left("買紙箱")).toBeCloseTo(was[1] ?? 0);
    // The next key does not wait.
    await userEvent.keyboard("{ArrowDown}");
    expect(listed().at(-1)).toBe(">  包碗盤");
    finishMotion();
    expect(top("買紙箱")).toBeGreaterThan(top("打包廚房"));
    expect(left("買紙箱")).toBeGreaterThan(was[1] ?? 0);
  });

  test("over the box, it does not cover it however fast the keys are", async () => {
    await openDay("2026-12-22");
    await type("廚房{ArrowDown}");
    const box = () => input().element().getBoundingClientRect();
    await showKeyboard(box().bottom + 20);
    const bottom = () =>
      document.querySelector(".found-tasks")?.getBoundingClientRect().bottom ?? NaN;
    await expect.poll(bottom).toBeLessThan(box().top);
    const was = bottom();
    await showMotion();
    await userEvent.keyboard("{ArrowRight}");
    holdMotion(0);
    await userEvent.keyboard("{ArrowRight}");
    finishMotion();
    expect(listed()).toEqual(["新增「廚房」", "打包廚房", ">  買紙箱", "  包碗盤"]);
    expect(bottom()).toBeCloseTo(was);
  });

  test("typed on meanwhile, what is found is there at once", async () => {
    await openDay();
    await type("廚{ArrowDown}");
    await showMotion();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard("房");
    expect(listed()).toEqual([">新增「廚房」", "打包廚房"]);
    expect(document.querySelector(".found-tasks")?.getAnimations({ subtree: true })).toEqual([]);
    expect(gone()).toEqual([]);
  });

  test("in the phone layout: the next from the right, the last out to the left, and ‹ the other way", async () => {
    await showOnPhone();
    await openDay();
    await type("紙箱");
    await showMotion();
    const pageLeft = () =>
      document.querySelector(".found-tasks-page:not([data-leaving])")?.getBoundingClientRect()
        .left ?? panic("no list");
    const goneLeft = () =>
      document.querySelector(".found-tasks-leaving > *")?.getBoundingClientRect().left ?? NaN;
    const at = pageLeft();
    press(button("看上一層「打包廚房」").element());
    holdMotion(0);
    expect(goneLeft()).toBeCloseTo(at);
    const from = pageLeft();
    expect(from).toBeGreaterThan(at + 300);
    holdMotion(0.1);
    const halfway = pageLeft();
    expect(halfway).toBeLessThan(from);
    expect(goneLeft()).toBeLessThan(at);
    press(button("回到搜尋結果").element());
    holdMotion(0);
    expect(goneLeft()).toBeCloseTo(halfway);
    expect(pageLeft()).toBeLessThan(at);
    finishMotion();
    expect(pageLeft()).toBeCloseTo(at);
    await expect.poll(goneLeft).toBe(NaN);
  });

  test("not at all for someone who asked for less", async () => {
    await openDay();
    await type("廚房{ArrowDown}{ArrowRight}");
    expect(document.querySelector(".found-tasks")?.getAnimations({ subtree: true })).toEqual([]);
  });
});

test.each(["en", "ja"] as const)("in another language, %s", async (language) => {
  await showIn(language);
  const home = storedTask("Move");
  await mouse.move(0, 0);
  await openAppOn(
    vaultOf({
      ".kushi/tasks.json": tasksFileText([home, storedTask("Pack", { parent: home.id })]),
    }),
    "/day/2026-12-23",
  );
  const box = page.getByRole("main").getByRole("combobox");
  await userEvent.click(box);
  await userEvent.keyboard("Pack{ArrowDown}{ArrowLeft}");
  await expect.poll(listed).toHaveLength(3);
  expect(await otherLanguageIn(".found-tasks")).toEqual([]);
});
