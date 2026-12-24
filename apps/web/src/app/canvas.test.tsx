// Opening a canvas (白板), moving over it and zooming, on a computer: real
// input, told by the canvas's snapshot (docs/agents/testing.md). That the
// screen is as the model has it is checked by `unmountApps` in every test.
import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { SAMPLE_CANVAS_PATH } from "@kushi/core/core/vault/sample-canvas.ts";
import { createSampleVault } from "@kushi/core/core/vault/sample-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  canvasSnapshot,
  cardsLoaded,
  checkCanvas,
  rectInClient,
  settled,
  toClient,
} from "./canvas/snapshot.ts";
import {
  addressOf,
  comeBack,
  openVaultOf,
  paletteRows,
  renderApp,
  showFileTreeIn,
  textsOf,
  unmountApps,
} from "./testing.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const text = (id: string, x: number, y: number, more: object = {}) => ({
  id,
  type: "text",
  x,
  y,
  width: 200,
  height: 100,
  text: id,
  ...more,
});

/** Two cards in a group, one of them the note 甲. */
const SMALL = {
  nodes: [
    { id: "group", type: "group", x: 0, y: 0, width: 600, height: 300, label: "一區" },
    { id: "note", type: "file", x: 50, y: 50, width: 200, height: 100, file: "甲.md" },
    text("text", 350, 50, {
      text: Array.from({ length: 20 }, (_, line) => `第 ${line} 行`).join("\n"),
    }),
  ],
  edges: [{ id: "edge", fromNode: "note", toNode: "text", label: "接著" }],
};

const vaultWith = (canvas: unknown, more: Readonly<Record<string, string>> = {}): MemoryVault =>
  createMemoryVault({
    name: "筆記庫",
    files: {
      "圖/板.canvas": typeof canvas === "string" ? canvas : JSON.stringify(canvas),
      "甲.md": "甲的內容\n",
      ...more,
    },
  });

const pane = () => page.getByRole("region", { name: "白板「板」" });

/** Opens the canvas in `vault`, and waits until it is still. */
const openCanvas = async (vault: MemoryVault = vaultWith(SMALL), path = "圖/板.canvas") => {
  const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
  const { router } = await renderApp(`/n/${path}`, source, { clock: createManualClock() });
  await expect.element(page.getByRole("region", { name: /^白板/ })).toBeVisible();
  await settled();
  return { vault, router };
};

const middleOf = (id: string) => {
  const { x, y, width, height } = rectInClient(id);
  return { x: x + width / 2, y: y + height / 2 };
};
/** A point on empty canvas inside the group, between the two cards. */
const inGroup = () => toClient({ x: 300, y: 250 });
const card = (id: string) =>
  canvasSnapshot().cards.find((each) => each.id === id) ?? panic(`no card ${id} in sight`);
const doubleClick = async (id: string) => {
  const { x, y } = middleOf(id);
  await mouse.click(x, y);
  await mouse.click(x, y);
};
const button = (name: string) => page.getByRole("button", { name, exact: true });

describe("opening one", () => {
  test("from the file tree, which shows it as a file that opens", async () => {
    showFileTreeIn("筆記庫");
    const vault = vaultWith(SMALL);
    const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
    const { router } = await renderApp("/", source);
    await userEvent.click(page.getByRole("treeitem", { name: "圖", exact: true }));
    const row = page.getByRole("treeitem", { name: "板.canvas", exact: true });
    await expect.element(row).not.toHaveAttribute("aria-disabled");
    await userEvent.click(row);
    await expect.element(pane()).toBeVisible();
    expect(addressOf(router)).toBe("/n/圖/板.canvas");
    await expect.element(row).toHaveAttribute("aria-current", "page");
  });

  test("from a link in a note", async () => {
    const vault = vaultWith(SMALL, { "甲.md": "看[[板.canvas]]\n最後一行" });
    const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
    const { router } = await renderApp("/n/甲.md", source, { clock: createManualClock() });
    await expect.element(page.getByText("最後一行")).toBeVisible();
    const link = document.querySelector(".kushi-link") ?? panic("no link");
    await userEvent.click(link, { modifiers: ["ControlOrMeta"] });
    await expect.element(pane()).toBeVisible();
    expect(addressOf(router)).toBe("/n/圖/板.canvas");
  });

  test("from the quick switcher, told from a note of the same name", async () => {
    const { router } = await openVaultOf(["板.md", "圖/板.canvas", "板.png"]);
    await userEvent.keyboard("{ControlOrMeta>}o{/ControlOrMeta}");
    await expect.element(page.getByRole("combobox")).toHaveFocus();
    await userEvent.keyboard("板");
    await expect.poll(paletteRows).toEqual(["板", "板.canvas"]);
    await userEvent.click(page.getByRole("option", { name: /^板\.canvas/ }));
    await expect.poll(() => addressOf(router)).toBe("/n/圖/板.canvas");
  });

  test("the note list has notes only", async () => {
    await openVaultOf(["甲.md", "板.canvas"]);
    await expect.poll(() => textsOf(".note-list-name")).toEqual(["甲"]);
  });

  test("the top bar says which it is", async () => {
    await openCanvas();
    await expect
      .element(page.getByRole("banner").getByText("板.canvas", { exact: true }))
      .toBeVisible();
  });
});

