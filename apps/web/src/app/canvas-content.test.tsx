// What the cards of a canvas (白板) show, and how much of it at each zoom:
// the texts of notes, read only where the person stops to look, their names,
// blocks of colour. Told by the snapshot, as in canvas.test.tsx.
import { afterEach, describe, expect, type MockInstance, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { BIG_CANVAS_PATH, bigCanvas, type View } from "@kushi/core/core/canvas/index.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { NoteTooLarge } from "@kushi/core/core/vault/index.ts";
import { COFFEE_CUP_PNG } from "@kushi/core/core/vault/sample-images.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import {
  canvasSnapshot,
  cardsLoaded,
  checkCanvas,
  rectInClient,
  settled,
  toClient,
} from "./canvas/snapshot.ts";
import {
  BOARD_PATH,
  card,
  middleOf,
  middleOfRect,
  openCanvas,
  pane,
  vaultWith as boardVault,
} from "./canvas-testing.ts";
import { comeBack, unmountApps } from "./testing.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const file = (id: string, x: number, name: string, more: object = {}) => ({
  id,
  type: "file",
  x,
  y: 0,
  width: 300,
  height: 200,
  file: name,
  ...more,
});

const vaultWith = (
  nodes: readonly object[],
  files: Parameters<typeof boardVault>[1],
  edges: readonly object[] = [],
) => boardVault({ nodes, edges }, files);
const open = (vault: MemoryVault, place?: View, path = BOARD_PATH) =>
  openCanvas(vault, { path, place });

const AT_START: View = { x: -20, y: -20, zoom: 1 };

const article = (id: string) =>
  document.querySelector<HTMLElement>(`[data-card="${id}"]`) ?? panic(`no card ${id}`);
const bodyOf = (id: string) =>
  article(id).querySelector<HTMLElement>(".canvas-card-body") ?? panic(`${id} has no body`);
const textOf = (id: string) => article(id).querySelector<HTMLElement>(".kushi-editor-text");
const linesOf = (id: string) =>
  (textOf(id)?.innerText ?? "").split("\n").filter((line) => line.trim() !== "");
/** Where `words` are written on the card. */
const wordsOn = (id: string, words: string): DOMRect => {
  const nodes = document.createTreeWalker(article(id), NodeFilter.SHOW_TEXT);
  while (nodes.nextNode() !== null) {
    if (nodes.currentNode.textContent?.includes(words) !== true) continue;
    const range = document.createRange();
    range.selectNodeContents(nodes.currentNode);
    return range.getBoundingClientRect();
  }
  return panic(`${words} are not on ${id}`);
};
/** Turns the wheel over the middle of the canvas and waits until it is done; `by` pixels to move, or to zoom with `keys`. */
const wheel = async (dx: number, dy: number, keys: ["Control"] | [] = []) => {
  const { view } = canvasSnapshot();
  const { x, y } = middleOfRect(canvasSnapshot().pane);
  await mouse.wheel(x, y, dx, dy, keys);
  await expect.poll(() => canvasSnapshot().view).not.toEqual(view);
  await settled();
};
/** The notes `vault` was asked for the text of, except the canvas itself; the tasks are no note. */
const readsOf = (vault: MemoryVault) => {
  const read = vi.spyOn(vault, "readNote");
  return () =>
    read.mock.calls
      .map(([path]) => String(path))
      .filter((path) => path !== BOARD_PATH && path !== taskStorePath);
};

