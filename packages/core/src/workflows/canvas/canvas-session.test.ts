// When a canvas (白板) edited here is written, and what comes of its file
// changed, moved, deleted or out of reach meanwhile: no edit is ever lost.
import { describe, expect, test } from "vitest";
import { BIG_CANVAS_PATH, bigCanvas, parseCanvas } from "../../core/canvas/index.ts";
import type { NotePath, Vault } from "../../core/vault/index.ts";
import { createMemoryVault } from "../../core/vault/memory-vault.ts";
import { notePath } from "../../core/vault/vault-contract.ts";
import { encodeUtf8 } from "../../lib/utf8/index.ts";
import { panic } from "../../lib/result/index.ts";
import { SIZE_LIMITS } from "../../sync/index.ts";
import type { RemoteSync } from "../../sync/remote-sync.ts";
import { done } from "../turns-testing.ts";
import { openCanvasAt } from "./canvas-testing.ts";

const BOARD = notePath("圖/板.canvas");
const COPY = "圖/板（Kushi 衝突 12-10 09.05）.canvas";
const TEA = notePath("札記/茶.md");
const RED = notePath("札記/紅茶.md");

/** 甲 at `x`, and the note 茶 at `file`. */
const board = (x: number, file: string = TEA) =>
  `{"nodes":[{"id":"甲","type":"text","text":"甲","x":${x},"y":0,"width":200,"height":120},` +
  `{"id":"茶","type":"file","file":"${file}","x":0,"y":300,"width":200,"height":120}],"edges":[]}`;
/** What `text` holds once 茶 is at `x`. */
const teaAt = (text: string, x: number) => text.replace('"x":0,"y":300', `"x":${x},"y":300`);

/** `board` made larger by 甲's text, to `bytes`. */
const boardOf = (bytes: number, x: number, file?: string) => {
  const more = bytes - encodeUtf8(board(0)).byteLength;
  return board(x, file).replace('"text":"甲"', `"text":"甲${"a".repeat(more)}"`);
};
/** As large as it may be: a longer number for the place of a card is too much. */
const LIMIT = SIZE_LIMITS.note;

/** The canvas, of `text`, open in a vault with the note 茶; `remote`, what that tells of its server. */
const open = async (text = board(0), remote?: RemoteSync) => {
  const memory = createMemoryVault({
    name: "筆記庫",
    files: { [BOARD]: text, [TEA]: "茶的內容\n" },
  });
  const vault = remote === undefined ? memory : { ...memory, remote };
  const canvas = await openCanvasAt(vault, BOARD);
  return { ...canvas, vault, textOf: (path: string = BOARD) => vault.textOf(path) };
};

describe("when it is written", () => {
  test("one change after another is one save, of the last", async () => {
    const { drag, wait, writes } = await open();
    for (const step of [20, 30, 40]) {
      await drag("甲", step);
      await wait(2000);
    }
    expect(writes).toEqual([]);
    await wait(1000);
    expect(writes).toEqual([board(90)]);
    await wait(60_000);
    expect(writes).toHaveLength(1);
  });

  test("however long the changes go on, within fifteen seconds of the first", async () => {
    const { drag, wait, writes } = await open();
    for (let step = 0; step < 7; step += 1) {
      await drag("甲", 10);
      await wait(2000);
    }
    expect(writes).toEqual([]);
    await drag("甲", 10);
    await wait(2000);
    expect(writes).toEqual([board(80)]);
  });

  test("changed back, nothing is", async () => {
    const { session, drag, undo, wait, writes } = await open();
    await drag("甲", 50);
    undo();
    await wait(3000);
    expect(session.unsaved()).toBe(false);
    expect(writes).toEqual([]);
  });

  test("in the middle of a drag, nothing is; what was changed before it goes with it", async () => {
    const { drag, wait, writes } = await open();
    await drag("甲", 20);
    await drag("甲", 30, async () => {
      await wait(60_000);
      expect(writes).toEqual([]);
    });
    await wait(3000);
    expect(writes).toEqual([board(50)]);
  });

  test("a change during a save goes in the next, never two at once", async () => {
    const memory = createMemoryVault({ name: "筆記庫", files: { [BOARD]: board(0) } });
    const first = Promise.withResolvers<void>();
    let running = 0;
    let most = 0;
    const slow: Vault["writeNote"] = async (...args) => {
      running += 1;
      most = Math.max(most, running);
      await first.promise;
      const written = await memory.writeNote(...args);
      running -= 1;
      return written;
    };
    const { drag, wait, writes } = await openCanvasAt({ ...memory, writeNote: slow }, BOARD);
    await drag("甲", 20);
    await wait(3000);
    expect(running).toBe(1);
    await drag("甲", 30);
    await wait(3000);
    first.resolve();
    await done();
    expect(memory.textOf(BOARD)).toBe(board(50));
    expect(writes).toEqual([board(20), board(50)]);
    expect(most).toBe(1);
  });
});

