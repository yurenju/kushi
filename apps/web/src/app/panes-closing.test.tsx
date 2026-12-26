// Closing a pane (窗格) with another beside it: what is typed next goes to
// the pane in use from then on, however the one was closed.
import { afterEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { inChromium } from "../editor/view/testing.ts";
import { editorIn, openSideBySide, paneOf, shown, textIn } from "./panes-testing.ts";
import { runInPalette, unmountApps } from "./testing.tsx";
import { compose } from "./typing-testing.ts";

afterEach(unmountApps);

const ready = (name: string) => expect.poll(() => textIn(name)).toBe("原本的\n");
const closeButton = (name: string) =>
  paneOf(name).querySelector('[aria-label="關閉這一格"]') ?? document.body;

/** 甲 beside 乙, the caret in 乙 after its first two characters. */
const inTheSecond = async () => {
  const opened = await openSideBySide(["甲.md", "乙.md"]);
  await ready("甲");
  await ready("乙");
  await userEvent.click(editorIn("乙"));
  await userEvent.keyboard("{ControlOrMeta>}{Home}{/ControlOrMeta}{ArrowRight}{ArrowRight}");
  return opened;
};

test("✕ on another pane leaves the caret where it was in the one in use", async () => {
  const { vault, clock } = await inTheSecond();
  await userEvent.click(closeButton("甲"));
  await expect.poll(shown).toEqual(["「乙」"]);
  await expect.poll(() => document.activeElement).toBe(editorIn("乙"));
  await userEvent.keyboard("寫");
  await expect.poll(() => textIn("乙")).toBe("原本寫的\n");
  clock.advance(1000);
  await expect.poll(() => vault.textOf("乙.md")).toBe("原本寫的\n");
});

test.runIf(inChromium)("so an input method composes there, and it is saved", async () => {
  const { vault, clock } = await inTheSecond();
  await userEvent.click(closeButton("甲"));
  await expect.poll(shown).toEqual(["「乙」"]);
  await compose("ㄒㄧㄝˇ");
  await cdp().send("Input.insertText", { text: "寫" });
  await expect.poll(() => textIn("乙")).toBe("原本寫的\n");
  clock.advance(1000);
  await expect.poll(() => vault.textOf("乙.md")).toBe("原本寫的\n");
});

test("closing the pane in use, by ✕ or by the command, has the focus in the one that takes its room", async () => {
  await openSideBySide(["甲.md", "乙.md", "丙.md"]);
  await ready("丙");
  await userEvent.click(editorIn("甲"));
  await userEvent.click(editorIn("丙"));
  await runInPalette("關閉這一格");
  await expect.poll(shown).toEqual(["甲", "「乙」"]);
  // Never typed in, there is no caret in it to go to.
  await expect.poll(() => document.activeElement).toBe(paneOf("乙"));
  await userEvent.click(closeButton("乙"));
  await expect.poll(shown).toEqual(["「甲」"]);
  await expect.poll(() => document.activeElement).toBe(editorIn("甲"));
  await userEvent.click(page.getByRole("button", { name: "這篇筆記的選單" }));
  await expect.element(page.getByRole("menuitem", { name: /列印/u })).toBeVisible();
});
