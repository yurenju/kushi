// Publishing (發布) a note: the publish screen, what comes of it, and a note
// that is published. What is set for it: publishing-settings.test.tsx.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { settingsPath } from "@kushi/core/core/settings/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import type { FakeKushiServer } from "../adapters/fake-kushi-server.ts";
import { forgetDevices, newDevice, visit } from "./events/testing.ts";
import {
  chooseInMenu,
  NOTE,
  PLACE,
  publishingServer,
  publishScreen,
  says,
  SET_UP,
  textOn,
  ADDRESS,
} from "./publishing/testing.ts";
import { renderApp, showOnComputer, showOnPhone, unmountApps } from "./testing.tsx";

afterEach(async () => {
  unmountApps();
  await showOnComputer();
  await forgetDevices();
});

const TEXT = "---\ntags: 私人\n---\n# 我的貓\n\n牠叫 [[小黑]]。\n";
const OPEN = `/n/${NOTE}`;
const PATH = notePath(NOTE);

/** Writes the note as another device would. */
const writeElsewhere = async (server: FakeKushiServer, text: string, path = PATH) => {
  const read = await server.vault("筆記庫").read(path);
  if (read._tag === "Err") return panic("no such note");
  return server.vault("筆記庫").asDevice("手機").write(path, encodeUtf8(text), read.value.version);
};
const nameBox = () => publishScreen().getByLabelText("英文名稱");
const publishButton = () => publishScreen().getByRole("button", { name: "發布", exact: true });
const preview = () => publishScreen().getByRole("region", { name: "會公開的內容" });
const notice = () => page.getByRole("status", { name: "通知" });
const publishedButton = () => page.getByRole("button", { name: "已發布" });
const menuButton = () => page.getByRole("button", { name: "這篇筆記的選單" });
const menuItem = () => page.getByRole("menuitem", { name: "發布…" });
const editor = () =>
  document.querySelector<HTMLElement>(".kushi-editor-text") ?? panic("no editor");

/** Opens the publish screen, and names the article. */
const fillIn = async (name = "cat") => {
  await chooseInMenu("發布…");
  await nameBox().fill(name);
};

