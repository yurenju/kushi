// A note that is published and changed since (有修改還沒更新), and updating (更新)
// its article. Publishing one for the first time: publishing.test.tsx.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { COFFEE_BEANS_JPG, COFFEE_CUP_PNG } from "@kushi/core/core/vault/sample-images.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import type { FakePublishing } from "@kushi/core/workflows/publishing/fake-publishing.ts";
import { ADDRESS, NOTE, PLACE, REPO } from "@kushi/core/workflows/publishing/publishing-testing.ts";
import type { FakeKushiServer } from "../adapters/fake-kushi-server.ts";
import { sha256Hex } from "../adapters/sha256.ts";
import { forgetDevices, newDevice, visit } from "./events/testing.ts";
import { chooseInMenu, notice, publishingServer, says, textOn } from "./publishing/testing.ts";
import { comeBack, showOnComputer, showOnPhone, unmountApps } from "./testing.tsx";

afterEach(async () => {
  vi.restoreAllMocks();
  unmountApps();
  await showOnComputer();
  await forgetDevices();
});

const UPDATE = "更新網站上的文章…";
const PATH = notePath(NOTE);
const CHANGED = "有修改還沒更新";
/** What the site shows of it, and what only the note has. */
const SHOWN = "title: 貓\ndate: 2026-12-20\ncategories:\n  - life\n";
const OWN = `published: ${ADDRESS}\npublished_to: ${PLACE}\n`;
const noteWith = (body: string, shown = SHOWN) => `---\n${shown}${OWN}---\n# 貓\n\n${body}`;
const articleWith = (body: string, shown = SHOWN) => `---\n${shown}---\n\n${body}`;
const WAS = "牠叫小黑。\n";
const IS = "牠叫小白。\n";

/** The vault with a note whose article was sent when it said `sent`, and that says `now`. */
const ready = async ({
  now = IS,
  sent = WAS,
  at = NOTE,
  images = {},
  ...more
}: {
  readonly now?: string;
  readonly sent?: string;
  readonly at?: string;
  readonly images?: Readonly<Record<string, string>>;
} & NonNullable<Parameters<typeof publishingServer>[1]> = {}) => {
  const all = publishingServer({ [at]: noteWith(now) }, more);
  const first = { day: "2026-12-20", name: "cat" };
  await all.publishing.sentBefore({ [PLACE]: articleWith(sent), ...images }, first);
  return all;
};
const open = (server: FakeKushiServer, at = NOTE) => visit(server, `/n/${at}`);

const writeElsewhere = async (server: FakeKushiServer, text: string, path = PATH) => {
  const read = await server.vault("筆記庫").read(path);
  if (read._tag === "Err") return panic("no such note");
  return server.vault("筆記庫").asDevice("手機").write(path, encodeUtf8(text), read.value.version);
};

const state = (name: string) => page.getByRole("button", { name, exact: true });
const screen = () => page.getByRole("dialog", { name: "更新網站上的文章", exact: true });
const updateButton = () => screen().getByRole("button", { name: "更新", exact: true });
const question = () => page.getByRole("dialog", { name: "要蓋掉 GitHub 上的「貓」嗎？" });
const menuButton = () => page.getByRole("button", { name: "這篇筆記的選單" });
const articleSeen = () => document.querySelector<HTMLElement>(".article-text")?.innerText.trim();

/** Chooses to update from the note's ⋯, and presses 更新. */
const update = async () => {
  await chooseInMenu(UPDATE);
  await updateButton().click();
};
const article = (publishing: FakePublishing) => publishing.repo().get(PLACE);