describe("the sample canvas, with every field of JSON Canvas in it", () => {
  const open = () => openCanvas(createSampleVault(), SAMPLE_CANVAS_PATH);

  test("shows all of it at first, in the file's order", async () => {
    await open();
    await cardsLoaded("note", "section", "picture");
    const { cards, groups, edges, settled: still, gesture } = canvasSnapshot();
    expect({ still, gesture }).toEqual({ still: true, gesture: "idle" });
    expect(cards.map(({ id, kind, name, content }) => [id, kind, name, content])).toEqual([
      ["why", "text", "為什麼要去", "shown"],
      ["note", "file", "在咖啡店寫字的一年", "shown"],
      ["section", "file", "在咖啡店寫字的一年 › 卡住的時候", "shown"],
      ["picture", "file", "咖啡豆.jpg", "shown"],
      ["site", "link", "https://example.com/map", "shown"],
      ["gone", "file", "弄丟的地圖.pdf", "missing"],
      ["empty-canvas", "file", "白板.canvas", "shown"],
      ["long", "text", "第 1 天：慢慢走。", "shown"],
    ]);
    expect(groups.map(({ name }) => name)).toEqual([
      "先決定的事",
      "填滿的底圖",
      "完整的底圖",
      "重複的底圖",
    ]);
    expect(edges).toEqual([
      { id: "why-note", from: "why", to: "note", label: "先讀這篇", arrows: ["to"] },
      { id: "note-picture", from: "note", to: "picture", label: "", arrows: ["from", "to"] },
      { id: "section-long", from: "section", to: "long", label: "沒有箭頭", arrows: [] },
      { id: "plan-cover", from: "plan", to: "cover", label: "接著想", arrows: ["to"] },
    ]);
  });

  test("draws the colours, by number and by their own, and the groups' images", async () => {
    await open();
    const colorOf = (selector: string) =>
      getComputedStyle(document.querySelector(selector) ?? panic(`no ${selector}`)).borderTopColor;
    expect(colorOf('[data-card="gone"]')).toBe("rgb(194, 24, 91)");
    expect(colorOf('[data-card="why"]')).toBe("rgb(168, 87, 76)");
    await expect
      .poll(() =>
        Array.from(document.querySelectorAll(".canvas-group-background"), (each) => {
          const { backgroundSize, backgroundRepeat, backgroundImage } = getComputedStyle(each);
          return [backgroundSize, backgroundRepeat, backgroundImage.startsWith('url("blob:')];
        }),
      )
      .toEqual([
        ["cover", "no-repeat", true],
        ["contain", "no-repeat", true],
        ["auto", "repeat", true],
      ]);
  });

  test("a file that is not there leaves its card, saying so", async () => {
    await open();
    const gone = page.getByRole("article", { name: "弄丟的地圖.pdf" });
    await expect.element(gone.getByText("找不到這個檔案")).toBeVisible();
  });

  test("asks nothing of the site a card links to", async () => {
    const before = performance.getEntriesByType("resource").length;
    await open();
    const asked = performance.getEntriesByType("resource").slice(before);
    expect(asked.map(({ name }) => name).filter((name) => name.includes("example.com"))).toEqual(
      [],
    );
  });
});

