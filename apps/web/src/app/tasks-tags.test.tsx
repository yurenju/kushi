import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { textsOf, unmountApps } from "./testing.tsx";
import {
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  taskGroups,
  tasksFileText,
  taskTags,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { commit, compose } from "./typing-testing.ts";

const TASKS = ".kushi/tasks.json";

afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

/** Opens the app at `path` on a vault with `tasks`. */
const openApp = async (
  tasks: readonly StoredTask[],
  path = "/tasks",
  files: Readonly<Record<string, string>> = {},
) => {
  const app = await openAppOn(vaultOf({ [TASKS]: tasksFileText(tasks), ...files }), path);
  await expect.poll(taskTitles).not.toEqual([]);
  return app;
};

const plan = () => [
  storedTask("修腳踏車煞車 #2026-12", { day: "2026-12-23" }),
  storedTask("訂 #重要 旅館 #2026-12"),
  storedTask("看 #593 的說明 #重要"),
  storedTask("#2026-11", { status: "done" }),
];

const input = () => page.getByRole("textbox", { name: "新增任務" });
const titleBox = () => page.getByRole("textbox", { name: "任務的標題" });
const titleOf = (name: string) => page.getByRole("button", { name: `${name}，修改標題` });
const list = () => page.getByRole("listbox", { name: "標籤" });
/** What is listed, each tag with its number, and which of them is chosen. */
const listed = () => ({
  tags: textsOf(".tag-suggestions .tag-option"),
  chosen: document.querySelector(".tag-suggestions .tag-option[aria-selected=true]")?.textContent,
});
const storedTitles = (vault: Parameters<typeof storedFile>[0]) =>
  storedFile(vault).tasks.map(({ title }) => title);

describe("a task's tags", () => {
  test("are after its title in the list, in the order they were typed; the title is edited whole", async () => {
    const { vault, clock } = await openApp(plan());
    expect(taskGroups().map(([, , rows]) => rows)).toEqual([
      [["修腳踏車煞車", "今天"]],
      [
        ["看 #593 的說明", "排日期"],
        ["訂 旅館", "排日期"],
      ],
    ]);
    expect(taskTags()).toEqual([["#2026-12"], ["#重要"], ["#重要", "#2026-12"]]);

    await userEvent.click(titleOf("訂 旅館"));
    await expect.element(titleBox()).toHaveValue("訂 #重要 旅館 #2026-12");
    await userEvent.fill(titleBox(), "訂 旅館 #旅行");
    await userEvent.keyboard("{Enter}");
    await expect.poll(taskTags).toEqual([["#2026-12"], ["#重要"], ["#旅行"]]);
    clock.advance(1000);
    await expect.poll(() => storedTitles(vault)).toContain("訂 旅館 #旅行");
    expect(storedFile(vault).tasks[1]).toMatchObject({ title: "訂 旅館 #旅行", tags: ["旅行"] });
  });

  test("are beside one that is done, too, struck through as one with none", async () => {
    await openApp([
      storedTask("買票", { day: "2026-12-23" }),
      storedTask("打包 #旅行", { day: "2026-12-23" }),
    ]);
    const struck = () =>
      Array.from(
        document.querySelectorAll(".task-title"),
        (title) => getComputedStyle(title).textDecorationLine,
      );
    expect(struck()).toEqual(["none", "none"]);
    await userEvent.click(page.getByRole("checkbox", { name: "買票" }));
    await userEvent.click(page.getByRole("checkbox", { name: "打包" }));
    await expect.poll(struck).toEqual(["line-through", "line-through"]);
  });

  test("are its name when there is nothing else in the title", async () => {
    await openApp([storedTask("#2026-12 #重要")]);
    expect(taskTitles()).toEqual(["#2026-12 #重要"]);
    expect(taskTags()).toEqual([]);
  });

  test("leave the row as easy to open: a click beside them, too", async () => {
    await openApp(plan());
    const row = document.querySelector(".task-titled") ?? panic("no title with tags");
    const { right, top, bottom } = row.getBoundingClientRect();
    await mouse.click(right - 4, (top + bottom) / 2);
    await expect.element(titleBox()).toHaveValue("修腳踏車煞車 #2026-12");
  });

  test("are after those of a daily note, of the subtasks and of a project too", async () => {
    const trip = storedTask("去旅行 #2026-12", { day: "2026-12-23", folder: "旅行" });
    const files = { "旅行/README.md": "" };
    const under = storedTask("訂車票 #票", { parent: trip.id, day: "2026-12-23" });
    const { router } = await openApp([trip, under], "/day/2026-12-23", files);
    expect(textsOf(".daily-tasks .task-title")).toEqual(["去旅行", "訂車票"]);
    expect(taskTags()).toEqual([["#2026-12"], ["#票"]]);
    // Only its name: where it belongs.
    expect(textsOf(".task-parents")).toEqual(["去旅行"]);

    await router.navigate({ to: "/n/$", params: { _splat: "旅行/README.md" } });
    await expect.poll(() => textsOf(".main-note-title")).toEqual(["去旅行"]);
    expect(taskTags()).toEqual([["#票"]]);
    expect(document.title).toBe("去旅行 · 旅行");
    await expect.poll(() => textsOf(".note-list-name")).toContain("去旅行");
  });

  test("are not said with its name", async () => {
    await openApp(plan());
    await expect
      .element(page.getByRole("checkbox", { name: "修腳踏車煞車", exact: true }))
      .toBeVisible();
    const row = page.getByRole("listitem").filter({ hasText: "修腳踏車煞車" });
    await userEvent.hover(row);
    await userEvent.click(row.getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "連結目錄…" }));
    await userEvent.click(page.getByRole("option", { name: "建立新的目錄…" }));
    await expect
      .element(page.getByRole("dialog").getByRole("textbox", { name: "新目錄的名稱" }))
      .toHaveValue("修腳踏車煞車");
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("combobox")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await userEvent.hover(row);
    await userEvent.click(row.getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "刪除" }));
    await expect.poll(() => textsOf(".notice-text").join()).toContain("修腳踏車煞車");
    expect(textsOf(".notice-text").join()).not.toContain("#");
  });

  test("stay in the title of a main note that is renamed in the note list", async () => {
    const { vault, clock } = await openApp(
      [storedTask("去旅行 #2026-12", { folder: "旅行" })],
      "/tasks",
      {
        "旅行/README.md": "",
      },
    );
    const row = () =>
      Array.from(document.querySelectorAll<HTMLElement>(".note-list-row")).find(({ textContent }) =>
        textContent.includes("去旅行"),
      ) ?? panic("not in the note list");
    await expect.poll(() => textsOf(".note-list-row").join()).toContain("去旅行");
    row().focus();
    await userEvent.keyboard("{F2}");
    await expect.element(titleBox()).toHaveValue("去旅行 #2026-12");
    // It completes tags as the other boxes of a title do.
    await userEvent.keyboard("{End} #2026{Enter}");
    await expect.element(titleBox()).toHaveValue("去旅行 #2026-12 #2026-12 ");
    await userEvent.fill(titleBox(), "去遠足 #2026-12");
    await userEvent.keyboard("{Enter}");
    clock.advance(1000);
    await expect.poll(() => storedTitles(vault)).toEqual(["去遠足 #2026-12"]);
  });
});

