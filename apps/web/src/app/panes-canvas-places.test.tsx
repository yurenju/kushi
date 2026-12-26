// Where each pane (窗格) has a canvas (白板), once the page is loaded again:
// the panes there were have it where they had, and any other where it was
// left last, though it may have the ID of one long gone.
import type { RouterHistory } from "@tanstack/react-router";
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { BOARD_PATH, openCanvas, vaultWith } from "./canvas-testing.ts";
import { canvasSnapshot, inPane, settled } from "./canvas/snapshot.ts";
import { clickBeside, panes, shown, treeRow } from "./panes-testing.ts";
import { chooseInVaultMenu, renderApp, showFileTreeIn, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

const BOARD = {
  nodes: [{ id: "甲", type: "text", text: "甲", x: 0, y: 0, width: 160, height: 100 }],
  edges: [],
};

const viewIn = (index: number) => {
  const { x, y } = inPane(panes()[index] ?? panic(`no pane ${index}`), canvasSnapshot).view;
  return { x: Math.round(x), y: Math.round(y) };
};
/** Moves the canvas in the pane at `index` by `by`, with the wheel. */
const moveBy = async (index: number, by: number) => {
  const before = viewIn(index);
  const pane = panes()[index]?.querySelector(".canvas-pane") ?? panic("no canvas there");
  pane.dispatchEvent(
    new WheelEvent("wheel", {
      deltaX: by,
      bubbles: true,
      cancelable: true,
      clientX: 400,
      clientY: 300,
    }),
  );
  await expect.poll(() => viewIn(index)).not.toEqual(before);
  await settled();
};

/** The canvas in two panes, each at a place of its own. */
const openTwo = async (vault: MemoryVault) => {
  const { router } = await openCanvas(vault, { place: { x: -40, y: -200, zoom: 1 } });
  await divide();
  return router.history;
};
const divide = async () => {
  await clickBeside(treeRow("板.canvas"));
  await expect.poll(shown).toEqual(["板.canvas", "「板.canvas」"]);
  await expect.poll(() => panes()[1]?.querySelector(".canvas-pane")).not.toBeNull();
  await settled();
  await moveBy(0, -50);
  await moveBy(1, 70);
  expect(viewIn(0)).not.toEqual(viewIn(1));
};

const openAgain = async (vault: MemoryVault, path: string, history?: RouterHistory) => {
  window.dispatchEvent(new Event("pagehide"));
  unmountApps();
  const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
  await renderApp(path, source, {
    clock: createManualClock(),
    ...(history === undefined ? {} : { history }),
  });
  await expect
    .poll(() => panes().every((pane) => pane.querySelector(".canvas-pane") !== null))
    .toBe(true);
  await settled();
};

test("loaded again, and begun again at /, each pane has it where it had", async () => {
  const vault = vaultWith(BOARD);
  const history = await openTwo(vault);
  const before = [viewIn(0), viewIn(1)];
  await openAgain(vault, "/", history);
  await expect.poll(() => panes().length).toBe(2);
  expect([viewIn(0), viewIn(1)]).toEqual(before);
  sessionStorage.clear();
  await openAgain(vault, "/");
  await expect.poll(() => panes().length).toBe(2);
  expect([viewIn(0), viewIn(1)]).toEqual(before);
});

test("opened by its address, it is where it was left last, in a new pane too", async () => {
  const vault = vaultWith(BOARD);
  await openTwo(vault);
  const last = viewIn(1);
  await openAgain(vault, `/n/${BOARD_PATH}`);
  expect(viewIn(0)).toEqual(last);
  await moveBy(0, 30);
  const now = viewIn(0);
  await clickBeside(treeRow("板.canvas"));
  await expect.poll(() => panes().length).toBe(2);
  await expect.poll(() => panes()[1]?.querySelector(".canvas-pane")).not.toBeNull();
  await settled();
  expect(viewIn(1)).toEqual(now);
});

test("left for another vault and back, each pane has it where it had", async () => {
  const one = vaultWith(BOARD);
  const two = createMemoryVault({ name: "另一個", files: { "丁.md": "丁" } });
  const folderOf = (vault: MemoryVault) => ({
    name: vault.name,
    open: () => ({ _tag: "Resumed" as const, vault }),
  });
  const source = fakeVaultSource({
    start: { _tag: "Ready", vault: one },
    folders: [folderOf(one), folderOf(two)],
  });
  showFileTreeIn(one.name, two.name);
  await renderApp(`/n/${BOARD_PATH}`, source, { clock: createManualClock() });
  await expect.poll(() => panes()[0]?.querySelector(".canvas-pane")).not.toBeNull();
  await settled();
  await divide();
  const before = [viewIn(0), viewIn(1)];
  const goTo = async (name: string) => {
    await chooseInVaultMenu("切換筆記庫…");
    await userEvent.click(page.getByRole("button", { name: new RegExp(`^${name}`, "u") }));
  };
  await goTo("另一個");
  await expect.element(treeRow("丁")).toBeVisible();
  await goTo("筆記庫");
  await expect.poll(shown).toEqual(["板.canvas", "「板.canvas」"]);
  await expect
    .poll(() => panes().every((pane) => pane.querySelector(".canvas-pane") !== null))
    .toBe(true);
  await settled();
  expect([viewIn(0), viewIn(1)]).toEqual(before);
});
