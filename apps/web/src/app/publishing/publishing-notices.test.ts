// What the app says, and has to press, for all that publishing (發布) tells of.
import { expect, test } from "vitest";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import type { PublishedBody } from "@kushi/core/sync/publishing-http.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import type { NotPublished } from "@kushi/core/workflows/publishing/publish-note.ts";
import type { PublishingNews } from "@kushi/core/workflows/publishing/publishing-news.ts";
import { ADDRESS, NOTE } from "@kushi/core/workflows/publishing/publishing-testing.ts";
import { createNotices, type Notice } from "../notice/notices.ts";
import { publishingNoticesIn } from "./publishing-notices.ts";

const path = notePath(NOTE);

/** The notice shown for `news`, and what its buttons did. */
const shownFor = (news: (did: (what: string) => () => void) => PublishingNews) => {
  const notices = createNotices(createManualClock());
  const done: string[] = [];
  const did = (what: string) => () => void done.push(what);
  publishingNoticesIn(notices, {
    copyAddress: (url) => did(`copied ${url}`)(),
    openSettings: did("settings"),
  })(news(did));
  const [notice] = notices.list();
  return {
    text: notice?.text,
    tone: notice?.tone,
    stays: notice?.stays === true,
    buttons: notice?.actions?.map(({ label }) => label) ?? [],
    done,
    press: (label: string) => notice?.actions?.find((action) => action.label === label)?.run(),
    isShown: () => notices.list().length > 0,
  };
};

const DONE: PublishedBody = { url: ADDRESS, earlier: false, written: true };
const ARTICLE = ["打開文章", "複製網址"];
const AGAIN = ["再試一次", "關閉"];
const SETTINGS = ["打開設定", ...AGAIN];

test.each<readonly [string, PublishingNews, readonly string[]]>([
  ["正在發布「貓」…", { _tag: "UnderWay", path, doing: "publishing" }, []],
  [
    "正在發布「貓」和它的圖片…發布完之前先不要關掉 Kushi。",
    { _tag: "UnderWay", path, doing: "publishingImages" },
    [],
  ],
  ["正在更新「貓」…", { _tag: "UnderWay", path, doing: "updating" }, []],
  [
    "正在更新「貓」和它的圖片…更新完之前先不要關掉 Kushi。",
    { _tag: "UnderWay", path, doing: "updatingImages" },
    [],
  ],
  ["正在取消發布「貓」…", { _tag: "UnderWay", path, doing: "unpublishing" }, []],
  [
    "已發布「貓」。網站更新後就看得到。",
    { _tag: "Published", path, isUpdate: false, outcome: DONE },
    ARTICLE,
  ],
  [
    "「貓」上一次就發布成功了，內容是當時的，這次沒有再送。",
    { _tag: "Published", path, isUpdate: false, outcome: { ...DONE, earlier: true } },
    ARTICLE,
  ],
  [
    "已更新「貓」。網站更新後就看得到。",
    { _tag: "Published", path, isUpdate: true, outcome: DONE },
    ARTICLE,
  ],
  [
    "「貓」上一次就更新成功了，內容是當時的，這次沒有再送。",
    { _tag: "Published", path, isUpdate: true, outcome: { ...DONE, earlier: true } },
    ARTICLE,
  ],
  [
    "repo 裡的「貓」已經是現在的內容，沒有送出東西。",
    { _tag: "Published", path, isUpdate: true, outcome: { ...DONE, unchanged: true } },
    ARTICLE,
  ],
  [
    "已發布「貓」。網站更新後就看得到。網址沒有寫回筆記。",
    { _tag: "Published", path, isUpdate: false, outcome: { ...DONE, url: "", written: false } },
    [],
  ],
  ["已取消發布「貓」。網站更新後就會消失。", { _tag: "Unpublished", path, outcome: DONE }, []],
  [
    "「貓」上一次就取消發布成功了，這次沒有再送。筆記裡的發布資料沒有清掉。",
    { _tag: "Unpublished", path, outcome: { ...DONE, earlier: true, written: false } },
    [],
  ],
  ["這篇筆記在別的地方被搬走或刪掉了，什麼都沒有送出。", { _tag: "NoteGone" }, []],
  ["Kushi 伺服器的版本太舊，還不能更新文章。先更新伺服器。", { _tag: "CannotUpdate" }, []],
])("says %s", (text, news, buttons) => {
  expect(shownFor(() => news)).toMatchObject({
    ...{ text, buttons, tone: "info" },
    // It goes on until something else is told.
    stays: news._tag === "UnderWay",
  });
});

