// Notes called by their property `title` (筆記標題) where they are found and
// shown among others: in the quick switcher, after `[[`, embedded, and on a
// canvas (白板), each with what tells the file it is.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { checkCanvas } from "./canvas/snapshot.ts";
import { openCanvas, pane, vaultWith } from "./canvas-testing.ts";
import { openAppOn } from "./tasks/testing.ts";
import { comeBack, textsOf, unmountApps } from "./testing.tsx";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const OCTOBER = "專案/十月號投稿/content.md";
const FILES = {
  [OCTOBER]: "---\ntitle: 一年的陽台\n---\n種了三盆香草。\n",
  "專案/九月號投稿/content.md": "---\ntitle: 雨天的麵店 [上]\n---\n麵店關了。\n",
  "草稿/content.md": "還沒寫\n",
  "寫作.md": "",
};

/** Opens 寫作 once the notes in the list, which are read for it, are called by their titles. */
const open = async (vault: MemoryVault) => {
  const app = await openAppOn(vault, "/n/寫作.md");
  await expect.poll(() => textsOf(".note-list-name")).toContain("一年的陽台");
  await expect.poll(() => textsOf(".note-list-name")).toContain("雨天的麵店 [上]");
  return app;
};
const vaultOfAll = () => createMemoryVault({ name: "筆記庫", files: FILES });

const editor = () =>
  document.querySelector<HTMLElement>(".kushi-editor-text") ?? panic("no editor on screen");
const lines = () => textsOf(".kushi-line").join("\n");
/** `element`'s text, what matched in brackets. */
const marked = (element: Element | null): string => {
  const copy = element?.cloneNode(true);
  if (!(copy instanceof Element)) return "";
  for (const mark of copy.querySelectorAll("mark")) mark.replaceWith(`<${mark.textContent}>`);
  return copy.textContent;
};
const found = (rows: string, name: string, place: string) =>
  Array.from(document.querySelectorAll(rows), (row) => [
    marked(row.querySelector(name)),
    Array.from(row.querySelectorAll(place), marked).join(""),
  ]);
const switched = () =>
  found(
    "dialog[open] [role=option]:not(.quick-switcher-create)",
    ".quick-switcher-name",
    ".quick-switcher-folder",
  );
const suggested = () =>
  found(
    ".kushi-link-suggestions:popover-open [role=option]",
    ".kushi-link-suggestions-name",
    ".kushi-link-suggestions-folder, .kushi-link-suggestions-file",
  );
const openSwitcher = async () => {
  await userEvent.keyboard("{ControlOrMeta>}o{/ControlOrMeta}");
  await expect.element(page.getByRole("dialog", { name: "快速切換" })).toBeVisible();
};

describe("the quick switcher", () => {
  test("finds a note by its title and by its file name, what matched bold in the one it was", async () => {
    await open(vaultOfAll());
    await openSwitcher();
    await userEvent.keyboard("陽台");
    await expect.poll(switched).toEqual([["一年的<陽台>", "專案/十月號投稿/content"]]);
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}cont");
    await expect.poll(switched).toHaveLength(3);
    expect(switched()).toContainEqual(["一年的陽台", "專案/十月號投稿/<cont>ent"]);
    expect(switched()).toContainEqual(["<cont>ent", "草稿"]);
  });

  test("offers to make a note called as another is titled", async () => {
    await open(vaultOfAll());
    await openSwitcher();
    await userEvent.keyboard("一年的陽台");
    await expect
      .poll(() => textsOf(".quick-switcher-create .quick-switcher-name"))
      .toEqual(["建立〈一年的陽台〉"]);
  });

  test("a title that changes while it is open is shown, and moves nothing", async () => {
    const vault = vaultOfAll();
    await open(vault);
    await openSwitcher();
    await userEvent.keyboard("content");
    await expect.poll(switched).toHaveLength(3);
    const placesOf = () => switched().map(([, place]) => place?.replaceAll(/[<>]/g, ""));
    const places = placesOf();
    vault.writeOutside(OCTOBER, "---\ntitle: 我的 content 們\n---\n", new Date(2026, 11, 23, 8));
    comeBack();
    await expect.poll(() => switched().map(([name]) => name)).toContain("我的 <content> 們");
    expect(placesOf()).toEqual(places);
  });
});

