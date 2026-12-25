// The main area is a pane (窗格, AppShell in docs/design-system.md): what is
// on screen is in it, and on a computer it scrolls, not the window.
import { afterEach, describe, expect, onTestFinished, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { inChromium } from "../editor/view/testing.ts";
import { addressOf, pageScroller, renderApp, showOnPhone, unmountApps } from "./testing.tsx";
import { editor, frame, line, openLongNote } from "./typing-testing.ts";

afterEach(unmountApps);

const pane = () => document.querySelector<HTMLElement>(".pane") ?? panic("no pane on screen");
const topOfLine = (index: number) => line(index).element().getBoundingClientRect().top;

describe("on a computer", () => {
  test("the main area scrolls in its own range, and the window does not", async () => {
    await openLongNote();
    const before = topOfLine(0);
    pane().scrollTo(0, 500);
    await frame();
    expect(pane().scrollTop).toBeGreaterThan(400);
    expect(before - topOfLine(0)).toBeCloseTo(pane().scrollTop, 0);
    scrollTo(0, 500);
    expect(scrollY).toBe(0);
    expect(document.documentElement.scrollHeight).toBe(innerHeight);
  });

  test("with nothing focused, the keys that scroll a page scroll it", async () => {
    await openLongNote();
    expect(document.activeElement).toBe(document.body);
    await userEvent.keyboard("{End}");
    await expect
      .poll(() => pane().scrollTop + pane().clientHeight)
      .toBeGreaterThan(pane().scrollHeight - 2);
    await userEvent.keyboard("{Home}");
    await expect.poll(() => pane().scrollTop).toBe(0);
    await userEvent.keyboard("{PageDown}");
    await expect.poll(() => pane().scrollTop).toBeGreaterThan(innerHeight / 2);
    expect(scrollY).toBe(0);
  });

  test("another note opens at its top", async () => {
    const long = "一行\n".repeat(200);
    const vault = createMemoryVault({ name: "筆記庫", files: { "甲.md": long, "乙.md": long } });
    const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
    const { router } = await renderApp("/n/甲.md", source);
    await expect.poll(() => document.querySelector(".kushi-line")).not.toBeNull();
    pageScroller().scrollTo(0, 600);
    await frame();
    await router.navigate({ to: "/n/$", params: { _splat: "乙.md" } });
    await expect.element(page.getByRole("heading", { level: 1 }).first()).toHaveTextContent("乙");
    await expect.poll(() => pane().scrollTop).toBe(0);
  });
});

test("in the phone layout the window scrolls, for the browser to put its bars away", async () => {
  await showOnPhone();
  await openLongNote();
  scrollTo(0, 500);
  expect(scrollY).toBe(500);
  expect(pane().scrollTop).toBe(0);
  expect(page.getByRole("banner").element().getBoundingClientRect().top).toBe(0);
});

test("the window made as narrow as a phone, and wide again, keeps the editor and what is in sight", async () => {
  await openLongNote();
  const text = editor();
  /** Within the difference of the two layouts' space over the text, which Firefox makes up for. */
  const near = (top: number) => (scrolled: number) => Math.abs(scrolled - top) < 50;
  pageScroller().scrollTo(0, 600);
  await frame();
  await page.viewport(390, 844);
  await expect.poll(() => scrollY).toSatisfy(near(600));
  expect(editor()).toBe(text);
  scrollTo(0, 900);
  await frame();
  await page.viewport(1280, 844);
  await expect.poll(() => pane().scrollTop).toSatisfy(near(900));
  expect(scrollY).toBe(0);
  expect(editor()).toBe(text);
});

test("whatever the address names is in the pane, with its top bar", async () => {
  const files = { "專案/設計.md": "設計\n", "板.canvas": "{}" };
  const vault = createMemoryVault({ name: "筆記庫", files });
  const { router } = await renderApp("/", fakeVaultSource({ start: { _tag: "Ready", vault } }));
  await expect.element(page.getByRole("button", { name: "側欄" })).toBeVisible();
  const inPane = async (address: string, selector: string) => {
    await router.navigate({ href: address });
    await expect
      .poll(() => pane().querySelector(`main ${selector}`), { message: address })
      .not.toBeNull();
    expect(addressOf(router)).toBe(address);
    expect(document.querySelectorAll("main")).toHaveLength(1);
    expect(pane().contains(page.getByRole("banner").element())).toBe(true);
  };
  await inPane("/n/專案/設計.md", ".kushi-editor-text");
  await inPane("/day/2026-12-10", ".note-name-column");
  await inPane("/n/板.canvas", ".canvas-page");
  // The activity log, which only a synced vault has: activity.test.tsx.
  await inPane("/tasks", ".task-page");
  await inPane("/settings", ".settings-page");
  await inPane("/f/專案", ".main-hint");
  await inPane("/f/不在", ".main-hint h1");
  await inPane("/n/不在.md", ".main-hint");
  await inPane("/nowhere", "h1 + p a");
  await inPane("/", ".main-hint");
});

test.runIf(inChromium)("all of a long note is on paper, and it stays where it was", async () => {
  await openLongNote();
  pane().scrollTo(0, 600);
  await frame();
  await cdp().send("Emulation.setEmulatedMedia", { media: "print" });
  onTestFinished(async () => {
    await cdp().send("Emulation.setEmulatedMedia", { media: "" });
  });
  await expect.poll(() => matchMedia("print").matches).toBe(true);
  expect(getComputedStyle(pane()).overflowY).toBe("visible");
  expect(pane().clientHeight).toBe(pane().scrollHeight);
  // Over no line of it either.
  expect(topOfLine(0)).toBeGreaterThanOrEqual(
    page.getByRole("banner").element().getBoundingClientRect().bottom,
  );
  expect(getComputedStyle(page.getByRole("banner").element()).position).toBe("static");
  expect(line(79).element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
    pane().getBoundingClientRect().bottom,
  );
  await cdp().send("Emulation.setEmulatedMedia", { media: "" });
  await expect.poll(() => pane().scrollTop).toBe(600);
});
