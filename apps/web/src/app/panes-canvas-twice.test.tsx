// One canvas (白板) in two panes (窗格): its contents, the steps to undo and
// its saving are one; the place, the zoom and what is selected each pane's own.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { SIZE_LIMITS } from "@kushi/core/sync/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  BOARD_PATH,
  middleOf,
  openCanvas,
  paste,
  screenshot,
  vaultWith,
} from "./canvas-testing.ts";
import { panesOnScreen } from "./canvas/canvas-on-screen.ts";
import { canvasSnapshot, inPane, settled, toClient } from "./canvas/snapshot.ts";
import { forAWhile, clickBeside, panes, renameRow, shown, treeRow } from "./panes-testing.ts";
import {
  addressOf,
  comeBack,
  runInPalette,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import { commit, compose } from "./typing-testing.ts";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const node = (id: string, x: number) => ({
  id,
  type: "text",
  text: id,
  x,
  y: 0,
  width: 160,
  height: 100,
});
const BOARD = { nodes: [node("甲", 0), node("乙", 200)], edges: [] };

/** The pane that is `index` from the left. */
const at = (index: number): HTMLElement => panes()[index] ?? panic(`no pane ${index}`);
const seenIn = (index: number) => inPane(at(index), canvasSnapshot);
const xOf = (index: number, id: string) => {
  const { cards, view, pane } = seenIn(index);
  const { x } = cards.find((card) => card.id === id)?.rect ?? panic(`no card ${id}`);
  return Math.round((x - pane.x) / view.zoom + view.x);
};
const idsIn = (index: number) => seenIn(index).cards.map(({ id }) => id);
const pressIn = async (index: number, id: string) => {
  const { x, y } = inPane(at(index), () => middleOf(id));
  await mouse.click(x, y);
  await expect.poll(() => seenIn(index).selected).toEqual([id]);
};
/** The canvas in `pane`, to do to it what no press or key does alone. */
const paneIn = (pane: HTMLElement) =>
  panesOnScreen().find(({ element }) => pane.contains(element)) ?? panic("no canvas there");
/** Has the pane be the one in use, with what is selected there as it was. */
const goTo = (index: number) =>
  at(index).querySelector<HTMLElement>(".canvas-pane")?.focus({ preventScroll: true });
const menuOf = (index: number) =>
  page.elementLocator(at(index)).getByRole("button", { name: "這個 Canvas 的選單" });
const choose = async (index: number, item: string) => {
  await userEvent.click(menuOf(index));
  await userEvent.click(page.getByRole("menuitem", { name: item, exact: true }));
};

/** The canvas in two panes, the one on the right in use. */
const openTwice = async (nodes: readonly object[] = BOARD.nodes) => {
  const files = { "圖/茶.md": "茶\n", "圖/杯.md": "" };
  const app = await openCanvas(vaultWith({ ...BOARD, nodes }, files), {
    place: { x: -40, y: -200, zoom: 1 },
  });
  await choose(0, "向右分割");
  await expect.poll(shown).toEqual(["板.canvas", "「板.canvas」"]);
  await expect.poll(() => idsIn(1)).toEqual(["甲", "乙"]);
  await settled();
  return app;
};

describe("one canvas in two panes", () => {
  test("starts where the first is; each has its own place, zoom and selection", async () => {
    await openTwice();
    expect(seenIn(1).view).toEqual({ x: -40, y: -200, zoom: 1 });
    await pressIn(0, "甲");
    await pressIn(1, "乙");
    const { x, y } = inPane(at(1), () => toClient({ x: 100, y: 200 }));
    await mouse.wheel(x, y, 30, 50);
    await mouse.wheel(x, y, 0, -100, ["Control"]);
    await settled();
    expect(seenIn(1).view.zoom).toBeGreaterThan(1);
    expect(seenIn(0)).toMatchObject({ view: { x: -40, y: -200, zoom: 1 }, selected: ["甲"] });
    expect(seenIn(1).selected).toEqual(["乙"]);
  });

  test("what is dragged in one is in the other once let go, and either undoes it", async () => {
    const { vault, clock } = await openTwice();
    const from = inPane(at(1), () => middleOf("甲"));
    await mouse.drag(
      from,
      { x: from.x, y: from.y + 150 },
      {
        before: async () => {
          await settled();
          expect(seenIn(1).gesture).toBe("moving");
          expect(seenIn(0)).toMatchObject({ gesture: "idle", drag: undefined, canUndo: false });
          expect(inPane(at(0), () => middleOf("甲").y)).toBeLessThan(from.y + 5);
        },
      },
    );
    await expect
      .poll(() => Math.round(inPane(at(0), () => middleOf("甲").y)))
      .toBe(Math.round(from.y + 150));
    expect(seenIn(0)).toMatchObject({ canUndo: true, selected: [] });
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"y":150');
    await pressIn(0, "乙");
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect
      .poll(() => Math.round(inPane(at(1), () => middleOf("甲").y)))
      .toBe(Math.round(from.y));
    expect(seenIn(1)).toMatchObject({ canUndo: false, canRedo: true, selected: ["甲"] });
  });

  test("moving, zooming and dragging in one draw nothing in the other", async () => {
    await openTwice();
    // Where the mouse was last, a name could be shown; the first look at both is over.
    const from = inPane(at(1), () => middleOf("甲"));
    await mouse.move(from.x, from.y);
    await settled();
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => changes.push(...records));
    const other = at(0).querySelector(".canvas-page") ?? panic("no canvas");
    observer.observe(other, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
    await mouse.wheel(from.x, from.y, 40, 60);
    await mouse.wheel(from.x, from.y, 0, -100, ["Control"]);
    await settled();
    const { x, y } = inPane(at(1), () => middleOf("甲"));
    await mouse.drag(
      { x, y },
      { x: x + 80, y: y + 90 },
      {
        before: async () => {
          await settled();
          expect(seenIn(1).gesture).toBe("moving");
          changes.push(...observer.takeRecords());
          expect(changes).toEqual([]);
        },
      },
    );
    await settled();
    changes.push(...observer.takeRecords());
    observer.disconnect();
    expect(changes.length).toBeGreaterThan(0);
  });

  test("changed in both by turns, it is saved as one, with no copy", async () => {
    const { vault, clock } = await openTwice();
    const save = vi.spyOn(vault, "writeNote");
    await pressIn(0, "甲");
    await userEvent.keyboard("{ArrowRight}");
    await pressIn(1, "乙");
    await userEvent.keyboard("{ArrowRight}");
    expect([xOf(0, "甲"), xOf(1, "甲"), xOf(0, "乙"), xOf(1, "乙")]).toEqual([20, 20, 220, 220]);
    expect([seenIn(0).unsaved, seenIn(1).unsaved]).toEqual([true, true]);
    clock.advance(3000);
    await expect.poll(() => seenIn(0).unsaved).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
    goTo(0);
    await expect.poll(shown).toEqual(["「板.canvas」", "板.canvas"]);
    await userEvent.keyboard("{Delete}");
    await expect.poll(() => idsIn(1)).toEqual(["乙"]);
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).not.toContain("甲");
    expect(save).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll('[data-entry-path$=".canvas"]')).toHaveLength(1);
    expect(textsOf(".notice")).toEqual([]);
  });

  test("what is typed in a card is in the other, where the card goes on being written in", async () => {
    await openTwice();
    const { x, y } = inPane(at(1), () => middleOf("甲"));
    await mouse.doubleClick(x, y);
    await expect.poll(() => seenIn(1).writing?.card).toBe("甲");
    await userEvent.keyboard("{ControlOrMeta>}{End}{/ControlOrMeta}改");
    const textOf = () => at(0).querySelector('[data-card="甲"]')?.textContent;
    await expect.poll(textOf).toBe("甲改");
    expect(seenIn(0).writing).toBeUndefined();
    await userEvent.keyboard("過");
    await expect.poll(textOf).toBe("甲改過");
    expect(seenIn(1).writing?.card).toBe("甲");
    await pressIn(0, "乙");
    await expect.poll(() => seenIn(1).writing).toBeUndefined();
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(textOf).toBe("甲");
  });

  test("double-clicked in a card scrolled there, the caret is on that line", async () => {
    const long = Array.from({ length: 40 }, (_, line) => `第 ${line} 行`).join("\n");
    await openTwice([{ ...node("甲", 0), text: long, height: 200 }, node("乙", 200)]);
    await pressIn(1, "甲");
    const { x, y } = inPane(at(1), () => middleOf("甲"));
    await mouse.wheel(x, y, 0, 400);
    const body = at(1).querySelector('[data-card="甲"] > .canvas-card-body') ?? panic("no body");
    await expect.poll(() => body.scrollTop).toBeGreaterThan(300);
    // Or the click that selected it, just before, would make the double click three.
    await pressIn(1, "乙");
    await settled();
    const line = Array.from(body.querySelectorAll(".kushi-line")).findIndex((each) => {
      const { top, bottom } = each.getBoundingClientRect();
      return top <= y && y < bottom;
    });
    expect(line).toBeGreaterThan(5);
    await mouse.doubleClick(x, y);
    await expect.poll(() => seenIn(1).writing?.card).toBe("甲");
    await expect.poll(() => seenIn(1).writing?.editor.selection?.focus.line).toBe(line);
  });

  test("the keys, the arrows and what finds a card are for the pane in use alone", async () => {
    await openTwice();
    await pressIn(0, "甲");
    await pressIn(1, "甲");
    const before = seenIn(0);
    await userEvent.keyboard("{Escape}{ArrowRight}{ArrowDown}");
    await settled();
    expect(seenIn(1).view).not.toEqual(before.view);
    expect(seenIn(0)).toMatchObject({ view: before.view, selected: ["甲"] });
    await userEvent.keyboard("{ControlOrMeta>}f{/ControlOrMeta}");
    await expect.poll(() => seenIn(1).find.open).toBe(true);
    expect(seenIn(0).find.open).toBe(false);
    await userEvent.keyboard("{Escape}");
  });

  test("changed elsewhere, both have what the file has now", async () => {
    const { vault } = await openTwice();
    vault.writeOutside(BOARD_PATH, JSON.stringify({ nodes: [node("丙", 0)] }));
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => [idsIn(0), idsIn(1)]).toEqual([["丙"], ["丙"]]);
  });

  test("one closed, or gone on to a note, the other goes on, and is saved", async () => {
    const { vault, clock } = await openTwice();
    await pressIn(1, "乙");
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(treeRow("茶"));
    await expect.poll(shown).toEqual(["板.canvas", "「茶」"]);
    await expect.poll(() => xOf(0, "乙")).toBe(220);
    await pressIn(0, "乙");
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => xOf(0, "乙")).toBe(240);
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"x":240');
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(treeRow("杯"));
    await expect.poll(shown).toEqual(["「杯」", "茶"]);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"x":260');
  });

  test("an image pasted in one closed before it is stored is put on it in the other", async () => {
    const { vault } = await openTwice();
    const held = Promise.withResolvers<void>();
    const create = vault.createFile;
    vi.spyOn(vault, "createFile").mockImplementation(async (...told) => {
      await held.promise;
      return create(...told);
    });
    await pressIn(0, "乙");
    await pressIn(1, "甲");
    paste(screenshot());
    await userEvent.click(at(1).querySelector('[aria-label="關閉這一格"]') ?? panic("no ✕"));
    await expect.poll(shown).toEqual(["「板.canvas」"]);
    held.resolve();
    await expect.poll(() => seenIn(0).cards).toHaveLength(3);
    // The person is elsewhere by now.
    expect(seenIn(0)).toMatchObject({ selected: ["乙"], canUndo: true });
    expect(textsOf(".notice")).toEqual([]);
  });

  test("a pane that comes back to it is where it was there", async () => {
    await openTwice();
    const { x, y } = inPane(at(1), () => toClient({ x: 100, y: 200 }));
    await mouse.wheel(x, y, 30, 50);
    await settled();
    const { view } = seenIn(1);
    await userEvent.click(treeRow("茶"));
    await expect.poll(shown).toEqual(["板.canvas", "「茶」"]);
    const first = inPane(at(0), () => toClient({ x: 100, y: 200 }));
    await mouse.wheel(first.x, first.y, 0, 90);
    await userEvent.click(treeRow("板.canvas"));
    await expect.poll(shown).toEqual(["板.canvas", "「板.canvas」"]);
    await expect.poll(() => idsIn(1)).toEqual(["甲", "乙"]);
    expect(seenIn(1).view).toEqual(view);
    expect(seenIn(0).view).not.toEqual(view);
  });

  test("kushiDevCanvas is about the one in use", async () => {
    await openTwice();
    await pressIn(0, "甲");
    await expect.poll(() => globalThis.kushiDevCanvas?.snapshot().selected).toEqual(["甲"]);
    await pressIn(1, "乙");
    await expect.poll(() => globalThis.kushiDevCanvas?.snapshot().selected).toEqual(["乙"]);
  });
});

