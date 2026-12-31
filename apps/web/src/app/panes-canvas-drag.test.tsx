// A note's name dragged from its pane (窗格) onto a canvas (白板) in another,
// with the real mouse: the same drag as from the sidebar
// (canvas-adding.test.tsx), told by the canvas's snapshot and its file.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { View } from "@kushi/core/core/canvas/index.ts";
import type { Vault } from "@kushi/core/core/vault/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { BOARD_PATH, middleOfRect, openCanvas, vaultWith } from "./canvas-testing.ts";
import { canvasSnapshot, inPane, settled, toClient } from "./canvas/snapshot.ts";
import {
  clickBeside,
  editorIn,
  paneOf,
  renameRow,
  shown,
  textIn,
  treeRow,
} from "./panes-testing.ts";
import { storedTask, tasksFileText } from "./tasks/testing.ts";
import {
  comeBack,
  openCommandPalette,
  showOnComputer,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";

afterEach(unmountApps);

const BOARD = { nodes: [], edges: [] };
const LONG = Array.from({ length: 80 }, (_, line) => `第 ${line} 行\n`).join("");
const files = {
  "圖/茶.md": LONG,
  "圖/另一張.canvas": JSON.stringify(BOARD),
  "旅行/README.md": "為什麼要去\n",
  [taskStorePath]: tasksFileText([storedTask("去旅行", { folder: "旅行" })]),
};
const VIEW = { x: -300, y: -200, zoom: 1 };

const boardPane = () => paneOf("板.canvas");
const board = () => inPane(boardPane(), canvasSnapshot);
const inBoard = (x: number, y: number) => inPane(boardPane(), () => toClient({ x, y }));

/** The canvas in the first pane, and the note 茶 in one beside it, in use. */
const open = async (place: View = VIEW) => {
  const app = await openCanvas(vaultWith(BOARD, files), { place });
  await clickBeside(treeRow("茶"));
  await expect.poll(shown).toEqual(["板.canvas", "「茶」"]);
  await expect.poll(() => textIn("茶")).toContain("第 1 行");
  await settled();
  return app;
};

/** The middle of the text of `selector` in the pane that shows `name`: its box may be wider. */
const onText = (name: string, selector: string) => {
  const element = paneOf(name).querySelector(selector) ?? panic(`no ${selector}`);
  const range = document.createRange();
  range.selectNodeContents(element);
  return middleOfRect(range.getBoundingClientRect());
};
const onName = (name = "茶") => onText(name, ".note-name-field");
const nameField = () =>
  paneOf("茶").querySelector<HTMLElement>(".note-name-field") ?? panic("no name");
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(2);
};
/** Has the note 茶 begin to be renamed to 紅茶, its file not moved until `finish`. */
const renameSlowly = async (vault: MemoryVault) => {
  const [asked, held] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const { moveFile } = vault;
  Object.assign(vault, {
    moveFile: async (...args: Parameters<Vault["moveFile"]>) => {
      asked.resolve();
      await held.promise;
      return moveFile(...args);
    },
  });
  await renameRow("茶", "紅茶.md");
  await asked.promise;
  return { finish: () => held.resolve() };
};
const only = () => {
  const { cards, blocks } = board();
  // From far out it is a block, and with the focus on it a card too.
  const [card, ...others] = cards.length === 0 ? blocks : cards;
  expect(others).toEqual([]);
  return card ?? panic("no card");
};

