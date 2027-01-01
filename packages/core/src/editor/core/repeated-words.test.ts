import { describe, expect, test } from "vitest";
import { lineText } from "./note-text.ts";
import {
  findRepeatedWords,
  marksOf,
  nearestPlace,
  placesOfText,
  type RepeatedWord,
  selectedForPlaces,
} from "./repeated-words.ts";
import { parseNote } from "./task-lines.ts";

const all = { within: "all", atLeast: 2 } as const;
const near = { within: "near", atLeast: 2 } as const;

const find = (text: string, options: Parameters<typeof findRepeatedWords>[1] = all) =>
  findRepeatedWords(parseNote(text), options);
const words = (found: readonly RepeatedWord[]) => found.map(({ word }) => word);
/** What the note has where each place is. */
const written = (text: string, { places }: RepeatedWord) =>
  places.map(({ line, from, to }) => lineText(parseNote(text), line).slice(from, to));
/** `count` characters no word comes back in. */
const filler = (count: number) => "，".repeat(count);

describe("which words", () => {
  test("those of two characters or more that come back", () => {
    const [word, ...others] = find("今天的天氣很好。\n我喜歡天氣。");
    expect(word).toMatchObject({
      word: "天氣",
      places: [
        { line: 0, from: 3, to: 5 },
        { line: 1, from: 3, to: 5 },
      ],
    });
    expect(others).toEqual([]);
  });

  test("none of one character, however often", () => {
    expect(find("貓，狗，貓，鳥，貓")).toEqual([]);
  });

  test("words that always come together are one", () => {
    expect(words(find("熊野古道很長。我走過熊野古道。"))).toEqual(["熊野古道"]);
  });

  test("a short one that comes on its own too is listed beside the long one", () => {
    const found = find("熊野古道很長。我走過熊野古道。熊野，下雨。");
    expect(words(found).toSorted()).toEqual(["熊野", "熊野古道"].toSorted());
  });

  test("a sentence that comes back is one, however long", () => {
    const sentence = "朋友昨天突然提起以前一起去爬山看見彩虹";
    expect(words(find(`${sentence}。${sentence}。`))).toEqual([sentence]);
  });

  test("none begins or ends with a particle", () => {
    expect(words(find("老師的學生。老師的朋友。"))).toEqual(["老師"]);
    expect(words(find("我在學校。你在學校。"))).toEqual(["學校"]);
  });

  test("punctuation and line ends are in none", () => {
    expect(words(find("天氣，學校。\n天氣，學校。\n天氣\n學校")).toSorted()).toEqual(
      ["天氣", "學校"].toSorted(),
    );
  });

  test("English goes by the word, in capitals or not, as first written", () => {
    expect(words(find("Kushi is here. kushi, KUSHI"))).toEqual(["Kushi"]);
    expect(find("note, notes, noted")).toEqual([]);
  });

  test("atLeast says how often", () => {
    const text = "天氣。學校。天氣。學校。天氣。";
    expect(words(find(text, { ...all, atLeast: 3 }))).toEqual(["天氣"]);
    expect(find(text, { ...all, atLeast: 4 })).toEqual([]);
  });

  test("the most marked come first", () => {
    expect(words(find("學校。天氣。學校。天氣。天氣。"))).toEqual(["天氣", "學校"]);
  });
});

describe("what is read", () => {
  test("properties, addresses and marks do not count", () => {
    expect(find("---\ntitle: weather\n---\nweather")).toEqual([]);
    expect(find("[這裡](https://weather.example) weather")).toEqual([]);
    expect(find("```weather\nconst a\n```\nweather")).toEqual([]);
  });

  test("a word is found through the marks in it", () => {
    const text = "天氣。**天**氣。[天氣](a.md)";
    const [word] = find(text);
    expect(word && written(text, word)).toEqual(["天氣", "天**氣", "天氣"]);
  });

  test("the cells of a table count, each on its own", () => {
    const text = "| 天氣 | 學校 |\n| --- | --- |\n| 天氣 | 貓 |";
    const [word, ...others] = find(text);
    expect(word && written(text, word)).toEqual(["天氣", "天氣"]);
    expect(others).toEqual([]);
  });
});

