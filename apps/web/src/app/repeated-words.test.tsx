import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  comeBack,
  emulateTouchScreen,
  openCommandPalette,
  paletteRows,
  renderApp,
  runInPalette,
  showOnPhone,
  textsOf,
  touchTap,
  unmountApps,
} from "./testing.tsx";

// What is marked, and how near one another, is tested in Node
// (repeated-words.test.ts in @kushi/core). Here is what takes a browser: the
// highlights, the mouse, the selection, and what of it stays in the note.

afterEach(unmountApps);

const COMMAND = "標出重複的字詞";
const FAR = "，".repeat(120);
const TEXT = `天氣很好，天氣很熱。\n大雨和雨衣。\n學校${FAR}學校\n`;

const open = async (files: Record<string, string> = { "散步.md": TEXT }, path = "/n/散步.md") => {
  const vault = createMemoryVault({ name: "日記本", files });
  const app = await renderApp(path, fakeVaultSource({ start: { _tag: "Ready", vault } }));
  await expect
    .poll(() => document.querySelector(".kushi-line, .canvas-pane, .task-page"))
    .not.toBeNull();
  return { ...app, vault };
};
const turnOn = async () => {
  await runInPalette(COMMAND);
  await expect
    .poll(() => document.querySelector(".repeated-words, .repeated-words-bar"))
    .not.toBeNull();
};

const textIn = async (vault: MemoryVault) => {
  const read = await vault.readNote(notePath("散步.md"));
  return read._tag === "Ok" ? read.value.text : undefined;
};

/** The text marked as `kind`, in order, whatever its colour. */
const marked = (kind: "word" | "each" | "now") => {
  const name = new RegExp(kind === "now" ? "^kushi-word-now$" : `^kushi-${kind}-\\d$`);
  return Array.from(CSS.highlights)
    .filter(([each]) => name.test(each))
    .flatMap(([, highlight]) => Array.from(highlight))
    .map((range) => (range instanceof Range ? range.toString() : ""))
    .toSorted();
};
const listed = () => textsOf(".repeated-words-list button > span:first-of-type");
const step = () => document.querySelector(".word-step > span")?.textContent;
const button = (name: string) => page.getByRole("button", { name });
/** A word in the list: its button has how often it is there too. */
const word = (text: string) => page.getByRole("button", { name: new RegExp(`^${text}`) });

/** The middle of the `nth` place `text` is written in the note. */
const pointOf = (text: string, nth = 0) => {
  const lines = Array.from(document.querySelectorAll(".kushi-line"));
  const found = lines.flatMap((line) => {
    const node = document.createTreeWalker(line, NodeFilter.SHOW_TEXT).nextNode();
    if (!(node instanceof Text)) return [];
    return Array.from(node.data.matchAll(new RegExp(text, "g")), ({ index }) => {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + text.length);
      return range.getBoundingClientRect();
    });
  })[nth];
  const { left, top, width, height } = found ?? panic(`${text} is not there so often`);
  return { x: left + width / 2, y: top + height / 2 };
};
const clickOn = (text: string, nth = 0) => {
  const { x, y } = pointOf(text, nth);
  return mouse.click(x, y);
};
/** Puts the caret before `text`, and selects as many characters. */
const select = async (text: string, nth = 0) => {
  const { x, y } = pointOf(text, nth);
  await mouse.click(x, y);
  const node = document.getSelection()?.focusNode ?? panic("no caret");
  const at = Array.from((node.textContent ?? "").matchAll(new RegExp(text, "g")))[nth]?.index ?? 0;
  document.getSelection()?.setBaseAndExtent(node, at, node, at + text.length);
};