describe("moving and zooming", () => {
  test("dragging empty canvas, inside a group too, moves it with the pointer", async () => {
    await openCanvas();
    const before = card("note").rect;
    const from = inGroup();
    await mouse.down(from.x, from.y);
    await mouse.move(from.x + 60, from.y + 20, 5);
    expect(canvasSnapshot().gesture).toBe("panning");
    await mouse.up(from.x + 100, from.y - 50);
    const after = canvasSnapshot();
    expect(after.gesture).toBe("idle");
    expect(card("note").rect.x).toBeCloseTo(before.x + 100, 0);
    expect(card("note").rect.y).toBeCloseTo(before.y - 50, 0);
  });

  test("goes on when the pointer leaves it, and ends when it is let go outside", async () => {
    await openCanvas();
    const from = inGroup();
    const { view } = canvasSnapshot();
    await mouse.down(from.x, from.y);
    // Over the sidebar.
    await mouse.move(100, 400, 4);
    expect(canvasSnapshot().gesture).toBe("panning");
    await mouse.up(100, 400);
    expect(canvasSnapshot().gesture).toBe("idle");
    expect(canvasSnapshot().view.x).toBeCloseTo(view.x + from.x - 100, 0);
  });

  test("Escape and the window losing the focus end a drag where it is", async () => {
    await openCanvas();
    for (const cancel of [
      () => userEvent.keyboard("{Escape}"),
      async () => void window.dispatchEvent(new Event("blur")),
    ]) {
      const from = inGroup();
      await mouse.down(from.x, from.y);
      await mouse.move(from.x + 30, from.y);
      const { view } = canvasSnapshot();
      await cancel();
      expect(canvasSnapshot().gesture).toBe("idle");
      await mouse.move(from.x + 90, from.y);
      await mouse.up(from.x + 90, from.y);
      expect(canvasSnapshot().view).toEqual(view);
    }
  });

  test("the wheel moves it, and the page stays", async () => {
    await openCanvas();
    const before = card("note").rect;
    const { x, y } = inGroup();
    await mouse.wheel(x, y, 30, 80);
    await expect.poll(() => card("note").rect.y).toBeCloseTo(before.y - 80, 0);
    expect(card("note").rect.x).toBeCloseTo(before.x - 30, 0);
    expect(window.scrollY).toBe(0);
  });

  test("with the command key the wheel zooms, what is under the pointer staying there", async () => {
    await openCanvas();
    const { zoom } = canvasSnapshot().view;
    const at = middleOf("note");
    // Ctrl is also what a trackpad's pinch comes with.
    await mouse.wheel(at.x, at.y, 0, 60, ["Control"]);
    await expect.poll(() => canvasSnapshot().view.zoom).toBeLessThan(zoom);
    const after = middleOf("note");
    expect(after.x).toBeCloseTo(at.x, 0);
    expect(after.y).toBeCloseTo(at.y, 0);
    expect(card("note").rect.width).toBeLessThan(200);
  });

  test("the buttons zoom, 看全部 shows all of it, and the zoom is said", async () => {
    await openCanvas();
    expect(canvasSnapshot().zoomShown).toBe("100%");
    await userEvent.click(button("縮小"));
    await settled();
    expect(canvasSnapshot()).toMatchObject({ settled: true, zoomShown: "80%" });
    await userEvent.click(button("放大"));
    await userEvent.click(button("放大"));
    await settled();
    expect(canvasSnapshot().zoomShown).toBe("125%");
    const { x, y } = inGroup();
    await mouse.wheel(x, y, 5000, 5000);
    await expect.poll(() => canvasSnapshot().cards).toEqual([]);
    await userEvent.click(button("看全部"));
    await settled();
    expect(canvasSnapshot().cards.map(({ id }) => id)).toEqual(["note", "text"]);
    const { pane: board, groups } = canvasSnapshot();
    const [group] = groups;
    expect((group?.rect.x ?? 0) + (group?.rect.width ?? 0) / 2).toBeCloseTo(
      board.x + board.width / 2,
      0,
    );
  });

  test("the keys do the same: + - ⇧1 and the arrows", async () => {
    await openCanvas();
    const { x, y } = inGroup();
    await mouse.click(x, y);
    await userEvent.keyboard("-");
    await settled();
    expect(canvasSnapshot().zoomShown).toBe("80%");
    await userEvent.keyboard("+");
    await settled();
    expect(canvasSnapshot().zoomShown).toBe("100%");
    const { view } = canvasSnapshot();
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    expect(canvasSnapshot().view.y).toBeGreaterThan(view.y);
    expect(canvasSnapshot().view.x).toBeGreaterThan(view.x);
    await userEvent.keyboard("{Shift>}[Digit1]{/Shift}");
    await settled();
    expect(canvasSnapshot().view.x).toBeCloseTo(view.x);
  });

  test.runIf(inChromium)("someone who asked for less motion sees no animation", async () => {
    const feature = "prefers-reduced-motion";
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: feature, value: "reduce" }],
    });
    onTestFinished(async () => {
      await cdp().send("Emulation.setEmulatedMedia", { features: [] });
    });
    await openCanvas();
    await userEvent.click(button("縮小"));
    await expect.element(page.getByText("80%")).toBeVisible();
    expect(canvasSnapshot().settled).toBe(true);
  });

  test("fills the main area as the window changes, what is on it staying where it is", async () => {
    await openCanvas();
    const before = card("note").rect;
    await page.viewport(1000, 600);
    await expect.poll(() => canvasSnapshot().pane.height).toBeLessThan(600);
    const { pane: box } = canvasSnapshot();
    expect(box.y + box.height).toBeCloseTo(600, 0);
    expect(card("note").rect).toEqual(before);
    expect(document.documentElement.scrollHeight).toBe(600);
  });
});

