// When a canvas (白板) edited here is written, and what comes of its file
// changed, moved, deleted or out of reach meanwhile: no edit is ever lost.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { Vault } from "@kushi/core/core/vault/index.ts";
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

/** `vault` with what is written to a canvas, and how often one is read, counted. */
const counted = (vault: MemoryVault) => {
  const [writes, reads]: [string[], { count: number }] = [[], { count: 0 }];
  const counting: MemoryVault = {
    ...vault,
    writeNote: (path, text, version) => {
      if (path.endsWith(".canvas")) writes.push(text);
      return vault.writeNote(path, text, version);
    },
    readNote: (path) => {
      if (path.endsWith(".canvas")) reads.count += 1;
      return vault.readNote(path);
    },
  };
  return { vault: counting, writes, reads };
};

const open = async (text = board(0)) => {
  const { vault, writes, reads } = counted(
    vaultWith(text, { "札記/茶.md": "茶的內容\n", "札記/別的.md": "別的\n" }),
  );
  const app = await openCanvas(vault, { place: { x: -200, y: -150, zoom: 1 } });
  return { ...app, writes, reads, file: (path = BOARD_PATH) => vault.textOf(path) };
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
const button = (name: string) => page.getByRole("button", { name, exact: true });

describe("when it is written", () => {
  test("one change after another is one save, of the last", async () => {
    const { clock, writes } = await open();
    for (const step of [20, 30, 40]) {
      await moveBy(step);
      clock.advance(2000);
    }
    expect(writes).toEqual([]);
    clock.advance(1000);
    await expect.poll(() => writes).toEqual([board(90)]);
    clock.advance(60_000);
    expect(writes).toHaveLength(1);
  });

  test("however long the changes go on, within fifteen seconds of the first", async () => {
    const { clock, writes } = await open();
    for (let step = 0; step < 8; step += 1) {
      await moveBy(10);
      clock.advance(2000);
    }
    await expect.poll(() => writes).toHaveLength(1);
  });

  test("changed back, nothing is", async () => {
    const { clock, writes } = await open();
    await moveBy(50);
    await userEvent.keyboard(withCommand("z"));
    clock.advance(3000);
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
    expect(writes).toEqual([]);
  });

  test("a change during a save goes in the next, never two at once", async () => {
    const { clock, vault, writes, file } = await open();
    const [first, again] = [Promise.withResolvers<void>(), vault.writeNote];
    let running = 0;
    let most = 0;
    Object.assign(vault, {
      writeNote: async (...args: Parameters<Vault["writeNote"]>) => {
        running += 1;
        most = Math.max(most, running);
        await first.promise;
        const written = await again(...args);
        running -= 1;
        return written;
      },
    });
    await moveBy(20);
    clock.advance(3000);
    await expect.poll(() => running).toBe(1);
    await moveBy(30);
    clock.advance(3000);
    first.resolve();
    await expect.poll(() => file()).toBe(board(50));
    expect(writes).toEqual([board(20), board(50)]);
    expect(most).toBe(1);
  });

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
});

describe("changed elsewhere", () => {
  test("what Kushi wrote itself is neither read again nor drawn anew", async () => {
    const { clock, reads, writes } = await open();
    await moveBy(50);
    clock.advance(3000);
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
    expect(writes).toHaveLength(1);
    const { count } = reads;
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => changes.push(...records));
    const layer = document.querySelector(".canvas-layer");
    if (layer !== null)
      observer.observe(layer, { subtree: true, childList: true, attributes: true });
    comeBack();
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
    await settled();
    observer.disconnect();
    expect(reads.count).toBe(count);
    expect(changes).toEqual([]);
  });

  test("with nothing to write, it is what the file is now, where the person was, and what was done can be undone", async () => {
    const { clock, vault, file } = await open();
    await moveBy(50);
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board(50));
    const { view } = canvasSnapshot();
    vault.writeOutside(BOARD_PATH, board(50).replace('"x":0,"y":300', '"x":500,"y":300'));
    comeBack();
    await expect.poll(() => (placeOf("茶") ?? 0) - (placeOf("甲") ?? 0)).toBe(450);
    expect(canvasSnapshot().view).toEqual(view);
    await userEvent.click(document.querySelector('[data-card="甲"]') ?? document.body);
    await userEvent.keyboard(withCommand("z"));
    clock.advance(3000);
    // Only what was done here is taken back.
    await expect.poll(() => file()).toBe(board(0).replace('"x":0,"y":300', '"x":500,"y":300'));
  });

  test("with something to write, both are kept", async () => {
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

  test("in the middle of a drag, the card goes on from where it now is", async () => {
    const { vault, clock, file } = await open();
    const from = middleOf("甲");
    await mouse.drag(
      from,
      { x: from.x + 50, y: from.y },
      {
        before: async () => {
          vault.writeOutside(BOARD_PATH, board(300));
          comeBack();
          await expect.poll(() => canvasSnapshot().drag?.rects[0]?.rect.x).toBe(350);
        },
      },
    );
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board(350));
  });

  test("deleted, with something to write it asks; put back, all is there", async () => {
    const { vault, clock, file } = await open();
    await moveBy(50);
    vault.deleteOutside(BOARD_PATH);
    clock.advance(3000);
    await userEvent.click(button("存回原處"));
    await expect.poll(() => file()).toBe(board(50));
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
  });

  test("deleted, with nothing to write it says it is not there", async () => {
    const { vault } = await open();
    vault.deleteOutside(BOARD_PATH);
    comeBack();
    await expect.element(page.getByText("找不到 Canvas")).toBeVisible();
  });

  test("into no canvas, with something to write: that is kept beside it", async () => {
    const { vault, clock, file } = await open();
    await moveBy(50);
    vault.writeOutside(BOARD_PATH, "壞掉了");
    clock.advance(3000);
    await expect.element(page.getByText("讀不懂這個 Canvas。")).toBeVisible();
    expect(file(COPY_PATH)).toBe(board(50));
    expect(file()).toBe("壞掉了");
  });
});

