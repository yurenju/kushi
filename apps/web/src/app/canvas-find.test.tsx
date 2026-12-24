// Finding a card on a canvas (找卡片): real keys, mouse and fingers, told by
// the canvas's snapshot (docs/agents/testing.md).
import { afterEach, describe, expect, onTestFinished, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import type { View } from "@kushi/core/core/canvas/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { keepCanvasPlace } from "./canvas/canvas-places.ts";
import { canvasSnapshot, checkCanvas, rectInClient, settled, toClient } from "./canvas/snapshot.ts";
import { openBigCanvas } from "./canvas-testing.ts";
import {
  addressOf,
  canBeTapped,
  comeBack,
  emulateTouchScreen,
  openCommandPalette,
  paletteRows,
  renderApp,
  showFileTreeIn,
  showKeyboard,
  showOnPhone,
  touchTap,
  unmountApps,
} from "./testing.tsx";

afterEach(unmountApps);

const file = (id: string, x: number, y: number, path: string, more: object = {}) => ({
  id,
  type: "file",
  x,
  y,
  width: 400,
  height: 400,
  file: path,
  ...more,
});

const BOARD = [
  { id: "first", type: "group", x: -50, y: -50, width: 2000, height: 900, label: "散步區" },
  { id: "second", type: "group", x: 20_000, y: 9000, width: 5000, height: 4000, label: "咖啡區" },
  file("walk", 0, 0, "日記/散步.md"),
  file("walk-again", 20_100, 9100, "日記/散步.md", { subpath: "#河堤" }),
  file("walk-elsewhere", 24_000, 12_000, "散步.md"),
  file("beans", 21_000, 11_000, "附件/豆子.jpg"),
  { id: "text", type: "text", x: 600, y: 0, width: 200, height: 100, text: "豆子和散步" },
];

const vaultWith = (nodes: readonly object[] | string): MemoryVault =>
  createMemoryVault({
    name: "筆記庫",
    files: {
      "圖/板.canvas": typeof nodes === "string" ? nodes : JSON.stringify({ nodes }),
      "圖/小.canvas": JSON.stringify({ nodes: [file("only", 0, 0, "散步.md")] }),
      "圖/空.canvas": "",
      "日記/散步.md": "# 開頭\n第一段\n# 河堤\n第二段\n",
      "散步.md": "另一篇\n",
    },
  });

const renderCanvas = async (
  vault: MemoryVault = vaultWith(BOARD),
  { path = "圖/板.canvas", place }: { readonly path?: string; readonly place?: View } = {},
) => {
  showFileTreeIn("筆記庫");
  if (place !== undefined) keepCanvasPlace(vault.name, notePath(path), place);
  const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
  return { vault, ...(await renderApp(`/n/${path}`, source, { clock: createManualClock() })) };
};
/** Opens the canvas in `vault`, and waits until it is still. */
const openCanvas = async (...given: Parameters<typeof renderCanvas>) => {
  const app = await renderCanvas(...given);
  await expect.element(pane()).toBeVisible();
  await settled();
  return app;
};

const pane = () => page.getByRole("region", { name: /^白板/ });
const box = () => page.getByRole("combobox", { name: "找卡片" });
const findButton = () => page.getByRole("button", { name: "找卡片" });
const find = () => canvasSnapshot().find;
const rows = () => find().found.map(({ id, detail }) => [id, detail]);
const FIND = "{ControlOrMeta>}f{/ControlOrMeta}";
/** Opens the panel with the command key + F, and types `query`. */
const openFind = async (query = "") => {
  await userEvent.keyboard(FIND);
  await expect.element(box()).toHaveFocus();
  if (query !== "") await userEvent.keyboard(query);
};
/** Presses the command key + F where the focus is; whether it was taken from the browser. */
const takesFind = (): boolean => {
  const apple = navigator.platform.startsWith("Mac");
  const event = new KeyboardEvent("keydown", {
    key: "f",
    code: "KeyF",
    metaKey: apple,
    ctrlKey: !apple,
    bubbles: true,
    cancelable: true,
  });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event.defaultPrevented;
};
const middleOf = ({ x, y, width, height }: DOMRect) => ({ x: x + width / 2, y: y + height / 2 });
const row = (id: string) =>
  document.querySelector(`[data-finds="${id}"]`) ?? panic(`${id} is not listed`);

describe("opening and closing it", () => {
  test("the command key + F, from the sidebar too, not the browser's; Escape gives the focus back", async () => {
    await openCanvas();
    expect(find()).toEqual({ open: false, query: "", found: [], says: "" });
    page.getByRole("treeitem", { name: "圖", exact: true }).element().focus();
    expect(takesFind()).toBe(true);
    await expect.element(box()).toHaveFocus();
    expect(find()).toEqual({ open: true, query: "", found: [], says: "" });
    await userEvent.keyboard("{Escape}");
    await expect.element(pane()).toHaveFocus();
    expect(find().open).toBe(false);
  });

  test("the button in the top bar, which says its key; a press on the canvas closes it", async () => {
    await openCanvas();
    await expect
      .poll(() => findButton().element().getAttribute("title"))
      .toMatch(/^找卡片（(⌘F|Ctrl\+F)）$/u);
    await userEvent.click(findButton());
    await expect.element(box()).toHaveFocus();
    await userEvent.keyboard("散步");
    const { x, y } = toClient({ x: 2000, y: 1000 });
    await mouse.click(x, y);
    await expect.poll(() => find().open).toBe(false);
    await expect.element(pane()).toHaveFocus();
    // It opens afresh.
    await openFind();
    expect(find().query).toBe("");
  });

  test("pressed again while open, what was typed is there to be typed over", async () => {
    await openCanvas();
    await openFind("散步");
    await openFind("豆");
    expect(find().query).toBe("豆");
  });

  test("Tab goes on to what is after it, and closes it", async () => {
    await openCanvas();
    await openFind("散步");
    await userEvent.keyboard("{Tab}");
    await expect.element(page.getByRole("button", { name: "縮小" })).toHaveFocus();
    expect(find().open).toBe(false);
  });

  test("from the command palette, only on a canvas", async () => {
    const { router } = await openCanvas();
    await openCommandPalette();
    await userEvent.keyboard("找卡片{Enter}");
    await expect.element(box()).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await router.navigate({ to: "/n/$", params: { _splat: "散步.md" } });
    await expect.element(page.getByText("另一篇")).toBeVisible();
    await openCommandPalette();
    await userEvent.keyboard("找卡片");
    await expect.poll(paletteRows).toEqual([]);
  });

  test("on a note, and in a canvas with nothing on it or that cannot be read, the key is the browser's", async () => {
    const { router } = await openCanvas();
    const to = (path: string) => router.navigate({ to: "/n/$", params: { _splat: path } });
    await to("散步.md");
    await expect.element(page.getByText("另一篇")).toBeVisible();
    expect(takesFind()).toBe(false);
    await expect.element(findButton()).not.toBeInTheDocument();
    await to("圖/空.canvas");
    await expect.element(page.getByText("這個白板還是空的。")).toBeVisible();
    expect(takesFind()).toBe(false);
    await expect.element(findButton()).not.toBeInTheDocument();
    await to("圖/沒有.canvas");
    await expect.element(page.getByText("找不到白板")).toBeVisible();
    expect(takesFind()).toBe(false);
  });

  test("not under an open dialog", async () => {
    await openCanvas();
    await openCommandPalette();
    takesFind();
    await expect.element(page.getByRole("dialog", { name: "命令面板" })).toBeVisible();
    expect(find().open).toBe(false);
  });

  test("typing in it does not fade the top bar", async () => {
    await openCanvas();
    await openFind("散步");
    await expect.element(page.getByRole("banner")).toHaveAttribute("data-immersed", "false");
  });
});

describe("what it lists", () => {
  test("notes, files and groups by name, each saying where it is; both cards of one note", async () => {
    await openCanvas();
    await openFind("散步");
    expect(find()).toEqual({
      open: true,
      query: "散步",
      found: [
        { id: "walk-elsewhere", name: "散步", detail: "/ · 咖啡區" },
        { id: "walk", name: "散步", detail: "日記 · 散步區" },
        { id: "walk-again", name: "散步 › 河堤", detail: "日記 · 咖啡區" },
        { id: "first", name: "散步區", detail: "群組" },
      ],
      current: "walk-elsewhere",
      says: "",
    });
    await userEvent.fill(box(), "豆");
    expect(rows()).toEqual([["beans", "咖啡區"]]);
    expect(find().found[0]?.name).toBe("豆子.jpg");
  });

  test("nothing found: says that only names are compared, out loud too", async () => {
    await openCanvas();
    await openFind("第一段");
    const says = "沒有相符的卡片。只比對筆記、檔案和群組的名稱，不搜尋內容。";
    expect(find()).toMatchObject({ found: [], says });
    await expect.element(page.getByRole("status").filter({ hasText: says })).toBeVisible();
    await expect.element(box()).toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard("{Enter}");
    expect(find().open).toBe(true);
  });

  test("on the big canvas draws a few, and says how many more there are", async () => {
    await openBigCanvas({ x: -20_500, y: -17_500, zoom: 0.8 });
    await openFind("的");
    const { found, says } = find();
    expect(found).toHaveLength(30);
    expect(says).toMatch(/^還有 \d+ 個相符，多打幾個字縮小範圍。$/u);
    await userEvent.keyboard("{ArrowDown>29/}");
    const last = found.at(-1)?.id ?? "";
    expect(find().current).toBe(last);
    const list = page.getByRole("listbox").element().getBoundingClientRect();
    expect(row(last).getBoundingClientRect().bottom).toBeLessThanOrEqual(list.bottom);
  });
});

describe("choosing one", () => {
  test("↑↓ and Enter go to a card, select it and give it the focus, large enough to read", async () => {
    const { router } = await openCanvas();
    expect(canvasSnapshot().detail).toBe("blocks");
    await openFind("散步");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}");
    expect(find().current).toBe("walk-again");
    await userEvent.keyboard("{Enter}");
    await settled();
    const { find: closed, detail, cards, pane: area, view } = canvasSnapshot();
    expect(closed.open).toBe(false);
    expect(detail).toBe("content");
    expect(view.zoom).toBeCloseTo(0.6);
    expect(cards.filter(({ selected }) => selected).map(({ id }) => id)).toEqual(["walk-again"]);
    const { x, y } = middleOf(DOMRect.fromRect(rectInClient("walk-again")));
    expect(x).toBeCloseTo(area.x + area.width / 2, 0);
    expect(y).toBeCloseTo(area.y + area.height / 2, 0);
    await expect.element(page.getByRole("article", { name: "散步 › 河堤" })).toHaveFocus();
    // The keys are the canvas's again: Enter opens the card.
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => addressOf(router)).toBe("/n/日記/散步.md");
  });

  test("a zoom good for reading stays; a click chooses too; a group is shown whole", async () => {
    await openCanvas(vaultWith(BOARD), { place: { x: 0, y: 0, zoom: 0.8 } });
    await openFind("豆");
    await userEvent.click(row("beans"));
    await settled();
    expect(canvasSnapshot().view.zoom).toBeCloseTo(0.8);
    expect(canvasSnapshot().cards.find(({ selected }) => selected)?.id).toBe("beans");
    await openFind("咖啡");
    await userEvent.keyboard("{Enter}");
    await settled();
    const { pane: area, cards } = canvasSnapshot();
    const group = rectInClient("second");
    expect(group.x).toBeGreaterThan(area.x);
    expect(group.y).toBeGreaterThan(area.y);
    expect(group.x + group.width).toBeLessThan(area.x + area.width);
    expect(group.y + group.height).toBeLessThan(area.y + area.height);
    expect(cards.some(({ selected }) => selected)).toBe(false);
    await expect.element(page.getByRole("group", { name: "咖啡區" })).toHaveFocus();
  });

  /** The views drawn while `steps` runs. */
  const viewsDrawn = async (steps: () => Promise<void>): Promise<number> => {
    const seen = new Set<string>();
    const layer = document.querySelector<HTMLElement>(".canvas-layer") ?? panic("no canvas");
    const observer = new MutationObserver(() => seen.add(layer.style.transform));
    observer.observe(layer, { attributes: true, attributeFilter: ["style"] });
    await steps();
    await settled();
    observer.disconnect();
    return seen.size;
  };

  test("it flies there", async () => {
    await openCanvas();
    expect(await viewsDrawn(() => openFind("豆{Enter}"))).toBeGreaterThan(2);
  });

  test.runIf(inChromium)("with less motion asked for it is there at once", async () => {
    const feature = "prefers-reduced-motion";
    await cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: feature, value: "reduce" }],
    });
    onTestFinished(async () => {
      await cdp().send("Emulation.setEmulatedMedia", { features: [] });
    });
    await openCanvas();
    expect(await viewsDrawn(() => openFind("豆{Enter}"))).toBe(1);
    expect(canvasSnapshot().cards.map(({ id }) => id)).toContain("beans");
  });

  // A composition over CDP (docs/agents/editor-input.md): only Chromium.
  test.runIf(inChromium)("while an input method composes, its keys choose nothing", async () => {
    await openCanvas();
    await openFind("散步");
    const before = find();
    await cdp().send("Input.imeSetComposition", {
      text: "ㄏㄜˊ",
      selectionStart: 3,
      selectionEnd: 3,
    });
    await expect.element(box()).toHaveValue("散步ㄏㄜˊ");
    for (const code of ["ArrowDown", "Enter", "Escape"]) {
      await cdp().send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: "Process",
        code,
        windowsVirtualKeyCode: 229,
        nativeVirtualKeyCode: 229,
      });
      await cdp().send("Input.dispatchKeyEvent", { type: "keyUp", key: code, code });
    }
    expect(find()).toEqual({ ...before, query: "散步ㄏㄜˊ" });
    await cdp().send("Input.insertText", { text: "區" });
    await expect.poll(rows).toEqual([["first", "群組"]]);
    expect(find().open).toBe(true);
  });
});

