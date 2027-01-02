// 發布 on the settings page: all there is to set for publishing a note.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { noPublishing } from "@kushi/core/core/publishing/index.ts";
import { ADDRESS, NOTE, PLACE, REPO } from "@kushi/core/workflows/publishing/publishing-testing.ts";
import { forgetDevices, visit } from "./events/testing.ts";
import {
  chooseInMenu,
  publishingServer,
  publishScreen,
  says,
  textOn,
} from "./publishing/testing.ts";
import { showOnComputer, showOnPhone, unmountApps } from "./testing.tsx";

afterEach(async () => {
  unmountApps();
  await showOnComputer();
  await forgetDevices();
});

const SETTINGS = ".kushi/settings.json";
const TOKEN = "made-up-token";

const heading = () => page.getByRole("heading", { name: "發布", exact: true });
const section = () => page.getByRole("region", { name: "發布", exact: true });
const dialog = () => page.getByRole("dialog");
const field = (name: string) => dialog().getByLabelText(name, { exact: true });
const button = (name: string) => dialog().getByRole("button", { name, exact: true });
/** Opens the dialog of the setting `name`. */
const open = (name: RegExp) => section().getByRole("button", { name }).click();
const save = async () => {
  await button("存起來").click();
  await expect.element(dialog()).not.toBeInTheDocument();
};

test.each(["computer", "phone"])("from nothing set, on a %s, to a published note", async (on) => {
  if (on === "phone") await showOnPhone();
  const { server, publishing } = publishingServer(
    { [NOTE]: "牠叫小黑。\n" },
    { settings: noPublishing, token: null },
  );
  const { router } = await visit(server, "/settings");
  await expect.element(section().getByRole("button", { name: /^GitHub 金鑰/ })).toBeDisabled();

  await open(/^發布到哪裡/);
  await field("GitHub repo").fill("example-user");
  await says(dialog(), "寫成 owner/name，和 repo 網址裡的一樣。");
  await expect.element(button("存起來")).toBeDisabled();
  await field("GitHub repo").fill(REPO);
  await expect.element(field("分支")).toHaveValue("main");
  await save();

  await open(/^GitHub 金鑰/);
  const link = dialog().getByRole("link", { name: "到 GitHub 建立一把金鑰" });
  expect(link.element().getAttribute("href")).toContain("target_name=example-user");
  await field("金鑰").fill(TOKEN);
  publishing.failNext("noWriting");
  await button("存起來").click();
  await says(
    dialog(),
    "這把 GitHub 金鑰沒有寫入權限，要有「Contents: Read and write」。金鑰沒有存進去。",
  );
  await save();
  await says(section(), "2027年12月30日到期");
  expect(document.body.innerHTML).not.toContain(TOKEN);
  expect(publishing.asked()).toEqual([
    { repo: REPO, branch: "main", token: TOKEN },
    { repo: REPO, branch: "main", token: TOKEN },
  ]);

  await open(/^文章的位置/);
  await field("文章的位置").fill("src/posts/content.md");
  await says(dialog(), "目錄裡要有 {name}，每篇文章才有自己的目錄。");
  await field("文章的位置").fill("../{name}/content.md");
  await says(dialog(), "寫 repo 裡的路徑");
  await field("文章的位置").fill("src/posts/{year}/{date}_{name}/content.md");
  await says(dialog(), "例如 src/posts/2026/2026-12-23_my-article/content.md");
  await save();

  await open(/^網址/);
  await field("網址").fill("javascript:alert(1)");
  await says(dialog(), "寫完整的網址，從 https:// 開始。");
  await field("網址").fill("https://blog.example/posts/{date}_{name}");
  await save();

  await open(/^新增屬性/);
  await field("名稱").fill("title");
  await dialog().getByRole("radio", { name: "發布時填" }).click();
  await field("先帶入").fill("{title}");
  await says(dialog(), "title: 我的文章");
  await save();
  await open(/^新增屬性/);
  await field("名稱").fill("title");
  await says(dialog(), "已經有同名的屬性。");
  await field("名稱").fill("published");
  await says(dialog(), "這個名稱 Kushi 自己要用，換一個。");
  await field("名稱").fill("categories");
  await dialog().getByRole("radio", { name: "發布時選" }).click();
  await expect.element(button("存起來")).toBeDisabled();
  await field("新的選項").fill("tech");
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard("life");
  await button("加入").click();
  await dialog().getByRole("checkbox", { name: "寫成清單" }).click();
  await says(dialog(), "categories:\n  - tech");
  await save();
  await says(section(), "發布時選：tech、life");

  await expect.poll(() => textOn(server, SETTINGS)).toContain("life");
  expect(JSON.parse(await textOn(server, SETTINGS))).toMatchObject({
    publishing: {
      repo: REPO,
      branch: "main",
      path: "src/posts/{year}/{date}_{name}/content.md",
      url: "https://blog.example/posts/{date}_{name}",
      properties: [
        { name: "title", from: "typed", value: "{title}" },
        { name: "categories", from: "choice", options: ["tech", "life"], list: true },
      ],
    },
  });
  expect(await textOn(server, SETTINGS)).not.toContain(TOKEN);

  await router.navigate({ to: "/n/$", params: { _splat: NOTE } });
  await chooseInMenu("發布…");
  await publishScreen().getByLabelText("英文名稱").fill("cat");
  await publishScreen().getByRole("button", { name: "發布", exact: true }).click();
  await says(page.getByRole("status", { name: "通知" }), "已發布「貓」。");
  expect(publishing.repo().get(PLACE)).toBe(
    "---\ntitle: 貓\ncategories:\n  - tech\n---\n\n牠叫小黑。\n",
  );
  expect(await textOn(server, NOTE)).toContain(ADDRESS);
});

