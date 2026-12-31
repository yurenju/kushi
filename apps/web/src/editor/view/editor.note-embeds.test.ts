import { afterEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { COFFEE_CUP_PNG } from "@kushi/core/core/vault/sample-images.ts";
import { lineText } from "@kushi/core/editor/core/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import type { EditorView } from "./index.ts";
import { snapshotOf } from "./snapshot.ts";
import {
  fakeNotes,
  fakeVault,
  lineAt,
  mountForTest as mount,
  placeCaret,
  unmountAll,
  withClipboard,
} from "./testing.ts";

afterEach(async () => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("data-touch");
  await unmountAll();
});

/** What is drawn of the note embedded on line `line`. */
const noteOn = (view: EditorView, line: number) => snapshotOf(view).lines[line]?.note;

/** Waits until the note embedded on `line` is drawn, with its text. */
const drawn = async (view: EditorView, line: number) => {
  await expect.poll(() => noteOn(view, line)?.lines).toBeDefined();
};

const embedOn = (view: EditorView, line: number): HTMLElement =>
  lineAt(view, line).closest<HTMLElement>(".kushi-note-embed") ?? panic(`no note on ${line}`);

const innerLine = (view: EditorView, line: number, inner: number): HTMLElement =>
  embedOn(view, line).querySelectorAll<HTMLElement>(".kushi-note-embed-content .kushi-line")[
    inner
  ] ?? panic(`no line ${inner} in the note on ${line}`);

/** Two frames: the browser has drawn what changed, and moved the page as it does. */
const nextFrames = () =>
  new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(done));
  });

const caretOf = (view: EditorView) => view.state().selection.focus;

const STORY = "# 開頭\n\n第一段\n\n第二段";
const NOTE = "前面\n![[故事]]\n後面";

describe("a note embedded on a line of its own", () => {
  test("is drawn under its name, without its frontmatter", async () => {
    const notes = fakeNotes({ "寫作/故事.md": `---\ntitle: 甲\n---\n${STORY}\n` });
    const view = mount("前面\n![[寫作/故事|別名]]\n後面", { notes: notes.source });
    expect(noteOn(view, 1)?.title).toBe("故事");
    await drawn(view, 1);
    expect(noteOn(view, 1)).toEqual({
      title: "故事",
      opens: true,
      lines: ["# 開頭", "", "第一段", "", "第二段"],
    });
    expect(innerLine(view, 1, 0).innerText.trim()).toBe("開頭");
  });

  test("without other notes to embed, or as the note itself, it is a link", async () => {
    const bare = mount(NOTE);
    expect(snapshotOf(bare).lines[1]).toMatchObject({ links: [{ from: 0, to: 7 }] });
    expect(noteOn(bare, 1)).toBeUndefined();
    const notes = fakeNotes({ "故事.md": STORY });
    const view = mount("![[這篇]]\n![[這篇#甲]]\n![[#甲]]\n- ![[故事]]\n文字 ![[故事]]", {
      notes: notes.source,
    });
    expect(snapshotOf(view).lines.map(({ note }) => note)).toEqual(Array(5).fill(undefined));
    expect(snapshotOf(view).lines.map(({ links }) => links.length)).toEqual([1, 1, 1, 1, 1]);
  });

  test("a note it embeds is a link there, and its images are found from where it is", async () => {
    const images = fakeVault({ "a/圖.png": COFFEE_CUP_PNG });
    const notes = fakeNotes(
      { "a/故事.md": "![[別篇]]\n![](圖.png)", "別篇.md": "別的" },
      { images },
    );
    const view = mount("![[故事]]", { notes: notes.source });
    await drawn(view, 0);
    expect(embedOn(view, 0).querySelectorAll(".kushi-note-embed")).toHaveLength(0);
    expect(innerLine(view, 0, 0).innerText.trim()).toBe("別篇");
    await expect.poll(() => embedOn(view, 0).querySelector("img")?.naturalWidth).toBeGreaterThan(0);
    expect(images.reads).toEqual(["a/圖.png"]);
  });

  test("callouts in it are open, those it folds too, and nothing in it can be pressed", async () => {
    const notes = fakeNotes({ "故事.md": "> [!tip]- 摺\n> 裡面\n\n- [ ] 事\n\n```\n碼\n```" });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    expect(innerLine(view, 1, 1).offsetHeight).toBeGreaterThan(0);
    // The box is left of the text.
    await userEvent.click(innerLine(view, 1, 3), { position: { x: 14, y: 14 } });
    await view.settled();
    expect(noteOn(view, 1)?.lines?.[3]).toBe("- [ ] 事");
    const content = embedOn(view, 1).querySelector(".kushi-note-embed-content");
    expect(content?.querySelectorAll("button:enabled, [tabindex]")).toHaveLength(0);
  });

  test("its text is in line with the note's, on a fill that reaches out", async () => {
    const notes = fakeNotes({ "故事.md": "第一段" });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    const [text, inner] = [lineAt(view, 0), innerLine(view, 1, 0)].map((element) =>
      element.getBoundingClientRect(),
    );
    const fill = embedOn(view, 1).getBoundingClientRect();
    expect(inner?.left).toBe(text?.left);
    expect(inner?.right).toBe(text?.right);
    expect((text?.left ?? 0) - fill.left).toBe(24);
    expect(fill.right - (text?.right ?? 0)).toBe(24);
    expect(getComputedStyle(embedOn(view, 1)).backgroundColor).toBe("rgb(228, 226, 222)");
  });

  test("two of them are apart, and each is drawn", async () => {
    const notes = fakeNotes({ "甲.md": "甲文", "乙.md": "乙文" });
    const view = mount("![[甲]]\n![[乙]]", { notes: notes.source });
    await drawn(view, 1);
    const [one, other] = [0, 1].map((line) => embedOn(view, line).getBoundingClientRect());
    expect((other?.top ?? 0) - (one?.bottom ?? 0)).toBe(8);
  });
});

