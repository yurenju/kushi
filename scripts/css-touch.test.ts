import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("styles for touch follow data-touch, not a pointer or hover query", () => {
  const found = globSync("apps/web/src/**/*.css").flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line, at) =>
        /@media.*\((?:any-)?(?:pointer|hover)\s*:/.test(line)
          ? [`${file}:${at + 1}  ${line.trim()}`]
          : [],
      ),
  );
  expect(
    found,
    "Write `:where(:root[data-touch]) & { … }` instead (docs/design-system.md, 觸控尺寸): on a Surface with a mouse the browser still says the pointer is a finger",
  ).toEqual([]);
});