describe("a note on a card", () => {
  const NOTE = [
    "# 標題",
    "**粗體**和[[別篇|連結]]",
    "- [ ] 買咖啡豆 ^t-a1b2c3",
    "> [!note]- 收著的",
    "> 看不到",
    "",
    "![[杯.png|40]]",
    ...Array.from({ length: 40 }, (_, line) => `第 ${line} 行`),
  ].join("\n");
  const openNote = async (text = NOTE) => {
    // The image is beside the note, not beside the canvas.
    const vault = vaultWith([file("a", 0, "夾/甲.md"), file("b", 500, "夾/甲.md")], {
      "夾/甲.md": text,
      "夾/杯.png": COFFEE_CUP_PNG,
    });
    const written = vi.spyOn(vault, "writeNote");
    const opened = await open(vault, AT_START);
    await cardsLoaded("a", "b");
    return { written, ...opened };
  };

  test("shows its name and its text as a note does, images too, without a task's ID", async () => {
    await openNote();
    expect(article("a").querySelector(".canvas-card-title")?.textContent).toBe("甲");
    expect(linesOf("a").slice(0, 4)).toEqual(["標題", "粗體和連結", "買咖啡豆", "收著的"]);
    expect(article("a").querySelector(".kushi-strong")).not.toBeNull();
    expect(textOf("a")?.querySelector("img")?.width).toBe(40);
  });

  test("does not show its frontmatter, nor when its section is gone; a text card shows all it holds", async () => {
    const vault = vaultWith(
      [
        file("a", 0, "甲.md"),
        file("gone", 320, "甲.md", { subpath: "#沒有" }),
        file("only", 640, "乙.md"),
        { ...file("text", 0, ""), type: "text", y: 240, text: "---\n字\n---" },
      ],
      {
        "甲.md": "---\ntags: [咖啡]\n---\n\n開頭\n",
        "乙.md": "---\ntags: [咖啡]\n---\n",
      },
    );
    await open(vault, AT_START);
    await cardsLoaded("a", "gone", "only", "text");
    expect(linesOf("a")).toEqual(["開頭"]);
    expect(linesOf("gone")).toEqual(["開頭"]);
    expect(linesOf("only")).toEqual([]);
    expect(linesOf("text")).toContain("字");
  });

  test("is only read: pressing a box, a link, a callout or typing changes nothing", async () => {
    const { vault, written, router } = await openNote();
    expect(document.querySelector('.canvas-pane [contenteditable="true"]')).toBeNull();
    const lines = linesOf("a");
    const boxes = () =>
      Array.from(article("a").querySelectorAll("input"), ({ checked }) => String(checked)).join();
    const checked = boxes();
    for (const [words, along] of [
      ["買咖啡豆", -12],
      ["連結", 4],
      ["收著的", -12],
      ["收著的", 4],
    ] as const) {
      const { x, y, height } = wordsOn("a", words);
      await mouse.click(x + along, y + height / 2);
      // Two clicks on it would open the note.
      const other = middleOf("b");
      await mouse.click(other.x, other.y);
    }
    const { x, y } = middleOf("a");
    await mouse.click(x, y);
    await userEvent.keyboard("字");
    await settled();
    // Selected, all of it is drawn.
    expect(linesOf("a").slice(0, lines.length)).toEqual(lines);
    expect(boxes()).toBe(checked);
    expect(router.state.location.pathname).toContain("canvas");
    expect(vault.textOf("夾/甲.md")).toBe(NOTE);
    expect(written).not.toHaveBeenCalled();
    // Showing a note is not opening it.
    expect(JSON.stringify(localStorage)).not.toContain("夾/甲.md");
  });

  test("scrolls with the wheel once selected, all of it, and moves nothing else at its end", async () => {
    await openNote();
    const { view } = canvasSnapshot();
    const at = middleOf("a");
    await mouse.click(at.x, at.y);
    await settled();
    const body = bodyOf("a");
    await mouse.wheel(at.x, at.y, 0, 100);
    await expect.poll(() => body.scrollTop).toBe(100);
    await mouse.wheel(at.x, at.y, 0, 5000);
    await expect.poll(() => body.scrollHeight - body.clientHeight - body.scrollTop).toBeLessThan(1);
    expect(linesOf("a").at(-1)).toBe("第 39 行");
    await mouse.wheel(at.x, at.y, 0, 300);
    await settled();
    expect(canvasSnapshot().view).toEqual(view);
    expect(window.scrollY).toBe(0);
    // The other card shows the same note, and is not selected: there the canvas moves.
    const other = middleOf("b");
    await mouse.wheel(other.x, other.y, 0, 50);
    await expect.poll(() => canvasSnapshot().view.y).toBeCloseTo(view.y + 50);
    expect(bodyOf("b").scrollTop).toBe(0);
  });

  test("changed elsewhere, it shows the change on coming back, still selected and scrolled", async () => {
    const { vault } = await openNote();
    const at = middleOf("a");
    await mouse.click(at.x, at.y);
    await mouse.wheel(at.x, at.y, 0, 200);
    await expect.poll(() => bodyOf("a").scrollTop).toBe(200);
    vault.writeOutside("夾/甲.md", NOTE.replace("第 5 行", "改過的行"));
    comeBack();
    await expect.poll(() => linesOf("a")).toContain("改過的行");
    await settled();
    expect(card("a")).toMatchObject({ selected: true, content: "shown" });
    expect(bodyOf("a").scrollTop).toBe(200);
  });

  test("the images' addresses are let go of when it goes", async () => {
    const made = vi.spyOn(URL, "createObjectURL");
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    await openNote();
    expect(made.mock.results.length).toBeGreaterThan(0);
    unmountApps();
    await expect.poll(() => revoked.mock.calls.length).toBe(made.mock.results.length);
  });

  test("shows what was typed and could not be written", async () => {
    const vault = vaultWith([file("a", 0, "甲.md")], { "甲.md": "舊的\n" });
    const limited: MemoryVault = {
      ...vault,
      writeNote: async (path) => err(new NoteTooLarge(path, 30)),
    };
    const { clock, router } = await open(limited, AT_START);
    await cardsLoaded("a");
    expect(linesOf("a")).toEqual(["舊的"]);
    await router.navigate({ to: "/n/$", params: { _splat: "甲.md" } });
    await expect.element(page.getByRole("main").getByText("舊的")).toBeVisible();
    await userEvent.click(document.querySelector(".kushi-editor-text") ?? panic("no editor"));
    await userEvent.keyboard("{ControlOrMeta>}{Home}{/ControlOrMeta}新加的");
    clock.advance(1000);
    await expect.element(page.getByText(/超過/)).toBeVisible();
    router.history.back();
    await expect.element(pane()).toBeVisible();
    await cardsLoaded("a");
    expect(linesOf("a")).toEqual(["新加的舊的"]);
    expect(vault.textOf("甲.md")).toBe("舊的\n");
  });
});