describe("what there is to say of one without text", () => {
  test.each([
    ["not found", "![[沒有]]", { title: "沒有", opens: false, why: "找不到「沒有」" }],
    ["not on this device", "![[遠]]", { title: "遠", opens: true, why: "離線時無法顯示" }],
    ["not text", "![[壞]]", { title: "壞", opens: true, why: "無法載入" }],
    ["failed", "![[錯]]", { title: "錯", opens: true, why: "無法載入" }],
    ["frontmatter alone", "![[空]]", { title: "空", opens: true, why: "這篇筆記沒有內容" }],
  ])("%s", async (_, line, expected) => {
    const notes = fakeNotes({
      "遠.md": { _tag: "NotDownloaded" },
      "壞.md": { _tag: "NotText" },
      "錯.md": { _tag: "Failed" },
      "空.md": "---\na: b\n---\n\n",
    });
    const view = mount(line, { notes: notes.source });
    await expect.poll(() => noteOn(view, 0)).toEqual(expected);
  });

  test("one that comes to be, or can be read again, is drawn at once; one gone says so", async () => {
    const notes = fakeNotes({ "遠.md": { _tag: "NotDownloaded" } });
    const view = mount("![[遠]]\n![[新]]", { notes: notes.source });
    await expect.poll(() => noteOn(view, 0)?.why).toBeDefined();
    notes.write("遠.md", "到了");
    expect(noteOn(view, 0)?.lines).toEqual(["到了"]);
    notes.write("新.md", "新的");
    await drawn(view, 1);
    expect(noteOn(view, 1)?.lines).toEqual(["新的"]);
    notes.unlist("新.md");
    expect(noteOn(view, 1)).toEqual({ title: "新", opens: false, why: "找不到「新」" });
  });

  test("while the vault is not listed yet, its name shows, and nothing is said to be missing", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    notes.unlist();
    const view = mount(NOTE, { notes: notes.source });
    expect(noteOn(view, 1)).toEqual({ title: "故事", opens: false });
  });
});

