// What deleting an image from a note (刪除圖片) comes to where something is in
// its way: the file never goes before nothing can need it, and what is undone
// halfway is undone whole. What the person sees of it in a browser is in
// ../delete-image.test.tsx. Not in Node only because what it is made with (the
// open notes, the listing, the notices) is the app's.
import { describe, expect, test } from "vitest";
import { createAutosaveGroup } from "@kushi/core/core/saving/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { moveToTrash, restoreFromTrash, VaultAccessFailed } from "@kushi/core/core/vault/index.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { createKeptHistories, createNoteContent } from "@kushi/core/editor/core/index.ts";
import { err, gen, panic } from "@kushi/core/lib/result/index.ts";
import { createMemoryRecorder } from "@kushi/core/sync/diagnostics/memory-recorder.ts";
import type { Settled } from "../../adapters/remote-vault.ts";
import { createNotices } from "../notice/notices.ts";
import { createTaskStore } from "../tasks/task-store.ts";
import { createMoves } from "./moves.ts";
import { deleteImage, type DeletingIn } from "./deleting-image.ts";
import { createVaultListing } from "./vault-listing.ts";

const NOTE = notePath("旅行.md");
const PHOTO = notePath("河邊.jpg");
const TEXT = "一\n![[河邊.jpg]]\n二";

const OTHER = notePath("看.md");

const setUp = async (
  options: {
    readonly files?: Readonly<Record<string, string>>;
    /** How the server stands each time it is asked to settle; absent for a vault in a folder. */
    readonly settle?: () => Settled;
    /** Changes to the note cannot be written. */
    readonly unsaved?: boolean;
  } = {},
) => {
  const memory = createMemoryVault({
    name: "筆記庫",
    files: { [NOTE]: TEXT, [PHOTO]: "圖", ...options.files },
  });
  let online = true;
  let reading = async (): Promise<void> => undefined;
  const readNote: typeof memory.readNote = async (path) => {
    const read = await memory.readNote(path);
    await reading();
    return read;
  };
  const { settle } = options;
  const vault =
    settle === undefined
      ? { ...memory, readNote }
      : {
          ...memory,
          readNote,
          remote: {
            online: () => online,
            pending: () => 0,
            syncing: () => false,
            transferring: () => false,
            lastSynced: () => undefined,
            offlineAccess: () => undefined,
            settle: async () => settle(),
          },
        };
  const clock = createManualClock(new Date(2027, 0, 2));
  const notices = createNotices(clock);
  const listing = createVaultListing(vault);
  await listing.list();
  const content = createNoteContent(TEXT);
  let isOpen = true;
  /** Called just before the file goes to the trash, or comes out of it. */
  let before = async (_what: "trash" | "restore"): Promise<void> => undefined;
  let trashFails = false;
  let saving = async (): Promise<void> => undefined;
  const others = createNoteContent(options.files?.[OTHER] ?? "");
  const save = async () => {
    if (options.files?.[OTHER] !== undefined && others.text() !== memory.textOf(OTHER)) {
      memory.writeOutside(OTHER, others.text());
    }
    if (options.unsaved === true || !isOpen || content.text() === memory.textOf(NOTE)) return;
    memory.writeOutside(NOTE, content.text());
    await saving();
  };
  const histories = createKeptHistories();
  const parts: DeletingIn = {
    vault,
    autosaves: { flush: save },
    openNotes: {
      get: (path) => {
        const its = path === NOTE ? content : others;
        if (path === NOTE ? !isOpen : path !== OTHER || options.files?.[OTHER] === undefined) {
          return undefined;
        }
        return {
          text: its.text,
          composed: its.composed,
          pending: () => its.text() !== memory.textOf(path),
          removeImage: its.removeImage,
          putImageBack: its.putImageBack,
        };
      },
      canvasAt: () => undefined,
      unwrittenText: () => undefined,
      hasUnwritten: () => false,
    },
    histories,
    listing,
    tasks: createTaskStore({ vault, clock, autosaves: createAutosaveGroup(), notices }),
    trash: {
      putFileAt: (path) =>
        gen(async function* () {
          await before("trash");
          const inTrash = yield* trashFails
            ? err(new VaultAccessFailed("locked"))
            : await moveToTrash(vault, path);
          return {
            restore: () =>
              gen(async function* () {
                await before("restore");
                return yield* await restoreFromTrash(vault, inTrash, path);
              }),
          };
        }),
    },
    moves: createMoves(),
    notices,
    clock,
    recorder: createMemoryRecorder(),
  };
  const drawn = {
    selection: () => ({ anchor: { line: 0, column: 0 }, focus: { line: 0, column: 0 } }),
    typingLine: () => undefined,
    finishComposing: () => undefined,
    follow: () => undefined,
  };
  const view = content.show(drawn);
  return {
    memory,
    content,
    view,
    remove: (withFile = true) =>
      deleteImage(
        parts,
        {
          note: NOTE,
          asked: content.note(),
          place: { line: 1, index: 0 },
          name: PHOTO,
          file: PHOTO,
        },
        withFile,
      ),
    /** The other note, open as well, and its one image deleted. */
    other: {
      content: others,
      view: others.show(drawn),
      remove: () =>
        deleteImage(
          parts,
          {
            note: OTHER,
            asked: others.note(),
            place: { line: 0, index: 0 },
            name: PHOTO,
            file: PHOTO,
          },
          true,
        ),
    },
    onSaved: (wait: typeof saving) => {
      saving = wait;
    },
    /** What the one notice says, and its buttons. */
    said: () =>
      notices
        .list()
        .map(({ text, actions }) => [
          typeof text === "string" ? text : "",
          ...(actions ?? []).map(({ label }) => label),
        ]),
    press: (label: string) =>
      (
        notices
          .list()
          .flatMap(({ actions }) => actions ?? [])
          .find((action) => action.label === label) ?? panic(`no button ${label}`)
      ).run(),
    hasFile: () => memory.textOf(PHOTO) !== undefined,
    onBefore: (wait: typeof before) => {
      before = wait;
    },
    failTrash: () => {
      trashFails = true;
    },
    goOffline: () => {
      online = false;
    },
    comeBack: () => {
      online = true;
    },
    onRead: (wait: typeof reading) => {
      reading = wait;
    },
    reopen: () => {
      isOpen = true;
    },
    close: async () => {
      await save();
      histories.keep(NOTE, content.text(), content.history());
      isOpen = false;
    },
    save,
  };
};

