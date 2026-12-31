// Publishing (發布), updating (更新) and taking down (取消發布) an article, and
// what comes of it when the answer is lost, or the note, the settings or the
// repo changed meanwhile: nothing is sent twice, and nothing unseen.
import { describe, expect, test } from "vitest";
import { settingsPath } from "../../core/settings/index.ts";
import { COFFEE_BEANS_JPG, COFFEE_CUP_PNG } from "../../core/vault/sample-images.ts";
import { notePath } from "../../core/vault/vault-contract.ts";
import { sha256Hex } from "../../lib/sha256/index.ts";
import { done } from "../turns-testing.ts";
import type { FakePublishing } from "./fake-publishing.ts";
import {
  ADDRESS,
  articleWith,
  IS,
  NOTE,
  noteWith,
  openPublished,
  openPublishing,
  PLACE,
  SHOWN,
  WAS,
} from "./publishing-testing.ts";

const OTHER = notePath("別的.md");
const CAT = "寫作/貓.png";
const [CUP, BEANS] = [sha256Hex(COFFEE_CUP_PNG), sha256Hex(COFFEE_BEANS_JPG)];

const inRepo = (publishing: FakePublishing) => [...publishing.repo().keys()].toSorted();
const article = (publishing: FakePublishing) => publishing.repo().get(PLACE);

describe("before the server is asked", () => {
  test("what was typed last is saved, and on the server", async () => {
    const { type, publish, lastNews, publishing, textOf } = await openPublishing({
      [NOTE]: "# 貓\n",
    });
    type("# 貓\n\n剛剛打的。\n");
    await publish();
    expect(lastNews("Published").outcome.written).toBe(true);
    expect(article(publishing)).toContain("剛剛打的。");
    expect(await textOf()).toContain("剛剛打的。");
  });

  test("what cannot be saved is told of, and nothing is asked", async () => {
    const { type, takeWrites, publish, lastNews, publishing } = await openPublishing({
      [NOTE]: "# 貓\n",
    });
    takeWrites(false);
    type("# 貓\n\n剛剛打的。\n");
    await publish();
    expect(lastNews("NotDone").failed).toEqual({ why: "notSaved", unfinished: false });
    expect(publishing.asked()).toEqual([]);
  });

  test("what does not get to the server is waited for, not for ever; sent by then, it goes out", async () => {
    const { type, send, publish, wait, told, lastNews, tryAgain, screen, publishing } =
      await openPublishing({ [NOTE]: "# 貓\n" });
    await send(false);
    type("# 貓\n\n剛剛打的。\n");
    await publish();
    await wait(14_000);
    expect(told.at(-1)?._tag).toBe("UnderWay");
    await wait(1000);
    expect(lastNews("NotDone").failed).toEqual({ why: "notOnServer", unfinished: false });
    expect(publishing.asked()).toEqual([]);
    await send(true);
    await tryAgain();
    expect(screen()?.path).toBe(NOTE);
    await publish();
    expect(article(publishing)).toContain("剛剛打的。");
  });

  test("an image of it that is not there yet is waited for", async () => {
    const { neverSent, publish, wait, lastNews, publishing } = await openPublishing({
      [NOTE]: "# 貓\n\n![[貓.png]]\n",
      [CAT]: COFFEE_CUP_PNG,
    });
    neverSent(CAT);
    await publish();
    await wait(15_000);
    expect(lastNews("NotDone").failed.why).toBe("notOnServer");
    expect(publishing.asked()).toEqual([]);
  });
});

