// The trash page (垃圾桶) in the phone layout.
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { addressOf, canBeTapped, showOnPhone, unmountApps } from "./testing.tsx";
import { bar, button, names, notice, openTrash } from "./trash/testing.ts";

beforeEach(() => showOnPhone());
afterEach(() => {
  unmountApps();
});

test("‹ leads from a file back to the list, and the list does not grow the history", async () => {
  const { router } = await openTrash();
  await userEvent.click(page.getByRole("link", { name: "購物清單" }));
  await expect.element(button("還原")).toBeVisible();
  const before = router.history.length;
  await userEvent.click(button("返回"));
  await expect.poll(() => addressOf(router)).toBe("/trash");
  expect(router.history.length).toBe(before);
});

test("what is selected is restored with the bar at the bottom, which nothing covers, on a narrow phone too", async () => {
  await showOnPhone(320, 640);
  await openTrash();
  await userEvent.click(button("選取"));
  await userEvent.click(button("全選"));
  const restore = bar().getByRole("button", { name: "還原" });
  expect(canBeTapped(restore.element())).toBe(true);
  expect(canBeTapped(button("全選").element())).toBe(true);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
  await userEvent.click(restore);
  await expect.poll(() => notice()[0]).toBe("已還原 6 個檔案。");
  expect(names()).toEqual([]);
  await expect.element(page.getByText("垃圾桶是空的。")).toBeVisible();
});
