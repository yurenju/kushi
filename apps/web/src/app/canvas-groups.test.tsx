// The groups (群組) of a canvas (白板) on a computer, and the colours of all
// that is on it, by the real mouse and keys. What a drag of a group takes
// along in every case is for connecting.test.ts, in Node.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { BOARD_PATH, card, middleOf, openCanvas, pane, vaultWith } from "./canvas-testing.ts";
import { canvasSnapshot, rectInClient, settled, toClient } from "./canvas/snapshot.ts";
import { emulateTouchScreen, runInPalette, touchTap, unmountApps } from "./testing.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const node = (id: string, x: number, y: number, more = "") =>
  `\t\t{"id":"${id}","type":"text","text":"${id}","x":${x},"y":${y},"width":120,"height":80${more}}`;
const GROUP =
  '\t\t{"id":"區","type":"group","x":-20,"y":-20,"width":300,"height":180,"label":"第一區"}';
const BOARD = `{
\t"nodes":[
${GROUP},
${node("甲", 0, 20)},
${node("乙", 220, 60)},
${node("丙", 420, 20, ',"color":"#C2185B"')}
\t],
\t"edges":[
\t\t{"id":"甲丙","fromNode":"甲","toNode":"丙"}
\t]
}`;

const open = async (text = BOARD) =>
  openCanvas(vaultWith(text), { place: { x: -120, y: -150, zoom: 1 } });
const fileOf = (vault: MemoryVault) => vault.textOf(BOARD_PATH);
const press = (keys: string) => userEvent.keyboard(keys);
const click = async (id: string, keys: readonly "Shift"[] = []) => {
  const { x, y } = middleOf(id);
  await mouse.click(x, y, keys);
};
const nameOf = (id: string) => {
  const label =
    Array.from(document.querySelectorAll<HTMLElement>("[data-name-of]")).find(
      ({ dataset }) => dataset["nameOf"] === id,
    ) ?? panic(`no name of ${id}`);
  const { x, y, width, height } = label.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2 };
};
const group = (id: string) =>
  canvasSnapshot().groups.find((each) => each.id === id) ?? panic(`no group ${id} in sight`);
const button = (name: string) => page.getByRole("button", { name, exact: true });
const chosen = (choices: readonly { readonly name: string; readonly chosen: boolean }[] = []) =>
  choices.filter((each) => each.chosen).map(({ name }) => name);
const inFile = async ({ vault, clock }: Awaited<ReturnType<typeof open>>, text: string) => {
  clock.advance(3000);
  await expect.poll(() => fileOf(vault)).toBe(text);
};

