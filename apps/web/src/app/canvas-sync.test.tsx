// A canvas (白板) changed on two devices: both are kept, each a canvas that
// opens, and neither is ever merged into the other.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { BIG_CANVAS_PATH, bigCanvas, newFileCard } from "@kushi/core/core/canvas/index.ts";
import { openForEditing, saveNote } from "@kushi/core/core/saving/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import type { Vault } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { paneOnScreen } from "./canvas/canvas-on-screen.ts";
import { keepCanvasPlace } from "./canvas/canvas-places.ts";
import { canvasSnapshot, settled } from "./canvas/snapshot.ts";
import { mouse } from "../editor/view/testing.ts";
import { AMONG_CARDS, bigCards, middleOf, pane } from "./canvas-testing.ts";
import { showFileTreeIn, unmountApps } from "./testing.tsx";
import { openWithPhone } from "./two-devices-testing.ts";
import { copyMark } from "./vault/file-names.ts";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

/** 10 December, 09:05, in local time. */
const NOW = new Date(2026, 11, 10, 9, 5);
const CANVAS = notePath("圖/點子.canvas");
const COPY = notePath("圖/點子（Kushi 衝突 12-10 09.05）.canvas");

const board = (...ids: readonly string[]): string =>
  `{"nodes":[${ids
    .map(
      (id, at) =>
        `{"id":"${id}","type":"text","text":"${id}","x":${at * 300},"y":0,"width":200,"height":100}`,
    )
    .join(",")}],"edges":[]}`;

const savedIn = async (vault: Vault) => {
  const read = await vault.readNote(CANVAS);
  return read._tag === "Ok"
    ? openForEditing(CANVAS, read.value).saved
    : panic("the canvas cannot be read", read.error);
};

const cards = () => canvasSnapshot().cards.map(({ id }) => id);

const opened = async () => {
  showFileTreeIn("日記本");
  const app = await openWithPhone({ [CANVAS]: board("一") }, `/n/${CANVAS}`, NOW);
  await expect.element(pane()).toBeVisible();
  return app;
};

/** The canvas is what the phone made of it, its copy what this device did, and both open. */
const expectBothKept = async ({
  onServer,
  filesOnServer,
  router,
}: Awaited<ReturnType<typeof opened>>) => {
  await expect.poll(filesOnServer).toEqual([CANVAS, COPY].toSorted());
  expect((await onServer(CANVAS))?.text).toBe(board("一", "手機"));
  expect((await onServer(COPY))?.text).toBe(board("一", "電腦"));
  await router.navigate({ to: "/n/$", params: { _splat: COPY } });
  await expect.poll(cards).toEqual(["一", "電腦"]);
  await router.navigate({ to: "/n/$", params: { _splat: CANVAS } });
  await expect.poll(cards).toEqual(["一", "手機"]);
};

describe("a canvas changed on this device and on another", () => {
  test("saved here once the other did: both are kept, the copy a canvas too", async () => {
    const app = await opened();
    const saved = await savedIn(app.vault);
    await app.changeThere(CANVAS, () => board("一", "手機"));

    const outcome = await saveNote(app.vault, saved, board("一", "電腦"), { at: NOW, copyMark });

    expect(outcome).toMatchObject({
      _tag: "Ok",
      value: { _tag: "KeptBoth", copy: { path: COPY }, saved: { text: board("一", "手機") } },
    });
    await expectBothKept(app);
  });

  test("changed here offline: both are kept once the server is reached again", async () => {
    const app = await opened();
    const saved = await savedIn(app.vault);
    app.goOffline();
    await app.changeThere(CANVAS, () => board("一", "手機"));
    const outcome = await saveNote(app.vault, saved, board("一", "電腦"), { at: NOW, copyMark });
    expect(outcome).toMatchObject({ _tag: "Ok", value: { _tag: "Saved" } });

    app.comeBack();

    await expectBothKept(app);
  });
});

/** The card `id` dragged by `x` pixels. */
const drag = async (id: string, x: number) => {
  const from = middleOf(id);
  await mouse.drag(from, { x: from.x + x, y: from.y });
  await settled();
};

