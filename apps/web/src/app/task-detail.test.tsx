// 任務內頁 (Task Detail Page): a task on a page of its own in the phone layout, and the ways there and back.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import {
  addressOf,
  comeBack,
  showKeyboard,
  showOnComputer,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { frame } from "./typing-testing.ts";

const TASKS = ".kushi/tasks.json";
const DAILY = "日記/2026-12-23.md";

beforeEach(() => showOnPhone());
afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const LIST = "## 衣服\n- [ ] 外套\n- [ ] 襪子\n\n## 其他\n- [ ] 牙刷";
const packing = (): readonly StoredTask[] => [
  { ...storedTask("打包行李", { day: "2026-12-23", description: LIST }), id: "pack" },
  { ...storedTask("訂旅館", { day: "2026-12-24" }), id: "hotel" },
];
const open = async (path: string, tasks: readonly StoredTask[] = packing()) => {
  // Where another test left it, it could be over a row.
  await mouse.move(0, 0);
  return openAppOn(
    vaultOf({
      [TASKS]: tasksFileText(tasks),
      ".kushi/settings.json": JSON.stringify({
        version: 1,
        changedAt: "2026-12-20T09:00:00.000Z",
        dailyNotes: { folder: "日記" },
      }),
      [DAILY]: "今天的事\n",
    }),
    path,
  );
};

const heading = (name: string) => page.getByRole("heading", { name, level: 1 });
const titleBox = () => page.getByRole("textbox", { name: "任務的標題" });
const description = () => page.getByRole("textbox", { name: "說明" });
const rowOf = (title: string) => page.getByRole("button", { name: new RegExp(`^${title}`) });
const backButton = () => page.getByRole("button", { name: "返回", exact: true });
const day = () => page.getByRole("button", { name: /的日期|排日期/ });
const many = () =>
  Array.from({ length: 30 }, (_, index) => ({
    ...storedTask(`第 ${index + 1} 件`, { day: "2026-12-23" }),
    id: `many-${index + 1}`,
  }));

describe("a tap on a task", () => {
  test("opens its page: title, day and the description as a note's text, with nothing to type in yet", async () => {
    const { router } = await open("/tasks");
    await userEvent.click(rowOf("打包行李"));
    await expect.element(heading("打包行李")).toHaveFocus();
    expect(addressOf(router)).toBe("/tasks/pack");
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(day()).toHaveTextContent("今天");
    const styleOf = (element: Element | null) => getComputedStyle(element ?? panic("not there"));
    const text = description().element();
    expect(styleOf(text)).toMatchObject({ fontSize: "18px", lineHeight: "31px" });
    const title = Number.parseFloat(styleOf(text.querySelector('[data-level="2"]')).fontSize);
    expect(title).toBeGreaterThan(20);
    const boxes = [heading("打包行李"), day(), description()].map((part) =>
      part.element().getBoundingClientRect(),
    );
    for (const [index, box] of boxes.slice(1).entries()) {
      expect(box.top).toBeGreaterThanOrEqual((boxes[index]?.bottom ?? Infinity) - 2);
    }
    expect(document.documentElement.scrollWidth).toBe(innerWidth);
  });

  test.each(["‹", "the system's back"])(
    "far down the list: %s goes back there, to the row",
    async (how) => {
      const { router } = await open("/tasks", many());
      await expect.poll(taskTitles).toHaveLength(30);
      rowOf("第 20 件").element().scrollIntoView({ block: "center" });
      const { scrollY: before } = window;
      expect(before).toBeGreaterThan(200);
      await userEvent.click(rowOf("第 20 件"));
      await expect.element(heading("第 20 件")).toBeVisible();
      await expect.poll(() => window.scrollY).toBe(0);
      if (how === "‹") await userEvent.click(backButton());
      else router.history.back();
      await expect.element(rowOf("第 20 件")).toHaveFocus();
      expect(addressOf(router)).toBe("/tasks");
      await expect.poll(() => Math.abs(window.scrollY - before)).toBeLessThan(2);
    },
  );

  test("in 一週 of another week, and in a daily note, goes back there too", async () => {
    const { router } = await open(`/n/${DAILY}`);
    await userEvent.click(rowOf("打包行李"));
    await expect.element(heading("打包行李")).toBeVisible();
    await userEvent.click(backButton());
    await expect.element(rowOf("打包行李")).toHaveFocus();
    expect(addressOf(router)).toBe(`/n/${DAILY}`);
    await userEvent.click(page.getByRole("button", { name: "週", exact: true }));
    await userEvent.click(page.getByRole("button", { name: "下一週" }));
    await userEvent.click(page.getByRole("button", { name: "下一週" }));
    const range = () => textsOf(".week-range");
    const shown = range();
    await userEvent.click(page.getByRole("textbox", { name: "新增任務" }).first());
    await userEvent.keyboard("掃墓{Enter}");
    await userEvent.click(rowOf("掃墓"));
    await expect.element(heading("掃墓")).toBeVisible();
    await userEvent.click(backButton());
    await expect.element(rowOf("掃墓")).toHaveFocus();
    expect(range()).toEqual(shown);
  });
});

