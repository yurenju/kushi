// Converting an image already in the vault to WebP (轉成 WebP…), from the
// file tree and from a note: the menu, the dialog, what becomes of the files
// and the links, and that no link is left without its image, nor the original
// lost, where a step of it fails. With a folder on the computer it is in
// local-copy.test.tsx.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { VaultAccessFailed } from "@kushi/core/core/vault/index.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import type { WebpConverter } from "../adapters/webp-converter.ts";
import { fakeWebpConverter, isWebp, photo, picture } from "../adapters/webp-testing.ts";
import { drawnIn, dropWithShift, GREEN, noticesShown, RED } from "./note-images-testing.ts";
import { storedTask, tasksFileText } from "./tasks/testing.ts";
import {
  comeBack,
  renderApp,
  showFileTreeIn,
  showOnComputer,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";
import { filesOf, moveTheMouse } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";

beforeEach(() => showFileTreeIn("筆記庫", "日記本"));

afterEach(async () => {
  unmountApps();
  localStorage.clear();
  await showOnComputer();
});

type Files = NonNullable<Parameters<typeof createMemoryVault>[0]["files"]>;

const NOTE = "旅行.md";
const PHOTO = "海邊.jpg";
const JPEG = photo(640, 480);
const DONE = "已轉成「海邊.webp」。原本的圖片在垃圾桶。復原";
const UNDONE = "已還原「海邊.jpg」。WebP 在垃圾桶。";

const board = (file: string) =>
  JSON.stringify({
    nodes: [{ id: "a", type: "file", file, x: 0, y: 0, width: 200, height: 120 }],
    edges: [],
  });

const vaultOf = (files: Files = {}) =>
  createMemoryVault({
    name: "筆記庫",
    files: { [NOTE]: "一\n![[海邊.jpg|300]]\n", [PHOTO]: JPEG, ...files },
  });

const open = async (vault: MemoryVault, path = "/", webpConverter?: WebpConverter) => {
  const clock = createManualClock(new Date(2026, 11, 31, 9));
  await renderApp(path, fakeVaultSource({ start: { _tag: "Ready", vault } }), {
    clock,
    ...(webpConverter === undefined ? {} : { webpConverter }),
  });
  return clock;
};

const row = (name: string) => page.getByRole("treeitem", { name, exact: true });
const unwrapped = <T,>(
  result:
    | { readonly _tag: "Ok"; readonly value: T }
    | { readonly _tag: "Err"; readonly error: unknown },
): T => (result._tag === "Ok" ? result.value : panic("expected Ok", result.error));
const item = () => page.getByRole("menuitem", { name: /^轉成 WebP…/u });
const dialog = () => page.getByRole("dialog");
const dialogText = () => dialog().query()?.textContent ?? "";
const convertButton = () => dialog().getByRole("button", { name: "轉成 WebP", exact: true });
const openTreeMenu = (name: string) =>
  // Forced: a file that is not a note is aria-disabled, which Playwright takes for not clickable.
  userEvent.click(row(name), { button: "right", force: true });
const askFromTree = async (name = PHOTO) => {
  await openTreeMenu(name);
  await userEvent.click(item());
  await expect.element(dialog()).toBeVisible();
};
const convertFromTree = async (name = PHOTO) => {
  await askFromTree(name);
  await expect.element(convertButton()).toBeEnabled();
  await userEvent.click(convertButton());
};
const undoButton = () => page.getByRole("button", { name: "復原", exact: true });
const undoKeys = "{ControlOrMeta>}z{/ControlOrMeta}";
const redoKeys = "{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}";
const convertFromNote = async () => {
  await expect.poll(() => drawnIn()).toHaveLength(1);
  await userEvent.click(figure(), { button: "right" });
  await userEvent.click(item());
  await expect.element(convertButton()).toBeEnabled();
  await userEvent.click(convertButton());
};
const figure = () => document.querySelector(".kushi-figure img") ?? panic("no image");
/** Asks for the menu of what is at `element`; whether the browser's own comes. */
const rightClick = (element: Element) =>
  element.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: 300,
      clientY: 200,
    }),
  );
const bytesOf = async (vault: MemoryVault, path: string) => {
  const read = await vault.readBytes(notePath(path));
  return read._tag === "Ok" ? read.value : undefined;
};
/** The images and what is in the trash: the files there are but the notes. */
const imagesIn = async (vault: MemoryVault) =>
  (await filesOf(vault)).filter((path) => !path.endsWith(".md")).toSorted();
const trashed = (vault: MemoryVault) => bytesOf(vault, `.trash/${PHOTO}`);