describe("changed elsewhere", () => {
  test("what Kushi wrote itself is neither read again nor shown anew", async () => {
    const { store, drag, wait, comeBack, reads, writes } = await open();
    await drag("甲", 50);
    await wait(3000);
    expect(writes).toHaveLength(1);
    const before = store.state();
    await comeBack();
    expect(reads).toEqual([]);
    expect(store.state()).toBe(before);
  });

  test("with nothing to write, it is what the file is now, where the person was, and what was done can be undone", async () => {
    const { store, vault, drag, undo, wait, comeBack, xOf, textOf } = await open();
    await drag("甲", 50);
    await wait(3000);
    const { view } = store.state();
    vault.writeOutside(BOARD, teaAt(board(50), 500));
    await comeBack();
    expect([xOf("甲"), xOf("茶")]).toEqual([50, 500]);
    expect(store.state().view).toEqual(view);
    undo();
    await wait(3000);
    // Only what was done here is taken back.
    expect(textOf()).toBe(teaAt(board(0), 500));
  });

  test("in the middle of a drag, the card goes on from where it now is", async () => {
    const { store, vault, drag, wait, comeBack, textOf } = await open();
    await drag("甲", 50, async () => {
      vault.writeOutside(BOARD, board(300));
      await comeBack();
      expect(store.state().preview?.rects[0]?.rect.x).toBe(350);
    });
    await wait(3000);
    expect(textOf()).toBe(board(350));
  });

  test("deleted, with something to write it asks; put back, all is there", async () => {
    const { session, vault, drag, wait, news, lastNews, textOf } = await open();
    await drag("甲", 50);
    vault.deleteOutside(BOARD);
    await wait(3000);
    const gone = lastNews("Gone");
    expect(gone.path).toBe(BOARD);
    await wait(60_000);
    expect(textOf()).toBeUndefined();
    expect(session.unsaved()).toBe(true);
    gone.putBack();
    await done();
    expect(textOf()).toBe(board(50));
    expect(session.unsaved()).toBe(false);
    expect(news()).toEqual([gone]);
  });

  test("deleted, with nothing to write it is not there, and nobody is asked", async () => {
    const { session, vault, wait, comeBack, news, textOf } = await open();
    vault.deleteOutside(BOARD);
    await comeBack();
    expect(session.status().shows).toBe("gone");
    await wait(60_000);
    expect(news()).toEqual([]);
    expect(textOf()).toBeUndefined();
  });

  test("into no canvas, with something to write: that is kept beside it", async () => {
    const { session, vault, drag, wait, news, textOf } = await open();
    await drag("甲", 50);
    vault.writeOutside(BOARD, "壞掉了");
    await wait(3000);
    expect(session.status().shows).toBe("unreadable");
    expect(textOf(COPY)).toBe(board(50));
    expect(textOf()).toBe("壞掉了");
    expect(news()).toEqual([{ _tag: "KeptBoth", path: BOARD, copy: COPY }]);
  });
});

