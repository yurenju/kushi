import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { showOnPhone, textsOf, unmountApps } from "./testing.tsx";
import {
  openAppOn,
  storedFile,
  storedTask,
  tasksFileText,
  taskTags,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";

beforeEach(() => showOnPhone());
afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

test("篩選標籤 is a sheet; the tags in a row are only shown, and 新增任務 says which one it adds", async () => {
  const { vault, clock } = await openAppOn(
    vaultOf({
      ".kushi/tasks.json": tasksFileText([
        storedTask("訂旅館 #旅行 #2026-12"),
        storedTask("修煞車 #2026-12"),
      ]),
    }),
  );
  await expect.poll(taskTags).toEqual([["#2026-12"], ["#旅行", "#2026-12"]]);
  expect(page.getByRole("button", { name: /^只看/u }).query()).toBeNull();

  await userEvent.click(page.getByRole("button", { name: "篩選標籤" }));
  const sheet = page.getByRole("dialog", { name: "篩選標籤" });
  await expect.element(sheet.getByRole("combobox")).toHaveFocus();
  expect(textsOf(".tag-search .tag-option")).toEqual(["#2026-122", "#旅行1"]);
  await userEvent.click(sheet.getByRole("option", { name: /^#旅行/u }));
  await expect.element(sheet).not.toBeInTheDocument();
  await expect.poll(taskTitles).toEqual(["訂旅館"]);
  expect(taskTags()).toEqual([["#2026-12"]]);

  await userEvent.click(page.getByRole("button", { name: "新增任務", exact: true }));
  const box = page.getByRole("dialog", { name: "新增任務" }).getByRole("textbox");
  await expect.element(box).toHaveAttribute("placeholder", "新增任務，會加上 #旅行");
  await userEvent.keyboard("買車票{Enter}");
  await expect.poll(taskTitles).toEqual(["買車票", "訂旅館"]);
  clock.advance(1000);
  await expect.poll(() => storedFile(vault).tasks.at(-1)?.title).toBe("買車票 #旅行");

  await userEvent.click(page.getByRole("button", { name: "顯示全部任務" }));
  await expect.poll(taskTitles).toEqual(["買車票", "修煞車", "訂旅館"]);
  expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
});
