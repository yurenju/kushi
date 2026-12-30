// Images pasted into a note, or dropped on it from the computer: where they
// go in the text and in the vault. On a Kushi server: note-images-remote.test.tsx.
import { afterEach, describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import {
  BLUE,
  dragFiles,
  drawnIn,
  dropFiles,
  dropLine,
  GREEN,
  imageFile,
  noticesShown,
  pasteFiles,
  RED,
} from "./note-images-testing.ts";
import {
  addressOf,
  comeBack,
  renderApp,
  showFileTreeIn,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";
import { filesOf, SETTINGS, settings } from "./today-testing.ts";

afterEach(unmountApps);

const NOTE = "旅行/散步.md";
type Files = Parameters<typeof createMemoryVault>[0]["files"];

/** Opens the note 散步 with `text` in a vault that has `files` too. */
const open = async (text: string, files: Files = {}, path = `/n/${NOTE}`) => {
  showFileTreeIn("筆記庫");
  const clock = createManualClock(new Date(2026, 6, 23, 15, 30, 12));
  const vault = createMemoryVault({ name: "筆記庫", files: { [NOTE]: text, ...files } }, () =>
    clock.now().getTime(),
  );
  const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
  const { router } = await renderApp(path, source, { clock });
  await expect.poll(() => document.querySelector(".kushi-editor-text")).not.toBeNull();
  const saved = async () => {
    clock.advance(3000);
    return vault.textOf(NOTE);
  };
  return { vault, clock, router, saved };
};

const lines = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>(".kushi-line"));
const line = (index: number): HTMLElement => lines()[index] ?? panic(`no line ${index}`);
const middleOf = (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
};
/** Puts the caret at the end of the line at `index`. */
const caretAt = async (index: number) => {
  const { x, y } = middleOf(line(index));
  await mouse.click(x, y);
  await userEvent.keyboard("{End}");
};
const undo = () => userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
const bytesOf = async (vault: ReturnType<typeof createMemoryVault>, path: string) => {
  const read = await vault.readBytes(notePath(path));
  return read._tag === "Ok" ? read.value : undefined;
};

describe("pasting an image", () => {
  test("a screenshot is stored in `assets` by when it was pasted, linked on the blank line and drawn; undone, the file stays", async () => {
    const { vault, saved } = await open("前\n\n後\n");
    await caretAt(1);
    expect(pasteFiles([imageFile("image.png")]).defaultPrevented).toBe(true);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    const path = "旅行/assets/Pasted image 20260723153012.png";
    await expect.poll(saved).toBe("前\n![[Pasted image 20260723153012.png]]\n後\n");
    await expect.poll(() => bytesOf(vault, path)).toEqual(RED);
    await undo();
    await expect.poll(saved).toBe("前\n\n後\n");
    expect(await bytesOf(vault, path)).toEqual(RED);
    expect(noticesShown()).toEqual([]);
  });

  test("typing goes on after it, on a phone too", async () => {
    await showOnPhone();
    const { saved } = await open("前\n");
    await caretAt(0);
    pasteFiles([imageFile("貓.png")]);
    await userEvent.keyboard("{Enter}後");
    await expect.poll(saved).toBe("前\n![[貓.png]]\n後\n");
  });

  test("a note at the vault's root has them in its `assets`, there already however it is written", async () => {
    const { vault } = await open("", { "Assets/別的.png": GREEN, "根.md": "\n" }, "/n/根.md");
    await caretAt(0);
    pasteFiles([imageFile("貓.png")]);
    await expect.poll(() => bytesOf(vault, "Assets/貓.png")).toEqual(RED);
    expect((await filesOf(vault)).filter((path) => path.startsWith("assets"))).toEqual([]);
  });

  test("cells copied from a spreadsheet are pasted as text, an image copied from a page as the image", async () => {
    const { vault, saved } = await open("\n");
    await caretAt(0);
    pasteFiles([imageFile("image.png")], { "text/plain": "蘋果\t三顆" });
    await expect.poll(saved).toContain("蘋果");
    expect((await filesOf(vault)).filter((path) => path.includes("assets"))).toEqual([]);
    await undo();
    pasteFiles([imageFile("image.png")], { "text/html": '<img src="https://a.test/b.png">' });
    await expect.poll(saved).toMatch(/^!\[\[Pasted image 202607231530\d\d\.png\]\]\n$/);
  });
});

describe("names", () => {
  test("are made ones every system can have", async () => {
    const { vault, saved } = await open("\n");
    await caretAt(0);
    pasteFiles([
      imageFile("a:b?.png"),
      imageFile("CON.png", GREEN),
      imageFile("貓\u202Egpj.png", BLUE),
    ]);
    await expect.poll(() => drawnIn()).toHaveLength(3);
    const stored = async () => (await filesOf(vault)).filter((path) => path.includes("assets"));
    await expect.poll(stored).toHaveLength(3);
    const names = (await stored()).map((path) => path.replace("旅行/assets/", ""));
    for (const name of names) {
      expect(name).not.toMatch(/[<>:"/\\|?*\u202A-\u202E]|^con\./iu);
      expect(name).toMatch(/\.png$/);
      expect(await saved()).toContain(`![[${name}]]`);
    }
  });

  test("the same image is stored once; another of that name gets one of its own", async () => {
    const { vault, saved } = await open("一\n", { "旅行/assets/貓.png": RED });
    await caretAt(0);
    pasteFiles([imageFile("貓.png")]);
    await expect.poll(saved).toBe("一\n![[貓.png]]\n");
    pasteFiles([imageFile("貓.png", GREEN)]);
    await expect.poll(saved).toBe("一\n![[貓.png]]\n![[貓 2.png]]\n");
    await expect.poll(() => bytesOf(vault, "旅行/assets/貓 2.png")).toEqual(GREEN);
    expect(await bytesOf(vault, "旅行/assets/貓.png")).toEqual(RED);
    await expect.poll(() => drawnIn()).toHaveLength(2);
  });

  test("another image that came under its name meanwhile keeps it: the link follows", async () => {
    const { vault, saved } = await open("一\n");
    vault.writeOutside("旅行/assets/貓.png", GREEN);
    await caretAt(0);
    pasteFiles([imageFile("貓.png")]);
    await expect.poll(saved).toBe("一\n![[貓 2.png]]\n");
    expect(await bytesOf(vault, "旅行/assets/貓.png")).toEqual(GREEN);
    expect(await bytesOf(vault, "旅行/assets/貓 2.png")).toEqual(RED);
    await undo();
    await expect.poll(saved).toBe("一\n");
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}");
    await expect.poll(saved).toBe("一\n![[貓 2.png]]\n");
  });

  test("a name another file of the vault has is linked by its whole path", async () => {
    const { saved } = await open("一\n", { "別處/貓.png": GREEN });
    await caretAt(0);
    pasteFiles([imageFile("貓.png")]);
    await expect.poll(saved).toBe("一\n![[旅行/assets/貓.png]]\n");
    await expect.poll(() => drawnIn()).toHaveLength(1);
  });
});

describe("dropping images from the computer", () => {
  test("puts them after the line they are let go on, one line each, as one step; a line shows where", async () => {
    const { router, saved } = await open("一\n二\n三\n");
    const at = middleOf(line(1));
    const three = [imageFile("a.png"), imageFile("b.png", GREEN), imageFile("c.png", BLUE)];
    dragFiles("dragenter", at, three);
    expect(dragFiles("dragover", at, three).defaultPrevented).toBe(true);
    const shown = dropLine() ?? panic("no line shows where");
    expect(shown.getBoundingClientRect().top).toBeGreaterThan(at.y);
    expect(shown.getBoundingClientRect().top).toBeLessThan(middleOf(line(2)).y);
    expect(dragFiles("drop", at, three).defaultPrevented).toBe(true);
    expect(dropLine()).toBeNull();
    await expect.poll(() => drawnIn()).toHaveLength(3);
    await expect.poll(saved).toBe("一\n二\n![[a.png]]\n![[b.png]]\n![[c.png]]\n三\n");
    await undo();
    await expect.poll(saved).toBe("一\n二\n三\n");
    expect(addressOf(router)).toBe(`/n/${NOTE}`);
  });

  test("stays in the list, the quote and the cell it is let go in", async () => {
    const { saved } = await open("- 甲\n- 乙\n\n> 引用\n\n| 名 | 圖 |\n| - | - |\n| 貓 | |\n");
    dropFiles(middleOf(line(0)), imageFile("a.png"));
    await expect.poll(saved).toContain("- 甲\n  ![[a.png]]\n- 乙\n");
    const quote = lines().find(({ textContent }) => textContent.includes("引用"));
    dropFiles(middleOf(quote ?? panic("no quote")), imageFile("b.png", GREEN));
    await expect.poll(saved).toContain("> 引用\n> ![[b.png]]\n");
    const cells = document.querySelectorAll(".kushi-cell");
    dropFiles(middleOf(cells[3] ?? panic("no cell")), imageFile("c.png", BLUE));
    await expect.poll(saved).toMatch(/\| 貓 \| ?!\[\[c\.png\]\] ?\|\n$/);
  });

  test("the line goes when they are dragged away again, or it is called off", async () => {
    await open("一\n二\n");
    const at = middleOf(line(0));
    const file = [imageFile("a.png")];
    for (let time = 0; time < 2; time += 1) {
      dragFiles("dragover", at, file);
      expect(dropLine()).not.toBeNull();
      dragFiles("dragleave", at, file);
      expect(dropLine()).toBeNull();
    }
  });

  test("files that are no images stay out, and it says where they can go", async () => {
    const { vault, saved } = await open("一\n");
    const pdf = new File(["x"], "a.pdf", { type: "application/pdf" });
    expect(dropFiles(middleOf(line(0)), pdf).defaultPrevented).toBe(true);
    await expect
      .poll(noticesShown)
      .toEqual([expect.stringContaining("筆記裡只能放圖片。其他檔案可以拖到側欄匯入。")]);
    expect(await saved()).toBe("一\n");
    dropFiles(middleOf(line(0)), pdf, imageFile("a.png"));
    await expect.poll(saved).toBe("一\n![[a.png]]\n");
    await expect
      .poll(async () => (await filesOf(vault)).filter((path) => path.includes("assets")))
      .toEqual(["旅行/assets/a.png"]);
  });

  test("beside the text and under it they are the note's too; nowhere are they opened by the browser", async () => {
    const { saved } = await open("一\n二\n");
    const pane = document.querySelector(".pane") ?? panic("no pane");
    const { left, bottom } = pane.getBoundingClientRect();
    dropFiles({ x: left + 5, y: bottom - 5 }, imageFile("a.png"));
    await expect.poll(saved).toBe("一\n二\n![[a.png]]");
    const name = document.querySelector(".note-name-field") ?? panic("no name");
    expect(dropFiles(middleOf(name), imageFile("b.png", GREEN)).defaultPrevented).toBe(true);
    const outside = document.querySelector(".sidebar button") ?? panic("no button");
    expect(dropFiles(middleOf(outside), imageFile("c.png", BLUE)).defaultPrevented).toBe(true);
  });
});

test("an image makes the daily note there is none of yet", async () => {
  const { vault, clock } = await open(
    "\n",
    { [SETTINGS]: settings(), "日記/2026-07-22.md": "昨天的\n" },
    "/day/2026-07-23",
  );
  await expect.poll(lines).toHaveLength(1);
  dropFiles(middleOf(line(0)), imageFile("a.png"));
  await expect
    .poll(() => {
      clock.advance(3000);
      return vault.textOf("日記/2026-07-23.md");
    })
    .toContain("![[a.png]]");
  await expect.poll(() => bytesOf(vault, "日記/assets/a.png")).toEqual(RED);
  await expect.poll(() => drawnIn()).toHaveLength(1);
});

test("an image the vault leaves out is not put in, and it says so; once it no longer does, it is", async () => {
  const { vault, saved } = await open("一\n", { ".kushi/ignore": "*.png\n" });
  await caretAt(0);
  pasteFiles([imageFile("a.png")]);
  await expect.poll(noticesShown).toEqual([expect.stringContaining("排除")]);
  expect(await saved()).toBe("一\n");
  vault.writeOutside(".kushi/ignore", "*.gif\n");
  comeBack();
  await expect
    .poll(async () => {
      if (document.querySelector(".kushi-figure") === null) pasteFiles([imageFile("a.png")]);
      return saved();
    })
    .toBe("一\n![[a.png]]\n");
});

test("one it leaves out only since then is taken out again", async () => {
  const { vault, saved } = await open("一\n");
  vault.writeOutside(".kushi/ignore", "*.png\n");
  await caretAt(0);
  pasteFiles([imageFile("a.png")]);
  await expect
    .poll(noticesShown)
    .toEqual([
      expect.stringContaining(
        "這個筆記庫排除了這個位置的圖片。1 張圖片存不進筆記庫，已從「散步」拿掉：",
      ),
    ]);
  expect(await saved()).toBe("一\n");
  expect((await filesOf(vault)).filter((path) => path.includes("assets"))).toEqual([]);
});
