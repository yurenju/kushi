import { describe, expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import { notePath } from "../vault/vault-contract.ts";
import {
  keptPlace,
  movedPlaces,
  type NotePlace,
  type NotePlaces,
  parseNotePlaces,
  placeIn,
  type PlaceNow,
  placeOf,
  PLACES_LIMIT,
  withPlace,
} from "./index.ts";

const A = notePath("甲.md");
const B = notePath("乙.md");
const C = notePath("丙.md");

const LINES = ["# 河堤", "", "傍晚沿著河堤走。", "第二座橋。", "", "回家。"];

const at = (line: number, column: number, more: Partial<PlaceNow> = {}): PlaceNow => ({
  caret: { line, column },
  scrolled: 0,
  ...more,
});

const kept = (place: PlaceNow, lines = LINES): NotePlace =>
  keptPlace(place, lines) ?? panic("nothing kept");

const caretIn = (place: PlaceNow, now: readonly string[]) => placeIn(kept(place), now).caret;

describe("a place in the text as it is now", () => {
  test("is where it was in the text it was kept of", () => {
    const place = at(3, 2, { scrolled: 240, top: { position: { line: 2, column: 4 }, below: -7 } });
    expect(placeIn(kept(place), LINES)).toEqual(place);
  });

  test("goes with its line, for lines added and taken away above", () => {
    expect(caretIn(at(3, 2), ["新的", "兩行", ...LINES])).toEqual({ line: 5, column: 2 });
    expect(caretIn(at(3, 2), LINES.slice(2))).toEqual({ line: 1, column: 2 });
    const place = at(0, 1, { top: { position: { line: 3, column: 0 }, below: 9 } });
    expect(placeIn(kept(place), ["新的", ...LINES]).top).toEqual({
      position: { line: 4, column: 0 },
      below: 9,
    });
  });

  test("goes to the nearest of several lines that say the same", () => {
    const place = at(2, 1);
    const now = ["傍晚沿著河堤走。", "一", "二", "三", "傍晚沿著河堤走。"];
    expect(caretIn(place, now)).toEqual({ line: 0, column: 1 });
  });

  test("stays at the line where it was when that says another thing, no further than its end", () => {
    const now = LINES.with(2, "晚上");
    expect(caretIn(at(2, 7), now)).toEqual({ line: 2, column: 2 });
  });

  test("a blank line is not looked for elsewhere", () => {
    expect(caretIn(at(4, 0), ["一", "", "二", "三", "四", ""])).toEqual({ line: 4, column: 0 });
  });

  test("is at the last line of a text shorter now, and at the start of an empty one", () => {
    expect(caretIn(at(5, 3), ["一", "二三四五"])).toEqual({ line: 1, column: 3 });
    expect(caretIn(at(5, 3), [""])).toEqual({ line: 0, column: 0 });
  });

  test("is never inside a character of two units", () => {
    expect(caretIn(at(2, 1), ["", "", "😀"])).toEqual({ line: 2, column: 0 });
    expect(caretIn(at(2, 2), ["", "", "😀"])).toEqual({ line: 2, column: 2 });
  });
});

test("the start of a note is no place to keep", () => {
  expect(keptPlace(at(0, 0), LINES)).toBeUndefined();
  expect(keptPlace(at(0, 0, { scrolled: 30 }), LINES)).toBeDefined();
});

test("what a line says is not in what is kept", () => {
  expect(JSON.stringify(kept(at(2, 3)))).not.toContain("河堤");
});

describe("the places of a vault's notes", () => {
  const place = kept(at(2, 3));
  const other = kept(at(3, 1));

  test("one left again is first, and has its new place", () => {
    const places = withPlace(withPlace(withPlace([], A, place), B, place), A, other);
    expect(places).toEqual([
      [A, other],
      [B, place],
    ]);
    expect(placeOf(places, A)).toBe(other);
  });

  test("past the limit the one left longest ago goes", () => {
    let places: NotePlaces = [];
    for (let index = 0; index <= PLACES_LIMIT; index++) {
      places = withPlace(places, notePath(`${index}.md`), place);
    }
    expect(places).toHaveLength(PLACES_LIMIT);
    expect(placeOf(places, notePath("0.md"))).toBeUndefined();
    expect(placeOf(places, notePath("1.md"))).toBe(place);
  });

  test("one forgotten is gone", () => {
    expect(withPlace(withPlace([], A, place), A, undefined)).toEqual([]);
  });

  test("one moved keeps its place, two that trade names too, and what was there before has none", () => {
    const places: NotePlaces = [
      [A, place],
      [B, other],
    ];
    expect(movedPlaces(places, new Map([[A, C]]))).toEqual([
      [C, place],
      [B, other],
    ]);
    expect(
      movedPlaces(
        places,
        new Map([
          [A, B],
          [B, A],
        ]),
      ),
    ).toEqual([
      [B, place],
      [A, other],
    ]);
    expect(movedPlaces(places, new Map([[A, B]]))).toEqual([[B, place]]);
    expect(movedPlaces(places, new Map([[C, notePath("丁.md")]]))).toBe(places);
  });

  test("they are read as they were written", () => {
    const top = kept(
      at(2, 3, { scrolled: 12.4, top: { position: { line: 2, column: 1 }, below: -3.6 } }),
    );
    const places: NotePlaces = [
      [A, top],
      [B, other],
    ];
    expect(parseNotePlaces(JSON.parse(JSON.stringify(places)))).toEqual(places);
  });

  test.each([
    ["nothing", undefined],
    ["no list", { [A]: place }],
    ["no path", [["../甲.md", place]]],
    ["no place", [[A, { caret: { line: -1, column: 0, said: "" }, scrolled: 0 }]]],
    ["another version's", [[A, { at: 5 }], 7, [A]]],
  ])("%s is no place", (_, stored) => {
    expect(parseNotePlaces(stored)).toEqual([]);
  });
});