describe("a link typed", () => {
  const type = async (typed: string) => {
    editor().focus();
    await userEvent.keyboard(typed.replaceAll("[", "[["));
  };

  test("a suggestion chosen by its title has that for its text", async () => {
    await open(vaultOfAll());
    await type("[[陽台");
    await expect.poll(suggested).toEqual([["一年的<陽台>", "專案/十月號投稿/content"]]);
    await userEvent.keyboard("{Enter}");
    await expect.poll(lines).toBe("[[專案/十月號投稿/content|一年的陽台]]");
  });

  test("an embed, and a title that would end the link, have none", async () => {
    await open(vaultOfAll());
    await type("![[陽台");
    await expect.poll(suggested).toHaveLength(1);
    await userEvent.keyboard("{Enter}");
    await expect.poll(lines).toContain("![[專案/十月號投稿/content]]");
    await userEvent.keyboard("{Enter}");
    await type("[[麵店");
    await expect.poll(suggested).toEqual([["雨天的<麵店> [上]", "專案/九月號投稿/content"]]);
    await userEvent.keyboard("{Enter}");
    await expect.poll(lines).toContain("\n[[專案/九月號投稿/content]]");
  });
});

test("an embed is called by the title of its note, and by another once it has that", async () => {
  const vault = createMemoryVault({
    name: "筆記庫",
    files: { ...FILES, "寫作.md": `字\n![[${OCTOBER.slice(0, -3)}]]\n` },
  });
  await openAppOn(vault, "/n/寫作.md");
  const titles = () => textsOf(".kushi-note-embed-title");
  await expect.poll(titles).toEqual(["一年的陽台"]);
  vault.writeOutside(OCTOBER, "---\ntitle: 兩年的陽台\n---\n", new Date(2026, 11, 23, 8));
  comeBack();
  await expect.poll(titles).toEqual(["兩年的陽台"]);
});

const cardOf = (id: string, x: number, more: object = {}) => ({
  id,
  type: "file",
  x,
  y: 0,
  width: 300,
  height: 200,
  file: OCTOBER,
  ...more,
});
const cardNames = () =>
  Array.from(document.querySelectorAll("[data-card]"), ({ ariaLabel }) => ariaLabel);
/** Opens a canvas of cards of the note of October, seen from its start. */
const openCards = (nodes: readonly object[]) =>
  openCanvas(
    vaultWith({ nodes, edges: [] }, { ...FILES, [OCTOBER]: `${FILES[OCTOBER]}# 春天\n播種\n` }),
    { place: { x: -20, y: -20, zoom: 1 } },
  );

test("a card of a note on a canvas is called by its title, one of a section with that after it", async () => {
  await openCards([cardOf("全部", 0), cardOf("一段", 340, { subpath: "#春天" })]);
  await expect.poll(cardNames).toEqual(["一年的陽台", "一年的陽台 › 春天"]);
});

test("找卡片 finds a card by its title and by its file name, and a line to it is named by the title", async () => {
  await openCanvas(
    vaultWith(
      {
        nodes: [cardOf("甲", 0), { ...cardOf("乙", 340), file: "寫作.md" }],
        edges: [{ id: "線", fromNode: "甲", toNode: "乙" }],
      },
      FILES,
    ),
    { place: { x: -20, y: -20, zoom: 1 } },
  );
  await expect.poll(() => document.querySelector("[data-edge]")?.ariaLabel).toContain("一年的陽台");
  await userEvent.click(page.getByRole("button", { name: "找卡片" }));
  const listed = () =>
    found(".canvas-find [role=option]", ".canvas-find-name", ".canvas-find-where");
  await userEvent.keyboard("陽台");
  await expect.poll(listed).toEqual([["一年的<陽台>", "content"]]);
  expect(checkCanvas()).toEqual([]);
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}cont");
  await expect.poll(listed).toEqual([["一年的陽台", "<cont>ent"]]);
});

test("加入筆記 finds a note by its title", async () => {
  await openCards([cardOf("全部", 0)]);
  await expect.poll(cardNames).toEqual(["一年的陽台"]);
  await userEvent.click(pane(), { button: "right", position: { x: 100, y: 500 } });
  await userEvent.click(page.getByRole("menuitem", { name: "加入筆記…" }));
  await userEvent.keyboard("陽台");
  await expect.poll(() => textsOf(".canvas-find-name")).toEqual(["一年的陽台"]);
  expect(textsOf(".canvas-find-folder")).toEqual(["專案/十月號投稿/content"]);
});

test("a vault in a folder of this device is not read through for titles", async () => {
  const many = Object.fromEntries(
    Array.from({ length: 300 }, (_, n) => [`筆記 ${n}.md`, `---\ntitle: 標題 ${n}\n---\n`]),
  );
  const vault = createMemoryVault({ name: "筆記庫", files: many });
  const read = new Set<string>();
  await openAppOn(
    {
      ...vault,
      readNote: (path) => {
        read.add(path);
        return vault.readNote(path);
      },
    },
    "/n/筆記 0.md",
  );
  // The note open and those the list shows are; the rest are called by their file names.
  await expect.poll(() => textsOf(".note-list-name").join()).toContain("標題");
  await openSwitcher();
  await userEvent.keyboard("筆記 299");
  await expect.poll(() => switched().length).toBeGreaterThan(0);
  expect(read.size).toBeLessThan(100);
});
