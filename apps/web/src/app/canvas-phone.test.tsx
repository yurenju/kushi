// A canvas (白板) on a phone: a finger moves it, two zoom it, and there is
// nothing to edit it with. CDP sends the touches, so Chromium only.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium } from "../editor/view/testing.ts";
import { middleOf, openCanvas, vaultWith } from "./canvas-testing.ts";
import { canvasSnapshot, settled, toClient } from "./canvas/snapshot.ts";
import {
  addressOf,
  emulateTouchScreen,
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

const openOnPhone = async (canvas: object = CANVAS) => {
  await showOnPhone();
  await emulateTouchScreen();
  const vault = vaultWith(canvas, { "甲.md": "甲的內容\n" });
  const { router } = await openCanvas(vault);
  return router;
};

test("its cards, sized in the file, keep the text of a computer's", async () => {
  await showOnPhone();
  await openCanvas(vaultWith(CANVAS, { "甲.md": "# 茶\n\n甲的內容\n" }));
  const lines = () => Array.from(document.querySelectorAll(".canvas-card .kushi-line"));
  const styleOf = (text: string) => {
    const line = lines().find(({ textContent }) => textContent.endsWith(text));
    const { fontSize, lineHeight } = getComputedStyle(line ?? panic(`no line ${text}`));
    return [fontSize, Number.parseFloat(lineHeight)];
  };
  await expect.poll(lines).not.toEqual([]);
  expect(styleOf("甲的內容")).toEqual(["16px", 27]);
  expect(styleOf("茶")).toEqual(["25.6px", 33]);
});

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

  test("one the browser takes away is no tap and leaves nothing under way", async () => {
    await openOnPhone();
    const from = middleOf("note");
    const { view } = canvasSnapshot();
    await touchDrag(from, { x: from.x + 40, y: from.y }, { cancelled: true });
    await expect.poll(() => canvasSnapshot().gesture).toBe("idle");
    expect(canvasSnapshot().view.x).toBeCloseTo(view.x - 40 / view.zoom, 0);
    // Pressed and hardly moved, it would else select the card.
    await touchDrag(from, { x: from.x + 1, y: from.y }, { cancelled: true });
    await expect.poll(() => canvasSnapshot().gesture).toBe("idle");
    expect(canvasSnapshot().cards.some(({ selected }) => selected)).toBe(false);
    await touchDrag(middleOf("note"), { x: from.x, y: from.y + 80 });
    await expect.poll(() => canvasSnapshot().gesture).toBe("idle");
  });

  test("a card once tapped scrolls under the finger, and elsewhere the canvas still moves", async () => {
    const lines = Array.from({ length: 60 }, (_, line) => `第 ${line} 行`).join("\n");
    const long = { id: "long", type: "text", x: 0, y: 0, width: 300, height: 240, text: lines };
    await openOnPhone({ nodes: [long] });
    const body = () => document.querySelector('[data-card="long"] .canvas-card-body');
    const at = middleOf("long");
    const to = { x: at.x + 10, y: at.y - 90 };
    const { view } = canvasSnapshot();
    await touchTap(at);
    await expect.poll(() => canvasSnapshot().cards[0]?.selected).toBe(true);
    await settled();
    await touchDrag(at, to);
    await expect.poll(() => canvasSnapshot().gesture).toBe("idle");
    expect(body()?.scrollTop).toBeCloseTo(90 / view.zoom, 0);
    expect(canvasSnapshot().view).toEqual(view);
    // From where it is, and back.
    await touchDrag(to, { x: to.x, y: to.y + 40 });
    await expect.poll(() => body()?.scrollTop).toBeCloseTo(50 / view.zoom, 0);
    const under = toClient({ x: 150, y: 340 });
    await touchDrag(under, { x: under.x, y: under.y - 60 });
    await expect.poll(() => canvasSnapshot().view.y).toBeCloseTo(view.y + 60 / view.zoom, 0);
    expect(body()?.scrollTop).toBeCloseTo(50 / view.zoom, 0);
    // Two fingers zoom, on the card too.
    const { x, y } = middleOf("long");
    await touchPinch(
      [
        { x: x - 60, y },
        { x: x + 60, y },
      ],
      [
        { x: x - 40, y },
        { x: x + 40, y },
      ],
    );
    await expect.poll(() => canvasSnapshot().gesture).toBe("idle");
    expect(canvasSnapshot().view.zoom).toBeLessThan(view.zoom);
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
