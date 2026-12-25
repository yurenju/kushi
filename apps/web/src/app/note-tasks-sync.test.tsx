// The task lines of one note on two devices (#503): each changes something, or
// follows what the other did, and no conflict copy (衝突副本) comes of it.
import { act } from "react";
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TaskEdit } from "@kushi/core/core/tasks/index.ts";
import { childPath } from "@kushi/core/core/vault/index.ts";
import { copyMark as chineseMark } from "@kushi/core/core/saving/copy-mark-testing.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import { ServerUnreachable, type ServerVault } from "@kushi/core/sync/index.ts";
import { kushiServerAdapter } from "../adapters/kushi-server-vault.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { edited, TASKS } from "@kushi/core/sync/tasks-file-testing.ts";
import { storedIn } from "./tasks/testing.ts";
import { unmountApps } from "./testing.tsx";
import { openWithPhone } from "./two-devices-testing.ts";

afterEach(unmountApps);

const NOTE = childPath(undefined, "旅行.md");
const START = "- [ ] 訂旅館 ^t-1\n正文";
const at = (hour: number) => new Date(2026, 11, 23, hour);
const minuteOf = (hour: number) => (at(hour).getTime() - Date.UTC(2026, 11, 23, 9)) / 60_000;
const HOTEL = edited(undefined, {
  task: "t-1",
  changeId: "made",
  set: { title: "訂旅館" },
  minute: minuteOf(7),
});
const editor = () => page.getByRole("textbox", { name: "" }).first();
const lines = () =>
  Array.from(document.querySelectorAll(".kushi-line"), (line) => line.textContent);

/** The app on the note at 09:00, and what the other device does; `undated` is what it says of a task with no day. */
const openApp = async (undated = "沒排日期") => {
  const app = await openWithPhone(
    { [NOTE]: START, [TASKS]: HOTEL },
    `/n/${encodeURIComponent(NOTE)}`,
    at(9),
  );
  await expect.poll(() => document.querySelector(`[data-text='${undated}']`)).not.toBeNull();
  const taskThere = async () => {
    const task = storedIn((await app.onServer(TASKS))?.text).tasks[0];
    return { title: task?.title, status: task?.status };
  };
  return {
    ...app,
    taskThere,
    noteThere: async () => (await app.onServer(NOTE))?.text,
    editThere: (set: TaskEdit) =>
      app.changeThere(TASKS, (text) =>
        edited(text, { task: "t-1", changeId: "there", set, minute: minuteOf(8) }),
      ),
    writeThere: (text: string) => app.changeThere(NOTE, () => text),
    save: () => act(async () => app.clock.advance(1500)),
    toTasks: () => act(() => app.router.navigate({ to: "/tasks" })),
    toNote: () => act(() => app.router.navigate({ to: "/n/$", params: { _splat: NOTE } })),
  };
};
type App = Awaited<ReturnType<typeof openApp>>;

const checkOnTaskPage = async (app: App) => {
  await app.toTasks();
  await userEvent.click(page.getByRole("checkbox", { name: "訂旅館" }));
  await app.save();
};
/** Both sides have the note as `text`, the task as `task`, and there is no other file. */
const expectBoth = async (app: App, text: string, task: object) => {
  await expect.poll(app.noteThere).toBe(text);
  await expect.poll(app.taskThere).toEqual(task);
  await expect.poll(lines).toEqual(text.replaceAll(" ^t-1", "").split("\n"));
  await app.save();
  expect(await app.noteThere()).toBe(text);
  expect(await app.taskThere()).toEqual(task);
  expect(await app.filesOnServer()).toEqual([TASKS, NOTE].toSorted());
};

const DONE = "- [x] 訂旅館 ^t-1\n正文";

