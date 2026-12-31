// Putting files on a canvas (白板): dragged from the sidebar with the real
// mouse, chosen with 加入筆記…, or pasted; told by the canvas's snapshot and
// by its file (docs/agents/testing.md). What the drag comes to in every case
// is for adding.test.ts, in Node.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import type { View } from "@kushi/core/core/canvas/index.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { SIZE_LIMITS } from "@kushi/core/sync/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { solidPng } from "../editor/view/solid-png.ts";
import {
  BOARD_PATH,
  middleOfRect,
  openCanvas,
  pane,
  paste,
  screenshot,
  vaultWith,
} from "./canvas-testing.ts";
import { canvasSnapshot, settled, toClient } from "./canvas/snapshot.ts";
import {
  addressOf,
  comeBack,
  runInPalette,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import { openWithPhone } from "./two-devices-testing.ts";

afterEach(() => {
  vi.restoreAllMocks();
  unmountApps();
});

const BOARD = JSON.stringify({
  nodes: [{ id: "茶", type: "file", file: "茶.md", x: 0, y: 0, width: 200, height: 120 }],
});
const BOARD_WITH_EDGE = JSON.stringify({
  nodes: [
    { id: "茶", type: "file", file: "茶.md", x: 0, y: 0, width: 200, height: 120 },
    { id: "杯", type: "text", text: "杯", x: 320, y: 0, width: 200, height: 120 },
  ],
  edges: [{ id: "茶杯", fromNode: "茶", fromSide: "right", toNode: "杯", toSide: "left" }],
});
const LINES = Array.from({ length: 60 }, (_, index) => `筆記 ${index + 10}.md`);
/** Wider than high, and larger than a new card. */
const PICTURE = solidPng(800, 400, [80, 120, 200]);
const VIEW = { x: -300, y: -200, zoom: 1 };

const files = {
  "茶.md": "茶的內容\n",
  "杯.png": PICTURE,
  ...Object.fromEntries(LINES.map((path) => [path, `${path}的內容\n`])),
};
const open = async (place: View = VIEW, board = BOARD) =>
  openCanvas(vaultWith(board, files), { place });

const BOARD_ADDRESS = `/n/${BOARD_PATH}`;
const nodesOf = (vault: MemoryVault): readonly unknown[] => {
  const file: unknown = JSON.parse(vault.textOf(BOARD_PATH) ?? "{}");
  return isRecord(file) && Array.isArray(file["nodes"]) ? file["nodes"] : [];
};

/** The file tree's row, or the note list's, of the file at `path`, scrolled into sight. */
const row = (path: string): HTMLElement => {
  const found = Array.from(
    document.querySelectorAll<HTMLElement>(".sidebar [data-note-path], .sidebar [data-entry-path]"),
  ).find(({ dataset }) => (dataset["notePath"] ?? dataset["entryPath"]) === path);
  found?.scrollIntoView({ block: "nearest" });
  return found ?? panic(`no row of ${path}`);
};
const scrolledBy = () => document.querySelector(".sidebar-body")?.scrollTop ?? 0;
const onRow = (path: string) => middleOfRect(row(path).getBoundingClientRect());
/** The card added last. */
const added = () => {
  const { cards } = canvasSnapshot();
  return cards.at(-1) ?? panic("no card");
};
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
};
const showNoteList = () => userEvent.click(page.getByRole("button", { name: "最近修改" }));