describe("not written", () => {
  test("it says so, keeps the change, and trying again writes it", async () => {
    const { session, vault, drag, wait, lastNews, lastTold, textOf } = await open();
    vault.failWrites(true);
    await drag("甲", 50);
    await wait(3000);
    const failed = lastNews("SaveFailed");
    expect(session.unsaved()).toBe(true);
    vault.failWrites(false);
    failed.tryAgain();
    await done();
    expect(textOf()).toBe(board(50));
    expect(session.unsaved()).toBe(false);
    expect(lastTold()).toEqual({ _tag: "SaveFailureOver", path: BOARD });
  });

  test("grown over the size limit: it can only be made smaller, and then it is written", async () => {
    const { session, store, drag, remove, wait, news, lastTold, textOf } = await open(
      boardOf(LIMIT, 0),
    );
    await drag("甲", 50);
    await wait(3000);
    expect(news()).toMatchObject([{ _tag: "TooLarge", path: BOARD, limit: LIMIT }]);
    expect(textOf() === boardOf(LIMIT, 0)).toBe(true);
    expect(store.state().allowed).toBe("less");
    expect(session.unsaved()).toBe(true);
    // It cannot be moved now, but a card can be taken off.
    await drag("甲", 50);
    remove("茶");
    expect(store.state().allowed).toBe("all");
    await wait(3000);
    expect(textOf()).not.toContain(TEA);
    expect(textOf()).toContain('"x":50,');
    expect(session.unsaved()).toBe(false);
    expect(lastTold()).toEqual({ _tag: "SaveFailureOver", path: BOARD });
  });

  test("over the limit, the canvas is measured once a card is written, not for each key", async () => {
    const long = (text: string) =>
      board(0).replace(
        '"nodes":[',
        `"nodes":[{"id":"長","type":"text","text":"${text}","x":9000,"y":0,"width":200,"height":120},`,
      );
    const room = LIMIT - encodeUtf8(long("")).byteLength;
    const { store, send, drag, wait, lastTold, textOf } = await open(long("a".repeat(room)));
    await drag("甲", 50);
    await wait(3000);
    expect(store.state().allowed).toBe("less");
    send({ type: "write", card: "甲", time: 0 });
    send({ type: "typed", text: "" });
    // Small enough again, which is not known yet.
    expect(store.state().allowed).toBe("less");
    send({ type: "finish" });
    // At once, before it is saved.
    expect(store.state().allowed).toBe("all");
    await wait(3000);
    expect(textOf()).toContain('"id":"甲","type":"text","text":"","x":50,');
    expect(lastTold()).toEqual({ _tag: "SaveFailureOver", path: BOARD });
  });
});

describe("a note on it renamed in Kushi while it can hold no change", () => {
  test("into no canvas elsewhere: what it was is never written over that", async () => {
    const canvas = await open();
    const { session, vault, drag, wait, comeBack, writes, cards, textOf } = canvas;
    const outside = `壞掉了 ${TEA}`;
    vault.writeOutside(BOARD, outside);
    await comeBack();
    expect(session.status().shows).toBe("unreadable");
    expect(await canvas.moveInKushi(TEA, RED)).toBe("NotHeld");
    await wait(60_000);
    expect(session.unsaved()).toBe(false);
    expect(writes).toEqual([]);
    expect(textOf()).toBe(outside);
    // Made a canvas again elsewhere, it goes on from there.
    vault.writeOutside(BOARD, board(40, RED));
    await comeBack();
    expect(session.status().shows).toBe("canvas");
    expect(cards()).toEqual(["甲", RED]);
    await drag("甲", 10);
    await wait(3000);
    expect(textOf()).toBe(board(50, RED));
  });

  test("taken over the size limit by the longer name alone: its file is another's to write, and nothing is left to save", async () => {
    const canvas = await open(boardOf(LIMIT, 0));
    const { session, store, vault, wait, news, writes, cards } = canvas;
    expect(await canvas.moveInKushi(TEA, RED)).toBe("NotHeld");
    // As the move does with a file nobody holds (`moveRewritingLinks`).
    vault.writeOutside(BOARD, boardOf(LIMIT, 0, RED));
    canvas.file().readAgain();
    await done();
    expect(cards()[1]).toBe(RED);
    expect(store.state().allowed).toBe("none");
    await wait(60_000);
    expect(session.unsaved()).toBe(false);
    expect(writes).toEqual([]);
    expect(news()).toEqual([]);
  });
});

describe("a note whose card was taken off", () => {
  test("renamed in Kushi since: undone, the card has it where it is", async () => {
    const canvas = await open();
    canvas.remove("茶");
    expect(await canvas.moveInKushi(TEA, RED)).toBe("Unchanged");
    canvas.undo();
    expect(canvas.cards()).toEqual(["甲", RED]);
    await canvas.wait(3000);
    expect(canvas.textOf()).toBe(board(0, RED));
  });

  test("renamed by another program since: only what came after it can be undone", async () => {
    const { vault, store, drag, remove, undo, wait, comeBack, cards, xOf, textOf } = await open();
    remove("茶");
    await drag("甲", 50);
    vault.deleteOutside(TEA);
    vault.writeOutside(RED, "茶的內容\n");
    await comeBack();
    undo();
    expect(xOf("甲")).toBe(0);
    expect(store.state().editing).toMatchObject({ undos: [], redos: [expect.anything()] });
    undo();
    expect(cards()).toEqual(["甲"]);
    await wait(3000);
    expect(textOf()).not.toContain("茶.md");
  });

  test.for([
    ["the note", TEA, RED, RED],
    ["its folder", notePath("札記"), notePath("筆記"), notePath("筆記/茶.md")],
  ] as const)(
    "renamed on another device since, %s: undone, the card has it where it is",
    async ([, from, to, now]) => {
      let moved: ((from: NotePath, to: NotePath) => void) | undefined;
      const { vault, remove, undo, wait, list, cards, textOf } = await open(board(0), {
        online: () => true,
        subscribe: () => () => undefined,
        watchMoves: (listener) => {
          moved = listener;
          return () => undefined;
        },
      });
      remove("茶");
      await wait(3000);
      // Told of the move first: listed without the note where it was, it is not taken for gone.
      moved?.(from, to);
      vault.deleteOutside(TEA);
      vault.writeOutside(now, "茶的內容\n");
      await list();
      undo();
      expect(cards()).toEqual(["甲", now]);
      await wait(3000);
      expect(textOf()).toBe(board(0, now));
    },
  );
});