describe("from the file tree", () => {
  test("the dialog tells what becomes of it, and confirmed, all that uses it links to the WebP", async () => {
    const vault = vaultOf({
      "看.md": "見 [照片](海邊.jpg) 和 [[海邊.jpg|這張]]\n",
      "板.canvas": board(PHOTO),
      [taskStorePath]: tasksFileText([storedTask("整理", { description: "用 ![[海邊.jpg]]" })]),
    });
    await open(vault);
    await askFromTree();
    await expect.element(convertButton()).toBeEnabled();
    expect(dialogText()).toContain("把「海邊.jpg」轉成 WebP？");
    expect(dialogText()).toMatch(/現在640 × 480[\d.]+ K?B轉換後640 × 480[\d.]+ K?B/);
    expect(dialogText()).toContain(
      "用到它的地方（2 篇筆記、1 個 Canvas、1 個任務）會改成連到「海邊.webp」。原本的圖片移到垃圾桶。",
    );
    await userEvent.click(convertButton());
    await expect.poll(noticesShown).toEqual([DONE]);
    expect(vault.textOf(NOTE)).toBe("一\n![[海邊.webp|300]]\n");
    expect(vault.textOf("看.md")).toBe("見 [照片](海邊.webp) 和 [[海邊.webp|這張]]\n");
    expect(vault.textOf("板.canvas")).toBe(board("海邊.webp"));
    expect(vault.textOf(taskStorePath)).toContain("用 ![[海邊.webp]]");
    expect(vault.textOf(taskStorePath)).not.toContain('"description": "用 ![[海邊.jpg]]"');
    expect(await imagesIn(vault)).toEqual(["板.canvas", "海邊.webp"]);
    expect(isWebp(await bytesOf(vault, "海邊.webp"))).toBe(true);
    expect(await trashed(vault)).toEqual(JPEG);
    await expect.element(row("海邊.webp")).toHaveFocus();
    await expect.element(row(PHOTO)).not.toBeInTheDocument();
  });

  test("a WebP of that name is there already: the new one has a number, and each link its own image", async () => {
    const vault = vaultOf({
      "圖/海邊.jpg": JPEG,
      "圖/海邊.webp": GREEN,
      "看.md": "![[海邊.webp]]",
    });
    vault.deleteOutside(PHOTO);
    vault.writeOutside(NOTE, "![[海邊.jpg]] ![[海邊.webp]]");
    await open(vault);
    await userEvent.click(row("圖"));
    await convertFromTree();
    await expect.poll(noticesShown).toEqual(["已轉成「海邊 2.webp」。原本的圖片在垃圾桶。復原"]);
    expect(vault.textOf(NOTE)).toBe("![[海邊 2.webp]] ![[海邊.webp]]");
    expect(vault.textOf("看.md")).toBe("![[海邊.webp]]");
    expect(await bytesOf(vault, "圖/海邊.webp")).toEqual(GREEN);
  });

  test("a link by name alone to a WebP elsewhere is not taken over by the new one", async () => {
    const vault = vaultOf({ "圖/深/海邊.webp": GREEN, "看.md": "![[海邊.webp]]" });
    await open(vault);
    await convertFromTree();
    await expect.poll(noticesShown).toEqual([DONE]);
    expect(vault.textOf("看.md")).toBe("![[圖/深/海邊.webp]]");
  });

  test("cancelled, nothing changes", async () => {
    const vault = vaultOf();
    await open(vault);
    await askFromTree();
    await expect.element(convertButton()).toBeEnabled();
    await userEvent.click(dialog().getByRole("button", { name: "取消" }));
    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(row(PHOTO)).toHaveFocus();
    expect(await imagesIn(vault)).toEqual([PHOTO]);
    expect(vault.textOf(NOTE)).toBe("一\n![[海邊.jpg|300]]\n");
    expect(noticesShown()).toEqual([]);
  });

  test("only images of the kinds that can be converted have the item, between moving and deleting", async () => {
    await open(vaultOf({ "動.gif": GREEN, "圖.svg": "<svg/>", "小.webp": GREEN }));
    const items = () =>
      Array.from(
        document.querySelectorAll('.entry-menu:popover-open [role="menuitem"]'),
        ({ firstChild }) => firstChild?.textContent?.trim(),
      );
    await openTreeMenu(PHOTO);
    await expect.element(item()).toBeVisible();
    expect(items()).toEqual(["改名", "搬移到…", "轉成 WebP…", "刪除"]);
    for (const name of ["動.gif", "圖.svg", "小.webp", "旅行"]) {
      await userEvent.keyboard("{Escape}");
      await openTreeMenu(name);
      await expect.element(page.getByRole("menuitem", { name: /^刪除/u })).toBeVisible();
      expect(items()).toEqual(["改名", "搬移到…", "刪除"]);
    }
  });

  test("a browser that cannot write WebP does not offer it", async () => {
    const converter = { ...fakeWebpConverter(() => undefined), isAvailable: () => false };
    await open(vaultOf(), "/", converter);
    await openTreeMenu(PHOTO);
    await expect.element(page.getByRole("menuitem", { name: /^刪除/u })).toBeVisible();
    await expect.element(item()).not.toBeInTheDocument();
  });
});

describe("what cannot be converted says why, the button off", () => {
  test("no smaller as a WebP", async () => {
    const converter = fakeWebpConverter((image) => new Blob([image, "x"], { type: "image/webp" }));
    await open(vaultOf(), "/", converter);
    await askFromTree();
    await expect.poll(dialogText).toContain("轉成 WebP 不會比較小，不需要轉換。");
    await expect.element(convertButton()).toBeDisabled();
  });

  test("not an image the browser can read", async () => {
    await open(vaultOf({ [PHOTO]: "不是圖片" }));
    await askFromTree();
    await expect.poll(dialogText).toContain("這張圖片轉不出來。");
    await expect.element(convertButton()).toBeDisabled();
  });
});