describe("moving a group", () => {
  test("by its name, with the cards wholly in it when pressed, over others: one step", async () => {
    const app = await open();
    const at = nameOf("區");
    const [a, b, c, g] = ["甲", "乙", "丙", "區"].map((id) => rectInClient(id));
    // Past 丙, which is wholly in it there, and back.
    await mouse.drag(
      at,
      { x: at.x + 20, y: at.y + 40 },
      {
        via: [{ x: at.x + 400, y: at.y }],
        before: async () => {
          await settled();
          expect(canvasSnapshot().drag).toMatchObject({ kind: "moving", ids: ["區", "甲"] });
        },
      },
    );
    await settled();
    expect(["甲", "乙", "丙", "區"].map((id) => rectInClient(id))).toEqual([
      { ...a, x: (a?.x ?? 0) + 20, y: (a?.y ?? 0) + 40 },
      b,
      c,
      { ...g, x: (g?.x ?? 0) + 20, y: (g?.y ?? 0) + 40 },
    ]);
    expect(canvasSnapshot().selected).toEqual(["區"]);
    await inFile(
      app,
      BOARD.replace('"x":-20,"y":-20', '"x":0,"y":20').replace(
        '"text":"甲","x":0,"y":20',
        '"text":"甲","x":20,"y":60',
      ),
    );
    await press("{Control>}z{/Control}");
    await settled();
    expect(canvasSnapshot().canUndo).toBe(false);
    await inFile(app, BOARD);
  });

  test("with the arrow keys", async () => {
    await open();
    const { x, y } = nameOf("區");
    await mouse.click(x, y);
    const before = card("甲").rect;
    await press("{ArrowDown}{ArrowRight}");
    await settled();
    expect(card("甲").rect).toEqual({ ...before, x: before.x + 20, y: before.y + 20 });
  });

  test("a border resizes it with nothing in it moved", async () => {
    await open();
    const { x, y } = nameOf("區");
    await mouse.click(x, y);
    await settled();
    const { rect } = group("區");
    const before = card("甲").rect;
    const right = { x: rect.x + rect.width, y: rect.y + 25 };
    await mouse.drag(right, { x: right.x + 30, y: right.y });
    await settled();
    expect(group("區").rect.width).toBe(rect.width + 30);
    expect(card("甲").rect).toEqual(before);
  });

  test("a click in it selects it, and then a drag from there moves it: the cursor says so", async () => {
    await open();
    const at = toClient({ x: 160, y: 10 });
    const cursor = () => getComputedStyle(pane().element()).cursor;
    const [a, g] = [rectInClient("甲"), rectInClient("區")];
    await mouse.move(at.x, at.y);
    expect(cursor()).toBe("grab");
    await mouse.click(at.x, at.y);
    expect(canvasSnapshot().selected).toEqual(["區"]);
    await mouse.move(at.x + 5, at.y);
    await expect.poll(cursor).toBe("default");
    await mouse.drag(at, { x: at.x + 20, y: at.y + 40 });
    await settled();
    expect([rectInClient("甲"), rectInClient("區")]).toEqual([
      { ...a, x: a.x + 20, y: a.y + 40 },
      { ...g, x: g.x + 20, y: g.y + 40 },
    ]);
  });

  test("in it a double click still adds a text card, and the menu is that of the canvas", async () => {
    await open();
    const at = toClient({ x: 160, y: 10 });
    await mouse.click(at.x, at.y);
    const box = pane().element().getBoundingClientRect();
    await userEvent.click(pane(), {
      button: "right",
      position: { x: at.x - box.x, y: at.y - box.y },
    });
    await expect.poll(() => canvasSnapshot().menu).toContain("新增文字卡片");
    await press("{Escape}");
    await mouse.click(at.x, at.y);
    await mouse.click(at.x, at.y);
    await expect.poll(() => canvasSnapshot().writing).toBeDefined();
    expect(canvasSnapshot().labelling).toBeUndefined();
  });

  test.runIf(inChromium)("a finger's tap in it selects it", async () => {
    await emulateTouchScreen();
    await open();
    await touchTap(toClient({ x: 160, y: 10 }));
    await expect.poll(() => canvasSnapshot().selected).toEqual(["區"]);
  });
});

