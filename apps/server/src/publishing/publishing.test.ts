import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  type ArticleProperty,
  MAX_IMAGE_BYTES,
  noPublishing,
  type PublishingSettings,
} from "@kushi/core/core/publishing/index.ts";
import {
  changePublishing,
  emptySettingsFile,
  settingsPath,
  writeSettingsFile,
} from "@kushi/core/core/settings/index.ts";
import { linkedFilesOfPaths } from "@kushi/core/core/links/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { type ImageContent, publicationOf } from "@kushi/core/editor/core/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { apiPaths } from "@kushi/core/sync/http-server-vault.ts";
import {
  type ArticleBody,
  parsePublishingBody,
  parsePublishingRefusal,
  publishingPaths,
} from "@kushi/core/sync/publishing-http.ts";
import { call, createIntegrationKey } from "../access/testing.ts";
import { base64BodyLength } from "./base64-body.ts";
import { captureLog } from "../diagnostics/testing.ts";
import { registerMcpClient, mcpClient } from "../mcp/testing.ts";
import { authorize, type Browser, createVault, signedInOwner } from "../oauth/testing.ts";
import { sha256Hex } from "../sha256.ts";
import {
  BAD_CREDENTIALS,
  blobOf,
  type FakeGitHub,
  fakeGitHub,
  PROTECTED,
  RATE_LIMITED,
  type Trouble,
} from "./testing.ts";

let owner: Browser;
let token = "";
let vault = "";
let github: FakeGitHub;
let vaults = 0;

const PROPERTIES: readonly ArticleProperty[] = [
  { name: "title", from: "typed", value: "{title}", optional: false, list: false, unknown: {} },
  { name: "date", from: "auto", value: "{date}", list: false, unknown: {} },
];
const SETTINGS: PublishingSettings = {
  ...noPublishing,
  repo: "octo/blog",
  branch: "main",
  path: "posts/{year}/{date}_{name}/content.md",
  url: "https://blog.example/{date}_{name}",
  properties: PROPERTIES,
};
const NOTE = "寫作/散步.md";
const TEXT = "# 散步\n\n去河邊走走。\n";
const TO = "posts/2026/2026-12-30_walk/content.md";
const FILE = "---\ntitle: 散步\ndate: 2026-12-30\n---\n\n去河邊走走。\n";
const PUBLISHED = `---
title: 散步
date: 2026-12-30
published: https://blog.example/2026-12-30_walk
published_to: ${TO}
---

${TEXT}`;

