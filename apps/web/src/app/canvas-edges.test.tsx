// The edges (連線) of a canvas (白板) on a computer, by the real mouse and
// keys: drawn from a dot, selected, taken elsewhere, given a text, arrows and
// colours, and all of it without a drag too. What a drag comes to in every
// case is for connecting.test.ts, and what is written to the file for
// arranging.test.ts, in Node.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { BOARD_PATH, card, middleOf, openCanvas, pane, vaultWith } from "./canvas-testing.ts";
import { canvasSnapshot, checkCanvas, settled, toClient } from "./canvas/snapshot.ts";
import { comeBack, runInPalette, unmountApps } from "./testing.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const node = (id: string, x: number, y: number) =>
  `{"id":"${id}","type":"text","text":"${id}","x":${x},"y":${y},"width":160,"height":100}`;
const EDGE = '{"id":"甲乙","fromNode":"甲","fromSide":"right","toNode":"乙","toSide":"left"}';
const BOARD = `{
\t"nodes":[
\t\t${node("甲", 0, 0)},
\t\t${node("乙", 360, 0)},
\t\t${node("丙", 360, 260)}
\t],
\t"edges":[
\t\t${EDGE}
\t]
}`;

/** Opened at its own size unless `zoom` says so. */
const open = async (text = BOARD, zoom = 1) => {
  const vault = vaultWith(text);
  return openCanvas(vault, { place: { x: -150 / zoom, y: -130 / zoom, zoom } });
};
const fileOf = (vault: MemoryVault) => vault.textOf(BOARD_PATH);
const press = (keys: string) => userEvent.keyboard(keys);
const click = async (id: string, keys: readonly "Shift"[] = []) => {
  const { x, y } = middleOf(id);
  await mouse.click(x, y, keys);
};
const twice = async ({ x, y }: { readonly x: number; readonly y: number }) => {
  await mouse.click(x, y);
  await mouse.click(x, y);
  await settled();
};
/** On the line between 甲 and 乙. */
const onLine = () => toClient({ x: 260, y: 50 });
const clickLine = async () => {
  const { x, y } = onLine();
  await mouse.click(x, y);
  await settled();
};
const dot = (of: string, which: string) =>
  canvasSnapshot().dots.find((each) => each.of === of && each.which === which)?.at ??
  panic(`no dot ${which} of ${of}`);
/** The edge `id`; without one, the only one selected. */
const edge = (id?: string) =>
  canvasSnapshot().edges.find((each) => (id === undefined ? each.selected : each.id === id)) ??
  panic("no such edge in sight");
const button = (name: string) => page.getByRole("button", { name, exact: true });
const chosen = (choices: readonly { readonly name: string; readonly chosen: boolean }[] = []) =>
  choices.filter((each) => each.chosen).map(({ name }) => name);
const focused = () => document.activeElement;
const inFile = async (
  { vault, clock }: Awaited<ReturnType<typeof open>>,
  text: string | ((text: string) => string),
) => {
  clock.advance(3000);
  await expect.poll(() => fileOf(vault)).toBe(typeof text === "string" ? text : text(BOARD));
};

