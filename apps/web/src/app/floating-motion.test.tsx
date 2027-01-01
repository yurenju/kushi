// What floats over the page as it comes and goes (動態 in
// docs/design-system.md): menus, dialogs, Bottom Sheets and notices. What
// closes is closed at once, and only a picture of it is seen to go.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createRoot } from "react-dom/client";
import { finishMotion, holdMotion, mouse, showMotion } from "../editor/view/testing.ts";
import { NoticeArea } from "./notice/notice-area.tsx";
import { createNotices } from "./notice/notices.ts";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import { openVaultOf, showOnComputer, showOnPhone, unmountApps } from "./testing.tsx";

beforeEach(() => showMotion());
afterEach(() => {
  unmountApps();
  document.body.replaceChildren();
});

const find = (selector: string) =>
  document.querySelector<HTMLElement>(selector) ?? panic(`no ${selector}`);
const isThere = (selector: string) => document.querySelector(selector) !== null;
const leaving = () => find("[data-leaving]");
/** Waits for what goes to be seen going, which a menu is from the next frame on. */
const seenLeaving = () => expect.poll(() => isThere("[data-leaving]:popover-open")).toBe(true);
const look = (element: Element) => {
  const { opacity } = getComputedStyle(element);
  const { left, top } = element.getBoundingClientRect();
  return { opacity: Number(opacity), left, top };
};
/** Has the page be drawn: what is gone before that is never seen. */
const drawn = async () => {
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
};
/** `element` is seen whole where `place` says. */
const expectSeenAt = (element: Element, place: ReturnType<typeof look>) => {
  const seen = look(element);
  expect(seen.opacity).toBe(1);
  expect(seen.left).toBeCloseTo(place.left, 0);
  expect(seen.top).toBeCloseTo(place.top, 0);
};
/** ⋯, or on a phone 更多. */
const noteMenuButton = () =>
  find('button[aria-label="這篇筆記的選單"], .phone-bar > button:last-of-type');
const item = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
    (each) => each.closest("[data-leaving]") === null && each.textContent.startsWith(name),
  ) ?? panic(`no ${name}`);
const menu = () => find(".menu:popover-open:not([data-leaving])");
const open = () => openVaultOf(["搬家.md", "想法.md"], "/n/搬家.md");
/** Ends what goes, and waits for the picture to be gone. */
const gone = async () => {
  finishMotion();
  await expect.poll(() => isThere("[data-leaving]")).toBe(false);
};