test("changes and deletes a property, the others as they were", async () => {
  const { server } = publishingServer({});
  await visit(server, "/settings");
  await open(/^date/);
  await field("名稱").fill("created");
  await field("值").fill("{year}");
  await save();
  await open(/^categories/);
  await button("拿掉tech").click();
  await save();
  await open(/^title/);
  await button("刪除屬性").click();
  await expect.element(section().getByRole("button", { name: /^title/ })).not.toBeInTheDocument();
  await expect.poll(() => textOn(server, SETTINGS)).not.toContain("title");
  expect(JSON.parse(await textOn(server, SETTINGS))).toMatchObject({
    publishing: {
      properties: [
        { name: "created", from: "auto", value: "{year}" },
        { name: "categories", from: "choice", options: ["life"] },
      ],
    },
  });
});

test("says that the token is for another repo; deleted, there is none", async () => {
  const { server } = publishingServer({}, { token: { repo: "example-user/old" } });
  await visit(server, "/settings");
  await says(section(), "這把金鑰是 example-user/old 的，要為上面的 repo 重新設定。");
  await open(/^GitHub 金鑰/);
  await button("刪除金鑰").click();
  await expect
    .element(section().getByRole("button", { name: /GitHub 金鑰 還沒設定/ }))
    .toBeVisible();
});

test("a token that could not be deleted is still there, and it says why", async () => {
  const { server, publishing } = publishingServer({});
  await visit(server, "/settings");
  publishing.failNext("unreachable");
  await open(/^GitHub 金鑰/);
  await button("刪除金鑰").click();
  await says(dialog(), "金鑰沒有刪掉。");
  await button("刪除金鑰").click();
  await expect
    .element(section().getByRole("button", { name: /GitHub 金鑰 還沒設定/ }))
    .toBeVisible();
});

test("1Password is kept out of the repo's box, not out of the token's", async () => {
  const { server } = publishingServer({}, { token: null });
  await visit(server, "/settings");
  await open(/^GitHub 金鑰/);
  await expect.element(field("金鑰")).not.toHaveAttribute("data-1p-ignore");
  await button("取消").click();
  await open(/^發布到哪裡/);
  await expect.element(dialog().getByRole("textbox").first()).toHaveAttribute("data-1p-ignore");
});

test("a token given up while it is checked is not stored", async () => {
  const { server, publishing } = publishingServer({}, { token: null });
  await visit(server, "/settings");
  const letGo = publishing.hold();
  await open(/^GitHub 金鑰/);
  await field("金鑰").fill(TOKEN);
  await button("存起來").click();
  await expect.poll(() => publishing.asked().length).toBe(1);
  await button("取消").click();
  await expect.element(dialog()).not.toBeInTheDocument();
  letGo();
  await expect.poll(() => publishing.givenUp()).toBe(1);
  expect(publishing.token()).toBe(null);
  await expect
    .element(section().getByRole("button", { name: /GitHub 金鑰 還沒設定/ }))
    .toBeVisible();
});

test("Enter in a box of several lines saves, and puts nothing in it", async () => {
  const { server } = publishingServer({});
  await visit(server, "/settings");
  await open(/^文章的位置/);
  await field("文章的位置").fill("content/{name}/index.md");
  await userEvent.keyboard("{Enter}");
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect.poll(() => textOn(server, SETTINGS)).toContain('"content/{name}/index.md"');
});

test("is not there on a server from before it", async () => {
  const { server } = publishingServer({});
  server.givePublishing(undefined);
  await visit(server, "/settings");
  await expect.element(page.getByRole("heading", { name: "任務的目錄" })).toBeVisible();
  await expect.element(heading()).not.toBeInTheDocument();
});
