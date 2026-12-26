// When a scrollbar shows (捲軸 in docs/design-system.md). The tests' browser
// draws none, so these read the colour each has at the moment.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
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

/** Whether the scrollbar of `element` shows, once it has faded in or out. */
const shows = (element: Element): boolean | undefined => {
  const color = getComputedStyle(element).getPropertyValue("--scrollbar-now");
  const shown = getComputedStyle(element).getPropertyValue("--scrollbar").trim();
  const probe = document.createElement("i");
  probe.style.color = shown;
  document.body.append(probe);
  const whole = getComputedStyle(probe).color;
  probe.remove();
  if (color === whole) return true;
  return color === "rgba(0, 0, 0, 0)" || color === "transparent" ? false : undefined;
};

/** Waits for it to show, or to be gone: it stays a moment after scrolling, then fades. */
const expectShown = (element: Element, shown: boolean) =>
  expect.poll(() => shows(element), { timeout: 3000 }).toBe(shown);

/** Puts the pointer in the middle of `element`. */
const pointAt = async (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  await mouse.move(left + width / 2, top + height / 2);
};

describe("a scrollbar", () => {
  test("shows while the pointer is over what it scrolls, and only there", async () => {
    await openTwo();
    await pointAt(paneOf("甲"));
    await expectShown(paneOf("甲"), true);
    await expectShown(paneOf("乙"), false);
    await expectShown(codeIn("甲"), false);
    await expectShown(sidebar(), false);

    await pointAt(codeIn("乙"));
    await expectShown(codeIn("乙"), true);
    await expectShown(paneOf("乙"), true);
    await expectShown(paneOf("甲"), false);

    await pointAt(sidebar());
    await expectShown(sidebar(), true);
    await expectShown(paneOf("乙"), false);
  });

  test("shows as the keys scroll, and goes a moment after", async () => {
    await openTwo();
    await pointAt(sidebar());
    await expectShown(paneOf("乙"), false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await userEvent.keyboard("{PageDown}");
    await expect.poll(() => paneOf("乙").scrollTop).toBeGreaterThan(0);
    await expectShown(paneOf("乙"), true);
    await expectShown(paneOf("甲"), false);
    await expectShown(paneOf("乙"), false);
  });

  test.runIf(inChromium)("shows all the time for a finger", async () => {
    await emulateTouchScreen();
    await openTwo();
    for (const element of [paneOf("甲"), codeIn("甲"), sidebar()]) {
      expect(getComputedStyle(element).scrollbarWidth).toBe("thin");
      expect(getComputedStyle(element).scrollbarColor).not.toBe("auto");
    }
    await expect.element(page.getByRole("tree")).toBeVisible();
  });
});
