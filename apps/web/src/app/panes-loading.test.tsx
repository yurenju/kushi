// Its own file: the code of the task page is to be not loaded yet.
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { clickBeside, paneOf, shown, textIn } from "./panes-testing.ts";
import { openVaultOf, previewsShown, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

test("while the code of what opens beside is loading, the rest stays on screen", async () => {
  await openVaultOf(["甲.md", "乙.md"], "/n/甲.md");
  await expect.poll(() => textIn("甲")).toBe("原本的\n");
  await expect.poll(() => Object.values(previewsShown())).toEqual(["原本的", "原本的"]);
  const left = paneOf("甲");
  let hidden = false;
  const watch = new MutationObserver(() => {
    if (!left.checkVisibility()) hidden = true;
  });
  watch.observe(document.body, { subtree: true, childList: true, attributes: true });
  await clickBeside(page.getByRole("link", { name: /^任務/u }));
  await expect.poll(shown).toEqual(["甲", "「任務」"]);
  await expect.element(page.getByRole("heading", { name: "任務", level: 1 })).toBeVisible();
  watch.disconnect();
  expect(hidden).toBe(false);
  expect(Object.values(previewsShown())).toEqual(["原本的", "原本的"]);
});
