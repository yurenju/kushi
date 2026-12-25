import { expect, test } from "vitest";
import { vaultFilesOfPaths } from "../../core/links/index.ts";
import { type NotePath, parseNotePath } from "../../core/vault/index.ts";
import { panic } from "../../lib/result/index.ts";
import { descriptionAt } from "./task-description.ts";

const at = (raw: string): NotePath => {
  const path = parseNotePath(raw);
  return path._tag === "Ok" ? path.value : panic("not a path");
};

test("a description's links point to the same files from the main note, and the rest of it stays", () => {
  const files = vaultFilesOfPaths(["圖.png", "菜/圖.png", "菜/README.md"].map(at));

  const moved = descriptionAt(files, at("菜/README.md"), "- [ ] 看 ![](./圖.png)\n[[沒有的]]");

  expect(moved).toBe("- [ ] 看 ![](../圖.png)\n[[沒有的]]");
});
