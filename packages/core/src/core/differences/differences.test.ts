import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { unreachable } from "../../lib/result/index.ts";
import { type Difference, differenceOf } from "./index.ts";

/** Each block on a line: as it was, `-` deleted, `+` added, and in a changed one `[-deleted-]` and `{+added+}`. */
const shown = ({ blocks }: Difference): string[] =>
  blocks.flatMap((block) => {
    switch (block.kind) {
      case "same":
        return block.lines.map((line) => `  ${line}`);
      case "changed":
        return [
          `~ ${block.pieces
            .map(({ kind, text }) =>
              kind === "same" ? text : kind === "deleted" ? `[-${text}-]` : `{+${text}+}`,
            )
            .join("")}`,
        ];
      case "added":
        return [`+ ${block.text}`];
      case "deleted":
        return [`- ${block.text}`];
      case "blank":
        return [`${block.count} blank ${block.change}`];
      default:
        return unreachable(block);
    }
  });

const LEMON = "陽台上那棵檸檬樹，是搬家時前一個房客留下來的。";

describe("what changed between two texts", () => {
  test("nothing, when they are alike", () => {
    expect(differenceOf("一\n\n二", "一\n\n二")).toEqual({
      blocks: [{ kind: "same", lines: ["一", "", "二"] }],
      added: 0,
      deleted: 0,
    });
  });

  test("deleted and added words show in their paragraph, the rest of it as it was", () => {
    const now = "陽台上那棵檸檬樹，是前一個房客留下來的，葉子掉得只剩七片。";

    const difference = differenceOf(LEMON, now);

    expect(shown(difference)).toEqual([
      "~ 陽台上那棵檸檬樹，是[-搬家時-]前一個房客留下來的{+，葉子掉得只剩七片+}。",
    ]);
    expect(difference).toMatchObject({ added: 9, deleted: 3 });
  });

  test("only the punctuation that changed is marked", () => {
    expect(
      shown(
        differenceOf("查了很多資料，每一篇說的都不一樣。", "查了很多資料：每一篇說的都不一樣。"),
      ),
    ).toEqual(["~ 查了很多資料[-，-]{+：+}每一篇說的都不一樣。"]);
  });

  test("a single character left between two changes goes with them, so the marks are not crumbs", () => {
    expect(
      shown(differenceOf("我去陽台看看它的葉子，然後煮咖啡", "我去陽台數一數的花朵，然後煮咖啡")),
    ).toEqual(["~ 我去陽台[-看看它的葉子-]{+數一數的花朵+}，然後煮咖啡"]);
  });

  test("words that changed next to each other show as one change, the space between them with them", () => {
    expect(
      shown(
        differenceOf(
          "The quick brown fox jumps over the dog",
          "The quick red cat jumps over the dog",
        ),
      ),
    ).toEqual(["~ The quick [-brown fox-]{+red cat+} jumps over the dog"]);
  });

  test("a whole paragraph deleted, and one added, show as they are", () => {
    const before = "第一段。\n\n那天我請了半天假，就坐在陽台上。\n\n最後一段。";
    const now = "第一段。\n\n最後一段。\n\nA new ending, in English.";
    const difference = differenceOf(before, now);
    expect(shown(difference)).toEqual([
      "  第一段。",
      "- 那天我請了半天假，就坐在陽台上。",
      "  ",
      "  最後一段。",
      "+ A new ending, in English.",
    ]);
    expect(difference).toMatchObject({ added: 21, deleted: 16 });
  });

  test("two paragraphs too different to compare show one deleted and one added", () => {
    expect(
      shown(differenceOf("後來我也要搬家了。", "貼一張紙在花盆旁邊，寫著澆水的方法。")),
    ).toEqual(["- 後來我也要搬家了。", "+ 貼一張紙在花盆旁邊，寫著澆水的方法。"]);
  });

  test("a paragraph put in between leaves those around it alike", () => {
    expect(
      shown(differenceOf(`開頭。\n\n${LEMON}`, `開頭。\n\n剛搬來時下了很多雨。\n\n${LEMON}`)),
    ).toEqual(["  開頭。", "+ 剛搬來時下了很多雨。", "  ", `  ${LEMON}`]);
  });

  test("frontmatter and a list go line by line", () => {
    expect(
      shown(
        differenceOf(
          "---\ntags: [家, 植物]\n---\n- 牛奶\n- 雞蛋\n",
          "---\ntags: [家, 植物, 散文]\n---\n- 牛奶\n- 麵包\n- 雞蛋\n",
        ),
      ),
    ).toEqual([
      "  ---",
      "~ tags: [家, 植物{+, 散文+}]",
      "  ---",
      "  - 牛奶",
      "+ - 麵包",
      "  - 雞蛋",
      "  ",
    ]);
  });

  test("everything in the first version is added, and everything in an emptied note deleted", () => {
    expect(differenceOf("", "一段\n\n兩段")).toMatchObject({ added: 4, deleted: 0 });
    expect(shown(differenceOf("", "一段\n\n兩段"))).toEqual(["+ 一段", "+ 兩段"]);
    expect(shown(differenceOf("一段", ""))).toEqual(["- 一段"]);
    expect(differenceOf("", "")).toEqual({ blocks: [], added: 0, deleted: 0 });
  });

  test("blank lines alone that came or went are told, as no character did", () => {
    const more = differenceOf("一\n二", "一\n\n\n二");
    expect(shown(more)).toEqual(["  一", "2 blank added", "  二"]);
    expect(more).toMatchObject({ added: 0, deleted: 0 });
    expect(shown(differenceOf("一\n\n二", "一\n二"))).toEqual(["  一", "1 blank deleted", "  二"]);
  });

  test("white space that changed in a line is marked, and counts as no character", () => {
    const difference = differenceOf("- 牛奶和雞蛋", "  - 牛奶和雞蛋");
    expect(shown(difference)).toEqual(["~ {+  +}- 牛奶和雞蛋"]);
    expect(difference).toMatchObject({ added: 0, deleted: 0 });
  });

  test("line endings of another program are no difference", () => {
    expect(shown(differenceOf("一\r\n二", "一\n二"))).toEqual(["  一", "  二"]);
  });
});