describe("100 字內重複", () => {
  test("marks those within 100 characters of one another, and counts all", () => {
    const [word] = find(`天氣${filler(98)}天氣${filler(99)}天氣`, near);
    expect(word?.places).toHaveLength(3);
    expect(word?.marked).toEqual(word?.places.slice(0, 2));
  });

  test("leaves out a word only ever far apart, which 全文重複 has", () => {
    const text = `天氣${filler(99)}天氣`;
    expect(find(text, near)).toEqual([]);
    expect(words(find(text, all))).toEqual(["天氣"]);
  });

  test("atLeast is of the whole note", () => {
    const text = `天氣，天氣${filler(200)}天氣`;
    expect(find(text, { ...near, atLeast: 3 })[0]?.marked).toHaveLength(2);
    expect(find(text, { ...near, atLeast: 4 })).toEqual([]);
  });

  test("goes across lines", () => {
    expect(words(find("天氣\n\n天氣", near))).toEqual(["天氣"]);
  });
});

describe("colours", () => {
  test("words near one another differ, as far as there are colours", () => {
    const six = ["天氣", "學校", "朋友", "電腦", "音樂", "咖啡"].join("，");
    const found = find(`${six}。${six}`);
    expect(found).toHaveLength(6);
    expect(new Set(found.map(({ colour }) => colour)).size).toBe(6);
  });

  test("a word keeps the one it had", () => {
    const before = find("天氣，學校。天氣，學校");
    const after = findRepeatedWords(
      parseNote("咖啡，咖啡，咖啡。天氣，學校。天氣，學校"),
      all,
      before,
    );
    for (const { key, colour } of before) {
      expect(after.find((word) => word.key === key)?.colour).toBe(colour);
    }
  });
});

describe("selected text", () => {
  const select = (text: string, line: number, from: number, to: number) =>
    selectedForPlaces(parseNote(text), {
      anchor: { line, column: to },
      focus: { line, column: from },
    });

  test("is found inside longer words too", () => {
    const text = "雨。雨衣\n大雨";
    expect(placesOfText(parseNote(text), select(text, 0, 0, 1) ?? "")).toMatchObject([
      { line: 0, from: 0, to: 1 },
      { line: 0, from: 2, to: 3 },
      { line: 1, from: 1, to: 2 },
    ]);
  });

  test("is as it is read", () => {
    expect(select("**天**氣", 0, 2, 6)).toBe("天氣");
  });

  test("is found in capitals or not, and not in addresses", () => {
    const note = parseNote("Kushi [kushi](https://kushi.test)");
    expect(placesOfText(note, "kushi")).toHaveLength(2);
  });

  test("is not looked for when it is blank, starts or ends in a space, is long or has lines", () => {
    expect(select("a  b", 0, 1, 3)).toBeUndefined();
    expect(select("天氣 好", 0, 0, 3)).toBeUndefined();
    expect(select("天".repeat(21), 0, 0, 20)).toBe("天".repeat(20));
    expect(select("天".repeat(21), 0, 0, 21)).toBeUndefined();
    expect(
      selectedForPlaces(parseNote("天\n氣"), {
        anchor: { line: 0, column: 0 },
        focus: { line: 1, column: 1 },
      }),
    ).toBeUndefined();
  });
});

test("nearestPlace is the one at a place, or nearest to where it was", () => {
  const places = placesOfText(parseNote("天氣，，天氣\n天氣"), "天氣");
  expect(places.map((place) => nearestPlace(places, place.at))).toEqual([0, 1, 2]);
  expect(nearestPlace(places, 5)).toBe(1);
  expect(nearestPlace([], 5)).toBe(0);
});

describe("marksOf", () => {
  const marks = (text: string) =>
    marksOf(find(text)).map(({ word, place }) => `${word.word} ${place.from}`);

  test("has the long word where a short one is in it", () => {
    expect(marks("熊野古道很長。我走過熊野古道。熊野，下雨。熊野").toSorted()).toEqual(
      ["熊野古道 0", "熊野古道 10", "熊野 15", "熊野 21"].toSorted(),
    );
  });
});
