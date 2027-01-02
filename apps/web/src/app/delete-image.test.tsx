// Deleting an image from a note (刪除圖片…) on a computer: the menu, what the
// dialog says, what becomes of the image and its file, and bringing both
// back. What stops it halfway is in vault/deleting-image.test.ts, a folder
// synced with a server in local-copy.test.tsx, and the phone in
// enlarged-image.test.tsx.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { VaultAccessFailed } from "@kushi/core/core/vault/index.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { mouse } from "../editor/view/testing.ts";
import { drawnIn, GREEN, imageFile, noticesShown, pasteFiles, RED } from "./note-images-testing.ts";
import { storedTask, tasksFileText } from "./tasks/testing.ts";
import { comeBack, renderApp, showOnComputer, showOnPhone, unmountApps } from "./testing.tsx";
import { filesOf, moveTheMouse } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";

beforeEach(() => showOnComputer());

afterEach(async () => {
  unmountApps();
  localStorage.clear();
  await showOnComputer();
});

type Files = NonNullable<Parameters<typeof createMemoryVault>[0]["files"]>;

const NOTE = "旅行.md";
const PHOTO = "河邊.png";
const TEXT = "一\n![[河邊.png|300]]\n二\n";
const DELETED = "已刪除「河邊.png」。復原";
const REMOVED = "已從這篇筆記拿掉「河邊.png」。復原";
const RESTORED = "已還原「河邊.png」。";

const vaultOf = (files: Files = {}) =>
  createMemoryVault({ name: "筆記庫", files: { [NOTE]: TEXT, [PHOTO]: RED, ...files } });

/** Opens the note of `vault`, its `images` drawn. */
const open = async (vault: MemoryVault, images = 1) => {
  const clock = createManualClock(new Date(2027, 0, 2, 9));
  await renderApp(`/n/${NOTE}`, fakeVaultSource({ start: { _tag: "Ready", vault } }), { clock });
  await expect.poll(() => drawnIn()).toHaveLength(images);
  return clock;
};

const item = () => page.getByRole("menuitem", { name: /^刪除圖片…/u });
const items = () =>
  Array.from(
    document.querySelectorAll('.entry-menu:popover-open [role="menuitem"]'),
    ({ firstChild }) => firstChild?.textContent?.trim(),
  );
const dialog = () => page.getByRole("dialog");
const dialogText = () => dialog().query()?.textContent ?? "";
const button = (name: string) => page.getByRole("button", { name, exact: true });
const centreOf = (element: Element | undefined) => {
  const { left, top, width, height } = (element ?? panic("not there")).getBoundingClientRect();
  return [left + width / 2, top + height / 2] as const;
};
const clickLine = (text: string) => {
  const lines = [...document.querySelectorAll(".kushi-line")];
  return mouse.click(...centreOf(lines.find((each) => each.textContent === text)));
};
const undoKeys = "{ControlOrMeta>}z{/ControlOrMeta}";
const redoKeys = "{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}";
const figures = () => [...document.querySelectorAll(".kushi-figure")];
const rightClick = (figure: number) => mouse.rightClick(...centreOf(figures()[figure]));
const ask = async (figure = 0) => {
  await rightClick(figure);
  await userEvent.click(item());
};
const confirm = async (name: "刪除" | "拿掉") => {
  const confirming = dialog().getByRole("button", { name, exact: true });
  await expect.element(confirming).toBeEnabled();
  await userEvent.click(confirming);
};
const bytesOf = async (vault: MemoryVault, path: string) => {
  const read = await vault.readBytes(notePath(path));
  return read._tag === "Ok" ? read.value : undefined;
};
const trashed = (vault: MemoryVault) => bytesOf(vault, `.trash/${PHOTO}`);