/** The text before (`deleted`) or after (`added`) the change, its blank lines left out. */
const side = ({ blocks }: Difference, kind: "added" | "deleted"): string[] =>
  blocks
    .flatMap((block): string[] => {
      if (block.kind === "same") return [...block.lines];
      if (block.kind === "changed") {
        const pieces = block.pieces.filter((piece) => piece.kind === "same" || piece.kind === kind);
        return [pieces.map(({ text }) => text).join("")];
      }
      return block.kind === kind ? [block.text] : [];
    })
    .filter((line) => line.trim() !== "");

const written = (text: string) => text.split("\n").filter((line) => line.trim() !== "");

describe("for any two texts", () => {
  const line = fc.oneof(
    fc.constantFrom("", "檸檬樹", "- 牛奶", "檸檬樹掉葉子", "a b c", "a c", "  "),
    fc.string({ unit: fc.constantFrom("檸", "檬", "的", "，", " ", "a", "b"), maxLength: 12 }),
  );
  const text = fc.array(line, { maxLength: 12 }).map((lines) => lines.join("\n"));

  test("both can be read off the difference, whole and in order", () => {
    fc.assert(
      fc.property(text, text, (before, now) => {
        const difference = differenceOf(before, now);
        expect(side(difference, "deleted")).toEqual(written(before));
        expect(side(difference, "added")).toEqual(written(now));
      }),
    );
  });
});

describe("a very long note", () => {
  /** Lines no two of which are alike. */
  const lines = (count: number, mark: string) =>
    Array.from(
      { length: count },
      (_, at) => `${mark}${at}：${"那天下午我們走到河邊".repeat(5)}${at * 7}`,
    );

  test("with a few changes far apart is compared as finely as a short one", () => {
    const before = lines(20_000, "第");
    const now = before.with(3, `${before[3]}，很遠。`).toSpliced(15_000, 1);
    const difference = differenceOf(before.join("\n"), now.join("\n"));
    expect(difference.blocks.map(({ kind }) => kind)).toEqual([
      "same",
      "changed",
      "same",
      "deleted",
      "same",
    ]);
  });

  test("with all of it changed is compared more roughly, still right, and in good time", () => {
    const before = lines(10_000, "第").join("\n");
    const now = lines(10_000, "之").join("\n");
    const difference = differenceOf(before, now);
    expect(side(difference, "deleted")).toEqual(written(before));
    expect(side(difference, "added")).toEqual(written(now));
  });

  test("in one line, too", () => {
    const before = lines(3000, "第").join("");
    const now = lines(3000, "之").join("");
    const difference = differenceOf(before, now);
    expect(side(difference, "deleted")).toEqual([before]);
    expect(side(difference, "added")).toEqual([now]);
  });
});
