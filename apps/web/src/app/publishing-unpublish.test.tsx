// Taking an article down (取消發布), and deleting a note whose article stays on
// the website. Publishing and updating: publishing.test.tsx, publishing-update.test.tsx.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import type { FakePublishing } from "@kushi/core/workflows/publishing/fake-publishing.ts";
import { ADDRESS, NOTE, PLACE, REPO } from "@kushi/core/workflows/publishing/publishing-testing.ts";
import type { FakeKushiServer } from "../adapters/fake-kushi-server.ts";
import { askToDelete, dialogButton } from "./delete-testing.ts";
import { forgetDevices, newDevice, visit } from "./events/testing.ts";
import {
  chooseInMenu,
  notice,
  publishingServer,
  publishScreen,
  says,
  textOn,
} from "./publishing/testing.ts";
import {
  runInPalette,
  showFileTreeIn,
  showOnComputer,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";

afterEach(async () => {
  unmountApps();
  localStorage.clear();
  await showOnComputer();
  await forgetDevices();
});

const UNPUBLISH = "取消發布…";
const PATH = notePath(NOTE);
const FOLDER = "src/posts/2026/2026-12-23_cat";
const OTHER = "src/posts/2026/2026-12-24_dog/content.md";
const BODY = "# 貓\n\n牠叫小黑。\n";
const SENT = "---\ntitle: 貓\ndate: 2026-12-23\ncategories:\n  - life\n---\n\n牠叫小黑。\n";
const noteWith = (body = BODY) =>
  `---\ntitle: 貓\ndate: 2026-12-23\ncategories:\n  - life\ntags: 私人\npublished: ${ADDRESS}\npublished_to: ${PLACE}\n---\n${body}`;
/** The note once it is not published any more: without what Kushi wrote in it. */
const cleared = (body = BODY) => `---\ntitle: 貓\ncategories:\n  - life\ntags: 私人\n---\n${body}`;

/** The vault with a published note, and another article in the repo. */
const ready = async (files: Readonly<Record<string, string>> = {}) => {
  const all = publishingServer({ [NOTE]: noteWith(), ...files });
  await all.publishing.sentBefore({ [PLACE]: SENT }, { day: "2026-12-23", name: "cat" });
  all.publishing.changeInRepo(OTHER, "A dog.\n");
  return all;
};
const open = (server: FakeKushiServer, at = NOTE) => visit(server, `/n/${at}`);

const question = () => page.getByRole("dialog", { name: "從 blog.example 拿掉「貓」？" });
const unpublishButton = () => question().getByRole("button", { name: "取消發布", exact: true });
const menuButton = () => page.getByRole("button", { name: /^(這篇筆記的選單|更多)$/ });
const published = () => page.getByRole("button", { name: "已發布", exact: true });
const inRepo = (publishing: FakePublishing) => [...publishing.repo().keys()].toSorted();

/** Chooses 取消發布… from the note's ⋯, and agrees. */
const unpublish = async () => {
  await chooseInMenu(UNPUBLISH);
  await unpublishButton().click();
};

describe("taking an article down", () => {
  test("says what goes, and takes just that: the folder, and what Kushi wrote in the note", async () => {
    const { server, publishing } = await ready();
    await open(server);
    await published().click();
    await page
      .getByRole("dialog", { name: "已發布" })
      .getByRole("button", { name: UNPUBLISH })
      .click();
    await says(question(), "網址會打不開。");
    await says(question(), `${FOLDER} 會整個刪掉，翻譯也會一起拿掉。Kushi 裡的筆記不受影響。`);
    await says(question(), "GitHub 的歷史紀錄裡還是看得到內容。");
    await expect.element(question().getByRole("button", { name: "取消" })).toHaveFocus();
    await expect.element(question().getByRole("list")).not.toBeInTheDocument();
    await unpublishButton().click();
    await says(notice(), "已取消發布「貓」。網站更新後就會消失。");
    expect(inRepo(publishing)).toEqual([OTHER]);
    expect(await textOn(server, NOTE)).toBe(cleared());
    await expect.element(published()).not.toBeInTheDocument();
    // As any note that was never published.
    await chooseInMenu("發布…");
    await expect.element(publishScreen()).toBeVisible();
  });

  test("取消 leaves all as it was", async () => {
    const { server, publishing } = await ready();
    await open(server);
    // The palette has it once the note is open.
    await expect.element(published()).toBeVisible();
    const letGo = publishing.hold();
    await runInPalette(UNPUBLISH);
    await says(question(), "正在看 repo 裡有什麼…");
    await expect.element(unpublishButton()).toBeDisabled();
    letGo();
    await expect.element(unpublishButton()).toBeEnabled();
    await question().getByRole("button", { name: "取消" }).click();
    await expect.element(question()).not.toBeInTheDocument();
    expect(inRepo(publishing)).toEqual([PLACE, OTHER]);
    expect(await textOn(server, NOTE)).toBe(noteWith());
  });

  test("lists what Kushi did not send there; with more there by then, asks again", async () => {
    const { server, publishing } = await ready();
    publishing.changeInRepo(`${FOLDER}/content.en.md`, "A cat.\n");
    await open(server);
    await chooseInMenu(UNPUBLISH);
    await says(question(), "裡面有 1 個檔案不是 Kushi 送出的，也會一起刪掉：content.en.md");
    publishing.changeInRepo(`${FOLDER}/content.ja.md`, "猫。\n");
    await unpublishButton().click();
    await says(question(), "這個目錄剛剛變了，還沒有刪掉任何東西。");
    await says(question(), "裡面有 2 個檔案不是 Kushi 送出的");
    expect(publishing.repo().size).toBe(4);
    await unpublishButton().click();
    await says(notice(), "已取消發布「貓」。");
    expect(inRepo(publishing)).toEqual([OTHER]);
  });

  test("with no record of what was sent, lists all there is", async () => {
    const { server, publishing } = await ready();
    publishing.forgetSent();
    await open(server);
    await chooseInMenu(UNPUBLISH);
    await says(question(), "Kushi 沒有上次送出的紀錄。這 1 個檔案都會刪掉：content.md");
    expect(publishing.repo().size).toBe(2);
  });

  test("gone from the repo already, it says that, clears the note, and leaves the rest there", async () => {
    const { server, publishing } = await ready();
    publishing.changeInRepo(PLACE, undefined);
    const rest = `${FOLDER}/kitten/content.md`;
    publishing.changeInRepo(rest, "小貓。\n");
    await open(server);
    await chooseInMenu(UNPUBLISH);
    await says(question(), `${REPO} 的 ${FOLDER} 裡沒有這篇文章，可能被刪掉或搬走了`);
    await says(question(), "取消發布不會動到 repo");
    await unpublishButton().click();
    await says(notice(), "已取消發布「貓」。");
    expect(inRepo(publishing)).toEqual([rest, OTHER]);
    expect(await textOn(server, NOTE)).toBe(cleared());
  });

  test("what is typed meanwhile stays", async () => {
    const { server, publishing } = await ready();
    const { clock } = await open(server);
    await chooseInMenu(UNPUBLISH);
    await expect.element(unpublishButton()).toBeEnabled();
    const letGo = publishing.hold();
    await unpublishButton().click();
    await says(notice(), "正在取消發布「貓」…");
    await menuButton().click();
    await expect.element(page.getByText("正在更新或取消發布這篇文章")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(page.getByRole("textbox").getByText("牠叫小黑。"));
    await userEvent.keyboard("{End}喵");
    letGo();
    await expect.poll(() => inRepo(publishing)).toEqual([OTHER]);
    clock.advance(2000);
    await expect
      .poll(() => textOn(server, NOTE), { timeout: 5000 })
      .toBe(cleared("# 貓\n\n牠叫小黑。喵\n"));
  });

  test("offline it is off, and says why", async () => {
    const { server } = await ready();
    await open(server);
    await expect.element(published()).toBeVisible();
    server.setOffline(true);
    window.dispatchEvent(new Event("offline"));
    await published().click();
    const details = page.getByRole("dialog", { name: "已發布" });
    await expect.element(details.getByRole("button", { name: UNPUBLISH })).toBeDisabled();
    await says(details, "離線時無法取消發布");
    await userEvent.keyboard("{Escape}");
    await menuButton().click();
    await expect
      .element(page.getByRole("menuitem", { name: UNPUBLISH }))
      .toHaveAttribute("aria-disabled", "true");
  });

  test("on a server from before it, it does not show", async () => {
    const { server, publishing } = await ready();
    publishing.becomeOlderThanUnpublishing();
    await open(server);
    await published().click();
    await expect.element(page.getByRole("button", { name: "複製網址" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: UNPUBLISH })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await menuButton().click();
    await expect.element(page.getByRole("menuitem", { name: "更新網站上的文章…" })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: UNPUBLISH })).not.toBeInTheDocument();
  });

  test("on a phone, from the note's menu; going back closes the question and changes nothing", async () => {
    await showOnPhone();
    const { server, publishing } = await ready();
    const { router } = await open(server);
    await chooseInMenu(UNPUBLISH);
    await expect.element(unpublishButton()).toBeEnabled();
    router.history.back();
    await expect.element(question()).not.toBeInTheDocument();
    await expect.element(menuButton()).toBeVisible();
    expect(inRepo(publishing)).toEqual([PLACE, OTHER]);
    await unpublish();
    await says(notice(), "已取消發布「貓」。");
    expect(inRepo(publishing)).toEqual([OTHER]);
  });
});

describe("deleting a note that is published", () => {
  const STAYS = "文章還會留在網站上。要從網站拿掉，先取消發布再刪除。";
  const dialog = () => page.getByRole("dialog");
  const FILES = { "寫作/狗.md": noteWith("# 狗\n"), "寫作/草稿.md": "草稿。\n" };

  test("from its menu, it says that the article stays, and can be deleted", async () => {
    const { server, publishing } = await ready();
    await open(server);
    await chooseInMenu("刪除");
    await says(dialog(), STAYS);
    await dialogButton("刪除").click();
    await expect.poll(async () => (await server.vault("筆記庫").read(PATH))._tag).toBe("Err");
    expect(inRepo(publishing)).toEqual([PLACE, OTHER]);
  });

  test("on a phone too", async () => {
    await showOnPhone();
    const { server } = await ready();
    await open(server);
    await chooseInMenu("刪除");
    await says(dialog(), STAYS);
    await expect.element(dialogButton("刪除")).toBeEnabled();
  });

  test("in the file tree, a closed note, and a folder with the published ones listed", async () => {
    showFileTreeIn("筆記庫");
    const { server } = await ready({ ...FILES, "想法.md": "想法。\n" });
    await visit(server, "/n/想法.md");
    await askToDelete("寫作");
    await says(
      dialog(),
      "裡面有 2 篇筆記已經發布，文章還會留在網站上。要從網站拿掉，先取消發布再刪除。",
    );
    expect(Array.from(dialog().element().querySelectorAll("li"), (li) => li.textContent)).toEqual(
      expect.arrayContaining(["寫作/狗", "寫作/貓"]),
    );
    await dialogButton("取消").click();
    await page.getByRole("treeitem", { name: "寫作", exact: true }).click();
    await askToDelete("狗");
    await says(dialog(), STAYS);
    await dialogButton("取消").click();
    await askToDelete("草稿");
    await expect.element(dialogButton("刪除")).toBeEnabled();
    expect(dialog().element().textContent).not.toContain("網站");
  });

  test("when the server does not say, the closed ones are read together", async () => {
    showFileTreeIn("筆記庫");
    const { server, publishing } = await ready({ ...FILES, "想法.md": "想法。\n" });
    await visit(server, "/n/想法.md");
    publishing.failReads(true);
    const isInside = (path: string) => path.startsWith("寫作/");
    const before = server.reads().filter(isInside);
    await askToDelete("寫作");
    await says(dialog(), "裡面有 2 篇筆記已經發布");
    expect(server.reads().filter(isInside)).toEqual(before);
    expect(server.batchReads().flat()).toEqual(
      expect.arrayContaining([NOTE, "寫作/狗.md", "寫作/草稿.md"]),
    );
  });

  test("offline, it says what this device has of it", async () => {
    const { server } = await ready();
    const device = newDevice();
    await visit(server, `/n/${NOTE}`, { device });
    await expect.element(published()).toBeVisible();
    server.setOffline(true);
    window.dispatchEvent(new Event("offline"));
    await chooseInMenu("刪除");
    await says(dialog(), "文章還會留在網站上。");
  });

  test("where the server cannot take it down, it does not say to do that", async () => {
    const { server, publishing } = await ready();
    publishing.becomeOlderThanUnpublishing();
    await open(server);
    await expect.element(published()).toBeVisible();
    await chooseInMenu("刪除");
    await says(dialog(), "文章還會留在網站上。");
    expect(dialog().element().textContent).not.toContain("先取消發布");
  });
});