const put = async (path: string, text: string): Promise<void> => {
  const there = await call(token, "GET", apiPaths.file(vault, path));
  const response = await call(token, "PUT", apiPaths.file(vault, path), text, {
    ...(there.ok
      ? { "If-Match": there.headers.get("Kushi-Version") ?? "" }
      : { "If-None-Match": "*" }),
  });
  if (!response.ok) panic(`Writing: ${response.status} ${await response.text()}`);
};
/** An image at `path`, of these bytes; the vault then has it. */
const putImage = async (path: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> => {
  const hash = await sha256Hex(bytes);
  const there = await call(token, "GET", apiPaths.file(vault, path));
  if (there.ok) await deleteNote(path);
  await env.ATTACHMENTS.put(hash, bytes);
  const stub = env.VAULT.get(env.VAULT.idFromName(vault));
  expect(await stub.createAttachment(notePath(path), hash)).toMatchObject({ _tag: "Ok" });
};
const read = async (path = NOTE): Promise<string> =>
  (await call(token, "GET", apiPaths.file(vault, path))).text();
const configure = (settings: Partial<PublishingSettings> = {}) =>
  put(
    settingsPath,
    writeSettingsFile(
      changePublishing(emptySettingsFile, { ...SETTINGS, ...settings }, new Date()),
    ),
  );

const storeToken = (body: Record<string, unknown> = {}, bearer = token) =>
  call(
    bearer,
    "PUT",
    publishingPaths.token(vault),
    JSON.stringify({ repo: "octo/blog", branch: "main", token: github.token, ...body }),
  );
const state = async (): Promise<unknown> =>
  (await call(token, "GET", publishingPaths.state(vault))).json();

type Shown = {
  readonly name?: string;
  readonly text?: string;
  readonly day?: string;
  /** The images as they were seen, by their path. */
  readonly images?: Readonly<Record<string, Uint8Array<ArrayBuffer>>>;
  /** To update the article, writing over what was in this state. */
  readonly update?: { readonly overwrite?: string };
  readonly settings?: Partial<PublishingSettings>;
};
/** Publishes the note as shown with this name, on that day, when its text was `text`. */
const publish = async (
  { name = "walk", text = TEXT, day = "2026-12-30", images = {}, update, settings }: Shown = {},
  note = NOTE,
) => {
  const path = notePath(note);
  const known = update && (await articleOf(note));
  const contents = new Map<string, ImageContent>();
  for (const [image, bytes] of Object.entries(images)) {
    contents.set(image, { hash: await sha256Hex(bytes), size: bytes.length });
  }
  const { hash } = publicationOf({
    path,
    text,
    settings: { ...SETTINGS, ...settings },
    article: update && { files: undefined, ...known },
    day,
    name,
    answers: new Map(),
    files: linkedFilesOfPaths([...contents.keys()].map(notePath)),
    content: (image) => contents.get(image),
  });
  return call(
    token,
    "POST",
    publishingPaths.publish(vault, path),
    JSON.stringify({ day, name, answers: {}, hash, ...(update && { update }) }),
  );
};
/** What the server says it knows of the article the note is published as. */
const articleOf = async (note = NOTE): Promise<ArticleBody | undefined> => {
  const asked = await call(token, "GET", publishingPaths.state(vault, notePath(note)));
  return parsePublishingBody(await asked.json())?.article;
};
const problemOf = async (response: Promise<Response>): Promise<unknown> => {
  const answered = await response;
  expect(answered.ok).toBe(false);
  return answered.json();
};
const problem = (why: string) => ({ error: "not_published", problem: why });
/** Told so while an earlier try may have worked. */
const unfinished = (why: string) => ({ ...problem(why), unfinished: true });

/** Takes the note's article down, once the folder in the state `agreed` is agreed to be lost. */
const unpublish = (agreed?: string, note = NOTE) =>
  call(
    token,
    "POST",
    publishingPaths.unpublish(vault, notePath(note)),
    JSON.stringify(agreed === undefined ? {} : { agreed }),
  );
/** What would go with the note's article, as the person is asked about it. */
const removalOf = async (agreed?: string, note = NOTE) => {
  const refused = parsePublishingRefusal(await problemOf(unpublish(agreed, note)));
  return refused?.removal ?? panic(`not asked, but told ${refused?.problem}`);
};

const deleteNote = async (path = NOTE): Promise<void> => {
  const { headers } = await call(token, "GET", apiPaths.file(vault, path));
  await call(token, "DELETE", apiPaths.file(vault, path), undefined, {
    "If-Match": headers.get("Kushi-Version") ?? "",
  });
};
const restoreNote = async (): Promise<void> => {
  const stub = env.VAULT.get(env.VAULT.idFromName(vault));
  const [last] = await stub.trash();
  expect(await stub.restoreTrashed(last?.id ?? "")).toMatchObject({ _tag: "Ok" });
};
/** Most of a minute goes by for the claim of the note. */
const aMinuteLessALittle = () =>
  runInDurableObject(env.VAULT.get(env.VAULT.idFromName(vault)), (_, { storage }) => {
    storage.sql.exec("UPDATE publishing_claims SET since = since - 50000");
  });
/** A minute goes by for what is kept of publishing. */
const aMinuteLater = () =>
  runInDurableObject(env.VAULT.get(env.VAULT.idFromName(vault)), (_, { storage }) => {
    storage.sql.exec("UPDATE publishing_attempts SET asked_at = asked_at - 60000");
    storage.sql.exec("UPDATE publishing_claims SET since = since - 60000");
  });

beforeAll(async () => {
  owner = await signedInOwner();
  token = (await authorize(owner, { access: "write", vaults: "all" })).access_token;
});
beforeEach(async () => {
  github = await fakeGitHub();
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  vault = await createVault(token, `筆記 ${(vaults += 1)}`);
});
/** Everything is set up, and the note is there. */
const ready = async () => {
  await configure();
  await put(NOTE, TEXT);
  expect((await storeToken()).status).toBe(200);
};

describe("the GitHub token", () => {
  it("is stored once it may write, and told of without itself", async () => {
    expect(await state()).toEqual({ token: null, updates: true, unpublishes: true });
    const stored = await storeToken();
    const known = {
      token: { repo: "octo/blog", expires: "2027-12-30T08:00:00.000Z" },
      updates: true,
      unpublishes: true,
    };
    expect(await stored.json()).toEqual(known);
    expect(await state()).toEqual(known);
    // Nobody sees that it was checked.
    expect(github.messages()).toHaveLength(2);
    expect((await call(token, "DELETE", publishingPaths.token(vault))).status).toBe(204);
    expect(await state()).toEqual({ token: null, updates: true, unpublishes: true });
  });

  it("may have no end", async () => {
    github.expires = "";
    expect(await (await storeToken()).json()).toEqual({
      token: { repo: "octo/blog" },
      updates: true,
      unpublishes: true,
    });
  });

  it.each<[string, () => unknown, Record<string, unknown>, string]>([
    ["GitHub does not know", () => undefined, { token: "another" }, "tokenRefused"],
    ["may only read a public repo", () => (github.mayWrite = false), {}, "noWriting"],
    [
      "sees nothing of a private one",
      () => {
        github.mayWrite = false;
        github.isPrivate = true;
      },
      {},
      "noRepo",
    ],
    ["is for no repo there is", () => undefined, { repo: "octo/nothing" }, "noRepo"],
    ["is for no branch there is", () => undefined, { branch: "next" }, "noBranch"],
    [
      "cannot be checked now",
      () => github.troubles.set("GET /git/ref", "unreachable"),
      {},
      "unreachable",
    ],
    [
      "cannot be checked for a while",
      () => github.troubles.set("GET /git/ref", RATE_LIMITED),
      {},
      "limited",
    ],
    [
      "is for a repo that moved",
      () => github.troubles.set("GET /git/ref", { status: 301, message: "Moved Permanently" }),
      {},
      "noRepo",
    ],
  ])("one that %s is not stored, and the one before stays", async (_, given, body, why) => {
    await storeToken();
    const before = await state();
    given();
    expect(await problemOf(storeToken(body))).toEqual(problem(why));
    expect(await state()).toEqual(before);
  });

  it("goes to GitHub as it is, or not at all", async () => {
    for (const body of [
      { token: "two words" },
      { token: "" },
      { repo: "../user" },
      { branch: "a..b" },
    ]) {
      expect((await storeToken(body)).status).toBe(400);
    }
    expect(github.calls).toEqual([]);
  });
});

describe("publishing a note", () => {
  it("puts it into the repo as one commit, and its properties into the note", async () => {
    await ready();
    const response = await publish();
    expect(await response.json()).toEqual({
      url: "https://blog.example/2026-12-30_walk",
      earlier: false,
      written: true,
    });
    expect(github.messages()).toEqual(["Publish walk", "By someone else", "Start"]);
    expect(github.fileAt(TO)).toBe(FILE);
    expect(github.fileAt("README.md")).toBe("一個 blog");
    expect(await read()).toBe(PUBLISHED);
    const kept = await runInDurableObject(
      env.VAULT.get(env.VAULT.idFromName(vault)),
      (_, { storage }) => [
        storage.sql.exec("SELECT * FROM published_files").toArray(),
        storage.sql.exec("SELECT * FROM publishing_attempts").toArray(),
      ],
    );
    expect(kept).toEqual([
      [{ repo: "octo/blog", published_to: TO, path: TO, blob: await blobOf(FILE) }],
      [],
    ]);
  });

  it("starts anew on what others added to the branch meanwhile", async () => {
    await ready();
    github.beforeMoving = () => github.commitByOther("posts/other.md", "別的文章");
    expect((await publish()).status).toBe(200);
    expect(github.messages()[0]).toBe("Publish walk");
    expect([github.fileAt("posts/other.md"), github.fileAt(TO)]).toEqual(["別的文章", FILE]);
  });

  it("gives up when others keep adding to it", async () => {
    await ready();
    const again = async () => {
      await github.commitByOther("posts/other.md", crypto.randomUUID());
      github.beforeMoving = again;
    };
    github.beforeMoving = again;
    expect(await problemOf(publish())).toEqual(problem("busy"));
    expect(await read()).toBe(TEXT);
  });

  it("does not take a place something is at", async () => {
    await ready();
    await github.commitByOther(TO, "別人的");
    expect(await problemOf(publish())).toEqual(problem("taken"));
    expect(github.fileAt(TO)).toBe("別人的");
    await github.commitByOther(TO, undefined);
    await github.commitByOther("posts/2026", "一個檔案");
    expect(await problemOf(publish())).toEqual(problem("taken"));
    expect(await read()).toBe(TEXT);
  });

  it("sends nothing but what was shown", async () => {
    await ready();
    await put(NOTE, `${TEXT}還有這句。\n`);
    expect(await problemOf(publish())).toEqual(problem("outdated"));
    await put(NOTE, TEXT);
    await configure({ properties: [] });
    expect(await problemOf(publish())).toEqual(problem("outdated"));
    expect(await problemOf(publish({}, "寫作/沒有.md"))).toEqual(problem("outdated"));
    expect(github.fileAt(TO)).toBeUndefined();
  });

  it("refuses a note that cannot be sent as it is", async () => {
    await ready();
    const text = `${TEXT}![[圖.png]]\n`;
    await put(NOTE, text);
    expect(await problemOf(publish({ text }))).toEqual(problem("noImages"));
    await put(NOTE, TEXT);
    expect(await problemOf(publish({ name: "../walk" }))).toEqual(problem("obstacles"));
  });

  it("asks for a token of the repo in the settings", async () => {
    await configure();
    await put(NOTE, TEXT);
    expect(await problemOf(publish())).toEqual(problem("noToken"));
    await storeToken();
    await configure({ repo: "octo/other" });
    github.calls.length = 0;
    expect(await problemOf(publish())).toEqual(problem("anotherRepo"));
    expect(github.calls).toEqual([]);
    await configure({ repo: "Octo/Blog" });
    expect((await publish()).status).toBe(200);
  });

  it.each<[string, string, Trouble, string]>([
    ["the token expired", "GET /git/ref", BAD_CREDENTIALS, "tokenRefused"],
    [
      "the token may not write any more",
      "POST /git/blobs",
      { status: 403, message: "Resource not accessible by personal access token" },
      "noWriting",
    ],
    ["the branch is protected", "PATCH /git/refs", PROTECTED, "protected"],
    ["GitHub cannot be reached", "GET /git/ref", "unreachable", "unreachable"],
    [
      "GitHub has trouble",
      "POST /git/trees",
      { status: 502, message: "Server Error" },
      "unreachable",
    ],
    ["too much was asked", "PATCH /git/refs", { status: 429, message: "Too many" }, "limited"],
  ])("when %s, says so and leaves note and repo as they were", async (_, at, trouble, why) => {
    await ready();
    github.troubles.set(at, trouble);
    expect(await problemOf(publish())).toEqual(problem(why));
    expect(await read()).toBe(TEXT);
    expect(github.messages()).toHaveLength(2);
    github.troubles.clear();
    expect((await publish()).status).toBe(200);
    expect(github.messages()).toHaveLength(3);
  });

  it("gives the note its properties without what was written meanwhile being lost", async () => {
    await ready();
    github.beforeMoving = () =>
      put(NOTE, `---\ntitle: 新的標題\ntags: 河\n---\n${TEXT}又寫了一句。\n`);
    expect(await (await publish()).json()).toMatchObject({ written: true });
    expect(await read()).toBe(`---
title: 新的標題
tags: 河
date: 2026-12-30
published: https://blog.example/2026-12-30_walk
published_to: ${TO}
---
${TEXT}又寫了一句。
`);
  });

  it("finds a note moved meanwhile, and says when it is gone", async () => {
    await ready();
    const moved = "歸檔/散步.md";
    github.beforeMoving = () =>
      call(
        token,
        "POST",
        apiPaths.move(vault),
        JSON.stringify({ from: "寫作", to: "歸檔", links: "rewrite" }),
      );
    expect(await (await publish()).json()).toMatchObject({ written: true });
    expect(await read(moved)).toBe(PUBLISHED);

    await put(NOTE, TEXT);
    github.beforeMoving = () => deleteNote();
    expect(await (await publish({ name: "again" })).json()).toMatchObject({ written: false });
    expect((await call(token, "GET", apiPaths.file(vault, NOTE))).status).toBe(404);
    // Back from the trash, it is known to be the one published.
    await restoreNote();
    expect(await (await publish({ name: "again" })).json()).toMatchObject({
      earlier: true,
      written: true,
    });
    expect(await read()).toContain("published_to: posts/2026/2026-12-30_again/content.md");
  });

  it("looks at the note again before each time it asks the branch", async () => {
    await ready();
    github.beforeMoving = async () => {
      await github.commitByOther("posts/other.md", "別的文章");
      await put(NOTE, `${TEXT}還沒看過的。\n`);
    };
    expect(await problemOf(publish())).toEqual(problem("outdated"));
    expect(github.fileAt(TO)).toBeUndefined();
  });

  it("does not publish a note twice", async () => {
    await ready();
    await publish();
    expect(await problemOf(publish({ text: PUBLISHED, name: "again" }))).toEqual(
      problem("published"),
    );
    expect(github.messages()).toHaveLength(3);
  });

  it.each(["walk", "stroll"])(
    "from two devices at once, the other as %s, does so once",
    async (name) => {
      await ready();
      let other: unknown;
      github.beforeMoving = async () => {
        other = await problemOf(publish({ name }));
      };
      expect(await (await publish()).json()).toMatchObject({ earlier: false, written: true });
      expect(other).toEqual(unfinished("underWay"));
      expect(github.messages()).toEqual(["Publish walk", "By someone else", "Start"]);
      expect(await read()).toBe(PUBLISHED);
      expect(await problemOf(publish({ name }))).toEqual(problem("published"));
    },
  );

  it("does not wait for good for a request that died", async () => {
    await ready();
    const stub = env.VAULT.get(env.VAULT.idFromName(vault));
    await stub.claimPublishing(notePath(NOTE));
    expect(await problemOf(publish())).toEqual(unfinished("underWay"));
    await aMinuteLater();
    expect((await publish()).status).toBe(200);
  });
});

describe("publishing a note with images", () => {
  const ASSETS = "posts/2026/2026-12-30_walk/assets";
  const IMAGES = "寫作/圖";
  /** Of every byte there is, and no whole number of three. */
  const BYTES = Uint8Array.from({ length: 1000 }, (_, index) => index % 256);
  const RIVER = `${IMAGES}/河 邊.png`;
  const images = { [RIVER]: BYTES };
  const text = `${TEXT}![[河 邊.png|300]]\n`;
  const readyWith = async (note = text) => {
    await ready();
    await put(NOTE, note);
    await putImage(RIVER, BYTES);
  };

  it("puts them into the same commit, byte for byte, and remembers them", async () => {
    const other = Uint8Array.of(1, 2);
    const note = `${text}![橋](別的/更裡面/河%20邊.png)\n`;
    await readyWith(note);
    await putImage("別的/更裡面/河 邊.png", other);
    const seen = { [RIVER]: BYTES, "別的/更裡面/河 邊.png": other };
    expect((await publish({ text: note, images: seen })).status).toBe(200);
    expect(github.messages()).toEqual(["Publish walk", "By someone else", "Start"]);
    const [first, second] = [`${ASSETS}/河 邊.png`, `${ASSETS}/河 邊-2.png`];
    expect(github.bytesAt(first)).toEqual(BYTES);
    expect(github.bytesAt(second)).toEqual(other);
    expect(github.fileAt(TO)).toBe(
      `${FILE}![](./assets/河%20邊.png)\n![橋](./assets/河%20邊-2.png)\n`,
    );
    const kept = await runInDurableObject(
      env.VAULT.get(env.VAULT.idFromName(vault)),
      (_, { storage }) =>
        storage.sql.exec("SELECT path, blob FROM published_files ORDER BY rowid").toArray(),
    );
    expect(kept).toEqual([
      { path: TO, blob: await blobOf(github.fileAt(TO) ?? "") },
      { path: first, blob: await blobOf(BYTES) },
      { path: second, blob: await blobOf(other) },
    ]);
  });

  it("refuses an image that is not the one seen, or not there any more", async () => {
    await readyWith();
    await putImage(RIVER, Uint8Array.of(9));
    expect(await problemOf(publish({ text, images }))).toEqual(problem("outdated"));
    await deleteNote(RIVER);
    expect(await problemOf(publish({ text, images }))).toEqual(problem("noImages"));
    expect(github.pathsIn("posts")).toEqual([]);
    expect(await read()).toBe(text);
  });

  it("refuses one replaced while the others are sent", async () => {
    await readyWith();
    github.before.set("tree", () => putImage(RIVER, Uint8Array.of(9)));
    expect(await problemOf(publish({ text, images }))).toEqual(problem("outdated"));
    expect(github.pathsIn("posts")).toEqual([]);
  });

  it("refuses one that is too large, whatever the app says", async () => {
    await readyWith();
    const large = new Uint8Array(MAX_IMAGE_BYTES + 1);
    await putImage(RIVER, large);
    expect(await problemOf(publish({ text, images: { [RIVER]: large } }))).toEqual(
      problem("obstacles"),
    );
    expect(github.calls.filter(({ path }) => path === "/git/blobs")).toHaveLength(1);
  });

  it("sends each once, though others add to the branch meanwhile", async () => {
    await readyWith();
    github.beforeMoving = () => github.commitByOther("posts/other.md", "別的文章");
    expect((await publish({ text, images })).status).toBe(200);
    // One of them is from when the token was checked.
    expect(github.calls.filter(({ path }) => path === "/git/blobs")).toHaveLength(3);
    expect(github.bytesAt(`${ASSETS}/河 邊.png`)).toEqual(BYTES);
  });

  it("writes over no file of others, but over the same image left there", async () => {
    await readyWith();
    await github.commitByOther(`${ASSETS}/河 邊.png`, "別人的");
    expect(await problemOf(publish({ text, images }))).toEqual(problem("taken"));
    await github.commitByOther(`${ASSETS}/河 邊.png`, BYTES);
    expect((await publish({ text, images })).status).toBe(200);
  });

  it("leaves the note and the repo as they were when one does not get there", async () => {
    await readyWith();
    github.troubles.set("POST /git/blobs", "unreachable");
    expect(await problemOf(publish({ text, images }))).toEqual(problem("unreachable"));
    github.troubles.delete("POST /git/blobs");
    expect([await read(), github.pathsIn("posts")]).toEqual([text, []]);
    expect((await publish({ text, images })).status).toBe(200);
  });

  it.each(["head", "get"] as const)(
    "says so when an image cannot be read (%s), and the note is free for the next try",
    async (method) => {
      await readyWith();
      const hash = await sha256Hex(BYTES);
      const asBefore = env.ATTACHMENTS[method].bind(env.ATTACHMENTS);
      // The settings are in R2 too, and can be read.
      const reading = vi
        .spyOn(env.ATTACHMENTS, method)
        .mockImplementation((key: string) =>
          key === hash ? Promise.reject(new Error("R2: 10001")) : asBefore(key),
        );
      expect(await problemOf(publish({ text, images }))).toEqual(problem("imagesFailed"));
      expect(github.pathsIn("posts")).toEqual([]);
      reading.mockRestore();
      expect((await publish({ text, images })).status).toBe(200);
    },
  );

  it("leaves the note free for the next try whatever goes wrong", async () => {
    await readyWith();
    github.before.set("image", async () => panic("a defect"));
    await expect(publish({ text, images })).rejects.toThrow("a defect");
    expect((await publish({ text, images })).status).toBe(200);
  });

  it("stays this request's alone however long they take", async () => {
    await readyWith();
    github.before.set("tree", async () => {
      // Without the image's own renewal, the claim would be over by now.
      const { since } = await runInDurableObject(
        env.VAULT.get(env.VAULT.idFromName(vault)),
        (_, { storage }) =>
          storage.sql.exec<{ since: number }>("SELECT since FROM publishing_claims").one(),
      );
      expect(Date.now() - since).toBeLessThan(5_000);
    });
    github.before.set("image", aMinuteLessALittle);
    expect((await publish({ text, images })).status).toBe(200);
  });

  it("has a piece of one image at a time in the Worker, of large ones too", async () => {
    await ready();
    const large = Array.from({ length: 6 }, (_, index) => `${IMAGES}/${index}.png`);
    const note = large
      .map((path) => `![](/${path})`)
      .join("\n")
      .replaceAll("(/", "(");
    await put(NOTE, note);
    const seen: Record<string, Uint8Array<ArrayBuffer>> = {};
    for (const [index, path] of large.entries()) {
      const bytes = new Uint8Array(16_000_000).fill(index + 1);
      await putImage(path, bytes);
      seen[path] = bytes;
    }
    const watched = github.watchBodies();
    expect((await publish({ text: note, images: seen })).status).toBe(200);
    expect(watched.bodies).toHaveLength(6);
    expect(watched.mostAtOnce).toBe(1);
    for (const { largest, total } of watched.bodies) {
      expect(total).toBe(base64BodyLength(16_000_000));
      expect(largest).toBeLessThan(1_000_000);
    }
    expect(github.pathsIn(ASSETS)).toHaveLength(6);
  });
});

describe("a try whose end nobody heard", () => {
  /** The branch took the commit, but neither GitHub's answer nor what it is at came through. */
  const lose = async (shown?: Shown) => {
    await ready();
    github.troubles.set("PATCH /git/refs", "lost");
    github.beforeMoving = async () => github.troubles.set("GET /git/ref", "unreachable");
    expect(await problemOf(publish(shown))).toEqual(unfinished("unsure"));
    github.troubles.clear();
    expect(github.messages()).toHaveLength(3);
    expect(await read()).toBe(TEXT);
  };
  const completed = { url: "https://blog.example/2026-12-30_walk", earlier: true, written: true };

  it("is completed by the next one, with nothing sent again", async () => {
    await lose();
    expect(await (await publish()).json()).toEqual(completed);
    expect(await read()).toBe(PUBLISHED);
    expect(github.messages()).toHaveLength(3);
  });

  it("also on another day, with another name, and the note written in and moved since", async () => {
    await lose();
    const text = `${TEXT}隔天又寫。\n`;
    await put(NOTE, text);
    const moved = "歸檔/散步.md";
    await call(
      token,
      "POST",
      apiPaths.move(vault),
      JSON.stringify({ from: NOTE, to: moved, links: "rewrite" }),
    );
    const next = await publish({ day: "2026-12-31", name: "stroll", text }, moved);
    expect(await next.json()).toEqual(completed);
    expect(await read(moved)).toBe(`${PUBLISHED}隔天又寫。\n`);
    expect(github.messages()).toHaveLength(3);
  });

  it("also when someone changed the article since", async () => {
    await lose();
    await github.commitByOther(TO, "改過的");
    expect(await (await publish()).json()).toEqual(completed);
    expect(github.fileAt(TO)).toBe("改過的");
  });

  it("is no try of another note, nor of a new one where it was", async () => {
    await lose();
    await deleteNote();
    await put("別的.md", TEXT);
    expect(await problemOf(publish({}, "別的.md"))).toEqual(problem("taken"));
    await put(NOTE, TEXT);
    expect(await problemOf(publish())).toEqual(problem("taken"));
    // The note itself, once it is back.
    await deleteNote();
    const stub = env.VAULT.get(env.VAULT.idFromName(vault));
    const first = (await stub.trash()).at(-1);
    await stub.restoreTrashed(first?.id ?? "");
    expect(await (await publish()).json()).toEqual(completed);
  });

  it("is completed before another note is published there, whose record it would take", async () => {
    await lose();
    await put("別的.md", TEXT);
    expect(await problemOf(publish({}, "別的.md"))).toEqual(problem("taken"));
    expect(await read()).toBe(PUBLISHED);
  });

  it("is told of, and completed whatever the note says by now", async () => {
    await ready();
    const asked = async () =>
      (await call(token, "GET", publishingPaths.state(vault, notePath(NOTE)))).json();
    expect(await asked()).not.toHaveProperty("unfinished");
    github.troubles.set("PATCH /git/refs", "lost");
    github.beforeMoving = async () => github.troubles.set("GET /git/ref", "unreachable");
    await publish();
    expect(await problemOf(publish())).toEqual(unfinished("unreachable"));
    expect(await asked()).toMatchObject({ unfinished: true });
    github.troubles.clear();
    await put(NOTE, `${TEXT}![[圖.png]]\n`);
    const nothing = JSON.stringify({ day: "2026-12-30", name: "", answers: {}, hash: "" });
    const next = await call(token, "POST", publishingPaths.publish(vault, notePath(NOTE)), nothing);
    expect(await next.json()).toEqual(completed);
    expect(await asked()).not.toHaveProperty("unfinished");
  });

  it("is waited for while the branch may still take it", async () => {
    await ready();
    github.troubles.set("PATCH /git/refs", "late");
    expect(await problemOf(publish())).toEqual(unfinished("unsure"));
    github.troubles.clear();
    expect(await problemOf(publish({ name: "stroll" }))).toEqual(unfinished("unsure"));
    await github.arrive();
    expect(await (await publish({ name: "stroll" })).json()).toEqual(completed);
    expect(github.messages()).toHaveLength(3);
  });

  it("that came to nothing leaves the next one free after a while", async () => {
    await ready();
    github.troubles.set("PATCH /git/refs", "unreachable");
    expect(await problemOf(publish())).toEqual(unfinished("unsure"));
    github.troubles.clear();
    await aMinuteLater();
    expect(await (await publish({ name: "stroll" })).json()).toMatchObject({ earlier: false });
    expect(github.messages()).toHaveLength(3);
  });

  it("is known at once when only GitHub's answer was lost", async () => {
    await ready();
    github.troubles.set("PATCH /git/refs", "lost");
    expect(await (await publish()).json()).toMatchObject({ earlier: false, written: true });
  });
});

describe("updating an article", () => {
  const FOLDER = "posts/2026/2026-12-30_walk";
  const CAT = "寫作/貓.png";
  const DOG = "寫作/狗.png";
  const bytes = (one: number) => Uint8Array.of(one, 2, 3);
  const EDITED = PUBLISHED.replace("走走", "走很久");
  const EDITED_FILE = FILE.replace("走走", "走很久");
  /** The note is published, and then says this. */
  const readyWith = async (text = EDITED) => {
    await ready();
    expect((await publish()).status).toBe(200);
    await put(NOTE, text);
  };
  const update = (shown: Shown = {}, note = NOTE) =>
    publish({ text: EDITED, day: "2027-05-05", name: "", update: {}, ...shown }, note);
  /** Two notes show an image each: published, with the cat; and then with the dog in its place. */
  const readyWithImages = async () => {
    await ready();
    const text = `${TEXT}![[貓.png]]\n`;
    await put(NOTE, text);
    await putImage(CAT, bytes(1));
    await putImage(DOG, bytes(7));
    expect((await publish({ text, images: { [CAT]: bytes(1) } })).status).toBe(200);
    const withDog = `${PUBLISHED}![[狗.png]]\n`;
    await put(NOTE, withDog);
    return { text: withDog, images: { [DOG]: bytes(7) } };
  };
  const inVault = <T>(act: (sql: SqlStorage) => T) =>
    runInDurableObject(env.VAULT.get(env.VAULT.idFromName(vault)), (_, { storage }) =>
      act(storage.sql),
    );
  /** What only this version of the server keeps, as if the article were from before it. */
  const forgetWhatIsNew = () =>
    inVault((sql) => {
      sql.exec("DELETE FROM published_articles");
      sql.exec("DELETE FROM git_blobs");
    });
  const askedAbout = async (shown?: Shown) => {
    const asked = parsePublishingRefusal(await problemOf(update(shown)));
    return asked?.changed ?? panic(`not asked, but told ${asked?.problem}`);
  };

  it("sends the same article again, as one commit, and the note stays as it is", async () => {
    await readyWith();
    expect(await (await update()).json()).toEqual({
      url: "https://blog.example/2026-12-30_walk",
      earlier: false,
      written: true,
    });
    expect(github.messages().slice(0, 2)).toEqual(["Update walk", "Publish walk"]);
    expect(github.pathsIn("posts")).toEqual([TO]);
    expect(github.fileAt(TO)).toBe(EDITED_FILE);
    expect(await read()).toBe(EDITED);
    expect(await articleOf()).toMatchObject({
      files: [{ path: TO, blob: await blobOf(EDITED_FILE) }],
      day: "2026-12-30",
      name: "walk",
    });
  });

  it("is of the same article once the note is moved and the settings go elsewhere", async () => {
    await readyWith();
    const settings = { path: "blog/{name}/index.md", url: "https://new.example/{name}" };
    await configure(settings);
    const moved = "歸檔/2026/河邊.md";
    const body = JSON.stringify({ from: NOTE, to: moved, links: "rewrite" });
    await call(token, "POST", apiPaths.move(vault), body);
    expect((await update({ settings }, moved)).status).toBe(200);
    expect(github.fileAt(TO)).toBe(EDITED_FILE);
    expect(github.pathsIn("blog")).toEqual([]);
    expect(await read(moved)).toBe(EDITED);
  });

  it("gives the note a property added since, with the day it was published", async () => {
    await readyWith(PUBLISHED);
    const settings = {
      properties: [
        ...PROPERTIES,
        { name: "day", from: "auto", value: "{date}", list: false, unknown: {} } as const,
      ],
    };
    await configure(settings);
    expect((await update({ settings, text: PUBLISHED })).status).toBe(200);
    expect(github.fileAt(TO)).toContain("day: 2026-12-30\n");
    expect(await read()).toContain("day: 2026-12-30\n");
  });

  it("makes no commit when the repo has all of it already", async () => {
    await readyWith();
    await github.commitByOther(TO, EDITED_FILE);
    const commits = github.messages().length;
    expect(await (await update()).json()).toMatchObject({ unchanged: true, written: true });
    expect(github.messages()).toHaveLength(commits);
    // It is known by now to be what was sent.
    expect((await articleOf())?.files).toEqual([{ path: TO, blob: await blobOf(EDITED_FILE) }]);
    expect(await inVault((sql) => sql.exec("SELECT * FROM publishing_attempts").toArray())).toEqual(
      [],
    );
  });

  it("takes away the images it uses no more, and leaves the files of others", async () => {
    const shown = await readyWithImages();
    await github.commitByOther(`${FOLDER}/content.ja.md`, "散歩");
    await github.commitByOther(`${FOLDER}/assets/ja.png`, bytes(5));
    const commits = github.messages().length;
    expect((await update(shown)).status).toBe(200);
    expect(github.messages()).toHaveLength(commits + 1);
    expect(github.pathsIn("posts")).toEqual([
      `${FOLDER}/assets/ja.png`,
      `${FOLDER}/assets/狗.png`,
      `${FOLDER}/content.ja.md`,
      TO,
    ]);
    expect(github.bytesAt(`${FOLDER}/assets/狗.png`)).toEqual(bytes(7));
  });

  it("writes over no file of others that has the name of a new image", async () => {
    const shown = await readyWithImages();
    const theirs = `${FOLDER}/assets/狗.png`;
    await github.commitByOther(theirs, "別人的");
    expect(await problemOf(update(shown))).toEqual({ ...problem("occupied"), occupied: [theirs] });
    expect(github.fileAt(theirs)).toBe("別人的");
    expect(github.pathsIn("posts")).toContain(`${FOLDER}/assets/貓.png`);
  });

  it("asks before it writes over what was changed elsewhere, and only over what was seen", async () => {
    await readyWith();
    await github.commitByOther(TO, "在 GitHub 改的");
    const first = await askedAbout();
    expect(first).toMatchObject({ paths: [TO], gone: false, known: true });
    expect(await askedAbout()).toEqual(first);
    await github.commitByOther(TO, "又改了");
    const second = await askedAbout({ update: { overwrite: first.state } });
    expect(second.state).not.toBe(first.state);
    expect(github.fileAt(TO)).toBe("又改了");
    expect((await update({ update: { overwrite: second.state } })).status).toBe(200);
    expect(github.fileAt(TO)).toBe(EDITED_FILE);
  });

  it("asks again when it is changed right before the branch takes it", async () => {
    await readyWith();
    github.beforeMoving = () => github.commitByOther(TO, "在 GitHub 改的");
    expect(await askedAbout()).toMatchObject({ paths: [TO] });
    expect(github.fileAt(TO)).toBe("在 GitHub 改的");
  });

  it("asks about an image changed elsewhere, also one it would take away", async () => {
    const shown = await readyWithImages();
    const cat = `${FOLDER}/assets/貓.png`;
    await github.commitByOther(cat, bytes(9));
    const asked = await askedAbout(shown);
    expect(asked.paths).toEqual([cat]);
    expect((await update({ ...shown, update: { overwrite: asked.state } })).status).toBe(200);
    expect(github.pathsIn("posts")).not.toContain(cat);
  });

  it("asks whether to put it back when it is gone", async () => {
    await readyWith();
    await github.commitByOther(TO, undefined);
    const asked = await askedAbout();
    expect(asked).toMatchObject({ paths: [TO], gone: true });
    expect((await update({ update: { overwrite: asked.state } })).status).toBe(200);
    expect(github.fileAt(TO)).toBe(EDITED_FILE);
  });

  it("asks when it is not known what was sent: another repo, or a place the note alone names", async () => {
    await readyWith();
    await inVault((sql) => sql.exec("UPDATE published_files SET repo = 'octo/old'"));
    expect(await articleOf()).toEqual({
      repo: "octo/blog",
      to: TO,
      day: "2026-12-30",
      name: "walk",
    });
    expect(await askedAbout()).toMatchObject({ paths: [TO], gone: false, known: false });

    const other = "docs/guide.md";
    await github.commitByOther(other, "別的文章");
    const text = EDITED.replace(TO, other);
    await put(NOTE, text);
    expect(await askedAbout({ text })).toMatchObject({ paths: [other], known: false });
    expect(github.fileAt(other)).toBe("別的文章");
    const workflow = EDITED.replace(TO, ".github/workflows/deploy.yml");
    await put(NOTE, workflow);
    expect(await problemOf(update({ text: workflow }))).toEqual(problem("obstacles"));
  });

  it("works for an article from before the server kept any more than its files", async () => {
    const shown = await readyWithImages();
    await forgetWhatIsNew();
    const withCat = `${PUBLISHED}![[貓.png]]\n`;
    await put(NOTE, withCat);
    const reading = vi.spyOn(env.ATTACHMENTS, "get");
    const readsOfImages = async () => {
      const hash = await sha256Hex(bytes(1));
      return reading.mock.calls.filter(([key]) => key === hash).length;
    };
    const files = [
      { path: TO, blob: await blobOf(github.fileAt(TO) ?? "") },
      {
        path: `${FOLDER}/assets/貓.png`,
        blob: await blobOf(bytes(1)),
        hash: await sha256Hex(bytes(1)),
      },
    ];
    expect(await articleOf()).toEqual({ repo: "octo/blog", to: TO, files });
    await articleOf();
    // Read once, and never again.
    expect(await readsOfImages()).toBe(1);
    await put(NOTE, shown.text);
    expect((await update(shown)).status).toBe(200);
    expect(github.pathsIn("posts")).toEqual([`${FOLDER}/assets/狗.png`, TO]);
    expect(github.messages()[0]).toBe("Update walk");
  });

  it("changes an image edited in place where it is, which a translation shows too", async () => {
    await readyWithImages();
    const text = `${PUBLISHED}![[貓.png]]\n`;
    await put(NOTE, text);
    await putImage(CAT, bytes(4));
    expect((await update({ text, images: { [CAT]: bytes(4) } })).status).toBe(200);
    expect(github.pathsIn("posts")).toEqual([`${FOLDER}/assets/貓.png`, TO]);
    expect(github.bytesAt(`${FOLDER}/assets/貓.png`)).toEqual(bytes(4));
  });

  it("says that it cannot tell of the article, not that there is none, when R2 does not answer", async () => {
    await readyWithImages();
    await put(NOTE, `${PUBLISHED}![[貓.png]]\n`);
    await forgetWhatIsNew();
    const asked = () => call(token, "GET", publishingPaths.state(vault, notePath(NOTE)));
    const reading = vi
      .spyOn(env.ATTACHMENTS, "get")
      .mockImplementation(() => Promise.reject(new Error("R2: 10001")));
    expect((await asked()).status).toBe(503);
    reading.mockRestore();
    expect((await asked()).status).toBe(200);
  });

  it("leaves everything as it was when it cannot be done", async () => {
    await readyWith();
    github.troubles.set("PATCH /git/refs", PROTECTED);
    expect(await problemOf(update())).toEqual(problem("protected"));
    github.troubles.clear();
    expect([github.fileAt(TO), await read()]).toEqual([FILE, EDITED]);
    expect((await articleOf())?.files).toEqual([{ path: TO, blob: await blobOf(FILE) }]);
  });

  it("is no update of a note that is not published, nor publishes one that is", async () => {
    await ready();
    expect(await problemOf(update({ text: TEXT }))).toEqual(problem("outdated"));
    await publish();
    expect(await problemOf(publish({ text: PUBLISHED }))).toEqual(problem("published"));
    expect(github.messages()).toHaveLength(3);
  });

  describe("whose end nobody heard", () => {
    const lose = async (shown?: Shown) => {
      github.troubles.set("PATCH /git/refs", "lost");
      github.beforeMoving = async () => github.troubles.set("GET /git/ref", "unreachable");
      expect(await problemOf(update(shown))).toEqual(unfinished("unsure"));
      github.troubles.clear();
    };

    it("is completed by the next one, with nothing sent again, whoever changed it since", async () => {
      await readyWith();
      await lose();
      await github.commitByOther(TO, "在 GitHub 改的");
      const later = EDITED.replace("很久", "更久");
      await put(NOTE, later);
      expect(await (await update({ text: later })).json()).toMatchObject({ earlier: true });
      expect(github.fileAt(TO)).toBe("在 GitHub 改的");
      expect(await askedAbout({ text: later })).toMatchObject({ paths: [TO], known: true });
    });

    it("is not taken for done when it is not, though the article reads the same", async () => {
      await readyWithImages();
      // The same words, and another picture by the same name.
      const text = `${PUBLISHED}![[貓.png]]\n`;
      await put(NOTE, text);
      await inVault((sql) => sql.exec("DELETE FROM published_files WHERE path LIKE '%assets%'"));
      await github.commitByOther(`${FOLDER}/assets/貓.png`, undefined);
      github.troubles.set("PATCH /git/refs", "unreachable");
      const images = { [CAT]: bytes(1) };
      expect(await problemOf(update({ text, images }))).toEqual(unfinished("unsure"));
      github.troubles.clear();
      await aMinuteLater();
      expect(await (await update({ text, images })).json()).toMatchObject({ earlier: false });
      expect(github.bytesAt(`${FOLDER}/assets/貓.png`)).toEqual(bytes(1));
    });

    it("that was only to take an image away is not taken for done while that is there", async () => {
      const shown = await readyWithImages();
      // Someone else put the rest there already.
      const cat = `${FOLDER}/assets/貓.png`;
      await github.commitByOther(TO, `${FILE}![](./assets/狗.png)\n`);
      await github.commitByOther(`${FOLDER}/assets/狗.png`, bytes(7));
      github.troubles.set("PATCH /git/refs", "unreachable");
      expect(await problemOf(update(shown))).toEqual(unfinished("unsure"));
      github.troubles.clear();
      await aMinuteLater();
      expect(github.pathsIn("posts")).toContain(cat);
      expect(await (await update(shown)).json()).toMatchObject({ earlier: false });
      expect(github.pathsIn("posts")).not.toContain(cat);
    });

    it("is completed before a copy of the note updates the article", async () => {
      await readyWith();
      await lose();
      const copy = "寫作/散步 2.md";
      const text = EDITED.replace("很久", "更久");
      await put(copy, text);
      expect(await (await update({ text }, copy)).json()).toMatchObject({ earlier: false });
      expect(github.fileAt(TO)).toBe(FILE.replace("走走", "走更久"));
      expect(github.messages().slice(0, 3)).toEqual(["Update walk", "Update walk", "Publish walk"]);
      expect(await (await update()).json()).toMatchObject({ earlier: false });
    });

    it("of a note in the trash, does not come to be what was last sent", async () => {
      await readyWith();
      const copy = "寫作/散步 2.md";
      const text = EDITED.replace("很久", "更久");
      await put(copy, text);
      await lose();
      await deleteNote();
      expect((await update({ text }, copy)).status).toBe(200);
      await restoreNote();
      expect(await (await update()).json()).toMatchObject({ earlier: true });
      const sent = [{ path: TO, blob: await blobOf(FILE.replace("走走", "走更久")) }];
      expect((await articleOf())?.files).toEqual(sent);
    });
  });

  it("is done by one at a time, of a note and of its copy too", async () => {
    await readyWith();
    const copy = "寫作/散步 2.md";
    await put(copy, EDITED);
    const others: unknown[] = [];
    github.beforeMoving = async () => {
      others.push(await problemOf(update()), await problemOf(update({}, copy)));
    };
    expect((await update()).status).toBe(200);
    expect(others.map((other) => parsePublishingRefusal(other)?.problem)).toEqual([
      "underWay",
      "underWay",
    ]);
  });
});

describe("taking an article down", () => {
  const FOLDER = "posts/2026/2026-12-30_walk";
  const JA = `${FOLDER}/content.ja.md`;
  /** What is left of the note: the title was asked for, the day was not. */
  const LEFT = `---\ntitle: 散步\n---\n\n${TEXT}`;
  const down = {
    url: "https://blog.example/2026-12-30_walk",
    earlier: false,
    written: true,
    unpublished: TO,
  };
  const published = async () => {
    await ready();
    expect((await publish()).status).toBe(200);
  };
  const kept = () =>
    runInDurableObject(env.VAULT.get(env.VAULT.idFromName(vault)), (_, { storage }) =>
      ["published_files", "published_articles", "publishing_attempts"].map(
        (table) => storage.sql.exec(`SELECT * FROM ${table}`).toArray().length,
      ),
    );

  it("takes its whole folder out of the repo as one commit, and what says it is published out of the note", async () => {
    await published();
    await github.commitByOther(JA, "散歩");
    await github.commitByOther(`${FOLDER}/assets/ja/圖.png`, Uint8Array.of(1));
    await github.commitByOther("posts/2026/2026-12-30_walk-2/content.md", "別的文章");
    const asked = await removalOf();
    expect(asked).toMatchObject({ folder: FOLDER, count: 3, known: true });
    expect(new Set(asked.others)).toEqual(new Set([JA, `${FOLDER}/assets/ja/圖.png`]));
    expect(github.pathsIn(FOLDER)).toHaveLength(3);
    const commits = github.messages().length;
    expect(await (await unpublish(asked.state)).json()).toEqual(down);
    expect(github.messages()).toHaveLength(commits + 1);
    expect(github.messages()[0]).toBe("Unpublish walk");
    expect(github.pathsIn("posts")).toEqual(["posts/2026/2026-12-30_walk-2/content.md"]);
    expect(github.fileAt("README.md")).toBe("一個 blog");
    expect(await read()).toBe(LEFT);
    expect(await kept()).toEqual([0, 0, 0]);
  });

  it("leaves a note that can be published again, in the same place on the same day", async () => {
    await published();
    await unpublish((await removalOf()).state);
    expect(await problemOf(unpublish())).toEqual(problem("notPublished"));
    expect(await (await publish({ text: LEFT })).json()).toMatchObject({ earlier: false });
    expect(github.fileAt(TO)).toBe(FILE);
    expect(await read()).toBe(PUBLISHED);
  });

  it("takes away files that are no plain ones too", async () => {
    await published();
    github.modes.set(await blobOf("content.md"), "120000");
    await github.commitByOther(`${FOLDER}/index.txt`, "content.md");
    expect((await unpublish((await removalOf()).state)).status).toBe(200);
    expect(github.pathsIn("posts")).toEqual([]);
  });

  it("asks again when the folder is another by then, also right before the branch takes it", async () => {
    await published();
    const first = await removalOf();
    await github.commitByOther(JA, "散歩");
    const second = await removalOf(first.state);
    expect(second.others).toEqual([JA]);
    github.beforeMoving = () => github.commitByOther(JA, "散歩した");
    const third = await removalOf(second.state);
    expect(github.fileAt(JA)).toBe("散歩した");
    expect(await read()).toBe(PUBLISHED);
    // What others do elsewhere in the repo is no matter.
    github.beforeMoving = () => github.commitByOther("posts/other/content.md", "別的");
    expect((await unpublish(third.state)).status).toBe(200);
    expect(github.pathsIn("posts")).toEqual(["posts/other/content.md"]);
  });

  it("takes nothing away once only the article's own file is gone, and clears the note", async () => {
    await published();
    await github.commitByOther(JA, "散歩");
    await github.commitByOther(`${FOLDER}/part-2/content.md`, "別的文章");
    expect(await problemOf(unpublish())).toMatchObject(problem("otherArticles"));
    // As the person is told to do.
    await github.commitByOther(TO, undefined);
    const commits = github.messages().length;
    const asked = await removalOf();
    expect(asked).toMatchObject({ folder: FOLDER, count: 0, others: [] });
    expect(await (await unpublish(asked.state)).json()).toEqual(down);
    expect(github.messages()).toHaveLength(commits);
    expect(github.pathsIn(FOLDER)).toEqual([JA, `${FOLDER}/part-2/content.md`]);
    expect([await read(), await kept()]).toEqual([LEFT, [0, 0, 0]]);
  });

  it("asks again when the note or the settings are of another place since, also where that has nothing", async () => {
    await published();
    const { state: agreed } = await removalOf();
    await put(NOTE, PUBLISHED.replace("_walk/", "_stroll/"));
    expect(await removalOf(agreed)).toMatchObject({ count: 0 });
    await put(NOTE, PUBLISHED);
    github.branch("next");
    await github.commitByOther(TO, undefined, "next");
    await configure({ branch: "next" });
    expect(await removalOf(agreed)).toMatchObject({ count: 0 });
    expect(await read()).toBe(PUBLISHED);
  });

  it("can take the last file of the repo away, and it be published to again", async () => {
    await published();
    await github.commitByOther("README.md", undefined);
    expect((await unpublish((await removalOf()).state)).status).toBe(200);
    expect(github.messages()[0]).toBe("Unpublish walk");
    expect((await publish({ text: LEFT })).status).toBe(200);
    expect(github.fileAt(TO)).toBe(FILE);
  });

  it("says so when GitHub does not take a repo without files", async () => {
    await published();
    await github.commitByOther("README.md", undefined);
    github.takesEmpty = false;
    const { state: agreed } = await removalOf();
    expect(await problemOf(unpublish(agreed))).toEqual(problem("lastFiles"));
    expect([github.fileAt(TO), await read()]).toEqual([FILE, PUBLISHED]);
  });

  it("takes out what Kushi filled in, though the settings say another by now", async () => {
    await published();
    await configure({ properties: [] });
    expect((await unpublish((await removalOf()).state)).status).toBe(200);
    expect(await read()).toBe(LEFT);
  });

  it("knows what an update filled in too", async () => {
    await published();
    const series = { name: "series", from: "auto", value: "舊", list: false, unknown: {} } as const;
    const properties = [...SETTINGS.properties, series];
    await configure({ properties });
    const update = { text: PUBLISHED, name: "", update: {}, settings: { properties } };
    expect((await publish(update)).status).toBe(200);
    expect(await read()).toContain("series: 舊\n");
    await configure({ properties: [...SETTINGS.properties, { ...series, value: "新" }] });
    expect((await unpublish((await removalOf()).state)).status).toBe(200);
    expect(await read()).toBe(LEFT);
  });

  it("is done when the folder is not there any more, once that is agreed to", async () => {
    await published();
    await github.commitByOther(TO, undefined);
    const commits = github.messages().length;
    const asked = await removalOf();
    expect(asked).toMatchObject({ count: 0 });
    expect(await (await unpublish(asked.state)).json()).toEqual(down);
    expect(github.messages()).toHaveLength(commits);
    expect([await read(), await kept()]).toEqual([LEFT, [0, 0, 0]]);
  });

  it("is done when someone else took it away while the person was asked", async () => {
    await published();
    const { state: agreed } = await removalOf();
    await github.commitByOther(TO, undefined);
    expect(await (await unpublish(agreed)).json()).toEqual(down);
    // But nothing agreed to is not a folder that came back.
    expect((await publish({ text: LEFT })).status).toBe(200);
    expect(await removalOf(agreed.replace(/ .*/, " "))).toMatchObject({ count: 1 });
  });

  it("without a record of what was sent, tells of every file first", async () => {
    await published();
    await github.commitByOther(JA, "散歩");
    await runInDurableObject(env.VAULT.get(env.VAULT.idFromName(vault)), (_, { storage }) => {
      storage.sql.exec("DELETE FROM published_files");
    });
    const asked = await removalOf();
    expect(asked).toMatchObject({ known: false, count: 2 });
    expect(new Set(asked.others)).toEqual(new Set([TO, JA]));
  });

  it.each<[string, string, string]>([
    ["at the top of the repo", "content.md", "badPlace"],
    ["what GitHub runs", ".github/workflows/deploy.md", "badPlace"],
    ["outside it", "posts/../../content.md", "badPlace"],
    ["the folder of the whole site", "src/content.md", "otherArticles"],
    ["the folder of all articles", "posts/index.md", "otherArticles"],
  ])("never takes away %s, whatever the note says", async (_, place, why) => {
    await published();
    const others = [".github/workflows/deploy.yml", "src/app.ts", "src/posts/a/content.md"];
    for (const path of [...others, "src/content.md", "posts/index.md"]) {
      await github.commitByOther(path, "x");
    }
    await put(NOTE, PUBLISHED.replace(TO, place));
    const commits = github.messages().length;
    for (const agreed of [undefined, "", "a-tree"]) {
      expect(await problemOf(unpublish(agreed))).toMatchObject(problem(why));
    }
    expect(github.messages()).toHaveLength(commits);
    expect(github.fileAt(TO)).toBe(FILE);
  });

  it("nor a folder with an article of another note in it, sent or only said to be", async () => {
    await published();
    const inside = `${FOLDER}/content.part.md`;
    await github.commitByOther(inside, "別的文章");
    expect((await removalOf()).others).toEqual([inside]);
    await put("別的.md", `---\npublished_to: ${inside}\n---\n`);
    expect(await problemOf(unpublish())).toEqual({
      ...problem("otherArticles"),
      occupied: [inside],
    });
    await deleteNote("別的.md");
    await runInDurableObject(env.VAULT.get(env.VAULT.idFromName(vault)), (_, { storage }) => {
      storage.sql.exec("INSERT INTO published_files VALUES ('octo/blog', 'b.md', ?, 'x')", inside);
    });
    expect(await problemOf(unpublish())).toMatchObject(problem("otherArticles"));
  });

  it("keeps what was written in the note meanwhile, and what the person changed", async () => {
    await published();
    const { state: agreed } = await removalOf();
    github.beforeMoving = () =>
      put(NOTE, `${PUBLISHED.replace("date: 2026-12-30", "date: 2020-01-01")}還在寫。\n`);
    expect((await unpublish(agreed)).status).toBe(200);
    expect(await read()).toBe(`---\ntitle: 散步\ndate: 2020-01-01\n---\n\n${TEXT}還在寫。\n`);
  });

  it.each<[string, () => unknown, string]>([
    [
      "the token expired",
      () => github.troubles.set("GET /git/ref", BAD_CREDENTIALS),
      "tokenRefused",
    ],
    ["the token may only read", () => (github.mayWrite = false), "noWriting"],
    [
      "the branch is protected",
      () => github.troubles.set("PATCH /git/refs", PROTECTED),
      "protected",
    ],
    [
      "GitHub is not there",
      () => github.troubles.set("GET /git/trees", "unreachable"),
      "unreachable",
    ],
  ])("when %s, says so and leaves the note and the repo", async (_, given, why) => {
    await published();
    const { state: agreed } = await removalOf();
    given();
    expect(await problemOf(unpublish(agreed))).toEqual(problem(why));
    expect([github.fileAt(TO), await read()]).toEqual([FILE, PUBLISHED]);
    expect(await kept()).toEqual([1, 1, 0]);
  });

  it("leaves the copies of the note, whose update asks as for one that is gone", async () => {
    await published();
    const copy = "寫作/散步 2.md";
    await put(copy, PUBLISHED);
    await unpublish((await removalOf()).state);
    expect(await read(copy)).toBe(PUBLISHED);
    const again = { text: PUBLISHED, name: "", update: {} };
    const asked = parsePublishingRefusal(await problemOf(publish(again, copy)));
    expect(asked?.changed).toMatchObject({ gone: true, known: false });
    // It can be cleared of it as well.
    const cleared = await removalOf(undefined, copy);
    expect(cleared).toMatchObject({ count: 0 });
    expect((await unpublish(cleared.state, copy)).status).toBe(200);
    expect(await read(copy)).toBe(LEFT);
  });

  it("tells which notes in a folder are published", async () => {
    await published();
    await put("寫作/別的.md", "提到 published_to: x\n");
    await put("寫作2.md", PUBLISHED);
    const inside = async (path: string) =>
      (await call(token, "GET", publishingPaths.inside(vault, notePath(path)))).json();
    expect(await inside("寫作")).toEqual({ published: [NOTE] });
    expect(await inside(NOTE)).toEqual({ published: [NOTE] });
    expect(await inside("寫作/別的.md")).toEqual({ published: [] });
  });

  describe("whose end nobody heard", () => {
    const lose = async (act: () => Promise<Response>) => {
      github.troubles.set("PATCH /git/refs", "lost");
      github.beforeMoving = async () => github.troubles.set("GET /git/ref", "unreachable");
      expect(await problemOf(act())).toEqual(unfinished("unsure"));
      github.troubles.clear();
    };
    const loseDown = async () => {
      const { state: agreed } = await removalOf();
      await lose(() => unpublish(agreed));
      expect(github.pathsIn("posts")).toEqual([]);
      expect(await read()).toBe(PUBLISHED);
    };

    it("is completed by the next one, asked or not, with nothing taken away again", async () => {
      await published();
      await loseDown();
      const commits = github.messages().length;
      expect(await (await unpublish()).json()).toEqual({ ...down, earlier: true });
      expect(github.messages()).toHaveLength(commits);
      expect([await read(), await kept()]).toEqual([LEFT, [0, 0, 0]]);
    });

    it("also by an update, which then sends nothing", async () => {
      await published();
      await loseDown();
      const next = await publish({ text: PUBLISHED, name: "", update: {} });
      expect(await next.json()).toEqual({ ...down, earlier: true });
      expect(github.pathsIn("posts")).toEqual([]);
    });

    it("also when someone put an article there since, which stays", async () => {
      await published();
      await loseDown();
      await github.commitByOther(TO, "別人的");
      expect(await (await unpublish("a-tree")).json()).toMatchObject({ earlier: true });
      expect(github.fileAt(TO)).toBe("別人的");
    });

    it("forgets nothing of what another note published there since", async () => {
      await published();
      await loseDown();
      const other = "散步.md";
      await put(other, TEXT);
      expect((await publish({}, other)).status).toBe(200);
      const sent = await articleOf(other);
      expect(sent?.files).toHaveLength(1);
      // That one's first had to be known.
      expect(await read()).toBe(LEFT);
      expect(await problemOf(unpublish())).toEqual(problem("notPublished"));
      // Nor does the request that took it down, should it only get to that now.
      const late = { commit: "done", repo: "octo/blog", branch: "main", to: TO, url: "" };
      await env.VAULT.get(env.VAULT.idFromName(vault)).finishPublishing(
        { ...late, files: [], changes: [], removed: [TO], takesDown: true },
        "app",
      );
      expect(await articleOf(other)).toEqual(sent);
    });

    it("counts for nothing once the settings name another repo", async () => {
      await published();
      await loseDown();
      await configure({ repo: "octo/other" });
      const asked = async () =>
        parsePublishingBody(
          await (await call(token, "GET", publishingPaths.state(vault, notePath(NOTE)))).json(),
        )?.unfinished;
      expect(await asked()).toBe(false);
      expect(await problemOf(unpublish())).toEqual(problem("anotherRepo"));
      await configure();
      expect(await asked()).toBe(true);
    });

    it("is not taken for done when it is not", async () => {
      await published();
      const { state: agreed } = await removalOf();
      github.troubles.set("PATCH /git/refs", "unreachable");
      expect(await problemOf(unpublish(agreed))).toEqual(unfinished("unsure"));
      github.troubles.clear();
      expect(await problemOf(unpublish(agreed))).toEqual(unfinished("unsure"));
      await aMinuteLater();
      expect(await (await unpublish(agreed)).json()).toEqual(down);
    });

    it("of publishing it, is settled first, and the article then taken down", async () => {
      await ready();
      await lose(() => publish());
      expect(await read()).toBe(TEXT);
      const asked = await removalOf();
      expect(asked).toMatchObject({ count: 1, others: [] });
      expect(await (await unpublish(asked.state)).json()).toEqual(down);
      expect(await read()).toBe(LEFT);
    });

    it("of a note in the trash, does not bring back that it is published", async () => {
      await published();
      const text = PUBLISHED.replace("走走", "走很久");
      const copy = "寫作/散步 2.md";
      await put(copy, PUBLISHED);
      await put(NOTE, text);
      await lose(() => publish({ text, name: "", update: {} }));
      await deleteNote();
      expect((await unpublish((await removalOf(undefined, copy)).state, copy)).status).toBe(200);
      expect(await kept()).toEqual([0, 0, 0]);
      await restoreNote();
      const asked = await removalOf();
      expect(asked).toMatchObject({ count: 0 });
      expect((await unpublish(asked.state)).status).toBe(200);
      expect(await read()).toBe(LEFT.replace("走走", "走很久"));
    });

    it("of a note in the trash, forgets nothing of what a copy published since", async () => {
      await published();
      const copy = "寫作/散步 2.md";
      await put(copy, PUBLISHED);
      await loseDown();
      await deleteNote();
      const again = { text: PUBLISHED, name: "", update: {} };
      const asked = parsePublishingRefusal(await problemOf(publish(again, copy)));
      const update = { overwrite: asked?.changed?.state ?? panic("not asked") };
      expect((await publish({ ...again, update }, copy)).status).toBe(200);
      const sent = await articleOf(copy);
      expect(sent?.files).toHaveLength(1);
      await restoreNote();
      expect(await (await unpublish()).json()).toMatchObject({ earlier: true, unpublished: TO });
      expect(await read()).toBe(LEFT);
      expect(await articleOf(copy)).toEqual(sent);
      expect(github.pathsIn("posts")).toEqual([TO]);
    });
  });

  it("is done by one at a time, and by none while the article is updated", async () => {
    await published();
    const { state: agreed } = await removalOf();
    const others: unknown[] = [];
    github.beforeMoving = async () => {
      others.push(await problemOf(unpublish(agreed)));
      others.push(await problemOf(publish({ text: PUBLISHED, name: "", update: {} })));
    };
    expect((await unpublish(agreed)).status).toBe(200);
    expect(others.map((other) => parsePublishingRefusal(other)?.problem)).toEqual([
      "underWay",
      "underWay",
    ]);
  });

  it("takes nothing away once the note says something else", async () => {
    await published();
    const { state: agreed } = await removalOf();
    github.before.set("tree", () => put(NOTE, TEXT));
    expect(await problemOf(unpublish(agreed))).toEqual(problem("outdated"));
    expect(github.fileAt(TO)).toBe(FILE);
  });
});

describe("who may publish", () => {
  const all = (bearer: string) => [
    call(bearer, "GET", publishingPaths.state(vault)),
    storeToken({}, bearer),
    call(bearer, "DELETE", publishingPaths.token(vault)),
    call(bearer, "POST", publishingPaths.publish(vault, notePath(NOTE)), "{}"),
    call(bearer, "GET", publishingPaths.inside(vault, notePath(NOTE))),
    call(bearer, "POST", publishingPaths.unpublish(vault, notePath(NOTE)), "{}"),
  ];
  const statuses = async (bearer: string) =>
    (await Promise.all(all(bearer))).map((response) => response.status);

  it("is neither an integration key nor an MCP client, whatever they may do", async () => {
    await ready();
    github.calls.length = 0;
    const { key } = await createIntegrationKey(owner, {
      name: "腳本",
      vaults: "all",
      abilities: ["read", "write"],
    });
    const agent = await authorize(
      owner,
      { access: "write", vaults: "all" },
      await registerMcpClient(),
    );
    expect(await statuses(key)).toEqual([403, 403, 403, 403, 403, 403]);
    expect(await statuses(agent.access_token)).toEqual([403, 403, 403, 403, 403, 403]);
    const { tools } = await (await mcpClient(agent.access_token)).listTools();
    expect(tools.filter(({ name }) => /publish|github|token/i.test(name))).toEqual([]);
    expect(github.calls).toEqual([]);
    expect(await state()).toMatchObject({ token: { repo: "octo/blog" } });
  });

  it("is an app that may write to this vault", async () => {
    await ready();
    const reader = await authorize(owner, { access: "read", vaults: "all" });
    expect(await statuses(reader.access_token)).toEqual([200, 403, 403, 403, 200, 403]);
    const other = await createVault(token, `別的 ${vaults}`);
    const elsewhere = await authorize(owner, { access: "write", vaults: [other] });
    expect(await statuses(elsewhere.access_token)).toEqual([403, 403, 403, 403, 403, 403]);
  });
});

it("logs how it went, and nothing of the token, the repo or the note", async () => {
  await configure();
  await put(NOTE, TEXT);
  const log = captureLog();
  await storeToken({ token: "another" });
  await storeToken();
  await publish();
  await publish({ text: PUBLISHED });
  await unpublish("a-tree");
  await unpublish();
  const events = await log.settled(6);
  expect(events.map(({ route, publishing }) => [route, publishing])).toEqual([
    ["github-token", "tokenRefused"],
    ["github-token", "ok"],
    ["publish", "ok"],
    ["publish", "published"],
    ["unpublish", "confirm"],
    ["unpublish", "confirm"],
  ]);
  const printed = log.lines.join("\n");
  for (const secret of [
    github.token,
    "another",
    "octo",
    "blog",
    "散步",
    "walk",
    "Bad credentials",
  ]) {
    expect(printed).not.toContain(secret);
  }
});