describe("publishing", () => {
  const TEXT = "---\ntags: 私人\n---\n# 我的貓\n\n牠叫 [[小黑]]。\n";

  test("refused, nothing changes, and what was filled in is still there to try again", async () => {
    const { publish, lastNews, tryAgain, screen, flow, textOf, publishing } = await openPublishing({
      [NOTE]: TEXT,
    });
    publishing.failNext("limited");
    await publish("my-cat");
    expect(lastNews("NotDone")).toMatchObject({
      ...{ path: NOTE, isDown: false },
      failed: { why: "limited", unfinished: false },
    });
    expect(await textOf()).toBe(TEXT);
    expect(publishing.repo().size).toBe(0);
    await tryAgain();
    expect(screen()?.path).toBe(NOTE);
    expect(flow.getSnapshot().drafts.get(notePath(NOTE))?.name).toBe("my-cat");
    await publish("my-cat");
    lastNews("Published");
    expect(flow.getSnapshot().drafts.size).toBe(0);
  });

  test("left since, the note is opened again to try again, with what was filled in", async () => {
    const { publish, close, tryAgain, opened, screen, flow, publishing } = await openPublishing({
      [NOTE]: TEXT,
    });
    publishing.failNext("limited");
    await publish("my-cat");
    close();
    await tryAgain();
    expect(opened).toEqual([NOTE]);
    expect(screen()?.path).toBe(NOTE);
    expect(flow.getSnapshot().drafts.get(notePath(NOTE))?.name).toBe("my-cat");
  });

  test("left, and moved elsewhere since, the note is waited for ten seconds, and told to be gone", async () => {
    const { publish, close, phone, tryAgain, opened, wait, told, lastNews, screen, publishing } =
      await openPublishing({ [NOTE]: TEXT });
    publishing.failNext("limited");
    await publish();
    close();
    await phone.move(notePath(NOTE), notePath("歸檔/貓.md"), { links: "keep" });
    await done();
    await tryAgain();
    expect(opened).toEqual([NOTE]);
    await wait(9999);
    expect(told.at(-1)?._tag).toBe("Over");
    await wait(1);
    lastNews("NoteGone");
    expect(screen()).toBeUndefined();
  });

  test("whose settings changed elsewhere, it is shown anew before it is sent", async () => {
    const { start, seen, textOf, writeElsewhere, lastNews, tryAgain, publishing } =
      await openPublishing({ [NOTE]: TEXT });
    const letGo = publishing.hold();
    await start();
    const draft = { name: "cat", answers: new Map<string, string>() };
    await (await seen(draft)).send();
    await writeElsewhere(
      (await textOf(settingsPath)).replace("src/posts", "content"),
      settingsPath,
    );
    letGo();
    await done();
    expect(lastNews("NotDone").failed).toEqual({ why: "outdated", unfinished: false });
    expect(publishing.repo().size).toBe(0);
    await tryAgain();
    const again = await seen(draft);
    expect(again.publication.to).toBe("content/2026/2026-12-23_cat/content.md");
    await again.send();
    expect(inRepo(publishing)).toEqual(["content/2026/2026-12-23_cat/content.md"]);
  });

  test("whose image changed since it was seen, nothing is sent, and it is shown anew", async () => {
    const { start, seen, writeElsewhere, lastNews, tryAgain, publish, publishing } =
      await openPublishing({ [NOTE]: "![[貓.png]]\n", [CAT]: COFFEE_CUP_PNG });
    await start();
    const shown = await seen({ name: "cat", answers: new Map() });
    await writeElsewhere(COFFEE_BEANS_JPG, CAT);
    await shown.send();
    expect(lastNews("NotDone").failed.why).toBe("outdated");
    expect(publishing.repo().size).toBe(0);
    await tryAgain();
    await publish();
    expect([...publishing.repo().values()]).toEqual([expect.any(String), BEANS]);
  });

  test("while it goes on it is told so, with its images or without, and the note is under way", async () => {
    const { publish, told, flow, lastNews, publishing } = await openPublishing({
      [NOTE]: "![[貓.png]]\n",
      [CAT]: COFFEE_CUP_PNG,
    });
    const letGo = publishing.hold();
    await publish();
    expect(told.at(-1)).toEqual({ _tag: "UnderWay", path: NOTE, doing: "publishingImages" });
    expect([...flow.getSnapshot().underWay]).toEqual([NOTE]);
    letGo();
    await done();
    lastNews("Published");
    expect(flow.getSnapshot().underWay.size).toBe(0);
  });

  test("with nobody there any more, what came of it is told with nothing to do about it", async () => {
    const { publish, leave, lastNews, publishing } = await openPublishing({ [NOTE]: TEXT });
    publishing.failNext("limited");
    const letGo = publishing.hold();
    await publish();
    leave();
    letGo();
    await done();
    expect(lastNews("NotDone")).toMatchObject({
      ...{ failed: { why: "limited" }, tryAgain: undefined },
    });
  });
});