describe("how the site stands against the note", () => {
  test("as it was sent, says since when it is published, and offers no update", async () => {
    const { server } = await ready({ now: WAS });
    await open(server);
    await state("已發布").click();
    await says(page.getByRole("dialog", { name: "已發布" }), "12/20 發布。和上次送出的內容一樣。");
    await expect
      .element(page.getByRole("dialog").getByRole("button", { name: "更新…" }))
      .not.toBeInTheDocument();
  });

  test("another picture by the same name is a change", async () => {
    const folder = PLACE.replace("content.md", "assets");
    const { server } = await ready({
      now: "![[貓.png]]\n",
      sent: "![](./assets/貓.png)\n",
      images: { [`${folder}/貓.png`]: await sha256Hex(COFFEE_CUP_PNG) },
    });
    const made = await server.vault("筆記庫").create(notePath("貓.png"), COFFEE_CUP_PNG);
    await open(server);
    await state("已發布").click();
    await says(page.getByRole("dialog", { name: "已發布" }), "和上次送出的內容一樣。");
    const version = made._tag === "Ok" ? made.value.version : panic("not made");
    await server
      .vault("筆記庫")
      .asDevice("手機")
      .write(notePath("貓.png"), COFFEE_BEANS_JPG, version);
    comeBack();
    await expect.element(state(CHANGED)).toBeInTheDocument();
  });

  test("a heading that is not the title sent is told of, though what is sent is the same", async () => {
    const { server } = await ready({ now: WAS });
    await writeElsewhere(server, noteWith(WAS).replace("# 貓", "# 兩隻貓"));
    await open(server);
    await state("已發布").click();
    const said = "送出的標題是屬性「title」的「貓」，開頭的標題「兩隻貓」不會送出。";
    await says(page.getByRole("dialog", { name: "已發布" }), said);
    await userEvent.keyboard("{Escape}");
    await chooseInMenu(UPDATE);
    await says(screen(), said);
    await screen().getByLabelText("title").fill("兩隻貓");
    await expect.poll(() => screen().element().textContent).not.toContain("送出的標題是");
  });

  test("coming back asks about each note once, though the browser tells of it twice", async () => {
    const { server, publishing } = await ready();
    await open(server);
    await expect.element(state(CHANGED)).toBeVisible();
    const before = publishing.reads().length;
    document.dispatchEvent(new Event("visibilitychange"));
    comeBack();
    await expect.poll(() => publishing.reads().length).toBeGreaterThan(before);
    expect(publishing.reads()).toHaveLength(before + 1);
  });

  test("updated from another device, it is not said to be changed once one comes back", async () => {
    const { server, publishing } = await ready();
    await open(server);
    await expect.element(state(CHANGED)).toBeVisible();
    await publishing.sentBefore({ [PLACE]: articleWith(IS) });
    comeBack();
    await expect.element(state("已發布")).toBeVisible();
  });

  test("offline, it only says that it is published, and updating is off", async () => {
    const { server } = await ready();
    const device = newDevice();
    await visit(server, `/n/${NOTE}`, { device });
    await expect.element(state(CHANGED)).toBeVisible();
    server.setOffline(true);
    window.dispatchEvent(new Event("offline"));
    await expect.element(state("已發布")).toBeVisible();
    unmountApps();
    await visit(server, `/n/${NOTE}`, { device });
    await state("已發布").click();
    const details = page.getByRole("dialog", { name: "已發布" });
    await says(details, ADDRESS);
    expect(details.element().textContent).not.toContain("上次送出");
    await expect.element(details.getByRole("button", { name: "更新…" })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await menuButton().click();
    await expect
      .element(page.getByRole("menuitem", { name: UPDATE }))
      .toHaveAttribute("aria-disabled", "true");
    await expect.element(page.getByText("離線時無法更新")).toBeVisible();
  });

  test("on a server from before it, nothing of updating shows", async () => {
    const { server, publishing } = await ready();
    publishing.becomeOlder();
    await open(server);
    await expect.element(state("已發布")).toBeVisible();
    await menuButton().click();
    await expect.element(page.getByRole("menuitem", { name: "改名" })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: UPDATE })).not.toBeInTheDocument();
  });
});

