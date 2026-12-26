// The tasks, the settings and the activity log in panes (窗格): ⋯ in their
// top bars, and what they look like in the narrowest pane.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { createMemoryServerVault } from "@kushi/core/sync/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { kushiServerAdapter } from "../adapters/kushi-server-vault.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { panes, shown } from "./panes-testing.ts";
import { renderApp, showOnComputer, showOnPhone, unmountApps } from "./testing.tsx";
import { storedTask, tasksFileText } from "./tasks/testing.ts";
import { copyMark } from "./vault/file-names.ts";

afterEach(unmountApps);

test("a day with no note yet has ⋯ with 向右分割 too, and none on a phone", async () => {
  await openAt("/day/2026-12-11");
  const menu = () => page.getByRole("button", { name: "這一頁的選單" });
  await expect.poll(shown).toEqual(["「2026-12-11」"]);
  await userEvent.click(menu());
  await userEvent.click(page.getByRole("menuitem", { name: "向右分割" }));
  await expect.poll(shown).toEqual(["2026-12-11", "「2026-12-11」"]);
  await showOnPhone();
  await expect.poll(shown).toEqual(["「2026-12-11」"]);
  expect(menu().elements()).toHaveLength(0);
});

const LONG = "a-very-long-folder-name-with-no-break/another-one-that-is-long/記錄.md";

/** The app at `path`, on a vault on a server where a few things happened. */
const openAt = async (path: string) => {
  const server = createMemoryServerVault({
    files: {
      "甲.md": "甲\n",
      ".kushi/tasks.json": tasksFileText([
        storedTask("把這個夏天的旅行照片整理成一本相簿寄給外婆", { day: "2026-12-10" }),
        storedTask("https://example.com/a/very/long/address/with/no/break"),
      ]),
    },
  });
  const made = await server.asIntegrationKey("早晨排程").create(notePath(LONG), encodeUtf8("字"));
  if (made._tag === "Err") panic("not made", made.error);
  await renderApp(
    path,
    fakeVaultSource({
      start: {
        _tag: "Ready",
        ...kushiServerAdapter("日記本", server, {
          copyMark,
          server: "https://notes.example",
          vaultId: "vault-1",
        }),
      },
    }),
  );
};

const PAGES = [
  ["/tasks", "任務", ".task-page .task-row"],
  ["/settings", "設定", ".settings-page .settings-version"],
  ["/activity", "活動紀錄", ".activity-log .activity-entry"],
] as const;

describe.each(PAGES)("%s", (path, name, content) => {
  const menu = () => page.getByRole("button", { name: "這一頁的選單" });
  const inAll = () => panes().map((pane) => pane.querySelector(content) !== null);

  test("has ⋯ with 向右分割, which opens it beside itself; a phone has neither", async () => {
    await openAt(path);
    await expect.poll(inAll).toEqual([true]);
    await userEvent.click(menu());
    await userEvent.click(page.getByRole("menuitem", { name: "向右分割" }));
    await expect.poll(shown).toEqual([name, `「${name}」`]);
    await expect.poll(inAll).toEqual([true, true]);
    await showOnPhone();
    await expect.poll(shown).toEqual([`「${name}」`]);
    expect(menu().elements()).toHaveLength(0);
    await showOnComputer();
    await expect.poll(() => menu().elements()).toHaveLength(2);
  });

  test.each(["zh-Hant", "en", "ja"] as const)(
    "is all there in a pane 320px wide, in %s: nothing is cut off or scrolls sideways",
    async (language) => {
      await showIn(language);
      await openAt(path);
      await page.viewport(720, 800);
      await expect.poll(inAll).toEqual([true]);
      const pane = panes()[0] ?? panic("no pane");
      // As the line between two has it, in a window with room for them.
      pane.style.inlineSize = "320px";
      const cutOff = () => {
        const { left } = pane.getBoundingClientRect();
        const right = left + pane.clientWidth;
        return Array.from(
          pane.querySelectorAll(":is(button, a, input, label, h1, h2, h3, p, time)"),
        )
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            const isWide = element.scrollWidth > element.clientWidth + 1;
            const isCut =
              isWide && element.clientWidth > 1 && getComputedStyle(element).display !== "inline";
            return rect.width > 1 && (rect.right > right + 0.5 || rect.left < left || isCut);
          })
          .map((element) => element.textContent || element.getAttribute("aria-label"));
      };
      await expect.poll(() => pane.clientWidth).toBeLessThanOrEqual(320);
      expect(cutOff()).toEqual([]);
      expect(pane.scrollWidth).toBe(pane.clientWidth);
    },
  );
});
