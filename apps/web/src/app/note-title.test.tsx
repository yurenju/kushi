// A note called by its property `title` (筆記標題): over its text, where it is
// edited in the note itself; in the list and the menus; with its file name
// small under it, renamed on its own.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { openAppOn } from "./tasks/testing.ts";
import { mouse } from "../editor/view/testing.ts";
import { comeBack, runInPalette, textsOf, unmountApps } from "./testing.tsx";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const CONTENT = "專案/十月號投稿/content.md";
const TEXT = "---\ntitle: 一年的陽台 # 暫定\ndate: 2026-10-04\n---\n種了三盆香草。\n";
/** Long enough after typing that it was saved. */
const SAVED_BY = 60_000;
const at = (hour: number) => new Date(2026, 11, 23, hour);

const articles = (text = TEXT) => {
  const vault = createMemoryVault({ name: "筆記庫", files: { "草稿/content.md": "還沒寫\n" } });
  vault.writeOutside(CONTENT, text, at(8));
  vault.writeOutside("看海.md", "看 [[專案/十月號投稿/content]]\n", at(7));
  return vault;
};

const open = async (vault: MemoryVault, address = `/n/${CONTENT}`) => {
  const app = await openAppOn(vault, address);
  await expect.poll(() => document.querySelectorAll(".kushi-line").length).toBeGreaterThan(0);
  return app;
};

const titleField = () => page.getByRole("textbox", { name: "筆記標題" });
const fileField = () => page.getByRole("textbox", { name: "檔名" });
const nameField = () => page.getByRole("textbox", { name: "筆記名稱" });
const bigText = () => document.querySelector("h1.note-name")?.textContent;
/** The line under the title; undefined while it is not shown. */
const fileLine = () => {
  const line = document.querySelector<HTMLElement>(".note-file-name");
  return line === null || line.hidden ? undefined : line.textContent;
};
const editor = () =>
  document.querySelector<HTMLElement>(".kushi-editor-text") ?? panic("no editor on screen");
const editorText = () => textsOf(".kushi-line").join("\n");
const list = () => page.getByRole("navigation", { name: "筆記清單" });
const row = (name: string) => list().getByRole("link", { name: new RegExp(`^${name} `) });
const names = () => textsOf(".note-list-name");
const where = () => textsOf(".note-list-folder-said");
const items = () => textsOf("[popover]:popover-open [role=menuitem]");
const item = (name: RegExp) => page.getByRole("menuitem", { name });
const openNoteMenu = () => userEvent.click(page.getByRole("button", { name: "這篇筆記的選單" }));
const selectAll = "{ControlOrMeta>}a{/ControlOrMeta}";
const undo = "{ControlOrMeta>}z{/ControlOrMeta}";