describe("a new group", () => {
  test("around what is selected, named at once: one step", async () => {
    const app = await open();
    await click("乙");
    await click("丙", ["Shift"]);
    await userEvent.click(button("變成群組"));
    const [id = ""] = canvasSnapshot().selected;
    expect(canvasSnapshot().labelling).toMatchObject({ id, text: "" });
    await press("第二區{Enter}");
    expect(group(id).name).toBe("第二區");
    expect(document.activeElement).toBe(document.querySelector(`[data-group="${id}"]`));
    await inFile(
      app,
      BOARD.replace(
        GROUP,
        // Under all there was.
        `\t\t{"id":"${id}","type":"group","x":180,"y":-20,"width":400,"height":200,"label":"第二區"},\n${GROUP}`,
      ),
    );
    await press("{Control>}z{/Control}");
    await expect.poll(() => canvasSnapshot().groups).toHaveLength(1);
    expect(canvasSnapshot().canUndo).toBe(false);
  });

  test("on empty canvas, by its menu, there; with no name it stays", async () => {
    await open();
    const at = toClient({ x: 200, y: 260 });
    const box = pane().element().getBoundingClientRect();
    await userEvent.click(pane(), {
      button: "right",
      position: { x: at.x - box.x, y: at.y - box.y },
    });
    await userEvent.click(page.getByRole("menuitem", { name: "新增群組" }));
    await settled();
    const [id = ""] = canvasSnapshot().selected;
    expect(canvasSnapshot().labelling?.id).toBe(id);
    await press("{Escape}");
    expect(group(id).name).toBe("沒有名稱的群組");
    const { x, y } = toClient({ x: -100, y: 60 });
    expect(group(id).rect).toMatchObject({ x, y, width: 600, height: 400 });
  });

  test.each(["", "第二區"])("named 「%s」, is dragged at once from inside of it", async (name) => {
    await open();
    await userEvent.click(page.getByRole("button", { name: "加入", exact: true }));
    await userEvent.click(page.getByRole("menuitem", { name: "新增群組" }));
    await expect.poll(() => canvasSnapshot().labelling).toBeDefined();
    await press(`${name}{Enter}`);
    await settled();
    const [id = ""] = canvasSnapshot().selected;
    const { rect } = group(id);
    const { view } = canvasSnapshot();
    const at = { x: rect.x + rect.width - 40, y: rect.y + rect.height - 40 };
    await mouse.drag(at, { x: at.x - 30, y: at.y - 20 });
    await settled();
    expect(group(id).rect).toEqual({ ...rect, x: rect.x - 30, y: rect.y - 20 });
    expect(canvasSnapshot().view).toEqual(view);
  });

  test("from 「＋ 加入」 and from the command palette", async () => {
    await open();
    await userEvent.click(page.getByRole("button", { name: "加入", exact: true }));
    await userEvent.click(page.getByRole("menuitem", { name: "新增群組" }));
    await expect.poll(() => canvasSnapshot().labelling).toBeDefined();
    await press("一{Enter}");
    await runInPalette("Canvas：新增群組");
    await expect.poll(() => canvasSnapshot().labelling?.text).toBe("");
    await press("二{Enter}");
    expect(canvasSnapshot().groupNames).toEqual(expect.arrayContaining(["一", "二"]));
    await click("乙");
    await click("丙", ["Shift"]);
    await runInPalette("Canvas：把選取的東西變成群組");
    await expect.poll(() => canvasSnapshot().labelling?.text).toBe("");
    await press("三{Enter}");
    expect(canvasSnapshot().groupNames).toContain("三");
  });
});

describe("the name of a group", () => {
  test("by a double click on it", async () => {
    const app = await open();
    const { x, y } = nameOf("區");
    await mouse.click(x, y);
    await mouse.click(x, y);
    await settled();
    expect(canvasSnapshot().labelling).toMatchObject({ id: "區", text: "第一區" });
    await press("改了名{Enter}");
    await inFile(app, BOARD.replace("第一區", "改了名"));
  });

  test("by its menu, and by the keys alone", async () => {
    await open();
    const { x, y } = nameOf("區");
    const box = pane().element().getBoundingClientRect();
    await userEvent.click(pane(), {
      button: "right",
      position: { x: x - box.x, y: y - box.y },
    });
    await expect.poll(() => canvasSnapshot().menu).toEqual(["改名", "從 Canvas 移除"]);
    await userEvent.click(page.getByRole("menuitem", { name: "改名" }));
    await press("一{Escape}");
    expect(group("區").name).toBe("一");
    pane().element().focus();
    await press("{Tab}{Enter}二{Enter}");
    expect(group("區").name).toBe("二");
  });

  test.each([0.3, 0.1])("zoomed out to %d, where it stands", async (zoom) => {
    await openCanvas(vaultWith(BOARD), { place: { x: -1500, y: -1500, zoom } });
    const { x, y } = nameOf("區");
    await mouse.click(x, y);
    await mouse.click(x, y);
    await settled();
    const { rect } = canvasSnapshot().labelling ?? panic("nothing is written");
    expect(rect.height).toBeGreaterThan(18);
    expect(rect.x).toBeLessThan(x);
    expect(rect.x + rect.width).toBeGreaterThan(x);
    expect(rect.y).toBeLessThan(y);
    expect(rect.y + rect.height).toBeGreaterThan(y);
    await press("遠遠的{Enter}");
    expect(group("區").name).toBe("遠遠的");
  });

  test.runIf(inChromium)("what is composed is kept by a press elsewhere", async () => {
    await open();
    const { x, y } = nameOf("區");
    await mouse.click(x, y);
    await press("{Enter}");
    await cdp().send("Input.imeSetComposition", {
      text: "注音",
      selectionStart: 2,
      selectionEnd: 2,
    });
    await click("丙");
    await settled();
    expect(group("區").name).toBe("注音");
  });
});