describe("drawing an edge", () => {
  test("from a dot of the card the mouse is on, to another card: shown on the way, one step", async () => {
    const app = await open();
    expect(canvasSnapshot().dots).toEqual([]);
    const at = middleOf("甲");
    await mouse.move(at.x, at.y);
    await settled();
    expect(canvasSnapshot().dots.map(({ which }) => which)).toEqual([
      "top",
      "right",
      "bottom",
      "left",
    ]);
    const from = dot("甲", "bottom");
    await mouse.move(from.x, from.y, 3);
    await expect.poll(() => getComputedStyle(pane().element()).cursor).toBe("crosshair");
    const { x, y } = middleOf("丙");
    await mouse.drag(
      from,
      { x: x - 70, y },
      {
        before: async () => {
          await settled();
          expect(canvasSnapshot()).toMatchObject({
            gesture: "connecting",
            dots: [],
            toolbar: undefined,
            canUndo: false,
            drag: {
              kind: "connecting",
              rects: [],
              target: "丙",
              accepted: true,
              line: { joins: { node: "丙", side: "left" } },
            },
          });
          expect(canvasSnapshot().drag?.line?.path).toMatch(/^M 80 100 C .* 360 310$/);
          // Nothing of it is on the canvas yet.
          expect(canvasSnapshot().edges).toHaveLength(1);
        },
      },
    );
    await settled();
    const { id } = edge();
    expect(edge()).toMatchObject({ from: "甲", to: "丙", arrows: ["to"], label: "" });
    expect(canvasSnapshot()).toMatchObject({ selected: [id], canUndo: true, drag: undefined });
    await inFile(app, (text) =>
      text.replace(
        EDGE,
        `${EDGE},\n\t\t{"id":"${id}","fromNode":"甲","fromSide":"bottom","toNode":"丙","toSide":"left"}`,
      ),
    );
  });

  test("over empty canvas it goes to the pointer and nothing comes of it; Esc with Shift held calls it off too", async () => {
    const app = await open();
    await click("甲");
    const empty = toClient({ x: 200, y: 330 });
    const start = async () => {
      await settled();
      expect(canvasSnapshot().drag).toMatchObject({ accepted: false, line: { joins: undefined } });
      expect(canvasSnapshot().drag).not.toHaveProperty("target");
    };
    await settled();
    await mouse.drag(dot("甲", "bottom"), empty, { before: start });
    const { x, y } = middleOf("丙");
    await settled();
    await mouse.drag(
      dot("甲", "bottom"),
      { x, y },
      {
        modifiers: ["Shift"],
        before: async () => {
          await press("{Shift>}{Escape}{/Shift}");
          await settled();
          expect(canvasSnapshot().gesture).toBe("idle");
        },
      },
    );
    await settled();
    expect(canvasSnapshot()).toMatchObject({ canUndo: false, unsaved: false, selected: ["甲"] });
    await inFile(app, BOARD);
  });
});

describe("selecting an edge", () => {
  test.each([0.4, 1, 1.6])(
    "by a click some pixels beside its thin line, at a zoom of %d",
    async (zoom) => {
      await open(BOARD, zoom);
      const { x, y } = onLine();
      await mouse.click(x, y + 6);
      expect(canvasSnapshot().selected).toEqual(["甲乙"]);
      expect(edge("甲乙").selected).toBe(true);
      await mouse.click(x, y + 14);
      expect(canvasSnapshot().selected).toEqual([]);
    },
  );

  test("Delete takes it off the canvas, and the cards stay", async () => {
    const app = await open();
    await clickLine();
    expect(canvasSnapshot().toolbar?.buttons).toEqual(["編輯文字", "從 Canvas 移除"]);
    await press("{Delete}");
    expect(canvasSnapshot().edges).toEqual([]);
    expect(canvasSnapshot().cards).toHaveLength(3);
    await inFile(app, (text) => text.replace(`\n\t\t${EDGE}\n\t`, ""));
  });

  test("its menu opens on its line, and does the same", async () => {
    await open();
    await userEvent.click(pane(), { button: "right", position: positionOf(onLine()) });
    await expect.poll(() => canvasSnapshot().menu).toEqual(["編輯文字", "從 Canvas 移除"]);
    expect(canvasSnapshot().selected).toEqual(["甲乙"]);
    await userEvent.click(page.getByRole("menuitemradio", { name: "雙向箭頭" }));
    expect(edge().arrows).toEqual(["from", "to"]);
    expect(focused()).toBe(pane().element());
  });
});

/** A point of the window as one of the pane. */
const positionOf = ({ x, y }: { readonly x: number; readonly y: number }) => {
  const box = pane().element().getBoundingClientRect();
  return { x: x - box.x, y: y - box.y };
};