const UNCHANGED = "筆記和網站都沒有變。";

test.each<readonly [NotPublished["why"], Notice["tone"], string, readonly string[]]>([
  ["noToken", "danger", `沒有送出，還沒設定 GitHub 金鑰。${UNCHANGED}`, SETTINGS],
  ["anotherRepo", "danger", `沒有送出，GitHub 金鑰是另一個 repo 的。${UNCHANGED}`, SETTINGS],
  ["tokenRefused", "danger", `GitHub 不接受這把金鑰，可能過期了。${UNCHANGED}`, SETTINGS],
  [
    "noWriting",
    "danger",
    `這把 GitHub 金鑰沒有寫入權限，要有「Contents: Read and write」。${UNCHANGED}`,
    SETTINGS,
  ],
  ["noRepo", "danger", `GitHub 上找不到這個 repo，或這把金鑰看不到它。${UNCHANGED}`, SETTINGS],
  ["noBranch", "danger", `這個 repo 沒有這個分支。${UNCHANGED}`, SETTINGS],
  [
    "protected",
    "danger",
    `這個分支在 GitHub 上有保護，不接受這個 commit。到 repo 的規則裡允許，或換一個分支。${UNCHANGED}`,
    SETTINGS,
  ],
  ["busy", "danger", `同一時間一直有別人在更新這個分支。${UNCHANGED}`, AGAIN],
  ["taken", "danger", `repo 的那個位置已經有檔案了，換一個英文名稱。${UNCHANGED}`, AGAIN],
  [
    "changed",
    "danger",
    `GitHub 上的文章和 Kushi 上次送出的不同。再試一次，選擇要不要蓋掉。${UNCHANGED}`,
    AGAIN,
  ],
  [
    "occupied",
    "danger",
    `repo 裡已經有 1 個別人的檔案在那個位置：assets/貓.png。Kushi 不會蓋掉，幫筆記裡的圖片改個名稱。${UNCHANGED}`,
    AGAIN,
  ],
  ["outdated", "danger", `看過之後，筆記、圖片或設定又被改過，要先再看一次。${UNCHANGED}`, AGAIN],
  [
    "noImages",
    "danger",
    `Kushi 伺服器上少了這篇筆記的圖片，可能在別的地方被刪掉，或是沒有同步。${UNCHANGED}`,
    AGAIN,
  ],
  ["imagesFailed", "danger", `Kushi 伺服器剛才讀不到這篇筆記的圖片。${UNCHANGED}`, AGAIN],
  ["obstacles", "danger", `這篇筆記現在還不能發布。${UNCHANGED}`, AGAIN],
  ["limited", "danger", `GitHub 收到太多要求，過一陣子再試。${UNCHANGED}`, AGAIN],
  ["unreachable", "danger", `Kushi 伺服器連不到 GitHub。${UNCHANGED}`, AGAIN],
  ["notSaved", "danger", "沒有送出，筆記的修改還存不進去。", AGAIN],
  ["notOnServer", "danger", "沒有送出，最新的修改還沒送到 Kushi 伺服器。", AGAIN],
  ["underWay", "warn", "GitHub 正在處理「貓」，一分鐘後再看看。", AGAIN],
  [
    "unsure",
    "warn",
    "GitHub 沒有回答有沒有收下「貓」。一分鐘後再試一次，Kushi 會先查清楚，不會送兩次。",
    AGAIN,
  ],
  [
    "noAnswer",
    "warn",
    "Kushi 伺服器沒有回答「貓」送出了沒有。再試一次，Kushi 會先查清楚，不會送兩次。",
    AGAIN,
  ],
  ["published", "info", "「貓」已經發布了。", []],
])("not published for %s, says why and what to do", (why, tone, text, buttons) => {
  const failed = { why, unfinished: false, occupied: ["assets/貓.png"] };
  const shown = shownFor((did) => ({
    ...{ _tag: "NotDone", path, isDown: false, failed, tryAgain: did("again") },
  }));
  expect(shown).toMatchObject({ tone, stays: false, text, buttons });
});