test("a note renamed while a card is written in: the editor goes on, and both link to the new name", async () => {
  const linking = { ...node("甲", 0), text: "[[茶]]" };
  const { vault, clock } = await openTwice([linking, node("乙", 200)]);
  const { moveFile } = vault;
  const held = Promise.withResolvers<void>();
  const asked = vi.fn<() => void>();
  Object.assign(vault, {
    moveFile: async (...given: Parameters<typeof moveFile>) => {
      asked();
      await held.promise;
      return moveFile(...given);
    },
  });
  await renameRow("茶", "紅茶.md");
  await expect.poll(() => asked.mock.calls).toHaveLength(1);
  const { x, y } = inPane(at(1), () => middleOf("甲"));
  await mouse.doubleClick(x, y);
  await expect.poll(() => seenIn(1).writing?.card).toBe("甲");
  await userEvent.keyboard("{ControlOrMeta>}{End}{/ControlOrMeta}新");
  const editor = document.activeElement;
  held.resolve();
  const linkIn = () => at(0).querySelector('[data-card="甲"]')?.textContent;
  await expect.poll(linkIn).toBe("[[紅茶]]新");
  await userEvent.keyboard("字");
  await expect.poll(linkIn).toBe("[[紅茶]]新字");
  expect(document.activeElement).toBe(editor);
  await userEvent.keyboard("{Escape}");
  clock.advance(3000);
  await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"text":"[[紅茶]]新字"');
  await pressIn(0, "乙");
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  await expect.poll(linkIn).toBe("[[紅茶]]");
});