describe("a canvas edited here", () => {
  test("changed on the other device before it was saved: both are kept", async () => {
    const app = await opened();
    await drag("一", 60);
    await app.changeThere(CANVAS, () => board("一", "手機"));
    app.clock.advance(3000);

    await expect.poll(app.filesOnServer).toEqual([CANVAS, COPY].toSorted());
    expect((await app.onServer(CANVAS))?.text).toBe(board("一", "手機"));
    expect((await app.onServer(COPY))?.text).toMatch(/"id":"一".*"x":60,/);
    await expect.poll(cards).toEqual(["一", "手機"]);
  });

  test("offline: it is kept here, and on the server once that is reached again", async () => {
    const app = await opened();
    app.goOffline();
    await drag("一", 60);
    app.clock.advance(3000);
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
    expect((await app.onServer(CANVAS))?.text).toBe(board("一"));
    await drag("一", 10);
    app.clock.advance(3000);
    app.comeBack();
    await expect
      .poll(async () => (await app.onServer(CANVAS))?.text)
      .toBe(board("一").replace('"x":0', '"x":70'));
    expect(await app.filesOnServer()).toEqual([CANVAS]);
  });
});

describe("a note renamed on the other device", () => {
  const TEA = notePath("札記/茶.md");
  const RED = notePath("札記/紅茶.md");
  /** 一 at `x`, and with `file` a card of that note. */
  const withNote = (x: number, file?: string) =>
    `{"nodes":[{"id":"一","type":"text","text":"一","x":${x},"y":0,"width":200,"height":100}` +
    `${file === undefined ? "" : `,{"id":"茶","type":"file","file":"${file}","x":0,"y":200,"width":200,"height":100}`}],"edges":[]}`;
  const openTea = async () => {
    showFileTreeIn("日記本");
    const app = await openWithPhone(
      { [CANVAS]: withNote(0, TEA), [TEA]: "茶的內容\n" },
      `/n/${CANVAS}`,
      NOW,
    );
    await expect.element(pane()).toBeVisible();
    await settled();
    return app;
  };
  const names = () => canvasSnapshot().cards.map(({ name }) => name);
  const undo = async () => {
    pane().element().focus();
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await settled();
  };
  const save = async ({ clock }: Awaited<ReturnType<typeof openTea>>) => {
    clock.advance(3000);
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
  };
  const removeTea = async () => {
    const { x, y } = middleOf("茶");
    await mouse.click(x, y);
    await userEvent.keyboard("{Delete}");
    await settled();
  };

  test.for(["online", "offline"] as const)(
    "with changes here not saved yet, %s: the card shows it, and all is still one canvas",
    async (where) => {
      const app = await openTea();
      if (where === "offline") app.goOffline();
      await drag("一", 60);
      if (where === "offline") await save(app);
      await app.renameThere(TEA, RED);
      if (where === "offline") app.comeBack();
      else await save(app);

      await expect.poll(async () => (await app.onServer(CANVAS))?.text).toBe(withNote(60, RED));
      await expect.poll(names).toEqual(["一", "紅茶"]);
      await expect
        .poll(() => canvasSnapshot().cards.map(({ content }) => content))
        .not.toContain("missing");
      expect(canvasSnapshot().unsaved).toBe(false);
      // What was done here can still be undone, and is written over what is there now.
      await undo();
      await save(app);
      await expect.poll(async () => (await app.onServer(CANVAS))?.text).toBe(withNote(0, RED));
      expect(await app.filesOnServer()).toEqual([CANVAS, RED].toSorted());
    },
  );

  test("read again, a new note at the old path is not taken for it", async () => {
    const app = await openTea();
    await drag("一", 60);
    await app.renameThere(TEA, RED);
    await save(app);
    await expect.poll(names).toEqual(["一", "紅茶"]);
    await app.changeThere(TEA, () => "新的\n");
    paneOnScreen()?.store.send({
      type: "edit",
      edits: [{ type: "addNode", node: newFileCard("新", TEA, { x: 500, y: 100 }) }],
    });
    await save(app);
    expect((await app.onServer(CANVAS))?.text).toContain(`"file":"${TEA}"`);
  });

  test.for([
    ["the note", TEA, RED, "紅茶"],
    ["its folder", notePath("札記"), notePath("筆記"), "茶"],
  ] as const)(
    "after its card was removed here, %s: undone, the card shows it where it is",
    async ([, from, to, name]) => {
      const app = await openTea();
      await removeTea();
      await save(app);
      await app.renameThere(from, to);
      const now = to === RED ? RED : notePath("筆記/茶.md");
      await expect
        .poll(() => document.querySelector(`[data-entry-path="${to}"]`) !== null)
        .toBe(to !== RED);
      await undo();
      await expect.poll(names).toEqual(["一", name]);
      await save(app);
      expect((await app.onServer(CANVAS))?.text).toBe(withNote(0, now));
    },
  );
});