test("a name with a line break in it, which the box has no room for, stays unless typed in", async () => {
  const text = BOARD.replace('"label":"第一區"', '"label":"第一\\n區"');
  const app = await open(text);
  const { x, y } = nameOf("區");
  for (const leave of ["{Enter}", "{Escape}", "{Tab}"]) {
    await mouse.click(x, y);
    await mouse.click(x, y);
    expect(canvasSnapshot().labelling?.text).toBe("第一區");
    await press(leave);
    expect(canvasSnapshot().labelling).toBeUndefined();
  }
  expect(canvasSnapshot()).toMatchObject({ unsaved: false, canUndo: false });
  await inFile(app, text);
  await mouse.click(x, y);
  await mouse.click(x, y);
  await press("{End}二{Enter}");
  await inFile(app, text.replace("\\n區", "區二"));
});

test("removing a group leaves its cards", async () => {
  await open();
  const { x, y } = nameOf("區");
  await mouse.click(x, y);
  await userEvent.click(button("從 Canvas 移除"));
  expect(canvasSnapshot().groups).toEqual([]);
  expect(canvasSnapshot().cards.map(({ id }) => id)).toEqual(["甲", "乙", "丙"]);
});

describe("colours", () => {
  test("chosen with the mouse, the keys stay the canvas's; with the keys, the button's", async () => {
    await open();
    await click("丙");
    const before = card("丙").rect;
    const isAt = (x: number) =>
      expect.poll(() => card("丙").rect).toEqual({ ...before, x: before.x + x });
    await userEvent.click(button("綠色"));
    await press("{ArrowRight}");
    await isAt(20);
    // The sidebar had the focus: from the canvas's toolbar it goes there.
    page.getByRole("button", { name: "最近修改" }).element().focus();
    await userEvent.click(button("青色"));
    await press("{ArrowRight}");
    await isAt(40);
    // Tab comes to it after the last card.
    document.querySelector<HTMLElement>('[data-card="丙"]')?.focus();
    await press("{Tab}");
    expect(document.activeElement).toBe(button("編輯").element());
    await press("{Tab}{Tab}{Enter}");
    expect(chosen(canvasSnapshot().toolbar?.colors)).toEqual(["紅色"]);
    expect(document.activeElement).toBe(button("紅色").element());
  });

  test("a click on the zoom bar leaves the keys to the canvas too", async () => {
    await open();
    await click("丙");
    await userEvent.click(button("縮小"));
    await settled();
    const zoomedOut = card("丙").rect;
    await press("{ArrowRight}");
    await expect.poll(() => card("丙").rect.x).toBeGreaterThan(zoomedOut.x + 10);
    expect(card("丙").rect.y).toBeCloseTo(zoomedOut.y, 1);
  });

  test("of several at once, one step; a colour of the file's own stays as it is until another is chosen", async () => {
    const app = await open();
    await click("丙");
    expect(canvasSnapshot().toolbar?.colors.at(-1)).toEqual({ name: "自訂的顏色", chosen: true });
    await userEvent.click(button("自訂的顏色"));
    expect(canvasSnapshot().canUndo).toBe(false);
    await click("甲", ["Shift"]);
    // They are not of one colour.
    expect(chosen(canvasSnapshot().toolbar?.colors)).toEqual([]);
    await userEvent.click(button("黃色"));
    await inFile(
      app,
      BOARD.replace('"#C2185B"', '"3"').replace(
        node("甲", 0, 20),
        node("甲", 0, 20, ',"color":"3"'),
      ),
    );
    await press("{Control>}z{/Control}");
    await inFile(app, BOARD);
  });

  test("of a group, and none again", async () => {
    await open();
    const { x, y } = nameOf("區");
    await mouse.click(x, y);
    const border = () =>
      getComputedStyle(document.querySelector('[data-group="區"]') ?? panic("no group"))
        .borderTopColor;
    const plain = border();
    await userEvent.click(button("青色"));
    await expect.poll(border).not.toBe(plain);
    expect(chosen(canvasSnapshot().toolbar?.colors)).toEqual(["青色"]);
    await userEvent.click(button("沒有顏色"));
    await expect.poll(border).toBe(plain);
  });
});
