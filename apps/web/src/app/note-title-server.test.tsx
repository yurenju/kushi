// The titles of notes (筆記標題) a Kushi server tells of: a note is called by
// its title, and found by it, though this device never read it, and what
// another device changes shows here.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { textsOf, unmountApps } from "./testing.tsx";
import { openWithPhone } from "./two-devices-testing.ts";

afterEach(unmountApps);

const OCTOBER = notePath("專案/十月號投稿/content.md");
const titled = (title: string) => `---\ntitle: ${title}\n---\n種了三盆香草。\n`;
const FILES = {
  [OCTOBER]: titled("一年的陽台"),
  "草稿/content.md": "還沒寫\n",
  "寫作.md": "",
};
const open = () => openWithPhone(FILES, "/n/寫作.md", new Date(2026, 11, 23, 9, 0));

const openSwitcher = async () => {
  await userEvent.keyboard("{ControlOrMeta>}o{/ControlOrMeta}");
  await expect.element(page.getByRole("dialog", { name: "快速切換" })).toBeVisible();
};
const search = async (words: string) => {
  await userEvent.keyboard(`{ControlOrMeta>}a{/ControlOrMeta}${words}`);
};
const switched = () =>
  Array.from(
    document.querySelectorAll("dialog[open] [role=option]:not(.quick-switcher-create)"),
    (row) => [
      row.querySelector(".quick-switcher-name")?.textContent,
      Array.from(row.querySelectorAll(".quick-switcher-folder"), (at) => at.textContent).join(""),
    ],
  );

test("a note never read here is found by its title and by its file name", async () => {
  const { reads } = await open();
  await expect.poll(() => textsOf(".note-list-name")).toContain("一年的陽台");
  await openSwitcher();
  // The note list asks for the notes it shows; what they are called does not wait for that.
  await search("陽台");
  await expect.poll(switched).toEqual([["一年的陽台", "專案/十月號投稿/content"]]);
  await search("cont");
  await expect.poll(() => switched().length).toBe(2);
  expect(switched()).toContainEqual(["一年的陽台", "專案/十月號投稿/content"]);
  expect(reads.filter((path) => path === OCTOBER).length).toBeLessThanOrEqual(1);
});

test("another device changes a title, moves the note, and takes the title away: all follow", async () => {
  const { changeThere, renameThere } = await open();
  await expect.poll(() => textsOf(".note-list-name")).toContain("一年的陽台");
  await changeThere(OCTOBER, () => titled("雨天的麵店"));
  await expect.poll(() => textsOf(".note-list-name")).toContain("雨天的麵店");
  expect(textsOf(".note-list-name")).not.toContain("一年的陽台");
  await openSwitcher();
  await search("陽台");
  await expect.poll(switched).toEqual([]);
  await search("麵店");
  await expect.poll(switched).toEqual([["雨天的麵店", "專案/十月號投稿/content"]]);
  await userEvent.keyboard("{Escape}{Escape}");

  const moved = notePath("專案/冬天/content.md");
  await renameThere(OCTOBER, moved);
  await expect.poll(() => textsOf(".note-list-row").join()).toContain("冬天");
  expect(textsOf(".note-list-name")).toContain("雨天的麵店");

  await changeThere(moved, () => "沒有標題了\n");
  await expect.poll(() => textsOf(".note-list-name")).not.toContain("雨天的麵店");
  await openSwitcher();
  await search("麵店");
  await expect.poll(switched).toEqual([]);
});

test("a title typed here is what the note is called, before the server has it and after", async () => {
  const { onServer, clock, router } = await open();
  await router.navigate({ to: "/n/$", params: { _splat: OCTOBER } });
  const title = page.getByRole("textbox", { name: "筆記標題" });
  await expect.element(title).toHaveTextContent("一年的陽台");
  await title.fill("兩年的陽台");
  await expect.poll(() => textsOf(".note-list-name")).toContain("兩年的陽台");
  await router.navigate({ to: "/n/$", params: { _splat: "寫作.md" } });
  clock.advance(60_000);
  await expect
    .poll(async () => ((await onServer(OCTOBER)) ?? panic("gone")).text)
    .toBe(titled("兩年的陽台"));
  await expect.poll(() => textsOf(".note-list-name")).toContain("兩年的陽台");
  expect(textsOf(".note-list-name")).not.toContain("一年的陽台");
});

test("offline, a title is changed all the same, and its file is not renamed", async () => {
  const { onServer, clock, router, goOffline, comeBack } = await open();
  await router.navigate({ to: "/n/$", params: { _splat: OCTOBER } });
  const title = page.getByRole("textbox", { name: "筆記標題" });
  await expect.element(title).toHaveTextContent("一年的陽台");
  goOffline();
  await userEvent.click(page.getByRole("button", { name: "這篇筆記的選單" }));
  await expect.element(page.getByRole("menuitem", { name: "修改標題" })).toBeEnabled();
  await expect
    .element(page.getByRole("menuitem", { name: "改檔名…" }))
    .toHaveAttribute("aria-disabled", "true");
  await userEvent.keyboard("{Escape}");
  await title.fill("離線改的");
  clock.advance(60_000);
  comeBack();
  await expect.poll(async () => (await onServer(OCTOBER))?.text).toBe(titled("離線改的"));
});