describe("a part of a note", () => {
  const TRIP = "前言\n\n# 行李\n\n一個背包\n\n## 衣服\n\n三天份 ^c\n\n# 交通\n\n火車";

  test("is drawn alone, its title saying which", async () => {
    const notes = fakeNotes({ "旅行.md": TRIP });
    const view = mount("![[旅行#行李]]\n![[旅行#行李#衣服]]\n![[旅行#^c]]", {
      notes: notes.source,
    });
    await drawn(view, 2);
    const parts = snapshotOf(view).lines.map(({ note }) => [note?.title, note?.lines?.length]);
    expect(parts).toEqual([
      ["旅行 › 行李", 7],
      ["旅行 › 行李 › 衣服", 3],
      ["旅行 › ^c", 1],
    ]);
    const part = embedOn(view, 0).querySelector(".kushi-note-embed-part") ?? panic("no part");
    expect(getComputedStyle(part).color).toBe("rgb(146, 144, 141)");
  });

  test("follows the note, and says so once its heading is gone, or never was there", async () => {
    const notes = fakeNotes({ "旅行.md": TRIP });
    const view = mount("![[旅行#交通]]", { notes: notes.source });
    await drawn(view, 0);
    expect(noteOn(view, 0)?.lines).toEqual(["# 交通", "", "火車"]);
    const kept = innerLine(view, 0, 2);
    notes.write("旅行.md", TRIP.replace("前言", "前言\n多一行"));
    notes.write("旅行.md", TRIP.replace("前言", "前言\n多一行").replace("火車", "火車\n公車"));
    expect(noteOn(view, 0)?.lines).toEqual(["# 交通", "", "火車", "公車"]);
    expect(innerLine(view, 0, 2)).toBe(kept);
    notes.write("旅行.md", TRIP.replace("交通", "車票"));
    expect(noteOn(view, 0)).toEqual({
      title: "旅行 › 交通",
      opens: true,
      why: "「旅行」裡找不到「交通」",
    });
    notes.write("旅行.md", TRIP);
    expect(noteOn(view, 0)?.lines).toEqual(["# 交通", "", "火車"]);
  });
});