describe("dragging from the sidebar", () => {
  test("puts a note where it is let go, one step, saved after", async () => {
    const { vault, clock, router } = await open();
    const to = toClient({ x: 400, y: 200 });
    await mouse.drag(onRow("筆記 10.md"), to, {
      before: async () => {
        await settled();
        const { gesture, drag, unsaved, cards } = canvasSnapshot();
        expect(gesture).toBe("adding");
        expect(drag).toMatchObject({
          kind: "adding",
          rects: [{ rect: { x: 200, y: 0, width: 400, height: 400 } }],
          adds: { file: "筆記 10.md", rect: { width: 400, height: 400 } },
          accepted: true,
        });
        expect(cards).toHaveLength(1);
        expect(unsaved).toBe(false);
      },
    });
    await settled();
    expect(canvasSnapshot()).toMatchObject({ gesture: "idle", drag: undefined, canUndo: true });
    const { id, name } = added();
    expect(name).toContain("筆記 10");
    expect(canvasSnapshot().selected).toEqual([id]);
    expect(document.activeElement?.getAttribute("data-card")).toBe(id);
    expect(addressOf(router)).toBe(BOARD_ADDRESS);
    clock.advance(3000);
    await expect
      .poll(() => nodesOf(vault).at(-1))
      .toEqual({ id, type: "file", file: "筆記 10.md", x: 200, y: 0, width: 400, height: 400 });
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toBe(BOARD);
    expect(vault.textOf("筆記 10.md")).toBe("筆記 10.md的內容\n");
  });

  test.for([0.05, 0.3, 0.8, 2])("is where it is let go at a zoom of %s", async (zoom) => {
    await open({ x: 0, y: 0, zoom });
    const { pane: at } = canvasSnapshot();
    const to = { x: at.x + at.width * 0.6, y: at.y + at.height * 0.4 };
    await mouse.drag(onRow("筆記 11.md"), to, {
      before: async () => {
        await settled();
        const { drag } = canvasSnapshot();
        const preview = drag?.adds?.rect ?? panic("no preview");
        near(middleOfRect(preview), to);
        expect(preview.width).toBeCloseTo(400 * zoom, 0);
      },
    });
    await settled();
    const { cards, blocks } = canvasSnapshot();
    const shown = [...cards, ...blocks].find(({ name }) => name.includes("筆記 11"));
    // Whole pixels of the canvas are as many of the screen as the zoom.
    const middle = middleOfRect((shown ?? panic("no card")).rect);
    expect(Math.abs(middle.x - to.x)).toBeLessThanOrEqual(Math.max(1, zoom));
    expect(Math.abs(middle.y - to.y)).toBeLessThanOrEqual(Math.max(1, zoom));
  });

  test("from the note list, and from far down a scrolled one", async () => {
    const { router } = await open();
    await showNoteList();
    const listed = () =>
      Array.from(document.querySelectorAll<HTMLElement>("[data-note-path]")).flatMap(
        ({ dataset }) => (dataset["notePath"] ?? "").match(/^筆記.*$/) ?? [],
      );
    const scrolls: number[] = [];
    for (const at of [0, -1, 20]) {
      const path = listed().at(at) ?? panic("the list is too short");
      const from = onRow(path);
      scrolls.push(scrolledBy());
      const to = toClient({ x: 500, y: 200 });
      await mouse.drag(from, to);
      await settled();
      expect(added().name).toContain(path.replace(".md", ""));
      near(middleOfRect(added().rect), to);
    }
    expect(Math.max(...scrolls)).toBeGreaterThan(100);
    expect(addressOf(router)).toBe(BOARD_ADDRESS);
  });

  test("from far down the scrolled file tree", async () => {
    await open();
    const from = onRow("筆記 69.md");
    expect(scrolledBy()).toBeGreaterThan(100);
    const to = toClient({ x: 500, y: 200 });
    await mouse.drag(from, to);
    await settled();
    expect(added().name).toContain("筆記 69");
    near(middleOfRect(added().rect), to);
  });

  test("an image is as wide as a new card, as high as it asks for", async () => {
    const { vault, clock } = await open();
    const to = toClient({ x: 400, y: 200 });
    await mouse.drag(onRow("杯.png"), to, {
      before: () =>
        expect
          .poll(() => canvasSnapshot().drag?.rects[0]?.rect)
          .toEqual({ x: 200, y: 100, width: 400, height: 200 }),
    });
    await settled();
    clock.advance(3000);
    await expect
      .poll(() => nodesOf(vault).at(-1))
      .toMatchObject({ file: "杯.png", x: 200, y: 100, width: 400, height: 200 });
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    expect(canvasSnapshot()).toMatchObject({ canUndo: false });
  });

  test("the wheel moves and zooms the canvas under it", async () => {
    await open();
    const to = toClient({ x: 400, y: 200 });
    await mouse.drag(onRow("筆記 10.md"), to, {
      before: async () => {
        const { view } = canvasSnapshot();
        await mouse.wheel(to.x, to.y, 0, 120);
        await mouse.wheel(to.x, to.y, 0, -200, ["Control"]);
        await expect.poll(() => canvasSnapshot().view.zoom).toBeGreaterThan(view.zoom);
        await settled();
        const { drag, view: after } = canvasSnapshot();
        const preview = drag?.adds?.rect ?? panic("no preview");
        near(middleOfRect(preview), to);
        expect(preview.width).toBeCloseTo(400 * after.zoom, 0);
      },
    });
    await settled();
    near(middleOfRect(added().rect), to);
  });

  const ESCAPES = ["{Escape}", "{Shift>}{Escape}{/Shift}", "{Alt>}{Escape}{/Alt}"];
  test.for(ESCAPES)("%s calls it off, and opens nothing", async (keys) => {
    const { router } = await open();
    const from = onRow("筆記 10.md");
    const before = async () => {
      expect(canvasSnapshot().gesture).toBe("adding");
      await userEvent.keyboard(keys);
      await expect.poll(() => canvasSnapshot().gesture).toBe("idle");
      expect(document.querySelector(".canvas-carried")).toBeNull();
    };
    await mouse.drag(from, toClient({ x: 400, y: 200 }), { before });
    // Back over the row it came from, where the release would make a click.
    await mouse.drag(from, from, { via: [toClient({ x: 400, y: 200 })], before });
    await settled();
    expect(canvasSnapshot()).toMatchObject({ canUndo: false, drag: undefined });
    expect(canvasSnapshot().cards).toHaveLength(1);
    expect(addressOf(router)).toBe(BOARD_ADDRESS);
    // The next click is one again.
    await mouse.click(from.x, from.y);
    await expect.poll(() => addressOf(router)).toBe("/n/筆記 10.md");
  });

  test("the right button on the way opens nothing, and it goes on", async () => {
    await open();
    const from = onRow("茶.md");
    const to = toClient({ x: 0, y: 300 });
    await mouse.drag(from, to, {
      before: async () => {
        await mouse.downRight(to.x, to.y);
        await mouse.upRight(to.x, to.y);
        await settled();
        expect(canvasSnapshot()).toMatchObject({ gesture: "adding", menu: undefined });
      },
    });
    await settled();
    expect(canvasSnapshot()).toMatchObject({ gesture: "idle", menu: undefined });
    expect(canvasSnapshot().cards).toHaveLength(2);
  });

  test("let go over the sidebar, or outside the window, it adds and opens nothing", async () => {
    const { router } = await open();
    const from = onRow("筆記 10.md");
    const over = toClient({ x: 400, y: 200 });
    for (const to of [from, onRow("筆記 14.md"), { x: over.x, y: -30 }, { x: -20, y: over.y }]) {
      await mouse.drag(from, to, {
        via: [over],
        before: () =>
          expect
            // Outside the window, a browser that tells of nothing there has called it off already.
            .poll(
              () => canvasSnapshot().drag?.accepted ?? (to.x < 0 || to.y < 0 ? false : "no drag"),
            )
            .toBe(false),
      });
      await settled();
      expect(canvasSnapshot()).toMatchObject({ gesture: "idle", canUndo: false });
      expect(document.querySelector(".canvas-carried")).toBeNull();
      expect(document.documentElement.dataset["carrying"]).toBeUndefined();
      expect(addressOf(router)).toBe(BOARD_ADDRESS);
    }
  });

  test("the window losing the focus calls it off", async () => {
    await open();
    await mouse.drag(onRow("筆記 10.md"), toClient({ x: 400, y: 200 }), {
      before: async () => {
        window.dispatchEvent(new Event("blur"));
        await expect.poll(() => canvasSnapshot().gesture).toBe("idle");
      },
    });
    await settled();
    expect(canvasSnapshot().cards).toHaveLength(1);
  });

  test("leaving the canvas on the way calls it off", async () => {
    const { router, vault, clock } = await open();
    await mouse.drag(onRow("筆記 10.md"), toClient({ x: 400, y: 200 }), {
      before: async () => {
        await router.navigate({ to: "/n/$", params: { _splat: "茶.md" } });
        await expect.poll(() => document.querySelector(".canvas-pane")).toBeNull();
      },
    });
    expect(document.querySelector(".canvas-carried")).toBeNull();
    expect(document.documentElement.dataset["carrying"]).toBeUndefined();
    clock.advance(60_000);
    expect(vault.textOf(BOARD_PATH)).toBe(BOARD);
    expect(addressOf(router)).toBe("/n/茶.md");
  });

  test("within 4px it is a click, which opens the note", async () => {
    const { router } = await open();
    const from = onRow("筆記 10.md");
    await mouse.drag(from, { x: from.x + 2, y: from.y + 2 });
    await expect.poll(() => addressOf(router)).toBe("/n/筆記 10.md");
  });

  test("a click with the command key is the browser's, the Enter key opens as ever", async () => {
    const { router } = await open();
    const { x, y } = onRow("筆記 10.md");
    const clicks: boolean[] = [];
    const onClick = (event: MouseEvent) => {
      clicks.push(event.defaultPrevented);
      // No tab is opened in the test.
      event.preventDefault();
    };
    window.addEventListener("click", onClick);
    await mouse.click(x, y, [navigator.platform.startsWith("Mac") ? "Meta" : "Control"]);
    window.removeEventListener("click", onClick);
    expect(clicks).toEqual([false]);
    expect(addressOf(router)).toBe(BOARD_ADDRESS);
    row("筆記 10.md").focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => addressOf(router)).toBe("/n/筆記 10.md");
  });

  /** Whether the browser starts a drag of its own on dragging the row of `path`. */
  const browserDrags = async (path: string) => {
    const started: boolean[] = [];
    const listener = (event: DragEvent) => {
      // After what the app does with it.
      queueMicrotask(() => started.push(!event.defaultPrevented));
    };
    window.addEventListener("dragstart", listener);
    const from = onRow(path);
    await mouse.drag(from, { x: from.x + 40, y: from.y + 60 });
    window.removeEventListener("dragstart", listener);
    return started;
  };

  test("the browser drags the links itself, but not beside a canvas that can be edited", async () => {
    const { router } = await open();
    expect(await browserDrags("筆記 10.md")).not.toContain(true);
    await router.navigate({ to: "/n/$", params: { _splat: "茶.md" } });
    await expect.poll(() => document.querySelector(".canvas-pane")).toBeNull();
    expect(await browserDrags("筆記 10.md")).toEqual([true]);
  });

  test("nothing is added where the canvas is only looked at", async () => {
    await open(VIEW, `${BOARD.slice(0, -1)},"big":"${"大".repeat(1_800_000)}"}`);
    expect(canvasSnapshot().allowed).toBe("none");
    expect(await browserDrags("筆記 10.md")).toEqual([true]);
    expect(canvasSnapshot().cards).toHaveLength(1);
  });

  test("a folder and the canvas itself are not dragged", async () => {
    await open();
    for (const path of ["圖", BOARD_PATH]) {
      await mouse.drag(onRow(path), toClient({ x: 400, y: 200 }), {
        before: () => expect(canvasSnapshot().gesture).toBe("idle"),
      });
      await settled();
      expect(canvasSnapshot().cards).toHaveLength(1);
    }
  });
});