describe("the cards", () => {
  test("a click selects one; then the wheel scrolls it, and elsewhere still moves the canvas", async () => {
    await openCanvas();
    const at = middleOf("text");
    const { view } = canvasSnapshot();
    const body = document.querySelector('[data-card="text"] .canvas-card-body') ?? panic("none");
    await mouse.click(at.x, at.y);
    expect(card("text").selected).toBe(true);
    await mouse.wheel(at.x, at.y, 0, 60);
    await expect.poll(() => body.scrollTop).toBeGreaterThan(0);
    expect(canvasSnapshot().view).toEqual(view);
    const empty = inGroup();
    await mouse.wheel(empty.x, empty.y, 0, 60);
    await expect.poll(() => canvasSnapshot().view.y).toBeGreaterThan(view.y);
    const nowEmpty = inGroup();
    await mouse.click(nowEmpty.x, nowEmpty.y);
    expect(card("text").selected).toBe(false);
  });

  test("a double click on a note opens it; back is at the same place, and so is opening Kushi again", async () => {
    const { vault, router } = await openCanvas();
    const from = inGroup();
    await mouse.wheel(from.x, from.y, 40, 25);
    await mouse.wheel(from.x, from.y, 0, 30, ["Control"]);
    await expect.poll(() => canvasSnapshot().view.zoom).toBeLessThan(1);
    const { view } = canvasSnapshot();
    await doubleClick("note");
    await expect.element(page.getByRole("main").getByText("甲的內容")).toBeVisible();
    expect(addressOf(router)).toBe("/n/甲.md");
    router.history.back();
    await expect.element(pane()).toBeVisible();
    const expectSamePlace = () => {
      const now = canvasSnapshot().view;
      expect(now.x).toBeCloseTo(view.x, 3);
      expect(now.y).toBeCloseTo(view.y, 3);
      expect(now.zoom).toBeCloseTo(view.zoom, 5);
    };
    expectSamePlace();
    unmountApps();
    await openCanvas(vault);
    expectSamePlace();
  });

  test("the place follows a canvas Kushi moves or renames, open or not", async () => {
    showFileTreeIn("筆記庫");
    const { router } = await openCanvas();
    const from = inGroup();
    await mouse.wheel(from.x, from.y, 300, 0);
    await expect.poll(() => canvasSnapshot().view.x).toBeGreaterThan(0);
    const { view } = canvasSnapshot();
    page.getByRole("treeitem", { name: "圖", exact: true }).element().focus();
    await userEvent.keyboard("{F2}");
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}想法{Enter}");
    await expect.poll(() => addressOf(router)).toBe("/n/想法/板.canvas");
    await expect.element(pane()).toBeVisible();
    expect(canvasSnapshot().view).toEqual(view);
  });

  test("a link card opens its page in a new tab, which learns nothing of Kushi", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const link = { type: "link", y: 0, width: 200, height: 100 };
    await openCanvas(
      vaultWith({
        nodes: [
          { id: "web", ...link, x: 0, url: "https://example.com/a" },
          { id: "script", ...link, x: 300, url: "javascript:document.body.remove()" },
          { id: "data", ...link, x: 600, url: "data:text/html,<script>1</script>" },
        ],
      }),
    );
    await doubleClick("script");
    await doubleClick("data");
    expect(open).not.toHaveBeenCalled();
    await doubleClick("web");
    expect(open.mock.calls).toEqual([["https://example.com/a", "_blank", "noopener,noreferrer"]]);
    expect(card("script").name).toBe("javascript:document.body.remove()");
  });

  test("another canvas opens too, and a file Kushi cannot open does not", async () => {
    const file = { type: "file", y: 0, width: 200, height: 100 };
    const { router } = await openCanvas(
      vaultWith(
        {
          nodes: [
            { id: "pdf", ...file, x: 0, file: "圖/說明.pdf" },
            { id: "other", ...file, x: 300, file: "圖/別的.canvas" },
          ],
        },
        { "圖/說明.pdf": "%PDF", "圖/別的.canvas": "{}" },
      ),
    );
    await doubleClick("pdf");
    expect(addressOf(router)).toBe("/n/圖/板.canvas");
    await doubleClick("other");
    await expect.poll(() => addressOf(router)).toBe("/n/圖/別的.canvas");
    await expect.element(page.getByText("這個白板還是空的。")).toBeVisible();
  });

  test("the keyboard reaches each, brings it into sight, selects and opens it", async () => {
    const { router } = await openCanvas();
    const from = inGroup();
    await mouse.wheel(from.x, from.y, 5000, 0);
    await expect.poll(() => canvasSnapshot().cards).toEqual([]);
    page.getByRole("region", { name: "白板「板」" }).element().focus();
    await userEvent.keyboard("{Tab}");
    await expect.element(page.getByRole("group", { name: "一區" })).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    await expect.element(page.getByRole("article", { name: "甲" })).toHaveFocus();
    expect(canvasSnapshot().cards.map(({ id }) => id)).toContain("note");
    await userEvent.keyboard(" ");
    expect(card("note").selected).toBe(true);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => addressOf(router)).toBe("/n/甲.md");
  });
});