describe("a change of the other device's, which wrote it in the note too", () => {
  test.each(["the note", "the tasks"] as const)("%s arriving first", async (first) => {
    const app = await openApp();
    const steps = [() => app.writeThere(DONE), () => app.editThere({ status: "done" })];
    for (const step of first === "the note" ? steps : steps.toReversed()) {
      await step();
      await expect.poll(lines).toEqual(["- [x] 訂旅館", "正文"]);
    }
    await expectBoth(app, DONE, { title: "訂旅館", status: "done" });
  });

  test("while the note followed it here, offline", async () => {
    const app = await openApp();
    await app.editThere({ status: "done" });
    await expect.poll(lines).toEqual(["- [x] 訂旅館", "正文"]);
    app.goOffline();
    await app.save();
    await app.writeThere(DONE);
    app.comeBack();
    await expectBoth(app, DONE, { title: "訂旅館", status: "done" });
  });
});

describe("both devices changing the task and the note, one of them offline", () => {
  test("checked here on the task page, given another title there", async () => {
    const app = await openApp();
    app.goOffline();
    await checkOnTaskPage(app);
    await app.toNote();
    await expect.poll(lines).toEqual(["- [x] 訂旅館", "正文"]);
    await app.save();
    await app.editThere({ title: "訂飯店" });
    await app.writeThere("- [ ] 訂飯店 ^t-1\n正文");
    app.comeBack();
    await expectBoth(app, "- [x] 訂飯店 ^t-1\n正文", { title: "訂飯店", status: "done" });
  });

  test("checked here, the note written in there", async () => {
    const app = await openApp();
    app.goOffline();
    await checkOnTaskPage(app);
    await app.toNote();
    await expect.poll(lines).toEqual(["- [x] 訂旅館", "正文"]);
    await app.save();
    await app.writeThere(`${START}寫完了`);
    app.comeBack();
    await expectBoth(app, `${DONE}寫完了`, { title: "訂旅館", status: "done" });
  });

  test("written in here, checked there", async () => {
    const app = await openApp();
    app.goOffline();
    await userEvent.click(editor());
    await userEvent.keyboard("{Control>}{End}{/Control}寫完了");
    expect(lines()).toEqual(["- [ ] 訂旅館", "正文寫完了"]);
    await app.save();
    await app.editThere({ status: "done" });
    await app.writeThere(DONE);
    app.comeBack();
    await expectBoth(app, `${DONE}寫完了`, { title: "訂旅館", status: "done" });
  });

  test("a title half typed here, checked there", async () => {
    const app = await openApp();
    app.goOffline();
    await userEvent.click(editor());
    // To the title's end from the line below: End itself is each browser's own.
    await userEvent.keyboard("{Control>}{End}{/Control}{Home}{ArrowLeft}兩晚");
    await expect.poll(lines).toEqual(["- [ ] 訂旅館兩晚", "正文"]);
    await app.save();
    await app.editThere({ status: "done" });
    await app.writeThere(DONE);
    app.comeBack();
    await expect.poll(app.noteThere).toBe("- [x] 訂旅館兩晚 ^t-1\n正文");
    await app.toTasks();
    await app.toNote();
    await expectBoth(app, "- [x] 訂旅館兩晚 ^t-1\n正文", { title: "訂旅館兩晚", status: "done" });
  });

  test("written in here again while the check is merged", async () => {
    const app = await openApp();
    app.goOffline();
    await userEvent.click(editor());
    await userEvent.keyboard("{Control>}{End}{/Control}甲");
    await app.save();
    await app.editThere({ status: "done" });
    await app.writeThere(DONE);
    app.comeBack();
    await userEvent.keyboard("乙");
    await expect.poll(lines).toContain("正文甲乙");
    await app.save();
    await expectBoth(app, `${DONE}甲乙`, { title: "訂旅館", status: "done" });
  });

  test("the note written in on both is kept twice, and the check stays", async () => {
    const app = await openApp();
    app.goOffline();
    await checkOnTaskPage(app);
    await app.toNote();
    await userEvent.click(editor());
    await userEvent.keyboard("{Control>}{End}{/Control}這裡");
    await app.save();
    await app.writeThere(`${START}那裡`);
    app.comeBack();
    await expect.poll(app.filesOnServer).toHaveLength(3);
    // Opened again, it is the other device's, whose line was never checked: no change of the line.
    await app.toTasks();
    await app.toNote();
    await expect.poll(lines).toEqual(["- [x] 訂旅館", "正文那裡"]);
    await app.save();
    expect(await app.taskThere()).toEqual({ title: "訂旅館", status: "done" });
    await expect.poll(app.noteThere).toBe(`${DONE}那裡`);
  });
});

