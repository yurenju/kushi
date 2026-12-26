// Editing a canvas (白板) on a computer, by the real mouse and the real keys;
// told by the canvas's snapshot and by its file (docs/agents/testing.md).
// What a drag comes to in every case is for drags.test.ts, in Node.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { BOARD_PATH, card, middleOf, openCanvas, pane, vaultWith } from "./canvas-testing.ts";
import { canvasSnapshot, rectInClient, settled, toClient } from "./canvas/snapshot.ts";
import {
  addressOf,
  emulateTouchScreen,
  openCommandPalette,
  paletteRows,
  runInPalette,
  showOnPhone,
  touchDrag,
  unmountApps,
} from "./testing.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const node = (id: string, x: number, y: number) =>
  `\t\t{"id":"${id}","type":"text","text":"${id}","x":${x},"y":${y},"width":200,"height":120}`;
const BOARD = `{
\t"nodes":[
${node("甲", 0, 0)},
${node("乙", 400, 0)},
\t\t{"id":"茶","type":"file","file":"札記/茶.md","x":0,"y":300,"width":200,"height":120}
\t],
\t"edges":[
\t\t{"id":"甲乙","fromNode":"甲","toNode":"乙"},
\t\t{"id":"乙茶","fromNode":"乙","toNode":"茶"}
\t]
}`;

/** Opened at its own size, so that a pixel on the screen is one of the canvas. */
const open = async (text = BOARD) => {
  const vault = vaultWith(text, { "札記/茶.md": "茶的內容\n" });
  return openCanvas(vault, { place: { x: -200, y: -150, zoom: 1 } });
};
const fileOf = (vault: MemoryVault) => vault.textOf(BOARD_PATH);
const placed = (id: string) =>
  canvasSnapshot().cards.find((each) => each.id === id)?.rect ?? panic(`no ${id}`);
const by = (id: string, x: number, y: number) => {
  const at = middleOf(id);
  return { x: at.x + x, y: at.y + y };
};
const click = async (id: string, keys: readonly "Shift"[] = []) => {
  const { x, y } = middleOf(id);
  await mouse.click(x, y, keys);
};
const command = navigator.platform.startsWith("Mac") ? "Meta" : "Control";
const press = (keys: string) => userEvent.keyboard(keys);