describe("used in this note alone", () => {
  test("asked first, and confirmed, it is out of the note and its file in the trash", async () => {
    const vault = vaultOf();
    await open(vault);
    await ask();
    await expect.element(dialog().getByRole("button", { name: "取消" })).toHaveFocus();
    await expect
      .element(dialog().getByRole("heading", { name: "刪除「河邊.png」？" }))
      .toBeVisible();
    expect(dialogText()).toContain("會從這篇筆記拿掉，檔案移到筆記庫的 .trash 目錄。");
    await confirm("刪除");
    await expect.poll(noticesShown).toEqual([DELETED]);
    expect(vault.textOf(NOTE)).toBe("一\n二\n");
    expect(figures()).toEqual([]);
    expect(await filesOf(vault)).not.toContain(PHOTO);
    expect(await trashed(vault)).toEqual(RED);
  });

  test("cancelled, nothing changes", async () => {
    const vault = vaultOf();
    await open(vault);
    await ask();
    await userEvent.click(dialog().getByRole("button", { name: "取消" }));
    await expect.element(dialog()).not.toBeInTheDocument();
    expect(vault.textOf(NOTE)).toBe(TEXT);
    expect(await bytesOf(vault, PHOTO)).toEqual(RED);
    expect(noticesShown()).toEqual([]);
  });

  test("Ctrl+Z brings both back, once; redoing deletes again, and the notice brings both back too", async () => {
    const vault = vaultOf();
    const clock = await open(vault);
    await clickLine("一");
    await userEvent.keyboard("{End}新");
    await ask();
    await confirm("刪除");
    await expect.poll(noticesShown).toEqual([DELETED]);
    await clickLine("二");
    await userEvent.keyboard(undoKeys);
    await expect.poll(noticesShown).toEqual([RESTORED]);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    expect(await bytesOf(vault, PHOTO)).toEqual(RED);
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("一新\n![[河邊.png|300]]\n二\n");

    await userEvent.keyboard(redoKeys);
    await expect.poll(noticesShown).toEqual([DELETED]);
    expect(vault.textOf(NOTE)).toBe("一新\n二\n");
    expect(await trashed(vault)).toEqual(RED);

    await userEvent.click(button("復原"));
    await expect.poll(noticesShown).toEqual([RESTORED]);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    // Undone by now, the next undoes what was typed before.
    await clickLine("二");
    await userEvent.keyboard(undoKeys);
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe(TEXT);
    expect(await bytesOf(vault, PHOTO)).toEqual(RED);
  });

  test("what was typed since stays as the notice brings it back", async () => {
    const vault = vaultOf();
    const clock = await open(vault);
    await ask();
    await confirm("刪除");
    await expect.poll(noticesShown).toEqual([DELETED]);
    await clickLine("二");
    await userEvent.keyboard("{End}後");
    await moveTheMouse();
    await userEvent.click(button("復原"));
    await expect.poll(noticesShown).toEqual([RESTORED]);
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("一\n![[河邊.png|300]]\n二後\n");
  });

  test("the file not to be had back: nothing changes, and undoing goes on to what was typed before", async () => {
    const vault = vaultOf();
    const clock = await open(vault);
    await clickLine("一");
    await userEvent.keyboard("{End}新");
    await ask();
    await confirm("刪除");
    await expect.poll(noticesShown).toEqual([DELETED]);
    vault.deleteOutside(`.trash/${PHOTO}`);
    await clickLine("二");
    await userEvent.keyboard(undoKeys);
    await expect
      .poll(() => noticesShown().join(""))
      .toContain("「河邊.png」沒有還原。它已經不在垃圾桶。");
    expect(vault.textOf(NOTE)).toBe("一新\n二\n");
    await userEvent.keyboard(undoKeys);
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("一\n二\n");
    expect(figures()).toEqual([]);
  });
});

describe("in a table", () => {
  test("only the image goes, the cell and what is beside it staying", async () => {
    const table = (cell: string) => `| 甲 | 乙 |\n| --- | --- |\n| ${cell} | ![[河邊.png]] |\n`;
    const vault = vaultOf({ [NOTE]: table("字 ![[山.png]]"), "山.png": GREEN });
    await open(vault, 2);
    await ask(0);
    await expect.element(dialog().getByRole("heading", { name: "刪除「山.png」？" })).toBeVisible();
    await confirm("刪除");
    await expect.poll(noticesShown).toEqual(["已刪除「山.png」。復原"]);
    expect(vault.textOf(NOTE)).toBe(table("字"));
  });
});