test.each<readonly [NotPublished["why"], Notice["tone"], string, readonly string[]]>([
  ["outdated", "danger", `筆記或設定剛剛在別的地方被改過。${UNCHANGED}`, AGAIN],
  [
    "badPlace",
    "danger",
    `筆記的屬性「published_to」寫的位置不是一篇文章自己的目錄。${UNCHANGED}`,
    AGAIN,
  ],
  [
    "otherArticles",
    "danger",
    `這篇文章的目錄裡還有可能屬於別篇文章的檔案：assets/貓.png。Kushi 不會刪掉它，請到 repo 裡拿掉這一篇，再取消發布一次。${UNCHANGED}`,
    AGAIN,
  ],
  [
    "tooManyFiles",
    "danger",
    `這篇文章的目錄裡超過 500 個檔案，不像只有一篇文章，Kushi 不會刪掉它。請到 repo 裡拿掉這一篇，再取消發布一次。${UNCHANGED}`,
    AGAIN,
  ],
  [
    "lastFiles",
    "danger",
    `repo 裡沒有別的檔案了，GitHub 不接受空的 repo。先在 repo 裡加一個檔案，例如 README。${UNCHANGED}`,
    AGAIN,
  ],
  ["tokenRefused", "danger", `GitHub 不接受這把金鑰，可能過期了。${UNCHANGED}`, SETTINGS],
  [
    "unsure",
    "warn",
    "GitHub 沒有回答「貓」上一次的結果。一分鐘後再試一次，Kushi 會先查清楚。",
    AGAIN,
  ],
  [
    "noAnswer",
    "warn",
    "Kushi 伺服器沒有回答「貓」取消發布了沒有。再試一次，Kushi 會先查清楚。",
    AGAIN,
  ],
  ["notPublished", "info", "「貓」已經不是發布的狀態了。", []],
])("not taken down for %s, says why and what to do", (why, tone, text, buttons) => {
  const failed = { why, unfinished: false, occupied: ["assets/貓.png"] };
  const shown = shownFor((did) => ({
    ...{ _tag: "NotDone", path, isDown: true, failed, tryAgain: did("again") },
  }));
  expect(shown).toMatchObject({ tone, stays: false, text, buttons });
});

test("where an earlier try may have worked, it does not say that nothing changed", () => {
  const { text } = shownFor(() => ({
    ...{ _tag: "NotDone", path, isDown: false, tryAgain: undefined },
    failed: { why: "limited", unfinished: true },
  }));
  expect(text).toBe(
    "GitHub 收到太多要求，過一陣子再試。上一次可能其實已經成功了，再試一次就會知道。",
  );
});

test.each<readonly [string, string, (did: (what: string) => () => void) => PublishingNews]>([
  [
    "還沒更新「貓」：GitHub 上的文章和 Kushi 上次送出的不同。",
    "選擇要不要蓋掉…",
    (did) => ({ _tag: "ToBeAsked", path, changed: "article", ask: did("asked") }),
  ],
  [
    "還沒取消發布「貓」：它在 repo 裡的目錄剛剛變了。",
    "再看一次…",
    (did) => ({ _tag: "ToBeAsked", path, changed: "folder", ask: did("asked") }),
  ],
])("to be asked once the person is back, says %s", (text, label, news) => {
  const shown = shownFor(news);
  expect(shown).toMatchObject({ text, tone: "warn", stays: false, buttons: [label, "關閉"] });
  shown.press(label);
  expect(shown.done).toEqual(["asked"]);
});

test("the server not answering, it says so, and can be tried again", () => {
  const shown = shownFor((did) => ({ _tag: "CannotAsk", tryAgain: did("again") }));
  expect(shown).toMatchObject({
    tone: "info",
    stays: false,
    text: "連不到 Kushi 伺服器，晚點再試。",
    buttons: AGAIN,
  });
  shown.press("再試一次");
  expect(shown.done).toEqual(["again"]);
});

test("the settings are opened with the notice gone; closed, it only goes", () => {
  const news = (did: (what: string) => () => void): PublishingNews => ({
    ...{ _tag: "NotDone", path, isDown: false, tryAgain: did("again") },
    failed: { why: "noToken", unfinished: false },
  });
  const one = shownFor(news);
  one.press("打開設定");
  expect([one.done, one.isShown()]).toEqual([["settings"], false]);
  const other = shownFor(news);
  other.press("關閉");
  expect([other.done, other.isShown()]).toEqual([[], false]);
});

test.each<PublishingNews>([
  { _tag: "CannotAsk", tryAgain: undefined },
  { _tag: "ToBeAsked", path, changed: "article", ask: undefined },
  {
    ...{ _tag: "NotDone", path, isDown: false, tryAgain: undefined },
    failed: { why: "noToken", unfinished: false },
  },
  {
    ...{ _tag: "NotDone", path, isDown: false, tryAgain: undefined },
    failed: { why: "noAnswer", unfinished: true },
  },
])("with nobody there to do it, $_tag can only be closed", (news) => {
  expect(shownFor(() => news).buttons).toEqual(["關閉"]);
});