describe("turning it on and off", () => {
  test("the command marks and lists them, and run again takes both away", async () => {
    await open();
    expect(marked("word")).toEqual([]);
    await turnOn();
    await expect.poll(() => marked("word")).toEqual(["天氣", "天氣"]);
    await expect.poll(listed).toEqual(["天氣"]);
    await runInPalette(COMMAND);
    await expect.poll(() => document.querySelector(".repeated-words")).toBeNull();
    expect(marked("word")).toEqual([]);
  });

  test("another note opens without", async () => {
    const { router } = await open({ "散步.md": TEXT, "寫作.md": TEXT });
    await turnOn();
    await router.navigate({ to: "/n/$", params: { _splat: "寫作.md" } });
    await expect.poll(() => document.querySelector(".note-name")?.textContent).toContain("寫作");
    await expect.poll(() => document.querySelector(".repeated-words")).toBeNull();
    expect(marked("word")).toEqual([]);
  });

  test.each([
    ["a canvas", "/n/白板.canvas"],
    ["the task page", "/tasks"],
  ])("%s has no such command", async (_, path) => {
    await open({ "白板.canvas": "{}" }, path);
    await openCommandPalette();
    await expect.poll(paletteRows).toContain("設定");
    expect(paletteRows().join()).not.toContain("重複");
  });

  test("a note with none says so", async () => {
    await open({ "散步.md": "今天很好" });
    await turnOn();
    await expect.element(page.getByText("沒有找到")).toBeVisible();
  });
});

describe("which ones", () => {
  test("全文重複 has those far apart too, and is kept for the next time", async () => {
    await open();
    await turnOn();
    await userEvent.click(button("全文重複"));
    await expect.poll(listed).toEqual(["天氣", "學校"]);
    await runInPalette(COMMAND);
    await turnOn();
    await expect.poll(listed).toEqual(["天氣", "學校"]);
  });

  test("至少幾次 leaves out the others, and is kept too", async () => {
    await open({ "散步.md": "天氣，天氣，天氣，學校，學校" });
    await turnOn();
    await expect.poll(listed).toEqual(["天氣", "學校"]);
    await userEvent.selectOptions(page.getByRole("combobox"), "3");
    await expect.poll(listed).toEqual(["天氣"]);
    await runInPalette(COMMAND);
    await turnOn();
    await expect.poll(listed).toEqual(["天氣"]);
  });
});

describe("pointing at a word", () => {
  test("in the text marks all its places, also those not marked, until the mouse leaves it", async () => {
    await open({ "散步.md": `天氣，天氣${FAR}天氣` });
    await turnOn();
    await expect.poll(() => marked("word")).toHaveLength(2);
    const { x, y } = pointOf("天氣");
    await mouse.move(x, y);
    await expect.poll(() => marked("each")).toEqual(["天氣", "天氣", "天氣"]);
    await mouse.move(x, y + 200);
    await expect.poll(() => marked("each")).toEqual([]);
  });

  test("in the list does the same", async () => {
    await open();
    await turnOn();
    await userEvent.hover(word("天氣"));
    await expect.poll(() => marked("each")).toEqual(["天氣", "天氣"]);
    await userEvent.hover(button("全文重複"));
    await expect.poll(() => marked("each")).toEqual([]);
  });
});

describe("looking at one word", () => {
  test("a press on it does, from that place on, and Esc is back to all of them", async () => {
    await open({ "散步.md": "天氣，學校，天氣，學校，天氣" });
    await turnOn();
    await expect.poll(() => marked("word")).toHaveLength(5);
    const before = pointOf("天氣", 1);
    await clickOn("天氣", 1);
    await expect.poll(step).toBe("天氣　2 / 3");
    expect(pointOf("天氣", 1)).toEqual(before);
    expect(marked("word")).toEqual([]);
    expect(marked("each")).toEqual(["天氣", "天氣"]);
    expect(marked("now")).toEqual(["天氣"]);
    await userEvent.click(button("下一處"));
    await expect.poll(step).toBe("天氣　3 / 3");
    await userEvent.click(button("下一處"));
    await expect.poll(step).toBe("天氣　1 / 3");
    await userEvent.click(button("上一處"));
    await expect.poll(step).toBe("天氣　3 / 3");
    await userEvent.keyboard("{Escape}");
    await expect.poll(step).toBeUndefined();
    expect(marked("word")).toHaveLength(5);
  });

  test("the mouse elsewhere by then, no word is pointed at once all are marked again", async () => {
    await open();
    await turnOn();
    await expect.poll(() => marked("word")).toHaveLength(2);
    await clickOn("天氣");
    await expect.poll(step).toBe("天氣　1 / 2");
    const { x, y } = pointOf("大雨");
    await mouse.move(x, y);
    // The mouse is looked for before the next paint.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await userEvent.keyboard("{Escape}");
    await expect.poll(step).toBeUndefined();
    expect(marked("each")).toEqual([]);
  });

  test("another press on it, or one elsewhere, is back to all of them", async () => {
    await open();
    await turnOn();
    await clickOn("天氣");
    await expect.poll(step).toBe("天氣　1 / 2");
    await clickOn("天氣");
    await expect.poll(step).toBeUndefined();
    await clickOn("天氣");
    await expect.poll(step).toBe("天氣　1 / 2");
    await clickOn("大雨");
    await expect.poll(step).toBeUndefined();
  });

  test("the list does too, and goes to a place far down, unfolded", async () => {
    const text = `天氣\n\n# 收合\n\n${"一行\n\n".repeat(80)}天氣`;
    await open({ "散步.md": text });
    await turnOn();
    await runInPalette("全部收合");
    await userEvent.click(button("全文重複"));
    await userEvent.click(word("天氣"));
    await expect.poll(step).toBe("天氣　1 / 2");
    await userEvent.click(button("下一處"));
    await expect.poll(step).toBe("天氣　2 / 2");
    await expect.poll(() => pointOf("天氣", 1).y).toBeLessThan(700);
    expect(pointOf("天氣", 1).y).toBeGreaterThan(40);
  });
});