describe("used elsewhere too", () => {
  test("it says where, takes out only this one, and the file stays", async () => {
    const vault = vaultOf({
      "看.md": "見 [照片](河邊.png)\n",
      "板.canvas": JSON.stringify({
        nodes: [{ id: "a", type: "file", file: PHOTO, x: 0, y: 0, width: 200, height: 120 }],
        edges: [],
      }),
      [taskStorePath]: tasksFileText([storedTask("整理", { description: "用 ![[河邊.png]]" })]),
    });
    const clock = await open(vault);
    await ask();
    await expect
      .element(dialog().getByRole("heading", { name: "從這篇筆記拿掉「河邊.png」？" }))
      .toBeVisible();
    expect(dialogText()).toContain("檔案會留著。");
    expect(dialogText()).toContain("有 1 個任務的說明用到它：整理");
    expect(dialogText()).toContain("另外有 1 篇筆記用到它：看");
    expect(dialogText()).toContain("有 1 個 Canvas 用到它：板");
    await confirm("拿掉");
    await expect.poll(noticesShown).toEqual([REMOVED]);
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("一\n二\n");
    expect(await bytesOf(vault, PHOTO)).toEqual(RED);
    await clickLine("二");
    await userEvent.keyboard(undoKeys);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    expect(noticesShown()).toEqual([]);
  });

  test("twice in the note, not saved yet: the one pressed goes, the other stays", async () => {
    const vault = vaultOf({ [NOTE]: "![[河邊.png|100]] 和 ![[河邊.png|50]]\n尾" });
    const clock = await open(vault, 2);
    await ask(1);
    await expect.poll(dialogText).toContain("這篇筆記還有別的地方用到它。");
    await confirm("拿掉");
    await expect.poll(noticesShown).toEqual([REMOVED]);
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("![[河邊.png|100]] 和\n尾");
    expect(await bytesOf(vault, PHOTO)).toEqual(RED);
  });

  test("a note that cannot be read: it may be used there, so the file stays", async () => {
    const vault = vaultOf({ "壞.md": "什麼" });
    await open({
      ...vault,
      readNote: async (path) =>
        path === "壞.md" ? err(new VaultAccessFailed("locked")) : vault.readNote(path),
    });
    await ask();
    await expect.poll(dialogText).toContain("有 1 篇筆記讀不到，沒有檢查。");
    expect(dialogText()).toContain("從這篇筆記拿掉「河邊.png」？檔案會留著。");
    await confirm("拿掉");
    await expect.poll(noticesShown).toEqual([REMOVED]);
    expect(await bytesOf(vault, PHOTO)).toEqual(RED);
  });
});

test("one on the web and one not found go at once, and can be brought back", async () => {
  const text = "![圖](https://a.example/b.png)\n![[沒有.png]]\n尾";
  const vault = vaultOf({ [NOTE]: text });
  const clock = await open(vault, 0);
  await expect.poll(figures).toHaveLength(2);
  await ask(0);
  await expect.poll(noticesShown).toEqual(["已從這篇筆記拿掉「b.png」。復原"]);
  await ask(0);
  await expect.poll(() => noticesShown()[1]).toBe("已從這篇筆記拿掉「沒有.png」。復原");
  clock.advance(1000);
  await expect.poll(() => vault.textOf(NOTE)).toBe("尾");
  await clickLine("尾");
  await userEvent.keyboard(undoKeys);
  await userEvent.keyboard(undoKeys);
  clock.advance(1000);
  await expect.poll(() => vault.textOf(NOTE)).toBe(text);
  expect(noticesShown()).toEqual([]);
});