describe("updating", () => {
  test("shows all that will be public, and puts just that where the article is", async () => {
    const { server, publishing } = await ready();
    await open(server);
    await state(CHANGED).click();
    await page
      .getByRole("dialog", { name: CHANGED })
      .getByRole("button", { name: "更新…" })
      .click();
    await expect.poll(articleSeen).toBe("牠叫小白。");
    await says(screen(), ADDRESS);
    await says(screen(), `在 ${REPO} 的位置${PLACE}`);
    await says(screen(), "網址和日期不變。");
    await expect.element(screen().getByLabelText("英文名稱")).not.toBeInTheDocument();
    await updateButton().click();
    await says(notice(), "已更新「貓」。");
    await expect.element(notice().getByRole("button", { name: "打開文章" })).toBeVisible();
    expect([...publishing.repo()]).toEqual([[PLACE, articleWith(IS)]]);
    expect(await textOn(server, NOTE)).toBe(noteWith(IS));
    await expect.element(state("已發布")).toBeVisible();
  });

  test("goes on under what is typed meanwhile, which is a change again", async () => {
    const { server, publishing } = await ready();
    const { clock } = await open(server);
    const letGo = publishing.hold();
    await update();
    await says(notice(), "正在更新「貓」…");
    await menuButton().click();
    await expect.element(page.getByText("正在更新或取消發布這篇文章")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(page.getByRole("textbox").getByText("牠叫小白。"));
    await userEvent.keyboard("{End}喵");
    // Not saved yet, so that what the server has is what was seen.
    letGo();
    await expect.poll(() => article(publishing)).toBe(articleWith(IS));
    clock.advance(2000);
    await expect.poll(() => textOn(server, NOTE)).toBe(noteWith("牠叫小白。喵\n"));
    await expect.element(state(CHANGED)).toBeInTheDocument();
  });

  test("when the server does not say how it stands, says that, and can be tried again", async () => {
    const { server, publishing } = await ready();
    await open(server);
    await expect.element(state(CHANGED)).toBeVisible();
    publishing.failReads(true);
    await chooseInMenu(UPDATE);
    await says(notice(), "連不到 Kushi 伺服器");
    publishing.failReads(false);
    await notice().getByRole("button", { name: "再試一次" }).click();
    await expect.element(screen()).toBeVisible();
  });

  test("closes when the note is moved elsewhere, and says so", async () => {
    const { server } = await ready();
    await open(server);
    await chooseInMenu(UPDATE);
    await expect.element(screen()).toBeVisible();
    const phone = server.vault("筆記庫").asDevice("手機");
    await phone.move(PATH, notePath("歸檔/貓.md"), { links: "keep" });
    await says(notice(), "這篇筆記在別的地方被搬走或刪掉了，什麼都沒有送出。");
    await expect.element(screen()).not.toBeInTheDocument();
  });

  test("left by going back, it closes and does not say that the note is gone", async () => {
    const { server } = await ready();
    const { router } = await visit(server, "/settings");
    await router.navigate({ to: "/n/$", params: { _splat: NOTE } });
    await chooseInMenu(UPDATE);
    await expect.element(screen()).toBeVisible();
    router.history.back();
    await expect.element(screen()).not.toBeInTheDocument();
    expect(notice().query()?.textContent ?? "").not.toContain("搬走或刪掉");
  });

  test("a place that is no article's is told of, and nothing can be sent there", async () => {
    const { server } = publishingServer({
      [NOTE]: noteWith(IS).replace(PLACE, ".github/workflows/deploy.md"),
    });
    await open(server);
    await chooseInMenu(UPDATE);
    await says(screen(), "這不是 Kushi 可以更新的文章。");
    await expect.element(updateButton()).toBeDisabled();
  });
});

describe("an article that is not as it was left", () => {
  const THEIRS = articleWith("在 GitHub 上改的。\n");
  const changedInRepo = async () => {
    const all = await ready();
    all.publishing.changeInRepo(PLACE, THEIRS);
    return all;
  };

  test("is asked about first, and 取消 changes nothing", async () => {
    const { server, publishing } = await changedInRepo();
    await open(server);
    await update();
    await says(question(), PLACE);
    await says(question(), "在 Kushi 上次送出之後被改過或刪掉");
    const cancel = question().getByRole("button", { name: "取消" });
    await expect.element(cancel).toHaveFocus();
    await cancel.click();
    await expect.element(question()).not.toBeInTheDocument();
    expect(article(publishing)).toBe(THEIRS);
    expect(publishing.asked()).toHaveLength(1);
    await expect.element(state(CHANGED)).toBeVisible();
  });

  test("asked about once another note is open, a notice waits to be pressed", async () => {
    const { server, publishing } = await changedInRepo();
    await server.vault("筆記庫").create(notePath("別的.md"), encodeUtf8("別的。\n"));
    const { router } = await open(server);
    const letGo = publishing.hold();
    await update();
    await says(notice(), "正在更新「貓」…");
    await router.navigate({ to: "/n/$", params: { _splat: "別的.md" } });
    await userEvent.click(page.getByRole("textbox").getByText("別的。"));
    letGo();
    await says(notice(), "還沒更新「貓」：GitHub 上的文章和 Kushi 上次送出的不同。");
    await expect.element(question()).not.toBeInTheDocument();
    await notice().getByRole("button", { name: "選擇要不要蓋掉…" }).click();
    await expect.element(question()).toBeVisible();
    await question().getByRole("button", { name: "蓋掉" }).click();
    await says(notice(), "已更新「貓」。");
    expect(article(publishing)).toBe(articleWith(IS));
  });

  test("gone from there, it is put back only when that is agreed to", async () => {
    const { server, publishing } = await ready();
    publishing.changeInRepo(PLACE, undefined);
    await open(server);
    await update();
    const gone = page.getByRole("dialog", { name: "要把「貓」放回網站嗎？" });
    await says(gone, `${REPO} 裡沒有這篇文章`);
    expect(publishing.repo().size).toBe(0);
    await gone.getByRole("button", { name: "放回去" }).click();
    await says(notice(), "已更新「貓」。");
    expect(article(publishing)).toBe(articleWith(IS));
  });

  test("with no record of what was sent, it is asked about too", async () => {
    const { server, publishing } = await ready();
    publishing.forgetSent();
    await open(server);
    await update();
    await says(question(), "Kushi 沒有上次送到 example-user/site 的紀錄");
    await question().getByRole("button", { name: "蓋掉" }).click();
    await says(notice(), "已更新「貓」。");
    await expect.element(state("已發布")).toBeVisible();
  });

  test("closed by the phone's back, nothing is sent", async () => {
    await showOnPhone();
    const { server, publishing } = await changedInRepo();
    const { router } = await open(server);
    await update();
    await expect.element(question()).toBeVisible();
    router.history.back();
    await expect.element(question()).not.toBeInTheDocument();
    await expect.element(menuButton()).toBeVisible();
    expect(article(publishing)).toBe(THEIRS);
    expect(publishing.asked()).toHaveLength(1);
  });
});

test("on a phone, all of it from the note's menu", async () => {
  await showOnPhone();
  const { server, publishing } = await ready();
  await open(server);
  await menuButton().click();
  const sheet = page.getByRole("dialog", { name: "這篇筆記的選單" });
  await says(sheet, CHANGED);
  await says(sheet, "上次送出之後改過，網站上還是舊的。");
  await sheet.getByRole("menuitem", { name: UPDATE }).click();
  await expect.poll(articleSeen).toBe("牠叫小白。");
  await updateButton().click();
  await says(notice(), "已更新「貓」。");
  expect(article(publishing)).toBe(articleWith(IS));
});