describe("over the note's text", () => {
  test("its title is large, its file name small under it; one without a title is as before", async () => {
    await open(articles());
    expect(bigText()).toBe("一年的陽台");
    expect(fileLine()).toBe("content.md");
    unmountApps();
    await open(articles(), "/n/草稿/content.md");
    expect(bigText()).toBe("content");
    expect(fileLine()).toBeUndefined();
    await expect.element(nameField()).toBeVisible();
  });

  test("a title that is the file's name does not say it twice", async () => {
    await open(articles("---\ntitle: Content\n---\n內文\n"));
    expect(bigText()).toBe("Content");
    expect(fileLine()).toBeUndefined();
  });

  test("typing in it changes only that property, saved with the note; undone in one step", async () => {
    const vault = articles();
    const { clock } = await open(vault);
    await userEvent.click(titleField());
    await userEvent.keyboard(`${selectAll}兩年的陽台：續`);
    // The property says it as it is typed.
    await expect.poll(editorText).toContain("title: 兩年的陽台：續 # 暫定");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.activeElement === editor()).toBe(true);
    clock.advance(SAVED_BY);
    await expect
      .poll(() => vault.textOf(CONTENT))
      .toBe("---\ntitle: 兩年的陽台：續 # 暫定\ndate: 2026-10-04\n---\n種了三盆香草。\n");
    await userEvent.keyboard(undo);
    await expect.poll(bigText).toBe("一年的陽台");
    clock.advance(SAVED_BY);
    await expect.poll(() => vault.textOf(CONTENT)).toBe(TEXT);
  });

  test("Esc puts it back as it was, and so does emptying it", async () => {
    const vault = articles();
    await open(vault);
    await userEvent.click(titleField());
    await userEvent.keyboard(`${selectAll}別的{Escape}`);
    await expect.poll(bigText).toBe("一年的陽台");
    expect(editorText()).toContain("title: 一年的陽台 # 暫定");
    await userEvent.click(titleField());
    await userEvent.keyboard(`${selectAll}{Delete}{Enter}`);
    await expect.poll(bigText).toBe("一年的陽台");
    expect(vault.textOf(CONTENT)).toBe(TEXT);
  });

  test("a colon and a space in it are quoted for YAML", async () => {
    const vault = articles();
    const { clock } = await open(vault);
    await userEvent.click(titleField());
    await userEvent.keyboard(`${selectAll}Balcony: year two{Enter}`);
    clock.advance(SAVED_BY);
    await expect.poll(() => vault.textOf(CONTENT)).toContain('title: "Balcony: year two" # 暫定\n');
    expect(bigText()).toBe("Balcony: year two");
  });

  test("what is half composed is not in the note until it is done", async () => {
    await open(articles());
    await userEvent.click(titleField());
    const field = titleField().element();
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    field.textContent = "一年的陽台ㄒ";
    field.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        isComposing: true,
        inputType: "insertCompositionText",
      }),
    );
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }),
    );
    expect(document.activeElement).toBe(field);
    expect(editorText()).toContain("title: 一年的陽台 # 暫定");
    field.textContent = "一年的陽台下";
    field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "下" }));
    await expect.poll(editorText).toContain("title: 一年的陽台下 # 暫定");
    expect(field.textContent).toBe("一年的陽台下");
  });

  test("a title changed outside waits for what is being composed, and is shown when nothing comes of it", async () => {
    const vault = articles();
    await open(vault);
    await userEvent.click(titleField());
    const field = titleField().element();
    const compose = (text: string) => {
      field.textContent = text;
      field.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          isComposing: true,
          inputType: "insertCompositionText",
        }),
      );
    };
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    compose("一年的陽台ㄒ");
    vault.writeOutside(CONTENT, TEXT.replace("一年", "三年"), at(9));
    comeBack();
    await expect.poll(editorText).toContain("title: 三年的陽台");
    expect(field.textContent).toBe("一年的陽台ㄒ");
    compose("一年的陽台");
    field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
    await expect.poll(() => field.textContent).toBe("三年的陽台");
    expect(editorText()).toContain("title: 三年的陽台");
  });

  test("two spaces typed in it are two spaces in the file", async () => {
    await open(articles());
    await userEvent.click(titleField());
    await userEvent.keyboard(`${selectAll}a  b`);
    await expect.poll(editorText).toContain("title: a  b");
  });

  test("the property typed in the text shows over it, and while it cannot be read the file's name does", async () => {
    await open(articles("---\ntitle: 陽台\n---\n內文\n"));
    const line = page.getByText("title: 陽台", { exact: true });
    await userEvent.click(line);
    await userEvent.keyboard("{End}誌");
    await expect.poll(bigText).toBe("陽台誌");
    await userEvent.keyboard("{Home}{Delete}");
    await expect.poll(bigText).toBe("content");
    expect(document.activeElement).toBe(editor());
    await userEvent.keyboard("t");
    await expect.poll(bigText).toBe("陽台誌");
    expect(fileLine()).toBe("content.md");
  });

  test("a title changed outside is there once the note is read again", async () => {
    const vault = articles();
    await open(vault);
    vault.writeOutside(CONTENT, TEXT.replace("一年", "三年"), at(9));
    comeBack();
    await expect.poll(bigText).toBe("三年的陽台");
  });
});

describe("the file name under it", () => {
  test("typing in it renames the file, with the links to it, the title staying", async () => {
    const vault = articles();
    const { router } = await open(vault);
    await userEvent.click(fileField());
    await userEvent.keyboard(`${selectAll}陽台{Enter}`);
    await expect.poll(() => vault.textOf("專案/十月號投稿/陽台.md")).toBe(TEXT);
    await expect.poll(() => vault.textOf("看海.md")).toBe("看 [[專案/十月號投稿/陽台]]\n");
    expect(decodeURI(router.state.location.pathname)).toBe("/n/專案/十月號投稿/陽台.md");
    expect(bigText()).toBe("一年的陽台");
    expect(fileLine()).toBe("陽台.md");
  });

  test("a press on its `.md` puts the caret after the name, and does not end what is typed", async () => {
    const vault = articles();
    await open(vault);
    await userEvent.click(fileField());
    await userEvent.keyboard("{End}2");
    const line = document.querySelector(".note-file-name-text") ?? panic("no file name");
    const { right, top, height } = line.getBoundingClientRect();
    await mouse.click(right - 4, top + height / 2);
    await expect.element(fileField()).toHaveFocus();
    await userEvent.keyboard("3{Enter}");
    await expect.poll(() => vault.textOf("專案/十月號投稿/content23.md")).toBe(TEXT);
  });

  test("a name it cannot take is said under it, and Esc puts it back", async () => {
    const vault = articles();
    vault.writeOutside("專案/十月號投稿/大綱.md", "", at(6));
    await open(vault);
    await userEvent.click(fileField());
    await userEvent.keyboard(`${selectAll}大綱`);
    await expect
      .poll(() => textsOf(".note-name-problem"))
      .toEqual(["這個目錄裡已經有「大綱.md」。"]);
    await userEvent.keyboard("{Escape}");
    await expect.poll(fileLine).toBe("content.md");
    expect(vault.textOf(CONTENT)).toBe(TEXT);
  });
});