describe("the caret at an embedded note", () => {
  test("on its line, the source shows in place of the name, and nothing moves", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    await placeCaret(view, 0, 0);
    const name = embedOn(view, 1).querySelector(".kushi-note-embed-name") ?? panic("no name");
    const height = embedOn(view, 1).offsetHeight;
    expect(getComputedStyle(name).visibility).toBe("visible");
    expect(getComputedStyle(lineAt(view, 1)).opacity).toBe("0");
    await placeCaret(view, 1, 3);
    expect(getComputedStyle(name).visibility).toBe("hidden");
    expect(getComputedStyle(lineAt(view, 1)).opacity).toBe("1");
    expect(embedOn(view, 1).offsetHeight).toBe(height);
    expect(noteOn(view, 1)?.lines).toHaveLength(5);
  });

  test("arrow keys go from the line above to its line to the line below, and back", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    await placeCaret(view, 0, 1);
    const lines: number[] = [];
    for (const key of ["ArrowDown", "ArrowDown", "ArrowUp", "ArrowUp"]) {
      await userEvent.keyboard(`{${key}}`);
      await view.settled();
      lines.push(caretOf(view).line);
    }
    expect(lines).toEqual([1, 2, 1, 0]);
    await placeCaret(view, 1, 7);
    await userEvent.keyboard("{ArrowRight}");
    await view.settled();
    expect(caretOf(view)).toEqual({ line: 2, column: 0 });
    await userEvent.keyboard("{ArrowLeft}");
    await view.settled();
    expect(caretOf(view)).toEqual({ line: 1, column: 7 });
  });

  test("at the end or the start of a note, ↓ and ↑ stay on its line", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    const view = mount("![[故事]]", { notes: notes.source });
    await drawn(view, 0);
    await placeCaret(view, 0, 3);
    for (const key of ["ArrowDown", "ArrowUp"]) {
      await userEvent.keyboard(`{${key}}`);
      await view.settled();
      expect(caretOf(view).line).toBe(0);
    }
  });

  test("a click on its title or its text puts it on the line", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    await placeCaret(view, 0, 0);
    await userEvent.click(innerLine(view, 1, 2));
    await view.settled();
    expect(caretOf(view)).toEqual({ line: 1, column: 7 });
    await placeCaret(view, 0, 0);
    await userEvent.click(embedOn(view, 1), { position: { x: 60, y: 20 } });
    await view.settled();
    expect(caretOf(view).line).toBe(1);
    expect(document.activeElement).toBe(view.element);
  });

  test("typing on its line changes which note is shown", async () => {
    const notes = fakeNotes({ "故事.md": STORY, "故事2.md": "第二篇" });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    await placeCaret(view, 1, 5);
    await userEvent.keyboard("2");
    await view.settled();
    expect(lineText(view.state().note, 1)).toBe("![[故事2]]");
    await expect.poll(() => noteOn(view, 1)?.lines).toEqual(["第二篇"]);
    await userEvent.keyboard("{End} x");
    await view.settled();
    expect(noteOn(view, 1)).toBeUndefined();
  });

  test("until the note it changed to is read, only the title shows, not the note before", async () => {
    const notes = fakeNotes({ "故事.md": STORY, "故事2.md": "第二篇" }, { holds: true });
    const view = mount(NOTE, { notes: notes.source });
    await expect.poll(() => notes.wanted()).toEqual(["故事.md"]);
    notes.arrive("故事.md");
    await placeCaret(view, 1, 5);
    await userEvent.keyboard("2");
    await view.settled();
    expect(noteOn(view, 1)).toEqual({ title: "故事2", opens: true });
    notes.arrive("故事2.md");
    expect(noteOn(view, 1)?.lines).toEqual(["第二篇"]);
  });

  test("one changed to a name not found leaves the note wanted for another that embeds it", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    const view = mount(`${NOTE}\n![[故事]]`, { notes: notes.source });
    await drawn(view, 1);
    await drawn(view, 3);
    await placeCaret(view, 1, 5);
    for (const key of ["x", "{Backspace}", "x"]) {
      await userEvent.keyboard(key);
      await view.settled();
    }
    expect(noteOn(view, 1)?.title).toBe("故事x");
    expect(notes.wanted()).toEqual(["故事.md"]);
  });

  test("one not found says so only once the vault is listed", async () => {
    const notes = fakeNotes({});
    notes.lastKnown(true);
    const view = mount(NOTE, { notes: notes.source });
    expect(noteOn(view, 1)).toEqual({ title: "故事", opens: false });
    notes.lastKnown(false);
    await expect.poll(() => noteOn(view, 1)?.why).toBe("找不到「故事」");
  });

  test("Enter after it, and Backspace before it, edit the lines around it", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    await placeCaret(view, 1, 7);
    await userEvent.keyboard("{Enter}新");
    await view.settled();
    expect(view.text()).toBe("前面\n![[故事]]\n新\n後面");
    await placeCaret(view, 1, 0);
    await userEvent.keyboard("{Enter}");
    await view.settled();
    expect(noteOn(view, 2)?.lines).toHaveLength(5);
    await userEvent.keyboard("{Backspace}");
    await view.settled();
    expect(noteOn(view, 1)?.lines).toHaveLength(5);
  });

  test("copied and cut, it is its line alone", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    await withClipboard(async () => {
      view.select({ anchor: { line: 0, column: 1 }, focus: { line: 2, column: 1 } });
      await view.settled();
      await userEvent.cut();
      await view.settled();
      expect(view.text()).toBe("前面");
      await userEvent.paste();
      await view.settled();
    });
    expect(view.text()).toBe(NOTE);
    await drawn(view, 1);
  });
});