describe("not written", () => {
  test("it says so, keeps the change, and 再試一次 writes it", async () => {
    const { vault, clock, file } = await open();
    vault.failWrites(true);
    await moveBy(50);
    clock.advance(3000);
    await expect.element(page.getByText("「板」沒有存進去。")).toBeVisible();
    expect(canvasSnapshot().unsaved).toBe(true);
    vault.failWrites(false);
    await userEvent.click(button("再試一次"));
    await expect.poll(() => file()).toBe(board(50));
    await expect.element(page.getByText("「板」沒有存進去。")).not.toBeInTheDocument();
  });

  test("left before it could be, it still is later", async () => {
    const { vault, clock, router, file } = await open();
    vault.failWrites(true);
    await moveBy(50);
    clock.advance(3000);
    await router.navigate({ to: "/n/$", params: { _splat: "札記/別的.md" } });
    await expect.element(page.getByText("別的", { exact: true }).last()).toBeVisible();
    await expect.element(button("再試一次")).toBeVisible();
    vault.failWrites(false);
    await userEvent.click(button("再試一次"));
    await expect.poll(() => file()).toBe(board(50));
  });

  test("grown over the size limit: it can only be made smaller, and then it is written", async () => {
    // As large as it may be: a longer number for the place of a card is too much.
    const bytes = (x: number) => encodeUtf8(board(x)).byteLength;
    const long = (x: number) =>
      board(x).replace('"text":"甲"', `"text":"甲${"a".repeat(1_500_000 - bytes(0))}"`);
    const { clock, file } = await open(long(0));
    await moveBy(50);
    clock.advance(3000);
    await expect.element(page.getByText(/超過 1.5 MB 的上限，沒有存進去/)).toBeVisible();
    expect(file()).toBe(long(0));
    expect(canvasSnapshot()).toMatchObject({ allowed: "less", unsaved: true });
    // It cannot be moved now, but a card can be taken off.
    const tea = middleOf("茶");
    await mouse.click(tea.x, tea.y);
    await userEvent.keyboard("{Delete}");
    await expect.poll(() => canvasSnapshot().allowed).toBe("all");
    clock.advance(3000);
    await expect.poll(() => file()?.includes("茶")).toBe(false);
    expect(file()).toContain('"x":50,');
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
  });

  /** A canvas as large as it may be, by a long text far away from 甲; opened, and made larger by moving 甲. */
  const openOver = async () => {
    const long = (text: string) =>
      board(0).replace(
        '"nodes":[',
        `"nodes":[{"id":"長","type":"text","text":"${text}","x":9000,"y":0,"width":200,"height":120},`,
      );
    const room = LIMIT - encodeUtf8(long("")).byteLength;
    const app = await open(long("a".repeat(room)));
    await moveBy(50);
    app.clock.advance(3000);
    await expect.poll(() => canvasSnapshot().allowed).toBe("less");
    return app;
  };

  test("over the limit an image is not pasted, and it says why", async () => {
    const { vault, router } = await openOver();
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File(["x"], "a.png", { type: "image/png" }));
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: clipboardData });
    document.body.dispatchEvent(event);
    await expect
      .element(page.getByText(/^這個 Canvas 超過 1.5 MB 的上限，沒有貼上。/))
      .toBeVisible();
    await settled();
    expect(canvasSnapshot().cards).toHaveLength(2);
    expect((await vault.readBytes(notePath("圖/a.png")))._tag).toBe("Err");
    expect(addressOf(router)).toBe(`/n/${BOARD_PATH}`);
  });

  test("over the limit, the canvas is measured once a card is written, not for each key", async () => {
    const { clock, file } = await openOver();
    const { x, y } = middleOf("甲");
    await mouse.click(x, y);
    await mouse.click(x, y);
    await expect.poll(() => canvasSnapshot().writing).toBeDefined();
    await userEvent.keyboard("更長了{Backspace}{Backspace}{Backspace}{Backspace}");
    // Small enough again, which is not known yet.
    expect(canvasSnapshot().allowed).toBe("less");
    await userEvent.keyboard("{Escape}");
    // At once, before it is saved.
    await expect.poll(() => canvasSnapshot().allowed).toBe("all");
    clock.advance(3000);
    await expect.poll(() => file()).toContain('"id":"甲","type":"text","text":"","x":50,');
    await expect.element(notSaved()).not.toBeInTheDocument();
  });
});

