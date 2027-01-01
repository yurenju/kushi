// Saving a canvas (白板) edited here, as the app has it: with its pages, its
// notices, its file tree and its clipboard. What comes of the file in every
// case is for canvas-session.test.ts, in Node.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { BOARD_PATH, middleOf, openCanvas, vaultWith } from "./canvas-testing.ts";
import { canvasSnapshot, settled } from "./canvas/snapshot.ts";
import { addressOf, asksToConfirmLeaving, comeBack, unmountApps } from "./testing.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const COPY_PATH = "圖/板（Kushi 衝突 12-10 09.05）.canvas";

/** 甲 at `x`, and the note 茶 at `file`. */
const board = (x: number, file = "札記/茶.md") =>
  `{"nodes":[{"id":"甲","type":"text","text":"甲","x":${x},"y":0,"width":200,"height":120},` +
  `{"id":"茶","type":"file","file":"${file}","x":0,"y":300,"width":200,"height":120}],"edges":[]}`;

/** `board` made larger by 甲's text, to `bytes`. */
const boardOf = (bytes: number, x: number, file?: string) => {
  const more = bytes - encodeUtf8(board(0)).byteLength;
  return board(x, file).replace('"text":"甲"', `"text":"甲${"a".repeat(more)}"`);
};
const LIMIT = 1_500_000;

const open = async (text = board(0)) => {
  const vault = vaultWith(text, { "札記/茶.md": "茶的內容\n", "札記/別的.md": "別的\n" });
  const app = await openCanvas(vault, { place: { x: -200, y: -150, zoom: 1 } });
  return { ...app, file: (path = BOARD_PATH) => vault.textOf(path) };
};

/** 甲 dragged by `x` pixels, which at this zoom are the canvas's. */
const moveBy = async (x: number) => {
  const from = middleOf("甲");
  await mouse.drag(from, { x: from.x + x, y: from.y });
  await settled();
};
const placeOf = (id: string) => canvasSnapshot().cards.find((each) => each.id === id)?.rect.x;
/** `keys` with the command key held. */
const withCommand = (keys: string): string => {
  const command = navigator.platform.startsWith("Mac") ? "Meta" : "Control";
  return `{${command}>}${keys}{/${command}}`;
};

describe("left", () => {
  test("leaving it writes at once, and it opens as it was left, with nothing to undo", async () => {
    const { router, file } = await open();
    await moveBy(50);
    await router.navigate({ to: "/n/$", params: { _splat: "札記/別的.md" } });
    await expect.poll(() => file()).toBe(board(50));
    await router.navigate({ to: "/n/$", params: { _splat: BOARD_PATH } });
    await expect.poll(() => document.querySelectorAll("[data-card]").length).toBe(2);
    await settled();
    expect(canvasSnapshot()).toMatchObject({ canUndo: false, unsaved: false });
  });

  test("so does the page hidden; leaving Kushi asks only while something is not written", async () => {
    const { file } = await open();
    expect(asksToConfirmLeaving()).toBe(false);
    await moveBy(50);
    expect(asksToConfirmLeaving()).toBe(true);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => file()).toBe(board(50));
    vi.restoreAllMocks();
    await expect.poll(asksToConfirmLeaving).toBe(false);
  });

  test("left before it could be written: on another note, 再試一次 still writes it", async () => {
    const { vault, clock, router, file } = await open();
    const tryAgain = page.getByRole("button", { name: "再試一次", exact: true });
    vault.failWrites(true);
    await moveBy(50);
    clock.advance(3000);
    await router.navigate({ to: "/n/$", params: { _splat: "札記/別的.md" } });
    await expect.element(page.getByText("別的", { exact: true }).last()).toBeVisible();
    await expect.element(tryAgain).toBeVisible();
    vault.failWrites(false);
    await userEvent.click(tryAgain);
    await expect.poll(() => file()).toBe(board(50));
  });
});

test("changed elsewhere, with something to write: both are kept", async () => {
  const { clock, vault, file } = await open();
  await moveBy(50);
  vault.writeOutside(BOARD_PATH, board(700));
  comeBack();
  await settled();
  clock.advance(3000);
  await expect.poll(() => file(COPY_PATH)).toBe(board(50));
  expect(file()).toBe(board(700));
  await expect.element(page.getByText(/這裡的修改另存成「板（Kushi 衝突/)).toBeVisible();
  await expect.poll(() => canvasSnapshot()).toMatchObject({ canUndo: false, unsaved: false });
  await expect.poll(() => (placeOf("甲") ?? 0) - (placeOf("茶") ?? 0)).toBe(700);
});

