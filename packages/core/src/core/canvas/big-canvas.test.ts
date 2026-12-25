import { expect, test } from "vitest";
import { BIG_CANVAS_FOLDER } from "./big-canvas.ts";
import { boundsOf, holds } from "./geometry.ts";
import { bigCanvas, isCard, parseCanvas } from "./index.ts";
import { panic } from "../../lib/result/index.ts";
import { encodeUtf8 } from "../../lib/utf8/index.ts";

const parsed = () => {
  const canvas = parseCanvas(bigCanvas().text);
  return canvas._tag === "Ok" ? canvas.value : panic("not a canvas");
};

test("is as large as the largest canvas Kushi is to be smooth on", () => {
  const { nodes, edges } = parsed();
  const cards = nodes.filter(isCard);
  const groups = nodes.filter((node) => !isCard(node));
  expect(cards).toHaveLength(1218);
  expect(groups).toHaveLength(16);
  expect(edges).toHaveLength(210);
  expect(encodeUtf8(bigCanvas().text).byteLength).toBeGreaterThan(226_000);
  const inLargest = cards.filter(({ rect }) =>
    groups.some((group) => group.label === "散步與城市" && holds(group.rect, rect)),
  );
  expect(inLargest).toHaveLength(175);
  expect(new Set(groups.map(({ color }) => color)).size).toBeGreaterThan(5);
  expect(cards.every(({ rect }) => rect.width === 400 && rect.height === 400)).toBe(true);
  const bounds = boundsOf(nodes.map(({ rect }) => rect)) ?? panic("empty");
  expect(bounds.width).toBeGreaterThan(45_000);
  expect(bounds.width).toBeLessThan(55_000);
  expect(bounds.height).toBeGreaterThan(39_000);
  expect(bounds.height).toBeLessThan(49_000);
});

test("no two cards lie on each other, and each lies in a group", () => {
  const { nodes } = parsed();
  const cards = nodes.filter(isCard);
  const groups = nodes.filter((node) => !isCard(node));
  for (const [index, { rect: a }] of cards.entries()) {
    const over = cards
      .slice(index + 1)
      .some(({ rect: b }) => Math.abs(a.x - b.x) < 400 && Math.abs(a.y - b.y) < 400);
    expect(over).toBe(false);
    expect(
      groups.some(
        ({ rect: g }) =>
          g.x <= a.x && g.y <= a.y && a.x + 400 <= g.x + g.width && a.y + 400 <= g.y + g.height,
      ),
    ).toBe(true);
  }
});

test("every card shows a note of its own, which is there", () => {
  const files = parsed().nodes.flatMap((node) => (node.kind === "file" ? [node.file] : []));
  const notes = bigCanvas().notes;
  expect(new Set(files).size).toBe(1218);
  expect(new Set(files)).toEqual(new Set(notes.map(({ path }) => path)));
  expect(files.every((file) => file.startsWith(`${BIG_CANVAS_FOLDER}/`))).toBe(true);
  expect(notes.every(({ text }) => text.length > 60)).toBe(true);
});

test("is the same each time", () => {
  expect(bigCanvas()).toEqual(bigCanvas());
  expect(bigCanvas().notes[0]?.path).toBe(bigCanvas().notes[0]?.path);
});