describe("on a computer", () => {
  beforeEach(showOnComputer);

  test("a menu fades in from its button, and out as it closes, the focus back at once", async () => {
    await open();
    noteMenuButton().focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => isThere(".menu:popover-open")).toBe(true);
    holdMotion(0);
    const start = look(menu());
    expect(start.opacity).toBe(0);
    holdMotion(0.999);
    const end = look(menu());
    expect(end.top - start.top).toBeCloseTo(4, 0);
    expect(end.opacity).toBeCloseTo(1);
    finishMotion();
    await drawn();

    await userEvent.keyboard("{Escape}");
    expect(isThere(".menu:popover-open:not([data-leaving])")).toBe(false);
    expect(document.activeElement).toBe(noteMenuButton());
    await seenLeaving();
    holdMotion(0);
    expectSeenAt(leaving(), end);
    // What is under it is what a click reaches.
    const { left, top } = look(leaving());
    expect(leaving().contains(document.elementFromPoint(left + 20, top + 20))).toBe(false);
    await gone();
  });

  test("closed on its way in, it goes from as far as it came, and opens again meanwhile", async () => {
    await open();
    noteMenuButton().click();
    await expect.poll(() => isThere(".menu:popover-open")).toBe(true);
    holdMotion(0.1);
    const halfway = look(menu());
    expect(halfway.opacity).toBeLessThan(1);
    await drawn();
    noteMenuButton().click();
    await seenLeaving();
    holdMotion(0);
    expect(look(leaving()).opacity).toBeCloseTo(halfway.opacity);
    expect(look(leaving()).top).toBeCloseTo(halfway.top, 0);
    noteMenuButton().click();
    await expect.poll(() => isThere(".menu:popover-open:not([data-leaving])")).toBe(true);
    await gone();
    expect(isThere(".menu:popover-open")).toBe(true);
  });

  test("a dialog fades in on its scrim, and what is chosen is done as it still goes", async () => {
    await open();
    noteMenuButton().click();
    await expect.poll(() => isThere(".menu:popover-open")).toBe(true);
    item("刪除").click();
    await expect.poll(() => isThere("dialog[open]")).toBe(true);
    const dialog = find("dialog[open]");
    holdMotion(0);
    const start = look(dialog);
    expect(start.opacity).toBe(0);
    expect(getComputedStyle(dialog, "::backdrop").opacity).toBe("0");
    holdMotion(0.999);
    expect(start.top - look(dialog).top).toBeCloseTo(8, 0);
    await gone();
    await drawn();

    const cancel = [...dialog.querySelectorAll("button")].find(
      ({ textContent }) => textContent === "取消",
    );
    const end = look(dialog);
    cancel?.click();
    expect(isThere("dialog[open]")).toBe(false);
    holdMotion(0);
    expectSeenAt(leaving(), end);
    expect(getComputedStyle(leaving(), "::backdrop").opacity).toBe("1");
    expect(leaving().querySelector("[id]")).toBeNull();
    // The page is there to be used.
    const line = find(".kushi-line").getBoundingClientRect();
    await mouse.click(line.left + 2, line.top + 5);
    await userEvent.keyboard("新");
    expect(find(".kushi-editor").textContent).toContain("新");
    await gone();
  });

  test("search, the command palette and suggestions while typing are there and gone at once", async () => {
    await open();
    const line = find(".kushi-line").getBoundingClientRect();
    await mouse.click(line.left + 2, line.top + 5);
    await userEvent.keyboard("{Control>}o{/Control}");
    await expect.poll(() => isThere(".quick-switcher[open]")).toBe(true);
    const switcher = find(".quick-switcher");
    expect(switcher.getAnimations({ subtree: true })).toEqual([]);
    expect(getComputedStyle(switcher, "::backdrop").animationName).toBe("none");
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => isThere(".quick-switcher[open]")).toBe(false);
    expect(isThere("[data-leaving]")).toBe(false);
    await userEvent.keyboard("[[[[");
    await expect.poll(() => isThere(".kushi-link-suggestions:popover-open")).toBe(true);
    expect(find(".kushi-link-suggestions").getAnimations()).toEqual([]);
    await userEvent.keyboard("{Escape}");
    expect(isThere("[data-leaving]")).toBe(false);
  });

  test("a menu scrolled down goes as it is", async () => {
    const files = Array.from({ length: 60 }, (_, index) => `很多/第 ${index} 篇.md`);
    await openVaultOf(files, "/n/很多/第 1 篇.md");
    find(".breadcrumb-folder").click();
    await expect.poll(() => isThere(".folder-menu:popover-open [role=menuitem]")).toBe(true);
    await drawn();
    const scrolled = find(".folder-menu");
    scrolled.scrollTop = 300;
    expect(scrolled.scrollTop).toBe(300);
    find(".breadcrumb-folder").click();
    await seenLeaving();
    expect(leaving().scrollTop).toBe(300);
  });

  test("the dialog of a task goes too, the focus back on the task at once", async () => {
    const tasks = tasksFileText([storedTask("訂旅館", { day: "2026-12-24" })]);
    await openAppOn(vaultOf({ ".kushi/tasks.json": tasks }), "/week/2026-12-23");
    const title = await vi.waitUntil(() =>
      [...document.querySelectorAll<HTMLElement>("button")].find(({ textContent }) =>
        textContent.startsWith("訂旅館"),
      ),
    );
    title.click();
    await expect.poll(() => isThere(".task-dialog[open]")).toBe(true);
    const dialog = find(".task-dialog");
    holdMotion(0);
    const start = look(dialog);
    expect(start.opacity).toBe(0);
    finishMotion();
    await drawn();
    const end = look(dialog);
    expect(start.top - end.top).toBeCloseTo(8, 0);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => isThere("dialog[open]")).toBe(false);
    expect(document.activeElement?.closest("[data-leaving]")).toBeNull();
    expect(document.activeElement?.textContent).toContain("訂旅館");
    holdMotion(0);
    expectSeenAt(leaving(), end);
    expect(leaving().textContent).toContain("訂旅館");
    await gone();
  });

  test("for less motion nothing moves", async () => {
    await open();
    await commands.motion("reduce");
    noteMenuButton().click();
    await expect.poll(() => isThere(".menu:popover-open")).toBe(true);
    expect(menu().getAnimations()).toEqual([]);
    noteMenuButton().click();
    await expect.poll(() => isThere(".menu:popover-open")).toBe(false);
    expect(isThere("[data-leaving]")).toBe(false);
  });
});