describe("changing an edge", () => {
  test("an end of it dragged to another card", async () => {
    const app = await open();
    await clickLine();
    const { x, y } = middleOf("丙");
    await mouse.drag(
      dot("甲乙", "to"),
      { x, y: y - 40 },
      {
        before: async () => {
          await settled();
          expect(canvasSnapshot().drag).toMatchObject({
            kind: "reconnecting",
            ids: ["甲乙"],
            line: { joins: { node: "丙", side: "top" } },
          });
        },
      },
    );
    await inFile(app, (text) =>
      text.replace('"toNode":"乙","toSide":"left"', '"toNode":"丙","toSide":"top"'),
    );
  });

  test("without a drag: to the card selected with it", async () => {
    await open();
    await click("丙");
    const { x, y } = onLine();
    await mouse.click(x, y, ["Shift"]);
    await settled();
    expect(canvasSnapshot().toolbar?.buttons).toEqual([
      "起點接到這裡",
      "終點接到這裡",
      "從 Canvas 移除",
    ]);
    await userEvent.click(button("終點接到這裡"));
    expect(edge("甲乙")).toMatchObject({ from: "甲", to: "丙" });
    expect(canvasSnapshot().selected).toEqual(["甲乙"]);
  });

  test("its arrows and its colour, by the toolbar, which says what it has", async () => {
    const app = await open();
    await clickLine();
    expect(chosen(canvasSnapshot().toolbar?.arrows)).toEqual(["單向箭頭"]);
    expect(chosen(canvasSnapshot().toolbar?.colors)).toEqual(["沒有顏色"]);
    await userEvent.click(button("沒有箭頭"));
    await userEvent.click(button("紫色"));
    expect(edge("甲乙")).toMatchObject({ arrows: [], color: "6" });
    expect(chosen(canvasSnapshot().toolbar?.arrows)).toEqual(["沒有箭頭"]);
    expect(chosen(canvasSnapshot().toolbar?.colors)).toEqual(["紫色"]);
    await inFile(app, (text) =>
      text.replace(EDGE, EDGE.replace("}", ',"toEnd":"none","color":"6"}')),
    );
  });
});

