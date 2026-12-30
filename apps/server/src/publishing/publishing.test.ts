import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  type ArticleProperty,
  noPublishing,
  type PublishingSettings,
} from "@kushi/core/core/publishing/index.ts";
import {
  changePublishing,
  emptySettingsFile,
  settingsPath,
  writeSettingsFile,
} from "@kushi/core/core/settings/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { publicationOf } from "@kushi/core/editor/core/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { apiPaths } from "@kushi/core/sync/http-server-vault.ts";
import { publishingPaths } from "@kushi/core/sync/publishing-http.ts";
import { call, createIntegrationKey } from "../access/testing.ts";
import { captureLog } from "../diagnostics/testing.ts";
import { registerMcpClient, mcpClient } from "../mcp/testing.ts";
import { authorize, type Browser, createVault, signedInOwner } from "../oauth/testing.ts";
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

type Shown = { readonly name?: string; readonly text?: string; readonly day?: string };
/** Publishes the note as shown with this name, on that day, when its text was `text`. */
const publish = ({ name = "walk", text = TEXT, day = "2026-12-30" }: Shown = {}, note = NOTE) => {
  const path = notePath(note);
  const { hash } = publicationOf({ path, text, settings: SETTINGS, day, name, answers: new Map() });
  return call(
    token,
    "POST",
    publishingPaths.publish(vault, path),
    JSON.stringify({ day, name, answers: {}, hash }),
  );
};
const problemOf = async (response: Promise<Response>): Promise<unknown> => {
  const answered = await response;
  expect(answered.ok).toBe(false);
  return answered.json();
};
const problem = (why: string) => ({ error: "not_published", problem: why });
/** Told so while an earlier try may have worked. */
const unfinished = (why: string) => ({ ...problem(why), unfinished: true });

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
    expect(await state()).toEqual({ token: null });
    const stored = await storeToken();
    const known = { token: { repo: "octo/blog", expires: "2027-12-30T08:00:00.000Z" } };
    expect(await stored.json()).toEqual(known);
    expect(await state()).toEqual(known);
    // Nobody sees that it was checked.
    expect(github.messages()).toHaveLength(2);
    expect((await call(token, "DELETE", publishingPaths.token(vault))).status).toBe(204);
    expect(await state()).toEqual({ token: null });
  });

  it("may have no end", async () => {
    github.expires = "";
    expect(await (await storeToken()).json()).toEqual({ token: { repo: "octo/blog" } });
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
    expect(await problemOf(publish({ text }))).toEqual(problem("obstacles"));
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
    await put("別的.md", TEXT);
    expect(await problemOf(publish({}, "別的.md"))).toEqual(problem("taken"));
    await deleteNote();
    await put(NOTE, TEXT);
    expect(await problemOf(publish())).toEqual(problem("taken"));
    // The note itself, once it is back.
    await deleteNote();
    const stub = env.VAULT.get(env.VAULT.idFromName(vault));
    const first = (await stub.trash()).at(-1);
    await stub.restoreTrashed(first?.id ?? "");
    expect(await (await publish()).json()).toEqual(completed);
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

describe("who may publish", () => {
  const all = (bearer: string) => [
    call(bearer, "GET", publishingPaths.state(vault)),
    storeToken({}, bearer),
    call(bearer, "DELETE", publishingPaths.token(vault)),
    call(bearer, "POST", publishingPaths.publish(vault, notePath(NOTE)), "{}"),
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
    expect(await statuses(key)).toEqual([403, 403, 403, 403]);
    expect(await statuses(agent.access_token)).toEqual([403, 403, 403, 403]);
    const { tools } = await (await mcpClient(agent.access_token)).listTools();
    expect(tools.filter(({ name }) => /publish|github|token/i.test(name))).toEqual([]);
    expect(github.calls).toEqual([]);
    expect(await state()).toMatchObject({ token: { repo: "octo/blog" } });
  });

  it("is an app that may write to this vault", async () => {
    await ready();
    const reader = await authorize(owner, { access: "read", vaults: "all" });
    expect(await statuses(reader.access_token)).toEqual([200, 403, 403, 403]);
    const other = await createVault(token, `別的 ${vaults}`);
    const elsewhere = await authorize(owner, { access: "write", vaults: [other] });
    expect(await statuses(elsewhere.access_token)).toEqual([403, 403, 403, 403]);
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
  const events = await log.settled(4);
  expect(events.map(({ route, publishing }) => [route, publishing])).toEqual([
    ["github-token", "tokenRefused"],
    ["github-token", "ok"],
    ["publish", "ok"],
    ["publish", "published"],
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
