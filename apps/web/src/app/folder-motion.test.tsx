// What a folder of the file tree opened or closed by hand looks like on its
// way (動態 in docs/design-system.md).
import { afterEach, beforeEach, expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { finishMotion, holdMotion, showMotion } from "../editor/view/testing.ts";
import { renderApp, showFileTreeIn, unmountApps } from "./testing.tsx";

beforeEach(async () => {
  showFileTreeIn("筆記庫");
  await showMotion();
});
afterEach(unmountApps);

const openTree = async (path = "/", inFolder = 3, tickets = 0) => {
  const notes = Array.from({ length: inFolder }, (_, index) => `旅行/第 ${index + 1} 天.md`);
  const more = Array.from({ length: tickets }, (_, index) => `旅行/票券/第 ${index} 張.md`);
  const files = Object.fromEntries(
    [...notes, ...more, "旅行/票券/車票.md", "清單.md"].map((p) => [p, ""]),
  );
  const vault = createMemoryVault({ name: "筆記庫", files });
  await renderApp(path, fakeVaultSource({ start: { _tag: "Ready", vault } }));
  await expect.element(page.getByRole("treeitem", { name: "旅行" })).toBeVisible();
};

const row = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-entry-path]")].find(
    ({ title }) => title === name || title === `${name}.md`,
  );
const folder = () => row("旅行") ?? panic("no folder");
/** What moves in the tree, but for a chevron. */
const moving = () =>
  document
    .getAnimations()
    .flatMap(({ effect }) => (effect instanceof KeyframeEffect ? [effect.target] : []))
    .filter((element) => element?.classList.contains("file-tree-level"));
const topOf = (name: string) => row(name)?.getBoundingClientRect().top ?? panic(`no ${name}`);
const turned = () => {
  const chevron = folder().querySelector("svg") ?? panic("no chevron");
  return getComputedStyle(chevron).rotate;
};

test("opened by a click, what is in it comes out from under it, the rows below making way", async () => {
  await openTree();
  const closed = topOf("清單");
  folder().click();
  expect(folder().ariaExpanded).toBe("true");
  holdMotion(0);
  expect(topOf("清單")).toBeCloseTo(closed);
  expect(turned()).toBe("0deg");
  holdMotion(0.2);
  const halfway = topOf("清單");
  expect(halfway).toBeGreaterThan(closed);
  finishMotion();
  expect(topOf("清單")).toBeGreaterThan(halfway);
  expect(turned()).toBe("90deg");
  await expect.poll(moving).toEqual([]);
});

test("closed, what was in it is gone but for what is seen of it, which cannot be pressed", async () => {
  await openTree();
  folder().click();
  finishMotion();
  const open = topOf("清單");
  folder().click();
  holdMotion(0);
  expect(topOf("清單")).toBeCloseTo(open);
  expect(folder().ariaExpanded).toBe("false");
  expect(row("第 1 天")).toBeUndefined();
  const [picture] = moving();
  expect(picture?.textContent).toContain("第 1 天");
  const { left, top } = picture?.getBoundingClientRect() ?? panic("nothing is seen to go");
  expect(picture?.contains(document.elementFromPoint(left + 60, top + 10))).toBe(false);
  await userEvent.keyboard("{Tab}");
  expect(picture?.contains(document.activeElement)).toBe(false);
  finishMotion();
  await expect.poll(() => picture?.isConnected).toBe(false);
});

test("pressed again on its way, it goes back from where it is", async () => {
  await openTree();
  folder().click();
  holdMotion(0.1);
  const halfway = topOf("清單");
  folder().click();
  holdMotion(0);
  expect(topOf("清單")).toBeCloseTo(halfway);
  folder().click();
  holdMotion(0);
  expect(topOf("清單")).toBeCloseTo(halfway);
  expect(moving()).toHaveLength(1);
});

test("with the keys it moves the same, and the next key goes on from there", async () => {
  await openTree();
  folder().focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(moving()).toHaveLength(1);
  await userEvent.keyboard("{ArrowRight}");
  expect(document.activeElement?.getAttribute("title")).toBe("票券");
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}{ArrowDown}");
  expect(document.activeElement?.getAttribute("title")).toBe("清單.md");
});

test("of a long folder only what fits in the window is seen to go", async () => {
  await openTree("/", 400);
  folder().click();
  finishMotion();
  folder().click();
  const [picture] = moving();
  expect(picture?.childElementCount).toBeLessThan(60);
  expect(picture?.getBoundingClientRect().height).toBeLessThanOrEqual(innerHeight);
});

test("nor of a long folder in it", async () => {
  await openTree("/n/旅行/票券/車票.md", 0, 400);
  finishMotion();
  folder().click();
  const [picture] = moving();
  expect(picture?.querySelectorAll("a, button").length).toBeLessThan(80);
});

test("opened for the note shown, as the tree comes up or for less motion, it is just open", async () => {
  await openTree("/n/旅行/第 1 天.md");
  await expect.element(page.getByRole("treeitem", { name: "第 1 天" })).toBeVisible();
  expect(moving()).toEqual([]);
  await commands.motion("reduce");
  folder().click();
  await expect.poll(() => row("第 1 天")).toBeUndefined();
  expect(moving()).toEqual([]);
});
