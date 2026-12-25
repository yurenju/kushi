// A canvas in English and in Japanese: what it says, and that nothing is left in Chinese.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import type { Language } from "@kushi/core/lib/i18n/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { mouse } from "../editor/view/testing.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { canvasSnapshot, rectInClient, settled } from "./canvas/snapshot.ts";
import { otherLanguageIn } from "./language-testing.ts";
import { renderApp, textsOf, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

const at = (id: string, x: number, more: object) => ({
  id,
  x,
  y: 0,
  width: 240,
  height: 160,
  ...more,
});
const BOARD = {
  nodes: [
    at("text", 0, { type: "text", text: "Pack" }),
    at("note", 300, { type: "file", file: "Trip.md" }),
    at("blank", 600, { type: "text", text: "" }),
    at("gone", 900, { type: "file", file: "Gone.md" }),
    at("group", 0, { type: "group", label: "", y: 300 }),
    at("tea-1", 300, { type: "file", file: "Tea.md", y: 300 }),
    at("tea-2", 600, { type: "file", file: "Tea.md", y: 300 }),
  ],
  edges: [
    { id: "edge", fromNode: "text", fromSide: "right", toNode: "note", toSide: "left" },
    { id: "said", fromNode: "note", toNode: "blank", label: "then" },
  ],
};

const openIn = async (language: Language, canvas: string = JSON.stringify(BOARD)) => {
  await showIn(language);
  const files = { "Plan.canvas": canvas, "Trip.md": "By train\n", "Tea.md": "Green\n" };
  const vault = createMemoryVault({ name: "Notes", files });
  await renderApp("/n/Plan.canvas", fakeVaultSource({ start: { _tag: "Ready", vault } }), {
    clock: createManualClock(),
  });
};
const labelOf = (selector: string) =>
  (document.querySelector(selector) ?? panic(`no ${selector}`)).ariaLabel;
const middleOf = (id: string) => {
  const { x, y, width, height } = rectInClient(id);
  return [x + width / 2, y + height / 2] as const;
};

test.each([
  {
    language: "en",
    pane: "Canvas “Plan”",
    labels: [
      "Blank card",
      "Unnamed group",
      "Connection from “Pack” to “Trip”",
      "Connection from “Trip” to “Blank card”: then",
    ],
    zoom: ["Zoom out", "Zoom in", "Show all"],
    toolbar: ["Edit", "Remove from canvas"],
    colors: ["No color", "Red", "Orange", "Yellow", "Green", "Cyan", "Purple"],
    find: "Find a card",
    where: ["Card 1", "Card 2"],
  },
  {
    language: "ja",
    pane: "キャンバス「Plan」",
    labels: [
      "空白のカード",
      "名前のないグループ",
      "「Pack」から「Trip」への接続線",
      "「Trip」から「空白のカード」への接続線：then",
    ],
    zoom: ["縮小", "拡大", "全体を表示"],
    toolbar: ["編集", "キャンバスから外す"],
    colors: ["色なし", "赤", "オレンジ", "黄", "緑", "シアン", "紫"],
    find: "カードを検索",
    where: ["1 枚目", "2 枚目"],
  },
] as const)("a canvas in $language", async (said) => {
  await openIn(said.language);
  await expect.element(page.getByRole("region", { name: said.pane })).toBeVisible();
  await settled();
  expect(
    ["[data-card=blank]", "[data-group=group]", "[data-edge=edge]", "[data-edge=said]"].map(
      labelOf,
    ),
  ).toEqual(said.labels);
  const zoom = document.querySelectorAll(".canvas-zoom button");
  expect(Array.from(zoom, ({ ariaLabel }) => ariaLabel)).toEqual(said.zoom);
  expect(await otherLanguageIn(".canvas-page")).toEqual([]);

  await mouse.click(...middleOf("text"));
  await expect.poll(() => canvasSnapshot().toolbar?.buttons).toEqual(said.toolbar);
  expect(canvasSnapshot().toolbar?.colors.map(({ name }) => name)).toEqual(said.colors);
  expect(await otherLanguageIn(".canvas-page")).toEqual([]);

  await userEvent.click(page.getByRole("button", { name: said.find }));
  await userEvent.keyboard("tea");
  await expect.poll(() => textsOf(".canvas-find-where")).toEqual(said.where);
  expect(await otherLanguageIn(".canvas-find")).toEqual([]);
});

test.each([
  ["en", ["Edit text", "Remove from canvas"], ["No arrows", "One-way arrow", "Two-way arrow"]],
  ["ja", ["テキストを編集", "キャンバスから外す"], ["矢印なし", "片方向の矢印", "双方向の矢印"]],
] as const)("the toolbar of a connection in %s", async (language, buttons, arrows) => {
  await openIn(language);
  await expect.poll(() => document.querySelector("[data-edge=edge]")).not.toBeNull();
  await settled();
  const [x] = middleOf("text");
  const [to, y] = middleOf("note");
  await mouse.click((x + to) / 2, y);
  await expect.poll(() => canvasSnapshot().toolbar?.buttons).toEqual(buttons);
  expect(canvasSnapshot().toolbar?.arrows.map(({ name }) => name)).toEqual(arrows);
  expect(await otherLanguageIn(".canvas-page")).toEqual([]);
});

test.each([
  ["en", "Nothing on this canvas yet.", "Add", "Can’t read this canvas."],
  ["ja", "このキャンバスにはまだ何もありません。", "追加", "このキャンバスを読み取れません。"],
] as const)(
  "an empty canvas, and a file that is none, in %s",
  async (language, empty, add, bad) => {
    await openIn(language, "{}");
    await expect.element(page.getByText(empty)).toBeVisible();
    expect(textsOf(".canvas-add-button")).toEqual([add]);
    expect(await otherLanguageIn(".canvas-page, .canvas-add-button")).toEqual([]);
    unmountApps();
    await openIn(language, "no canvas");
    await expect.element(page.getByRole("heading", { name: bad })).toBeVisible();
  },
);