describe("the text of an edge", () => {
  test("by a double click on its line, written in place, one step; Esc ends it", async () => {
    const app = await open();
    await twice(onLine());
    expect(canvasSnapshot().labelling).toMatchObject({ id: "甲乙", text: "" });
    expect(canvasSnapshot().toolbar).toBeUndefined();
    await press("因為下雨");
    expect(edge("甲乙").label).toBe("因為下雨");
    await press("{Escape}");
    expect(canvasSnapshot()).toMatchObject({ labelling: undefined, selected: ["甲乙"] });
    expect(focused()).toBe(document.querySelector('[data-edge="甲乙"]'));
    await inFile(app, (text) => text.replace(EDGE, EDGE.replace("}", ',"label":"因為下雨"}')));
    await press("{Control>}z{/Control}");
    await expect.poll(() => edge("甲乙").label).toBe("");
    expect(canvasSnapshot().canUndo).toBe(false);
  });

  test("by the button; Shift+Enter is a new line, Enter ends it, Enter again goes on", async () => {
    await open();
    await clickLine();
    await userEvent.click(button("編輯文字"));
    await press("一{Shift>}{Enter}{/Shift}二{Enter}");
    expect(edge("甲乙").label).toBe("一\n二");
    expect(canvasSnapshot().labelling).toBeUndefined();
    await press("{Enter}");
    expect(canvasSnapshot().labelling?.text).toBe("一\n二");
    // All of it is chosen, to be written over.
    await press("三{Tab}");
    expect(edge("甲乙").label).toBe("三");
    expect(canvasSnapshot().labelling).toBeUndefined();
  });

  test("a double click on the text itself, and a press outside ends it and does what it does", async () => {
    await open(BOARD.replace('"toSide":"left"', '"toSide":"left","label":"下一步"'));
    const label = document.querySelector("[data-label-of]") ?? panic("no text");
    const { x, y, width, height } = label.getBoundingClientRect();
    await twice({ x: x + width / 2, y: y + height / 2 });
    await press("再下一步");
    await click("丙");
    expect(edge("甲乙").label).toBe("再下一步");
    expect(canvasSnapshot()).toMatchObject({ labelling: undefined, selected: ["丙"] });
  });

  test("the keys of the canvas are the box's", async () => {
    await open();
    await twice(onLine());
    await press("一二{Backspace}+{ArrowLeft}{Delete}");
    expect(edge("甲乙").label).toBe("一");
    expect(canvasSnapshot()).toMatchObject({ view: { zoom: 1 }, selected: ["甲乙"] });
  });

  test("changed elsewhere, the box has what is there now, and goes on", async () => {
    const { vault } = await open();
    await twice(onLine());
    vault.writeOutside(
      BOARD_PATH,
      BOARD.replace('"toSide":"left"', '"toSide":"left","label":"別處"'),
    );
    comeBack();
    await expect.poll(() => canvasSnapshot().labelling?.text).toBe("別處");
    await press("{End}寫的{Enter}");
    expect(edge("甲乙").label).toBe("別處寫的");
  });

  test("only typing changes it: a line ending the box writes another way stays", async () => {
    const text = BOARD.replace('"toSide":"left"', '"toSide":"left","label":"一\\r\\n二\\r三"');
    const app = await open(text);
    await twice(onLine());
    expect(canvasSnapshot().labelling?.text).toBe("一\n二\n三");
    await press("{Escape}");
    await twice(onLine());
    await click("丙");
    expect(canvasSnapshot()).toMatchObject({
      labelling: undefined,
      unsaved: false,
      canUndo: false,
    });
    // Another there now, of which the box is told, is as little typed.
    await twice(onLine());
    const other = text.replace("三", "四");
    app.vault.writeOutside(BOARD_PATH, other);
    comeBack();
    await expect.poll(() => canvasSnapshot().labelling?.text).toBe("一\n二\n四");
    await press("{Enter}");
    expect(canvasSnapshot()).toMatchObject({ unsaved: false, canUndo: false });
    await inFile(app, other);
  });

  test("the canvas left, what is typed is written", async () => {
    const { vault } = await open();
    await twice(onLine());
    await press("寫到一半");
    unmountApps();
    await expect.poll(() => fileOf(vault)).toContain('"label":"寫到一半"');
  });

  describe.runIf(inChromium)("composing", () => {
    const compose = (text: string) =>
      cdp().send("Input.imeSetComposition", {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      });

    test("Esc calls off only the composition; the next one ends the writing", async () => {
      await open();
      await twice(onLine());
      await press("路");
      await compose("ㄓㄨˋ");
      expect(canvasSnapshot().labelling?.text).toBe("路ㄓㄨˋ");
      await cdp().send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: "Process",
        code: "Escape",
        windowsVirtualKeyCode: 229,
        nativeVirtualKeyCode: 229,
      });
      expect(canvasSnapshot().labelling?.text).toBe("路ㄓㄨˋ");
      await compose("");
      await cdp().send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      expect(canvasSnapshot().labelling?.text).toBe("路");
      await press("{Escape}");
      expect(canvasSnapshot().labelling).toBeUndefined();
      expect(edge("甲乙").label).toBe("路");
    });

    test("Enter that chooses a word does not end it", async () => {
      await open();
      await twice(onLine());
      await compose("注音");
      await cdp().send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: "Process",
        code: "Enter",
        windowsVirtualKeyCode: 229,
        nativeVirtualKeyCode: 229,
      });
      await cdp().send("Input.insertText", { text: "注音" });
      expect(canvasSnapshot().labelling?.text).toBe("注音");
      expect(edge("甲乙").label).toBe("注音");
    });

    test("ended by a press elsewhere, by a menu or by leaving, what is composed is kept", async () => {
      const { vault } = await open();
      await twice(onLine());
      await compose("一");
      await click("丙");
      await settled();
      expect(edge("甲乙").label).toBe("一");
      await twice(onLine());
      await compose("二");
      await userEvent.click(page.getByRole("button", { name: "加入", exact: true }));
      await userEvent.click(page.getByRole("menuitem", { name: "新增群組" }));
      await expect.poll(() => canvasSnapshot().groups).toHaveLength(1);
      expect(edge("甲乙").label).toBe("二");
      await press("{Escape}");
      await clickLine();
      await press("{Enter}");
      await compose("三");
      unmountApps();
      await expect.poll(() => fileOf(vault)).toContain('"label":"三"');
    });
  });
});

