// Pressing the blank space around a note's text (NoteText in docs/design-system.md).
// In a browser: it is about where things are drawn, and the caret.
import { afterEach, describe, expect, onTestFinished, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fontsLoaded, inChromium, mouse } from "../editor/view/testing.ts";
import {
  editorAt,
  forAWhile,
  lineIn,
  linesIn,
  openSideBySide,
  panes,
  shown,
} from "./panes-testing.ts";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import { addressOf, showOnPhone, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

const open = async (text: string) => {
  await openAppOn(createMemoryVault({ name: "筆記庫", files: { "甲.md": text } }), "/n/甲.md");
  await expect.poll(() => linesIn(0).join("\n")).toBe(text);
  await fontsLoaded();
};
const pane = (index = 0) => panes()[index] ?? panic("no such pane");
const textBox = (index = 0) => editorAt(index).getBoundingClientRect();
const middleOf = (line: number) => {
  const { top, bottom } = lineIn(0, line).getBoundingClientRect();
  return (top + bottom) / 2;
};
/** Far below the text, at the left of the pane. */
const below = (index = 0) => ({
  x: pane(index).getBoundingClientRect().left + 12,
  y: innerHeight - 40,
});
const left = () => pane().getBoundingClientRect().left + 12;
const right = () => pane().getBoundingClientRect().right - 40;
const clickBelow = (index = 0) => mouse.click(below(index).x, below(index).y);
const isFolded = (line: number) => lineIn(0, line).closest("[hidden]") !== null;
/** Types `※` where the caret is; the note's lines then. */
const typed = async () => {
  await userEvent.keyboard("※");
  return linesIn(0).join("\n");
};

describe("below the text", () => {
  test.for([
    ["under the last line", "第一行\n最後一行", "第一行\n最後一行※"],
    ["with an empty line at the end", "第一行\n", "第一行\n※"],
    ["in an empty note", "", "※"],
    ["under a list", "- 牛奶\n- [ ] 麵包", "- 牛奶\n- [ ] 麵包※"],
    ["under bold text", "買 **票**", "買 **票**※"],
  ] as const)("%s, writes at the end of the note", async ([, text, after]) => {
    await open(text);
    await clickBelow();
    await expect.element(editorAt(0)).toHaveFocus();
    expect(await typed()).toBe(after);
  });

  test("right under the last line too, and from another place in the text", async () => {
    await open("第一行\n最後一行");
    await mouse.click(textBox().left + 20, middleOf(0));
    await mouse.click(textBox().left + 20, textBox().bottom + 8);
    expect(await typed()).toBe("第一行\n最後一行※");
  });

  test("a table at the end is written in, in its last cell", async () => {
    await open("| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |");
    await clickBelow();
    expect(await typed()).toContain("丁※");
  });

  test("what is folded at the end stays so, with the caret after its title", async () => {
    await open("開頭\n## 行李\n衣服\n相機");
    const { left: x, top } = lineIn(0, 1).getBoundingClientRect();
    await mouse.move(x + 20, top + 20);
    await userEvent.click(lineIn(0, 1).querySelector(":scope > button") ?? panic("does not fold"));
    await expect.poll(() => isFolded(3)).toBe(true);
    await clickBelow();
    expect(isFolded(3)).toBe(true);
    expect(await typed()).toBe("開頭\n## 行李※\n衣服\n相機");
  });

  test("goes to the pane pressed", async () => {
    await openSideBySide(["甲.md", "乙.md"]);
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    await expect.poll(() => linesIn(0)[0]).toBe("原本的");
    await clickBelow(0);
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    await userEvent.keyboard("※");
    expect(linesIn(0)).toEqual(["原本的", "※"]);
    expect(linesIn(1)).toEqual(["原本的", ""]);
  });

  test("on a phone too", async () => {
    await showOnPhone();
    await open("第一行\n最後一行");
    await clickBelow();
    expect(await typed()).toBe("第一行\n最後一行※");
  });

  test("with a menu open, only closes it", async () => {
    await open("第一行\n最後一行");
    await userEvent.click(page.getByRole("button", { name: "這篇筆記的選單" }));
    await expect.element(page.getByRole("menu")).toBeVisible();
    await clickBelow();
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
    await expect.element(editorAt(0)).not.toHaveFocus();
    await clickBelow();
    await expect.element(editorAt(0)).toHaveFocus();
  });

  test("a right click does not write there", async () => {
    await open("第一行\n最後一行");
    await mouse.downRight(below().x, below().y);
    await mouse.upRight(below().x, below().y);
    await expect.element(editorAt(0)).not.toHaveFocus();
  });

  test("around the files of a main note, which open as before", async () => {
    const folder = "專案/陽台";
    const task = storedTask("陽台", { folder });
    const vault = vaultOf({
      [`${folder}/README.md`]: "為什麼",
      [`${folder}/日照.md`]: "南邊",
      [taskStorePath]: tasksFileText([task]),
    });
    const { router } = await openAppOn(vault, `/n/${folder}/README.md`);
    await expect.poll(() => linesIn(0)).toEqual(["為什麼"]);
    const files = document.querySelector(".main-note-files") ?? panic("no files");
    const box = files.getBoundingClientRect();
    for (const point of [below(), { x: box.left + 8, y: box.top + 40 }]) {
      await mouse.click(point.x, point.y);
      await userEvent.keyboard("※");
    }
    expect(linesIn(0)).toEqual(["為什麼※※"]);
    await userEvent.click(page.getByRole("main").getByRole("link", { name: /日照/u }));
    await expect.poll(() => addressOf(router)).toBe(`/n/${folder}/日照.md`);
  });

  test.runIf(inChromium)(
    "what is being composed is kept, and typing goes on at the end",
    async () => {
      await open("第一行\n最後一行");
      await mouse.click(textBox().right - 20, middleOf(0));
      await cdp().send("Input.imeSetComposition", {
        text: "ㄎㄚ",
        selectionStart: 2,
        selectionEnd: 2,
      });
      await clickBelow();
      await expect.poll(() => linesIn(0)[0]).toBe("第一行ㄎㄚ");
      await expect.poll(() => document.getSelection()?.focusNode?.textContent).toBe("最後一行");
      expect(await typed()).toBe("第一行ㄎㄚ\n最後一行※");
    },
  );
});

describe("beside the text", () => {
  test.for([
    ["一般的字", "一般的字"],
    ["## 標題", "## 標題"],
    ["- [ ] 麵包", "- [ ] 麵包"],
    ["  - 內層", "  - 內層"],
    ["> 引用", "> 引用"],
    ["**粗體**字", "**粗體**字"],
  ] as const)(
    "%s: at the end of the line from its right, at its start from its left",
    async ([line]) => {
      const text = `開頭\n\n${line}\n\n結尾`;
      await open(text);
      await mouse.click(right(), middleOf(2));
      await expect.element(editorAt(0)).toHaveFocus();
      expect(await typed()).toBe(`開頭\n\n${line}※\n\n結尾`);
      await userEvent.keyboard("{Backspace}");
      await mouse.click(left(), middleOf(2));
      const [mark = ""] = /^(?:## |\s*- (?:\[ \] )?|> )?/u.exec(line) ?? [];
      expect(await typed()).toBe(`開頭\n\n${mark}※${line.slice(mark.length)}\n\n結尾`);
    },
  );

  test("of a line that wraps, at the ends of the row pressed", async () => {
    const long = "傍晚沿著河堤走到第二座橋".repeat(12);
    await open(long);
    const { top, height } = lineIn(0, 0).getBoundingClientRect();
    const rows = Math.round(height / parseFloat(getComputedStyle(lineIn(0, 0)).lineHeight));
    expect(rows).toBeGreaterThan(2);
    const second = top + (height / rows) * 1.5;
    await mouse.click(right(), second);
    const caret = document.querySelector(".kushi-caret:not([hidden])") ?? panic("no caret");
    const drawn = caret.getBoundingClientRect();
    expect(drawn.top).toBeLessThan(second);
    expect(drawn.bottom).toBeGreaterThan(second);
    expect(drawn.left).toBeGreaterThan(textBox().right - 40);
    // Where a click at the row's first character puts it.
    await mouse.click(textBox().left + 3, second);
    const start = getSelection()?.focusOffset;
    expect(start).toBeGreaterThan(0);
    await mouse.click(right(), second);
    await mouse.click(left(), second);
    expect(getSelection()?.focusOffset).toBe(start);
  });

  test("of a table, in the row's first and last cell", async () => {
    await open("開頭\n\n| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |\n\n結尾");
    await mouse.click(right(), middleOf(4));
    expect(await typed()).toContain("丁※");
    await userEvent.keyboard("{Backspace}");
    await mouse.click(left(), middleOf(4));
    expect(await typed()).toContain("| ※丙 |");
  });

  test("of a code block, at the ends of its line", async () => {
    await open("開頭\n```\nconst a = 1;\n```\n結尾");
    await mouse.click(right(), middleOf(2));
    expect(await typed()).toContain("const a = 1;※");
    await userEvent.keyboard("{Backspace}");
    await mouse.click(left(), middleOf(2));
    expect(await typed()).toContain("※const a = 1;");
  });

  test("of a note embedded, at the end of the line that embeds it", async () => {
    const files = { "甲.md": "開頭\n\n![[乙]]\n\n結尾", "乙.md": "乙的內容\n\n還有一段" };
    await openAppOn(createMemoryVault({ name: "筆記庫", files }), "/n/甲.md");
    await expect.element(page.getByText("還有一段")).toBeVisible();
    const { top, bottom } = page.getByText("還有一段").element().getBoundingClientRect();
    for (const x of [right(), left()]) await mouse.click(x, (top + bottom) / 2);
    await userEvent.keyboard("※");
    expect(editorAt(0).textContent).toContain("![[乙]]※");
  });

  test("on a phone, does nothing: its margins are too narrow to press on purpose", async () => {
    await showOnPhone();
    await open("第一行\n最後一行");
    await mouse.click(4, middleOf(0));
    await expect.element(editorAt(0)).not.toHaveFocus();
  });
});

describe("a selection", () => {
  const selected = () => document.getSelection()?.toString();

  test("drags from below the text up into it, and out to the side", async () => {
    await open("第一行\n中間\n最後一行");
    const from = below();
    await mouse.drag(from, { x: left(), y: middleOf(1) });
    await expect.poll(selected).toBe("中間\n最後一行");
    await mouse.drag({ x: right(), y: middleOf(0) }, { x: textBox().left + 1, y: middleOf(0) });
    await expect.poll(selected).toBe("第一行");
    await userEvent.keyboard("※");
    expect(linesIn(0)).toEqual(["※", "中間", "最後一行"]);
  });

  test.for(["第一行", "- 第一行", "**第一行**"])(
    "dragged upwards to the right of %s, begins after it",
    async (first) => {
      await open(`${first}\n中間\n最後一行`);
      await mouse.drag(below(), { x: right(), y: middleOf(0) });
      await userEvent.keyboard("※");
      expect(linesIn(0)).toEqual([`${first}※`]);
    },
  );

  test("dragged a little beside what floats over the note, scrolls nothing", async () => {
    await open(Array.from({ length: 80 }, (_, index) => `第 ${index} 行`).join("\n"));
    const floats = document.createElement("div");
    floats.className = "update-bar";
    floats.style.cssText = "position: fixed; inset: auto 300px 0; block-size: 200px";
    document.body.append(floats);
    onTestFinished(() => floats.remove());
    const from = { x: left(), y: innerHeight - 100 };
    await mouse.drag(from, { x: from.x, y: from.y + 2 }, { before: () => forAWhile() });
    expect(pane().scrollTop).toBe(0);
  });

  test("dragged past the top of the pane, scrolls there", async () => {
    await open(Array.from({ length: 80 }, (_, index) => `第 ${index} 行`).join("\n"));
    pane().scrollTop = pane().scrollHeight;
    const from = { x: left(), y: textBox().bottom + 20 };
    await mouse.drag(
      from,
      { x: left(), y: 2 },
      {
        before: () => expect.poll(selected).toContain("第 45 行\n"),
      },
    );
    expect(selected()).toContain("第 79 行");
  });

  test("goes on to the end with Shift", async () => {
    await open("第一行\n最後一行");
    await mouse.click(left(), middleOf(1));
    await mouse.click(below().x, below().y, ["Shift"]);
    await expect.poll(selected).toBe("最後一行");
  });
});
