// What the sidebar looks like as it opens and closes (動態 in
// docs/design-system.md): it slides, and the text moves along.
import { afterEach, beforeEach, expect, test } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { mouse, finishMotion, holdMotion, showMotion } from "../editor/view/testing.ts";
import { openCanvas, vaultWith } from "./canvas-testing.ts";
import { openSideBySide } from "./panes-testing.ts";
import { renderApp, showOnComputer, showOnPhone, unmountApps } from "./testing.tsx";

beforeEach(async () => {
  await showOnComputer();
  await showMotion();
});
afterEach(unmountApps);

const LONG = Array.from({ length: 80 }, (_, index) => `第 ${index} 段${"的內容".repeat(30)}`);

const vault = () =>
  createMemoryVault({
    name: "筆記庫",
    files: { "甲.md": LONG.join("\n"), "乙.md": "乙的內容\n", "專案/丙.md": "" },
  });

const openNote = async () => {
  const app = await renderApp(
    "/n/甲.md",
    fakeVaultSource({ start: { _tag: "Ready", vault: vault() } }),
  );
  await expect.poll(() => document.querySelector(".kushi-line")?.textContent).toContain("第 0 段");
  return app;
};

const find = (selector: string) =>
  document.querySelector<HTMLElement>(selector) ?? panic(`no ${selector}`);
const sidebar = () => find(".sidebar");
const toggle = () => find(".sidebar-toggle");
const left = (element: Element) => element.getBoundingClientRect().left;
const line = () => find(".kushi-line");
const finish = async () => {
  finishMotion();
  await expect.poll(() => document.querySelector("[data-sidebar-moves]")).toBeNull();
};
const isMoving = () => document.querySelector("[data-sidebar-moves]") !== null;

test("closed with ☰, it slides out, the text along to where it goes, wrapped as it will be", async () => {
  await openNote();
  const open = left(line());
  toggle().click();
  expect(toggle().ariaExpanded).toBe("false");
  holdMotion(0);
  expect(left(sidebar())).toBeCloseTo(0);
  expect(left(line())).toBeCloseTo(open, 0);
  const height = line().offsetHeight;
  holdMotion(0.2);
  expect(left(sidebar())).toBeLessThan(0);
  expect(left(sidebar())).toBeGreaterThan(-240);
  const halfway = left(line());
  expect(halfway).toBeLessThan(open);
  await finish();
  expect(getComputedStyle(sidebar()).display).toBe("none");
  expect(left(line())).toBeLessThan(halfway);
  expect(line().offsetHeight).toBe(height);
});

test("opened with the shortcut, it slides in, over the text that makes way", async () => {
  await openNote();
  toggle().click();
  await finish();
  const closed = left(line());
  await userEvent.keyboard("{Control>}{Shift>}\\{/Shift}{/Control}");
  holdMotion(0);
  expect(toggle().ariaExpanded).toBe("true");
  expect(left(sidebar())).toBeCloseTo(-240);
  expect(left(line())).toBeCloseTo(closed, 0);
  await finish();
  expect(left(sidebar())).toBe(0);
  expect(left(line())).toBeGreaterThan(closed);
});

test("in a window with little room, the text is seen from the start as it makes way", async () => {
  await page.viewport(800, 700);
  await openNote();
  toggle().click();
  await finish();
  toggle().click();
  holdMotion(0);
  const { left: x, top } = line().getBoundingClientRect();
  expect(x).toBeLessThan(200);
  expect(line().contains(document.elementFromPoint(x + 2, top + 4))).toBe(true);
});

test("on its way out it cannot be clicked nor reached, and what is under it can", async () => {
  await openNote();
  toggle().click();
  holdMotion(0);
  expect(sidebar().contains(document.elementFromPoint(100, 400))).toBe(false);
  expect(sidebar().inert).toBe(true);
});

test("pressed again on its way, it goes back from where it is", async () => {
  await openNote();
  toggle().click();
  holdMotion(0.1);
  const was = { sidebar: left(sidebar()), line: left(line()) };
  toggle().click();
  holdMotion(0);
  expect(sidebar().inert).toBe(false);
  expect(left(sidebar())).toBeCloseTo(was.sidebar, 0);
  expect(left(line())).toBeCloseTo(was.line, 0);
  await finish();
  expect(left(sidebar())).toBe(0);
});

test("opened for a folder as it still goes, it is there at once, to be used", async () => {
  const { router } = await openNote();
  toggle().click();
  expect(sidebar().inert).toBe(true);
  router.history.push("/f/專案");
  await expect.poll(() => sidebar().hidden).toBe(false);
  expect(sidebar().inert).toBe(false);
  expect(isMoving()).toBe(false);
});

test("someone writing goes on, the caret and what is in view where they were", async () => {
  await openNote();
  const { left: x, top: y } = line().getBoundingClientRect();
  await mouse.click(x + 20, y + 10);
  const top = find(".kushi-editor").getBoundingClientRect().top;
  await userEvent.keyboard("{Control>}{Shift>}\\{/Shift}{/Control}");
  expect(isMoving()).toBe(true);
  await userEvent.keyboard("新");
  expect(find(".kushi-editor").textContent).toContain("新");
  expect(find(".kushi-editor").contains(document.activeElement)).toBe(true);
  await finish();
  expect(find(".kushi-editor").getBoundingClientRect().top).toBeCloseTo(top, 0);
});

test("with two panes, each moves to where it goes, and the line between them", async () => {
  await openSideBySide(["甲.md", "乙.md"]);
  const all = () => [...document.querySelectorAll(".note-name-column, .pane-edge")].map(left);
  const open = all();
  expect(open).toHaveLength(3);
  toggle().click();
  holdMotion(0);
  all().forEach((at, index) => expect(at).toBeCloseTo(open[index] ?? Number.NaN, 0));
  await finish();
  all().forEach((at, index) => expect(at).toBeLessThan(open[index] ?? Number.NaN));
});

test("a canvas and the settings page move the same", async () => {
  await openCanvas(vaultWith({ nodes: [], edges: [] }));
  toggle().click();
  holdMotion(0);
  expect(left(find(".canvas-pane"))).toBeCloseTo(240, 0);
  await finish();
  expect(left(find(".canvas-pane"))).toBe(0);
  unmountApps();
  await renderApp("/settings", fakeVaultSource({ start: { _tag: "Ready", vault: vault() } }));
  const heading = () => find(".settings-page h1");
  await expect.poll(() => document.querySelector(".settings-page h1")).not.toBeNull();
  const closed = left(heading());
  toggle().click();
  holdMotion(0);
  expect(left(heading())).toBeCloseTo(closed, 0);
});

test("for less motion it is there or gone at once, and a phone has none", async () => {
  await openNote();
  await commands.motion("reduce");
  toggle().click();
  await expect.poll(() => sidebar().hidden).toBe(true);
  expect(isMoving()).toBe(false);
  await commands.motion("no-preference");
  await showOnPhone();
  await expect.poll(() => document.querySelector(".sidebar-toggle")).toBeNull();
  await userEvent.keyboard("{Control>}{Shift>}\\{/Shift}{/Control}");
  expect(isMoving()).toBe(false);
});
