// The change history (修改紀錄) in the phone layout: the list, and what changed, each a page.
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { button, heading, listed, NOTE, openHistory, session, shown } from "./history/testing.ts";
import { addressOf, showOnPhone, unmountApps } from "./testing.tsx";

beforeEach(() => showOnPhone());
afterEach(() => {
  unmountApps();
  localStorage.clear();
});

test("更多 opens the list, a row what changed, and ‹ leads back up to the note", async () => {
  const { router } = await openHistory(`/n/${NOTE}`);
  await userEvent.click(button("更多"));
  await userEvent.click(page.getByRole("menuitem", { name: "修改紀錄" }));
  await expect.element(heading()).toHaveTextContent("修改紀錄");
  expect(document.querySelector(".history-header p")?.textContent).toBe("檸檬樹");
  await expect.poll(() => listed()[0]?.[1]?.[2]).toBe("加了 16 字");
  expect(shown()).toEqual([]);
  const before = router.history.length;

  await userEvent.click(session("14:18–14:52"));
  await expect.element(heading()).toHaveTextContent("1 月 1 日 14:18–14:52");
  await expect.poll(shown).toHaveLength(3);
  expect(listed()).toEqual([]);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);

  await userEvent.click(button("返回"));
  await expect.element(heading()).toHaveTextContent("修改紀錄");
  await userEvent.click(button("返回"));
  await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
  expect(router.history.length).toBe(before + 1);
});
