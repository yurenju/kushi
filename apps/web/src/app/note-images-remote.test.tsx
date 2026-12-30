// Images put in a note of a vault straight on a Kushi server: there and
// drawn at once, however long the server takes, and out again when it does
// not take them.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { ServerFailed, SIZE_LIMITS } from "@kushi/core/sync/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import {
  drawnIn,
  dropFiles,
  GREEN,
  imageFile,
  noticesShown,
  pasteFiles,
} from "./note-images-testing.ts";
import { renameRow, treeRow } from "./panes-testing.ts";
import { asksToConfirmLeaving, showFileTreeIn, unmountApps } from "./testing.tsx";
import { openWithPhone } from "./two-devices-testing.ts";

afterEach(unmountApps);

const NOTE = notePath("散步.md");

const text = () =>
  Array.from(document.querySelectorAll(".kushi-line"), (line) => line.textContent).join("\n");

/** Opens 散步, `一` and a blank line, with the caret on the blank one; the server's creates wait for `release`. */
const open = async (files: Readonly<Record<string, string>> = {}) => {
  showFileTreeIn("日記本");
  const app = await openWithPhone(
    { [NOTE]: "一\n\n二\n", "別的.md": "別的內容\n", ...files },
    `/n/${NOTE}`,
    new Date(2026, 6, 23, 15, 30, 12),
  );
  await expect.poll(text).toContain("二");
  const held = Promise.withResolvers<void>();
  const failing = new Set<string>();
  app.beforeCreate(async (path) => {
    await held.promise;
    return failing.has(path) ? new ServerFailed(500) : undefined;
  });
  const blank = document.querySelectorAll(".kushi-line")[1] ?? panic("no blank line");
  const { left, top, height } = blank.getBoundingClientRect();
  await mouse.click(left + 5, top + height / 2);
  const noteOnServer = async () => {
    app.clock.advance(3000);
    return (await app.onServer(NOTE))?.text;
  };
  return { ...app, noteOnServer, release: () => held.resolve(), failing };
};

/** Puts the caret in the first line. */
const clickText = async () => {
  const line = document.querySelector(".kushi-line") ?? panic("no line");
  const { left, top, height } = line.getBoundingClientRect();
  await mouse.click(left + 5, top + height / 2);
};

const statusText = () => document.querySelector(".sync-status")?.textContent ?? "";

describe("while the server takes its time", () => {
  test("the image is drawn, typing goes on, and nothing moves once it is stored", async () => {
    const { release, noteOnServer, filesOnServer } = await open();
    pasteFiles([imageFile("貓.png")]);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await expect.poll(statusText).toMatch(/^匯入中 0%$/);
    expect(asksToConfirmLeaving()).toBe(true);
    await userEvent.keyboard("{Enter}接著寫");
    const [image] = drawnIn();
    const at = image?.getBoundingClientRect();
    expect(await filesOnServer()).not.toContain("assets/貓.png");
    release();
    await expect.poll(filesOnServer).toContain("assets/貓.png");
    await expect.poll(noteOnServer).toBe("一\n![[貓.png]]\n接著寫\n二\n");
    await expect.poll(asksToConfirmLeaving).toBe(false);
    expect(drawnIn()).toEqual([image]);
    expect(image?.getBoundingClientRect()).toEqual(at);
    expect(noticesShown()).toEqual([]);
  });

  test("under the name another device took meanwhile it stays drawn, the link following", async () => {
    const { release, noteOnServer, phone } = await open();
    pasteFiles([imageFile("貓.png")]);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    const [image] = drawnIn();
    await phone.create(notePath("assets/貓.png"), GREEN);
    release();
    await expect.poll(noteOnServer).toBe("一\n![[貓 2.png]]\n二\n");
    await expect.poll(asksToConfirmLeaving).toBe(false);
    expect(drawnIn()).toEqual([image]);
  });

  test("with another note shown meanwhile it is stored all the same, and the link is right", async () => {
    const { release, noteOnServer, phone, router, filesOnServer } = await open();
    pasteFiles([imageFile("貓.png")]);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await router.navigate({ to: "/n/$", params: { _splat: "別的.md" } });
    await expect.poll(text).toContain("別的內容");
    await phone.create(notePath("assets/貓.png"), GREEN);
    release();
    await expect.poll(filesOnServer).toContain("assets/貓 2.png");
    await expect.poll(noteOnServer).toBe("一\n![[貓 2.png]]\n二\n");
  });
});

test("with the note moved meanwhile, those not on their way yet are stored beside where it is now", async () => {
  const { release, router, filesOnServer } = await open({
    "旅行/走.md": "走\n",
  });
  await router.navigate({ to: "/n/$", params: { _splat: "旅行/走.md" } });
  await expect.poll(text).toContain("走");
  await clickText();
  pasteFiles([imageFile("先.png"), imageFile("貓.png", GREEN)]);
  await expect.poll(() => drawnIn()).toHaveLength(2);
  await renameRow("旅行", "旅遊");
  await expect.element(treeRow("旅遊")).toBeVisible();
  release();
  await expect.poll(filesOnServer).toContain("旅遊/assets/貓.png");
});