describe("opening what is embedded", () => {
  test("its button opens it here, or beside with the command key and Shift", async () => {
    const notes = fakeNotes({ "a/故事.md": STORY });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    await placeCaret(view, 0, 1);
    const open = embedOn(view, 1).querySelector("button") ?? panic("no button");
    expect(open.ariaLabel).toBe("開啟「故事」");
    await userEvent.click(open);
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}");
    await userEvent.click(open);
    await userEvent.keyboard("{/Shift}{/ControlOrMeta}");
    expect(notes.opened).toEqual([
      { path: "a/故事.md", beside: false },
      { path: "a/故事.md", beside: true },
    ]);
    expect(caretOf(view)).toEqual({ line: 0, column: 1 });
  });

  test("a link in it opens from where that note is, and its title is one from here", async () => {
    const onOpenLink = vi.fn<(target: string, beside: boolean) => void>();
    const notes = fakeNotes({ "a/故事.md": "看 [[別篇]]" });
    const view = mount(NOTE, { notes: notes.source, onOpenLink });
    await drawn(view, 1);
    await placeCaret(view, 0, 1);
    await userEvent.keyboard("{ControlOrMeta>}");
    await userEvent.click(innerLine(view, 1, 0).querySelector(".kushi-link") ?? panic("no link"));
    await userEvent.click(embedOn(view, 1), { position: { x: 60, y: 20 } });
    await userEvent.keyboard("{/ControlOrMeta}");
    expect(notes.followed).toEqual([{ from: "a/故事.md", target: "別篇", beside: false }]);
    expect(onOpenLink).toHaveBeenCalledExactlyOnceWith("故事", false);
    expect(caretOf(view)).toEqual({ line: 0, column: 1 });
  });
});