describe("updating", () => {
  test("on a server from before it, it tells that it cannot, and nothing opens", async () => {
    const { start, lastNews, screen, opened, publishing } = await openPublished();
    publishing.becomeOlder();
    await start();
    lastNews("CannotUpdate");
    expect(screen()).toBeUndefined();
    expect(opened).toEqual([]);
  });

  test("moved, called otherwise, and with other settings, it is the same article", async () => {
    const at = "歸檔/換了名字.md";
    const { textOf, writeElsewhere, publish, lastNews, publishing } = await openPublished({ at });
    const settings = await textOf(settingsPath);
    await writeElsewhere(
      settings.replace("src/posts", "content").replace("blog.example/posts", "blog.example/new"),
      settingsPath,
    );
    await writeElsewhere(noteWith(IS).replace("title: 貓", "title: 兩隻貓"));
    await publish("");
    expect(lastNews("Published")).toMatchObject({
      ...{ path: at, isUpdate: true },
      outcome: { url: ADDRESS, earlier: false },
    });
    expect([...publishing.repo()]).toEqual([
      [PLACE, articleWith(IS, SHOWN.replace("title: 貓", "title: 兩隻貓"))],
    ]);
  });

  test("takes away the images it has no more, and none of others", async () => {
    const folder = PLACE.replace("content.md", "");
    const { publish, lastNews, publishing } = await openPublished({
      sent: "![](./assets/貓.png)\n",
      images: { [`${folder}assets/貓.png`]: CUP },
    });
    publishing.changeInRepo(`${folder}content.en.md`, "A cat.\n");
    await publish("");
    lastNews("Published");
    expect(inRepo(publishing)).toEqual([`${folder}content.en.md`, PLACE]);
  });

  test("with nothing changed, it tells that the repo has it", async () => {
    const { publish, lastNews, publishing } = await openPublished({ now: WAS });
    await publish("");
    expect(lastNews("Published").outcome.unchanged).toBe(true);
    expect(article(publishing)).toBe(articleWith(WAS));
  });

  test("whose answer got lost, it is not sent twice, whatever the note says by then", async () => {
    const { publish, lastNews, writeElsewhere, tryAgain, publishing } = await openPublished();
    publishing.failNext("lost");
    await publish("");
    expect(lastNews("NotDone").failed).toEqual({ why: "noAnswer", unfinished: true });
    await writeElsewhere(noteWith("牠叫小花。\n"));
    await tryAgain();
    expect(lastNews("Published")).toMatchObject({ isUpdate: true, outcome: { earlier: true } });
    expect(article(publishing)).toBe(articleWith(IS));
    // It is the server that completes it, with nothing of what the note says now.
    expect(publishing.asked()[1]).toMatchObject({ update: {}, hash: "" });
  });

  test("whose answer got lost, what completing it comes to is told; where it came to nothing, the screen opens", async () => {
    const { publish, lastNews, tryAgain, screen, publishing } = await openPublished();
    publishing.failNext("lost");
    await publish("");
    publishing.failNext("limited");
    await tryAgain();
    expect(lastNews("NotDone").failed.why).toBe("limited");
    expect(screen()).toBeUndefined();
    publishing.failNext("outdated");
    await tryAgain();
    lastNews("Over");
    expect(screen()?.path).toBe(NOTE);
  });

  test("all done, with only the answer lost, it tells so when tried again, once", async () => {
    const { publish, tryAgain, lastNews, screen, start, publishing } = await openPublished();
    publishing.failNext("unheard");
    await publish("");
    expect(lastNews("NotDone").failed.why).toBe("noAnswer");
    await tryAgain();
    expect(lastNews("Published")).toMatchObject({
      isUpdate: true,
      outcome: { url: ADDRESS, earlier: true, written: true },
    });
    expect(screen()).toBeUndefined();
    expect(publishing.asked()).toHaveLength(1);
    await start();
    expect(screen()?.path).toBe(NOTE);
  });

  test("nothing done, with no answer, the screen opens again", async () => {
    const { publish, tryAgain, screen, publishing } = await openPublished({ now: WAS });
    publishing.failNext("unheard");
    await publish("");
    await tryAgain();
    expect(screen()?.article?.files).toHaveLength(1);
  });

  test("a place the note says and the server has not got yet is not sent to", async () => {
    const { type, send, start, lastNews, screen } = await openPublished();
    await send(false);
    type(noteWith(IS).replace(PLACE, "src/posts/2026/2026-12-24_dog/content.md"));
    await start();
    expect(lastNews("NotDone").failed).toEqual({ why: "notOnServer", unfinished: false });
    expect(screen()).toBeUndefined();
  });

  test("an image where another's file is, is not put over it", async () => {
    const { publish, lastNews, publishing } = await openPublished({
      now: "![[貓.png]]\n",
      files: { [CAT]: COFFEE_CUP_PNG },
    });
    const theirs = PLACE.replace("content.md", "assets/貓.png");
    publishing.changeInRepo(theirs, "別人的");
    await publish("");
    expect(lastNews("NotDone").failed).toMatchObject({ why: "occupied", occupied: [theirs] });
    expect(publishing.repo().get(theirs)).toBe("別人的");
    expect(article(publishing)).toBe(articleWith(WAS));
  });
});