describe("a Bottom Sheet", () => {
  beforeEach(() => showOnPhone());

  const openSheet = async () => {
    await open();
    noteMenuButton().focus();
    noteMenuButton().click();
    await expect.poll(() => isThere(".bottom-sheet[open]")).toBe(true);
    return find(".bottom-sheet[open]");
  };

  test("slides up from the bottom of the window, and down as it closes", async () => {
    const sheet = await openSheet();
    holdMotion(0);
    expect(look(sheet).top).toBeCloseTo(844, 0);
    expect(getComputedStyle(sheet, "::backdrop").opacity).toBe("0");
    finishMotion();
    const { top } = look(sheet);
    expect(top).toBeLessThan(700);
    await drawn();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => isThere(".bottom-sheet[open]")).toBe(false);
    expect(document.activeElement).toBe(noteMenuButton());
    holdMotion(0);
    expect(look(leaving()).top).toBeCloseTo(top, 0);
    holdMotion(0.999);
    expect(look(leaving()).top).toBeCloseTo(844, -1);
    await gone();
  });

  test("dragged away, it goes on down from where it is let go", async () => {
    const sheet = await openSheet();
    // On its way in still: it follows at once.
    holdMotion(0.5);
    const { top } = { top: 844 - sheet.offsetHeight };
    await mouse.down(200, top + 10);
    await mouse.move(200, top + 310);
    expect(look(sheet).top).toBeCloseTo(top + 300, 0);
    await mouse.up(200, top + 310);
    await expect.poll(() => isThere(".bottom-sheet[open]")).toBe(false);
    holdMotion(0);
    expect(look(leaving()).top).toBeCloseTo(top + 300, 0);
    await gone();
  });

  test("a little way only, it goes back and does not come in anew", async () => {
    const sheet = await openSheet();
    finishMotion();
    const { top } = look(sheet);
    await mouse.down(200, top + 10);
    await mouse.move(200, top + 30);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await mouse.move(200, top + 31);
    await mouse.up(200, top + 31);
    expect(look(sheet).top).toBeLessThan(top + 30);
    await expect.poll(() => look(sheet).top).toBe(top);
  });
});

test("a notice fades in, and out from where it was, the ones left in their place", async () => {
  const notices = createNotices(createManualClock());
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(<NoticeArea notices={notices} immersed={false} />));
  act(() => {
    notices.show({ key: "甲", tone: "info", text: "已經搬到「專案」" });
    notices.show({ key: "乙", tone: "danger", text: "沒有存進去" });
  });
  holdMotion(0);
  expect(look(find(".notice")).opacity).toBe(0);
  finishMotion();
  const end = look(find(".notice"));
  expect(end.opacity).toBe(1);
  await drawn();
  act(() => notices.dismiss("甲"));
  expect(document.querySelectorAll(".notice:not([data-leaving])")).toHaveLength(1);
  holdMotion(0);
  expect(leaving().textContent).toBe("已經搬到「專案」");
  expectSeenAt(leaving(), end);
  await gone();
  act(() => root.unmount());
});