describe("a change to what is embedded", () => {
  test("is drawn where it changed: the rest keeps its elements, and the caret and undo stay", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    await placeCaret(view, 2, 1);
    await userEvent.keyboard("改");
    await view.settled();
    const first = innerLine(view, 1, 2);
    notes.write("故事.md", STORY.replace("第二段", "第二段\n加了"));
    expect(noteOn(view, 1)?.lines?.slice(-2)).toEqual(["第二段", "加了"]);
    expect(innerLine(view, 1, 2)).toBe(first);
    expect(caretOf(view)).toEqual({ line: 2, column: 2 });
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await view.settled();
    expect(view.text()).toBe(NOTE);
  });

  test("typing elsewhere in the note leaves what is drawn of it as it is", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    await placeCaret(view, 0, 1);
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => changes.push(...records));
    observer.observe(embedOn(view, 1), {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    await userEvent.keyboard("字{Enter}字");
    await view.settled();
    changes.push(...observer.takeRecords());
    observer.disconnect();
    expect(changes).toEqual([]);
  });

  test("above what is read, it does not move that; nor does its text coming", async () => {
    const after = Array.from({ length: 80 }, (_, line) => `第 ${line} 行`).join("\n");
    const notes = fakeNotes({ "故事.md": STORY }, { holds: true });
    const view = mount(`![[故事]]\n${after}`, {
      notes: notes.source,
      typingArea: {
        now: () => ({ top: 0, bottom: window.innerHeight }),
        followsPress: () => false,
        onChange: () => () => {},
      },
    });
    await expect.poll(() => notes.wanted()).toEqual(["故事.md"]);
    // The caret was brought into sight as the editor got the focus.
    await nextFrames();
    const top = () => lineAt(view, 10).getBoundingClientRect().top;
    lineAt(view, 10).scrollIntoView();
    await expect.poll(top).toBeCloseTo(0, 0);
    const before = top();
    notes.arrive("故事.md");
    expect(noteOn(view, 0)?.lines).toBeDefined();
    expect(top()).toBeCloseTo(before, 0);
    await nextFrames();
    expect(top()).toBeCloseTo(before, 0);
    notes.write("故事.md", `${STORY}\n${STORY}`);
    await nextFrames();
    expect(top()).toBeCloseTo(before, 0);
    // Part of it in sight: what is read of it stays.
    innerLine(view, 0, 5).scrollIntoView();
    const inner = () => innerLine(view, 0, 7).getBoundingClientRect().top;
    const read = inner();
    notes.write("故事.md", `${STORY}改\n${STORY}`);
    await nextFrames();
    expect(inner()).toBeCloseTo(read, 0);
  });

  test("a note is wanted only near what is seen", async () => {
    const lines = Array.from({ length: 300 }, () => "字\n").join("\n");
    const notes = fakeNotes({ "近.md": "近", "遠.md": "遠" });
    const view = mount(`![[近]]\n${lines}\n![[遠]]`, { notes: notes.source });
    await drawn(view, 0);
    expect(notes.wanted()).toEqual(["近.md"]);
    const last = view.state().note.lines.length - 1;
    lineAt(view, last).scrollIntoView();
    await drawn(view, last);
    await expect.poll(() => notes.wanted()).toEqual(["遠.md"]);
  });

  test("waits while something is composed", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    const view = mount(NOTE, { notes: notes.source });
    await drawn(view, 1);
    await placeCaret(view, 2, 2);
    view.element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    notes.write("故事.md", "新的");
    notes.write("別篇.md", "別的");
    expect(noteOn(view, 1)?.lines).toHaveLength(5);
    view.element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
    await view.settled();
    await expect.poll(() => noteOn(view, 1)?.lines).toEqual(["新的"]);
  });
});