const menuItem = (name: string) => page.getByRole("menuitem", { name, exact: true });
const picker = () => canvasSnapshot().addNote;
const pickerBox = () => page.getByRole("combobox", { name: "加入筆記" });
const command = (key: string) => `{ControlOrMeta>}${key}{/ControlOrMeta}`;
/** Opens the menu on empty canvas at a canvas point, with the right button. */
const menuAt = async (point: { x: number; y: number }) => {
  const { x, y } = toClient(point);
  const { x: left, y: top } = canvasSnapshot().pane;
  await userEvent.click(pane(), { button: "right", position: { x: x - left, y: y - top } });
  await expect.poll(() => canvasSnapshot().menu).toBeDefined();
};

describe("加入筆記…", () => {
  test("from the menu on empty canvas, where the frame is; one step", async () => {
    const { vault, clock } = await open();
    await menuAt({ x: 100, y: 200 });
    expect(canvasSnapshot().menu).toEqual(["加入筆記…", "新增文字卡片", "新增群組"]);
    await userEvent.click(menuItem("加入筆記…"));
    await expect.element(pickerBox()).toHaveFocus();
    const place = { x: -100, y: 0, width: 400, height: 400 };
    expect(picker()).toMatchObject({ open: true, place });
    // The panel is beside the frame, not over it.
    const frame = document.querySelector(".canvas-place")?.getBoundingClientRect();
    const panel = document.querySelector(".canvas-find")?.getBoundingClientRect();
    expect(panel?.left).toBeGreaterThan(frame?.right ?? Infinity);
    expect(panel?.right).toBeLessThan(canvasSnapshot().pane.x + canvasSnapshot().pane.width);
    await userEvent.keyboard("筆記 33");
    expect(picker().found.map(({ id }) => id)).toEqual(["筆記 33.md"]);
    await userEvent.click(page.getByRole("option", { name: /筆記 33/ }));
    await settled();
    expect(picker()).toMatchObject({ open: false });
    expect(picker().place).toBeUndefined();
    const { id } = added();
    expect(canvasSnapshot().selected).toEqual([id]);
    expect(document.activeElement?.getAttribute("data-card")).toBe(id);
    clock.advance(3000);
    await expect
      .poll(() => nodesOf(vault).at(-1))
      .toEqual({ id, type: "file", file: "筆記 33.md", ...place });
    await userEvent.keyboard(command("z"));
    expect(canvasSnapshot()).toMatchObject({ canUndo: false, canRedo: true });
    expect(canvasSnapshot().cards).toHaveLength(1);
  });

  test("says which notes are on the canvas, which can be added once more, and not the canvas itself", async () => {
    await open();
    await menuAt({ x: 400, y: 200 });
    await userEvent.click(menuItem("加入筆記…"));
    await userEvent.keyboard("茶");
    expect(picker().found).toEqual([{ id: "茶.md", name: "茶", where: "已在 Canvas 上" }]);
    await userEvent.keyboard("{Enter}");
    await settled();
    expect(canvasSnapshot().cards.map(({ name }) => name)).toHaveLength(2);
    await menuAt({ x: 700, y: 300 });
    await userEvent.click(menuItem("加入筆記…"));
    await userEvent.keyboard("板");
    expect(picker()).toMatchObject({ found: [], says: "沒有相符的筆記或檔案" });
  });

  test("the note modified last first, and none moves when the vault is listed again", async () => {
    let time = 1;
    const vault = createMemoryVault(
      { name: "筆記庫", files: { ...files, [BOARD_PATH]: BOARD } },
      () => time,
    );
    time = 2;
    vault.writeOutside("筆記 35.md", "改過");
    await openCanvas(vault, { place: VIEW });
    await menuAt({ x: 400, y: 200 });
    await userEvent.click(menuItem("加入筆記…"));
    await expect.element(pickerBox()).toHaveFocus();
    await userEvent.keyboard("筆記 3");
    const found = () => picker().found.map(({ id }) => id);
    await expect.poll(() => found().slice(0, 2)).toEqual(["筆記 35.md", "筆記 13.md"]);
    time = 3;
    vault.writeOutside("筆記 34.md", "也改過");
    vault.writeOutside("筆記 3 新的.md", "");
    comeBack();
    await expect
      .poll(() => found().slice(0, 3))
      .toEqual(["筆記 3 新的.md", "筆記 35.md", "筆記 13.md"]);
  });

  test("an image, under the notes, by keys alone: as large as it asks for, one step", async () => {
    const { vault, clock } = await openCanvas(
      vaultWith(BOARD, { ...files, "杯子的歷史.md": "杯\n", "附件/杯.pdf": "x" }),
      { place: VIEW },
    );
    await runInPalette("Canvas：加入筆記…");
    await expect.element(pickerBox()).toHaveFocus();
    await userEvent.keyboard("杯");
    expect(picker().found.map(({ id }) => id)).toEqual(["杯子的歷史.md", "附件/杯.pdf", "杯.png"]);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await expect.poll(() => added().rect).toMatchObject({ width: 400, height: 200 });
    const { pane: at, selected } = canvasSnapshot();
    near(middleOfRect(added().rect), middleOfRect(at));
    expect(selected).toEqual([added().id]);
    expect(document.activeElement?.getAttribute("data-card")).toBe(added().id);
    clock.advance(3000);
    await expect
      .poll(() => nodesOf(vault).at(-1))
      .toMatchObject({ file: "杯.png", width: 400, height: 200 });
    await userEvent.keyboard(command("z"));
    expect(canvasSnapshot()).toMatchObject({ canUndo: false });
    expect(canvasSnapshot().cards).toHaveLength(1);
  });

  test("by keys alone from 「＋ 加入」, in the middle, the next one beside it", async () => {
    await open(undefined, "{}");
    const { pane: at } = canvasSnapshot();
    const middle = middleOfRect(at);
    for (const nth of [0, 1]) {
      page.getByRole("button", { name: "加入", exact: true }).element().focus();
      await userEvent.keyboard("{Enter}");
      await expect.element(menuItem("加入筆記…")).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await expect.element(pickerBox()).toHaveFocus();
      await userEvent.keyboard("筆記 2{ArrowDown}");
      const { current = "" } = picker();
      expect(current).toBe(picker().found[1]?.id);
      await userEvent.keyboard("{Enter}");
      await settled();
      expect(canvasSnapshot().cards).toHaveLength(nth + 1);
      near(middleOfRect(added().rect), { x: middle.x + nth * 20, y: middle.y + nth * 20 });
      expect(document.activeElement?.getAttribute("data-card")).toBe(added().id);
    }
    // The keys go on from the card.
    await userEvent.keyboard("{Delete}");
    expect(canvasSnapshot().cards).toHaveLength(1);
  });

  test("from the command palette; Esc closes it with nothing added, the focus on the canvas", async () => {
    await open();
    await runInPalette("Canvas：加入筆記…");
    await expect.element(pickerBox()).toHaveFocus();
    // The recent notes, or notes by name, before anything is typed.
    expect(picker().found.length).toBeGreaterThan(5);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => picker().open).toBe(false);
    expect(picker().place).toBeUndefined();
    expect(document.activeElement).toBe(pane().element());
    expect(canvasSnapshot()).toMatchObject({ canUndo: false });
  });

  test("from far out it is gone to, to be read", async () => {
    await open({ x: -8000, y: -5000, zoom: 0.05 });
    await runInPalette("Canvas：加入筆記…");
    await expect.element(pickerBox()).toHaveFocus();
    await userEvent.keyboard("筆記 21{Enter}");
    await settled();
    expect(canvasSnapshot().detail).toBe("content");
    expect(added().name).toContain("筆記 21");
  });

  test("a press elsewhere closes it", async () => {
    await open();
    await runInPalette("Canvas：加入筆記…");
    await expect.poll(() => picker().open).toBe(true);
    const { x, y } = toClient({ x: 650, y: 300 });
    await mouse.click(x, y);
    await expect.poll(() => picker().open).toBe(false);
    expect(canvasSnapshot().cards).toHaveLength(1);
  });

  test("not on a phone", async () => {
    await showOnPhone();
    await open();
    await expect.element(page.getByRole("button", { name: "加入" })).not.toBeInTheDocument();
  });
});