describe.runIf(inChromium)("with a word being composed in a card of one", () => {
  /** 甲 written in in the pane on the right, 「注ㄧㄣ」 at the end of its text on the way. */
  const openComposing = async () => {
    const app = await openTwice();
    const { x, y } = inPane(at(1), () => middleOf("甲"));
    await mouse.doubleClick(x, y);
    await expect.poll(() => seenIn(1).writing?.card).toBe("甲");
    await userEvent.keyboard("{ControlOrMeta>}{End}{/ControlOrMeta}");
    await compose("注ㄧㄣ");
    await expect.poll(() => seenIn(1).writing?.editor.composing).toBe(true);
    return app;
  };
  const textOf = (index: number) =>
    at(index).querySelector('[data-card="甲"] .kushi-line')?.textContent;

  test("the other closed, it goes on, and is saved", async () => {
    const { vault, clock } = await openComposing();
    const editor = document.activeElement;
    await userEvent.click(at(0).querySelector('[aria-label="關閉這一格"]') ?? panic("no ✕"));
    await expect.poll(shown).toEqual(["「板.canvas」"]);
    await expect.poll(() => seenIn(0).writing?.card).toBe("甲");
    await expect.poll(() => document.activeElement).toBe(editor);
    await userEvent.keyboard("好");
    await expect.poll(() => seenIn(0).writing?.editor.composing).toBe(false);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => textOf(0)).toBe("甲注ㄧㄣ好");
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"text":"甲注ㄧㄣ好"');
    expect(textsOf(".notice")).toEqual([]);
  });

  test("closed by the command, too, and what is composed goes on as it is", async () => {
    await openComposing();
    // As a menu's item does it, with nothing pressed.
    const close = at(0).querySelector<HTMLElement>('[aria-label="關閉這一格"]');
    close?.click();
    await expect.poll(shown).toEqual(["「板.canvas」"]);
    expect(seenIn(0).writing?.editor.composing).toBe(true);
    await commit("注音");
    await expect.poll(() => seenIn(0).writing?.editor.composing).toBe(false);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => textOf(0)).toBe("甲注音");
  });

  test("its own closed, what is composed is kept in the other", async () => {
    const { vault, clock } = await openComposing();
    at(1).querySelector<HTMLElement>('[aria-label="關閉這一格"]')?.click();
    await expect.poll(shown).toEqual(["「板.canvas」"]);
    await expect.poll(() => textOf(0)).toBe("甲注ㄧㄣ");
    expect(seenIn(0)).toMatchObject({ canUndo: true, writing: undefined });
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"text":"甲注ㄧㄣ"');
  });

  test("changed elsewhere, it goes on, and then both have what the file has", async () => {
    const { vault } = await openComposing();
    vault.writeOutside(BOARD_PATH, JSON.stringify({ nodes: [node("甲", 0), node("丙", 200)] }));
    comeBack();
    await settled();
    expect(seenIn(1).writing?.editor.composing).toBe(true);
    // The other has neither the word on its way nor the change it waits for.
    expect(textOf(0)).toBe("甲");
    expect(idsIn(0)).toEqual(["甲", "乙"]);
    await compose("");
    await expect
      .poll(() => [idsIn(0), idsIn(1)])
      .toEqual([
        ["甲", "丙"],
        ["甲", "丙"],
      ]);
    expect(seenIn(1).writing?.card).toBe("甲");
  });

  test("changed elsewhere, and the word kept: both versions are, once, and both panes show the file's", async () => {
    const { vault, clock } = await openComposing();
    vault.writeOutside(BOARD_PATH, JSON.stringify({ nodes: [node("甲", 0), node("丙", 200)] }));
    comeBack();
    await settled();
    await commit("注音");
    await expect.poll(() => textOf(0)).toBe("甲注音");
    clock.advance(3000);
    await expect
      .poll(() => [idsIn(0), idsIn(1)])
      .toEqual([
        ["甲", "丙"],
        ["甲", "丙"],
      ]);
    await expect.poll(() => [textOf(0), textOf(1)]).toEqual(["甲", "甲"]);
    expect(textsOf(".notice")).toHaveLength(1);
    const copies = Array.from(
      document.querySelectorAll<HTMLElement>('[data-entry-path$=".canvas"]'),
      ({ dataset }) => dataset["entryPath"] ?? "",
    ).filter((path) => path !== BOARD_PATH);
    expect(copies).toHaveLength(1);
    expect(vault.textOf(copies[0] ?? "")).toContain("甲注音");
  });

  test("the card deleted in the other, the word goes with it, and undo there brings it back", async () => {
    const { vault, clock } = await openComposing();
    // A press there ends the writing first, with what was composed kept.
    await pressIn(0, "甲");
    expect(seenIn(1).writing).toBeUndefined();
    await expect.poll(() => textOf(0)).toBe("甲注ㄧㄣ");
    await userEvent.keyboard("{Delete}");
    await expect.poll(() => [idsIn(0), idsIn(1)]).toEqual([["乙"], ["乙"]]);
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(() => [textOf(0), textOf(1)]).toEqual(["甲注ㄧㄣ", "甲注ㄧㄣ"]);
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"text":"甲注ㄧㄣ"');
  });

  test("the card deleted under it, by no press, takes the editor away and breaks nothing", async () => {
    const { vault, clock } = await openComposing();
    const { store } = paneIn(at(0));
    store.send({ type: "edit", edits: [{ type: "removeNode", id: "甲" }] });
    await expect.poll(() => [idsIn(0), idsIn(1)]).toEqual([["乙"], ["乙"]]);
    expect(seenIn(1).writing).toBeUndefined();
    await userEvent.keyboard("字");
    await settled();
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).not.toContain("甲");
    expect([seenIn(0).unsaved, seenIn(1).unsaved]).toEqual([false, false]);
    goTo(0);
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect
      .poll(() => [idsIn(0), idsIn(1)])
      .toEqual([
        ["甲", "乙"],
        ["甲", "乙"],
      ]);
  });
});