describe("dragging with the mouse", () => {
  test("moves a card: shown on the way, one change once let go, and saved after that", async () => {
    const { vault, clock } = await open();
    const from = middleOf("甲");
    await mouse.drag(from, by("甲", 60, 40), {
      before: async () => {
        await settled();
        const { drag, gesture, canUndo, unsaved, toolbar } = canvasSnapshot();
        expect(gesture).toBe("moving");
        expect(drag).toEqual({
          kind: "moving",
          ids: ["甲"],
          rects: [{ id: "甲", rect: { x: 60, y: 40, width: 200, height: 120 } }],
          accepted: true,
        });
        expect({ canUndo, unsaved, toolbar }).toEqual({
          canUndo: false,
          unsaved: false,
          toolbar: undefined,
        });
        clock.advance(60_000);
        expect(fileOf(vault)).toBe(BOARD);
      },
    });
    await settled();
    const after = canvasSnapshot();
    expect(after).toMatchObject({
      gesture: "idle",
      selected: ["甲"],
      canUndo: true,
      unsaved: true,
    });
    expect(after.drag).toBeUndefined();
    expect(after.toolbar?.buttons).toEqual(["編輯", "從 Canvas 移除"]);
    expect(fileOf(vault)).toBe(BOARD);
    clock.advance(3000);
    await expect
      .poll(() => fileOf(vault))
      .toBe(BOARD.replace('"text":"甲","x":0,"y":0', '"text":"甲","x":60,"y":40'));
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
  });

  test("moves all that is selected at once", async () => {
    await open();
    await click("甲");
    await click("乙", ["Shift"]);
    expect(canvasSnapshot().selected).toEqual(["甲", "乙"]);
    const [a, b] = [placed("甲"), placed("乙")];
    await mouse.drag(middleOf("乙"), by("乙", -30, 50));
    await settled();
    expect(placed("甲")).toEqual({ ...a, x: a.x - 30, y: a.y + 50 });
    expect(placed("乙")).toEqual({ ...b, x: b.x - 30, y: b.y + 50 });
  });

  test("resizes by a border and by a corner", async () => {
    await open();
    await click("甲");
    const { x, y, width, height } = placed("甲");
    const right = { x: x + width, y: y + height / 2 };
    await mouse.move(right.x, right.y);
    await expect.poll(() => getComputedStyle(pane().element()).cursor).toBe("ew-resize");
    await mouse.drag(
      right,
      { x: right.x + 80, y: right.y + 30 },
      {
        before: async () => {
          await settled();
          expect(canvasSnapshot().drag).toMatchObject({
            kind: "resizing",
            rects: [{ id: "甲", rect: { x: 0, y: 0, width: 280, height: 120 } }],
          });
        },
      },
    );
    await mouse.drag({ x, y }, { x: x + 500, y: y + 500 });
    await settled();
    // No smaller than the smallest, the opposite corner where it was.
    expect(placed("甲")).toEqual({ x: x + 200, y: y + 60, width: 80, height: 60 });
  });

  test("with Shift over empty canvas selects what it touches", async () => {
    await open();
    await click("茶");
    await mouse.drag(toClient({ x: 250, y: -80 }), toClient({ x: 450, y: 60 }), {
      modifiers: ["Shift"],
      before: async () => {
        await settled();
        const { drag } = canvasSnapshot();
        expect(drag?.kind).toBe("selecting");
        expect(drag?.area?.width).toBeCloseTo(200);
        expect(drag?.area?.height).toBeCloseTo(140);
      },
    });
    await settled();
    expect(canvasSnapshot().selected.toSorted()).toEqual(["乙", "茶"].toSorted());
    expect(canvasSnapshot().canUndo).toBe(false);
  });

  test("Esc calls it off, and so does letting go outside the canvas", async () => {
    const { vault, clock } = await open();
    await click("乙");
    const before = placed("甲");
    await mouse.drag(middleOf("甲"), by("甲", 90, 90), {
      before: async () => {
        await press("{Escape}");
        await settled();
        expect(canvasSnapshot()).toMatchObject({ gesture: "idle", selected: ["乙"] });
      },
    });
    const { pane: box } = canvasSnapshot();
    await mouse.drag(
      middleOf("甲"),
      { x: box.x + 200, y: box.y - 20 },
      {
        before: () => expect(canvasSnapshot().drag?.accepted).toBe(false),
      },
    );
    await settled();
    expect(placed("甲")).toEqual(before);
    expect(canvasSnapshot()).toMatchObject({ canUndo: false, unsaved: false, selected: ["乙"] });
    clock.advance(60_000);
    expect(fileOf(vault)).toBe(BOARD);
  });

  test("the right button opens nothing on the way, and the drag goes on", async () => {
    await open();
    const { x, y } = by("甲", 60, 40);
    const isGoingOn = async () => {
      await settled();
      expect(canvasSnapshot()).toMatchObject({ gesture: "moving", menu: undefined });
    };
    await mouse.drag(middleOf("甲"), by("甲", 100, 70), {
      via: [{ x, y }],
      before: async () => {
        await mouse.downRight(x, y);
        await isGoingOn();
        await mouse.upRight(x, y);
        await isGoingOn();
      },
    });
    await settled();
    expect(canvasSnapshot()).toMatchObject({ gesture: "idle", menu: undefined });
    expect(placed("甲")).toMatchObject(rectInClient("甲"));
    await press("{ControlOrMeta>}z{/ControlOrMeta}");
    expect(canvasSnapshot().canUndo).toBe(false);
  });

  test("let go while the right button is still down, it is where it was let go", async () => {
    await open();
    const before = placed("甲");
    const from = middleOf("甲");
    const to = by("甲", 60, 40);
    await mouse.down(from.x, from.y);
    await mouse.move(to.x, to.y, 4);
    await mouse.downRight(to.x, to.y);
    await mouse.up(to.x, to.y);
    await settled();
    expect(canvasSnapshot().gesture).toBe("idle");
    await mouse.upRight(to.x, to.y);
    await settled();
    expect(canvasSnapshot()).toMatchObject({ gesture: "idle", canUndo: true });
    expect(placed("甲")).toEqual({ ...before, x: before.x + 60, y: before.y + 40 });
  });

  test("Esc calls off selecting an area, with Shift held until the end", async () => {
    await open();
    await click("茶");
    await mouse.drag(toClient({ x: 250, y: -80 }), toClient({ x: 450, y: 60 }), {
      modifiers: ["Shift"],
      before: async () => {
        await settled();
        expect(canvasSnapshot()).toMatchObject({ gesture: "selecting" });
        expect(canvasSnapshot().selected).toContain("乙");
        await press("{Escape}");
        await settled();
        expect(canvasSnapshot()).toMatchObject({ gesture: "idle", selected: ["茶"] });
      },
    });
    await settled();
    expect(canvasSnapshot()).toMatchObject({ gesture: "idle", selected: ["茶"] });
  });

  test.for([[], ["Shift"], ["Alt"]] as const)(
    "Esc calls off resizing, with %s held until the end",
    async (modifiers) => {
      await open();
      await click("甲");
      const before = placed("甲");
      const corner = { x: before.x + before.width, y: before.y + before.height };
      await mouse.drag(
        corner,
        { x: corner.x + 70, y: corner.y + 50 },
        {
          modifiers,
          before: async () => {
            await settled();
            expect(canvasSnapshot().drag).toMatchObject({
              kind: "resizing",
              rects: [{ id: "甲", rect: { x: 0, y: 0, width: 270, height: 170 } }],
            });
            await press("{Escape}");
            await settled();
            expect(canvasSnapshot()).toMatchObject({ gesture: "idle", selected: ["甲"] });
          },
        },
      );
      await settled();
      expect(placed("甲")).toEqual(before);
      expect(canvasSnapshot()).toMatchObject({ canUndo: false, unsaved: false });
    },
  );

  test("the wheel moves the canvas under a card being dragged", async () => {
    await open();
    const to = by("甲", 60, 0);
    await mouse.drag(middleOf("甲"), to, {
      before: async () => {
        await mouse.wheel(to.x, to.y, 0, 100);
        await expect.poll(() => canvasSnapshot().view.y).toBeCloseTo(-50);
        await settled();
        expect(canvasSnapshot().drag?.rects[0]?.rect).toMatchObject({ x: 60, y: 100 });
        expect(middleOf("甲").x).toBeCloseTo(to.x, 0);
        expect(middleOf("甲").y).toBeCloseTo(to.y, 0);
      },
    });
  });

  test("from empty canvas still moves the canvas", async () => {
    await open();
    const { view } = canvasSnapshot();
    await mouse.drag(toClient({ x: 300, y: 250 }), toClient({ x: 330, y: 200 }));
    await settled();
    expect(canvasSnapshot().view).toMatchObject({ x: view.x - 30, y: view.y + 50 });
    expect(canvasSnapshot().canUndo).toBe(false);
  });
});