describe("a tag typed in a title", () => {
  const typeIn = async (text: string) => {
    await userEvent.click(input());
    await userEvent.keyboard(text);
  };

  test("lists those used: the most to do first, then the later by name; what is typed narrows them", async () => {
    await openApp(plan());
    await typeIn("買燈泡 #");
    await expect.element(list()).toBeVisible();
    expect(listed()).toEqual({ tags: ["#重要2", "#2026-122", "#2026-110"], chosen: "#重要2" });
    await expect.element(page.getByRole("option", { name: "#重要，2 個未完成" })).toBeVisible();
    await userEvent.keyboard("2026");
    await expect.poll(listed).toEqual({ tags: ["#2026-122", "#2026-110"], chosen: "#2026-122" });
    // One that is new.
    await userEvent.keyboard("x");
    await expect.element(list()).not.toBeInTheDocument();
  });

  test("↑↓ choose one, and Enter or Tab puts it in with a space; the next Enter adds the task", async () => {
    const { vault, clock } = await openApp(plan());
    await typeIn("買燈泡 #{ArrowDown}{ArrowDown}{ArrowUp}{Enter}");
    await expect.element(input()).toHaveValue("買燈泡 #2026-12 ");
    await expect.element(list()).not.toBeInTheDocument();
    await userEvent.keyboard("#重{Tab}");
    await expect.element(input()).toHaveValue("買燈泡 #2026-12 #重要 ");
    await expect.element(input()).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(input()).toHaveValue("");
    clock.advance(1000);
    await expect.poll(() => storedTitles(vault)).toContain("買燈泡 #2026-12 #重要");
  });

  test("typed whole, nothing is listed: Enter adds the task", async () => {
    const { vault, clock } = await openApp(plan());
    await typeIn("買燈泡 #2026-12");
    await expect.element(list()).not.toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    clock.advance(1000);
    await expect.poll(() => storedTitles(vault)).toContain("買燈泡 #2026-12");
  });

  test("a click puts it in; before other text too, and it can be undone", async () => {
    await openApp(plan());
    await typeIn("買燈泡");
    await userEvent.keyboard("{Home}#");
    // Not a tag of its own: what is after it goes on.
    await userEvent.click(page.getByRole("option", { name: "#2026-12，2 個未完成" }));
    await expect.element(input()).toHaveValue("#2026-12 買燈泡");
    await expect.element(input()).toHaveFocus();
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.element(input()).toHaveValue("#買燈泡");
  });

  test("a change inside a tag that is there lists nothing: what is after the caret is its own", async () => {
    await openApp([storedTask("甲 #2027-01"), storedTask("乙 #2027-12")]);
    await typeIn("修車 #2026-12");
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}{Backspace}7");
    await expect.element(input()).toHaveValue("修車 #2027-12");
    expect(list().query()).toBeNull();
    await userEvent.keyboard("{Enter}");
    await expect.poll(taskTags).toHaveLength(3);
  });

  test("Esc closes the list alone: the next one is the box's", async () => {
    await openApp(plan());
    await userEvent.click(titleOf("修腳踏車煞車"));
    await userEvent.keyboard(" #");
    await expect.element(list()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(list()).not.toBeInTheDocument();
    await expect.element(titleBox()).toHaveValue("修腳踏車煞車 #2026-12 #");
    await userEvent.keyboard("{Escape}");
    await expect.element(titleBox()).not.toBeInTheDocument();
    await expect.poll(taskTags).toContainEqual(["#2026-12"]);
  });

  test("in the title of an open task, Tab puts it in, and only then goes on to the description", async () => {
    await openApp(plan());
    await userEvent.click(titleOf("修腳踏車煞車"));
    await userEvent.keyboard(" #重{Tab}");
    await expect.element(titleBox()).toHaveValue("修腳踏車煞車 #2026-12 #重要 ");
    await expect.element(titleBox()).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    await expect.element(titleBox()).not.toHaveFocus();
  });

  test("of a subtask lists them too, and so does quick add", async () => {
    await openApp(plan());
    await userEvent.click(titleOf("修腳踏車煞車"));
    await userEvent.click(page.getByRole("textbox", { name: "新增子任務" }));
    await userEvent.keyboard("買煞車皮 #重{Enter}");
    await expect
      .element(page.getByRole("textbox", { name: "新增子任務" }))
      .toHaveValue("買煞車皮 #重要 ");
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}k{/Shift}{/ControlOrMeta}");
    const box = page.getByRole("dialog", { name: "新增任務" }).getByRole("textbox");
    await expect.element(box).toHaveFocus();
    await userEvent.keyboard("買燈泡 #重");
    await expect.element(list()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(list()).not.toBeInTheDocument();
    await expect.element(box).toHaveValue("買燈泡 #重");
    // Nor again for this one, only for the next.
    await userEvent.keyboard("{Backspace}");
    await expect.element(list()).not.toBeInTheDocument();
    await userEvent.keyboard(" #重{Enter}");
    await expect.element(box).toHaveValue("買燈泡 # #重要 ");
  });

  test("goes with the caret: elsewhere in the title, or out of the box, nothing is listed", async () => {
    await openApp(plan());
    await typeIn("買 燈泡 #");
    await expect.element(list()).toBeVisible();
    await userEvent.keyboard("{Home}");
    await expect.element(list()).not.toBeInTheDocument();
    await userEvent.keyboard("{End}2");
    await expect.element(list()).toBeVisible();
    await userEvent.click(page.getByRole("heading", { name: "任務", exact: true }));
    await expect.element(list()).not.toBeInTheDocument();
  });

  test("lists eight at most, and says how many more there are", async () => {
    await openApp(
      Array.from({ length: 10 }, (_, index) =>
        storedTask(`事 #標${String(index).padStart(2, "0")}`),
      ),
    );
    await typeIn("買燈泡 #");
    await expect.element(list()).toBeVisible();
    expect(listed().tags).toHaveLength(8);
    await expect.element(page.getByText("還有 2 個，再打幾個字")).toBeVisible();
  });

  test.runIf(inChromium)("closed by Esc, it stays so when an input method goes on", async () => {
    await openApp(plan());
    await typeIn("買燈泡 #");
    await expect.element(list()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await compose("ㄓㄨㄥˋ");
    await commit("重");
    await expect.element(input()).toHaveValue("買燈泡 #重");
    expect(list().query()).toBeNull();
    await userEvent.keyboard("{Enter}");
    await expect.poll(taskTags).toContainEqual(["#重"]);
  });

  test.runIf(inChromium)(
    "the keys of an input method are its own; what it put in narrows the list",
    async () => {
      await openApp(plan());
      await typeIn("買燈泡 #");
      await expect.element(list()).toBeVisible();
      await compose("ㄓㄨㄥˋ");
      await expect.element(list()).not.toBeInTheDocument();
      await userEvent.keyboard("{Enter}");
      await expect.element(input()).toHaveValue("買燈泡 #ㄓㄨㄥˋ");
      await commit("重");
      await expect.element(input()).toHaveValue("買燈泡 #重");
      await expect.poll(listed).toEqual({ tags: ["#重要2"], chosen: "#重要2" });
      await userEvent.keyboard("{Enter}");
      await expect.element(input()).toHaveValue("買燈泡 #重要 ");
    },
  );
});