describe("that the server does not take", () => {
  test("is taken out again, the others staying; undo does not bring it back", async () => {
    const { release, failing, noteOnServer } = await open();
    failing.add("assets/壞.png");
    pasteFiles([imageFile("壞.png"), imageFile("好.png", GREEN)]);
    await expect.poll(() => drawnIn()).toHaveLength(2);
    await userEvent.keyboard("{Enter}接著寫");
    release();
    await expect
      .poll(noticesShown)
      .toEqual([expect.stringContaining("1 張圖片存不進筆記庫，已從「散步」拿掉：")]);
    expect(noticesShown()[0]).toContain("壞.png");
    await expect.poll(noteOnServer).toBe("一\n![[好.png]]\n接著寫\n二\n");
    for (let step = 0; step < 8; step += 1) {
      await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
      expect(text()).not.toContain("壞");
    }
    expect(text()).toBe("一\n\n二\n");
    for (let step = 0; step < 8; step += 1) {
      await userEvent.keyboard("{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}");
      expect(text()).not.toContain("壞");
    }
    expect(text()).toContain("好.png");
  });

  test("is left as it is once changed by hand", async () => {
    const { release, failing, noteOnServer } = await open();
    failing.add("assets/壞.png");
    pasteFiles([imageFile("壞.png")]);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}|200");
    release();
    await expect
      .poll(noticesShown)
      .toEqual([expect.stringMatching(/^「散步」裡的 1 張圖片存不進筆記庫：/)]);
    await expect.poll(noteOnServer).toBe("一\n![[壞.png|200]]\n二\n");
  });

  test("is taken out of its note though another is shown, and it says of which", async () => {
    const { release, failing, noteOnServer, router } = await open();
    failing.add("assets/壞.png");
    pasteFiles([imageFile("壞.png")]);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    await router.navigate({ to: "/n/$", params: { _splat: "別的.md" } });
    await expect.poll(text).toContain("別的內容");
    release();
    await expect.poll(noticesShown).toEqual([expect.stringContaining("「散步」")]);
    await expect.poll(noteOnServer).toBe("一\n\n二\n");
  });

  test("of two notes, it says of both", async () => {
    const { release, failing, router } = await open();
    failing.add("assets/壞.png").add("assets/也壞.png");
    pasteFiles([imageFile("壞.png")]);
    await router.navigate({ to: "/n/$", params: { _splat: "別的.md" } });
    await expect.poll(text).toContain("別的內容");
    await clickText();
    pasteFiles([imageFile("也壞.png", GREEN)]);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    release();
    await expect.poll(noticesShown).toHaveLength(2);
    expect(noticesShown().join()).toMatch(/「散步」.*「別的」|「別的」.*「散步」/);
  });

  test("as the connection is lost meanwhile, it is taken out again and says so", async () => {
    const { release, goOffline, comeBack, noteOnServer } = await open();
    pasteFiles([imageFile("貓.png")]);
    await expect.poll(() => drawnIn()).toHaveLength(1);
    goOffline();
    release();
    await expect.poll(noticesShown).toEqual([expect.stringContaining("現在離線。1 張圖片存不進")]);
    expect(text()).toBe("一\n\n二\n");
    comeBack();
    await expect.poll(noteOnServer).toBe("一\n\n二\n");
  });
});

describe("that is not put in at all", () => {
  test("offline, pasted or dropped; and it says so", async () => {
    const { goOffline } = await open();
    goOffline();
    const line = document.querySelector(".kushi-line") ?? panic("no line");
    const { left, top } = line.getBoundingClientRect();
    for (const put of [
      () => pasteFiles([imageFile("貓.png")]),
      () => dropFiles({ x: left + 5, y: top + 5 }, imageFile("貓.png")),
    ]) {
      put();
      await expect
        .poll(noticesShown)
        .toEqual([expect.stringContaining("離線中，圖片存不進筆記庫，沒有放進筆記。")]);
      expect(text()).toBe("一\n\n二\n");
      await userEvent.click(page.getByRole("button", { name: "關閉", exact: true }));
      await expect.poll(noticesShown).toEqual([]);
    }
  });

  test("over the limit; the others are", async () => {
    const { release, noteOnServer } = await open();
    release();
    const large = new File([new Uint8Array(SIZE_LIMITS.attachment + 1)], "大.png", {
      type: "image/png",
    });
    pasteFiles([large, imageFile("貓.png")]);
    await expect
      .poll(noticesShown)
      .toEqual([expect.stringMatching(/^1 張圖片超過 100 MB 的上限，沒有放進筆記。/)]);
    await expect.poll(noteOnServer).toBe("一\n![[貓.png]]\n二\n");
  });
});