describe("opened from its address", () => {
  test("it is there; ‹ goes to the task page in its place", async () => {
    const { router } = await open("/tasks/pack");
    await expect.element(heading("打包行李")).toBeVisible();
    const { length } = router.history;
    await userEvent.click(backButton());
    await expect.poll(() => addressOf(router)).toBe("/tasks");
    expect(router.history.length).toBe(length);
    await expect.element(rowOf("訂旅館")).toBeVisible();
  });

  test("a subtask's ‹ goes to the task above it", async () => {
    const { router } = await open("/tasks/coat", [
      ...packing(),
      { ...storedTask("找外套", { parent: "pack" }), id: "coat" },
    ]);
    await expect.element(heading("找外套")).toBeVisible();
    await userEvent.click(backButton());
    await expect.element(heading("打包行李")).toBeVisible();
    expect(addressOf(router)).toBe("/tasks/pack");
  });

  test("on a computer the list has it open", async () => {
    await showOnComputer();
    const { router } = await open("/tasks/pack");
    await expect.element(titleBox()).toHaveValue("打包行李");
    await expect.element(rowOf("訂旅館")).toBeVisible();
    await expect.poll(() => addressOf(router)).toBe("/tasks");
  });

  test("with no such task, it says so, and ‹ still leads on", async () => {
    const { router } = await open("/tasks/nothing");
    await expect.element(heading("這個任務已經不在了")).toHaveFocus();
    await userEvent.click(backButton());
    await expect.poll(() => addressOf(router)).toBe("/tasks");
  });
});

