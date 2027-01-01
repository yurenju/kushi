import { afterEach, expect, test, vi } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mountForTest as mount, mouse, placeCaret, unmountAll } from "./testing.ts";

afterEach(unmountAll);

const text = () => document.querySelector<HTMLElement>(".kushi-editor-text") ?? panic("no editor");
/** Presses the drawn box of the first task. */
const pressBox = async () => {
  const mark = document.querySelector(".kushi-task-mark") ?? panic("no task");
  const { right, width } = getComputedStyle(mark, "::before");
  const rect = mark.getBoundingClientRect();
  await mouse.click(
    rect.right - parseFloat(right) - parseFloat(width) / 2,
    rect.top + rect.height / 2,
  );
};
const middleOf = (word: string) => {
  const walker = document.createTreeWalker(text(), NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const at = node.textContent?.indexOf(word) ?? -1;
    if (at === -1) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + word.length);
    const { left, top, width, height } = range.getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  }
  return panic(`no ${word}`);
};

test("read, nothing is typed, but a box is checked, and that can be undone once written in", async () => {
  const view = mount("- [ ] 買票\n甲");
  view.setReading(true);
  const { x, y } = middleOf("甲");
  await mouse.click(x, y);
  await userEvent.keyboard("丙{Backspace}{Enter}");
  expect(view.text()).toBe("- [ ] 買票\n甲");
  await pressBox();
  await view.settled();
  expect(view.text()).toBe("- [x] 買票\n甲");
  expect(text().isContentEditable).toBe(false);
  view.beginWriting();
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  expect(view.text()).toBe("- [ ] 買票\n甲");
});

test("read, no source shows, not of what was last written either", async () => {
  const view = mount("# 標題\n有 **粗體** 字");
  await placeCaret(view, 1, 5);
  await view.settled();
  expect(document.querySelectorAll("[data-expanded]").length).toBeGreaterThan(0);
  view.setReading(true);
  expect(document.querySelectorAll("[data-expanded], [data-caret-line]")).toHaveLength(0);
  expect(document.activeElement).toBe(text());
  view.beginWriting();
  await view.settled();
  expect(document.querySelectorAll("[data-expanded]").length).toBeGreaterThan(0);
});

test("a link opens with one press, to another note and to the web", async () => {
  const opened: string[] = [];
  const view = mount("去 [[茶]] 或 [網站](https://kushi.test/) 看看", {
    onOpenLink: (target) => opened.push(target),
  });
  const open = vi.spyOn(window, "open").mockImplementation((url) => {
    opened.push(String(url));
    return null;
  });
  view.setReading(true);
  for (const word of ["茶", "網站"]) {
    const { x, y } = middleOf(word);
    await mouse.click(x, y);
  }
  open.mockRestore();
  expect(opened).toEqual(["茶", "https://kushi.test/"]);
});

test("writing begins where the point is, and typing goes there", async () => {
  const view = mount("第一行\n第二行");
  view.setReading(true);
  const { x, y } = middleOf("二");
  view.beginWriting({ x: x + 1, y });
  expect(document.activeElement).toBe(text());
  await userEvent.keyboard("※");
  await view.settled();
  expect(view.text()).toBe("第一行\n第二※行");
});

// A composition over CDP (docs/agents/editor-input.md): only Chromium.
test.runIf(inChromium)("a word half composed is typed as the writing ends", async () => {
  const view = mount("甲");
  await placeCaret(view, 0, 1);
  await cdp().send("Input.imeSetComposition", { text: "ㄧˇ", selectionStart: 2, selectionEnd: 2 });
  view.setReading(true);
  expect(text().isContentEditable).toBe(false);
  await view.settled();
  expect(view.text()).toBe("甲ㄧˇ");
});
