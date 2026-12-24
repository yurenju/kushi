import { expect, test } from "vitest";
import { blocksOf, type Canvas, type Card, type Group } from "./index.ts";

const card = (id: string, x: number, y: number, color?: string): Card => ({
  id,
  kind: "text",
  text: id,
  rect: { x, y, width: 100, height: 100 },
  color,
});
const group = (id: string, x: number, width: number, color?: string): Group => ({
  id,
  kind: "group",
  label: id,
  background: undefined,
  rect: { x, y: 0, width, height: 400 },
  color,
});

test("a block has its card's colour, else that of the group its middle is in, the one on top", () => {
  const canvas: Canvas = {
    nodes: [
      group("wide", 0, 1000, "4"),
      group("within", 0, 200, "#112233"),
      group("plain", 2000, 500),
      card("in both", 50, 50),
      card("own", 50, 200, "1"),
      card("in one", 500, 50),
      card("mostly out", 960, 50),
      card("in a plain group", 2100, 50),
    ],
    edges: [],
  };
  expect(blocksOf(canvas).map(({ id, color }) => [id, color])).toEqual([
    ["in both", "#112233"],
    ["own", "1"],
    ["in one", "4"],
    ["mostly out", undefined],
    ["in a plain group", undefined],
  ]);
  expect(blocksOf(canvas)[0]?.rect).toEqual({ x: 50, y: 50, width: 100, height: 100 });
});