describe("with the keys", () => {
  test("everything is selected, moved, undone and done again", async () => {
    const { vault, clock } = await open();
    await press(`{${command}>}a{/${command}}`);
    expect(canvasSnapshot().selected).toEqual(["甲", "乙", "茶"]);
    await press("{ArrowRight}{ArrowRight}");
    await press("{Shift>}{ArrowDown}{/Shift}");
    clock.advance(3000);
    await expect.poll(() => fileOf(vault)).toContain('"text":"乙","x":440,"y":100');
    await press(`{${command}>}z{/${command}}`);
    clock.advance(3000);
    await expect.poll(() => fileOf(vault)).toBe(BOARD);
    expect(canvasSnapshot()).toMatchObject({ canUndo: false, canRedo: true });
    await press(`{${command}>}{Shift>}z{/Shift}{/${command}}`);
    clock.advance(3000);
    await expect.poll(() => fileOf(vault)).toContain('"text":"乙","x":440,"y":100');
  });

  test("several cards are selected and moved without the mouse", async () => {
    const { vault, clock } = await open();
    pane().element().focus();
    await press("{Tab} {Tab}{Shift>}{Enter}{/Shift}");
    expect(canvasSnapshot().selected).toEqual(["甲", "乙"]);
    await press("{Tab}{Shift>}{Enter}{Enter}{/Shift}");
    expect(canvasSnapshot().selected).toEqual(["甲", "乙"]);
    await press("{ArrowDown}");
    clock.advance(3000);
    await expect.poll(() => fileOf(vault)).toContain('"text":"甲","x":0,"y":20');
    expect(fileOf(vault)).toContain('"text":"乙","x":400,"y":20');
  });

  test("a card is resized without the mouse, one key after another as one step", async () => {
    const { vault, clock } = await open();
    pane().element().focus();
    await press("{Tab} ");
    const larger = "{ArrowRight}{ArrowRight}{ArrowDown}{ArrowLeft}";
    await press(`{${command}>}{Shift>}${larger}{/Shift}{/${command}}`);
    await settled();
    expect(placed("甲")).toMatchObject({ width: 220, height: 140 });
    clock.advance(3000);
    await expect
      .poll(() => fileOf(vault))
      .toContain('"text":"甲","x":0,"y":0,"width":220,"height":140');
    await press(`{${command}>}z{/${command}}`);
    clock.advance(3000);
    await expect.poll(() => fileOf(vault)).toBe(BOARD);
    expect(canvasSnapshot().canUndo).toBe(false);
  });

  test("Delete takes a card off with its lines; its note stays", async () => {
    const { vault, clock } = await open();
    await click("茶");
    await press("{Delete}");
    await settled();
    const { cards, edges, selected } = canvasSnapshot();
    expect(cards.map(({ id }) => id)).toEqual(["甲", "乙"]);
    expect(edges.map(({ id }) => id)).toEqual(["甲乙"]);
    expect(selected).toEqual([]);
    clock.advance(3000);
    await expect.poll(() => fileOf(vault)).not.toContain("茶");
    expect(vault.textOf("札記/茶.md")).toBe("茶的內容\n");
    // The focus was on what is gone: the keys go on.
    await press(`{${command}>}z{/${command}}`);
    clock.advance(3000);
    await expect.poll(() => fileOf(vault)).toBe(BOARD);
  });

  test("what is typed to find a card keeps its own keys", async () => {
    await open();
    await click("甲");
    await press(`{${command}>}f{/${command}}`);
    await press("茶{Backspace}");
    await press(`{${command}>}a{/${command}}`);
    expect(canvasSnapshot().find.open).toBe(true);
    expect(canvasSnapshot().cards).toHaveLength(3);
    expect(canvasSnapshot().selected).toEqual(["甲"]);
  });
});

