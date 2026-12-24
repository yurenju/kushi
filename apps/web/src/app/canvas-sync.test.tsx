// A canvas (白板) changed on two devices: both are kept, each a canvas that
// opens, and neither is ever merged into the other.
import { afterEach, describe, expect, test } from "vitest";
import { openForEditing, saveNote } from "@kushi/core/core/saving/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import type { Vault } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { canvasSnapshot } from "./canvas/snapshot.ts";
import { pane } from "./canvas-testing.ts";
import { showFileTreeIn, unmountApps } from "./testing.tsx";
import { openWithPhone } from "./two-devices-testing.ts";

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

    const outcome = await saveNote(app.vault, saved, board("一", "電腦"), NOW);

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
    const outcome = await saveNote(app.vault, saved, board("一", "電腦"), NOW);
    expect(outcome).toMatchObject({ _tag: "Ok", value: { _tag: "Saved" } });

    app.comeBack();

    await expectBothKept(app);
  });
});
