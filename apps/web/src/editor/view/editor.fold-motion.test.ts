// What moves as a heading, a list item, a callout or a note embedded folds
// (動態 in docs/design-system.md). What folds is for
// editor.section-folds.test.ts, editor.callout-folds.test.ts and
// editor.note-embeds.test.ts.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { cdp, commands, userEvent } from "vitest/browser";
import { childPath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { CARET_CLASS } from "./caret.ts";
import type { EditorOptions } from "./editor.ts";
import type { EditorView } from "./index.ts";
import {
  charBox,
  fakeNotes,
  fakeVault,
  finishMotion,
  holdMotion,
  inChromium,
  lineAt,
  mountForTest,
  placeCaret,
  showMotion,
  unmountAll,
} from "./testing.ts";
import { snapshotOf } from "./snapshot.ts";

afterEach(unmountAll);
beforeEach(() => showMotion());

/** Lines: 0 前, 1 the heading that folds lines 2 to 4, 5 the one after. */
const NOTE = "前\n## 標題\n內容\n\n更多\n## 後面\n結尾";

const mount = (note = NOTE, options: EditorOptions = {}) => {
  const view = mountForTest(note, { foldsSections: true, ...options });
  const host = view.element.parentElement?.parentElement ?? panic("no host");
  host.style.paddingInline = "48px";
  return view;
};

const toggleOf = (view: EditorView, line: number): HTMLElement =>
  lineAt(view, line).querySelector<HTMLElement>(":scope > button") ??
  panic(`line ${line} has no toggle`);

/** Clicked by the page: Playwright's click waits for what moves to stand still. */
const press = async (view: EditorView, line: number) => {
  toggleOf(view, line).click();
  await view.settled();
};

/** How far from its place each line is, in px, and how much of it is seen; undefined for one that does not move. */
const motionOf = (view: EditorView, line: number) => {
  const { translate, opacity } = getComputedStyle(lineAt(view, line));
  return translate === "none" ? undefined : { translate, opacity };
};
const moving = (view: EditorView) =>
  snapshotOf(view).lines.flatMap((_, line) => (motionOf(view, line) === undefined ? [] : [line]));
const foldedIn = (view: EditorView) =>
  snapshotOf(view).lines.flatMap(({ fold }, line) => (fold === "folded" ? [line] : []));
const rotation = (element: Element) => getComputedStyle(element, "::before").rotate;

/** Where the drawn caret is, against the text it is before: 0 when it is right there. */
const caretOffBy = (view: EditorView, line: number, column: number) => {
  const caret =
    view.element.parentElement?.querySelector(`.${CARET_CLASS}`) ?? panic("no caret is drawn");
  return Math.abs(caret.getBoundingClientRect().top - charBox(view, line, column).top);
};

describe("a heading", () => {
  test("folding, what is under it comes up from 12px below, and it stays where it is with its level", async () => {
    const view = mount();
    await placeCaret(view, 0, 0);
    const { top } = lineAt(view, 1).getBoundingClientRect();
    await press(view, 1);
    holdMotion(0);
    expect(foldedIn(view)).toEqual([1]);
    expect(moving(view)).toEqual([5, 6]);
    expect(motionOf(view, 5)).toEqual({ translate: "0px 12px", opacity: "0.25" });
    expect(lineAt(view, 1).getBoundingClientRect().top).toBe(top);
    expect(rotation(toggleOf(view, 1))).toBe("0deg");
    holdMotion(0.5);
    expect(rotation(toggleOf(view, 1))).not.toMatch(/^(0|-90)deg$/);
  });

  test("unfolding, what it hid shows from nothing, and it and what is under it come down", async () => {
    const view = mount();
    await placeCaret(view, 0, 0);
    await press(view, 1);
    finishMotion();
    await press(view, 1);
    holdMotion(0);
    expect(foldedIn(view)).toEqual([]);
    expect(moving(view)).toEqual([2, 3, 4, 5, 6]);
    expect(motionOf(view, 2)).toEqual({ translate: "0px -12px", opacity: "0" });
    expect(motionOf(view, 5)).toEqual({ translate: "0px -12px", opacity: "0.25" });
  });

  test("by its ⋯, it moves too", async () => {
    const view = mount();
    await placeCaret(view, 0, 0);
    await press(view, 1);
    const more = lineAt(view, 1).querySelector<HTMLElement>(".kushi-fold-more") ?? panic("no ⋯");
    more.click();
    expect(moving(view)).toEqual([2, 3, 4, 5, 6]);
  });

  test("only what is in the window moves", async () => {
    const view = mount(`# 開頭\n\n## 標題\n內容\n${"## 後面\n一行\n".repeat(200)}`);
    await placeCaret(view, 1, 0);
    await press(view, 2);
    const lines = moving(view);
    expect(lines.length).toBeGreaterThan(5);
    expect(lines.length).toBeLessThan(60);
  });

  test("its own image stays with it", async () => {
    const vault = fakeVault({ "a.png": "unreadable" });
    const view = mount("前\n## 看 ![[a.png]]\n內容\n## 後面", {
      linkFiles: vault.linkFiles,
      images: {
        files: vault.linkFiles,
        notePath: childPath(undefined, "甲.md"),
        read: vault.readImage,
      },
    });
    await placeCaret(view, 0, 0);
    await press(view, 1);
    expect(moving(view)).toEqual([3]);
    const figures = view.element.querySelector(".kushi-figures") ?? panic("no image is drawn");
    expect(getComputedStyle(figures).translate).toBe("none");
  });
});

test("a list item moves what is under it", async () => {
  const view = mount("- 一\n  - 二\n- 三");
  await placeCaret(view, 2, 3);
  await press(view, 0);
  expect(moving(view)).toEqual([2]);
});

test("a callout moves its own lines and what is under it, not its title or its chevron", async () => {
  const view = mount("> [!info]- 說明\n> 內容\n\n後面");
  await placeCaret(view, 3, 0);
  const chevron =
    view.element.querySelector<HTMLElement>(".kushi-callout-toggle") ?? panic("no chevron");
  chevron.click();
  await view.settled();
  holdMotion(0);
  expect(moving(view)).toEqual([1, 2, 3]);
  expect(motionOf(view, 1)?.opacity).toBe("0");
  expect(getComputedStyle(chevron).translate).toBe("none");
  expect(rotation(chevron)).toBe("-90deg");
  chevron.click();
  await view.settled();
  expect(moving(view)).toEqual([2, 3]);
});

describe("a note embedded", () => {
  const partOf = (view: EditorView, name: string) =>
    view.element.querySelector<HTMLElement>(`.kushi-note-embed-${name}`) ?? panic(`no ${name}`);

  /** Lines: 0 前, 1 the embed, 2 後面. */
  const embedded = async () => {
    const view = mount("前\n![[故事]]\n後面", {
      notes: fakeNotes({ "故事.md": "第一段\n\n第二段" }).source,
    });
    await expect.poll(() => snapshotOf(view).lines[1]?.note?.lines).toBeDefined();
    await placeCaret(view, 0, 0);
    return view;
  };
  const pressIt = async (view: EditorView) => {
    partOf(view, "fold").click();
    await view.settled();
  };

  test("moves its text and what is under it, not its title", async () => {
    const view = await embedded();
    await pressIt(view);
    holdMotion(0);
    expect(foldedIn(view)).toEqual([1]);
    expect(moving(view)).toEqual([2]);
    expect(motionOf(view, 2)).toEqual({ translate: "0px 12px", opacity: "0.25" });
    expect(rotation(partOf(view, "fold"))).toBe("0deg");
    finishMotion();
    await pressIt(view);
    holdMotion(0);
    expect(getComputedStyle(partOf(view, "content"))).toMatchObject({
      translate: "0px -12px",
      opacity: "0",
    });
    expect(moving(view)).toEqual([2]);
    expect(getComputedStyle(partOf(view, "title")).translate).toBe("none");
    expect(rotation(partOf(view, "fold"))).toBe("-90deg");
  });

  test("pressed again on its way, it goes back from where it is", async () => {
    const view = await embedded();
    await pressIt(view);
    holdMotion(0.1);
    const was = { line: motionOf(view, 2), chevron: rotation(partOf(view, "fold")) };
    // As the mouse does, with a press before the click.
    partOf(view, "fold").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await pressIt(view);
    holdMotion(0);
    expect(motionOf(view, 2)).toEqual(was.line);
    expect(rotation(partOf(view, "fold"))).toBe(was.chevron);
  });

  test("does not move as the browser finds something in it", async () => {
    const view = await embedded();
    await pressIt(view);
    finishMotion();
    partOf(view, "content").dispatchEvent(new Event("beforematch", { bubbles: true }));
    await view.settled();
    expect(foldedIn(view)).toEqual([]);
    expect(moving(view)).toEqual([]);
    expect(getComputedStyle(partOf(view, "content")).translate).toBe("none");
  });
});

describe("on its way", () => {
  /** The heading folded, what is under it halfway there, and the caret in that. */
  const halfway = async () => {
    const view = mount();
    await placeCaret(view, 6, 1);
    await press(view, 1);
    holdMotion(0.1);
    expect(moving(view)).toEqual([5, 6]);
    return view;
  };

  test("pressed again, it goes back from where it is at once", async () => {
    const view = await halfway();
    const was = { line: motionOf(view, 5), chevron: rotation(toggleOf(view, 1)) };
    // As the mouse does, with a press before the click.
    toggleOf(view, 1).dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await press(view, 1);
    holdMotion(0);
    expect(motionOf(view, 5)).toEqual(was.line);
    expect(rotation(toggleOf(view, 1))).toBe(was.chevron);
    expect(motionOf(view, 2)).toEqual({ translate: "0px -12px", opacity: "0" });
    expect(foldedIn(view)).toEqual([]);
    expect(moving(view)).toEqual([2, 3, 4, 5, 6]);
    expect(document.getAnimations().filter((one) => !(one instanceof CSSAnimation))).toHaveLength(
      6,
    );
  });

  test("the caret is drawn where its text ends up", async () => {
    const view = await halfway();
    view.element.dispatchEvent(new Event("scroll"));
    finishMotion();
    expect(caretOffBy(view, 6, 1)).toBeLessThan(1);
  });

  test("typing has everything in its place", async () => {
    const view = await halfway();
    await userEvent.keyboard("字");
    await view.settled();
    expect(moving(view)).toEqual([]);
    expect(view.text()).toBe(NOTE.replace("結尾", "結字尾"));
    expect(caretOffBy(view, 6, 2)).toBeLessThan(1);
  });

  test("moving the caret has everything in its place", async () => {
    const view = await halfway();
    await userEvent.keyboard("{ArrowUp}");
    await view.settled();
    expect(moving(view)).toEqual([]);
    expect(view.state().selection.focus.line).toBe(5);
    expect(caretOffBy(view, 5, 3)).toBeLessThan(1);
  });

  test.runIf(inChromium)("composing has everything in its place", async () => {
    const view = await halfway();
    await cdp().send("Input.imeSetComposition", { text: "ㄗ", selectionStart: 1, selectionEnd: 1 });
    expect(moving(view)).toEqual([]);
    await cdp().send("Input.insertText", { text: "字" });
    await view.settled();
    expect(view.text()).toBe(NOTE.replace("結尾", "結字尾"));
    expect(caretOffBy(view, 6, 2)).toBeLessThan(1);
  });
});

describe("nothing moves", () => {
  test("folding all, unfolding all or the section the caret is in", async () => {
    const view = mount();
    await placeCaret(view, 2, 1);
    view.folding()?.foldAll?.();
    await view.settled();
    expect(foldedIn(view)).toEqual([1, 5]);
    expect(moving(view)).toEqual([]);
    view.folding()?.unfoldAll?.();
    await view.settled();
    expect(moving(view)).toEqual([]);
    view.folding()?.foldSection?.();
    await view.settled();
    expect(foldedIn(view).length).toBe(1);
    expect(moving(view)).toEqual([]);
  });

  test("as the caret comes to be in what is folded", async () => {
    const view = mount();
    await placeCaret(view, 0, 0);
    await press(view, 1);
    view.select({ anchor: { line: 2, column: 0 }, focus: { line: 2, column: 0 } });
    await view.settled();
    expect(foldedIn(view)).toEqual([]);
    expect(moving(view)).toEqual([]);
  });

  test("for someone who asked for less motion", async () => {
    await commands.motion("reduce");
    const view = mount();
    await placeCaret(view, 0, 0);
    await press(view, 1);
    expect(foldedIn(view)).toEqual([1]);
    expect(moving(view)).toEqual([]);
    expect(rotation(toggleOf(view, 1))).toBe("-90deg");
  });
});
