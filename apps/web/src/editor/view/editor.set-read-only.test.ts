import { afterEach, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mountForTest as mount, mouse, placeCaret, unmountAll } from "./testing.ts";

afterEach(unmountAll);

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
const box = () => document.querySelector(".kushi-editor-text");

test("read-only, no key and no press on a checkbox changes the text; edited again, they do", async () => {
  const view = mount("- [ ] 買票\n甲");
  await placeCaret(view, 1, 1);
  await userEvent.keyboard("乙");
  await view.settled();
  view.setReadOnly(true);
  expect(box()?.ariaReadOnly).toBe("true");
  expect(document.activeElement).toBe(box());
  await userEvent.keyboard("丙{Backspace}{Enter}{ControlOrMeta>}z{/ControlOrMeta}");
  await pressBox();
  await view.settled();
  expect(view.text()).toBe("- [ ] 買票\n甲乙");
  view.setReadOnly(false);
  expect(box()?.ariaReadOnly).toBe(null);
  await placeCaret(view, 1, 2);
  await userEvent.keyboard("丙");
  await pressBox();
  await view.settled();
  expect(view.text()).toBe("- [x] 買票\n甲乙丙");
});

// A composition over CDP (docs/agents/editor-input.md): only Chromium.
test.runIf(inChromium)("made during a composition, it waits for its end", async () => {
  const view = mount("甲");
  await placeCaret(view, 0, 1);
  await cdp().send("Input.imeSetComposition", { text: "ㄧ", selectionStart: 1, selectionEnd: 1 });
  view.setReadOnly(true);
  expect(box()?.ariaReadOnly).toBe(null);
  await cdp().send("Input.insertText", { text: "乙" });
  await view.settled();
  expect(view.text()).toBe("甲乙");
  expect(box()?.ariaReadOnly).toBe("true");
});
