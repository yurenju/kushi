import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { mouse } from "../editor/view/testing.ts";
import { renderApp, showOnPhone, unmountApps } from "./testing.tsx";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const open = async (path = "散步.md") => {
  const vault = createMemoryVault({
    name: "日記本",
    files: { "散步.md": "今天用 **Kushi** 寫作，\n第二行\n", "空白.md": "" },
  });
  await renderApp(`/n/${path}`, fakeVaultSource({ start: { _tag: "Ready", vault } }));
  await expect.poll(() => document.querySelector(".kushi-line")).not.toBeNull();
  return document.querySelector<HTMLElement>(".kushi-editor") ?? panic("no editor");
};

const corner = () => document.querySelector<HTMLElement>(".word-count");
const cornerText = () => corner()?.textContent;
const opacity = () => getComputedStyle(corner() ?? panic("no word count")).opacity;
const lineAt = (editor: HTMLElement, index: number) =>
  editor.querySelectorAll(".kushi-line")[index] ?? panic(`no line ${index}`);
const noteMenuButton = () => page.getByRole("button", { name: /^(這篇筆記的選單|更多)$/ });
const menuSays = () => document.querySelector(".menu-about")?.textContent;

/** Selects the note's second line with the keyboard. */
const selectSecondLine = async (editor: HTMLElement) => {
  await userEvent.click(lineAt(editor, 1));
  await userEvent.keyboard("{Home}{Shift>}{End}{/Shift}");
};

describe("字數 on a computer", () => {
  test("is in the corner, without the characters, and follows what is typed", async () => {
    const editor = await open();
    await expect.poll(cornerText).toBe("9 字");
    await userEvent.click(lineAt(editor, 1));
    await userEvent.keyboard("{End}好");
    await expect.poll(cornerText).toBe("10 字");
  });

  test("fades out with typing, and comes back with the mouse", async () => {
    const editor = await open();
    await expect.poll(cornerText).toBe("9 字");
    await userEvent.click(lineAt(editor, 1));
    await userEvent.keyboard("好");
    await expect.poll(opacity).toBe("0");
    await mouse.move(300, 300);
    await mouse.move(320, 320);
    await expect.poll(opacity).toBe("1");
  });

  test("comes back for what is selected with the keyboard after typing", async () => {
    const editor = await open();
    await userEvent.click(lineAt(editor, 1));
    await userEvent.keyboard("{End}好");
    await expect.poll(opacity).toBe("0");
    await userEvent.keyboard("{Shift>}{Home}{/Shift}");
    await expect.poll(cornerText).toBe("選取 4 字");
    await expect.poll(opacity).toBe("1");
  });

  test("is of what is selected, until nothing is", async () => {
    const editor = await open();
    await selectSecondLine(editor);
    await expect.poll(cornerText).toBe("選取 3 字");
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(cornerText).toBe("9 字");
  });

  test("is not there for a note with nothing in it", async () => {
    const editor = await open("空白.md");
    await userEvent.click(lineAt(editor, 0));
    await userEvent.keyboard("好");
    await expect.poll(cornerText).toBe("1 字");
    await userEvent.keyboard("{Backspace}");
    await expect.poll(corner).toBeNull();
  });

  test("is only in the pane in use", async () => {
    await open();
    await expect.poll(cornerText).toBe("9 字");
    await userEvent.click(noteMenuButton());
    await userEvent.click(page.getByRole("menuitem", { name: "向右分割" }));
    await expect.poll(() => document.querySelectorAll(".pane").length).toBe(2);
    await expect
      .poll(() => document.querySelectorAll('.pane[data-used="true"] > .word-count').length)
      .toBe(1);
    expect(document.querySelectorAll(".word-count")).toHaveLength(1);
  });
});

describe("字數 and 字元數 on top of ⋯", () => {
  const onEither = async (editor: HTMLElement) => {
    await userEvent.click(noteMenuButton());
    await expect.poll(menuSays).toBe("9 字 · 14 字元");
    await userEvent.keyboard("{Escape}");
    await selectSecondLine(editor);
    await userEvent.click(noteMenuButton());
    await expect.poll(menuSays).toBe("選取 3 字 · 3 字元");
  };

  test("on a computer, of the note or of what is selected", async () => {
    await onEither(await open());
    expect(cornerText()).toBe("選取 3 字");
  });

  test("on a phone, where the note itself has neither", async () => {
    await showOnPhone();
    const editor = await open();
    await onEither(editor);
    expect(corner()).toBeNull();
  });
});