const notices = () => textsOf(".notice");

/** A vault that stores no file until `held` is resolved, as one on a slow server. */
const slowVault = (board = BOARD) => {
  const vault = vaultWith(board, files);
  const held = Promise.withResolvers<void>();
  const create = vault.createFile;
  vi.spyOn(vault, "createFile").mockImplementation(async (...told) => {
    await held.promise;
    return create(...told);
  });
  return { vault, held };
};

/** Where an image with no name of its own is stored, by when it was pasted. */
const PASTED = "圖/assets/Pasted image 20261210090500.png";

/** Resolves once the image pasted is stored, listed and read, so nothing but the canvas keeps it from being put there. */
const inFileTree = async (path: string) => {
  await expect.poll(() => row(path)).toBeDefined();
  await settled();
  await settled();
};

describe("pasting an image", () => {
  test("stores it in `assets` beside the canvas, and puts it where the mouse is; undone, the file stays", async () => {
    const { vault, clock } = await open();
    pane().element().focus();
    const at = toClient({ x: 400, y: 200 });
    await mouse.move(at.x, at.y);
    expect(paste(screenshot()).defaultPrevented).toBe(true);
    await expect.poll(() => canvasSnapshot().cards).toHaveLength(2);
    await settled();
    const { id } = added();
    expect(canvasSnapshot().selected).toEqual([id]);
    clock.advance(3000);
    await expect
      .poll(() => nodesOf(vault).at(-1))
      .toEqual({
        id,
        type: "file",
        file: PASTED,
        x: 200,
        y: 100,
        width: 400,
        height: 200,
      });
    await userEvent.keyboard(command("z"));
    clock.advance(3000);
    await expect.poll(() => vault.textOf(BOARD_PATH)).toBe(BOARD);
    expect((await vault.readBytes(notePath(PASTED)))._tag).toBe("Ok");
    expect(notices()).toEqual([]);
  });

  test("the same image is stored once, another under a name of its own", async () => {
    const { vault, clock } = await open();
    pane().element().focus();
    paste(screenshot());
    paste(screenshot());
    paste(screenshot(200, 100), screenshot(100, 200));
    await expect.poll(() => canvasSnapshot().cards).toHaveLength(5);
    clock.advance(3000);
    await expect.poll(() => nodesOf(vault)).toHaveLength(5);
    const stored = nodesOf(vault).flatMap((node) => (isRecord(node) ? [node["file"]] : []));
    expect(stored.slice(1)).toEqual([
      PASTED,
      PASTED,
      PASTED.replace(".png", " 2.png"),
      PASTED.replace(".png", " 3.png"),
    ]);
    // Two pasted at once are one step.
    await userEvent.keyboard(command("z"));
    expect(canvasSnapshot().cards).toHaveLength(3);
  });

  test("that cannot be stored leaves no card, and says why", async () => {
    const { vault } = await open();
    pane().element().focus();
    vault.failWrites(true);
    paste(screenshot());
    await expect.poll(notices).toEqual([expect.stringContaining("圖片存不進筆記庫，沒有貼上。")]);
    expect(canvasSnapshot()).toMatchObject({ canUndo: false });
    expect(canvasSnapshot().cards).toHaveLength(1);
  });

  test("where the vault leaves images out says so", async () => {
    const { vault } = await open();
    vault.writeOutside(".kushi/ignore", "*.png\n");
    pane().element().focus();
    paste(screenshot());
    await expect.poll(notices).toEqual([expect.stringContaining("排除")]);
    expect(canvasSnapshot().cards).toHaveLength(1);
  });

  test("stored once the canvas is left, or its file is no canvas, says where it is", async () => {
    for (const leave of [
      async ({ router }: Awaited<ReturnType<typeof open>>) => {
        await router.navigate({ to: "/n/$", params: { _splat: "茶.md" } });
        await expect.poll(() => document.querySelector(".canvas-pane")).toBeNull();
      },
      async ({ vault }: Awaited<ReturnType<typeof open>>) => {
        vault.writeOutside(BOARD_PATH, "不是白板");
        comeBack();
        await expect.poll(() => document.querySelector(".canvas-pane")).toBeNull();
      },
    ]) {
      const { vault, held } = slowVault();
      const opened = await openCanvas(vault, { place: VIEW });
      pane().element().focus();
      paste(screenshot());
      await leave(opened);
      held.resolve();
      await expect.poll(notices).toEqual([expect.stringContaining(PASTED)]);
      expect(notices()[0]).toContain("沒有放到 Canvas 上");
      expect((await vault.readBytes(notePath(PASTED)))._tag).toBe("Ok");
      unmountApps();
    }
  });

  test("waits for a text being written, which goes on", async () => {
    const { vault, held } = slowVault();
    await openCanvas(vault, { place: VIEW });
    pane().element().focus();
    paste(screenshot());
    await runInPalette("Canvas：新增文字卡片");
    await expect.poll(() => canvasSnapshot().writing?.isNew).toBe(true);
    held.resolve();
    await expect.poll(async () => (await vault.readBytes(notePath(PASTED)))._tag).toBe("Ok");
    await userEvent.keyboard("寫到一半");
    expect(canvasSnapshot().writing).toBeDefined();
    expect(canvasSnapshot().cards).toHaveLength(2);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => canvasSnapshot().cards).toHaveLength(3);
    expect(canvasSnapshot().cards.map(({ name }) => name)).toContain("寫到一半");
  });

  test("waits for the name of a new group", async () => {
    const { vault, held } = slowVault();
    await openCanvas(vault, { place: VIEW });
    pane().element().focus();
    paste(screenshot());
    await runInPalette("Canvas：新增群組");
    await userEvent.keyboard("一");
    held.resolve();
    await inFileTree("圖/assets");
    await userEvent.keyboard("二{Backspace}三");
    expect(canvasSnapshot().labelling?.text).toBe("一三");
    expect(canvasSnapshot().cards).toHaveLength(1);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => canvasSnapshot().cards).toHaveLength(2);
    expect(canvasSnapshot().groups.map(({ name }) => name)).toEqual([
      expect.stringContaining("一三"),
    ]);
  });

  test("waits for the text of an edge", async () => {
    const { vault, held } = slowVault(BOARD_WITH_EDGE);
    await openCanvas(vault, { place: VIEW });
    const { x, y } = toClient({ x: 260, y: 60 });
    pane().element().focus();
    paste(screenshot());
    await mouse.doubleClick(x, y);
    await userEvent.keyboard("路");
    held.resolve();
    await inFileTree("圖/assets");
    await userEvent.keyboard("上");
    expect(canvasSnapshot().labelling?.text).toBe("路上");
    expect(canvasSnapshot().cards).toHaveLength(2);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => canvasSnapshot().cards).toHaveLength(3);
    expect(canvasSnapshot().edges.map(({ label }) => label)).toEqual(["路上"]);
  });

  test.runIf(inChromium)("leaves what is composed in a name as it is", async () => {
    const { vault, held } = slowVault();
    await openCanvas(vault, { place: VIEW });
    pane().element().focus();
    paste(screenshot());
    await runInPalette("Canvas：新增群組");
    await cdp().send("Input.imeSetComposition", {
      text: "ㄓㄨˋ",
      selectionStart: 3,
      selectionEnd: 3,
    });
    held.resolve();
    await inFileTree("圖/assets");
    expect(canvasSnapshot().labelling?.text).toBe("ㄓㄨˋ");
    await cdp().send("Input.insertText", { text: "注" });
    expect(canvasSnapshot().labelling?.text).toBe("注");
    expect(canvasSnapshot().cards).toHaveLength(1);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => canvasSnapshot().cards).toHaveLength(2);
  });

  test("in a text card, a search box, or of no image is not the canvas's", async () => {
    await open();
    pane().element().focus();
    expect(paste(new File(["x"], "a.txt", { type: "text/plain" })).defaultPrevented).toBe(false);
    await runInPalette("Canvas：找卡片");
    paste(screenshot());
    await userEvent.keyboard("{Escape}");
    await runInPalette("Canvas：新增文字卡片");
    await expect.poll(() => canvasSnapshot().writing).toBeDefined();
    paste(screenshot());
    await userEvent.keyboard("字{Escape}");
    await settled();
    expect(canvasSnapshot().cards.map(({ kind }) => kind)).toEqual(["file", "text"]);
  });
});

describe("on a Kushi server", () => {
  test("an image pasted offline is not stored, and it says so; too large, nor", async () => {
    const { goOffline, filesOnServer } = await openWithPhone(
      { [BOARD_PATH]: BOARD, "茶.md": "茶的內容\n" },
      BOARD_ADDRESS,
      new Date(2026, 6, 1, 9),
    );
    await expect.element(pane()).toBeVisible();
    await settled();
    pane().element().focus();
    const large = new File([new Uint8Array(SIZE_LIMITS.attachment + 1)], "大.png", {
      type: "image/png",
    });
    paste(large);
    await expect.poll(notices).toEqual([expect.stringContaining("上限，沒有貼上。")]);
    goOffline();
    paste(screenshot());
    await expect.poll(notices).toEqual([expect.stringContaining("現在離線")]);
    expect(canvasSnapshot().cards).toHaveLength(1);
    expect(await filesOnServer()).toEqual([BOARD_PATH, "茶.md"].toSorted());
  });
});