describe("the menu", () => {
  test("is on every image of the note, with converting for those that can be", async () => {
    await open(
      vaultOf({ [NOTE]: "![[河邊.png]]\n![[動.gif]]\n![[沒有.png]]", "動.gif": GREEN }),
      2,
    );
    await rightClick(0);
    await expect.element(item()).toBeVisible();
    expect(items()).toEqual(["轉成 WebP…", "刪除圖片…"]);
    for (const index of [1, 2]) {
      await userEvent.keyboard("{Escape}");
      await rightClick(index);
      await expect.element(item()).toBeVisible();
      expect(items()).toEqual(["刪除圖片…"]);
    }
  });

  test("is the browser's own on an image of a note embedded in it, on text, and on a phone", async () => {
    const own = (element: Element | null) =>
      (element ?? panic("nothing there")).dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }),
      );
    await open(vaultOf({ [NOTE]: "字\n![[內.md]]", "內.md": "![[河邊.png]]" }));
    expect(own(figures()[0] ?? null)).toBe(true);
    expect(own(document.querySelector(".kushi-line"))).toBe(true);
    unmountApps();
    await showOnPhone();
    await open(vaultOf());
    expect(own(figures()[0] ?? null)).toBe(true);
  });

  test("an image still being stored cannot be deleted yet", async () => {
    const vault = vaultOf({ [NOTE]: "尾" });
    const { promise, resolve } = Promise.withResolvers<void>();
    await open(
      {
        ...vault,
        createFile: async (...args) => {
          await promise;
          return vault.createFile(...args);
        },
      },
      0,
    );
    await clickLine("尾");
    pasteFiles([imageFile("新.png")]);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await rightClick(0);
    await expect.element(item()).toHaveAttribute("aria-disabled", "true");
    await expect.element(page.getByText("圖片還在存進筆記庫")).toBeVisible();
    resolve();
  });
});

describe("with the vault on a server", () => {
  const openOnServer = async (files: Readonly<Record<string, string>> = {}) => {
    const app = await openWithPhone(
      { [NOTE]: TEXT, "別的.md": "沒有連結\n", ...files },
      "/",
      new Date(2027, 0, 2, 9),
    );
    const made = await app.phone.create(notePath(PHOTO), RED);
    if (made._tag === "Err") panic("the image was not made", made.error);
    comeBack();
    await app.router.navigate({ to: "/n/$", params: { _splat: NOTE } });
    await expect.poll(() => drawnIn()).toHaveLength(1);
    const noteThere = async () => (await app.onServer(notePath(NOTE)))?.text;
    return { ...app, noteThere };
  };

  test("the file goes to the server's trash, and comes back from it", async () => {
    const { noteThere, filesOnServer, phone } = await openOnServer();
    await ask();
    await expect.poll(dialogText).toContain("會從這篇筆記拿掉，檔案移到垃圾桶，30 天內可以還原。");
    await confirm("刪除");
    await expect.poll(noticesShown).toEqual([DELETED]);
    expect(await noteThere()).toBe("一\n二\n");
    expect(await filesOnServer()).not.toContain(PHOTO);
    const trash = await phone.trash();
    expect(trash._tag === "Ok" && trash.value.map(({ path }) => path)).toEqual([PHOTO]);
    await clickLine("二");
    await userEvent.keyboard(undoKeys);
    await expect.poll(noticesShown).toEqual([RESTORED]);
    expect(await filesOnServer()).toContain(PHOTO);
    await expect.poll(() => drawnIn()).toHaveLength(1);
  });

  test("another device begins to use it while the dialog is open: the file stays, and it says why", async () => {
    const { phone, filesOnServer } = await openOnServer();
    await ask();
    await expect.element(dialog().getByRole("button", { name: "刪除" })).toBeEnabled();
    await phone.create(notePath("手機.md"), new TextEncoder().encode("![[河邊.png]]\n"));
    await confirm("刪除");
    await expect
      .poll(noticesShown)
      .toEqual(["已從這篇筆記拿掉「河邊.png」。可能還有地方用到它，所以檔案留著。復原"]);
    expect(await filesOnServer()).toContain(PHOTO);
  });

  test("offline it says so, takes it out of the note, and the file stays", async () => {
    const {
      goOffline,
      comeBack: reconnect,
      noteThere,
      filesOnServer,
      clock,
    } = await openOnServer();
    goOffline();
    await expect.poll(() => document.querySelector(".sync-status")?.textContent).toContain("離線");
    await rightClick(0);
    await expect
      .element(page.getByRole("menuitem", { name: /^轉成 WebP…/u }))
      .toHaveAttribute("aria-disabled", "true");
    await userEvent.click(item());
    await expect.poll(dialogText).toContain("離線時不知道別的地方有沒有用到它。");
    await confirm("拿掉");
    await expect.poll(noticesShown).toEqual([REMOVED]);
    clock.advance(1000);
    reconnect();
    await expect.poll(noteThere).toBe("一\n二\n");
    expect(await filesOnServer()).toContain(PHOTO);
  });
});