test("an image from the web on a card waits to be loaded, and pressing it there loads it, moving nothing", async () => {
  const url = `${new URL("../editor/view/test-images/web-50x40.png", import.meta.url).href}?${crypto.randomUUID()}`;
  await open(vaultWith([file("a", 0, "甲.md")], { "甲.md": `![](${url})` }), AT_START);
  await cardsLoaded("a");
  expect(performance.getEntriesByName(url)).toEqual([]);
  const before = canvasSnapshot();
  await userEvent.click(textOf("a")?.querySelector("button") ?? panic("nothing to press"));
  await expect.poll(() => textOf("a")?.querySelector("img")?.naturalWidth).toBe(50);
  const { view, selected, unsaved } = canvasSnapshot();
  expect({ view, selected, unsaved }).toEqual({
    view: before.view,
    selected: before.selected,
    unsaved: before.unsaved,
  });
});

test("dragged by the button of an image from the web, a card moves and nothing is loaded; pressed, it ends what is written elsewhere", async () => {
  const url = `${new URL("../editor/view/test-images/web-50x40.png", import.meta.url).href}?${crypto.randomUUID()}`;
  const text = { id: "t", type: "text", x: 400, y: 0, width: 300, height: 200, text: "字" };
  const note = file("a", 0, "甲.md", { height: 400 });
  await open(vaultWith([note, text], { "甲.md": `![](${url})` }), AT_START);
  await cardsLoaded("a", "t");
  const button = () => textOf("a")?.querySelector("button") ?? panic("nothing to press");
  const at = () => middleOfRect(button().getBoundingClientRect());
  const { x, y } = at();
  await mouse.down(x, y);
  await mouse.move(x, y + 60, 4);
  await mouse.up(x, y + 60);
  await settled();
  expect(at().y).toBeCloseTo(y + 60, 0);
  // The card, not the view.
  expect(canvasSnapshot().view).toEqual(AT_START);
  expect(performance.getEntriesByName(url)).toEqual([]);
  const words = middleOfRect(wordsOn("t", "字"));
  await mouse.doubleClick(words.x, words.y);
  await expect.poll(() => article("t").dataset["written"]).toBe("true");
  const now = at();
  await mouse.click(now.x, now.y);
  await expect.poll(() => textOf("a")?.querySelector("img")?.naturalWidth).toBe(50);
  expect(article("t").dataset["written"]).not.toBe("true");
});

