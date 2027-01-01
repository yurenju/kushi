// The links in the text cards (文字卡片) of an open canvas (白板) when a file
// is renamed or moved: they go on pointing to it, with what is not saved yet
// kept, in the card being written in too, and nothing undone puts the old
// ones back. What becomes of a closed canvas is for link-rewrite.test.ts.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { BOARD_PATH, middleOf, openCanvas, pane, vaultWith } from "./canvas-testing.ts";
import { paneOnScreen } from "./canvas/canvas-on-screen.ts";
import { keepCanvasPlace } from "./canvas/canvas-places.ts";
import { canvasSnapshot, settled } from "./canvas/snapshot.ts";
import { comeBack, showFileTreeIn, unmountApps } from "./testing.tsx";
import { notices } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";
import { compose, frame } from "./typing-testing.ts";

afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
  localStorage.clear();
});

const TEA = notePath("札記/茶.md");
const RED = notePath("札記/紅茶.md");
/** Two text cards, `one` linking to the note 茶. */
const board = (one = "看 [[茶|那篇]]", two = "乙的文字", x = 0) =>
  `{"nodes":[{"id":"甲","type":"text","text":"${one}","x":${x},"y":0,"width":260,"height":120},` +
  `{"id":"乙","type":"text","text":"${two}","x":400,"y":0,"width":200,"height":120}],"edges":[]}`;
const place = { x: -200, y: -150, zoom: 1 };

const press = (keys: string) => userEvent.keyboard(keys);
const withCommand = (keys: string) => `{ControlOrMeta>}${keys}{/ControlOrMeta}`;
const editor = () => paneOnScreen()?.editor() ?? panic("no card is being written in");
const write = async (id: string, typed: string) => {
  const { x, y } = middleOf(id);
  await mouse.doubleClick(x, y);
  await settled();
  await press(`${withCommand("{End}")}${typed}`);
  await editor().settled();
};
const drag = async (id: string, x: number) => {
  const from = middleOf(id);
  await mouse.drag(from, { x: from.x + x, y: from.y });
  await settled();
};
const undo = async () => {
  pane().element().focus();
  await press(withCommand("z"));
  await settled();
};
const row = (name: string) => page.getByRole("treeitem", { name, exact: true });
const rename = async (name: string, to: string) => {
  await userEvent.click(row(name), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: /^改名/ }));
  await press(`${withCommand("a")}${to}{Enter}`);
};
const renameTea = async () => {
  await userEvent.click(row("札記"));
  await rename("茶", "紅茶.md");
};

describe("in local mode", () => {
  const open = async (text = board()) => {
    const vault = vaultWith(text, { [TEA]: "茶的內容\n" });
    const app = await openCanvas(vault, { place });
    return { ...app, file: (path = BOARD_PATH) => vault.textOf(path) };
  };

  test("a note renamed: the card on the open canvas links to it, saved with nothing else", async () => {
    const { file, clock } = await open();
    await renameTea();
    await expect.poll(notices).toBe("已改名為「紅茶」。更新了 1 個 Canvas 的連結。復原");
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board("看 [[紅茶|那篇]]"));
  });

  test("with changes not saved: they stay, and undoing them, also what was typed, never puts the old link back", async () => {
    const { file, clock } = await open();
    await drag("甲", 40);
    await write("甲", "一");
    await press("{Escape}");
    await renameTea();
    await expect.poll(notices).toBe("已改名為「紅茶」。更新了 1 個 Canvas 的連結。復原");
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board("看 [[紅茶|那篇]]一", undefined, 40));
    await undo();
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board("看 [[紅茶|那篇]]", undefined, 40));
    await undo();
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board("看 [[紅茶|那篇]]"));
  });

  test("a link of a card that was changed since: undone, it is the note's new name", async () => {
    const { file, clock } = await open();
    await write("甲", `${withCommand("a")}沒有連結`);
    await press("{Escape}");
    await renameTea();
    await expect.poll(notices).toContain("已改名為「紅茶」。");
    await undo();
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board("看 [[紅茶|那篇]]"));
  });

  test("the canvas itself moved: a relative link in a card is written from where it is now", async () => {
    const { vault, file } = await open(board("[茶](../札記/茶.md)"));
    await userEvent.click(row("板.canvas"), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: "搬移到…" }));
    await expect.element(page.getByRole("dialog").getByRole("combobox")).toHaveFocus();
    await press("/{Enter}");
    await expect.poll(() => vault.textOf("板.canvas")).toBeDefined();
    await expect.poll(() => file("板.canvas")).toBe(board("[茶](./札記/茶.md)"));
  });

  test("the card being written in as the note moves: caret, words and the link are right", async () => {
    const vault = vaultWith(board(), { [TEA]: "茶的內容\n" });
    const { moveFile } = vault;
    const held = Promise.withResolvers<void>();
    const asked = vi.fn<() => void>();
    Object.assign(vault, {
      moveFile: async (from: NotePath, to: NotePath, version: { token: string }) => {
        asked();
        await held.promise;
        return moveFile(from, to, version);
      },
    });
    const { clock } = await openCanvas(vault, { place });
    await renameTea();
    await expect.poll(() => asked.mock.calls).toHaveLength(1);
    await write("甲", "新 [[[[茶]]");
    const mounted = editor();
    held.resolve();
    await expect.poll(() => editor().text()).toBe("看 [[紅茶|那篇]]新 [[紅茶]]");
    expect(editor()).toBe(mounted);
    // Undone in the card, what was typed goes, and no link goes back.
    await press(withCommand("z"));
    await expect.poll(() => editor().text()).toBe("看 [[紅茶|那篇]]");
    await press(withCommand("{Shift>}z{/Shift}"));
    await expect.poll(() => editor().text()).toBe("看 [[紅茶|那篇]]新 [[紅茶]]");
    await press("字");
    await press("{Escape}");
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toBe(board("看 [[紅茶|那篇]]新 [[紅茶]]字"));
    await undo();
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toBe(board("看 [[紅茶|那篇]]"));
  });
});

