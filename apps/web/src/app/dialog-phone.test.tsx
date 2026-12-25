// The choice of one of many (搬移到…, and all that use `ChoiceDialog`) in the phone layout: a Bottom Sheet.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  addressOf,
  canBeTapped,
  emulateTouchScreen,
  openVaultOf,
  showKeyboard,
  showOnComputer,
  showOnPhone,
  showSafeAreas,
  touchDrag,
  unmountApps,
} from "./testing.tsx";

beforeEach(() => showOnPhone());
afterEach(unmountApps);

const dialog = () => page.getByRole("dialog", { name: /搬移到…$/ });
const filter = () => dialog().getByRole("combobox");
const option = (name: string) => dialog().getByRole("option", { name });
const boxOf = (target: { element: () => Element }) => target.element().getBoundingClientRect();

const openMenu = async () => {
  await userEvent.click(page.getByRole("button", { name: "這篇筆記的選單" }));
  await userEvent.click(page.getByRole("menuitem", { name: "搬移到…" }));
  await expect.element(filter()).toHaveFocus();
};
/** Opens 搬移到… for 想法, in a vault with more folders than fit above the keyboard. */
const openMoveDialog = async () => {
  const folders = Array.from({ length: 20 }, (_, index) => `目錄 ${index}/筆記.md`);
  const app = await openVaultOf(["想法.md", ...folders, "目錄 1/想法.md"], "/n/想法.md");
  await openMenu();
  return app;
};

/** The last folder listed, scrolled to. */
const lastFolder = () => {
  const last =
    Array.from(document.querySelectorAll("dialog[open] [role=option]")).at(-1) ??
    panic("no folder listed");
  last.scrollIntoView({ block: "nearest" });
  return last;
};

describe("choosing one of many in the phone layout", () => {
  test("is in a sheet; a tap chooses, and the note is moved", async () => {
    const { router } = await openMoveDialog();
    await expect.element(dialog()).toHaveClass("bottom-sheet");
    expect(boxOf(dialog())).toMatchObject({ left: 0, bottom: 844, width: 390 });
    // As in any sheet, there is no button to close it, and none that says what a tap does.
    await expect.element(dialog().getByRole("button")).not.toBeInTheDocument();
    await userEvent.click(option("目錄 3"));
    await expect.poll(() => addressOf(router)).toBe("/n/目錄 3/想法.md");
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });

  test("the box stays where it is as the list gets shorter", async () => {
    await openMoveDialog();
    const { top } = boxOf(filter());
    await userEvent.keyboard("目錄 12");
    await expect.poll(() => dialog().getByRole("option").all()).toHaveLength(1);
    expect(boxOf(filter()).top).toBe(top);
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });

  test("a tap on one that cannot be chosen says why, above the keyboard", async () => {
    await openMoveDialog();
    await userEvent.click(option("目錄 1 已經有「想法.md」"), { force: true });
    const why = dialog().getByText("「目錄 1」裡已經有「想法.md」。");
    await expect.element(why).toBeVisible();
    await showKeyboard(420, 60);
    expect(canBeTapped(why.element())).toBe(true);
    await expect.element(filter()).toHaveFocus();
  });

  test.runIf(inChromium)(
    "with the keyboard up, its box and its last folder can be tapped",
    async () => {
      await emulateTouchScreen();
      showSafeAreas({ top: 47, bottom: 34 });
      await openMoveDialog();
      for (const top of [0, 60]) {
        await showKeyboard(420, top);
        expect(canBeTapped(lastFolder())).toBe(true);
        expect(canBeTapped(filter().element())).toBe(true);
        expect(lastFolder().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        expect(boxOf(filter()).height).toBeGreaterThanOrEqual(44);
        expect(boxOf(dialog()).bottom).toBe(top + 420);
      }
    },
  );

  test("so they can where the browser makes the window itself smaller", async () => {
    await openMoveDialog();
    await showOnPhone(320, 300);
    await expect.poll(() => canBeTapped(filter().element())).toBe(true);
    expect(canBeTapped(lastFolder())).toBe(true);
    const body = document.querySelector(".bottom-sheet-body") ?? panic("no sheet");
    expect(body.scrollWidth).toBe(body.clientWidth);
  });

  test("the window crossing 720px, what is typed goes on, and back", async () => {
    await openMoveDialog();
    await userEvent.keyboard("目錄");
    await showOnComputer();
    await expect.element(dialog()).toHaveClass("choice-dialog");
    await expect.element(filter()).toHaveValue("目錄");
    await expect.element(filter()).toHaveFocus();
    await userEvent.keyboard(" 12");
    await showOnPhone();
    await expect.element(dialog()).toHaveClass("bottom-sheet");
    await expect.element(filter()).toHaveValue("目錄 12");
    await expect.element(filter()).toHaveFocus();
    await userEvent.keyboard("3");
    await expect.element(dialog().getByText("沒有相符的目錄")).toBeVisible();
  });
});

describe("it is closed, and nothing is moved, by", () => {
  test("the system's back, which stays on the note", async () => {
    const { router } = await openMoveDialog();
    router.history.back();
    await expect.poll(() => dialog().query()).toBeNull();
    expect(addressOf(router)).toBe("/n/想法.md");
    await expect.element(page.getByRole("button", { name: "這篇筆記的選單" })).toHaveFocus();
    // Only the sheet's own entry was taken: ⋯ and 搬移到… open again as before.
    await openMenu();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => dialog().query()).toBeNull();
    expect(addressOf(router)).toBe("/n/想法.md");
  });

  test("a tap outside", async () => {
    const { router } = await openMoveDialog();
    await mouse.click(200, boxOf(dialog()).top - 10);
    await expect.poll(() => dialog().query()).toBeNull();
    expect(addressOf(router)).toBe("/n/想法.md");
  });

  test.runIf(inChromium)(
    "a finger that drags it down from its top; one on the list scrolls",
    async () => {
      await emulateTouchScreen();
      await openMoveDialog();
      await touchDrag({ x: 200, y: 600 }, { x: 200, y: 300 });
      await expect.element(dialog()).toBeVisible();
      const { top } = boxOf(dialog());
      await touchDrag({ x: 200, y: top + 10 }, { x: 200, y: top + 400 });
      await expect.poll(() => dialog().query()).toBeNull();
    },
  );
});
