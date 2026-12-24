// A canvas (白板) on a phone: a finger moves it, two zoom it, and there is
// nothing to edit it with. CDP sends the touches, so Chromium only.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { inChromium } from "../editor/view/testing.ts";
import { canvasSnapshot, rectInClient, settled, toClient } from "./canvas/snapshot.ts";
import {
  addressOf,
  emulateTouchScreen,
  renderApp,
  showOnPhone,
  touchDrag,
  touchPinch,
  touchTap,
  unmountApps,
} from "./testing.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const CANVAS = {
  nodes: [
    { id: "note", type: "file", x: 0, y: 0, width: 200, height: 100, file: "甲.md" },
    { id: "web", type: "link", x: 0, y: 300, width: 200, height: 100, url: "https://example.com/" },
  ],
};

const openOnPhone = async () => {
  await showOnPhone();
  await emulateTouchScreen();
  const vault = createMemoryVault({
    name: "筆記庫",
    files: { "圖/板.canvas": JSON.stringify(CANVAS), "甲.md": "甲的內容\n" },
  });
  const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
  const { router } = await renderApp("/n/圖/板.canvas", source);
  await expect.element(page.getByRole("region", { name: "白板「板」" })).toBeVisible();
  await settled();
  return router;
};

const middleOf = (id: string) => {
  const { x, y, width, height } = rectInClient(id);
  return { x: x + width / 2, y: y + height / 2 };
};

describe.runIf(inChromium)("on a phone", () => {
  test("one finger moves it, from a card too, and the page stays", async () => {
    await openOnPhone();
    const before = canvasSnapshot().view;
    const from = middleOf("note");
    await touchDrag(from, { x: from.x + 60, y: from.y - 90 });
    await expect.poll(() => canvasSnapshot().gesture).toBe("idle");
    const { view, cards } = canvasSnapshot();
    expect(view.x).toBeCloseTo(before.x - 60 / before.zoom, 0);
    expect(view.y).toBeCloseTo(before.y + 90 / before.zoom, 0);
    expect(cards.some(({ selected }) => selected)).toBe(false);
    expect(window.scrollY).toBe(0);
  });

  test("two fingers zoom it, what is between them staying there", async () => {
    await openOnPhone();
    const { zoom } = canvasSnapshot().view;
    const middle = toClient({ x: 100, y: 200 });
    const apart = (by: number) =>
      [
        { x: middle.x - by, y: middle.y },
        { x: middle.x + by, y: middle.y },
      ] as const;
    await touchPinch(apart(100), apart(50));
    await expect.poll(() => canvasSnapshot().gesture).toBe("idle");
    expect(canvasSnapshot().view.zoom).toBeCloseTo(zoom / 2, 1);
    const after = toClient({ x: 100, y: 200 });
    expect(after.x).toBeCloseTo(middle.x, 0);
    expect(after.y).toBeCloseTo(middle.y, 0);
  });

  test("two taps open a note and a link", async () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    const router = await openOnPhone();
    await touchTap(middleOf("web"));
    await touchTap(middleOf("web"));
    await expect
      .poll(() => opened.mock.calls)
      .toEqual([["https://example.com/", "_blank", "noopener,noreferrer"]]);
    await touchTap(middleOf("note"));
    await touchTap(middleOf("note"));
    await expect.poll(() => addressOf(router)).toBe("/n/甲.md");
  });

  test("the buttons are large enough for a finger, and nothing edits it", async () => {
    await openOnPhone();
    const names = Array.from(document.querySelectorAll("main button"), (button) => {
      const { width, height } = button.getBoundingClientRect();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
      return button.ariaLabel;
    });
    expect(names).toEqual(["縮小", "放大", "看全部"]);
    expect(document.querySelector("main :is(input, textarea, [contenteditable])")).toBeNull();
    const { zoom } = canvasSnapshot().view;
    await userEvent.click(page.getByRole("button", { name: "縮小" }));
    await settled();
    expect(canvasSnapshot().view.zoom).toBeLessThan(zoom);
  });

  test("fills the window under the top bar", async () => {
    await openOnPhone();
    const { pane } = canvasSnapshot();
    const bar = document.querySelector(".top-bar") ?? panic("no top bar");
    // The top bar has only the folder.
    await expect.element(page.getByRole("heading", { name: "板", level: 1 })).toBeVisible();
    expect(pane.x).toBe(0);
    expect(pane.width).toBe(390);
    expect(pane.y).toBeGreaterThanOrEqual(bar.getBoundingClientRect().bottom);
    expect(pane.y + pane.height).toBe(844);
    expect(document.documentElement.scrollHeight).toBe(844);
  });
});
