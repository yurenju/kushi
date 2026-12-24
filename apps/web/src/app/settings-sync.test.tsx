// The settings that go with the vault (`.kushi/settings.json`) on two devices.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { settingsPath } from "@kushi/core/core/settings/index.ts";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { storedTask, tasksFileText } from "./tasks/testing.ts";
import { unmountApps } from "./testing.tsx";
import { openWithPhone } from "./two-devices-testing.ts";

afterEach(unmountApps);

/** A settings file changed at `hour` (UTC) to have the daily notes in `folder`. */
const settings = (folder: string, hour: number, more: object = {}) =>
  JSON.stringify({
    version: 1,
    changedAt: new Date(Date.UTC(2026, 11, 23, hour)).toISOString(),
    dailyNotes: { folder },
    ...more,
  });

/** The app at 09:00 UTC, on a vault whose settings file is `start`. */
const openApp = (start?: string, path = "/settings") =>
  openWithPhone(
    {
      "日記/2026-12-23.md": "喝咖啡。\n",
      [taskStorePath]: tasksFileText([storedTask("訂旅館", { day: "2026-12-23" })]),
      "日誌/a.md": "",
      "專案/a.md": "",
      ...(start === undefined ? {} : { [settingsPath]: start }),
    },
    path,
    new Date(Date.UTC(2026, 11, 23, 9)),
  );
const OTHERS = [taskStorePath, "專案/a.md", "日記/2026-12-23.md", "日誌/a.md"];

const folderBox = () => page.getByRole("button", { name: /^目錄/ });
const shows = (folder: string) =>
  expect.element(folderBox()).toHaveAccessibleName(`目錄 ${folder} 更改…`);
const choose = async (folder: string) => {
  await userEvent.click(folderBox());
  await userEvent.click(page.getByRole("option", { name: folder, exact: true }));
};

test("changed on another device, the open settings page has it", async () => {
  const app = await openApp(settings("日記", 1));
  await shows("日記");
  await app.changeThere(settingsPath, () => settings("專案", 2));
  await expect.element(folderBox()).toHaveAccessibleName("目錄 專案 更改…");
});

const DAILY = "/n/%E6%97%A5%E8%A8%98/2026-12-23.md";
const dailyTasks = () => page.getByRole("region", { name: /^任務，/ });

test("changed on another device, the daily note open has its tasks, or no longer", async () => {
  const app = await openApp(settings("專案", 1), DAILY);
  await expect.element(page.getByRole("main").getByText("喝咖啡。")).toBeVisible();
  await app.changeThere(settingsPath, () => settings("日記", 2));
  await expect.element(dailyTasks()).toBeVisible();
  await app.changeThere(settingsPath, () => settings("專案", 3));
  await expect.element(dailyTasks()).not.toBeInTheDocument();
});

test("a daily note opened offline has its tasks", async () => {
  const app = await openApp(settings("日記", 1), DAILY);
  await expect.element(dailyTasks()).toBeVisible();
  await app.router.navigate({ to: "/tasks" });
  app.goOffline();
  await app.router.navigate({ to: "/n/$", params: { _splat: "日記/2026-12-23.md" } });
  await expect.element(dailyTasks()).toBeVisible();
  await expect.element(page.getByRole("checkbox", { name: "訂旅館" })).toBeVisible();
});

describe.each([
  ["both changed it", settings("日記", 1)],
  ["both made it", undefined],
])("offline, %s: both have the whole of the later one, with no conflict copy", (_, start) => {
  const both = async (thereAt: number) => {
    const app = await openApp(start);
    await expect
      .element(folderBox())
      .toHaveAccessibleName(start === undefined ? "目錄 還沒選 選擇…" : "目錄 日記 更改…");
    app.goOffline();
    await choose("日誌");
    await shows("日誌");
    await expect.poll(() => app.vault.remote.pending()).toBe(1);
    const theirs = settings("專案", thereAt, { calendar: 1 });
    await app.changeThere(settingsPath, () => theirs);
    app.comeBack();
    await expect.poll(() => app.vault.remote.pending()).toBe(0);
    expect(await app.filesOnServer()).toEqual([settingsPath, ...OTHERS].toSorted());
    return { theirs, there: (await app.onServer(settingsPath))?.text };
  };

  test("the other device's", async () => {
    const { theirs, there } = await both(10);
    expect(there).toBe(theirs);
    await shows("專案");
  });

  test("this one's", async () => {
    const { there } = await both(8);
    expect(there).toContain('"folder": "日誌"');
    expect(there).not.toContain("calendar");
    await shows("日誌");
  });
});

test("both the settings and the tasks are there offline, on a device that never opened either", async () => {
  const app = await openWithPhone(
    {
      "a.md": "",
      [settingsPath]: settings("日記", 1),
      [taskStorePath]: '{"version":1,"tasks":[]}',
    },
    "/",
    new Date(Date.UTC(2026, 11, 23, 9)),
  );
  await expect.poll(() => app.cache.readNote(settingsPath)).toBeDefined();
  await expect.poll(() => app.cache.readNote(taskStorePath)).toBeDefined();
  app.goOffline();
  await app.router.navigate({ to: "/settings" });
  await shows("日記");
});

test("of a newer version there, it is left as it is, and what was chosen here is in a conflict copy", async () => {
  const app = await openApp(settings("日記", 1));
  await shows("日記");
  app.goOffline();
  await choose("日誌");
  await shows("日誌");
  await app.changeThere(settingsPath, () => '{"version":2}');
  app.comeBack();
  await expect.poll(() => app.vault.remote.pending()).toBe(0);
  expect((await app.onServer(settingsPath))?.text).toBe('{"version":2}');
  expect(await app.filesOnServer()).toContainEqual(
    expect.stringMatching(/^\.kushi\/settings（Kushi 衝突 .*）\.json$/),
  );
  await expect.element(page.getByRole("alert")).toMatchTextContent(/較新版本的 Kushi/);
});