describe("⋯ and the command palette", () => {
  test("have 修改標題 and 改檔名… in place of 改名", async () => {
    await open(articles());
    await openNoteMenu();
    await expect.poll(items).toContain("修改標題");
    expect(items()).toContain("改檔名…");
    expect(items()).not.toContain("改名");
    await userEvent.click(item(/^修改標題/));
    await expect.element(titleField()).toHaveFocus();
    expect(getSelection()?.toString()).toBe("一年的陽台");
  });

  test("改檔名… shows the line only for as long as it is edited when it says what the title does", async () => {
    await open(articles("---\ntitle: content\n---\n內文\n"));
    expect(fileLine()).toBeUndefined();
    await runInPalette("改檔名…");
    await expect.element(fileField()).toHaveFocus();
    expect(fileLine()).toBe("content.md");
    expect(getSelection()?.toString()).toBe("content");
    await userEvent.keyboard("{Escape}");
    await expect.poll(fileLine).toBeUndefined();
  });
});

describe("in the note list", () => {
  test("a note is listed by its title once read, its file name after its folder", async () => {
    await open(articles(), "/n/看海.md");
    await expect.poll(names).toContain("一年的陽台");
    expect(where()).toContain("專案 / 十月號投稿 / content");
    expect(where()).toContain("草稿");
  });

  test("F2 edits the title in the row, of a note that is not open", async () => {
    const vault = articles();
    await open(vault, "/n/看海.md");
    await expect.poll(names).toContain("一年的陽台");
    row("一年的陽台").element().focus();
    await userEvent.keyboard("{F2}");
    await expect.element(list().getByRole("textbox", { name: "筆記標題" })).toHaveFocus();
    await userEvent.keyboard("陽台與貓{Enter}");
    await expect.poll(names).toContain("陽台與貓");
    await expect
      .poll(() => vault.textOf(CONTENT))
      .toBe("---\ntitle: 陽台與貓 # 暫定\ndate: 2026-10-04\n---\n種了三盆香草。\n");
    await expect.poll(() => document.activeElement?.getAttribute("data-note-path")).toBe(CONTENT);
  });

  test("changed outside just before, what was written there is kept", async () => {
    const vault = articles();
    await open(vault, "/n/看海.md");
    await expect.poll(names).toContain("一年的陽台");
    vault.writeOutside(CONTENT, `${TEXT}又買了一盆。\n`, at(9));
    row("一年的陽台").element().focus();
    await userEvent.keyboard("{F2}陽台與貓{Enter}");
    await expect
      .poll(() => vault.textOf(CONTENT))
      .toBe(`${TEXT.replace("一年的陽台", "陽台與貓")}又買了一盆。\n`);
  });

  test("a note that has no title any more is left as it is, and says that it was not saved", async () => {
    const vault = articles();
    await open(vault, "/n/看海.md");
    await expect.poll(names).toContain("一年的陽台");
    await userEvent.click(row("一年的陽台"), { button: "right" });
    await userEvent.click(item(/^修改標題/));
    vault.writeOutside(CONTENT, "別處拿掉了\n", at(9));
    await userEvent.keyboard(`${selectAll}新的{Enter}`);
    await expect.element(page.getByText(/沒有存進去/)).toBeVisible();
    expect(vault.textOf(CONTENT)).toBe("別處拿掉了\n");
  });

  test("of the note open, it is changed in the editor, where it can be undone", async () => {
    await open(articles());
    await expect.poll(names).toContain("一年的陽台");
    await userEvent.click(row("一年的陽台"), { button: "right" });
    expect(items().slice(0, 3)).toEqual(["修改標題F2", "改檔名…", "搬移到…"]);
    await userEvent.click(item(/^修改標題/));
    await userEvent.keyboard("陽台與貓{Enter}");
    await expect.poll(bigText).toBe("陽台與貓");
    await userEvent.click(document.querySelectorAll(".kushi-line")[4] ?? panic("no line"));
    await userEvent.keyboard(undo);
    await expect.poll(bigText).toBe("一年的陽台");
  });

  test("改檔名… renames the file in the row, the title staying", async () => {
    const vault = articles();
    await open(vault, "/n/看海.md");
    await expect.poll(names).toContain("一年的陽台");
    await userEvent.click(row("一年的陽台"), { button: "right" });
    await userEvent.click(item(/^改檔名/));
    await userEvent.keyboard("陽台{Enter}");
    await expect.poll(() => vault.textOf("專案/十月號投稿/陽台.md")).toBe(TEXT);
    await expect.poll(where).toContain("專案 / 十月號投稿 / 陽台");
    expect(names()).toContain("一年的陽台");
  });

  test("one without a title is renamed as before", async () => {
    await open(articles());
    await expect.poll(names).toContain("看海");
    await userEvent.click(row("看海"), { button: "right" });
    expect(items().slice(0, 2)).toEqual(["改名F2", "搬移到…"]);
  });
});