test("a note renamed on the server, on a canvas over the size limit: it is read again, with nothing to save", async () => {
  const large = (file: string) =>
    `{"nodes":[{"id":"長","type":"text","text":"${"a".repeat(1_500_000)}","x":0,"y":0,"width":200,"height":100},` +
    `{"id":"茶","type":"file","file":"${file}","x":300,"y":0,"width":200,"height":100}],"edges":[]}`;
  showFileTreeIn("日記本");
  const app = await openWithPhone(
    { [CANVAS]: large("茶.md"), "茶.md": "茶\n" },
    `/n/${CANVAS}`,
    NOW,
  );
  await expect.element(pane()).toBeVisible();
  await settled();
  expect(canvasSnapshot().allowed).toBe("none");
  await userEvent.click(page.getByRole("treeitem", { name: "茶" }), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: /^改名/ }));
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}紅茶.md{Enter}");
  await expect.poll(async () => (await app.onServer(CANVAS))?.text === large("紅茶.md")).toBe(true);
  await expect.poll(() => canvasSnapshot().cards.map(({ name }) => name)).toContain("紅茶");
  app.clock.advance(60_000);
  await settled();
  expect(canvasSnapshot()).toMatchObject({ allowed: "none", unsaved: false });
  expect(app.writes).toEqual([]);
});

describe("on a canvas of over a thousand cards", () => {
  const BIG = notePath(BIG_CANVAS_PATH);
  const openBig = async () => {
    showFileTreeIn("日記本");
    keepCanvasPlace("日記本", BIG, { ...AMONG_CARDS, zoom: 0.5 });
    const { text } = bigCanvas();
    const app = await openWithPhone({ [BIG]: text }, `/n/${BIG}`, NOW);
    await expect.element(pane()).toBeVisible();
    await settled();
    const [first] = canvasSnapshot().cards.filter(({ rect }) => {
      const { x, y, width, height } = canvasSnapshot().pane;
      return (
        rect.x > x &&
        rect.y > y &&
        rect.x + rect.width < x + width &&
        rect.y + rect.height < y + height
      );
    });
    return { ...app, text, id: first?.id ?? panic("no card in sight") };
  };
  /** The lines of the file that are not as in `before`. */
  const changed = (before: string, after: string | undefined) => {
    const lines = before.split("\n");
    return (after ?? "").split("\n").filter((line, index) => line !== lines[index]);
  };

  test("a burst of changes is one save, with only their cards' lines changed, and nothing comes back for it", async () => {
    const app = await openBig();
    const reads = app.reads.length;
    for (const x of [20, 20, -10]) {
      await drag(app.id, x);
      app.clock.advance(1500);
    }
    expect(app.writes).toEqual([]);
    app.clock.advance(1500);
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
    expect(app.writes).toEqual([BIG]);
    // The server tells every device of it, this one too.
    await settled();
    app.clock.advance(60_000);
    await settled();
    expect(app.writes).toHaveLength(1);
    expect(app.reads.slice(reads).filter((path) => path === BIG)).toEqual([]);
    const lines = changed(app.text, (await app.onServer(BIG))?.text);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(app.id);
  });

  test("a group's worth of cards moves as one change", async () => {
    const app = await openBig();
    const group = bigCards("散步與城市");
    expect(group).toHaveLength(175);
    paneOnScreen()?.store.send({ type: "select", ids: group });
    await drag(app.id, 50);
    app.clock.advance(3000);
    await expect.poll(() => canvasSnapshot().unsaved).toBe(false);
    expect(changed(app.text, (await app.onServer(BIG))?.text)).toHaveLength(175);
    expect(app.writes).toHaveLength(1);
  });

  test("changed on both devices: the whole of both is kept", async () => {
    const app = await openBig();
    await drag(app.id, 40);
    await app.changeThere(BIG, (text) => (text ?? "").replace('"咖啡"', '"咖啡店"'));
    app.clock.advance(3000);
    await expect.poll(async () => (await app.filesOnServer()).length).toBe(2);
    const copy = (await app.filesOnServer()).find((path) => path !== BIG) ?? panic("no copy");
    expect((await app.onServer(BIG))?.text).toBe(app.text.replace('"咖啡"', '"咖啡店"'));
    expect(changed(app.text, (await app.onServer(copy))?.text)).toHaveLength(1);
    expect(canvasSnapshot()).toMatchObject({ unsaved: false, canUndo: false });
  });
});