describe("on its page", () => {
  test("another day, its box and ⋯ change it, and the page stays", async () => {
    const { router, vault, clock } = await open("/tasks/hotel");
    await userEvent.click(day());
    const sheet = page.getByRole("dialog", { name: "排日期" });
    await userEvent.click(sheet.getByRole("button", { name: "今天" }));
    await expect.element(sheet).not.toBeInTheDocument();
    await expect.element(day()).toHaveTextContent("今天");
    await userEvent.click(page.getByRole("checkbox", { name: "訂旅館" }));
    await expect.element(page.getByRole("checkbox", { name: "訂旅館" })).toBeChecked();
    await userEvent.click(page.getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "標成已取消" }));
    await expect.element(page.getByText("今天取消")).toBeVisible();
    expect(addressOf(router)).toBe("/tasks/hotel");
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "訂旅館"))
      .toEqual([{ day: "2026-12-23" }, { status: "done" }, { status: "cancelled" }]);
  });

  test("刪除 goes back to where it was opened, and can be undone there", async () => {
    const { router } = await open("/tasks");
    await userEvent.click(rowOf("訂旅館"));
    await expect.element(heading("訂旅館")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "刪除" }));
    await expect.poll(() => addressOf(router)).toBe("/tasks");
    await expect.poll(taskTitles).toEqual(["打包行李"]);
    await userEvent.click(page.getByRole("button", { name: "復原" }));
    await expect.poll(taskTitles).toEqual(["打包行李", "訂旅館"]);
  });

  test("Enter in the title and Esc in the description only end the typing", async () => {
    const { router, vault, clock } = await open("/tasks/hotel");
    await userEvent.click(heading("訂旅館").getByRole("button"));
    await userEvent.keyboard("和車票{Enter}");
    await expect.element(heading("訂旅館和車票")).toHaveFocus();
    await userEvent.click(description());
    await userEvent.keyboard("靠車站{Escape}");
    await expect.element(heading("訂旅館和車票")).toHaveFocus();
    await expect.element(description()).toHaveTextContent("靠車站");
    expect(addressOf(router)).toBe("/tasks/hotel");
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "訂旅館"))
      .toEqual([{ title: "訂旅館和車票" }, { description: "靠車站" }]);
  });

  test("a tap far below an empty description writes in it, and the top bar goes until the keyboard does", async () => {
    await open("/tasks/hotel");
    await expect.element(description()).toBeVisible();
    expect(document.querySelector(".task-text")?.getAttribute("data-hint")).toBe("加上說明");
    await mouse.click(200, innerHeight - 60);
    await expect.element(description()).toHaveFocus();
    await showKeyboard(420);
    await userEvent.keyboard("靠車站");
    const bar = page.getByRole("banner");
    await expect.element(bar).toHaveAttribute("data-immersed", "true");
    await showKeyboard(innerHeight);
    await expect.element(bar).toHaveAttribute("data-immersed", "false");
  });

  test("changed on another device, it shows at once, but not over what is typed", async () => {
    const { vault } = await open("/tasks/hotel");
    const write = (text: string, id: string, at: string) => {
      const { tasks } = storedFile(vault);
      vault.writeOutside(
        TASKS,
        tasksFileText(
          tasks.map((task) =>
            task.id === "hotel"
              ? {
                  ...task,
                  description: text,
                  changes: [...task.changes, { id, at, set: { description: text } }],
                }
              : task,
          ),
        ),
      );
      comeBack();
    };
    await expect.element(heading("訂旅館")).toBeVisible();
    write("靠車站", "there-1", "2026-12-22T01:00:00.000Z");
    await expect.element(description()).toHaveTextContent("靠車站");
    await userEvent.click(heading("訂旅館").getByRole("button"));
    await userEvent.keyboard("一間");
    const reads = vi.spyOn(vault, "readNote");
    write("靠海邊", "there-2", "2026-12-22T02:00:00.000Z");
    await expect
      .poll(() => reads.mock.settledResults.map(({ type }) => type))
      .toContain("fulfilled");
    await frame();
    await expect.element(titleBox()).toHaveValue("訂旅館一間");
    await expect.element(description()).toHaveTextContent("靠車站");
    await userEvent.keyboard("{Enter}");
    await expect.element(description()).toHaveTextContent("靠海邊");
    await expect.element(heading("訂旅館一間")).toBeVisible();
  });
});

test("left half typed by the system's back, both are kept, in one change", async () => {
  const { router, vault, clock } = await open("/tasks");
  await userEvent.click(rowOf("訂旅館"));
  await userEvent.click(heading("訂旅館").getByRole("button"));
  await userEvent.keyboard("和車票");
  await userEvent.click(description());
  await userEvent.keyboard("靠車站");
  router.history.back();
  await expect.poll(taskTitles).toEqual(["打包行李", "訂旅館和車票"]);
  clock.advance(1000);
  await expect
    .poll(() => changesOf(vault, "訂旅館"))
    .toEqual([{ title: "訂旅館和車票", description: "靠車站" }]);
});

test("the window crossing 720px again and again, the history gets no longer", async () => {
  const { router } = await open("/tasks");
  await userEvent.click(rowOf("訂旅館"));
  await expect.element(heading("訂旅館")).toBeVisible();
  const { length } = router.history;
  for (let turn = 0; turn < 2; turn += 1) {
    await showOnComputer();
    await expect.element(titleBox()).toHaveValue("訂旅館");
    await showOnPhone();
    await expect.poll(() => addressOf(router)).toBe("/tasks/hotel");
    await expect.element(heading("訂旅館")).toBeVisible();
  }
  expect(router.history.length).toBe(length);
  await userEvent.click(backButton());
  await expect.poll(() => addressOf(router)).toBe("/tasks");
});
