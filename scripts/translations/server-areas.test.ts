// The Worker cannot list its translations, so it names its areas. One left
// out would show in English in every language, and nothing else would say so.
import { globSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, test } from "vitest";
import { ROOT } from "./files.ts";

test("the server loads the translations of every area it has", () => {
  const areas = globSync("apps/server/src/**/*.messages.ts", { cwd: ROOT }).map((file) =>
    basename(file, ".messages.ts"),
  );
  const code = readFileSync(join(ROOT, "apps/server/src/auth/language.ts"), "utf8");
  const [, named = ""] = /const AREAS = \[([^\]]*)\]/.exec(code) ?? [];

  expect(areas.length).toBeGreaterThan(0);
  expect(Array.from(named.matchAll(/"([^"]+)"/g), ([, area]) => area)).toEqual(areas.toSorted());
});