describe("with buttons and menus", () => {
  test("the toolbar above what is selected opens and removes", async () => {
    const { router } = await open();
    await click("茶");
    await settled();
    const { toolbar } = canvasSnapshot();
    expect(toolbar?.buttons).toEqual(["打開", "從 Canvas 移除"]);
    expect((toolbar?.rect.y ?? 0) + (toolbar?.rect.height ?? 0)).toBeLessThan(card("茶").rect.y);
    await click("乙", ["Shift"]);
    await settled();
    expect(canvasSnapshot().toolbar?.buttons).toEqual(["連起來", "變成群組", "從 Canvas 移除"]);
    await userEvent.click(page.getByRole("button", { name: "從 Canvas 移除" }));
    expect(canvasSnapshot().cards.map(({ id }) => id)).toEqual(["甲"]);
    expect(document.activeElement).toBe(pane().element());
    expect(addressOf(router)).toContain("canvas");
  });

  test("a card's menu selects it and does the same", async () => {
    const { router } = await open();
    await click("甲");
    const chosen = document.querySelector('[data-card="茶"]') ?? panic("no card");
    await userEvent.click(chosen, { button: "right" });
    await expect
      .poll(() => canvasSnapshot().menu)
      .toEqual(["打開", "在旁邊打開", "選取連線", "從 Canvas 移除"]);
    expect(canvasSnapshot().selected).toEqual(["茶"]);
    await press("{Escape}");
    await expect.poll(() => canvasSnapshot().menu).toBeUndefined();
    expect(document.activeElement).toBe(pane().element());
    await userEvent.click(chosen, { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: "打開" }));
    await expect.poll(() => addressOf(router)).toBe("/n/札記/茶.md");
  });

  test("the command palette has what can be done now", async () => {
    await open();
    await click("甲");
    await openCommandPalette();
    const rows = paletteRows().join(" ");
    expect(rows).toContain("Canvas：從 Canvas 移除");
    expect(rows).toContain("全選");
    expect(rows).not.toContain("重做");
    await press("{Escape}");
    await runInPalette("Canvas：從 Canvas 移除");
    await expect.poll(() => canvasSnapshot().cards).toHaveLength(2);
  });
});

