import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { detailAt } from "./detail.ts";
import { type DetailLevel, nameSize } from "./index.ts";

describe("what cards show at a zoom", () => {
  test.each<[number, DetailLevel]>([
    [2, "content"],
    [1, "content"],
    [0.5, "content"],
    [0.4, "names"],
    [0.25, "names"],
    [0.15, "blocks"],
    [0.01, "blocks"],
  ])("at %f, %s, whatever they showed before", (zoom, level) => {
    expect(detailAt(zoom)).toBe(level);
    for (const before of ["content", "names", "blocks"] as const) {
      expect(detailAt(zoom, before)).toBe(level);
    }
  });

  test("near where two meet, they go on showing what they did", () => {
    expect(detailAt(0.449, "content")).toBe("content");
    expect(detailAt(0.451, "names")).toBe("names");
    expect(detailAt(0.179, "names")).toBe("names");
    expect(detailAt(0.181, "blocks")).toBe("blocks");
  });

  test("resting near where two meet changes it once at most", () => {
    const trembling = fc
      .constantFrom(0.45, 0.18)
      .chain((zoom) =>
        fc.array(fc.double({ min: zoom * 0.97, max: zoom * 1.03, noNaN: true }), { minLength: 2 }),
      );
    fc.assert(
      fc.property(trembling, fc.constantFrom("content", "names", "blocks"), (zooms, before) => {
        const levels = zooms.reduce<DetailLevel[]>(
          (seen, zoom) => [...seen, detailAt(zoom, seen.at(-1))],
          [before],
        );
        const changes = levels.filter((level, index) => index > 0 && level !== levels[index - 1]);
        expect(changes.length).toBeLessThanOrEqual(1);
      }),
    );
  });

  test("zooming in never shows less, nor out more", () => {
    const amount = { content: 2, names: 1, blocks: 0 };
    const zoom = fc.double({ min: 0.005, max: 2, noNaN: true });
    fc.assert(
      fc.property(zoom, zoom, (a, b) => {
        const [out, inside] = [Math.min(a, b), Math.max(a, b)];
        const before = detailAt(out);
        expect(amount[detailAt(inside, before)]).toBeGreaterThanOrEqual(amount[before]);
        const near = detailAt(inside);
        expect(amount[detailAt(out, near)]).toBeLessThanOrEqual(amount[near]);
      }),
    );
  });
});

test("names are at least 11.5 pixels on the screen while names are what shows", () => {
  fc.assert(
    fc.property(fc.double({ min: 0.17, max: 0.47, noNaN: true }), (zoom) => {
      expect(nameSize(zoom) * zoom).toBeGreaterThanOrEqual(11.5 - 1e-9);
      expect(nameSize(zoom) * zoom).toBeLessThanOrEqual(17);
    }),
  );
});