describe("files as they come", () => {
  test("a canvas that is not there says so", async () => {
    const source = fakeVaultSource({ start: { _tag: "Ready", vault: vaultWith("{}") } });
    await renderApp("/n/沒有.canvas", source);
    await expect.element(page.getByRole("heading", { name: "找不到白板" })).toBeVisible();
  });

  test("one that is not a canvas says it cannot be read", async () => {
    const vault = vaultWith('{"nodes": [');
    const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
    await renderApp("/n/圖/板.canvas", source);
    await expect.element(page.getByRole("heading", { name: "讀不懂這個白板。" })).toBeVisible();
    expect(vault.textOf("圖/板.canvas")).toBe('{"nodes": [');
  });

  test.each(["", "{}"])("an empty one (%j) opens and says it is empty", async (content) => {
    await openCanvas(vaultWith(content));
    await expect.element(page.getByText("這個白板還是空的。")).toBeVisible();
    expect(canvasSnapshot()).toMatchObject({ cards: [], zoomShown: "100%" });
  });

  test("whatever is done on it, the file is never written", async () => {
    const vault = vaultWith(JSON.stringify(SMALL).replaceAll(",", ",\r\n"));
    const before = { text: vault.textOf("圖/板.canvas"), version: vault.versionOf("圖/板.canvas") };
    const written = vi.spyOn(vault, "writeNote");
    await openCanvas(vault);
    const from = inGroup();
    await mouse.down(from.x, from.y);
    await mouse.up(from.x + 50, from.y);
    await mouse.wheel(from.x, from.y, 0, 50, ["Control"]);
    await userEvent.click(button("看全部"));
    await doubleClick("note");
    await expect.element(page.getByRole("main").getByText("甲的內容")).toBeVisible();
    expect(written).not.toHaveBeenCalled();
    expect({
      text: vault.textOf("圖/板.canvas"),
      version: vault.versionOf("圖/板.canvas"),
    }).toEqual(before);
  });

  test("one changed elsewhere shows the change on coming back, at the same place", async () => {
    const { vault } = await openCanvas();
    const { view } = canvasSnapshot();
    vault.writeOutside(
      "圖/板.canvas",
      JSON.stringify({ ...SMALL, nodes: [...SMALL.nodes, text("new", 0, -200)] }),
    );
    comeBack();
    await expect
      .poll(() => canvasSnapshot().cards.map(({ id }) => id))
      .toEqual(["note", "text", "new"]);
    expect(canvasSnapshot().view).toEqual(view);
    vault.deleteOutside("圖/板.canvas");
    comeBack();
    await expect.element(page.getByRole("heading", { name: "找不到白板" })).toBeVisible();
  });

  test("a file is found whatever the case, and nodes may lie at fractions and below zero", async () => {
    await openCanvas(
      vaultWith({
        nodes: [
          {
            id: "note",
            type: "file",
            x: -900.25,
            y: -300.5,
            width: 200.5,
            height: 99.75,
            file: "甲.MD",
          },
        ],
      }),
    );
    expect(card("note")).toMatchObject({ content: "shown" });
    expect(card("note").rect.width).toBeCloseTo(200.5, 1);
    expect(notePath("甲.md")).toBe("甲.md");
  });
});

test("the check tells what on screen is not as the model has it", async () => {
  await openCanvas();
  expect(checkCanvas()).toEqual([]);
  const note = page.getByRole("article", { name: "甲" }).element();
  note.style.left = "90px";
  note.dataset["selected"] = "true";
  expect(checkCanvas().map(({ what }) => what)).toEqual([
    "where note is",
    "whether note is selected",
  ]);
  note.style.left = "50px";
  note.dataset["selected"] = "false";
});