describe("a new canvas", () => {
  test("is made in a folder from the file tree, empty, and opens", async () => {
    const { vault, router } = await open();
    await userEvent.click(page.getByRole("treeitem", { name: "札記" }), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: "新增 Canvas" }));
    await expect.poll(() => addressOf(router)).toBe("/n/札記/未命名.canvas");
    await expect.element(page.getByText("這個 Canvas 還是空的。")).toBeVisible();
    expect(vault.textOf("札記/未命名.canvas")).toBe("");
    expect(canvasSnapshot().allowed).toBe("all");
  });

  test("is made from the command palette, under the next free name", async () => {
    const { vault, router } = await open();
    vault.writeOutside("未命名.canvas", "");
    await runInPalette("新增 Canvas");
    await expect.poll(() => addressOf(router)).toBe("/n/未命名 2.canvas");
  });

  test.runIf(inChromium)("is offered on a touch screen too, and edited with a mouse", async () => {
    await emulateTouchScreen();
    const { router } = await open();
    expect(canvasSnapshot().allowed).toBe("all");
    await mouse.drag(middleOf("甲"), by("甲", 40, 40));
    await expect.poll(() => canvasSnapshot().canUndo).toBe(true);
    await openCommandPalette();
    await expect.poll(paletteRows).toContain("新增 Canvas");
    await press("{Escape}");
    await userEvent.click(page.getByRole("treeitem", { name: "札記" }), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: "新增 Canvas" }));
    await expect.poll(() => addressOf(router)).toBe("/n/札記/未命名.canvas");
  });

  test("is not offered in the phone layout, as none is edited there", async () => {
    await showOnPhone();
    await open();
    await openCommandPalette();
    await expect.poll(paletteRows).toContain("新增筆記");
    expect(paletteRows()).not.toContain("新增 Canvas");
  });
});

test.runIf(inChromium)("a finger's drag moves the view, and no card", async () => {
  await emulateTouchScreen();
  const { vault } = await open();
  const { view } = canvasSnapshot();
  await touchDrag(middleOf("甲"), by("甲", 40, 40));
  await settled();
  expect(canvasSnapshot().view).not.toEqual(view);
  expect(canvasSnapshot()).toMatchObject({ allowed: "all", canUndo: false, unsaved: false });
  expect(fileOf(vault)).toBe(BOARD);
});

describe("only looked at", () => {
  test("on a phone", async () => {
    await showOnPhone();
    await open();
    const { view, allowed } = canvasSnapshot();
    expect(allowed).toBe("none");
    await mouse.drag(middleOf("甲"), by("甲", 40, 40));
    await click("甲");
    await press("{Delete}");
    await settled();
    expect(canvasSnapshot().view).not.toEqual(view);
    expect(canvasSnapshot()).toMatchObject({ canUndo: false, unsaved: false });
    expect(canvasSnapshot().cards.map(({ id }) => id)).toContain("甲");
    expect(canvasSnapshot().toolbar).toBeUndefined();
  });

  test("over the size limit, which it says", async () => {
    const filler = `{"id":"長","type":"text","text":"${"字".repeat(500_001)}","x":0,"y":900,"width":200,"height":120},`;
    const { vault, clock } = await open(BOARD.replace('"nodes":[', `"nodes":[${filler}`));
    await expect
      .element(page.getByText("這個 Canvas 超過 1.5 MB 的上限，只能看，不能編輯。"))
      .toBeVisible();
    const before = fileOf(vault);
    await mouse.drag(middleOf("甲"), by("甲", 40, 40));
    await press("{Delete}");
    clock.advance(60_000);
    expect(canvasSnapshot()).toMatchObject({ allowed: "none", canUndo: false, unsaved: false });
    expect(fileOf(vault)).toBe(before);
  });
});

test("a card the arrows move out of sight is followed", async () => {
  await open();
  const at = rectInClient("甲");
  await click("甲");
  await press("{Shift>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Shift}");
  await settled();
  expect(canvasSnapshot().cards.map(({ id }) => id)).toContain("甲");
  expect(rectInClient("甲").x).toBeLessThan(at.x);
});