describe("one canvas in two panes that cannot be saved", () => {
  const notices = () => textsOf(".notice");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const move = async (index: number, id: string) => {
    await pressIn(index, id);
    await userEvent.keyboard("{ArrowRight}");
  };
  /** Its file deleted by another program, with a change of each pane not written yet. */
  const openGone = async () => {
    const app = await openTwice();
    await move(0, "甲");
    await move(1, "乙");
    app.vault.deleteOutside(BOARD_PATH);
    app.clock.advance(3000);
    await expect.poll(notices).toEqual([expect.stringContaining("存回原處")]);
    return app;
  };

  test("gone: one notice asks; 存回原處 has it back from both, and both go on", async () => {
    const { vault, clock } = await openGone();
    for (const index of [0, 1]) {
      expect(seenIn(index)).toMatchObject({ allowed: "all", unsaved: true });
      expect(xOf(index, "甲")).toBe(20);
    }
    await userEvent.click(button("存回原處"));
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"x":220');
    expect(vault.textOf(BOARD_PATH)).toContain('"x":20,');
    await expect.poll(notices).toEqual([]);
    await move(0, "乙");
    await expect.poll(() => [xOf(0, "乙"), xOf(1, "乙")]).toEqual([240, 240]);
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"x":240,');
  });

  test("gone: 關閉 leaves both, and nothing is written", async () => {
    const { vault, clock } = await openGone();
    await userEvent.click(button("關閉"));
    await expect.poll(() => document.querySelectorAll(".canvas-page")).toHaveLength(0);
    expect(panes()).toHaveLength(2);
    await expect.poll(notices).toEqual([]);
    clock.advance(60_000);
    // What would be written has had the time to be.
    await forAWhile();
    expect(vault.textOf(BOARD_PATH)).toBeUndefined();
  });

  test("gone with nothing to write: both say it is not there", async () => {
    const { vault } = await openTwice();
    vault.deleteOutside(BOARD_PATH);
    comeBack();
    await expect
      .poll(() => panes().map((pane) => pane.textContent.includes("找不到 Canvas")))
      .toEqual([true, true]);
    expect(notices()).toEqual([]);
  });

  test("over the size limit: one notice, and both only make it smaller, until it is", async () => {
    const board = (more: string) => [{ ...node("甲", 0), text: more }, node("乙", 200)];
    const room =
      SIZE_LIMITS.note - encodeUtf8(JSON.stringify({ nodes: board(""), edges: [] })).byteLength;
    const { vault, clock } = await openTwice(board("a".repeat(room)));
    const before = vault.textOf(BOARD_PATH);
    await move(0, "乙");
    await move(0, "甲");
    clock.advance(3000);
    await expect.poll(notices).toEqual([expect.stringContaining("上限，沒有存進去")]);
    expect(vault.textOf(BOARD_PATH)).toBe(before);
    expect([seenIn(0).allowed, seenIn(1).allowed]).toEqual(["less", "less"]);
    await pressIn(1, "甲");
    await userEvent.keyboard("{Delete}");
    await expect.poll(() => [seenIn(0).allowed, seenIn(1).allowed]).toEqual(["all", "all"]);
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).not.toContain("aaa");
    await expect.poll(notices).toEqual([]);
    expect([idsIn(0), idsIn(1)]).toEqual([["乙"], ["乙"]]);
  });

  test("a save that fails: one notice, both with the changes; 再試一次 writes them", async () => {
    const { vault, clock } = await openTwice();
    vault.failWrites(true);
    await move(0, "甲");
    await move(1, "乙");
    clock.advance(3000);
    await expect.poll(notices).toEqual([expect.stringContaining("再試一次")]);
    for (const index of [0, 1]) {
      expect([xOf(index, "甲"), xOf(index, "乙")]).toEqual([20, 220]);
      expect(seenIn(index)).toMatchObject({ allowed: "all", unsaved: true });
    }
    // Closed with it, the other still has them.
    await userEvent.click(at(1).querySelector('[aria-label="關閉這一格"]') ?? panic("no ✕"));
    await expect.poll(shown).toEqual(["「板.canvas」"]);
    expect(seenIn(0).unsaved).toBe(true);
    expect(notices()).toHaveLength(1);
    vault.failWrites(false);
    await userEvent.click(button("再試一次"));
    await expect.poll(() => vault.textOf(BOARD_PATH)).toContain('"x":220');
    await expect.poll(notices).toEqual([]);
    expect(seenIn(0).unsaved).toBe(false);
  });
});