const settled = (apart: readonly string[] = [], reached = true): Settled => ({
  reached,
  apart: new Set(apart.map(notePath)),
  linking: undefined,
});

const REMOVED = "已從這篇筆記拿掉「河邊.jpg」。";

describe("the file stays, and the notice says why", () => {
  test.each([
    ["the note cannot be saved", { unsaved: true }, "筆記還沒存進去，所以檔案留著。"],
    [
      "the server cannot be reached",
      { settle: () => settled([], false) },
      "離線時不知道別的地方有沒有用到它，所以檔案留著。",
    ],
    [
      "the note did not get to the server",
      { settle: () => settled([NOTE]) },
      "筆記還沒送到伺服器，所以檔案留著。",
    ],
    [
      "another note uses it by now",
      { files: { "看.md": "[[河邊.jpg]]" } },
      "可能還有地方用到它，所以檔案留著。",
    ],
    [
      "a canvas is damaged, and may use it",
      { files: { "板.canvas": "{" } },
      "可能還有地方用到它，所以檔案留著。",
    ],
  ])("%s", async (_, options, why) => {
    const app = await setUp(options);
    await app.remove();
    expect(app.content.text()).toBe("一\n二");
    expect(app.hasFile()).toBe(true);
    expect(app.said()).toEqual([[`${REMOVED}${why}`, "復原"]]);
    // There is only the text to undo, at once.
    expect(app.view.undo()).toBeDefined();
    expect(app.content.text()).toBe(TEXT);
    expect(app.said()).toEqual([]);
  });

  test("the trash does not take it", async () => {
    const app = await setUp();
    app.failTrash();
    await app.remove();
    expect(app.hasFile()).toBe(true);
    expect(app.said()).toEqual([[`${REMOVED}檔案沒辦法移到垃圾桶，還在原處。`, "復原"]]);
  });
});

test("the note is saved without the image before the file goes", async () => {
  const app = await setUp();
  const saved: (string | undefined)[] = [];
  app.onBefore(async () => void saved.push(app.memory.textOf(NOTE)));
  await app.remove();
  expect(saved).toEqual(["一\n二"]);
  expect(app.hasFile()).toBe(false);
});

test("undone as the file goes to the trash: it comes back, and then the image, once", async () => {
  const app = await setUp();
  const seen: unknown[] = [];
  app.onBefore(async (what) => {
    if (what === "trash") seen.push(app.view.undo(), app.view.undo());
    else seen.push(app.content.text());
  });
  await app.remove();
  expect(seen).toEqual([undefined, undefined, "一\n二"]);
  expect(app.content.text()).toBe(TEXT);
  expect(app.hasFile()).toBe(true);
  expect(app.said()).toEqual([["已還原「河邊.jpg」。"]]);
  expect(app.view.undo()).toBeUndefined();
  expect(app.content.text()).toBe(TEXT);
});