describe("a note's name dragged onto a canvas beside", () => {
  test("is a card where it is let go, selected, the canvas in use; undone in one step, the note as it was", async () => {
    const { vault, clock } = await open();
    const note = textIn("茶");
    const to = inBoard(-50, 100);
    await mouse.drag(onName(), to, {
      before: async () => {
        await settled();
        expect(board()).toMatchObject({
          gesture: "adding",
          drag: { kind: "adding", adds: { file: "圖/茶.md" }, accepted: true },
          cards: [],
        });
      },
    });
    await settled();
    near(middleOfRect(only().rect), to);
    expect(board()).toMatchObject({ selected: [only().id], gesture: "idle", drag: undefined });
    await expect.poll(shown).toEqual(["「板.canvas」", "茶"]);
    expect(document.activeElement?.getAttribute("data-card")).toBe(only().id);
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"file":"圖/茶.md"');
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(() => board().cards).toEqual([]);
    expect(board().canUndo).toBe(false);
    expect(textIn("茶")).toBe(note);
    expect(nameField().textContent).toBe("茶");
  });

  test.for([0.05, 0.3, 0.8, 2])("is where it is let go at a zoom of %s", async (zoom) => {
    await open({ x: 0, y: 0, zoom });
    const { pane: box } = board();
    const to = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.4 };
    await mouse.drag(onName(), to, {
      before: async () => {
        await settled();
        const preview = board().drag?.adds?.rect ?? panic("no preview");
        near(middleOfRect(preview), to);
        expect(preview.width).toBeCloseTo(400 * zoom, 0);
      },
    });
    await settled();
    near(middleOfRect(only().rect), to);
  });

  test("so it is in a pane of another width", async () => {
    await open();
    await userEvent.click(page.getByRole("separator", { name: "窗格寬度" }));
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}");
    await settled();
    const to = inBoard(-100, 250);
    await mouse.drag(onName(), to);
    await settled();
    const { rect } = only();
    near(middleOfRect(rect), to);
    expect(rect.width).toBe(400);
  });

  test("from the name in the top bar, once that on the page has scrolled away", async () => {
    await open();
    paneOf("茶").scrollTop = 600;
    await expect
      .poll(() => paneOf("茶").querySelector('[data-note-name="shown"] .breadcrumb-name'))
      .not.toBeNull();
    const to = inBoard(-50, 100);
    await mouse.drag(onText("茶", ".breadcrumb-name"), to);
    await settled();
    near(middleOfRect(only().rect), to);
    expect(only().name).toContain("茶");
    expect(paneOf("茶").scrollTop).toBe(600);
  });

  test("a main note's title is that note's", async () => {
    const { vault, clock } = await open();
    await userEvent.click(treeRow("旅行"));
    await userEvent.click(treeRow("README"));
    await expect.poll(() => paneOf("去旅行").querySelector(".main-note-title")).not.toBeNull();
    const to = inBoard(-50, 100);
    await mouse.drag(onText("去旅行", ".main-note-title"), to);
    await settled();
    near(middleOfRect(only().rect), to);
    expect(paneOf("去旅行").querySelector("textarea, .main-note-line input")).toBeNull();
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"file":"旅行/README.md"');
  });

  test("Escape, and letting go beside the canvas, call it off, and rename nothing", async () => {
    await open();
    const from = onName();
    const over = inBoard(-50, 100);
    const calledOff = async () => {
      await settled();
      expect(board()).toMatchObject({ gesture: "idle", drag: undefined, cards: [] });
      expect(document.querySelector(".canvas-carried")).toBeNull();
      expect(document.activeElement).not.toBe(nameField());
      expect(getSelection()?.toString()).toBe("");
    };
    await mouse.drag(from, over, {
      before: async () => {
        await userEvent.keyboard("{Escape}");
        await expect.poll(() => board().gesture).toBe("idle");
      },
    });
    await calledOff();
    const beside = middleOfRect(editorIn("茶").getBoundingClientRect());
    for (const to of [from, { x: from.x, y: beside.y }]) {
      await mouse.drag(from, to, {
        via: [over],
        before: () => userEvent.keyboard("{Escape}"),
      });
      await calledOff();
    }
    await mouse.drag(
      from,
      { x: from.x, y: from.y + 200 },
      {
        via: [over],
        before: async () => {
          await settled();
          expect(board().drag).toMatchObject({ kind: "adding", accepted: false });
        },
      },
    );
    await calledOff();
  });

  test("renamed on the way, it is the card of the file where it is now", async () => {
    const { vault, clock } = await open();
    const { finish } = await renameSlowly(vault);
    await mouse.drag(onName("紅茶"), inBoard(-50, 100), {
      before: async () => {
        finish();
        await expect.poll(() => board().drag?.adds?.file).toBe("圖/紅茶.md");
      },
    });
    await settled();
    expect(only().name).toContain("紅茶");
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"file":"圖/紅茶.md"');
  });

  test("deleted on the way, it is called off", async () => {
    const { vault } = await open();
    await mouse.drag(onName(), inBoard(-50, 100), {
      before: async () => {
        await expect.poll(() => board().gesture).toBe("adding");
        vault.deleteOutside("圖/茶.md");
        comeBack();
        await expect.poll(() => board().gesture).toBe("idle");
        await expect.poll(() => document.documentElement.dataset["carrying"]).toBeUndefined();
      },
    });
    await settled();
    expect(board()).toMatchObject({ cards: [], canUndo: false });
  });

  test("a dialog opened on the way calls it off: nothing is added under it", async () => {
    await open();
    await mouse.drag(onName(), inBoard(-50, 100), {
      before: async () => {
        await openCommandPalette();
        await expect.poll(() => board().gesture).toBe("idle");
      },
    });
    await settled();
    expect(board()).toMatchObject({ cards: [], canUndo: false });
    await expect.element(page.getByRole("dialog", { name: "命令面板" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
  });

  test("not dragged far, it is a click, which edits the name there", async () => {
    await open();
    const from = onName();
    await mouse.drag(from, { x: from.x + 3, y: from.y });
    await expect.poll(() => document.activeElement).toBe(nameField());
    expect(board()).toMatchObject({ gesture: "idle", drag: undefined, cards: [] });
    await userEvent.keyboard("{End}葉");
    expect(nameField().textContent).toBe("茶葉");
    await userEvent.keyboard("{Escape}");
  });

  test("while the name is edited, a drag selects in it", async () => {
    await open();
    const { x, y } = onName();
    await mouse.click(x, y);
    await expect.poll(() => document.activeElement).toBe(nameField());
    const { left, right } = nameField().getBoundingClientRect();
    await mouse.drag(
      { x: left + 1, y },
      { x: Math.min(right - 1, x + 60), y },
      {
        before: () => expect(board().gesture).toBe("idle"),
      },
    );
    await expect.poll(() => getSelection()?.toString()).toBe("茶");
    expect(document.activeElement).toBe(nameField());
  });

  test("the title of a main note clicked is edited", async () => {
    await open();
    await userEvent.click(treeRow("旅行"));
    await userEvent.click(treeRow("README"));
    await expect.poll(() => paneOf("去旅行").querySelector(".main-note-title")).not.toBeNull();
    const { x, y } = onText("去旅行", ".main-note-title");
    await mouse.click(x, y);
    await expect
      .poll(() =>
        document.activeElement?.closest(".main-note-line")?.contains(document.activeElement),
      )
      .toBe(true);
    expect(paneOf("去旅行").querySelector("button.main-note-title")).toBeNull();
  });
});

describe("with two canvases side by side", () => {
  const other = () => inPane(paneOf("另一張.canvas"), canvasSnapshot);
  const inOther = (x: number, y: number) =>
    inPane(paneOf("另一張.canvas"), () => toClient({ x, y }));
  /** 板 and 另一張, the second at half the size, and with `note` the note 茶 on the right of both. */
  const openBoth = async (note: boolean) => {
    localStorage.setItem(
      "kushi-canvas-place:筆記庫:圖/另一張.canvas",
      JSON.stringify({ x: 0, y: 0, zoom: 0.5 }),
    );
    const app = await openCanvas(vaultWith(BOARD, files), { place: { x: 0, y: 0, zoom: 0.25 } });
    await clickBeside(treeRow("另一張.canvas"));
    if (note) await clickBeside(treeRow("茶"));
    await expect
      .poll(shown)
      .toEqual(
        note ? ["板.canvas", "另一張.canvas", "「茶」"] : ["板.canvas", "「另一張.canvas」"],
      );
    await expect.poll(() => other().allowed).toBe("all");
    return app;
  };

  test("a name is added to the one it is let go on, shown at the zoom of the one under it", async () => {
    await openBoth(true);
    const to = inBoard(400, 800);
    await expect.poll(() => textIn("茶")).toContain("第 1 行");
    await mouse.drag(onName(), to, {
      via: [inOther(300, 600)],
      before: async () => {
        await settled();
        expect(board().drag?.adds?.rect.width).toBeCloseTo(100, 0);
        expect(other()).toMatchObject({ gesture: "idle", drag: undefined });
        expect(document.querySelectorAll(".canvas-carried")).toHaveLength(1);
      },
    });
    await settled();
    near(middleOfRect(only().rect), to);
    expect(other()).toMatchObject({ cards: [], canUndo: false });
    await expect.poll(shown).toEqual(["「板.canvas」", "另一張.canvas", "茶"]);
    await mouse.drag(onName(), inOther(300, 600), {
      before: async () => {
        await settled();
        expect(other().drag?.adds?.rect.width).toBeCloseTo(200, 0);
      },
    });
    await expect.poll(() => other().cards).toHaveLength(1);
    expect(board().cards).toHaveLength(1);
    await expect.poll(shown).toEqual(["板.canvas", "「另一張.canvas」", "茶"]);
  });

  test("so it is from the sidebar, whichever is in use", async () => {
    await openBoth(false);
    const row = () => middleOfRect(treeRow("茶").element().getBoundingClientRect());
    await mouse.drag(row(), inBoard(400, 800), { via: [inOther(300, 600), inBoard(400, 700)] });
    await expect.poll(() => board().cards).toHaveLength(1);
    expect(other()).toMatchObject({ cards: [], canUndo: false });
    await expect.poll(shown).toEqual(["「板.canvas」", "另一張.canvas"]);
    await mouse.drag(row(), inOther(300, 600));
    await expect.poll(() => other().cards).toHaveLength(1);
    expect(board().cards).toHaveLength(1);
  });

  test("Escape over the second leaves nothing on either", async () => {
    await openBoth(false);
    const row = middleOfRect(treeRow("茶").element().getBoundingClientRect());
    await mouse.drag(row, inOther(300, 600), {
      via: [inBoard(400, 800)],
      before: async () => {
        await expect.poll(() => other().gesture).toBe("adding");
        await userEvent.keyboard("{Escape}");
        await expect.poll(() => other().gesture).toBe("idle");
      },
    });
    await settled();
    expect([board().cards, other().cards]).toEqual([[], []]);
    expect(shown()).toEqual(["板.canvas", "「另一張.canvas」"]);
  });

  test("a row renamed on the way is the file where it is now, on the other one too", async () => {
    const { vault, clock } = await openBoth(false);
    const { finish } = await renameSlowly(vault);
    // By its new name already, though not there yet.
    const row = middleOfRect(treeRow("紅茶 正在改名…").element().getBoundingClientRect());
    await mouse.drag(row, inOther(300, 600), {
      before: async () => {
        finish();
        await expect.poll(() => other().drag?.adds?.file).toBe("圖/紅茶.md");
        await expect.element(treeRow("紅茶")).toBeVisible();
        const { x, y } = inBoard(400, 800);
        await mouse.move(x, y, 4);
        await expect.poll(() => board().drag?.adds?.file).toBe("圖/紅茶.md");
        await mouse.up(x, y);
      },
    });
    await expect.poll(() => board().cards).toHaveLength(1);
    expect(other().cards).toEqual([]);
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"file":"圖/紅茶.md"');
  });

  test("a row deleted on the way is not added, nor one let go under a dialog", async () => {
    const { vault } = await openBoth(false);
    const row = middleOfRect(treeRow("茶").element().getBoundingClientRect());
    await mouse.drag(row, inOther(300, 600), {
      before: async () => {
        await openCommandPalette();
        await expect.poll(() => other().gesture).toBe("idle");
      },
    });
    await userEvent.keyboard("{Escape}");
    await mouse.drag(row, inOther(300, 600), {
      before: async () => {
        await expect.poll(() => other().gesture).toBe("adding");
        vault.deleteOutside("圖/茶.md");
        comeBack();
        await expect.poll(() => other().gesture).toBe("idle");
      },
    });
    await settled();
    expect([board().cards, other().cards]).toEqual([[], []]);
  });

  test("one there is no room for takes nothing, wherever the pointer goes", async () => {
    const { vault, clock } = await openBoth(false);
    const [before, otherBefore] = [vault.textOf(BOARD_PATH), vault.textOf("圖/另一張.canvas")];
    await page.viewport(720, 800);
    await expect.poll(shown).toEqual(["「另一張.canvas」"]);
    const row = middleOfRect(treeRow("茶").element().getBoundingClientRect());
    await mouse.drag(row, { x: 0, y: 0 });
    await mouse.drag(row, { x: row.x, y: row.y + 200 }, { via: [{ x: 0, y: 0 }] });
    clock.advance(3000);
    await settled();
    expect(vault.textOf(BOARD_PATH)).toBe(before);
    expect(vault.textOf("圖/另一張.canvas")).toBe(otherBefore);
    await mouse.drag(row, inOther(100, 600), { via: [{ x: 0, y: 0 }] });
    await expect.poll(() => other().cards).toHaveLength(1);
    await showOnComputer();
    await expect.poll(shown).toEqual(["板.canvas", "「另一張.canvas」"]);
    expect(board().cards).toEqual([]);
  });

  test("one hidden on the way takes nothing", async () => {
    await openBoth(false);
    const row = middleOfRect(treeRow("茶").element().getBoundingClientRect());
    const over = inBoard(400, 800);
    await mouse.drag(
      row,
      { x: row.x, y: row.y + 1 },
      {
        via: [over],
        before: async () => {
          await mouse.move(over.x, over.y);
          await expect.poll(() => board().gesture).toBe("adding");
          await page.viewport(720, 800);
          await expect.poll(shown).toEqual(["「另一張.canvas」"]);
          // Where the hidden one would count it as in the middle of it.
          await mouse.up(200, 300);
        },
      },
    );
    await showOnComputer();
    await expect.poll(shown).toEqual(["板.canvas", "「另一張.canvas」"]);
    expect([board().cards, other().cards]).toEqual([[], []]);
  });

  test("a canvas's own name is dragged onto the other, and not onto itself", async () => {
    await openBoth(false);
    const from = onText("另一張.canvas", ".breadcrumb-name");
    await mouse.drag(from, inOther(300, 600), {
      before: () => expect(other().gesture).not.toBe("adding"),
    });
    await mouse.drag(from, inBoard(400, 800));
    await expect.poll(() => board().cards).toHaveLength(1);
    expect(other().cards).toEqual([]);
  });
});

test("with no canvas there is room for, a drag from the name selects as ever", async () => {
  await open();
  await page.viewport(720, 800);
  await expect.poll(shown).toEqual(["「茶」"]);
  const { left, bottom, top } = nameField().getBoundingClientRect();
  const y = (top + bottom) / 2;
  await mouse.drag({ x: left + 1, y }, { x: left + 200, y });
  await expect.poll(() => document.activeElement).toBe(nameField());
  expect(getSelection()?.toString()).toBe("茶");
  await showOnPhone();
});