describe("an article that is not as it was left", () => {
  const THEIRS = articleWith("在 GitHub 上改的。\n");
  const changedInRepo = async () => {
    const all = await openPublished();
    all.publishing.changeInRepo(PLACE, THEIRS);
    return all;
  };

  test("is written over once that is agreed to; changed again meanwhile, it is asked anew", async () => {
    const { publish, flow, overwrite, lastNews, publishing } = await changedInRepo();
    await publish("");
    const first = flow.getSnapshot().asking?.changed;
    expect(first?.paths).toEqual([PLACE]);
    expect(article(publishing)).toBe(THEIRS);
    const again = articleWith("又改了。\n");
    publishing.changeInRepo(PLACE, again);
    await overwrite();
    expect(flow.getSnapshot().asking?.changed.state).not.toBe(first?.state);
    expect(article(publishing)).toBe(again);
    await overwrite();
    expect(lastNews("Published").isUpdate).toBe(true);
    expect(article(publishing)).toBe(articleWith(IS));
  });

  test("changed in the note since it was seen, that is not sent by agreeing", async () => {
    const { publish, writeElsewhere, overwrite, lastNews, publishing } = await changedInRepo();
    await publish("");
    await writeElsewhere(noteWith("還沒看過的。\n"));
    await overwrite();
    expect(lastNews("NotDone").failed.why).toBe("outdated");
    expect(article(publishing)).toBe(THEIRS);
  });

  test("with nobody there to be asked, nothing is written over", async () => {
    const { publish, leave, flow, lastNews, publishing } = await changedInRepo();
    const letGo = publishing.hold();
    await publish("");
    leave();
    letGo();
    await done();
    expect(lastNews("NotDone")).toMatchObject({
      ...{ failed: { why: "changed" }, tryAgain: undefined },
    });
    expect(flow.getSnapshot().asking).toBeUndefined();
    expect(article(publishing)).toBe(THEIRS);
  });
});

