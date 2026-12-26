import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("scrollbars have their look from scrollbars.css alone", () => {
  const found = globSync("apps/web/src/**/*.css")
    .filter((file) => !file.endsWith("scrollbars.css"))
    .flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, at) =>
          /scrollbar-color\s*:|scrollbar-width\s*:(?!\s*none)|::-webkit-scrollbar/.test(line)
            ? [`${file}:${at + 1}  ${line.trim()}`]
            : [],
        ),
    );
  expect(
    found,
    "Remove it: apps/web/src/app/styles/scrollbars.css styles everything that scrolls, and Chromium ignores that where scrollbar-width or scrollbar-color is set (only `scrollbar-width: none` is fine)",
  ).toEqual([]);
});
