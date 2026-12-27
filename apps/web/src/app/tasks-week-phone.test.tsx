import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { showOnPhone, textsOf, unmountApps } from "./testing.tsx";
import { openAppOn, storedTask, tasksFileText, taskTitles, vaultOf } from "./tasks/testing.ts";

beforeEach(() => showOnPhone());
afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

test("一週 is on the same page, its days one under the other; a row opens the task's page", async () => {
  await openAppOn(
    vaultOf({
      ".kushi/tasks.json": tasksFileText([
        storedTask("還書", { day: "2026-12-21" }),
        storedTask("打包", { day: "2026-12-23" }),
      ]),
    }),
  );
  await expect.element(page.getByRole("button", { name: "新增任務", exact: true })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "一週" }));
  await expect.poll(() => textsOf(".week-day-name")).toHaveLength(7);
  expect(taskTitles()).toEqual(["還書", "打包"]);
  expect(textsOf(".week-day .task-date")).toEqual(["過期"]);
  // Each day has its own way to add one.
  expect(page.getByRole("button", { name: "新增任務", exact: true }).query()).toBeNull();
  expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
  await userEvent.click(page.getByRole("button", { name: "打包", exact: true }));
  await userEvent.click(page.getByRole("button", { name: "今天，「打包」的日期" }));
  await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "明天" }));
  await userEvent.click(page.getByRole("button", { name: "返回", exact: true }));
  await expect
    .poll(() => page.getByRole("region", { name: "週四 12/24" }).element().textContent)
    .toContain("打包");
});
