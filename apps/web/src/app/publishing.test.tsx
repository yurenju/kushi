// Publishing (發布) a note: the publish screen, what comes of it, and a note
// that is published. What is set for it: publishing-settings.test.tsx.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { settingsPath } from "@kushi/core/core/settings/index.ts";
import { MAX_IMAGE_BYTES, MAX_IMAGES } from "@kushi/core/core/publishing/index.ts";
import { COFFEE_BEANS_JPG, COFFEE_CUP_PNG } from "@kushi/core/core/vault/sample-images.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { sha256Hex } from "../adapters/sha256.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import type { FakeKushiServer } from "../adapters/fake-kushi-server.ts";
import { forgetDevices, newDevice, visit } from "./events/testing.ts";
import {
  chooseInMenu,
  notice,
  NOTE,
  PLACE,
  publishingServer,
  publishScreen,
  says,
  SET_UP,
  textOn,
  ADDRESS,
} from "./publishing/testing.ts";
import { renderApp, runInPalette, showOnComputer, showOnPhone, unmountApps } from "./testing.tsx";

afterEach(async () => {
  vi.restoreAllMocks();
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
const syncShown = () => document.querySelector<HTMLElement>(".app-shell")?.dataset["sync"];
/** The properties shown to become public, each as `name: value`. */
const propertiesSeen = () =>
  Array.from(
    document.querySelectorAll(".article-properties > div"),
    (row) =>
      `${row.querySelector("dt")?.textContent}: ${Array.from(row.querySelectorAll("dd"), ({ textContent }) => textContent).join(", ")}`,
  );
/** The article's text as it can be read: what is folded away is not in it. */
const articleSeen = () => document.querySelector<HTMLElement>(".article-text")?.innerText.trim();
/** Has the clipboard take what is written to it, or refuse; gives what it took. */
const fakeClipboard = ({ refuses }: { readonly refuses: boolean }) => {
  const written: string[] = [];
  vi.spyOn(navigator.clipboard, "writeText").mockImplementation(async (text) => {
    if (refuses) return Promise.reject(new DOMException("refused", "NotAllowedError"));
    written.push(text);
  });
  return written;
};
const publishedButton = () => page.getByRole("button", { name: "已發布" });
const changedButton = () => page.getByRole("button", { name: "有修改還沒更新" });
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
    await expect
      .poll(() => propertiesSeen())
      .toEqual(["title: 貓的事", "date: 2026-12-23", "categories: life"]);
    expect(articleSeen()).toBe("牠叫 小黑。");
    await publishButton().click();
    await says(notice(), "已發布「貓」。");
    expect([...publishing.repo()]).toEqual([
      [PLACE, "---\ntitle: 貓的事\ndate: 2026-12-23\ncategories:\n  - life\n---\n\n牠叫 小黑。\n"],
    ]);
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

  test("shows the article as it reads, with nothing that is sent out of sight", async () => {
    const { server } = publishingServer({
      [NOTE]: `# 我的貓

## 牠的名字

- 小黑
- [照片](https://photos.example/cat)

> [!note]- 折起來的
> 牠的祕密

<!-- 給自己看的 -->
`,
    });
    await visit(server, OPEN);
    await fillIn();
    await expect
      .poll(() => articleSeen()?.split(/\s*\n\s*/))
      .toEqual(["牠的名字", "小黑", "照片", "折起來的", "牠的祕密", "<!-- 給自己看的 -->"]);
    await expect.poll(() => propertiesSeen()[0]).toBe("title: 我的貓");
  });

  test("says why a note cannot be sent", async () => {
    const { server } = publishingServer({
      [NOTE]: "---\ntitle:\ncategories: {a: 1}\n---\n![[貓.webp]]\n",
    });
    await visit(server, OPEN);
    await fillIn();
    await says(publishScreen(), "找不到 1 張圖片，現在還不能發布：貓.webp。");
    await says(publishScreen(), "讀不懂筆記的屬性「categories」");
    await publishScreen().getByLabelText("title").fill("");
    await says(publishScreen(), "這一項要填。");
    await expect.element(publishButton()).toBeDisabled();
  });

  test("says what is wrong with a note's own address, and with files it names in ways of its own", async () => {
    const { server } = publishingServer({
      [NOTE]: '---\npublished: false\n---\n# 貓 ![[貓.webp]]\n\n<img src="狗.png">\n',
    });
    await visit(server, OPEN);
    await fillIn();
    await says(publishScreen(), "筆記的屬性「published」已經有別的內容，不是網址");
    await says(publishScreen(), "標題裡有 1 張圖片，放在那裡無法發布：貓.webp。");
    await says(publishScreen(), "狗.png。圖片請寫成 ![[…]]，連結請寫成 [[…]]。");
    await expect.element(publishButton()).toBeDisabled();
  });

  describe("with images", () => {
    const CAT = notePath("圖/我的 貓.png");
    const WITH_IMAGES =
      "# 貓\n\n![[我的 貓.png|睡著的貓]]\n\n![杯子](杯子.png)\n\n![[我的 貓.png]]\n";
    const ready = async (text = WITH_IMAGES) => {
      const all = publishingServer({ [NOTE]: text });
      const vault = all.server.vault("筆記庫");
      await vault.create(CAT, COFFEE_CUP_PNG);
      await vault.create(notePath("寫作/杯子.png"), COFFEE_BEANS_JPG);
      return all;
    };
    const figures = () =>
      Array.from(
        document.querySelectorAll(".article-text .kushi-figure"),
        (figure) => figure.querySelector("img")?.naturalWidth ?? figure.textContent,
      );

    test("shows them where they come, and puts them beside the article", async () => {
      const { server, publishing } = await ready();
      await visit(server, OPEN);
      await fillIn();
      await says(publishScreen(), "2 張圖片會一起放上去。");
      await expect
        .poll(() => figures().map((width) => Number(width) > 0))
        .toEqual([true, true, true]);
      const letGo = publishing.hold();
      await publishButton().click();
      await says(notice(), "正在發布「貓」和它的圖片…發布完之前先不要關掉 Kushi。");
      letGo();
      await says(notice(), "已發布「貓」。");
      const folder = PLACE.replace("content.md", "assets");
      expect([...publishing.repo()]).toEqual([
        [
          PLACE,
          expect.stringContaining(
            "\n![睡著的貓](./assets/我的%20貓.png)\n\n![杯子](./assets/杯子.png)\n\n![](./assets/我的%20貓.png)\n",
          ),
        ],
        [`${folder}/我的 貓.png`, await sha256Hex(COFFEE_CUP_PNG)],
        [`${folder}/杯子.png`, await sha256Hex(COFFEE_BEANS_JPG)],
      ]);
    });

    test("one not there is told of in its place too, until it is back", async () => {
      const { server } = await ready("![[我的 貓.png]]\n\n![[小黑.webp]]\n");
      await visit(server, OPEN);
      await fillIn();
      await says(publishScreen(), "找不到 1 張圖片，現在還不能發布：小黑.webp。");
      await says(publishScreen(), "1 張圖片會一起放上去。");
      await expect.poll(() => String(figures()[1])).toContain("小黑.webp");
      await expect.element(publishButton()).toBeDisabled();
      await server.vault("筆記庫").asDevice("手機").create(notePath("小黑.webp"), COFFEE_CUP_PNG);
      await says(publishScreen(), "2 張圖片會一起放上去。");
      await expect.element(publishButton()).toBeEnabled();
      await expect.poll(() => Number(figures()[1]) > 0).toBe(true);
    });

    test("one that is too large is told of", async () => {
      const { server } = await ready("![[大.png]]\n");
      await server.vault("筆記庫").create(notePath("大.png"), new Uint8Array(MAX_IMAGE_BYTES + 1));
      await visit(server, OPEN);
      await fillIn();
      await says(publishScreen(), "有 1 張圖片超過 20 MB，太大了不能發布：大.png。");
      await expect.element(publishButton()).toBeDisabled();
    });

    test("are read a few at a time, and not at all when there are too many", async () => {
      const names = Array.from({ length: MAX_IMAGES + 1 }, (_, index) => `${index}.png`);
      const showing = (count: number) => names.slice(0, count).map((name) => `![[${name}]]\n\n`);
      const { server } = await ready(showing(MAX_IMAGES + 1).join(""));
      const vault = server.vault("筆記庫");
      for (const name of names) await vault.create(notePath(name), COFFEE_CUP_PNG);
      await visit(server, OPEN);
      // The note's own, behind the screen, are read by then.
      await expect.poll(() => editor().querySelectorAll(".kushi-figure img").length).toBe(51);
      const { promise, resolve: letGo } = Promise.withResolvers<void>();
      const asked: string[] = [];
      let [now, most] = [0, 0];
      const { read } = vault;
      vi.spyOn(vault, "read").mockImplementation(async (path) => {
        if (!path.endsWith(".png")) return read(path);
        asked.push(path);
        now += 1;
        most = Math.max(most, now);
        await promise;
        now -= 1;
        return read(path);
      });
      await fillIn();
      await says(publishScreen(), "這篇筆記有 51 張圖片，一篇文章最多 50 張。");
      expect(asked).toEqual([]);
      await writeElsewhere(server, showing(8).join(""));
      await says(publishScreen(), "正在讀取圖片…");
      letGo();
      await says(publishScreen(), "8 張圖片會一起放上去。");
      await expect.poll(() => figures().filter((width) => Number(width) > 0).length).toBe(8);
      expect(asked).toHaveLength(8);
      expect(most).toBeLessThanOrEqual(3);
    });

    test("changed since they were seen, nothing is sent, and they are shown anew", async () => {
      const { server, publishing } = await ready("![[我的 貓.png]]\n");
      const vault = server.vault("筆記庫").asDevice("手機");
      const read = await vault.read(CAT);
      const version = read._tag === "Ok" ? read.value.version : panic("no image");
      await visit(server, OPEN);
      await fillIn();
      await expect.element(publishButton()).toBeEnabled();
      await vault.write(CAT, COFFEE_BEANS_JPG, version);
      await publishButton().click();
      await says(notice(), "看過之後，筆記、圖片或設定又被改過，要先再看一次。");
      expect(publishing.repo().size).toBe(0);
      await notice().getByRole("button", { name: "再試一次" }).click();
      await expect.element(publishButton()).toBeEnabled();
      await publishButton().click();
      await says(notice(), "已發布「貓」。");
      expect([...publishing.repo().values()]).toContain(await sha256Hex(COFFEE_BEANS_JPG));
    });
  });

  test("whose answer got lost, a note is not published twice, whatever it says by then", async () => {
    const { server, publishing } = publishingServer({ [NOTE]: TEXT });
    publishing.failNext("lost");
    await visit(server, OPEN);
    await fillIn();
    await publishButton().click();
    await says(notice(), "Kushi 伺服器沒有回答「貓」送出了沒有。");
    // As it is now, it could not be sent.
    await writeElsewhere(server, `${TEXT}\n![[貓.webp]]\n`);
    await notice().getByRole("button", { name: "再試一次" }).click();
    await says(notice(), "「貓」上一次就發布成功了");
    await expect.element(changedButton()).toBeVisible();
    expect([...publishing.repo().keys()]).toEqual([PLACE]);
  });

  test("published by another device at this moment, says so and not that nothing changed", async () => {
    const { server, publishing } = publishingServer({ [NOTE]: TEXT });
    publishing.failNext("underWay");
    await visit(server, OPEN);
    await fillIn();
    await publishButton().click();
    await says(notice(), "GitHub 正在處理「貓」，一分鐘後再看看。");
    expect(notice().element().textContent).not.toContain("沒有變");
  });

  test("is not held up by a change of another note that the server does not take", async () => {
    const { server, publishing } = publishingServer(
      { [NOTE]: TEXT, "長.md": "很長的\n" },
      { limits: { note: 500, attachment: 10_000, unhashedUpload: 10_000 } },
    );
    const { router, clock } = await visit(server, "/n/長.md");
    await userEvent.click(page.getByRole("textbox").getByText("很長的"));
    server.setOffline(true);
    await userEvent.keyboard("{End}");
    await userEvent.keyboard("長".repeat(200));
    clock.advance(2000);
    await expect.poll(syncShown).toBe("Offline");
    // Something else may have found it offline first: the text itself waits by now.
    await expect
      .poll(() => document.querySelector(".sync-status")?.textContent)
      .toMatch(/^離線 · 1 筆待送/);
    server.setOffline(false);
    window.dispatchEvent(new Event("online"));
    // Too large, it waits here for as long as it is.
    await expect.poll(syncShown).toBe("Syncing");
    await router.navigate({ to: "/n/$", params: { _splat: NOTE } });
    // The mouse moves: the writing is over, and the buttons are back.
    document.dispatchEvent(new MouseEvent("mousemove"));
    await fillIn();
    await publishButton().click();
    await says(notice(), "已發布「貓」。");
    expect([...publishing.repo().keys()]).toEqual([PLACE]);
  });

  test("left since, a note not published is opened again to try again", async () => {
    const { server, publishing } = publishingServer({ [NOTE]: TEXT });
    publishing.failNext("limited");
    const { router } = await visit(server, OPEN);
    await fillIn();
    await publishButton().click();
    await says(notice(), "GitHub 收到太多要求");
    await router.navigate({ to: "/settings" });
    await expect.element(menuButton()).not.toBeInTheDocument();
    await notice().getByRole("button", { name: "再試一次" }).click();
    await expect.element(nameBox()).toHaveValue("cat");
  });

  test.each([
    [false, "已複製網址。"],
    [true, `無法複製網址，請從這裡複製：${ADDRESS}`],
  ])("copies the address and says so, or shows it (refused: %s)", async (refuses, said) => {
    const written = fakeClipboard({ refuses });
    const { server } = publishingServer({ [NOTE]: TEXT });
    await visit(server, OPEN);
    await fillIn();
    await publishButton().click();
    await notice().getByRole("button", { name: "複製網址" }).click();
    await says(notice(), said);
    await publishedButton().click();
    const details = page.getByRole("dialog", { name: "已發布" });
    await details.getByRole("button", { name: "複製網址" }).click();
    await says(notice(), said);
    expect(written).toEqual(refuses ? [] : [ADDRESS, ADDRESS]);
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
    await expect.element(changedButton()).toBeInTheDocument();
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
    await says(notice(), "筆記、圖片或設定又被改過，要先再看一次。");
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
    const buttons = details.getByRole("button").elements();
    expect(buttons.map((button) => button.textContent)).toEqual(["取消發布…"]);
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
  fakeClipboard({ refuses: false });
  await sheet.getByRole("menuitem", { name: "複製網址" }).click();
  await says(notice(), "已複製網址。");
});

test("back from the vault list on a phone, a notice offers nothing that does nothing", async () => {
  await showOnPhone();
  const { server, publishing } = publishingServer({ [NOTE]: TEXT });
  publishing.failNext("limited");
  const { router } = await visit(server, OPEN);
  await fillIn();
  await publishButton().click();
  await says(notice(), "GitHub 收到太多要求");
  await expect.element(notice().getByRole("button", { name: "再試一次" })).toBeVisible();
  await runInPalette("切換筆記庫…");
  await expect.element(page.getByRole("button", { name: "筆記庫", exact: true })).toBeVisible();
  router.history.back();
  await says(notice(), "GitHub 收到太多要求");
  await expect.element(notice().getByRole("button", { name: "關閉" })).toBeVisible();
  await expect.element(notice().getByRole("button", { name: "再試一次" })).not.toBeInTheDocument();
});
