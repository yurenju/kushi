import { expect, test } from "vitest";
import { linesInRepo } from "./reporter.ts";

test("an error names the repo's own lines it came through, not a package's", () => {
  const frame = (file: string, line: number) => ({ file, line });
  const lines = linesInRepo("/repo", [
    frame("/repo/node_modules/vitest/dist/index.js", 9),
    frame("/repo/apps/web/src/app/testing.tsx", 40),
    frame("/repo/apps/web/src/app/a.test.tsx", 7),
    frame("/elsewhere/b.ts", 3),
  ]);
  expect(lines).toEqual(["apps/web/src/app/testing.tsx:40", "apps/web/src/app/a.test.tsx:7"]);
  expect(linesInRepo("/repo", undefined)).toEqual([]);
});