test("not restored offline, it is once tried again, in its place among what is undone", async () => {
  const app = await setUp({ settle: () => settled() });
  await app.remove();
  expect(app.said()).toEqual([["已刪除「河邊.jpg」。", "復原"]]);
  app.goOffline();
  app.press("復原");
  const why = "「河邊.jpg」沒有還原。離線時無法還原。";
  await expect.poll(app.said).toEqual([[why, "再試一次", "關閉"]]);
  expect(app.content.text()).toBe("一\n二");
  expect(app.hasFile()).toBe(false);
  app.comeBack();
  app.press("再試一次");
  await expect.poll(app.said).toEqual([["已還原「河邊.jpg」。"]]);
  expect(app.content.text()).toBe(TEXT);
  expect(app.hasFile()).toBe(true);
  expect(app.view.redo()).toBeDefined();
});

describe("the note closed meanwhile", () => {
  test("its file gets the image back, and its history goes on", async () => {
    const app = await setUp();
    await app.remove();
    await app.close();
    app.press("復原");
    await expect.poll(app.said).toEqual([["已還原「河邊.jpg」。"]]);
    expect(app.memory.textOf(NOTE)).toBe(TEXT);
    expect(app.hasFile()).toBe(true);
  });

  test("opened again as its file is read: the image is back where it is drawn", async () => {
    const app = await setUp();
    await app.remove();
    await app.close();
    app.onRead(async () => app.reopen());
    app.press("復原");
    await expect.poll(app.said).toEqual([["已還原「河邊.jpg」。"]]);
    expect(app.content.text()).toBe(TEXT);
    expect(app.memory.textOf(NOTE)).toBe(TEXT);
  });

  test("gone by then: the file is back, and the notice says what is not", async () => {
    const app = await setUp();
    await app.remove();
    await app.close();
    app.memory.deleteOutside(NOTE);
    app.press("復原");
    await expect.poll(app.said).toEqual([["「河邊.jpg」沒辦法放回筆記。檔案在原處。", "關閉"]]);
    expect(app.hasFile()).toBe(true);
  });
});

test("one whose file was to stay leaves it, redone as well", async () => {
  const app = await setUp();
  await app.remove(false);
  expect(app.said()).toEqual([[REMOVED, "復原"]]);
  app.view.undo();
  app.view.redo();
  await expect.poll(app.said).toEqual([[REMOVED, "復原"]]);
  expect(app.hasFile()).toBe(true);
  expect(app.content.text()).toBe("一\n二");
});

test("made again while what was undone is being saved, it is deleted again", async () => {
  const app = await setUp();
  await app.remove();
  const redone: unknown[] = [];
  app.onSaved(async () => {
    app.onSaved(async () => undefined);
    redone.push(app.view.redo());
  });
  expect(app.view.undo()).toBeUndefined();
  await expect.poll(() => redone).toHaveLength(1);
  await expect.poll(app.hasFile).toBe(false);
  expect(app.content.text()).toBe("一\n二");
  await expect.poll(app.said).toEqual([["已刪除「河邊.jpg」。", "復原"]]);
});

describe("an image that two notes have, deleted from both", () => {
  const both = async () => {
    const app = await setUp({ files: { [OTHER]: "![[河邊.jpg]]" } });
    await app.remove();
    expect(app.hasFile()).toBe(true);
    await app.other.remove();
    expect(app.hasFile()).toBe(false);
    return app;
  };

  test("back in the first, its file is there again", async () => {
    const app = await both();
    expect(app.view.undo()).toBeUndefined();
    await expect.poll(app.content.text).toBe(TEXT);
    expect(app.hasFile()).toBe(true);
    // There is only the text to undo in the other.
    expect(app.other.view.undo()).toBeDefined();
    expect(app.other.content.text()).toBe("![[河邊.jpg]]");
    expect(app.hasFile()).toBe(true);
  });

  test("back in the first as the file goes, it waits for the file to be back", async () => {
    const app = await setUp({ files: { [OTHER]: "![[河邊.jpg]]" } });
    await app.remove();
    const undone: unknown[] = [];
    app.onBefore(async (what) => {
      if (what === "trash") undone.push(app.view.undo());
      undone.push(app.content.text());
    });
    await app.other.remove();
    await expect.poll(app.content.text).toBe(TEXT);
    expect(undone).toEqual([undefined, "一\n二", "一\n二"]);
    expect(app.hasFile()).toBe(true);
    expect(app.other.content.text()).toBe("");
  });

  test("back in the second, and then in the first, at once", async () => {
    const app = await both();
    app.other.view.undo();
    await expect.poll(app.other.content.text).toBe("![[河邊.jpg]]");
    expect(app.hasFile()).toBe(true);
    expect(app.view.undo()).toBeDefined();
    expect(app.content.text()).toBe(TEXT);
  });
});

test("a version that has the image came meanwhile: undone, it has it once", async () => {
  const app = await setUp();
  await app.remove();
  app.content.replaceAll(TEXT);
  app.press("復原");
  await expect.poll(app.hasFile).toBe(true);
  await expect.poll(app.said).toEqual([["已還原「河邊.jpg」。"]]);
  expect(app.content.text()).toBe(TEXT);
});
