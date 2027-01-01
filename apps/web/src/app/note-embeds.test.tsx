// Notes embedded (嵌入) in a note and in a task's description: what they show, and how they follow the vault.
import { afterEach, describe, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { inChromium } from "../editor/view/testing.ts";
import { clickBeside, editorAt, lineIn, panes, treeRow } from "./panes-testing.ts";
import {
  beginWriting,
  addressOf,
  comeBack,
  emulateTouchScreen,
  renderApp,
  showFileTreeIn,
  showOnPhone,
  touchTap,
  unmountApps,
} from "./testing.tsx";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const FILES = {
  "投稿.md": "前面\n![[故事]]\n後面",
  "寫作/故事.md": "---\ntag: 甲\n---\n第一段\n\n看 [[./資料]] 和 [[投稿]]\n",
  "寫作/資料.md": "寫作的資料",
  "別處/資料.md": "別的資料",
};

const embeds = () => Array.from(document.querySelectorAll<HTMLElement>(".kushi-note-embed"));
const embed = (index = 0) => embeds()[index] ?? panic(`no note embedded at ${index}`);
/** What each embed on screen shows under its title, a line each. */
const contents = () =>
  embeds().map((each) =>
    Array.from(
      each.querySelectorAll<HTMLElement>(".kushi-note-embed-content :is(.kushi-line, p)"),
      (line) => line.innerText.trim(),
    ),
  );
const STORY = ["第一段", "", "看 ./資料 和 投稿"];
const linkIn = (shown: string) =>
  Array.from(embed().querySelectorAll<HTMLElement>(".kushi-link")).find(
    (link) => link.innerText === shown,
  ) ?? panic(`no link ${shown}`);
const middle = (element: Element) => {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
};

const open = async (path = "投稿.md", files: Readonly<Record<string, string>> = FILES) => {
  const vault = createMemoryVault({ name: "筆記庫", files });
  const app = await renderApp(`/n/${path}`, fakeVaultSource({ start: { _tag: "Ready", vault } }));
  await expect.poll(() => embeds().length).toBeGreaterThan(0);
  return { ...app, vault };
};

test("a note shows the note it embeds, and what is written to that elsewhere once the person comes back", async () => {
  const { vault } = await open();
  await expect.poll(contents).toEqual([STORY]);
  vault.writeOutside("寫作/故事.md", "改過了");
  comeBack();
  await expect.poll(contents).toEqual([["改過了"]]);
  vault.deleteOutside("寫作/故事.md");
  comeBack();
  await expect.poll(contents).toEqual([["找不到「故事」"]]);
});

test("what is typed in the note beside shows at once, before it is written, and once it is closed", async () => {
  showFileTreeIn("筆記庫");
  const { vault } = await open("投稿.md", { "投稿.md": "![[故事]]", "故事.md": "第一段" });
  await expect.poll(contents).toEqual([["第一段"]]);
  await clickBeside(treeRow("故事"));
  await expect.poll(() => panes().length).toBe(2);
  await expect.poll(() => lineIn(1, 0).textContent).toBe("第一段");
  await userEvent.click(editorAt(1));
  await userEvent.keyboard("{End}，改");
  await expect.poll(contents).toEqual([["第一段，改"]]);
  expect(vault.textOf("故事.md")).toBe("第一段");
});

test("a link in it opens what it is from there, and its icon opens the note", async () => {
  const { router } = await open();
  await expect.poll(contents).toEqual([STORY]);
  await userEvent.click(linkIn("./資料"), { modifiers: ["ControlOrMeta"] });
  await expect.poll(() => addressOf(router)).toBe("/n/寫作/資料.md");
  router.history.back();
  await expect.poll(contents).toEqual([STORY]);
  await userEvent.click(embed().querySelector(".kushi-note-embed-open") ?? panic("no button"));
  await expect.poll(() => addressOf(router)).toBe("/n/寫作/故事.md");
});

test("a task's description shows them too, on a fill within its row", async () => {
  await openAppOn(
    vaultOf({
      ".kushi/tasks.json": tasksFileText([
        storedTask("寄稿", { day: "2026-12-23", description: "先讀\n![[故事]]" }),
      ]),
      "故事.md": "第一段",
    }),
  );
  await userEvent.click(page.getByRole("button", { name: /^寄稿，.*修改標題$/ }));
  await expect.poll(contents).toEqual([["第一段"]]);
  const row = (embed().closest(".task-row") ?? panic("no row")).getBoundingClientRect();
  const fill = embed().getBoundingClientRect();
  expect(fill.left).toBeGreaterThanOrEqual(row.left);
  expect(fill.right).toBeLessThanOrEqual(row.right);
});

test("on a canvas it is a link", async () => {
  const canvas = {
    nodes: [
      { id: "a", type: "text", text: "![[故事]]", x: 0, y: 0, width: 300, height: 200 },
      { id: "b", type: "file", file: "投稿.md", x: 0, y: 220, width: 300, height: 200 },
    ],
  };
  const vault = createMemoryVault({
    name: "筆記庫",
    files: { ...FILES, "板.canvas": JSON.stringify(canvas) },
  });
  await renderApp("/n/板.canvas", fakeVaultSource({ start: { _tag: "Ready", vault } }));
  await expect
    .poll(() => Array.from(document.querySelectorAll(".kushi-link"), (link) => link.textContent))
    .toEqual(["![[故事]]", "![[故事]]"]);
  expect(embeds()).toEqual([]);
});

describe.runIf(inChromium)("with a finger", () => {
  test("a tap on its title opens the note; one on its text puts the caret on its line", async () => {
    await showOnPhone();
    await emulateTouchScreen();
    const { router } = await open();
    await expect.poll(contents).toEqual([STORY]);
    await beginWriting();
    const first = embed().querySelector(".kushi-note-embed-content .kushi-line");
    await touchTap(middle(first ?? panic("no line")));
    await expect
      .poll(() => embed().querySelector(".kushi-line")?.hasAttribute("data-show-source"))
      .toBe(true);
    expect(addressOf(router)).toBe("/n/投稿.md");
    const above = document.querySelector(".kushi-line") ?? panic("no line");
    await touchTap(middle(above));
    await expect
      .poll(() => embed().querySelector(".kushi-line")?.hasAttribute("data-show-source"))
      .toBe(false);
    await touchTap(middle(embed().querySelector(".kushi-note-embed-name") ?? panic("no name")));
    await expect.poll(() => addressOf(router)).toBe("/n/寫作/故事.md");
  });

  test("it is as wide as a phone's screen, its text in line with the note's", async () => {
    await showOnPhone();
    await emulateTouchScreen();
    await open();
    await expect.poll(contents).toEqual([STORY]);
    const { left, right } = embed().getBoundingClientRect();
    expect([left, right]).toEqual([0, document.documentElement.clientWidth]);
    expect(getComputedStyle(embed()).borderRadius).toBe("0px");
    const inner = embed().querySelector(".kushi-note-embed-content .kushi-line");
    const outer = document.querySelector(".kushi-line");
    expect(inner?.getBoundingClientRect().left).toBe(outer?.getBoundingClientRect().left);
    expect(document.documentElement.scrollWidth).toBe(document.documentElement.clientWidth);
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
  });
});