describe("the image changed while the dialog is open", () => {
  test.each([
    [
      "changed",
      "對話框開著的時候，它在別的地方被改過。",
      (vault: MemoryVault) => vault.writeOutside(PHOTO, GREEN),
    ],
    ["deleted", "它已經不在原來的位置。", (vault: MemoryVault) => vault.deleteOutside(PHOTO)],
  ])("%s: it is not converted, and a notice says so", async (_, why, change) => {
    const vault = vaultOf();
    await open(vault);
    await askFromTree();
    await expect.element(convertButton()).toBeEnabled();
    change(vault);
    await userEvent.click(convertButton());
    await expect.poll(() => noticesShown().join("")).toContain(`「海邊.jpg」沒有轉換。${why}`);
    expect(await filesOf(vault)).not.toContain("海邊.webp");
    expect(vault.textOf(NOTE)).toBe("一\n![[海邊.jpg|300]]\n");
  });
});

describe("from a note", () => {
  test("the image shown is the new one at once, and what is not saved yet stays", async () => {
    const vault = vaultOf();
    const clock = await open(vault, `/n/${NOTE}`);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await userEvent.click(page.getByText("一", { exact: true }));
    await userEvent.keyboard("{End}剛打的");
    await userEvent.click(figure(), { button: "right" });
    await userEvent.click(item());
    await expect.element(convertButton()).toBeEnabled();
    await userEvent.click(convertButton());
    await expect.poll(noticesShown).toEqual([DONE]);
    await expect.poll(() => vault.textOf(NOTE)).toBe("一剛打的\n![[海邊.webp|300]]\n");
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await userEvent.keyboard("接著");
    clock.advance(3000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("一剛打的接著\n![[海邊.webp|300]]\n");
  });

  test("the name of an image still being stored is not taken", async () => {
    const vault = vaultOf({ [NOTE]: "\n![[海邊.jpg]]\n", "assets/海邊.jpg": JPEG });
    vault.deleteOutside(PHOTO);
    const dropped = Promise.withResolvers<Blob>();
    let asked = 0;
    const converter = fakeWebpConverter(() =>
      (asked += 1) === 1 ? dropped.promise : new Blob([RED]),
    );
    const clock = await open(vault, `/n/${NOTE}`, converter);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    const line = document.querySelector(".kushi-line") ?? panic("no line");
    const { left, top } = line.getBoundingClientRect();
    const other = new File([photo(640, 480, 3)], "海邊.jpg", { type: "image/jpeg" });
    dropWithShift({ x: left + 5, y: top + 5 }, other);
    await expect.poll(() => drawnIn()).toHaveLength(2);
    const [, old] = document.querySelectorAll(".kushi-figure img");
    rightClick(old ?? panic("no second image"));
    await userEvent.click(item());
    await userEvent.click(convertButton());
    await expect.poll(() => noticesShown().join("")).toContain("已轉成「海邊 2.webp」");
    dropped.resolve(new Blob([GREEN], { type: "image/webp" }));
    await expect.poll(() => bytesOf(vault, "assets/海邊.webp")).toEqual(GREEN);
    clock.advance(3000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("![[海邊.webp]]\n![[海邊 2.webp]]\n");
  });

  test("the vault's maximum size is what it becomes", async () => {
    const settings = { version: 1, changedAt: "2026-12-20T09:00:00.000Z" };
    const vault = vaultOf({
      ".kushi/settings.json": JSON.stringify({ ...settings, images: { maxEdge: 320 } }),
    });
    await open(vault, `/n/${NOTE}`);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    expect(rightClick(figure())).toBe(false);
    await userEvent.click(item());
    await expect.poll(dialogText).toContain("轉換後320 × 240");
    await userEvent.click(convertButton());
    await expect.poll(noticesShown).toEqual([DONE]);
    const { size } = await picture((await bytesOf(vault, "海邊.webp")) ?? panic("no WebP"));
    expect(size).toEqual({ width: 320, height: 240 });
  });

  test("the browser's own menu comes on a GIF, one not found and the text", async () => {
    const vault = vaultOf({ [NOTE]: "字\n![[動.gif]]\n![[沒有.jpg]]\n", "動.gif": GREEN });
    await open(vault, `/n/${NOTE}`);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await expect.poll(() => document.querySelector(".kushi-figure-failed")).not.toBeNull();
    const at = [
      figure(),
      document.querySelector(".kushi-figure-failed") ?? panic("nothing failed"),
      document.querySelector(".kushi-line") ?? panic("no line"),
    ];
    expect(at.map(rightClick)).toEqual([true, true, true]);
  });

  test("and on a phone, on any image", async () => {
    await showOnPhone();
    await open(vaultOf(), `/n/${NOTE}`);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    expect(rightClick(figure())).toBe(true);
  });
});

describe("a step that fails leaves every link with its image, and the original", () => {
  test("the new file not stored: nothing changes", async () => {
    const vault = vaultOf();
    await open({ ...vault, createFile: async () => err(new VaultAccessFailed("full")) });
    await convertFromTree();
    await expect
      .poll(() => noticesShown().join(""))
      .toContain("「海邊.jpg」沒有轉換。新檔案沒有存進去。");
    expect(await imagesIn(vault)).toEqual([PHOTO]);
    expect(vault.textOf(NOTE)).toBe("一\n![[海邊.jpg|300]]\n");
  });

  test("a note that cannot be written is listed, and the original stays for it", async () => {
    const vault = vaultOf({ "看.md": "![[海邊.jpg]]\n" });
    await open({
      ...vault,
      writeNote: async (path, ...more) =>
        path === "看.md"
          ? err(new VaultAccessFailed("cannot write"))
          : vault.writeNote(path, ...more),
    });
    await convertFromTree();
    await expect
      .poll(() => noticesShown().join(""))
      .toContain(
        "已轉成「海邊.webp」。原本的圖片可能還有地方用到，所以留在原處。更新了 1 篇筆記的連結，這 1 篇筆記的連結沒有更新：看",
      );
    expect(vault.textOf("看.md")).toBe("![[海邊.jpg]]\n");
    expect(vault.textOf(NOTE)).toBe("一\n![[海邊.webp|300]]\n");
    expect(await imagesIn(vault)).toEqual([PHOTO, "海邊.webp"].toSorted());
  });

  test("the open note cannot be saved: the original stays", async () => {
    const vault = vaultOf();
    await open(
      { ...vault, writeNote: async () => err(new VaultAccessFailed("cannot write")) },
      `/n/${NOTE}`,
    );
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await userEvent.click(figure(), { button: "right" });
    await userEvent.click(item());
    await expect.element(convertButton()).toBeEnabled();
    await userEvent.click(convertButton());
    await expect.poll(() => noticesShown().join("")).toContain("所以留在原處");
    expect(vault.textOf(NOTE)).toBe("一\n![[海邊.jpg|300]]\n");
    expect(await bytesOf(vault, PHOTO)).toEqual(JPEG);
  });

  test("the tasks file cannot be changed: the original stays", async () => {
    const vault = vaultOf({ [taskStorePath]: '壞掉的 "![[海邊.jpg]]"' });
    await open(vault);
    await convertFromTree();
    await expect
      .poll(() => noticesShown().join(""))
      .toContain("任務檔案不能修改，任務說明裡的連結沒有更新。");
    expect(await bytesOf(vault, PHOTO)).toEqual(JPEG);
  });

  test("a link that no way of writing can hold the new path of: the original stays for it", async () => {
    const vault = vaultOf({
      [NOTE]: "![[海邊.jpg]]\n",
      "旅行 [2026]/海邊.jpg": JPEG,
      "海邊.webp": GREEN,
    });
    vault.deleteOutside(PHOTO);
    await open(vault);
    await userEvent.click(row("旅行 [2026]"));
    await convertFromTree();
    await expect.poll(() => noticesShown().join("")).toContain("所以留在原處");
    expect(vault.textOf(NOTE)).toBe("![[海邊.jpg]]\n");
    expect(await bytesOf(vault, "旅行 [2026]/海邊.jpg")).toEqual(JPEG);
  });

  test("a note that is not UTF-8 and may name it: the original stays for it", async () => {
    const vault = vaultOf();
    const big5 = new Uint8Array([0xae, 0xfc, ...new TextEncoder().encode(" ![[a.JPG]]")]);
    await vault.createFile(notePath("舊的.md"), big5);
    await open(vault);
    await convertFromTree();
    await expect.poll(() => noticesShown().join("")).toContain("所以留在原處");
    expect(noticesShown().join("")).toContain("舊的");
    expect(await bytesOf(vault, PHOTO)).toEqual(JPEG);
  });

  test("the original not to be moved to the trash: it stays, and the notice says so", async () => {
    const vault = vaultOf();
    await open({ ...vault, moveFile: async () => err(new VaultAccessFailed("cannot move")) });
    await convertFromTree();
    await expect
      .poll(() => noticesShown().join(""))
      .toContain("已轉成「海邊.webp」。原本的圖片沒辦法移到垃圾桶，還在原處。");
    expect(vault.textOf(NOTE)).toBe("一\n![[海邊.webp|300]]\n");
    expect(await bytesOf(vault, PHOTO)).toEqual(JPEG);
  });

  test("the original changed while the links are rewritten: it stays as it is now", async () => {
    const vault = vaultOf();
    await open({
      ...vault,
      writeNote: async (...args) => {
        vault.writeOutside(PHOTO, GREEN);
        return vault.writeNote(...args);
      },
    });
    await convertFromTree();
    await expect
      .poll(() => noticesShown().join(""))
      .toContain("已轉成「海邊.webp」。原本的圖片剛剛又被改過，所以留在原處。");
    expect(await bytesOf(vault, PHOTO)).toEqual(GREEN);
  });
});

describe("undone (復原)", () => {
  const TEXT = "一\n![[海邊.jpg|300]]\n";
  /** Converted from the open note, after 甲 was typed at the end of its first line. */
  const typeAndConvert = async (vault: MemoryVault, files?: Partial<MemoryVault>) => {
    const clock = await open({ ...vault, ...files }, `/n/${NOTE}`);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await userEvent.click(page.getByText("一", { exact: true }));
    await userEvent.keyboard("{End}甲");
    await convertFromNote();
    await expect.poll(noticesShown).toEqual([DONE]);
    await expect.poll(() => vault.textOf(NOTE)).toBe("一甲\n![[海邊.webp|300]]\n");
    const saved = async (text: string) => {
      await expect
        .poll(() => {
          clock.advance(1000);
          return vault.textOf(NOTE);
        })
        .toBe(text);
    };
    return { clock, saved };
  };

  test("with Ctrl+Z in the note, in its turn among what was typed, and made again the same way", async () => {
    const vault = vaultOf({
      "看.md": "見 [照片](海邊.jpg)\n",
      "板.canvas": board(PHOTO),
      [taskStorePath]: tasksFileText([storedTask("整理", { description: "用 ![[海邊.jpg]]" })]),
    });
    const { saved } = await typeAndConvert(vault);
    const webp = await bytesOf(vault, "海邊.webp");
    // Links made to the WebP since go back with the others.
    vault.writeOutside("後來.md", "![[海邊.webp]]");
    comeBack();
    await userEvent.keyboard("乙");
    await saved("一甲乙\n![[海邊.webp|300]]\n");

    await userEvent.keyboard(undoKeys);
    await saved("一甲\n![[海邊.webp|300]]\n");
    await moveTheMouse();
    expect(noticesShown()).toEqual([DONE]);

    await userEvent.keyboard(undoKeys);
    await expect.poll(noticesShown).toEqual([UNDONE]);
    await saved("一甲\n![[海邊.jpg|300]]\n");
    await expect.poll(() => drawnIn()).toHaveLength(1);
    expect(vault.textOf("看.md")).toBe("見 [照片](海邊.jpg)\n");
    expect(vault.textOf("後來.md")).toBe("![[海邊.jpg]]");
    expect(vault.textOf("板.canvas")).toBe(board(PHOTO));
    expect(vault.textOf(taskStorePath)).toContain('"用 ![[海邊.jpg]]"');
    expect(await bytesOf(vault, PHOTO)).toEqual(JPEG);
    expect(await trashed(vault)).toBeUndefined();
    expect(await imagesIn(vault)).toEqual([PHOTO, "板.canvas"].toSorted());
    expect(await bytesOf(vault, ".trash/海邊.webp")).toEqual(webp);

    await userEvent.keyboard(redoKeys);
    await expect.poll(noticesShown).toEqual([DONE]);
    await saved("一甲\n![[海邊.webp|300]]\n");
    expect(vault.textOf("看.md")).toBe("見 [照片](海邊.webp)\n");
    expect(await bytesOf(vault, "海邊.webp")).toEqual(webp);
    expect(await trashed(vault)).toEqual(JPEG);
    expect(await bytesOf(vault, PHOTO)).toBeUndefined();

    await userEvent.keyboard(undoKeys);
    await expect.poll(noticesShown).toEqual([UNDONE]);
    await userEvent.keyboard(undoKeys);
    await saved(TEXT);
  });

  test("with the notice, once: undoing in the note then goes on to what was typed before", async () => {
    const vault = vaultOf();
    const { saved } = await typeAndConvert(vault);
    await userEvent.click(undoButton());
    await expect.poll(noticesShown).toEqual([UNDONE]);
    await saved("一甲\n![[海邊.jpg|300]]\n");
    await userEvent.click(page.getByText("一甲", { exact: true }));
    await userEvent.keyboard(undoKeys);
    await saved(TEXT);
    expect(noticesShown()).toEqual([UNDONE]);
    expect(await imagesIn(vault)).toEqual([PHOTO]);
  });

  test("converted from the file tree, no note open has a step of it: only the notice undoes it", async () => {
    const vault = vaultOf();
    const clock = await open(vault, `/n/${NOTE}`);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await userEvent.click(page.getByText("一", { exact: true }));
    await userEvent.keyboard("{End}甲");
    await convertFromTree();
    await expect.poll(noticesShown).toEqual([DONE]);
    await userEvent.click(page.getByText("一甲", { exact: true }));
    await userEvent.keyboard(`${undoKeys}${undoKeys}`);
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("一\n![[海邊.webp|300]]\n");
    expect(noticesShown()).toEqual([DONE]);
    await userEvent.click(undoButton());
    await expect.poll(noticesShown).toEqual([UNDONE]);
    await expect.poll(() => vault.textOf(NOTE)).toBe(TEXT);
    expect(await imagesIn(vault)).toEqual([PHOTO]);
  });

  test("the WebP moved in Kushi since: it goes from where it is, and the original comes back where it was", async () => {
    const vault = vaultOf({ "圖/a.md": "" });
    const { saved } = await typeAndConvert(vault);
    await openTreeMenu("海邊.webp");
    await userEvent.click(page.getByRole("menuitem", { name: /改名/u }));
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}夏天.webp{Enter}");
    await saved("一甲\n![[夏天.webp|300]]\n");
    await userEvent.click(page.getByText("一甲", { exact: true }));
    await userEvent.keyboard(undoKeys);
    await expect.poll(() => noticesShown().at(-1)).toBe(UNDONE);
    await saved("一甲\n![[海邊.jpg|300]]\n");
    expect(await imagesIn(vault)).toEqual([PHOTO]);
  });

  test("another image has its path by now: that one and its links stay as they are", async () => {
    const vault = vaultOf({ "海邊.png": GREEN, "看.md": "![[海邊.png]]" });
    const { saved } = await typeAndConvert(vault);
    await openTreeMenu("海邊.webp");
    await userEvent.click(page.getByRole("menuitem", { name: /改名/u }));
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}夏天.webp{Enter}");
    await saved("一甲\n![[夏天.webp|300]]\n");
    await convertFromTree("海邊.png");
    await expect.poll(() => vault.textOf("看.md")).toBe("![[海邊.webp]]");
    await expect.poll(noticesShown).toContain(DONE);
    await userEvent.click(page.getByText("一甲", { exact: true }));
    await userEvent.keyboard(undoKeys);
    await expect.poll(noticesShown).toContain(UNDONE);
    await saved("一甲\n![[海邊.jpg|300]]\n");
    expect(vault.textOf("看.md")).toBe("![[海邊.webp]]");
    expect(await imagesIn(vault)).toEqual([PHOTO, "海邊.webp"].toSorted());
  });

  test("the note left while it is converted: come back to, undoing in it undoes the conversion", async () => {
    const vault = vaultOf({ "別的.md": "別的內容" });
    const held = Promise.withResolvers<void>();
    const clock = await open(
      {
        ...vault,
        createFile: async (...args) => {
          await held.promise;
          return vault.createFile(...args);
        },
      },
      `/n/${NOTE}`,
    );
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await userEvent.click(page.getByText("一", { exact: true }));
    await userEvent.keyboard("{End}甲");
    clock.advance(1000);
    await convertFromNote();
    await userEvent.click(row("別的"));
    await expect.element(page.getByText("別的內容")).toBeVisible();
    held.resolve();
    await expect.poll(noticesShown).toEqual([DONE]);
    await userEvent.click(row("旅行"));
    await userEvent.click(page.getByText("一甲", { exact: true }));
    await userEvent.keyboard(undoKeys);
    await expect.poll(noticesShown).toEqual([UNDONE]);
    await expect.poll(() => vault.textOf(NOTE)).toBe("一甲\n![[海邊.jpg|300]]\n");
  });

  test("what is typed while it is undone stays", async () => {
    const vault = vaultOf();
    const held = Promise.withResolvers<void>();
    let holding = false;
    const { saved } = await typeAndConvert(vault, {
      moveFile: async (...args) => {
        if (holding) await held.promise;
        return vault.moveFile(...args);
      },
    });
    holding = true;
    await userEvent.keyboard(undoKeys);
    await expect.poll(noticesShown).toEqual(["正在還原「海邊.jpg」…"]);
    await userEvent.keyboard("丙");
    held.resolve();
    await moveTheMouse();
    await expect.poll(noticesShown).toEqual([UNDONE]);
    await saved("一甲丙\n![[海邊.jpg|300]]\n");
  });

  test.each<[string, string, (vault: MemoryVault) => void]>([
    [
      "the original is not in the trash any more",
      "它已經不在垃圾桶。關閉",
      (vault) => vault.deleteOutside(`.trash/${PHOTO}`),
    ],
    [
      "something else is at its place",
      "原來的位置有別的東西。再試一次關閉",
      (vault) => vault.writeOutside(PHOTO, GREEN),
    ],
    [
      "the WebP is another one by now",
      "WebP 後來又被改過。關閉",
      (vault) => vault.writeOutside("海邊.webp", GREEN),
    ],
    [
      "the WebP is gone",
      "WebP 已經不在原來的位置。關閉",
      (vault) => vault.deleteOutside("海邊.webp"),
    ],
  ])("%s: nothing changes, it says so, and undoing goes on to before", async (_, why, change) => {
    const vault = vaultOf();
    const { saved } = await typeAndConvert(vault);
    change(vault);
    const before = await imagesIn(vault);
    await userEvent.keyboard(undoKeys);
    await expect.poll(noticesShown).toEqual([`「海邊.jpg」沒有還原。${why}`]);
    expect(vault.textOf(NOTE)).toBe("一甲\n![[海邊.webp|300]]\n");
    expect(await imagesIn(vault)).toEqual(before);
    await userEvent.keyboard(undoKeys);
    await saved("一\n![[海邊.webp|300]]\n");
    expect(noticesShown()).toHaveLength(1);
  });

  test("not undone with the notice either: undoing in the note goes on to before", async () => {
    const vault = vaultOf();
    const { saved } = await typeAndConvert(vault);
    vault.writeOutside(PHOTO, GREEN);
    await userEvent.click(undoButton());
    await expect.poll(() => noticesShown().join("")).toContain("沒有還原");
    await userEvent.click(page.getByText("一甲", { exact: true }));
    await userEvent.keyboard(undoKeys);
    await saved("一\n![[海邊.webp|300]]\n");
  });

  test("tried again once what stood in its place is gone", async () => {
    const vault = vaultOf();
    const { saved } = await typeAndConvert(vault);
    vault.writeOutside(PHOTO, GREEN);
    await userEvent.keyboard(undoKeys);
    await expect.poll(() => noticesShown().join("")).toContain("再試一次");
    vault.deleteOutside(PHOTO);
    await userEvent.click(page.getByRole("button", { name: "再試一次" }));
    await expect.poll(noticesShown).toEqual([UNDONE]);
    await saved("一甲\n![[海邊.jpg|300]]\n");
    expect(await bytesOf(vault, PHOTO)).toEqual(JPEG);
  });

  test("a note that cannot be written: both images are there, and the notice lists it", async () => {
    const vault = vaultOf({ "看.md": "![[海邊.jpg]]\n" });
    let fails = false;
    await typeAndConvert(vault, {
      writeNote: async (path, ...more) =>
        fails && path === "看.md"
          ? err(new VaultAccessFailed("cannot write"))
          : vault.writeNote(path, ...more),
    });
    fails = true;
    await userEvent.keyboard(undoKeys);
    await expect
      .poll(() => noticesShown().join(""))
      .toContain("已還原「海邊.jpg」。WebP 可能還有地方用到，所以留在原處。");
    expect(vault.textOf("看.md")).toBe("![[海邊.webp]]\n");
    expect(vault.textOf(NOTE)).toBe("一甲\n![[海邊.jpg|300]]\n");
    expect(await imagesIn(vault)).toEqual([PHOTO, "海邊.webp"].toSorted());
    // The WebP still there is what it is made again with.
    fails = false;
    await userEvent.keyboard(redoKeys);
    await expect.poll(noticesShown).toEqual([DONE]);
    expect(await imagesIn(vault)).toEqual(["海邊.webp"]);
  });

  test("the original had stayed, as a note could not be written: undone all the same, all link to it", async () => {
    const vault = vaultOf({ "看.md": "![[海邊.jpg]]\n" });
    await open({
      ...vault,
      writeNote: async (path, ...more) =>
        path === "看.md"
          ? err(new VaultAccessFailed("cannot write"))
          : vault.writeNote(path, ...more),
    });
    await convertFromTree();
    await expect.poll(() => noticesShown().join("")).toContain("所以留在原處");
    await userEvent.click(undoButton());
    await expect.poll(noticesShown).toEqual([UNDONE]);
    expect(vault.textOf(NOTE)).toBe(TEXT);
    expect(await imagesIn(vault)).toEqual([PHOTO]);
  });

  test("the WebP not to be moved to the trash: it stays, and the notice says so", async () => {
    const vault = vaultOf();
    let fails = false;
    await typeAndConvert(vault, {
      moveFile: async (from, ...more) =>
        fails && from === "海邊.webp"
          ? err(new VaultAccessFailed("cannot move"))
          : vault.moveFile(from, ...more),
    });
    fails = true;
    await userEvent.keyboard(undoKeys);
    await expect
      .poll(() => noticesShown().join(""))
      .toContain("已還原「海邊.jpg」。WebP 沒辦法移到垃圾桶，還在原處。");
    expect(vault.textOf(NOTE)).toBe("一甲\n![[海邊.jpg|300]]\n");
    expect(await imagesIn(vault)).toEqual([PHOTO, "海邊.webp"].toSorted());
  });
});

