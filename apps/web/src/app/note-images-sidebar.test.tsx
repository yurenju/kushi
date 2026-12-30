// Images of the vault dragged from the sidebar into a note, with the real
// mouse: linked to, not copied. Onto a canvas (白板): canvas-adding.test.tsx.
import { afterEach, describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { middleOfRect, openCanvas, vaultWith } from "./canvas-testing.ts";
import { canvasSnapshot, inPane, settled } from "./canvas/snapshot.ts";
import { drawnIn, dropLine, noticesShown, RED } from "./note-images-testing.ts";
import { clickBeside, paneOf, shown, textIn, treeRow } from "./panes-testing.ts";
import { addressOf, showFileTreeIn, unmountApps } from "./testing.tsx";
import { filesOf } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";

afterEach(unmountApps);

const files = { "茶.md": "一\n二\n三\n", "貓.png": RED };
const row = (path: string) =>
  middleOfRect(
    (
      document.querySelector(`.sidebar [data-entry-path="${path}"]`) ?? panic(`no row ${path}`)
    ).getBoundingClientRect(),
  );
const lineOf = (index: number) =>
  middleOfRect(
    (
      paneOf("茶").querySelectorAll(".kushi-line")[index] ?? panic(`no line ${index}`)
    ).getBoundingClientRect(),
  );

/** The note 茶 alone, no canvas on screen. */
const openNote = async () => {
  const app = await openCanvas(vaultWith({ nodes: [], edges: [] }, files));
  await userEvent.click(treeRow("茶"));
  await expect.poll(shown).toEqual(["「茶」"]);
  await expect.poll(() => textIn("茶")).toContain("三");
  return app;
};
const carried = () => document.querySelector(".file-carried");

describe("an image dragged from the file tree into a note", () => {
  test("is linked to after the line it is let go on, not copied, and drawn; one step", async () => {
    const { vault, clock } = await openNote();
    const before = await filesOf(vault);
    await mouse.drag(row("貓.png"), lineOf(1), {
      before: () => {
        expect(carried()?.textContent).toBe("貓.png");
        expect(dropLine()?.getBoundingClientRect().top).toBeGreaterThan(lineOf(1).y);
      },
    });
    expect(carried()).toBeNull();
    expect(dropLine()).toBeNull();
    await expect.poll(() => drawnIn(paneOf("茶"))).toHaveLength(1);
    clock.advance(3000);
    await expect.poll(() => vault.textOf("茶.md")).toBe("一\n二\n![[貓.png]]\n三\n");
    expect(await filesOf(vault)).toEqual(before);
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(() => textIn("茶")).not.toContain("貓");
  });

  test("a click on it does nothing, nor does a drag called off or let go of elsewhere", async () => {
    const { router } = await openNote();
    const [from, to] = [row("貓.png"), lineOf(1)];
    const text = textIn("茶");
    await mouse.click(from.x, from.y);
    await mouse.drag(from, { x: from.x + 3, y: from.y });
    await mouse.drag(from, to, {
      before: async () => {
        expect(dropLine()).not.toBeNull();
        await userEvent.keyboard("{Escape}");
        expect(dropLine()).toBeNull();
      },
    });
    await mouse.drag(from, { x: from.x, y: from.y + 60 }, { via: [to] });
    expect(carried()).toBeNull();
    expect(textIn("茶")).toBe(text);
    expect(addressOf(router)).toBe("/n/茶.md");
  });

  test("a note is not: that is dragged nowhere", async () => {
    await openNote();
    const text = textIn("茶");
    await mouse.drag(row("茶.md"), lineOf(1), { before: () => expect(dropLine()).toBeNull() });
    expect(textIn("茶")).toBe(text);
  });

  test("goes on offline, on a vault straight on a server", async () => {
    showFileTreeIn("日記本");
    const { goOffline } = await openWithPhone(
      { "茶.md": "一\n二\n", "貓.png": "圖" },
      "/n/茶.md",
      new Date(2026, 6, 23, 15, 30),
    );
    await expect.poll(() => textIn("茶")).toContain("二");
    goOffline();
    await mouse.drag(row("貓.png"), lineOf(0));
    await expect.poll(() => textIn("茶")).toContain("![[貓.png]]");
    expect(noticesShown().filter((text) => text.includes("圖片"))).toEqual([]);
  });
});

describe("with the note and a canvas side by side", () => {
  const open = async () => {
    const app = await openCanvas(vaultWith({ nodes: [], edges: [] }, files), {
      place: { x: -300, y: -200, zoom: 1 },
    });
    await clickBeside(treeRow("茶"));
    await expect.poll(shown).toEqual(["板.canvas", "「茶」"]);
    await expect.poll(() => textIn("茶")).toContain("三");
    await settled();
    return app;
  };
  const board = () => inPane(paneOf("板.canvas"), canvasSnapshot);
  const onBoard = () => middleOfRect(paneOf("板.canvas").getBoundingClientRect());

  test("it goes to the one it is let go of in, over the other on the way", async () => {
    const { vault, clock } = await open();
    await mouse.drag(row("貓.png"), lineOf(0), { via: [onBoard()] });
    await settled();
    await expect.poll(() => textIn("茶")).toContain("![[貓.png]]");
    expect(board()).toMatchObject({ cards: [], gesture: "idle", drag: undefined });
    const text = textIn("茶");

    await mouse.drag(row("貓.png"), onBoard(), {
      via: [lineOf(0)],
      before: () => expect(dropLine()).toBeNull(),
    });
    await settled();
    expect(board().cards).toHaveLength(1);
    expect(textIn("茶")).toBe(text);
    clock.advance(3000);
    await expect.poll(() => vault.textOf("茶.md")).toBe("一\n![[貓.png]]\n二\n三\n");
  });
});
