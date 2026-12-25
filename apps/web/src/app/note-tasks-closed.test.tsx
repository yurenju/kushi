// A task line and its task, one of them changed while the note was not open,
// or by another program (#503).
import { act } from "react";
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { changesOf, openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import { comeBack, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

const NOTE = "旅行.md";
const LINE = "- [ ] 買票 ^t-a1";
const task = () => ({ ...storedTask("買票"), id: "t-a1" });
const lines = () =>
  Array.from(document.querySelectorAll(".kushi-line"), (line) => line.textContent);

/** The app with the note `text`, which was open here before, and is closed now. */
const openedBefore = async (text = LINE) => {
  const vault = vaultOf({ [NOTE]: text, [taskStorePath]: tasksFileText([task()]) });
  const app = await openAppOn(vault, `/n/${encodeURIComponent(NOTE)}`);
  await expect.poll(() => document.querySelector("[data-text='沒排日期']")).not.toBeNull();
  const save = () => act(async () => app.clock.advance(1500));
  const open = async (path: string) => {
    await act(() => app.router.navigate({ to: "/n/$", params: { _splat: path } }));
    await expect.poll(() => document.querySelector("[data-text='沒排日期']")).not.toBeNull();
  };
  const toTasks = async () => {
    await act(() => app.router.navigate({ to: "/tasks" }));
    await expect.element(page.getByRole("textbox", { name: "新增任務" })).toBeVisible();
  };
  await toTasks();
  return { ...app, open, toTasks, save, text: (path = NOTE) => vault.textOf(path) };
};
const check = () => userEvent.click(page.getByRole("checkbox", { name: "買票" }));
const rename = async (title: string) => {
  await userEvent.click(page.getByRole("button", { name: "買票，修改標題" }));
  await userEvent.keyboard(`{Control>}a{/Control}${title}{Enter}`);
};

describe("a note closed", () => {
  test("follows what the task page changed once it is opened, its file as it was until then", async () => {
    const { open, save, text, vault } = await openedBefore(`${LINE}\n正文`);
    await rename("買車票");
    await userEvent.click(page.getByRole("checkbox", { name: "買車票" }));
    await save();
    expect(text()).toBe(`${LINE}\n正文`);
    await open(NOTE);
    await expect.poll(lines).toEqual(["- [x] 買車票", "正文"]);
    await save();
    expect(text()).toBe("- [x] 買車票 ^t-a1\n正文");
    expect(changesOf(vault, "買票")).toEqual([{ title: "買車票" }, { status: "done" }]);
  });

  test("changed by another program, its task follows, each a change of it", async () => {
    const { vault, open, save, text } = await openedBefore();
    vault.writeOutside(NOTE, "- [x] 買車票 ^t-a1");
    await open(NOTE);
    await save();
    expect(changesOf(vault, "買票")).toEqual([{ title: "買車票" }, { status: "done" }]);
    expect(text()).toBe("- [x] 買車票 ^t-a1");
  });

  test("a title there and a check here are both kept", async () => {
    const { vault, open, save, text } = await openedBefore();
    await check();
    vault.writeOutside(NOTE, "- [ ] 買車票 ^t-a1");
    await open(NOTE);
    await expect.poll(lines).toEqual(["- [x] 買車票"]);
    await save();
    expect(text()).toBe("- [x] 買車票 ^t-a1");
    expect(changesOf(vault, "買票")).toEqual([{ status: "done" }, { title: "買車票" }]);
  });

  test("a check it got from another device is not made again once taken back", async () => {
    const { vault, open, save, text } = await openedBefore();
    await check();
    await save();
    // The other device had the note follow the check.
    vault.writeOutside(NOTE, "- [x] 買票 ^t-a1");
    await check();
    await save();
    await open(NOTE);
    await expect.poll(lines).toEqual(["- [ ] 買票"]);
    await save();
    expect(text()).toBe(LINE);
    expect(changesOf(vault, "買票")).toEqual([{ status: "done" }, { status: "open" }]);
  });

  test("of two titles the task's stays, the note's is in its history", async () => {
    const { vault, open, save } = await openedBefore();
    await rename("買機票");
    vault.writeOutside(NOTE, "- [ ] 買車票 ^t-a1");
    await open(NOTE);
    await expect.poll(lines).toEqual(["- [ ] 買機票"]);
    await save();
    expect(changesOf(vault, "買票")).toEqual([
      { title: "買機票" },
      { title: "買車票" },
      { title: "買機票" },
    ]);
  });

  test("the line follows the task where nothing is known of them", async () => {
    const { vault, open, save } = await openedBefore();
    localStorage.clear();
    vault.writeOutside(NOTE, "- [x] 舊的 ^t-a1");
    await open(NOTE);
    await expect.poll(lines).toEqual(["- [ ] 買票"]);
    await save();
    expect(changesOf(vault, "買票")).toEqual([]);
  });

  test.each([["旅行（Kushi 衝突 12-10 09.05）"], ["旅行 (Kushi conflict 12-10 09.05)"]])(
    "the line follows the task where another device's note took its place, ours kept in %s",
    async (copy) => {
      const { vault, open, save } = await openedBefore();
      vault.writeOutside(NOTE, "- [x] 買票 ^t-a1\n別台的");
      vault.writeOutside(`${copy}.md`, `${LINE}\n這裡的`);
      comeBack();
      await expect.element(page.getByText(copy).first()).toBeVisible();
      await open(NOTE);
      await expect.poll(lines).toEqual(["- [ ] 買票", "別台的"]);
      await save();
      expect(changesOf(vault, "買票")).toEqual([]);
    },
  );

  test("with the ID taken off, the task stays", async () => {
    const { vault, router, save } = await openedBefore();
    vault.writeOutside(NOTE, "- [x] 買票");
    await act(() => router.navigate({ to: "/n/$", params: { _splat: NOTE } }));
    await expect.poll(lines).toEqual(["- [x] 買票"]);
    await save();
    expect(changesOf(vault, "買票")).toEqual([]);
  });

  test("is known where another program moved it", async () => {
    const { vault, open, save } = await openedBefore();
    vault.deleteOutside(NOTE);
    vault.writeOutside("東京/旅行.md", "- [x] 買票 ^t-a1");
    comeBack();
    await expect.element(page.getByText("旅行").first()).toBeVisible();
    await open("東京/旅行.md");
    await save();
    expect(changesOf(vault, "買票")).toEqual([{ status: "done" }]);
  });

  test("is known under the name it is given in Kushi", async () => {
    const { vault, open, toTasks, save } = await openedBefore();
    await open(NOTE);
    await userEvent.fill(page.getByRole("textbox", { name: "筆記名稱" }), "東京");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => vault.textOf("東京.md")).toBe(LINE);
    await toTasks();
    vault.writeOutside(NOTE, "另一篇");
    vault.writeOutside("東京.md", "- [x] 買票 ^t-a1");
    await open("東京.md");
    await save();
    expect(changesOf(vault, "買票")).toEqual([{ status: "done" }]);
  });
});

describe("a note open, changed by another program", () => {
  test("its task follows once the person comes back", async () => {
    const { vault, open, save } = await openedBefore();
    await open(NOTE);
    vault.writeOutside(NOTE, "- [x] 買票 ^t-a1\n正文");
    comeBack();
    await expect.poll(lines).toEqual(["- [x] 買票", "正文"]);
    await save();
    expect(changesOf(vault, "買票")).toEqual([{ status: "done" }]);
  });

  test("a change made here only to follow the task is no conflict with it", async () => {
    const { vault, open, save, text } = await openedBefore(`${LINE}\n正文`);
    await check();
    await save();
    vault.changeBeforeNextWrite(NOTE, `${LINE}\n正文，寫完了`);
    await open(NOTE);
    await expect.poll(lines).toEqual(["- [x] 買票", "正文"]);
    await save();
    await expect.poll(lines).toEqual(["- [x] 買票", "正文，寫完了"]);
    expect(text()).toBe("- [x] 買票 ^t-a1\n正文，寫完了");
    const listing = await vault.listTree();
    expect(JSON.stringify(listing)).not.toContain("衝突");
  });

  test("nor is the same change made by another device", async () => {
    const { vault, open, save, text } = await openedBefore();
    await check();
    await save();
    vault.changeBeforeNextWrite(NOTE, "- [x] 買票 ^t-a1");
    await open(NOTE);
    await expect.poll(lines).toEqual(["- [x] 買票"]);
    await save();
    expect(text()).toBe("- [x] 買票 ^t-a1");
    expect(JSON.stringify(await vault.listTree())).not.toContain("衝突");
  });

  test("what is typed while the two are merged is kept, the note closed meanwhile", async () => {
    const memory = vaultOf({
      [NOTE]: `${LINE}\n正文`,
      [taskStorePath]: tasksFileText([task()]),
    });
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const writes: string[] = [];
    const vault: MemoryVault = {
      ...memory,
      writeNote: async (path, text, expected) => {
        if (path === NOTE) {
          writes.push(text);
          await held;
        }
        return memory.writeNote(path, text, expected);
      },
    };
    const { clock, router } = await openAppOn(vault, `/n/${encodeURIComponent(NOTE)}`);
    await expect.poll(() => document.querySelector("[data-text='沒排日期']")).not.toBeNull();
    memory.changeBeforeNextWrite(NOTE, "- [x] 買票 ^t-a1\n正文");
    await userEvent.click(page.getByRole("textbox", { name: "" }).first());
    await userEvent.keyboard("{Control>}{End}{/Control}甲");
    await act(async () => clock.advance(1500));
    await expect.poll(() => writes).toHaveLength(1);
    await userEvent.keyboard("乙");
    await act(() => router.navigate({ to: "/tasks" }));
    release?.();
    await expect.poll(() => memory.textOf(NOTE)).toBe("- [x] 買票 ^t-a1\n正文甲乙");
    expect(JSON.stringify(await memory.listTree())).not.toContain("衝突");
  });
});

test("a line changed before the tasks are read, the note never opened here before, changes its task", async () => {
  const memory = vaultOf({ [NOTE]: `正文\n${LINE}`, [taskStorePath]: tasksFileText([task()]) });
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const vault: MemoryVault = {
    ...memory,
    readNote: async (path) => {
      if (path === taskStorePath) await held;
      return memory.readNote(path);
    },
  };
  const { clock } = await openAppOn(vault, `/n/${encodeURIComponent(NOTE)}`);
  await expect.poll(lines).toEqual(["正文", "- [ ] 買票"]);
  await userEvent.click(page.getByRole("textbox", { name: "" }).first());
  await userEvent.keyboard("{Control>}{End}{/Control}去東京");
  await act(async () => clock.advance(1500));
  release?.();
  await expect.poll(() => document.querySelector("[data-text='沒排日期']")).not.toBeNull();
  await userEvent.keyboard("{Control>}{Home}{/Control}");
  await act(async () => clock.advance(1500));
  expect(lines()).toEqual(["正文", "- [ ] 買票去東京"]);
  expect(changesOf(memory, "買票")).toEqual([{ title: "買票去東京" }]);
});
