import { describe, expect, test } from "vitest";
import {
  applyEditIntent,
  caret,
  createState,
  editKindOf,
  type EditorState,
  linkQueryAt,
  serializeNoteText,
} from "./index.ts";

/** The caret's place in the texts below: `‸`, since `|` and `[` belong to links. */
const CARET = "‸";

const stateOf = (marked: string): EditorState => {
  const before = marked.slice(0, marked.indexOf(CARET)).split("\n");
  return createState(
    marked.replace(CARET, ""),
    caret(before.length - 1, (before.at(-1) ?? "").length),
  );
};

const markedOf = (state: EditorState): string => {
  const lines = serializeNoteText(state.note).split("\n");
  const { line, column } = state.selection.focus;
  const text = lines[line] ?? "";
  lines[line] = text.slice(0, column) + CARET + text.slice(column);
  return lines.join("\n");
};

describe("where link suggestions open", () => {
  test.each([
    { marked: "[[‸", query: "" },
    { marked: "寫到[[想‸", query: "想" },
    { marked: "![[aa‸", query: "aa" },
    { marked: "[[a]] 之後 [[精妙‸", query: "精妙" },
    { marked: "[[舊‸|別名]]", query: "舊" },
    { marked: "上一行\n[[日記/想‸", query: "日記/想" },
  ])("right after [[ or ![[ and what follows: $marked", ({ marked, query }) => {
    expect(linkQueryAt(stateOf(marked))?.query).toBe(query);
    expect(linkQueryAt(stateOf(marked))?.embed).toBe(marked.startsWith("!"));
  });

  test.each(["沒有連結‸", "[[a]]‸", "[[a]] 之後‸", "[[a#標題‸", "[[a|別名‸", "[[a\n‸", "[‸"])(
    "nowhere else: %s",
    (marked) => {
      expect(linkQueryAt(stateOf(marked))).toBeUndefined();
    },
  );

  test("not between the two ] that close the link", () => {
    expect(linkQueryAt(stateOf("[[想法]‸]"))).toBeUndefined();
  });

  test.each([
    "```\nif [[ ‸a ]]\n```",
    "```[[‸\n```",
    "~~~\n[[想‸\n~~~",
    "看 `[[‸`",
    "看 `[[想‸ ]]` 後",
    "- `[[想‸`",
    "看 `[[` 後‸",
    "[[想 `a‸b`",
  ])("not in code: %j", (marked) => {
    expect(linkQueryAt(stateOf(marked))).toBeUndefined();
  });

  test.each([
    { marked: "`a` [[想‸", query: "想" },
    { marked: "[[想‸ `a`", query: "想" },
    { marked: "```\na\n```\n[[想‸", query: "想" },
    { marked: "```\n[[想‸", query: "想" },
    { marked: "---\n上層: [[想‸\n---", query: "想" },
  ])("beside code, after a code block, in one never closed, in frontmatter: $marked", (at) => {
    expect(linkQueryAt(stateOf(at.marked))?.query).toBe(at.query);
  });

  test("not with a selection, only a caret", () => {
    const state = createState("[[想法", {
      anchor: { line: 0, column: 2 },
      focus: caret(0, 4).focus,
    });
    expect(linkQueryAt(state)).toBeUndefined();
  });

  test("says where the name starts, right after [[", () => {
    expect(linkQueryAt(stateOf("寫到[[想‸"))?.start).toEqual({ line: 0, column: 4 });
  });
});

describe("picking a link suggestion", () => {
  const pick = (marked: string, text: string, title?: string) =>
    markedOf(
      applyEditIntent(stateOf(marked), {
        _tag: "CompleteLink",
        text,
        ...(title === undefined ? {} : { title }),
      }).state,
    );

  test("writes the link text in place of what was typed, closes the link, and puts the caret after ]]", () => {
    expect(pick("寫到[[想‸", "想法")).toBe("寫到[[想法]]‸");
    expect(pick("[[‸", "散步")).toBe("[[散步]]‸");
  });

  test("an embed keeps its !", () => {
    expect(pick("![[aa‸", "aaa.jpeg")).toBe("![[aaa.jpeg]]‸");
  });

  test("text after the caret stays after the link", () => {
    expect(pick("[[想‸ 之後", "想法")).toBe("[[想法]]‸ 之後");
  });

  test("in a link already closed, only the name is replaced: no second ]], the alias kept", () => {
    expect(pick("[[舊‸]]", "新")).toBe("[[新]]‸");
    expect(pick("[[舊‸名|別名]] 後", "新")).toBe("[[新|別名]]‸ 後");
    expect(pick("[[舊‸#標題]]", "新")).toBe("[[新#標題]]‸");
  });

  test("a note called by its title is linked with the title as the text", () => {
    expect(pick("看[[十‸ 吧", "專案/content", "十月號：投稿")).toBe(
      "看[[專案/content|十月號：投稿]]‸ 吧",
    );
    expect(pick("[[舊‸]]", "content", "投稿")).toBe("[[content|投稿]]‸");
  });

  test.each([
    ["an embed", "![[十‸", "投稿", "![[content]]‸"],
    ["a link that has a text", "[[舊‸|別名]]", "投稿", "[[content|別名]]‸"],
    ["a link to a heading", "[[舊‸#段落]]", "投稿", "[[content#段落]]‸"],
    ["a title with [", "[[十‸", "投稿 [1", "[[content]]‸"],
    ["a title with ]", "[[十‸", "投稿 1]", "[[content]]‸"],
    ["a title with |", "[[十‸", "a|b", "[[content]]‸"],
  ])("%s is written without it", (_, marked, title, expected) => {
    expect(pick(marked, "content", title)).toBe(expected);
  });

  test("in code nothing changes", () => {
    const state = stateOf("看 `[[想‸`");
    expect(applyEditIntent(state, { _tag: "CompleteLink", text: "想法" }).state).toEqual(state);
  });

  test("away from [[ nothing changes", () => {
    const state = stateOf("沒有連結‸");
    expect(applyEditIntent(state, { _tag: "CompleteLink", text: "想法" }).state).toEqual(state);
  });

  test("is an undo step of its own, never joined with the typing before it", () => {
    expect(editKindOf({ _tag: "CompleteLink", text: "想法" })).toBe("alone");
  });
});
