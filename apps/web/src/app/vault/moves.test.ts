import { describe, expect, test } from "vitest";
import { parseNotePath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { createMoves, isBeingMoved } from "./moves.ts";

const at = (raw: string) => {
  const path = parseNotePath(raw);
  return path._tag === "Ok" ? path.value : panic(`"${raw}" is not a path`);
};

describe("where what was at a path may be now", () => {
  test("is nowhere else when nothing there was moved", () => {
    const moves = createMoves();
    moves.add([[at("專案"), at("計畫")]]);
    expect(moves.placesOf(at("專案二/總覽.md"))).toEqual([]);
  });

  test("follows it through every move, of itself and of folders above it", () => {
    const moves = createMoves();
    moves.add([[at("a/x.md"), at("a/y.md")]]);
    moves.add([[at("a"), at("b")]]);
    moves.add([[at("b"), at("c/b")]]);
    // First what may have been put at a/x.md once the first was renamed: the vault says whether it was.
    expect(moves.placesOf(at("a/x.md"))).toEqual(["c/b/x.md", "c/b/y.md"]);
  });

  test("is first where the last thing there went, when the path was taken again", () => {
    const moves = createMoves();
    moves.add([[at("a.md"), at("舊.md")]]);
    moves.add([[at("a.md"), at("新.md")]]);
    expect(moves.placesOf(at("a.md"))).toEqual(["新.md", "舊.md"]);
  });
});

describe("the moves under way", () => {
  test("are told of as they begin and end", () => {
    const moves = createMoves();
    let told = 0;
    moves.subscribe(() => (told += 1));
    const over = moves.begin(at("a"), at("b"));
    expect(moves.underWay()).toEqual([{ from: "a", to: "b" }]);
    over();
    expect(moves.underWay()).toEqual([]);
    expect(told).toBe(2);
  });

  test("hold what moves, what is in it, and the folders it is in", () => {
    const moves = [{ from: at("a/b"), to: at("a/c") }];
    expect(["a", "a/b", "a/b/x.md"].map((path) => isBeingMoved(moves, at(path)))).toEqual([
      true,
      true,
      true,
    ]);
    expect(["a/bc", "a/x.md"].map((path) => isBeingMoved(moves, at(path)))).toEqual([false, false]);
  });
});

describe("a new note still to be named", () => {
  test("is so wherever it is moved, until it gets another name", () => {
    const moves = createMoves();
    moves.toBeNamed(at("a/未命名.md"));
    moves.add([[at("a/未命名.md"), at("b/未命名.md")]]);
    moves.add([[at("b"), at("c")]]);
    expect(moves.isToBeNamed(at("c/未命名.md"))).toBe(true);
    moves.add([[at("c/未命名.md"), at("c/想法.md")]]);
    expect(moves.isToBeNamed(at("c/想法.md"))).toBe(false);
  });

  test("is not what has its path once a listing did not have it", () => {
    const moves = createMoves();
    moves.toBeNamed(at("未命名.md"));
    // One begun before it was made.
    moves.listed(() => false);
    expect(moves.isToBeNamed(at("未命名.md"))).toBe(true);
    moves.listed(() => true);
    moves.listed(() => false);
    moves.listed(() => true);
    expect(moves.isToBeNamed(at("未命名.md"))).toBe(false);
  });

  test("is not what gets that name later", () => {
    const moves = createMoves();
    moves.toBeNamed(at("未命名.md"));
    moves.add([[at("未命名.md"), at("想法.md")]]);
    moves.add([[at("想法.md"), at("未命名.md")]]);
    expect(moves.isToBeNamed(at("未命名.md"))).toBe(false);
  });
});
