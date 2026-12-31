// When a scrollbar shows (捲軸 in docs/design-system.md). The tests' browser
// draws none, so these read the colour each has at the moment.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { clickBeside, paneOf, treeRow } from "./panes-testing.ts";
import { emulateTouchScreen, renderApp, showFileTreeIn, unmountApps } from "./testing.tsx";

afterEach(unmountApps);
beforeEach(() => mouse.move(0, 0));

const LONG = `\`\`\`\n${"一行很長的程式碼 ".repeat(60)}\n\`\`\`\n${"一行\n".repeat(200)}`;

/** Opens 甲 and, beside it, 乙, both long and each with a wide code block. */
const openTwo = async () => {
  showFileTreeIn("筆記庫");
  const vault = createMemoryVault({ name: "筆記庫", files: { "甲.md": LONG, "乙.md": LONG } });
  await renderApp("/n/甲.md", fakeVaultSource({ start: { _tag: "Ready", vault } }));
  await clickBeside(treeRow("乙"));
  await expect.poll(() => document.querySelectorAll(".kushi-code-scroll").length).toBe(2);
};

const codeIn = (name: string): Element =>
  paneOf(name).querySelector(".kushi-code-scroll") ?? panic(`no code block in ${name}`);
const sidebar = (): Element => document.querySelector(".sidebar-body") ?? panic("no sidebar");

/** `--scrollbar` as computed styles write a colour. */
const barColor = (): string => {
  const probe = document.createElement("i");
  probe.style.color = "var(--scrollbar)";
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
};

/** Whether the scrollbar of `element` shows; undefined while it fades. */
const shows = (element: Element): boolean | undefined => {
  const now = getComputedStyle(element).getPropertyValue("--scrollbar-now");
  if (now === barColor()) return true;
  return now === "rgba(0, 0, 0, 0)" || now === "transparent" ? false : undefined;
};

/** What would have the scrollbar of `element` show now, for a test that fails. */
const whyShown = (element: Element) => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const under = [...document.querySelectorAll(":hover")].at(-1);
  return {
    hovered: element.matches(":hover"),
    scrolling: element.hasAttribute("data-scrolling"),
    now: getComputedStyle(element).getPropertyValue("--scrollbar-now"),
    bar: barColor(),
    box: [left, top, right, bottom],
    pointerOver: under?.className,
    window: [innerWidth, innerHeight],
  };
};

/** A bar stays a moment after scrolling, then fades. */
const SOON = { timeout: 3000 };

/** Puts the pointer in the middle of `element`. */
const pointAt = async (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  await mouse.move(left + width / 2, top + height / 2);
};

describe("a scrollbar", () => {
  test("shows while the pointer is over what it scrolls, and only there", async () => {
    await openTwo();
    await pointAt(paneOf("甲"));
    await expect.poll(() => shows(paneOf("甲")), SOON).toBe(true);
    await expect.poll(() => shows(paneOf("乙")), SOON).toBe(false);
    await expect.poll(() => shows(codeIn("甲")), SOON).toBe(false);
    await expect.poll(() => shows(sidebar()), SOON).toBe(false);

    await pointAt(codeIn("乙"));
    await expect.poll(() => shows(codeIn("乙")), SOON).toBe(true);
    await expect.poll(() => shows(paneOf("乙")), SOON).toBe(true);
    await expect.poll(() => shows(paneOf("甲")), SOON).toBe(false);

    await pointAt(sidebar());
    await expect.poll(() => shows(sidebar()), SOON).toBe(true);
    await expect.poll(() => shows(paneOf("乙")), SOON).toBe(false);
  });

  test("a wide table's shows while the pointer is over the table", async () => {
    showFileTreeIn("筆記庫");
    const row = `|${"很寬的一格很寬 |".repeat(20)}`;
    const table = `前\n${row}\n|${"---|".repeat(20)}\n${row}\n`;
    const vault = createMemoryVault({ name: "筆記庫", files: { "甲.md": table } });
    await renderApp("/n/甲.md", fakeVaultSource({ start: { _tag: "Ready", vault } }));
    await expect.poll(() => document.querySelector(".kushi-table-scroll")).not.toBeNull();
    const scroller = document.querySelector(".kushi-table-scroll") ?? panic("no table");
    // It may show for a moment as the table comes, which a fade no longer hides with less motion.
    await expect
      .poll(() => ({ shown: shows(scroller), ...whyShown(scroller) }), SOON)
      .toMatchObject({ shown: false });
    await pointAt(scroller);
    await expect.poll(() => shows(scroller), SOON).toBe(true);
  });

  test("shows as the keys scroll, and goes a moment after", async () => {
    await openTwo();
    await pointAt(sidebar());
    await expect.poll(() => shows(paneOf("乙")), SOON).toBe(false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await userEvent.keyboard("{PageDown}");
    await expect.poll(() => paneOf("乙").scrollTop).toBeGreaterThan(0);
    await expect.poll(() => shows(paneOf("乙")), SOON).toBe(true);
    await expect.poll(() => shows(paneOf("甲")), SOON).toBe(false);
    await expect.poll(() => shows(paneOf("乙")), SOON).toBe(false);
  });

  test.runIf(inChromium)("shows all the time for a finger", async () => {
    await emulateTouchScreen();
    await openTwo();
    for (const element of [paneOf("甲"), codeIn("甲"), sidebar()]) {
      const { scrollbarWidth, scrollbarColor } = getComputedStyle(element);
      expect(scrollbarWidth).toBe("thin");
      expect(scrollbarColor).toBe(`${barColor()} rgba(0, 0, 0, 0)`);
    }
  });
});