const rename = async (row: string, to: string) => {
  await userEvent.click(page.getByRole("treeitem", { name: row }), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: /^改名/ }));
  await userEvent.keyboard(withCommand("a"));
  await userEvent.keyboard(`${to}{Enter}`);
};
/** The note 茶 renamed to `to`, from the file tree. */
const renameTea = async (vault: MemoryVault, to = "紅茶") => {
  await userEvent.click(page.getByRole("treeitem", { name: "札記" }));
  await rename("茶", `${to}.md`);
  await expect.poll(() => vault.textOf(`札記/${to}.md`)).toBe("茶的內容\n");
};
const RED = "札記/紅茶.md";
const notSaved = () => page.getByText(/沒有存進去/);

/** `board` made larger by 甲's text, to `bytes`. */
const boardOf = (bytes: number, x: number, file?: string) => {
  const more = bytes - encodeUtf8(board(0)).byteLength;
  return board(x, file).replace('"text":"甲"', `"text":"甲${"a".repeat(more)}"`);
};
const LIMIT = 1_500_000;

describe("a note on it renamed in Kushi while it can hold no change", () => {
  test("into no canvas elsewhere: what it was is never written over that", async () => {
    const { vault, clock, writes, file } = await open();
    const outside = "壞掉了 札記/茶.md";
    vault.writeOutside(BOARD_PATH, outside);
    comeBack();
    await expect.element(page.getByText("讀不懂這個 Canvas。")).toBeVisible();
    await renameTea(vault);
    await expect.element(page.getByText(/這 1 個 Canvas 的連結沒有更新/)).toBeVisible();
    clock.advance(60_000);
    await expect.poll(asksToConfirmLeaving).toBe(false);
    expect(writes).toEqual([]);
    expect(file()).toBe(outside);
    // Made a canvas again elsewhere, it goes on from there.
    vault.writeOutside(BOARD_PATH, board(40, RED));
    comeBack();
    await expect.poll(() => canvasSnapshot().cards.map(({ name }) => name)).toEqual(["甲", "紅茶"]);
    await moveBy(10);
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board(50, RED));
  });

  test("over the size limit: its file is written as a closed one's, and nothing is left to save", async () => {
    const { vault, clock, file } = await open(boardOf(LIMIT + 100, 0));
    await renameTea(vault);
    await expect.poll(() => file()).toBe(boardOf(LIMIT + 100, 0, RED));
    await expect.element(page.getByText("更新了 1 個 Canvas 的連結。")).toBeVisible();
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

  test("taken over the limit by the longer name alone: so too", async () => {
    const { vault, clock, file } = await open(boardOf(LIMIT, 0));
    await renameTea(vault);
    await expect.poll(() => file()).toBe(boardOf(LIMIT, 0, RED));
    await expect.poll(() => canvasSnapshot()).toMatchObject({ allowed: "none", unsaved: false });
    clock.advance(60_000);
    await settled();
    expect(canvasSnapshot().unsaved).toBe(false);
    await expect.element(notSaved()).not.toBeInTheDocument();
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

describe("a note whose card was taken off", () => {
  const take = async (id: string) => {
    const { x, y } = middleOf(id);
    await mouse.click(x, y);
    await userEvent.keyboard("{Delete}");
    await settled();
  };
  const undo = async () => {
    await userEvent.keyboard(withCommand("z"));
    await settled();
  };
  const names = () => canvasSnapshot().cards.map(({ name }) => name);

  test("renamed in Kushi since: undone, the card has it where it is", async () => {
    const { vault, clock, file } = await open();
    await take("茶");
    await renameTea(vault);
    document.querySelector<HTMLElement>(".canvas-pane")?.focus();
    await undo();
    await expect.poll(names).toEqual(["甲", "紅茶"]);
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board(0, RED));
  });

  test("renamed by another program since: only what came after it can be undone", async () => {
    const { vault, clock, file } = await open();
    await take("茶");
    await moveBy(50);
    vault.deleteOutside("札記/茶.md");
    vault.writeOutside(RED, "茶的內容\n");
    comeBack();
    await userEvent.click(page.getByRole("treeitem", { name: "札記" }));
    await expect.element(page.getByRole("treeitem", { name: "紅茶" })).toBeVisible();
    document.querySelector<HTMLElement>(".canvas-pane")?.focus();
    await undo();
    expect(canvasSnapshot()).toMatchObject({ canUndo: false, canRedo: true });
    expect(names()).toEqual(["甲"]);
    clock.advance(3000);
    await expect.poll(() => file()).not.toContain("茶.md");
  });
});

describe("moved in Kushi", () => {
  test("a note on it: it names the note where it is, with what was not written yet", async () => {
    const { vault, clock, file } = await open();
    await moveBy(50);
    await userEvent.click(page.getByRole("treeitem", { name: "札記" }));
    await rename("茶", "紅茶.md");
    await expect.poll(() => vault.textOf("札記/紅茶.md")).toBe("茶的內容\n");
    await expect.poll(() => canvasSnapshot().cards.map(({ name }) => name)).toEqual(["甲", "紅茶"]);
    await moveBy(10);
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board(60, "札記/紅茶.md"));
    expect(file(COPY_PATH)).toBeUndefined();
    // Undone, it does not name the note where it was.
    await userEvent.keyboard(withCommand("zz"));
    clock.advance(3000);
    await expect.poll(() => file()).toBe(board(0, "札記/紅茶.md"));
  });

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

  test("the canvas itself, looked at while it moves: it is never said to be gone", async () => {
    const { vault, router } = await open();
    const [moving, moved] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const { moveFile } = vault;
    Object.assign(vault, {
      moveFile: async (...args: Parameters<Vault["moveFile"]>) => {
        const done = await moveFile(...args);
        moving.resolve();
        await moved.promise;
        return done;
      },
    });
    const said: string[] = [];
    const observer = new MutationObserver(() => {
      if (document.body.textContent.includes("找不到 Canvas")) said.push("gone");
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    await rename("板.canvas", "新的板.canvas");
    await moving.promise;
    // At the path the session still has there is nothing now; every read of it is done before the move is.
    const { readVersion, readNote } = vault;
    let looks = 0;
    const counting =
      <A extends unknown[], T>(read: (...args: A) => Promise<T>) =>
      async (...args: A) => {
        looks += 1;
        return read(...args).finally(() => {
          looks -= 1;
        });
      };
    Object.assign(vault, { readVersion: counting(readVersion), readNote: counting(readNote) });
    comeBack();
    await settled();
    await expect.poll(() => looks).toBe(0);
    await settled();
    expect(said).toEqual([]);
    vault.writeOutside("圖/新的板.canvas", board(300));
    moved.resolve();
    await expect.poll(() => addressOf(router)).toBe("/n/圖/新的板.canvas");
    // Looked at again once it is there.
    await expect.poll(() => (placeOf("甲") ?? 0) - (placeOf("茶") ?? 0)).toBe(300);
    observer.disconnect();
    expect(said).toEqual([]);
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