describe("taking an article down", () => {
  const FOLDER = PLACE.replace("/content.md", "");
  const DOG = "src/posts/2026/2026-12-24_dog/content.md";
  /** The note once it is not published any more. */
  const CLEARED = `---\ntitle: 貓\ncategories:\n  - life\n---\n# 貓\n\n${WAS}`;
  const ready = async () => {
    const all = await openPublished({ now: WAS });
    all.publishing.changeInRepo(DOG, "A dog.\n");
    return all;
  };

  test("given up while it looks at the repo, nothing is told of how that went", async () => {
    const { takeDown, flow, told, publishing } = await ready();
    const first = publishing.hold();
    await takeDown();
    expect(flow.getSnapshot().takingDown?.removal).toBeUndefined();
    flow.takingDownClosed();
    // Asked for again, before the first has an answer.
    const second = publishing.hold();
    await takeDown();
    publishing.failNext("tokenRefused");
    first();
    await done();
    expect(publishing.isToFail()).toBe(false);
    expect(flow.getSnapshot().takingDown?.removal).toBeUndefined();
    second();
    await done();
    expect(flow.getSnapshot().takingDown?.removal?.folder).toBe(FOLDER);
    expect(told.every(({ _tag }) => _tag === "Over")).toBe(true);
  });

  test("given up while it looks at the repo, it is not asked once that is known", async () => {
    const { takeDown, flow, publishing } = await ready();
    const letGo = publishing.hold();
    await takeDown();
    flow.takingDownClosed();
    letGo();
    await done();
    expect(flow.getSnapshot().takingDown).toBeUndefined();
  });

  test("closed while it looks, with an earlier try completed by that, it tells so", async () => {
    const { takeDown, agree, flow, lastNews, publishing } = await ready();
    await takeDown();
    publishing.failNext("lost");
    await agree();
    const letGo = publishing.hold();
    await takeDown();
    flow.takingDownClosed();
    letGo();
    await done();
    expect(lastNews("Unpublished").outcome.earlier).toBe(true);
    expect(flow.getSnapshot().takingDown).toBeUndefined();
  });

  test("with more there by then, it is asked again; over another note, once that is chosen", async () => {
    const { takeDown, agree, flow, lastNews, publishing } = await ready();
    await takeDown();
    publishing.changeInRepo(`${FOLDER}/content.en.md`, "A cat.\n");
    const letGo = publishing.hold();
    await agree();
    flow.nowAt(OTHER);
    letGo();
    await done();
    const { path, changed, ask } = lastNews("ToBeAsked");
    expect([path, changed]).toEqual([NOTE, "folder"]);
    expect(flow.getSnapshot().takingDown).toBeUndefined();
    expect(publishing.repo().size).toBe(3);
    ask?.();
    lastNews("Over");
    expect(flow.getSnapshot().takingDown).toMatchObject({ again: true, removal: { count: 2 } });
    await agree();
    lastNews("Unpublished");
    expect(inRepo(publishing)).toEqual([DOG]);
  });

  test.each([
    ["lost", { _tag: "Unpublished", outcome: { earlier: true } }],
    ["unheard", { _tag: "NotDone", isDown: true, failed: { why: "notPublished" } }],
  ] as const)("with the answer %s, tried again it tells so and asks nothing", async (how, news) => {
    const { takeDown, agree, tryAgain, told, lastNews, flow, textOf, publishing } = await ready();
    await takeDown();
    publishing.failNext(how);
    await agree();
    expect(lastNews("NotDone")).toMatchObject({
      ...{ isDown: true, failed: { why: "noAnswer", unfinished: true } },
    });
    await tryAgain();
    expect(told.at(-1)).toMatchObject(news);
    expect(flow.getSnapshot().takingDown).toBeUndefined();
    expect(await textOf()).toBe(CLEARED);
    expect(inRepo(publishing)).toEqual([DOG]);
  });

  test("refused, nothing changes, and it is asked about again", async () => {
    const { takeDown, agree, tryAgain, lastNews, flow, textOf, publishing } = await ready();
    await takeDown();
    publishing.failNext("unreachable");
    await agree();
    expect(lastNews("NotDone")).toMatchObject({ isDown: true, failed: { why: "unreachable" } });
    expect(inRepo(publishing)).toEqual([PLACE, DOG]);
    expect(await textOf()).toBe(noteWith(WAS));
    await tryAgain();
    expect(flow.getSnapshot().takingDown?.removal?.count).toBe(1);
  });

  test("a folder with another article in it is not deleted, and it tells which", async () => {
    const { takeDown, lastNews, flow, publishing } = await ready();
    const kitten = `${FOLDER}/kitten/content.md`;
    publishing.changeInRepo(kitten, "小貓。\n");
    await takeDown();
    expect(lastNews("NotDone").failed).toMatchObject({ why: "otherArticles", occupied: [kitten] });
    expect(flow.getSnapshot().takingDown).toBeUndefined();
    expect(publishing.repo().size).toBe(3);
  });

  test("moved elsewhere while it asks, nothing is taken down", async () => {
    const { takeDown, phone, agree, lastNews, publishing } = await ready();
    await takeDown();
    await phone.move(notePath(NOTE), notePath("歸檔/貓.md"), { links: "keep" });
    await done();
    await agree();
    expect(lastNews("NotDone").failed.why).toBe("outdated");
    expect(inRepo(publishing)).toEqual([PLACE, DOG]);
  });

  test("taken down on another device while it asks, it is told of", async () => {
    const { takeDown, writeElsewhere, agree, lastNews, textOf, publishing } = await ready();
    await takeDown();
    publishing.changeInRepo(PLACE, undefined);
    await writeElsewhere(CLEARED);
    await agree();
    expect(lastNews("NotDone").failed.why).toBe("notPublished");
    expect(await textOf()).toBe(CLEARED);
  });
});
