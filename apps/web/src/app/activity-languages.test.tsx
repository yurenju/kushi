// The activity log (活動紀錄) in English and in Japanese: what it says, and that nothing is left in Chinese.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { createMemoryServerVault } from "@kushi/core/sync/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { kushiServerVault } from "../adapters/kushi-server-vault.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { otherLanguageIn } from "./language-testing.ts";
import { renderApp, textsOf, unmountApps } from "./testing.tsx";
import { copyMark } from "./vault/file-names.ts";

afterEach(unmountApps);

const NOW = new Date(2026, 11, 10, 9, 5);

test.each([
  {
    language: "en",
    title: "Activity log",
    intro: "What happened in “Notes” in the last 90 days, the same on every device.",
    filters: ["All", "Problems only · 0"],
    time: "9:05 AM",
    heading: "Today · December 10",
    entries: ["Created folder Trip", "Created a.md"],
    device: "Kushi · Chrome on macOS",
    none: "No problems.",
  },
  {
    language: "ja",
    title: "アクティビティログ",
    intro: "「Notes」で過去 90 日間にあったことです。どの端末でも同じ内容です。",
    filters: ["すべて", "問題のみ · 0"],
    time: "9:05",
    heading: "今日 · 12月10日",
    entries: ["フォルダ Trip を作成しました", "a.md を作成しました"],
    device: "Kushi · macOS の Chrome",
    none: "問題はありません。",
  },
] as const)("the activity log in $language", async (said) => {
  await showIn(said.language);
  const server = createMemoryServerVault(
    { files: {} },
    { device: "Kushi · macOS 上的 Chrome", now: () => NOW.getTime() },
  );
  await server.create(notePath("a.md"), encodeUtf8("Rain"));
  await server.createFolder(notePath("Trip"));
  const vault = kushiServerVault("Notes", server, { copyMark });
  await renderApp("/activity", fakeVaultSource({ start: { _tag: "Ready", vault } }), {
    clock: createManualClock(NOW),
  });

  await expect.element(page.getByRole("heading", { name: said.title })).toBeVisible();
  await expect.element(page.getByText(said.intro)).toBeVisible();
  await expect.poll(() => textsOf(".activity-what")).toEqual(said.entries);
  expect(textsOf(".activity-filter button")).toEqual(said.filters);
  expect(textsOf(".activity-day h2")).toEqual([said.heading]);
  const times = [...document.querySelectorAll(".activity-time")];
  expect(times.map((time) => time.textContent)).toEqual([said.time, said.time]);
  for (const time of times) {
    const text = document.createRange();
    text.selectNodeContents(time);
    expect(text.getClientRects()).toHaveLength(1);
  }
  expect(textsOf(".activity-actor")).toEqual([said.device, said.device]);
  expect(await otherLanguageIn(".activity-filter, .activity-day")).toEqual([]);
  await userEvent.click(page.getByRole("button", { name: said.filters[1] }));
  await expect.element(page.getByText(said.none)).toBeVisible();
});