describe("selecting text", () => {
  test("marks it everywhere, inside other words too, and no more once nothing is selected", async () => {
    await open();
    await turnOn();
    await select("雨", 1);
    await expect.poll(step).toBe("雨　2 / 2");
    expect(marked("word")).toEqual([]);
    expect([...marked("each"), ...marked("now")]).toEqual(["雨", "雨"]);
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(step).toBeUndefined();
    expect(marked("word")).toEqual(["天氣", "天氣"]);
  });

  test("still does as which words are marked changes, and as the note is", async () => {
    const { vault } = await open();
    await turnOn();
    await select("雨", 1);
    await expect.poll(step).toBe("雨　2 / 2");
    await userEvent.click(button("全文重複"));
    await expect.poll(listed).toEqual(["天氣", "學校"]);
    expect(step()).toBe("雨　2 / 2");
    vault.writeOutside("散步.md", `${TEXT}下雨\n`);
    comeBack();
    await expect.poll(step).toBe("雨　2 / 3");
  });

  test("marks nothing while it is off", async () => {
    await open();
    await select("雨");
    // Longer than a selection has to rest.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect([...marked("each"), ...marked("now")]).toEqual([]);
  });
});

test("text far down is marked once it is scrolled to", async () => {
  await open({ "散步.md": `天氣，天氣\n\n${"一行\n\n".repeat(200)}學校，學校` });
  await turnOn();
  await expect.poll(listed).toContain("學校");
  expect(marked("word")).not.toContain("學校");
  Array.from(document.querySelectorAll(".kushi-line")).at(-1)?.scrollIntoView();
  await expect.poll(() => marked("word")).toContain("學校");
  expect(marked("word")).not.toContain("天氣");
});

test("the marks follow what is typed, and nothing else is written in the note", async () => {
  const { vault } = await open();
  await turnOn();
  await clickOn("大雨");
  await userEvent.keyboard("{End}雨衣");
  await expect.poll(() => marked("word")).toEqual(["天氣", "天氣", "雨衣", "雨衣"].toSorted());
  await expect
    .poll(() => textIn(vault), { timeout: 5_000 })
    .toBe(TEXT.replace("雨衣。", "雨衣。雨衣"));
});

test("a narrow pane has the list under the text, where a phone has it", async () => {
  await showOnPhone();
  await open();
  await turnOn();
  await expect.poll(() => document.querySelector(".repeated-words-bar")).not.toBeNull();
  await expect.poll(listed).toEqual(["天氣"]);
  await userEvent.click(word("天氣"));
  await expect.poll(step).toBe("天氣　1 / 2");
  await userEvent.click(button("回到全部"));
  await expect.poll(step).toBeUndefined();
});

test.runIf(inChromium)("a finger looks at a word without the keyboard coming up", async () => {
  await showOnPhone();
  await emulateTouchScreen();
  await open();
  await turnOn();
  await expect.poll(() => marked("word")).toHaveLength(2);
  const { activeElement: before } = document;
  await touchTap(pointOf("天氣", 1));
  await expect.poll(step).toBe("天氣　2 / 2");
  expect(document.activeElement).toBe(before);
  await touchTap(pointOf("大雨"));
  await expect.poll(step).toBeUndefined();
});