describe("on a Kushi server", () => {
  const CANVAS = notePath(BOARD_PATH);
  const open = async (files: Readonly<Record<string, string>> = {}) => {
    showFileTreeIn("日記本");
    keepCanvasPlace("日記本", CANVAS, place);
    const app = await openWithPhone(
      { [CANVAS]: board(), [TEA]: "茶的內容\n", ...files },
      `/n/${CANVAS}`,
      new Date(2026, 11, 10, 9, 5),
    );
    await expect.element(pane()).toBeVisible();
    await settled();
    return { ...app, stored: async () => (await app.onServer(CANVAS))?.text };
  };
  const save = async ({ clock }: Awaited<ReturnType<typeof open>>) => {
    clock.advance(3000);
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
  };

  test("the server rewrites the card, the open canvas shows it, and the app writes nothing", async () => {
    const app = await open();
    await renameTea();
    await expect.poll(notices).toBe("已改名為「紅茶」。更新了 1 個 Canvas 的連結。復原");
    await save(app);
    expect(await app.stored()).toBe(board("看 [[紅茶|那篇]]"));
    await drag("甲", 40);
    await save(app);
    await expect.poll(app.stored).toBe(board("看 [[紅茶|那篇]]", undefined, 40));
    expect(await app.filesOnServer()).toEqual([CANVAS, RED].toSorted());
  });

  test("come back to once the server moved the note, before the app is told: the links are changed once", async () => {
    // Changed once more, the new link would be taken for one to the other 葉.
    const app = await open({ [CANVAS]: board("[[根]]"), "根.md": "", "札記/葉.md": "" });
    const told = Promise.withResolvers<void>();
    app.beforeMoveIsTold(() => told.promise);
    await rename("根", "葉.md");
    await expect.poll(app.stored).toBe(board("[[葉]]"));
    comeBack();
    await settled();
    await frame();
    told.resolve();
    await expect.poll(notices).toContain("已改名為「紅茶」。");
    await save(app);
    await expect
      .poll(() => document.querySelector('[data-card="甲"]')?.textContent)
      .toContain("[[葉]]");
    expect(await app.stored()).toBe(board("[[葉]]"));
  });

  test.for(["online", "offline"] as const)(
    "renamed on the other device with changes here not saved, %s: both are kept, undone too",
    async (where) => {
      const app = await open();
      if (where === "offline") app.goOffline();
      await write("甲", "一");
      await press("{Escape}");
      if (where === "offline") await save(app);
      await app.renameThere(TEA, RED);
      if (where === "offline") app.comeBack();
      else await save(app);
      await expect.poll(app.stored).toBe(board("看 [[紅茶|那篇]]一"));
      await expect
        .poll(() => document.querySelector('[data-card="甲"]')?.textContent)
        .toBe("看 [[紅茶|那篇]]一");
      await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
      await undo();
      await save(app);
      await expect.poll(app.stored).toBe(board("看 [[紅茶|那篇]]"));
      expect(await app.filesOnServer()).toEqual([CANVAS, RED].toSorted());
    },
  );

  test("renamed on the other device after the link was taken out here: undone, it is the new name", async () => {
    const app = await open();
    await write("甲", `${withCommand("a")}沒有連結`);
    await press("{Escape}");
    await save(app);
    await app.renameThere(TEA, RED);
    await expect.poll(async () => (await app.vault.readVersion(RED))._tag).toBe("Ok");
    await undo();
    await save(app);
    await expect.poll(app.stored).toBe(board("看 [[紅茶|那篇]]"));
  });

  test.runIf(inChromium)(
    "renamed here while a word is composed in the card: the word is not cut off, and the link follows",
    async () => {
      const app = await open();
      const held = Promise.withResolvers<void>();
      app.beforeMove(() => held.promise);
      await renameTea();
      await expect.poll(app.movesAsked).toBe(1);
      await write("甲", "");
      await compose("ㄅㄚ");
      held.resolve();
      await expect.poll(notices).toContain("已改名為「葉」。");
      expect(editor().composing()).toBe(true);
      await cdp().send("Input.insertText", { text: "八" });
      await expect.poll(() => editor().text()).toBe("看 [[紅茶|那篇]]八");
      await press("{Escape}");
      await save(app);
      await expect.poll(app.stored).toBe(board("看 [[紅茶|那篇]]八"));
    },
  );
});