describe("what changes while it is open", () => {
  test("the canvas changed elsewhere: the list follows, the one chosen stays chosen", async () => {
    const { vault } = await openCanvas();
    await openFind("散步");
    await userEvent.keyboard("{ArrowDown}");
    expect(find().current).toBe("walk");
    vault.writeOutside(
      "圖/板.canvas",
      JSON.stringify({ nodes: BOARD.filter(({ id }) => id !== "walk-elsewhere") }),
    );
    comeBack();
    await expect.poll(() => rows().map(([id]) => id)).toEqual(["walk", "walk-again", "first"]);
    expect(find().current).toBe("walk");
  });

  test("the canvas emptied, or not one anymore: it closes, and its command goes", async () => {
    const { vault } = await openCanvas();
    await openFind("散步");
    vault.writeOutside("圖/板.canvas", "{}");
    comeBack();
    await expect.element(page.getByText("這個白板還是空的。")).toBeVisible();
    expect(find().open).toBe(false);
    await expect.element(pane()).toHaveFocus();
    expect(takesFind()).toBe(false);
    vault.writeOutside("圖/板.canvas", JSON.stringify({ nodes: BOARD }));
    comeBack();
    await expect.element(findButton()).toBeVisible();
    expect(find().open).toBe(false);
    await openFind("散步");
    vault.writeOutside("圖/板.canvas", "[]");
    comeBack();
    await expect.element(page.getByText("讀不懂這個白板。")).toBeVisible();
    await expect.element(box()).not.toBeInTheDocument();
    await expect.element(findButton()).not.toBeInTheDocument();
  });

  test("another canvas opened: it is closed there, and finds what is there", async () => {
    const { router } = await openCanvas();
    await openFind("散步");
    await router.navigate({ to: "/n/$", params: { _splat: "圖/小.canvas" } });
    await expect.element(page.getByRole("region", { name: "白板「小」" })).toBeVisible();
    expect(find().open).toBe(false);
    await openFind("散步");
    expect(rows()).toEqual([["only", ""]]);
  });
});