test("a card of a section starts there and ends where it does; all of the note when it is gone", async () => {
  const text = "開頭\n\n# 一\n一的字\n\n## 細\n細的字\n\n# 二\n二的字 ^塊\n\n結尾 ^end-1";
  const part = (id: string, x: number, subpath: string) => file(id, x, "甲.md", { subpath });
  await open(
    vaultWith(
      [
        part("one", 0, "#一"),
        part("nested", 310, "#一#細"),
        part("block", 620, "#^end-1"),
        file("gone", 0, "甲.md", { subpath: "#沒有", y: 250 }),
      ],
      { "甲.md": text },
    ),
    AT_START,
  );
  await cardsLoaded("one", "nested", "block", "gone");
  expect(linesOf("one")).toEqual(["一", "一的字", "細", "細的字"]);
  expect(linesOf("nested")).toEqual(["細", "細的字"]);
  expect(linesOf("block")).toEqual([expect.stringContaining("結尾")]);
  expect(linesOf("gone")[0]).toBe("開頭");
  expect(card("nested").name).toBe("甲 › 一 › 細");
});

describe("zoomed out", () => {
  const BOARD = [
    {
      id: "group",
      type: "group",
      x: -50,
      y: -50,
      width: 1600,
      height: 350,
      label: "一區",
      color: "4",
    },
    file("note", 0, "甲.md"),
    { id: "text", type: "text", x: 400, y: 0, width: 300, height: 200, text: "# 想到\n很多字" },
    {
      id: "link",
      type: "link",
      x: 800,
      y: 0,
      width: 300,
      height: 200,
      url: "https://example.com/",
    },
    file("image", 1200, "杯.png", { color: "2" }),
  ];
  const openBoard = (zoom: number) =>
    open(
      vaultWith(BOARD, { "甲.md": "甲的內容\n", "杯.png": COFFEE_CUP_PNG }, [
        { id: "edge", fromNode: "note", toNode: "text", label: "接著" },
      ]),
      { x: -100, y: -100, zoom },
    );

  test("cards show their names, then blocks of colour under the names of the groups", async () => {
    await openBoard(0.6);
    await cardsLoaded("note", "text", "link", "image");
    expect(canvasSnapshot()).toMatchObject({ detail: "content", blocks: [], groupNames: ["一區"] });
    expect(linesOf("text")).toEqual(["想到", "很多字"]);

    await wheel(0, 80, ["Control"]);
    const names = canvasSnapshot();
    expect(names).toMatchObject({ detail: "names", blocks: [], groupNames: ["一區"] });
    expect(names.cards.map(({ id, content }) => [id, article(id).innerText, content])).toEqual([
      ["note", "甲", "named"],
      ["text", "想到", "named"],
      ["link", "https://example.com/", "named"],
      ["image", "杯.png", "named"],
    ]);
    const name = article("note").querySelector(".canvas-card-name") ?? panic("no name");
    // Large enough to read, whatever the zoom.
    expect(parseFloat(getComputedStyle(name).fontSize) * names.view.zoom).toBeGreaterThan(11);

    await wheel(0, 100, ["Control"]);
    await wheel(0, 100, ["Control"]);
    const blocks = canvasSnapshot();
    expect(blocks).toMatchObject({ detail: "blocks", cards: [], groupNames: ["一區"] });
    expect(
      blocks.blocks
        .map((block) => [block.id, block.kind, block.name, block.color].join(" "))
        .toSorted(),
    ).toEqual([
      "image file 杯.png 2",
      "link link https://example.com/ 4",
      "note file 甲 4",
      "text text 想到 4",
    ]);
    expect(blocks.blocks.some(({ selected }) => selected)).toBe(false);
    const { x, y } = middleOf("note");
    await mouse.click(x, y);
    expect(
      canvasSnapshot()
        .blocks.filter(({ selected }) => selected)
        .map(({ id }) => id),
    ).toEqual(["note"]);
    expect(blocks.blocks.find(({ id }) => id === "link")?.rect.x).toBeCloseTo(
      rectInClient("link").x,
      1,
    );
    expect(blocks.edges.map(({ id }) => id)).toEqual(["edge"]);
  });

  test("names on small cards are whole lines only, ending in … where they go on", async () => {
    const long = "弄丟的地圖和找不到的票根還有收據.pdf";
    const small = (id: string, x: number, width: number, height: number) =>
      file(id, x, long, { width, height });
    await open(
      vaultWith(
        [
          small("one line", 0, 200, 90),
          small("two lines", 300, 200, 150),
          small("low", 600, 400, 60),
          file("fits", 1100, "短.pdf"),
        ],
        {},
      ),
      { x: -100, y: -100, zoom: 0.26 },
    );
    const { view } = canvasSnapshot();
    const linesIn = (id: string): number => {
      const name = article(id).querySelector<HTMLElement>(".canvas-card-name") ?? panic("no name");
      const lines = name.clientHeight / parseFloat(getComputedStyle(name).lineHeight);
      expect(lines).toBeCloseTo(Math.round(lines), 1);
      // All of each is on the card.
      const box = article(id).getBoundingClientRect();
      const at = name.getBoundingClientRect();
      expect(at.top).toBeGreaterThanOrEqual(box.top + view.zoom);
      expect(at.bottom).toBeLessThanOrEqual(box.bottom - view.zoom);
      expect(getComputedStyle(name).display).toMatch(/flow-root|-webkit-box/);
      return Math.round(lines);
    };
    expect(["one line", "two lines", "low", "fits"].map(linesIn)).toEqual([1, 2, 1, 1]);
    const cut = article("one line").querySelector(".canvas-card-name");
    expect(cut?.scrollHeight).toBeGreaterThan(cut?.clientHeight ?? Infinity);
  });

  test("a zoom resting where two levels meet does not go back and forth between them", async () => {
    await openBoard(0.455);
    const seen: string[] = [canvasSnapshot().detail];
    for (const by of [4, -4, 4, -4]) {
      await wheel(0, by, ["Control"]);
      seen.push(canvasSnapshot().detail);
    }
    expect(new Set(seen).size).toBe(1);
  });

  test("the mouse over a block shows its name, until it moves, zooms or leaves", async () => {
    await openBoard(0.12);
    const over = async (id: string, name: string) => {
      const { x, y } = middleOf(id);
      await mouse.move(x - 1, y);
      await mouse.move(x, y);
      await expect.poll(() => canvasSnapshot().nameTip).toBe(name);
    };
    await over("note", "甲");
    await over("text", "想到");
    const between = toClient({ x: 350, y: 100 });
    await mouse.move(between.x, between.y);
    await expect.poll(() => canvasSnapshot().nameTip).toBeUndefined();
    await over("note", "甲");
    await wheel(0, -30);
    expect(canvasSnapshot().nameTip).toBeUndefined();
    await over("note", "甲");
    await wheel(0, 10, ["Control"]);
    expect(canvasSnapshot().nameTip).toBeUndefined();
    await over("note", "甲");
    await mouse.move(5, 5);
    await expect.poll(() => canvasSnapshot().nameTip).toBeUndefined();
  });

  test("the keyboard reaches each block, saying its name, and keeps its place at every zoom", async () => {
    await openBoard(0.12);
    pane().element().focus();
    await userEvent.keyboard("{Tab}{Tab}{Tab}");
    await expect.element(page.getByRole("article", { name: "想到" })).toHaveFocus();
    await settled();
    expect(canvasSnapshot().nameTip).toBe("想到");
    expect(canvasSnapshot().cards.map(({ id }) => id)).toEqual(["text"]);
    const element = article("text");
    for (const level of ["names", "content"]) {
      while (canvasSnapshot().detail !== level) {
        await userEvent.keyboard("+");
        await settled();
      }
      expect(document.activeElement).toBe(element);
    }
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await expect.element(page.getByRole("article", { name: "甲" })).toHaveFocus();
    await userEvent.keyboard("{Shift>}{Tab}{Tab}{/Shift}");
    await expect.element(pane()).toHaveFocus();
  });
});