describe("on a computer", () => {
  test("shows all that will be public, publishes just that, and the note is published", async () => {
    const { server, publishing } = publishingServer({ [NOTE]: TEXT });
    await visit(server, OPEN);
    await chooseInMenu("發布…");
    await expect.element(nameBox()).toHaveFocus();
    await expect.element(publishButton()).toBeDisabled();
    await says(publishScreen(), "https://blog.example/posts/2026-12-23_<英文名稱>");
    await nameBox().fill("Cat");
    await says(publishScreen(), "只能用小寫英文、數字和「-」。");
    await expect.element(publishButton()).toBeDisabled();
    await nameBox().fill("cat");
    await says(publishScreen(), ADDRESS);
    await says(publishScreen(), PLACE);
    await publishScreen().getByRole("radio", { name: "life" }).click();
    await publishScreen().getByLabelText("title").fill("貓的事");
    await says(publishScreen(), "有 1 個屬性不會公開：tags");
    await says(publishScreen(), "有 1 個筆記連結在網站上打不開，會變成一般文字：小黑");
    const seen = document.querySelector(".publish-preview pre")?.textContent;
    expect(seen).toBe(
      "---\ntitle: 貓的事\ndate: 2026-12-23\ncategories:\n  - life\n---\n\n牠叫 小黑。\n",
    );
    await publishButton().click();
    await says(notice(), "已發布「貓」。");
    expect([...publishing.repo()]).toEqual([[PLACE, seen]]);
    expect(await textOn(server, NOTE)).toBe(
      `---\ntags: 私人\ntitle: 貓的事\ndate: 2026-12-23\ncategories:\n  - life\npublished: ${ADDRESS}\npublished_to: ${PLACE}\n---\n# 我的貓\n\n牠叫 [[小黑]]。\n`,
    );
    await publishedButton().click();
    const details = page.getByRole("dialog", { name: "已發布" });
    await says(details, ADDRESS);
    await expect.element(details.getByRole("button", { name: "打開文章" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await menuButton().click();
    await expect.element(page.getByRole("menuitem", { name: "改名" })).toBeVisible();
    await expect.element(menuItem()).not.toBeInTheDocument();
  });

  test("says why a note cannot be sent", async () => {
    const { server } = publishingServer({
      [NOTE]: "---\ntitle:\ncategories: {a: 1}\n---\n![[貓.webp]]\n",
    });
    await visit(server, OPEN);
    await fillIn();
    await says(publishScreen(), "這篇筆記有 1 張筆記庫裡的圖片，Kushi 還不能發布圖片：貓.webp");
    await says(publishScreen(), "讀不懂筆記的屬性「categories」");
    await publishScreen().getByLabelText("title").fill("");
    await says(publishScreen(), "這一項要填。");
    await expect.element(publishButton()).toBeDisabled();
  });

  test("whose answer got lost, a note is not published twice", async () => {
    const { server, publishing } = publishingServer({ [NOTE]: TEXT });
    publishing.failNext("lost");
    await visit(server, OPEN);
    await fillIn();
    await publishButton().click();
    await says(notice(), "Kushi 伺服器沒有回答「貓」發布了沒有。");
    await notice().getByRole("button", { name: "再試一次" }).click();
    await expect.element(nameBox()).toHaveValue("cat");
    await publishButton().click();
    await says(notice(), "「貓」上一次就發布成功了");
    await expect.element(publishedButton()).toBeVisible();
    expect([...publishing.repo().keys()]).toEqual([PLACE]);
  });

  test.each([
    ["protected", "這個分支在 GitHub 上有保護"],
    ["noWriting", "這把 GitHub 金鑰沒有寫入權限"],
    ["unreachable", "Kushi 伺服器連不到 GitHub。"],
    ["taken", "repo 的那個位置已經有檔案了"],
    ["limited", "GitHub 收到太多要求"],
  ] as const)("told %s, says so and that nothing changed", async (problem, said) => {
    const { server, publishing } = publishingServer({ [NOTE]: TEXT });
    publishing.failNext(problem);
    await visit(server, OPEN);
    await fillIn();
    await publishButton().click();
    await says(notice(), said);
    await says(notice(), "筆記和網站都沒有變。");
    expect(await textOn(server, NOTE)).toBe(TEXT);
  });

  test("with a token GitHub does not take, leads to where it is set", async () => {
    const { server, publishing } = publishingServer({ [NOTE]: TEXT });
    publishing.failNext("tokenRefused");
    await visit(server, OPEN);
    await fillIn();
    await publishButton().click();
    await says(notice(), "GitHub 不接受這把金鑰，可能過期了。");
    await notice().getByRole("button", { name: "打開設定" }).click();
    await expect.element(page.getByRole("heading", { name: "發布", exact: true })).toHaveFocus();
  });

  test("goes on under what is typed meanwhile, which keeps its place", async () => {
    const { server, publishing } = publishingServer({ [NOTE]: TEXT });
    const letGo = publishing.hold();
    const { clock } = await visit(server, OPEN);
    await fillIn();
    await publishButton().click();
    await says(notice(), "正在發布「貓」…");
    await menuButton().click();
    await expect.element(menuItem()).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(page.getByRole("textbox").getByText(/牠叫/));
    await userEvent.keyboard("{End}還有");
    letGo();
    await expect.poll(() => textOn(server, NOTE)).toContain("published_to");
    clock.advance(2000);
    // Not in sight while writing (沉浸).
    await expect.element(publishedButton()).toBeInTheDocument();
    await userEvent.keyboard("小白");
    await expect.poll(() => editor().textContent).toContain("。還有小白");
    clock.advance(2000);
    await expect.poll(() => textOn(server, NOTE)).toContain("[[小黑]]。還有小白\n");
    expect(await textOn(server, NOTE)).toContain(`published: ${ADDRESS}`);
    // No conflict copy was made of the two.
    const files = await server.vault("筆記庫").list();
    expect(files._tag === "Ok" && files.value.entries.map(({ path }) => path)).toEqual(
      expect.not.arrayContaining([expect.stringContaining("衝突")]),
    );
  });

  test("shows a change made elsewhere as it comes, and closes when the note goes", async () => {
    const { server } = publishingServer({ [NOTE]: TEXT });
    await visit(server, OPEN);
    await fillIn();
    await writeElsewhere(server, `${TEXT}\n在手機寫的\n`);
    await says(preview(), "在手機寫的");
    await expect.element(publishScreen().getByText(/這篇筆記剛剛在別的地方被改過/)).toBeVisible();
    const phone = server.vault("筆記庫").asDevice("手機");
    await phone.move(PATH, notePath("歸檔/貓.md"), { links: "keep" });
    await expect.element(publishScreen()).not.toBeInTheDocument();
  });

  test("whose settings changed elsewhere, shows it anew before it is sent", async () => {
    const { server, publishing } = publishingServer({ [NOTE]: TEXT });
    await visit(server, OPEN);
    await fillIn();
    const letGo = publishing.hold();
    await publishButton().click();
    await writeElsewhere(
      server,
      (await textOn(server, settingsPath)).replace("src/posts", "content"),
      settingsPath,
    );
    letGo();
    await says(notice(), "筆記或設定又被改過，要先再看一次。");
    expect(publishing.repo().size).toBe(0);
    await notice().getByRole("button", { name: "再試一次" }).click();
    await says(publishScreen(), "content/2026/2026-12-23_cat");
    await publishButton().click();
    await expect.element(publishedButton()).toBeVisible();
  });

  test("a note published and moved since stays so; an address that is none cannot be opened", async () => {
    const { server } = publishingServer({
      "歸檔/舊的貓.md": `---\npublished: javascript:alert(1)\npublished_to: ${PLACE}\n---\n`,
    });
    await visit(server, "/n/歸檔/舊的貓.md");
    await publishedButton().click();
    const details = page.getByRole("dialog", { name: "已發布" });
    await says(details, `筆記裡沒有網址。檔案在 ${PLACE}。`);
    await expect.element(details.getByRole("button")).not.toBeInTheDocument();
  });
});

describe("where it cannot be done", () => {
  test("not set up, leads to the settings", async () => {
    const { server } = publishingServer(
      { [NOTE]: TEXT },
      { settings: { ...SET_UP, url: "" }, token: null },
    );
    await visit(server, OPEN);
    await chooseInMenu("發布…");
    await expect.element(page.getByRole("heading", { name: "發布", exact: true })).toHaveFocus();
    const bar = page.getByRole("banner").element().getBoundingClientRect();
    await expect
      .poll(() => {
        const heading = page.getByRole("heading", { name: "發布", exact: true }).element();
        return heading.getBoundingClientRect().top - bar.bottom;
      })
      .toSatisfy((gap: number) => gap >= 0 && gap < 60);
  });

  test("offline, it is off and says why, also when Kushi starts so", async () => {
    const { server } = publishingServer({ [NOTE]: TEXT });
    const device = newDevice();
    await visit(server, OPEN, { device });
    await menuButton().click();
    await expect.element(menuItem()).not.toHaveAttribute("aria-disabled");
    unmountApps();
    server.setOffline(true);
    await visit(server, OPEN, { device });
    await menuButton().click();
    await expect.element(menuItem()).toHaveAttribute("aria-disabled", "true");
    await expect.element(page.getByText("離線時無法發布")).toBeVisible();
  });

  test("on a server from before it, nothing of it shows", async () => {
    const { server } = publishingServer({
      [NOTE]: `---\npublished: ${ADDRESS}\npublished_to: ${PLACE}\n---\n`,
    });
    server.givePublishing(undefined);
    await visit(server, OPEN);
    await menuButton().click();
    await expect.element(page.getByRole("menuitem", { name: "改名" })).toBeVisible();
    await expect.element(menuItem()).not.toBeInTheDocument();
    await expect.element(publishedButton()).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("{ControlOrMeta>}p{/ControlOrMeta}");
    await userEvent.keyboard("發布");
    await expect.element(page.getByRole("option", { name: "發布…" })).not.toBeInTheDocument();
  });

  test("in a folder on this computer, nothing of it shows", async () => {
    const files = { [NOTE]: `---\npublished: ${ADDRESS}\npublished_to: ${PLACE}\n---\n` };
    const vault = createMemoryVault({ name: "筆記庫", files });
    await renderApp(OPEN, fakeVaultSource({ start: { _tag: "Ready", vault } }));
    await menuButton().click();
    await expect.element(page.getByRole("menuitem", { name: "改名" })).toBeVisible();
    await expect.element(menuItem()).not.toBeInTheDocument();
    await expect.element(publishedButton()).not.toBeInTheDocument();
  });

  test("a canvas has none", async () => {
    const { server } = publishingServer({ "板.canvas": '{"nodes":[],"edges":[]}' });
    await visit(server, "/n/板.canvas");
    await page.getByRole("button", { name: "這個 Canvas 的選單" }).click();
    await expect.element(page.getByRole("menuitem", { name: "刪除" })).toBeVisible();
    await expect.element(menuItem()).not.toBeInTheDocument();
  });
});

test("on a phone, all of it from the note's menu", async () => {
  await showOnPhone();
  const { server, publishing } = publishingServer({ [NOTE]: TEXT });
  await visit(server, OPEN);
  await fillIn();
  await says(preview(), "牠叫 小黑。");
  await publishButton().click();
  await says(notice(), "已發布「貓」。");
  expect([...publishing.repo().keys()]).toEqual([PLACE]);
  await expect.element(publishedButton()).not.toBeInTheDocument();
  await menuButton().click();
  const sheet = page.getByRole("dialog", { name: "這篇筆記的選單" });
  await says(sheet, ADDRESS);
  await expect.element(sheet.getByRole("menuitem", { name: "打開文章" })).toBeVisible();
  await expect.element(sheet.getByRole("menuitem", { name: "複製網址" })).toBeVisible();
});