test("over the size limit an image is not pasted, and it says why", async () => {
  const { vault, router, clock } = await open(boardOf(LIMIT, 0));
  await moveBy(50);
  clock.advance(3000);
  await expect.poll(() => canvasSnapshot().allowed).toBe("less");
  const clipboardData = new DataTransfer();
  clipboardData.items.add(new File(["x"], "a.png", { type: "image/png" }));
  const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: clipboardData });
  document.body.dispatchEvent(event);
  await expect.element(page.getByText(/^這個 Canvas 超過 1.5 MB 的上限，沒有貼上。/)).toBeVisible();
  await settled();
  expect(canvasSnapshot().cards).toHaveLength(2);
  expect((await vault.readBytes(notePath("圖/assets/a.png")))._tag).toBe("Err");
  expect(addressOf(router)).toBe(`/n/${BOARD_PATH}`);
});

const rename = async (row: string, to: string) => {
  await userEvent.click(page.getByRole("treeitem", { name: row }), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: /^改名/ }));
  await userEvent.keyboard(withCommand("a"));
  await userEvent.keyboard(`${to}{Enter}`);
};
const RED = "札記/紅茶.md";
/** The note 茶 renamed to 紅茶, from the file tree. */
const renameTea = async (vault: MemoryVault) => {
  await userEvent.click(page.getByRole("treeitem", { name: "札記" }));
  await rename("茶", "紅茶.md");
  await expect.poll(() => vault.textOf(RED)).toBe("茶的內容\n");
};
const notSaved = () => page.getByText(/沒有存進去/);

describe("a note on it renamed in Kushi while it can hold no change", () => {
  test("over the size limit: its file is written as a closed one's, and nothing is left to save", async () => {
    const { vault, clock, file } = await open(boardOf(LIMIT + 100, 0));
    await renameTea(vault);
    await expect.poll(() => file()).toBe(boardOf(LIMIT + 100, 0, RED));
    await expect.element(page.getByText(/更新了 1 個 Canvas 的連結。$/)).toBeVisible();
    await expect.poll(() => canvasSnapshot().cards.map(({ name }) => name)).toContain("紅茶");
    clock.advance(60_000);
    expect(canvasSnapshot()).toMatchObject({ allowed: "none", unsaved: false });
    await expect.element(notSaved()).not.toBeInTheDocument();
    // What comes from elsewhere still shows.
    vault.writeOutside(BOARD_PATH, board(70, RED));
    comeBack();
    await expect.poll(() => canvasSnapshot().allowed).toBe("all");
    expect(placeOf("甲")).toBeDefined();
  });

  test("with changes over the limit: those are kept, and it says the file is not updated until it is smaller", async () => {
    const { vault, clock, file } = await open(boardOf(LIMIT, 0));
    await moveBy(50);
    clock.advance(3000);
    await expect.poll(() => canvasSnapshot().allowed).toBe("less");
    await renameTea(vault);
    await expect.element(page.getByText(/這 1 個 Canvas 的連結沒有更新/)).toBeVisible();
    expect(file()).toBe(boardOf(LIMIT, 0));
    expect(canvasSnapshot()).toMatchObject({ allowed: "less", unsaved: true });
    const { x, y } = middleOf("甲");
    await mouse.click(x, y);
    await userEvent.keyboard("{Delete}");
    clock.advance(3000);
    await expect.poll(() => file()).not.toContain("甲");
    expect(file()).toContain(`"file":"${RED}"`);
    expect(file(COPY_PATH)).toBeUndefined();
  });
});

describe("moved in Kushi", () => {
  test("the canvas itself: it stays as it is on screen, and is written where it went", async () => {
    const { clock, router, file } = await open();
    await moveBy(50);
    const element = document.querySelector('[data-card="甲"]');
    await rename("板.canvas", "新的板.canvas");
    await expect.poll(() => addressOf(router)).toBe("/n/圖/新的板.canvas");
    await settled();
    expect(document.querySelector('[data-card="甲"]')).toBe(element);
    expect(canvasSnapshot().canUndo).toBe(true);
    await moveBy(10);
    clock.advance(3000);
    await expect.poll(() => file("圖/新的板.canvas")).toBe(board(60));
    expect(file()).toBeUndefined();
  });

  test("the canvas itself deleted: nothing of it comes back", async () => {
    const { clock, router, vault, file } = await open();
    await moveBy(50);
    await userEvent.click(page.getByRole("treeitem", { name: "板.canvas" }), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: /^刪除/ }));
    await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "刪除" }));
    await expect.poll(() => addressOf(router)).toBe("/");
    clock.advance(60_000);
    expect(file()).toBeUndefined();
    // What was changed went with it.
    expect(vault.textOf(".trash/圖/板.canvas") ?? vault.textOf(".trash/板.canvas")).toBe(board(50));
  });
});
