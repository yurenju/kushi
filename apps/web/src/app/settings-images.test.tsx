// 圖片 on the settings page: how large an image converted to WebP (轉成 WebP) is at most.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { renderApp, textsOf, unmountApps } from "./testing.tsx";
import { SETTINGS } from "./today-testing.ts";

afterEach(unmountApps);

const open = async (settings?: Readonly<Record<string, unknown>>) => {
  const text = JSON.stringify({
    version: 1,
    changedAt: "2026-12-20T09:00:00.000Z",
    dailyNotes: { folder: "日記" },
    ...settings,
  });
  const vault = createMemoryVault({
    name: "筆記庫",
    files: { "a.md": "", ...(settings === undefined ? {} : { [SETTINGS]: text }) },
  });
  const clock = createManualClock(new Date(Date.UTC(2026, 11, 31, 9)));
  await renderApp("/settings", fakeVaultSource({ start: { _tag: "Ready", vault } }), { clock });
  await expect.element(size("2560 px")).toBeEnabled();
  return vault;
};
const section = () => page.getByRole("region", { name: "圖片" });
const size = (name: string) => section().getByRole("radio", { name, exact: true });
const box = () => section().getByRole("textbox", { name: "長邊最大幾 px" });
const stored = (vault: MemoryVault): unknown => {
  const file: unknown = JSON.parse(vault.textOf(SETTINGS) ?? "{}");
  return typeof file === "object" && file !== null && "images" in file ? file.images : undefined;
};

test("is 2560 until another is chosen; a choice is written at once, and the rest of the file stays", async () => {
  const vault = await open({ calendar: { weekStart: 1 } });
  const headings = textsOf(".settings-page h2");
  expect(headings.indexOf("圖片")).toBe(headings.indexOf("日、週、月") - 1);
  await expect.element(size("2560 px")).toBeChecked();
  expect(stored(vault)).toBeUndefined();
  for (const [name, maxEdge] of [
    ["1600 px", 1600],
    ["3840 px", 3840],
    ["不縮小", "original"],
    ["2560 px", 2560],
  ] as const) {
    await userEvent.click(size(name));
    await expect.poll(() => stored(vault)).toEqual({ maxEdge });
    await expect.element(size(name)).toBeChecked();
  }
  expect(vault.textOf(SETTINGS)).toContain("weekStart");
});

test("one's own is typed, written as it is left or on Enter, and there the next time", async () => {
  const vault = await open();
  await userEvent.click(size("自己填"));
  await expect.poll(() => stored(vault)).toEqual({ maxEdge: 2048 });
  await expect.element(box()).toHaveFocus();
  await userEvent.keyboard("1200{Enter}");
  await expect.poll(() => stored(vault)).toEqual({ maxEdge: 1200 });
  await userEvent.fill(box(), "1600");
  await userEvent.tab();
  await expect.poll(() => stored(vault)).toEqual({ maxEdge: 1600 });
  await expect.element(size("自己填")).toBeChecked();
});

test("one of one's own set before is shown as that; what is no size is not written, and it says so", async () => {
  const vault = await open({ images: { maxEdge: 1234 } });
  await expect.element(size("自己填")).toBeChecked();
  await expect.element(box()).toHaveValue("1234");
  for (const wrong of ["319", "16384", "大", ""]) {
    await userEvent.fill(box(), wrong);
    await userEvent.keyboard("{Enter}");
    await expect
      .element(section().getByRole("alert"))
      .toHaveTextContent("填 320 到 16383 的整數。");
    expect(stored(vault)).toEqual({ maxEdge: 1234 });
  }
  await userEvent.click(size("1600 px"));
  await expect.poll(() => stored(vault)).toEqual({ maxEdge: 1600 });
  await expect.element(section().getByRole("alert")).not.toBeInTheDocument();
});

test("the arrow keys go through all of them, past one's own", async () => {
  const vault = await open();
  await userEvent.click(size("3840 px"));
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(size("自己填")).toHaveFocus();
  await expect.poll(() => stored(vault)).toEqual({ maxEdge: 2048 });
  await userEvent.keyboard("{ArrowDown}");
  await expect.poll(() => stored(vault)).toEqual({ maxEdge: "original" });
});

test("what is wrong with one's own does not move the choice being clicked", async () => {
  await open({ images: { maxEdge: 1234 } });
  // From the choice above it: the page scrolls to the box.
  const top = () =>
    size("不縮小").element().getBoundingClientRect().top -
    size("自己填").element().getBoundingClientRect().top;
  const before = top();
  await userEvent.fill(box(), "1");
  await userEvent.keyboard("{Enter}");
  await expect.element(section().getByRole("alert")).toBeVisible();
  expect(top()).toBe(before);
});

test("cannot be changed where the file is a newer Kushi's", async () => {
  const vault = createMemoryVault({
    name: "筆記庫",
    files: { [SETTINGS]: JSON.stringify({ version: 2 }) },
  });
  await renderApp("/settings", fakeVaultSource({ start: { _tag: "Ready", vault } }));
  await expect.element(size("2560 px")).toBeDisabled();
  await expect.element(box()).toBeDisabled();
});