describe("what is read", () => {
  /** Ten cards of ten notes, far enough apart to look at one at a time. */
  const far = () => {
    const names = Array.from({ length: 10 }, (_, index) => `n${index}`);
    return vaultWith(
      names.map((name, index) => file(name, index * 3000, `${name}.md`)),
      Object.fromEntries(names.map((name) => [`${name}.md`, `${name} 的字\n`])),
    );
  };

  test("only the notes in sight, once for two cards of one, and none that is passed over", async () => {
    const vault = far();
    const reads = readsOf(vault);
    const { clock } = await open(vault, AT_START);
    await cardsLoaded("n0");
    expect(reads()).toEqual(["n0.md"]);
    // On the way the cards between are in sight, each for a moment.
    for (let step = 0; step < 6; step += 1) {
      await wheel(1500, 0);
      clock.advance(100);
    }
    expect(canvasSnapshot().cards.map(({ id, content }) => [id, content])).toEqual([
      ["n3", "unread"],
    ]);
    expect(reads()).toEqual(["n0.md"]);
    clock.advance(1000);
    await cardsLoaded("n3");
    expect(reads()).toEqual(["n0.md", "n3.md"]);
    // Back at the first, which was read already.
    for (let step = 0; step < 6; step += 1) await wheel(-1500, 0);
    clock.advance(1000);
    await cardsLoaded("n0");
    expect(reads()).toEqual(["n0.md", "n3.md"]);
  });

  test("the snapshot tells what is being read from what was not asked for", async () => {
    const vault = vaultWith(
      [file("note", 0, "甲.md"), file("image", 400, "杯.png"), file("far", 3000, "乙.md")],
      { "甲.md": "字\n", "乙.md": "字\n", "杯.png": COFFEE_CUP_PNG },
    );
    const until = Promise.withResolvers<void>();
    const { readNote, readBytes } = vault;
    const slow: MemoryVault = {
      ...vault,
      readNote: async (path) => {
        if (path !== BOARD_PATH) await until.promise;
        return readNote(path);
      },
      readBytes: async (path) => {
        await until.promise;
        return readBytes(path);
      },
    };
    const contents = () => canvasSnapshot().cards.map(({ id, content }) => [id, content]);
    const { clock } = await open(slow, AT_START);
    await expect.poll(contents).toEqual([
      ["note", "loading"],
      ["image", "loading"],
    ]);
    await wheel(3000, 0);
    expect(contents()).toEqual([["far", "unread"]]);
    clock.advance(1000);
    await expect.poll(contents).toEqual([["far", "loading"]]);
    until.resolve();
    await cardsLoaded("far");
    expect(contents()).toEqual([["far", "shown"]]);
  });

  test("nothing while only names show, and what is in sight once the texts do", async () => {
    const vault = vaultWith([file("a", 0, "甲.md"), file("b", 400, "甲.md")], { "甲.md": "字\n" });
    const reads = readsOf(vault);
    const { clock } = await open(vault, { x: -100, y: -100, zoom: 0.4 });
    clock.advance(1000);
    await settled();
    expect(canvasSnapshot().detail).toBe("names");
    expect(reads()).toEqual([]);
    await wheel(0, -60, ["Control"]);
    clock.advance(1000);
    await cardsLoaded("a", "b");
    expect(reads()).toEqual(["甲.md"]);
  });

  test("of over a thousand notes, a few at once", async () => {
    const { text, notes } = bigCanvas();
    const vault = createMemoryVault({
      name: "筆記庫",
      files: {
        [BIG_CANVAS_PATH]: text,
        ...Object.fromEntries(notes.map((note) => [note.path, note.text])),
      },
    });
    let reading = 0;
    let most = 0;
    const readNote = vault.readNote;
    vi.spyOn(vault, "readNote").mockImplementation(async (path) => {
      reading += 1;
      most = Math.max(most, reading);
      const read = await readNote(path);
      reading -= 1;
      return read;
    });
    await open(vault, { x: -21_800, y: -18_900, zoom: 0.46 }, BIG_CANVAS_PATH);
    const { cards } = canvasSnapshot();
    expect(cards.length).toBeGreaterThan(8);
    await cardsLoaded(...cards.map(({ id }) => id));
    expect(most).toBeLessThanOrEqual(8);
  });
});