test("the check tells a list that is not the canvas's", async () => {
  await openCanvas();
  await openFind("散步");
  expect(checkCanvas()).toEqual([]);
  const name = row("walk").querySelector("span") ?? panic("no name");
  const { textContent } = name;
  name.textContent = "別的";
  expect(checkCanvas().map(({ what }) => what)).toEqual(["what the find panel lists"]);
  name.textContent = textContent;
});

describe.runIf(inChromium)("on a phone", () => {
  const openOnPhone = async () => {
    await showOnPhone();
    await emulateTouchScreen();
    return openCanvas();
  };
  const tap = (element: Element) => touchTap(middleOf(element.getBoundingClientRect()));

  test("the button opens it, all of it above the keyboard, and a tap goes to a card", async () => {
    await openOnPhone();
    const { width, height } = findButton().element().getBoundingClientRect();
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    await tap(findButton().element());
    await expect.element(box()).toHaveFocus();
    await showKeyboard(420);
    await userEvent.keyboard("散步");
    expect(find().found).toHaveLength(4);
    expect(document.documentElement.scrollHeight).toBe(844);
    for (const each of [box().element(), row("walk-elsewhere"), row("walk")]) {
      expect(canBeTapped(each)).toBe(true);
      expect(each.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
    row("first").scrollIntoView({ block: "nearest" });
    expect(canBeTapped(row("first"))).toBe(true);
    await tap(row("walk-again"));
    await expect.poll(() => find().open).toBe(false);
    await settled();
    const { cards, detail } = canvasSnapshot();
    expect(detail).toBe("content");
    expect(cards.find(({ selected }) => selected)?.id).toBe("walk-again");
  });

  test("取消, a tap on the canvas and the system's back close it, and the canvas stays", async () => {
    const { router } = await openOnPhone();
    const opened = async () => {
      await tap(findButton().element());
      await expect.element(box()).toHaveFocus();
    };
    const closed = async () => {
      await expect.poll(() => find().open).toBe(false);
      expect(addressOf(router)).toBe("/n/圖/板.canvas");
    };
    await opened();
    await tap(page.getByRole("button", { name: "取消" }).element());
    await closed();
    await opened();
    await touchTap({ x: 200, y: 700 });
    await closed();
    await opened();
    router.history.back();
    await closed();
  });
});

test("zoomed out to blocks, a double click on one opens its note", async () => {
  const { router } = await openCanvas();
  expect(canvasSnapshot().detail).toBe("blocks");
  const { x, y } = middleOf(DOMRect.fromRect(rectInClient("walk-elsewhere")));
  await mouse.click(x, y);
  await mouse.click(x, y);
  await expect.poll(() => addressOf(router)).toBe("/n/散步.md");
});