describe("moved in Kushi", () => {
  test("a note on it: it names the note where it is, with what was not written yet", async () => {
    const canvas = await open();
    const { drag, undo, wait, cards, textOf } = canvas;
    await drag("甲", 50);
    expect(await canvas.moveInKushi(TEA, RED)).toBe("Written");
    expect(cards()).toEqual(["甲", RED]);
    await drag("甲", 10);
    await wait(3000);
    expect(textOf()).toBe(board(60, RED));
    expect(textOf(COPY)).toBeUndefined();
    // Undone, it does not name the note where it was.
    undo();
    undo();
    await wait(3000);
    expect(textOf()).toBe(board(0, RED));
  });

  test("the canvas itself, looked at while it moves: it is never said to be gone", async () => {
    const { session, vault, file, comeBack, xOf } = await open();
    const said: string[] = [];
    session.subscribe(() => said.push(session.status().shows));
    const to = notePath("圖/新的板.canvas");
    const moving = file();
    const resume = await moving.hold();
    // At the path the session still has there is nothing now.
    vault.deleteOutside(BOARD);
    vault.writeOutside(to, board(300));
    await comeBack();
    expect(session.status().shows).toBe("canvas");
    moving.movedTo(to);
    resume();
    await done();
    expect(session.path()).toBe(to);
    // Looked at again once it is there.
    expect(xOf("甲")).toBe(300);
    expect(said).toEqual([]);
  });
});

describe("on a canvas of over a thousand cards", () => {
  const BIG = notePath(BIG_CANVAS_PATH);
  const { text } = bigCanvas();
  /** The cards in the group 散步與城市; the view is on the first. */
  const openAtGroup = async () => {
    const canvas = parseCanvas(text);
    const { nodes } = canvas._tag === "Ok" ? canvas.value : panic("the big canvas is not one");
    const group = nodes.filter(
      (node) => node.kind === "file" && node.file.includes("/散步與城市/"),
    );
    const { id, rect } = group[0] ?? panic("no card in the group");
    const vault = createMemoryVault({ name: "筆記庫", files: { [BIG]: text } });
    const place = { x: rect.x - 100, y: rect.y - 100, zoom: 1 };
    const opened = await openCanvasAt(vault, BIG, place);
    return { ...opened, vault, first: id, group: group.map((node) => node.id) };
  };
  /** The lines of the file that are not as in the one opened. */
  const changed = (after: string | undefined) => {
    const lines = text.split("\n");
    return (after ?? "").split("\n").filter((line, index) => line !== lines[index]);
  };

  test("a group's worth of cards moves as one change, and only their lines are another", async () => {
    const { vault, first, group, send, drag, wait, writes } = await openAtGroup();
    expect(group).toHaveLength(175);
    send({ type: "select", ids: group });
    await drag(first, 50);
    await wait(3000);
    expect(changed(vault.textOf(BIG))).toHaveLength(175);
    expect(writes).toHaveLength(1);
  });

  test("changed here and elsewhere: the whole of both is kept", async () => {
    const { session, store, vault, first, drag, wait, lastNews } = await openAtGroup();
    await drag(first, 40);
    const outside = text.replace('"咖啡"', '"咖啡店"');
    expect(outside).not.toBe(text);
    vault.writeOutside(BIG, outside);
    await wait(3000);
    const kept = lastNews("KeptBoth");
    expect(vault.textOf(BIG) === outside).toBe(true);
    expect(changed(vault.textOf(kept.copy))).toHaveLength(1);
    expect(session.unsaved()).toBe(false);
    expect(store.state().editing).toMatchObject({ undos: [], redos: [] });
  });
});
