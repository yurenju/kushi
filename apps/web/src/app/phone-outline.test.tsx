// 大綱 in the phone layout: the headings of a note, to go to one.
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { choosePointing } from "./shell/touch-screen.ts";
import { openAppOn, vaultOf } from "./tasks/testing.ts";
import { showOnPhone, textsOf, unmountApps } from "./testing.tsx";

beforeEach(async () => {
  await showOnPhone();
  choosePointing("touch");
  await mouse.move(0, 0);
});
afterEach(() => {
  unmountApps();
  choosePointing("auto");
  localStorage.clear();
});

const LINES = Array.from({ length: 20 }, (_, index) => `第${index + 1}行`).join("\n\n");
const NOTE = `前言\n\n# 買茶\n${LINES}\n\n## 水溫\n${LINES}\n\n\`\`\`\n# 註解\n\`\`\`\n\n# 收尾\n${LINES}`;
const open = async (files: Readonly<Record<string, string>> = { "茶.md": NOTE }) => {
  await openAppOn(vaultOf(files), "/n/茶.md");
  await expect.element(page.getByRole("textbox", { name: "筆記名稱" })).toBeVisible();
};
const button = (name: string) => page.getByRole("button", { name, exact: true });
const openOutline = () => userEvent.click(button("大綱"));
const item = (name: string) =>
  page.getByRole("dialog", { name: "大綱" }).getByRole("button", { name, exact: true });
const current = () => textsOf('.outline [aria-current="location"]');
const headingTop = (words: string) =>
  (
    Array.from(document.querySelectorAll('.kushi-line[data-kind="heading"]')).find((line) =>
      line.textContent?.includes(words),
    ) ?? panic("no heading")
  ).getBoundingClientRect().top;
const barBottom = () =>
  (document.querySelector(".pane .top-bar") ?? panic("no bar")).getBoundingClientRect().bottom;

test("lists the headings; a tap closes it and goes there, clear of the top bar, which stays", async () => {
  await open();
  await openOutline();
  await expect.poll(() => textsOf(".outline button")).toEqual(["茶", "買茶", "水溫", "收尾"]);
  // Before the first one, it is at the note's name.
  expect(current()).toEqual(["茶"]);
  const indent = (name: string) =>
    Number.parseFloat(getComputedStyle(item(name).element()).paddingInlineStart);
  expect(indent("水溫")).toBeGreaterThan(indent("買茶"));
  await userEvent.click(item("水溫"));
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.poll(() => headingTop("水溫") - barBottom()).toBeLessThan(40);
  expect(headingTop("水溫")).toBeGreaterThanOrEqual(barBottom());
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(document.querySelector(".phone-bar")?.getAttribute("data-immersed")).toBe("false");
  await openOutline();
  await expect.poll(current).toEqual(["水溫"]);
  await userEvent.click(item("茶").first());
  await expect.poll(() => window.scrollY).toBe(0);
});

test("one folded away is unfolded first", async () => {
  await open();
  const toggle = document.querySelector('.kushi-line[data-kind="heading"] .kushi-fold-toggle');
  await userEvent.click(toggle ?? panic("nothing folds"));
  await expect.poll(() => document.querySelector("[data-section-folded]")).not.toBeNull();
  await openOutline();
  await userEvent.click(item("水溫"));
  await expect.poll(() => headingTop("水溫")).toBeGreaterThanOrEqual(barBottom());
  expect(headingTop("水溫")).toBeLessThan(barBottom() + 40);
});

test("a note with none says so", async () => {
  await open({ "茶.md": "只有文字" });
  await openOutline();
  await expect.element(page.getByText("這篇筆記沒有標題")).toBeVisible();
});

test("a long note with many headings opens it at once", async () => {
  const sections = Array.from({ length: 300 }, (_, index) => `## 第${index + 1}節\n文\n\n文`);
  await open({ "茶.md": sections.join("\n") });
  const before = performance.now();
  await openOutline();
  await expect.element(item("第300節")).toBeInTheDocument();
  // Far more than it takes, and far less than a person would wait for.
  expect(performance.now() - before).toBeLessThan(2000);
  await userEvent.click(item("第300節"));
  await expect.poll(() => headingTop("第300節")).toBeLessThan(window.innerHeight);
});