describe("a canvas's ⋯", () => {
  test("splits, renames, moves and deletes, and prints nothing", async () => {
    await openTwice();
    await userEvent.click(menuOf(0));
    expect(textsOf('.menu:popover-open [role="menuitem"]')).toEqual([
      "向右分割",
      "改名",
      "搬移到…",
      "刪除",
    ]);
    await userEvent.keyboard("{Escape}");
  });

  test("renames it in both panes, which go on as they were", async () => {
    const { vault, clock, router } = await openTwice();
    await pressIn(1, "乙");
    await userEvent.keyboard("{ArrowRight}");
    await choose(1, "改名");
    const box = page.getByRole("textbox", { name: "新的名稱" });
    await expect.element(box).toHaveFocus();
    await userEvent.keyboard("大板");
    await userEvent.keyboard("{Enter}");
    await expect.poll(shown).toEqual(["大板.canvas", "「大板.canvas」"]);
    await expect.poll(() => addressOf(router)).toBe("/n/圖/大板.canvas");
    expect(seenIn(1)).toMatchObject({ selected: ["乙"], canUndo: true });
    goTo(1);
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => xOf(0, "乙")).toBe(240);
    clock.advance(3000);
    await expect.poll(() => vault.textOf("圖/大板.canvas")).toContain('"x":240');
    expect(vault.textOf(BOARD_PATH)).toBeUndefined();
  });

  test("a name it cannot take is said, and left alone it is as it was", async () => {
    const { vault } = await openTwice();
    await choose(1, "改名");
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}茶.md");
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("textbox", { name: "新的名稱" })).toBeInvalid();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("textbox", { name: "新的名稱" })).not.toBeInTheDocument();
    expect(vault.textOf(BOARD_PATH)).toBeDefined();
  });

  test("moves it, the dialog the note's own", async () => {
    await openTwice();
    await choose(1, "搬移到…");
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await userEvent.keyboard("{Escape}");
  });

  test("deleted, both panes have nothing chosen", async () => {
    const { vault } = await openTwice();
    await choose(1, "刪除");
    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByRole("button", { name: "刪除" })).toBeEnabled();
    await userEvent.click(dialog.getByRole("button", { name: "刪除" }));
    await expect.poll(() => vault.textOf(BOARD_PATH)).toBeUndefined();
    await expect.poll(() => document.querySelectorAll(".canvas-page")).toHaveLength(0);
  });

  test("the command palette splits it too", async () => {
    await openCanvas(vaultWith(BOARD));
    await runInPalette("向右分割");
    await expect.poll(shown).toEqual(["板.canvas", "「板.canvas」"]);
  });
});

test("on a phone a canvas a hidden pane has opens in the pane in use, and back is the page before", async () => {
  const { router } = await openCanvas(vaultWith(BOARD, { "圖/茶.md": "見 [[板.canvas]]\n" }));
  await clickBeside(treeRow("茶"));
  await expect.poll(shown).toEqual(["板.canvas", "「茶」"]);
  await showOnPhone();
  await expect.poll(shown).toEqual(["「茶」"]);
  const link = () => at(0).querySelector(".kushi-link") ?? panic("no link");
  await userEvent.click(link(), { modifiers: ["ControlOrMeta"] });
  await expect.poll(shown).toEqual(["「板.canvas」"]);
  await expect.poll(() => idsIn(0)).toContain("甲");
  expect(seenIn(0).allowed).toBe("none");
  router.history.back();
  await expect.poll(shown).toEqual(["「茶」"]);
});
