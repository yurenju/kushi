// The room for panes side by side (窗格, AppShell in docs/design-system.md):
// the line between two, what a narrower window hides, and the phone layout.
import { afterEach, describe, expect, onTestFinished, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  clickBeside,
  editorIn,
  openSideBySide,
  paneOf,
  panes,
  shown,
  textIn,
  treeRow,
} from "./panes-testing.ts";
import { addressOf, showOnComputer, showOnPhone, touchDrag, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

const edges = () => page.getByRole("separator", { name: "窗格寬度" });
const widths = () => panes().map((pane) => Math.round(pane.getBoundingClientRect().width));
/** Where the line after the first pane is. */
const lineAt = () => panes()[0]?.getBoundingClientRect().right ?? Number.NaN;
const drag = async (from: number, to: number) => {
  await mouse.down(from, 400);
  await mouse.move(to, 400);
  await mouse.up(to, 400);
};

const closeFirst = () => userEvent.click(page.getByRole("button", { name: "關閉這一格" }).first());

describe("the line between two panes", () => {
  test("follows the mouse, and neither side gets narrower than 320px", async () => {
    const { router } = await openSideBySide(["甲.md", "乙.md"]);
    await expect.poll(widths).toEqual([520, 520]);
    const line = lineAt();
    await mouse.down(line, 400);
    await mouse.move(line + 60, 400);
    await expect.poll(widths).toEqual([580, 460]);
    await mouse.move(line + 100, 400);
    await expect.poll(widths).toEqual([620, 420]);
    await mouse.up(line + 100, 400);
    await drag(line + 100, line + 500);
    await expect.poll(widths).toEqual([720, 320]);
    await drag(lineAt(), 100);
    await expect.poll(widths).toEqual([320, 720]);
    expect(shown()).toEqual(["甲", "「乙」"]);
    expect(addressOf(router)).toBe("/n/乙.md");
  });

  test("moves with the arrow keys, and says how wide the left one is", async () => {
    await openSideBySide(["甲.md", "乙.md"]);
    const edge = edges().element();
    expect(edge).toHaveAttribute("aria-valuenow", "520");
    expect(edge).toHaveAttribute("aria-valuemin", "320");
    expect(edge).toHaveAttribute("aria-valuemax", "720");
    if (edge instanceof HTMLElement) edge.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(widths).toEqual([536, 504]);
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    await expect.poll(widths).toEqual([504, 536]);
    await userEvent.keyboard("{End}");
    await expect.poll(widths).toEqual([720, 320]);
    expect(edges().element()).toHaveAttribute("aria-valuenow", "720");
  });

  test("pressed twice has all of them as wide, and they stay so as one closes and opens", async () => {
    await openSideBySide(["甲.md", "乙.md", "丙.md"]);
    // 1040 for three is 346.7 for each.
    await expect.poll(widths).toEqual([347, 347, 347]);
    await drag(lineAt(), lineAt() - 20);
    await expect.poll(() => widths()[0]).toBe(327);
    expect(widths()[2]).toBe(347);
    // Another line than the one moved: any of them does it for all.
    await userEvent.dblClick(edges().last());
    await expect.poll(widths).toEqual([347, 347, 347]);
    await closeFirst();
    await expect.poll(widths).toEqual([520, 520]);
    await clickBeside(treeRow("甲"));
    await expect.poll(widths).toEqual([347, 347, 347]);
  });

  test.runIf(inChromium)("follows a finger", async () => {
    await openSideBySide(["甲.md", "乙.md"]);
    await expect.poll(widths).toEqual([520, 520]);
    await touchDrag({ x: lineAt(), y: 400 }, { x: lineAt() + 80, y: 400 });
    await expect.poll(widths).toEqual([600, 440]);
  });
});

describe("in a main area 1600px wide", () => {
  /** With the sidebar, 240px wide. */
  const showWide = () => page.viewport(1840, 800);

  test("panes opened and closed with no line moved are always as wide as each other", async () => {
    await showWide();
    await openSideBySide(["甲.md", "乙.md"], ["甲.md", "乙.md", "丙.md"]);
    await expect.poll(widths).toEqual([800, 800]);
    await userEvent.click(editorIn("甲"));
    await clickBeside(treeRow("丙"));
    await expect.poll(shown).toEqual(["甲", "「丙」", "乙"]);
    expect(widths()).toEqual([533, 533, 533]);
    await closeFirst();
    await expect.poll(widths).toEqual([800, 800]);
  });

  test("once a line is moved, with the keyboard too, one opened takes half of the one it is from, and one closed gives its room to that beside it", async () => {
    await showWide();
    await openSideBySide(["甲.md", "乙.md"], ["甲.md", "乙.md", "丙.md"]);
    await expect.poll(widths).toEqual([800, 800]);
    const edge = edges().element();
    if (edge instanceof HTMLElement) edge.focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    await expect.poll(widths).toEqual([832, 768]);
    await userEvent.click(editorIn("甲"));
    await clickBeside(treeRow("丙"));
    await expect.poll(widths).toEqual([416, 416, 768]);
    await closeFirst();
    await expect.poll(widths).toEqual([832, 768]);
  });
});

test("those hidden are made as wide too, by a line pressed twice and by one closed", async () => {
  await page.viewport(1840, 800);
  await openSideBySide(["甲.md", "乙.md", "丙.md", "丁.md"]);
  await expect.poll(widths).toEqual([400, 400, 400, 400]);
  await drag(lineAt(), lineAt() + 60);
  await expect.poll(widths).toEqual([460, 340, 400, 400]);
  // Room for three, then for two.
  await page.viewport(1240, 800);
  await expect.poll(() => widths().length).toBe(3);
  await userEvent.dblClick(edges().first());
  await page.viewport(1840, 800);
  await expect.poll(widths).toEqual([400, 400, 400, 400]);
  await page.viewport(920, 800);
  await expect.poll(() => widths().length).toBe(2);
  await closeFirst();
  await page.viewport(1840, 800);
  await expect.poll(widths).toEqual([533, 533, 533]);
});

describe("a window too narrow for all of them", () => {
  const more = () => page.getByRole("button", { name: /^另外 \d+ 格$/u });

  test("hides the one not used the longest; the list in the last top bar brings it back, and the room each to its place", async () => {
    const { vault, clock } = await openSideBySide(["甲.md", "乙.md", "丙.md"]);
    await expect.poll(shown).toEqual(["甲", "乙", "「丙」"]);
    expect(more().elements()).toHaveLength(0);
    await userEvent.click(editorIn("甲"));
    await userEvent.keyboard("打到一半");
    const editor = editorIn("甲");
    await userEvent.click(editorIn("乙"));
    await userEvent.click(editorIn("丙"));
    // Room for two beside the sidebar.
    await page.viewport(920, 800);
    await expect.poll(shown).toEqual(["乙", "「丙」"]);
    expect(more().element().closest(".pane")).toBe(paneOf("丙"));
    // Hidden is not closed: what was written in it is written to the file.
    clock.advance(1000);
    await expect.poll(() => vault.textOf("甲.md")).toBe("原本的打到一半\n");
    await userEvent.click(more());
    await userEvent.click(page.getByRole("menuitem", { name: "甲" }));
    await expect.poll(shown).toEqual(["「甲」", "丙"]);
    expect(editorIn("甲")).toBe(editor);
    await showOnComputer();
    await expect.poll(shown).toEqual(["「甲」", "乙", "丙"]);
    expect(more().elements()).toHaveLength(0);
    // The same editor all along: what was typed can be undone.
    editor.focus();
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(() => textIn("甲")).toBe("原本的\n");
  });

  test("what a hidden one has opens in the one in use when chosen, and one closed gives its room to it", async () => {
    await openSideBySide(["甲.md", "乙.md", "丙.md"]);
    await page.viewport(920, 800);
    await expect.poll(shown).toEqual(["乙", "「丙」"]);
    await userEvent.click(treeRow("甲"));
    await expect.poll(shown).toEqual(["乙", "「甲」"]);
    await userEvent.click(page.getByRole("button", { name: "關閉這一格" }).last());
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
  });
});

test("the phone layout has the pane in use alone, as with one; wider, the others are back, their editors the same", async () => {
  const { vault, clock } = await openSideBySide(["甲.md", "乙.md"]);
  await userEvent.click(editorIn("甲"));
  await userEvent.keyboard("寫");
  await userEvent.click(editorIn("乙"));
  await expect.poll(shown).toEqual(["甲", "「乙」"]);
  const editors = [editorIn("甲"), editorIn("乙")];
  await showOnPhone();
  await expect.poll(shown).toEqual(["「乙」"]);
  expect(page.getByRole("button", { name: /關閉這一格|另外/u }).elements()).toHaveLength(0);
  expect(page.getByRole("separator").elements()).toHaveLength(0);
  clock.advance(1000);
  await expect.poll(() => vault.textOf("甲.md")).toBe("原本的寫\n");
  await showOnComputer();
  await expect.poll(shown).toEqual(["甲", "「乙」"]);
  expect([editorIn("甲"), editorIn("乙")]).toEqual(editors);
  expect(textIn("甲")).toBe("原本的寫\n");
});

test("on a phone, back to the list and into another note, wider that is in the pane that was in use", async () => {
  const { router } = await openSideBySide(["甲.md"], ["甲.md", "乙.md", "丙.md"]);
  await clickBeside(treeRow("乙"));
  await expect.poll(shown).toEqual(["甲", "「乙」"]);
  await showOnPhone();
  await router.navigate({ to: "/" });
  await userEvent.click(page.getByRole("link", { name: /^丙/u }));
  await expect.poll(shown).toEqual(["「丙」"]);
  await showOnComputer();
  await expect.poll(shown).toEqual(["甲", "「丙」"]);
});

test("what is in a pane is laid out by its own width, not the window's", async () => {
  await openSideBySide(["甲.md", "乙.md"]);
  const margin = () => {
    const pane = paneOf("甲").getBoundingClientRect();
    const text = editorIn("甲").querySelector(".kushi-line")?.getBoundingClientRect();
    return Math.round((text?.left ?? Number.NaN) - pane.left);
  };
  await expect.poll(widths).toEqual([520, 520]);
  await expect.poll(margin).toBe(48);
  await drag(lineAt(), 0);
  await expect.poll(widths).toEqual([320, 720]);
  // As a phone of that width has it.
  expect(margin()).toBe(24);
  for (const pane of panes()) expect(pane.scrollWidth).toBe(pane.clientWidth);
});

test.runIf(inChromium)("on paper there is the pane in use alone", async () => {
  await openSideBySide(["甲.md", "乙.md"]);
  await expect.poll(shown).toEqual(["甲", "「乙」"]);
  onTestFinished(async () => {
    await cdp().send("Emulation.setEmulatedMedia", { media: "" });
  });
  await cdp().send("Emulation.setEmulatedMedia", { media: "print" });
  await expect.poll(shown).toEqual(["「乙」"]);
  expect(widths()[0]).toBeGreaterThan(1000);
});