describe("an image", () => {
  const addresses = (made: MockInstance<typeof URL.createObjectURL>): readonly string[] =>
    made.mock.results.flatMap((result) => (result.type === "return" ? [result.value] : []));
  const BLUE = "blue";
  const RED = "red";
  /** An image all of one colour. */
  const svg = (color: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="${color}"/></svg>`;
  const BOARD = [
    { id: "group", type: "group", x: -50, y: -50, width: 900, height: 400, background: "圖.svg" },
    file("image", 0, "圖.svg"),
  ];
  const picture = () => article("image").querySelector("img");
  const background = () =>
    /url\("(.*)"\)/.exec(
      document.querySelector<HTMLElement>(".canvas-group-background")?.style.backgroundImage ?? "",
    )?.[1];
  const textAt = async (url: string | undefined) => (await fetch(url ?? panic("no image"))).text();

  test("replaced elsewhere, its card and its group show the new one, the old one until then", async () => {
    const made = vi.spyOn(URL, "createObjectURL");
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    const vault = vaultWith(BOARD, { "圖.svg": svg(BLUE), "別的.md": "字" });
    let until: Promise<void> | undefined;
    const { readBytes } = vault;
    const read = vi.fn<typeof readBytes>(async (path) => {
      await until;
      return readBytes(path);
    });
    await open({ ...vault, readBytes: read }, AT_START);
    await cardsLoaded("image");
    await expect.poll(background).toBeDefined();
    const [before, behind] = [picture()?.src, background()];
    expect(await textAt(before)).toBe(svg(BLUE));
    expect(read).toHaveBeenCalledTimes(1);

    // Another file changed: this one is not read again.
    vault.writeOutside("別的.md", "改了");
    comeBack();
    await expect.element(page.getByRole("treeitem", { name: "別的", exact: true })).toBeVisible();
    await settled();
    expect(read).toHaveBeenCalledTimes(1);

    const held = Promise.withResolvers<void>();
    until = held.promise;
    vault.writeOutside("圖.svg", svg(RED));
    comeBack();
    await expect.poll(() => read.mock.calls.length).toBe(2);
    expect(card("image").content).toBe("shown");
    expect([picture()?.src, background()]).toEqual([before, behind]);
    held.resolve();
    await expect.poll(() => picture()?.src).not.toBe(before);
    await expect.poll(background).not.toBe(behind);
    expect(await textAt(picture()?.src)).toBe(svg(RED));
    expect(await textAt(background())).toBe(svg(RED));
    unmountApps();
    const gone = revoked.mock.calls.map(([url]) => url);
    expect(addresses(made).filter((url) => !gone.includes(url))).toEqual([]);
  });

  test("that cannot be decoded says so under its name", async () => {
    await open(vaultWith(BOARD, { "圖.svg": "不是圖片" }), AT_START);
    await cardsLoaded("image");
    expect(card("image").content).toBe("failed");
    expect(article("image").innerText).toBe("圖.svg\n\n無法顯示這張圖片。");
    expect(picture()).toBeNull();
    expect(background()).toBeUndefined();
  });
});

test("only what is near is drawn; a card selected, or with the focus, stays wherever it is", async () => {
  const names = Array.from({ length: 30 }, (_, index) => `n${index}`);
  const vault = vaultWith(
    names.map((name, index) => file(name, index * 400, `${name}.md`)),
    { "n0.md": Array.from({ length: 50 }, (_, line) => `第 ${line} 行`).join("\n") },
  );
  await open(vault, AT_START);
  await cardsLoaded("n0");
  const drawn = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>("[data-card]"),
      ({ dataset }) => dataset["card"],
    );
  expect(drawn().length).toBeLessThan(6);
  const at = middleOf("n0");
  await mouse.click(at.x, at.y);
  await mouse.wheel(at.x, at.y, 0, 120);
  await expect.poll(() => bodyOf("n0").scrollTop).toBe(120);
  const element = article("n0");
  const { x } = canvasSnapshot().view;
  // Over the gap under the cards.
  const under = toClient({ x: 100, y: 400 });
  await mouse.wheel(under.x, under.y, 6000, 0);
  await expect.poll(() => canvasSnapshot().view.x).toBeCloseTo(x + 6000);
  await settled();
  expect(drawn()[0]).toBe("n0");
  expect(canvasSnapshot().cards.map(({ id }) => id)).not.toContain("n0");
  expect(drawn().length).toBeLessThan(8);
  expect(checkCanvas()).toEqual([]);
  await mouse.wheel(under.x, under.y, -6000, 0);
  await expect.poll(() => canvasSnapshot().view.x).toBeCloseTo(x);
  expect(article("n0")).toBe(element);
  expect(bodyOf("n0").scrollTop).toBe(120);
});