describe("the note written in on both, the app here in English and the one there in Chinese", () => {
  /** The app of the other device, as far as its vault goes, which can be cut off. */
  const otherApp = async (server: ServerVault) => {
    const state = { reachable: true };
    const guarded =
      <A extends unknown[], T>(call: (...args: A) => Promise<T>) =>
      async (...args: A) =>
        state.reachable ? call(...args) : err(new ServerUnreachable("offline"));
    const events = new EventTarget();
    const { vault } = kushiServerAdapter(
      "日記本",
      {
        ...server,
        list: guarded(server.list),
        changesSince: guarded(server.changesSince),
        read: guarded(server.read),
        readMany: guarded(server.readMany),
        write: guarded(server.write),
        create: guarded(server.create),
      },
      { copyMark: chineseMark, events, now: () => at(9) },
    );
    await vault.listTree();
    const opened = await vault.readNote(NOTE);
    if (opened._tag === "Err") return panic("the note cannot be read there", opened.error);
    return {
      vault,
      write: async (text: string) => {
        const written = await vault.writeNote(NOTE, text, opened.value.version);
        expect(written._tag).toBe("Ok");
      },
      setReachable: (reachable: boolean) => {
        state.reachable = reachable;
        events.dispatchEvent(new Event(reachable ? "online" : "offline"));
      },
    };
  };
  const writeHere = async (app: App) => {
    await checkOnTaskPage(app);
    await app.toNote();
    await userEvent.click(editor());
    await userEvent.keyboard("{Control>}{End}{/Control}這裡");
    await app.save();
  };
  /** One copy, whoever made it, however long both go on; the task is done, and so says the note. */
  const expectOneCopy = async (app: App, copy: string, copied: string, kept: string) => {
    const files = [TASKS, NOTE, copy].toSorted();
    await expect.poll(app.filesOnServer).toEqual(files);
    expect((await app.onServer(childPath(undefined, copy)))?.text).toBe(copied);
    await app.toTasks();
    await app.toNote();
    await expect.poll(lines).toEqual(kept.replaceAll(" ^t-1", "").split("\n"));
    await app.save();
    await expect.poll(app.noteThere).toBe(kept);
    expect(await app.taskThere()).toEqual({ title: "訂旅館", status: "done" });
    expect(await app.filesOnServer()).toEqual(files);
  };

  test("this one sending later: the copy is named in English", async () => {
    await showIn("en");
    const app = await openApp("No date");
    const other = await otherApp(app.phone);
    app.goOffline();
    await writeHere(app);
    await other.write(`${START}那裡`);
    app.comeBack();
    await expectOneCopy(app, "旅行 (Kushi conflict 12-23 09.00).md", `${DONE}這裡`, `${DONE}那裡`);
    await other.vault.listTree();
    expect(other.vault.remote.pending()).toBe(0);
  });

  test("the other one sending later: the copy is named in Chinese", async () => {
    await showIn("en");
    const app = await openApp("No date");
    const other = await otherApp(app.phone);
    other.setReachable(false);
    await other.write(`${START}那裡`);
    await writeHere(app);
    await expect.poll(app.noteThere).toBe(`${DONE}這裡`);
    other.setReachable(true);
    await expectOneCopy(app, "旅行（Kushi 衝突 12-23 09.00）.md", `${START}那裡`, `${DONE}這裡`);
  });
});
