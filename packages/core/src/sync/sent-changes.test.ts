// The format of a Local Copy's `sent.json`, which stays in the owner's
// folders. A change that breaks the text below makes Kushi take what it sent
// before an update for another device's changes.
import { expect, test } from "vitest";
import { parseSentChanges, sentChangesText } from "./sent-changes.ts";

const SENT_TEXT = `{"files":{"散步.md":{"sent":["h1","h2"],"base":"h0"},"新筆記.md":{"sent":["h3"]},"舊筆記.md":{"deleted":true,"base":"h4"}}}
`;

test("what was sent reads from and writes to the text kept in the folder", () => {
  const sent = parseSentChanges(SENT_TEXT);

  expect(sent).toEqual(
    new Map([
      ["散步.md", { sent: ["h1", "h2"], base: "h0" }],
      ["新筆記.md", { sent: ["h3"] }],
      ["舊筆記.md", { deleted: true, base: "h4" }],
    ]),
  );
  expect(sentChangesText(sent ?? new Map())).toBe(SENT_TEXT);
});

test("a text that is no such record is undefined, and a file whose entry is not one is left out", () => {
  expect(parseSentChanges("{ torn")).toBeUndefined();
  expect(parseSentChanges("[]")).toBeUndefined();
  expect(parseSentChanges('{"files":[]}')).toBeUndefined();
  expect(
    parseSentChanges(
      '{"files":{"a.md":{"sent":"h1"},"b.md":{"sent":["h1",2]},"c.md":{"deleted":true,"base":3},"d.md":{},"e.md":null,"f.md":{"sent":["h1"],"newer":1}}}',
    ),
  ).toEqual(new Map([["f.md", { sent: ["h1"] }]]));
});
