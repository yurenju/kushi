import { expect, test } from "vitest";
import { notAway, scrolledBy } from "./scroll-away.ts";

/** Whether it is away after each of these places, in a page that can go down to 1000. */
const awayAt = (tops: readonly number[], end = 1000) => {
  let now = notAway(tops[0] ?? 0);
  return tops.map((top) => {
    now = scrolledBy(now, { top, end });
    return now.away;
  });
};

test.each<[string, readonly number[], readonly boolean[]]>([
  ["down, it goes, once that is meant", [100, 108, 112], [false, false, true]],
  ["down in small steps, it goes too", [100, 104, 108, 112], [false, false, false, true]],
  [
    "up a little from the lowest, it is back",
    [100, 300, 400, 395, 389],
    [false, true, true, true, false],
  ],
  [
    "back, it goes again only from there",
    [100, 300, 280, 285, 291],
    [false, true, false, false, true],
  ],
  ["near the top it is there", [0, 20, 40, 23], [false, false, true, false]],
  ["at the end it is there", [100, 900, 980], [false, true, false]],
  [
    "sprung back from past the end, it still is",
    [900, 1040, 1000, 990],
    [false, false, false, false],
  ],
])("%s", (_what, tops, away) => {
  expect(awayAt(tops)).toEqual(away);
});

test("a page that fits never has it go", () => {
  expect(awayAt([0, 12, 30], 0)).toEqual([false, false, false]);
});