describe("folding what is embedded", () => {
  const LINES = "# 一\n前面\n![[故事]]\n後面";
  const mountFolding = (note = LINES) => {
    const notes = fakeNotes({ "故事.md": STORY });
    return withMargin(mount(note, { notes: notes.source, foldsSections: true }));
  };
  /** A page's margin beside the text, where the chevrons are. */
  const withMargin = (view: EditorView) => {
    const host = view.element.parentElement?.parentElement ?? panic("no host");
    host.style.paddingInline = "48px";
    return view;
  };
  const foldOn = (view: EditorView, line: number) => snapshotOf(view).lines[line]?.fold;
  const chevronOn = (view: EditorView, line: number): HTMLElement =>
    embedOn(view, line).querySelector<HTMLElement>(".kushi-note-embed-fold") ??
    panic(`no chevron on ${line}`);
  const contentOn = (view: EditorView, line: number): HTMLElement =>
    embedOn(view, line).querySelector<HTMLElement>(".kushi-note-embed-content") ??
    panic(`no content on ${line}`);

  test("its chevron leaves only the title, and shows it again; the caret, the text and undo stay", async () => {
    const view = mountFolding();
    await drawn(view, 2);
    await placeCaret(view, 1, 1);
    await userEvent.keyboard("改");
    await view.settled();
    const tall = embedOn(view, 2).offsetHeight;
    const chevron = chevronOn(view, 2);
    expect([chevron.ariaLabel, chevron.ariaExpanded]).toEqual(["故事", "true"]);
    await userEvent.click(chevron);
    await view.settled();
    expect(foldOn(view, 2)).toBe("folded");
    expect(chevron.ariaExpanded).toBe("false");
    expect(contentOn(view, 2).offsetHeight).toBe(0);
    expect(embedOn(view, 2).offsetHeight).toBeLessThan(tall / 2);
    expect(caretOf(view)).toEqual({ line: 1, column: 2 });
    expect(view.text()).toBe(LINES.replace("前面", "前改面"));
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await view.settled();
    expect(view.text()).toBe(LINES);
    expect(foldOn(view, 2)).toBe("folded");
    await userEvent.click(chevron);
    await view.settled();
    expect(foldOn(view, 2)).toBe("unfolded");
    expect(embedOn(view, 2).offsetHeight).toBe(tall);
  });

  test("pressing it does not put the focus in the text", async () => {
    const view = mountFolding();
    await drawn(view, 2);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await userEvent.click(chevronOn(view, 2));
    await view.settled();
    expect(foldOn(view, 2)).toBe("folded");
    expect(view.element.contains(document.activeElement)).toBe(false);
  });

  test("the command folds the one the caret is on; those for all of it leave it", async () => {
    const view = mountFolding();
    await drawn(view, 2);
    await placeCaret(view, 2, 0);
    view.folding()?.foldSection?.();
    await view.settled();
    expect([foldOn(view, 0), foldOn(view, 2)]).toEqual(["unfolded", "folded"]);
    view.folding()?.unfoldAll?.();
    await view.settled();
    expect(foldOn(view, 2)).toBe("folded");
    view.folding()?.foldSection?.();
    await view.settled();
    expect(foldOn(view, 2)).toBe("unfolded");
    view.folding()?.foldAll?.();
    view.folding()?.unfoldAll?.();
    await view.settled();
    expect(foldOn(view, 2)).toBe("unfolded");
  });

  test("where nothing else folds, only the command for the one at the caret is there", async () => {
    const view = mountFolding("前面\n![[故事]]\n![[這篇]]");
    await drawn(view, 1);
    await placeCaret(view, 0, 0);
    expect(view.folding()).toBeUndefined();
    await placeCaret(view, 2, 0);
    expect(view.folding()).toBeUndefined();
    await placeCaret(view, 1, 0);
    expect(Object.keys(view.folding() ?? {})).toEqual(["foldSection"]);
  });

  test("the browser finding something in it unfolds it", async () => {
    const view = mountFolding();
    await drawn(view, 2);
    await userEvent.click(chevronOn(view, 2));
    await view.settled();
    expect(contentOn(view, 2).getAttribute("hidden")).toBe("until-found");
    contentOn(view, 2).dispatchEvent(new Event("beforematch", { bubbles: true }));
    expect(foldOn(view, 2)).toBe("unfolded");
  });

  test("stays folded as its text changes, and as lines are put above it", async () => {
    const notes = fakeNotes({ "故事.md": STORY });
    const view = withMargin(mount(LINES, { notes: notes.source, foldsSections: true }));
    await drawn(view, 2);
    await userEvent.click(chevronOn(view, 2));
    notes.write("故事.md", "新的");
    await placeCaret(view, 1, 0);
    await userEvent.keyboard("{Enter}");
    await view.settled();
    expect(noteOn(view, 3)?.lines).toEqual(["新的"]);
    expect(foldOn(view, 3)).toBe("folded");
  });

  test("with a mouse the chevron is left of the text; with a finger it is last, as large as a finger needs", async () => {
    const view = mountFolding();
    await drawn(view, 2);
    const box = (element: Element) => element.getBoundingClientRect();
    expect(box(chevronOn(view, 2)).right).toBeLessThanOrEqual(box(lineAt(view, 1)).left);
    expect(box(chevronOn(view, 2)).left).toBeGreaterThanOrEqual(box(embedOn(view, 2)).left);
    document.documentElement.dataset["touch"] = "";
    const open = embedOn(view, 2).querySelector(".kushi-note-embed-open") ?? panic("no icon");
    const chevron = box(chevronOn(view, 2));
    expect([chevron.width, chevron.height]).toEqual([44, 44]);
    expect(chevron.left).toBeGreaterThanOrEqual(box(open).right);
    expect(getComputedStyle(chevronOn(view, 2)).opacity).toBe("1");
  });
});
