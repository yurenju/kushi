import { expect, test } from "vitest";
import { parseResults, type ResultsFile } from "./results.ts";

test("a results file the reporter wrote reads back as its tests", () => {
  const file: ResultsFile = {
    version: 2,
    finishedAt: "2026-12-22T05:00:00.000Z",
    load: 4.2,
    cores: 4,
    tests: [
      {
        outcome: "flaky",
        fullName: "scripts/a.test.ts > b",
        project: "node",
        browser: null,
        duration: 12.5,
        errors: [{ message: "Error: boom", at: ["scripts/a.test.ts:3"] }],
      },
    ],
  };
  expect(parseResults(JSON.stringify(file))).toEqual({ ok: true, file });
});

test("anything else is rejected with the reason", () => {
  const notJson = parseResults("{");
  expect(!notJson.ok && notJson.reason.startsWith("not JSON")).toBe(true);
  expect(parseResults('{"version":1,"tests":[]}')).toEqual({
    ok: false,
    reason: "not a version 2 results file",
  });
  expect(
    parseResults(
      '{"version":2,"finishedAt":"2026-12-22T05:00:00.000Z","load":0,"cores":4,"tests":[{"outcome":"passed"}]}',
    ),
  ).toEqual({
    ok: false,
    reason: "tests[0] is not a retried test",
  });
});