describe("straight on a Kushi server", () => {
  const openOnServer = async (files: Readonly<Record<string, string>> = {}) => {
    const app = await openWithPhone(
      { [NOTE]: "一\n![[海邊.jpg|300]]\n", "別的.md": "沒有連結\n", ...files },
      "/",
      new Date(2026, 11, 31, 9),
    );
    const made = await app.phone.create(notePath(PHOTO), JPEG);
    if (made._tag === "Err") panic("the photo was not made", made.error);
    comeBack();
    await expect.element(row(PHOTO)).toBeVisible();
    const textOf = async (path: string) => (await app.onServer(notePath(path)))?.text;
    return { ...app, textOf };
  };

  test("notes, canvases and tasks there link to the WebP, and the original is in the server's trash", async () => {
    const { textOf, filesOnServer, phone, reads } = await openOnServer({
      "板.canvas": board(PHOTO),
      [taskStorePath]: tasksFileText([storedTask("整理", { description: "用 ![[海邊.jpg]]" })]),
    });
    await convertFromTree();
    await expect.poll(noticesShown).toEqual([DONE]);
    expect(await textOf(NOTE)).toBe("一\n![[海邊.webp|300]]\n");
    expect(await textOf("板.canvas")).toBe(board("海邊.webp"));
    expect(await textOf(taskStorePath)).toContain("用 ![[海邊.webp]]");
    expect(await filesOnServer()).not.toContain(PHOTO);
    // The link index told that it has no link there.
    expect(reads).not.toContain("別的.md");
    const trash = await phone.trash();
    const [there] = trash._tag === "Ok" ? trash.value : [];
    expect(there?.path).toBe(PHOTO);
    const back = await phone.restoreTrashed(there?.id ?? panic("the trash is empty"));
    expect(back._tag).toBe("Ok");
    expect(await filesOnServer()).toContain(PHOTO);
  });

  test("changed on another device while the dialog is open, it is not converted", async () => {
    const { phone, filesOnServer } = await openOnServer();
    await askFromTree();
    await expect.element(convertButton()).toBeEnabled();
    const now = await phone.read(notePath(PHOTO));
    const { version } = now._tag === "Ok" ? now.value : panic("no photo");
    await phone.write(notePath(PHOTO), GREEN, version);
    await userEvent.click(convertButton());
    await expect.poll(() => noticesShown().join("")).toContain("它在別的地方被改過");
    expect(await filesOnServer()).not.toContain("海邊.webp");
  });

  test("a link another device just added is rewritten too", async () => {
    const { phone, textOf, filesOnServer } = await openOnServer();
    await askFromTree();
    await expect.element(convertButton()).toBeEnabled();
    await phone.create(notePath("手機.md"), new TextEncoder().encode("![[海邊.jpg]]\n"));
    await userEvent.click(convertButton());
    await expect.poll(noticesShown).toEqual([DONE]);
    expect(await textOf("手機.md")).toBe("![[海邊.webp]]\n");
    expect(await filesOnServer()).not.toContain(PHOTO);
  });

  test("offline the item is off, saying why, in the tree and in a note", async () => {
    const { goOffline } = await openOnServer();
    await userEvent.click(row("旅行"));
    await expect.poll(() => drawnIn()).toHaveLength(1);
    goOffline();
    await openTreeMenu(PHOTO);
    await expect.element(item()).toHaveAttribute("aria-disabled", "true");
    await expect
      .element(page.getByRole("navigation", { name: "目錄樹" }).getByText("離線時無法改名"))
      .toBeVisible();
    await userEvent.keyboard("{Escape}");
    rightClick(figure());
    await expect.element(item()).toHaveAttribute("aria-disabled", "true");
    await expect.element(page.getByText("離線時無法轉換")).toBeVisible();
  });

  test("gone offline with the dialog open, it is not converted, and it says so", async () => {
    const { goOffline, comeBack: reconnect, textOf } = await openOnServer();
    await askFromTree();
    await expect.element(convertButton()).toBeEnabled();
    goOffline();
    await expect.poll(() => document.querySelector(".sync-status")?.textContent).toContain("離線");
    await userEvent.click(convertButton());
    await expect
      .poll(() => noticesShown().join(""))
      .toContain("「海邊.jpg」沒有轉換。離線時無法轉換。");
    reconnect();
    expect(await textOf(NOTE)).toBe("一\n![[海邊.jpg|300]]\n");
  });

  test("undone and made again: each comes back from the server's trash, the other goes there", async () => {
    const { textOf, filesOnServer, phone } = await openOnServer();
    await userEvent.click(row("旅行"));
    await convertFromNote();
    await expect.poll(noticesShown).toEqual([DONE]);
    // One deleted from the same path since is not the one to come back.
    unwrapped(await phone.create(notePath(PHOTO), GREEN));
    const other = unwrapped(await phone.read(notePath(PHOTO)));
    unwrapped(await phone.deleteFile(notePath(PHOTO), other.version));

    await userEvent.click(page.getByText("一", { exact: true }));
    await userEvent.keyboard(undoKeys);
    await expect.poll(noticesShown).toEqual([UNDONE]);
    expect(await textOf(NOTE)).toBe("一\n![[海邊.jpg|300]]\n");
    expect(unwrapped(await phone.read(notePath(PHOTO))).content).toEqual(JPEG);
    expect(await filesOnServer()).not.toContain("海邊.webp");
    await expect.poll(() => drawnIn()).toHaveLength(1);

    await userEvent.keyboard(redoKeys);
    await expect.poll(noticesShown).toEqual([DONE]);
    expect(await textOf(NOTE)).toBe("一\n![[海邊.webp|300]]\n");
    expect(isWebp(unwrapped(await phone.read(notePath("海邊.webp"))).content)).toBe(true);
    expect(await filesOnServer()).not.toContain(PHOTO);
  });

  test("undone offline: nothing changes, it says why, and tried again once back it is", async () => {
    const { goOffline, comeBack: reconnect, textOf, filesOnServer } = await openOnServer();
    await convertFromTree();
    await expect.poll(noticesShown).toEqual([DONE]);
    goOffline();
    await expect.poll(() => document.querySelector(".sync-status")?.textContent).toContain("離線");
    await userEvent.click(undoButton());
    await expect
      .poll(() => noticesShown().join(""))
      .toContain("「海邊.jpg」沒有還原。離線時無法還原。再試一次");
    reconnect();
    await expect.element(page.getByText("離線", { exact: true })).not.toBeInTheDocument();
    expect(await textOf(NOTE)).toBe("一\n![[海邊.webp|300]]\n");
    expect(await filesOnServer()).not.toContain(PHOTO);
    await userEvent.click(page.getByRole("button", { name: "再試一次" }));
    await expect.poll(noticesShown).toEqual([UNDONE]);
    expect(await textOf(NOTE)).toBe("一\n![[海邊.jpg|300]]\n");
  });
});