describe("without the mouse", () => {
  test("two cards chosen by the keys are connected from the command palette", async () => {
    await open();
    pane().element().focus();
    await press("{Tab} {Tab}{Tab}{Shift>}{Enter}{/Shift}");
    expect(canvasSnapshot().selected).toEqual(["甲", "丙"]);
    await runInPalette("Canvas：把選取的兩張卡片連起來");
    await settled();
    expect(edge()).toMatchObject({ from: "甲", to: "丙", arrows: ["to"] });
    expect(focused()).toBe(document.querySelector(`[data-edge="${edge().id}"]`));
  });

  test("the key for a menu opens it for what has the focus, or else for what is selected", async () => {
    await open();
    await click("甲");
    await click("丙", ["Shift"]);
    // The browser itself makes this event of Shift+F10, or of a key of its own.
    const asked = () => new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    await press("{Shift>}{F10}{/Shift}");
    if (canvasSnapshot().menu === undefined) pane().element().dispatchEvent(asked());
    await expect
      .poll(() => canvasSnapshot().menu)
      .toEqual(["連起來", "變成群組", "從 Canvas 移除"]);
    await userEvent.click(page.getByRole("menuitem", { name: "連起來" }));
    await expect.poll(() => canvasSnapshot().edges).toHaveLength(2);
    await press("{Shift>}{F10}{/Shift}");
    if (canvasSnapshot().menu === undefined) focused()?.dispatchEvent(asked());
    await expect.poll(() => canvasSnapshot().menu).toEqual(["編輯文字", "從 Canvas 移除"]);
  });

  test("two cards are connected by the toolbar", async () => {
    await open();
    await click("丙");
    await click("甲", ["Shift"]);
    await userEvent.click(button("連起來"));
    expect(edge()).toMatchObject({ from: "丙", to: "甲" });
  });

  test("the edges of a card are gone to from its menu, one after another, and on to the next card", async () => {
    await open(
      BOARD.replace(EDGE, `${EDGE},{"id":"甲丙","fromNode":"丙","toNode":"甲","label":"回來"}`),
    );
    pane().element().focus();
    await press("{Tab} ");
    await runInPalette("Canvas：打開選取的東西的選單");
    await expect.poll(() => canvasSnapshot().menu).toEqual(["編輯", "選取連線", "從 Canvas 移除"]);
    await press("{ArrowDown}{Enter}");
    await expect.poll(() => canvasSnapshot().selected).toEqual(["甲乙"]);
    expect(focused()?.getAttribute("aria-label")).toBe("從「甲」到「乙」的連線");
    expect(focused()?.getAttribute("aria-description")).toBe("已選取");
    await press("{Tab}");
    expect(focused()?.getAttribute("aria-label")).toBe("從「丙」到「甲」的連線：回來");
    await press(" ");
    expect(canvasSnapshot().selected).toEqual(["甲丙"]);
    await press("{Enter}");
    expect(canvasSnapshot().labelling).toMatchObject({ id: "甲丙", text: "回來" });
    await press("{Escape}{Tab}");
    expect(focused()).toBe(document.querySelector('[data-card="乙"]'));
  });

  test("a colour is chosen from the menu, by its name, and the focus comes back", async () => {
    await open();
    await click("甲");
    await runInPalette("Canvas：打開選取的東西的選單");
    await expect.poll(() => chosen(canvasSnapshot().menuChoices)).toEqual(["沒有顏色"]);
    await userEvent.click(page.getByRole("menuitemradio", { name: "綠色" }));
    expect(chosen(canvasSnapshot().toolbar?.colors)).toEqual(["綠色"]);
    expect(focused()).toBe(pane().element());
    expect(card("甲").selected).toBe(true);
  });
});

test("the check tells dots, a line on its way or a box that are not as the model has them", async () => {
  await open();
  const whats = () => checkCanvas().map(({ what }) => what);
  const find = (selector: string) =>
    document.querySelector<HTMLElement>(selector) ?? panic(`no ${selector}`);
  await click("甲");
  await settled();
  expect(whats()).toEqual([]);
  const shownDot = find("[data-dot]");
  const { left } = shownDot.style;
  shownDot.style.left = "0px";
  expect(whats()).toEqual(["the dots edges are drawn from"]);
  shownDot.style.left = left;
  await mouse.drag(dot("甲", "bottom"), middleOf("丙"), {
    before: async () => {
      await settled();
      const target = find(".canvas-target");
      target.dataset["joins"] = "right";
      expect(whats()).toEqual(["the edge on its way, and what it would join"]);
    },
  });
  await twice(onLine());
  const box = document.querySelector("textarea") ?? panic("no box");
  box.value = "別的";
  expect(whats()).toEqual(["the text of the label being written"]);
  box.value = "";
});
