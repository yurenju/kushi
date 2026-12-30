import { describe, expect, test } from "vitest";
import {
  type ArticleProperty,
  MAX_IMAGE_BYTES,
  MAX_IMAGES,
  MAX_IMAGES_BYTES,
  noPublishing,
  type PublishingSettings,
} from "../../core/publishing/index.ts";
import { vaultFilesOfPaths } from "../../core/links/index.ts";
import { notePath } from "../../core/vault/vault-contract.ts";
import {
  filledIn,
  type PublicationOf,
  publicationOf,
  publishedAt,
  unpublishingOf,
} from "./publication.ts";
import { withProperties } from "./properties.ts";

const property = (
  name: string,
  source:
    | { readonly from: "auto"; readonly value: string }
    | { readonly from: "typed"; readonly value: string; readonly optional?: boolean }
    | { readonly from: "choice"; readonly options: readonly string[] },
  list = false,
): ArticleProperty => ({
  name,
  list,
  unknown: {},
  ...(source.from === "typed" ? { optional: false, ...source } : source),
});

const SETTINGS: PublishingSettings = {
  ...noPublishing,
  repo: "octo/blog",
  branch: "main",
  path: "src/content/posts/{year}/{date}_{name}/content.md",
  url: "https://blog.example/zh/posts/{date}_{name}",
  properties: [
    property("title", { from: "typed", value: "{title}" }),
    property("slug", { from: "auto", value: "{date}_{name}" }),
    property("date", { from: "auto", value: "{date}" }),
    property("draft", { from: "auto", value: "false" }),
    property("categories", { from: "choice", options: ["tech", "life"] }, true),
  ],
};

const path = notePath("寫作/開發/content.md");

const publish = (text: string, of: Partial<PublicationOf> = {}) =>
  publicationOf({
    path,
    text,
    settings: SETTINGS,
    day: "2026-12-30",
    name: "naruhodo",
    answers: new Map(),
    files: vaultFilesOfPaths([]),
    content: () => undefined,
    ...of,
  });
/** The vault has `images`, each of so many bytes, and its hash made up from its path. */
const having = (images: Readonly<Record<string, number>>) => ({
  files: vaultFilesOfPaths(Object.keys(images).map(notePath)),
  content: (image: string) => ({ hash: `hash of ${image}`, size: images[image] ?? 0 }),
});
const withOnly = (...properties: ArticleProperty[]) => ({ settings: { ...SETTINGS, properties } });

test("a note becomes the file, address and place the settings describe", () => {
  const { text, to, url, obstacles } = publish("# 日漫：看不懂\n\n第一段。\n\n第二段。\n");
  expect(text).toBe(`---
title: 日漫：看不懂
slug: 2026-12-30_naruhodo
date: 2026-12-30
draft: false
categories:
  - tech
---

第一段。

第二段。
`);
  expect(to).toBe("src/content/posts/2026/2026-12-30_naruhodo/content.md");
  expect(url).toBe("https://blog.example/zh/posts/2026-12-30_naruhodo");
  expect(obstacles).toEqual([]);
});

test("the properties and the text sent are told apart, for the preview", () => {
  const { properties, body, title } = publish("# 看不懂\n\n第一段。\n");
  expect(properties.map(({ name, values }) => [name, ...values])).toEqual([
    ["title", "看不懂"],
    ["slug", "2026-12-30_naruhodo"],
    ["date", "2026-12-30"],
    ["draft", "false"],
    ["categories", "tech"],
  ]);
  expect([title, body]).toEqual(["看不懂", "第一段。\n"]);
});

describe("its title", () => {
  const title = (text: string) => publish(text).asked.find((each) => each.name === "title")?.value;
  test("is the property's, else the first heading's, else the note's name", () => {
    expect(title("---\ntitle: 屬性\n---\n# 標題\n內文")).toBe("屬性");
    expect(title("\n# **標題** [[筆記|連結]] #\n內文")).toBe("標題 連結");
    expect(title("## 第二層\n內文")).toBe("content");
    expect(title("內文\n# 標題")).toBe("content");
  });

  test("a leading H1 is sent only where no property has the title", () => {
    const body = (only?: ArticleProperty, note = "# 標題\n\n內文") =>
      publish(note, withOnly(...(only === undefined ? [] : [only]))).body;
    expect(body()).toBe("# 標題\n\n內文");
    expect(body(property("date", { from: "auto", value: "{date}" }))).toBe("# 標題\n\n內文");
    expect(body(property("title", { from: "typed", value: "貓" }))).toBe("內文");
    expect(body(property("name", { from: "auto", value: "{title}・貓" }))).toBe("內文");
    const own = "---\nname: 別的\n---\n# 標題\n\n內文";
    expect(body(property("name", { from: "auto", value: "{title}" }), own)).toBe("內文");
    const optional = property("name", { from: "typed", value: "", optional: true });
    expect(body({ ...optional, name: "title" })).toBe("# 標題\n\n內文");
  });

  const NAME = property("name", { from: "auto", value: "{title}｜貓" });
  const TITLE = property("title", { from: "typed", value: "{title}" });
  test.each<[string, string, ArticleProperty[], string | undefined, string | undefined]>([
    ["the note's own is another", "---\ntitle: 舊的\n---\n# 新的\n", [TITLE], "title", "舊的"],
    [
      "one that has it is another",
      "---\nname: 舊的｜貓\n---\n# 新的\n",
      [NAME],
      "name",
      "舊的｜貓",
    ],
    [
      "one of two is another",
      "---\ntitle: 新的\nname: 舊的｜貓\n---\n# 新的\n",
      [TITLE, NAME],
      "name",
      "舊的｜貓",
    ],
    [
      "it is the same",
      "---\ntitle: 新的\nname: 新的｜貓\n---\n# 新的\n",
      [TITLE, NAME],
      undefined,
      undefined,
    ],
    ["there is no heading", "---\ntitle: 舊的\n---\n## 新的\n", [TITLE], undefined, undefined],
    ["the heading is sent too", "---\ntitle: 舊的\n---\n# 新的\n", [], undefined, undefined],
  ])("tells of a heading that is not sent when %s", (_, note, given, name, sent) => {
    expect(publish(note, withOnly(...given)).otherTitle).toEqual(
      name === undefined ? undefined : { heading: "新的", title: sent, property: name },
    );
  });

  test("any other heading is sent", () => {
    const { settings } = withOnly();
    expect(publish("內文\n# 標題", { settings }).text).toBe("內文\n# 標題");
    expect(publish("## 標題\n內文", { settings }).text).toBe("## 標題\n內文");
  });
});

describe("the properties", () => {
  test("what is typed is text whatever it looks like", () => {
    for (const typed of ["true", "2026-12-30", "a: b # c", '"q"', "- a"]) {
      const { text } = publish("內文", { answers: new Map([["title", typed]]) });
      expect(text).toContain(`title: ${JSON.stringify(typed)}\n`);
    }
  });

  test("the note's own goes first, written as it is there", () => {
    const note = "---\ndate: 2025-01-02\ndraft: true\ntitle: 2025\ncategories: [a, b]\n---\n內文";
    const { text, asked } = publish(note);
    expect(text).toContain(
      "title: 2025\nslug: 2026-12-30_naruhodo\ndate: 2025-01-02\ndraft: true\n",
    );
    expect(text).toContain("categories:\n  - a\n  - b\n---");
    expect(asked.map((each) => each.name)).toEqual(["title"]);
  });

  test("the note's own list stays one, and stays as it is there", () => {
    const note = "---\ntags:\n  - a # 留著\ncategories: news\n---\n內文";
    const { text, changes } = publish(
      note,
      withOnly(
        property("tags", { from: "typed", value: "" }),
        property("categories", { from: "choice", options: ["tech"] }, true),
      ),
    );
    expect(text).toBe("---\ntags:\n  - a\ncategories:\n  - news\n---\n\n內文");
    expect(changes.map(({ name }) => name)).toEqual(["published", "published_to"]);
  });

  test("the title typed on the publish screen is that of the others too", () => {
    const { text, title } = publish("# 標題\n內文", {
      ...withOnly(
        property("seo", { from: "auto", value: "{title}｜貓" }),
        property("headline", { from: "typed", value: "{title}" }),
      ),
      answers: new Map([["headline", "新的"]]),
    });
    expect(text).toBe("---\nseo: 新的｜貓\nheadline: 新的\n---\n\n內文");
    expect(title).toBe("新的");
  });

  test("a value the options lack is one of them for this note", () => {
    const { asked } = publish("---\ncategories: news\n---\n");
    expect(asked[1]).toMatchObject({ value: "news", options: ["news", "tech", "life"] });
  });

  test("only those listed are sent, and nothing of the others", () => {
    const { text, notSent } = publish(
      "---\n私人: 秘密\ndate: 2026-01-01 # 秘密\n# 秘密\nstatus: 草稿\n---\n內文",
    );
    expect(text).not.toContain("秘密");
    expect(notSent).toEqual(["私人", "status"]);
  });

  test("one that has to be filled in stops it, an optional one is left out", () => {
    const note = "內文";
    const required = publish(note, withOnly(property("summary", { from: "typed", value: "" })));
    expect(required.obstacles).toEqual([{ _tag: "Empty", property: "summary" }]);
    const optional = property("summary", { from: "typed", value: "", optional: true });
    const left = publish(note, withOnly(optional));
    expect(left).toMatchObject({ obstacles: [], text: "內文" });
    expect(left.asked).toEqual([{ name: "summary", value: "", optional: true }]);
  });

  test("one written in a way Kushi does not read stops it, unless it is not sent", () => {
    expect(publish("---\ntitle: |\n  兩行\n---\n").obstacles).toEqual([
      { _tag: "Unreadable", property: "title" },
    ]);
    expect(publish("---\nother: |\n  兩行\n---\n").obstacles).toEqual([]);
    expect(publish("---\n- 清單\n---\n").obstacles).toEqual([{ _tag: "Unreadable" }]);
  });

  test("a text that starts with a line does not become properties", () => {
    expect(publish("---\na\n", withOnly()).text).toBe("\n---\na\n");
  });
});

describe("the text", () => {
  const { settings } = withOnly(property("title", { from: "typed", value: "{title}" }));
  const body = (text: string) => publish(text, { settings });

  test("links to notes are plain text", () => {
    const { body: text, links } = body(
      "見 [[開發筆記]]、[[a/b#一#二]]、[[開發筆記|**這篇**]]、[文字](./別的.md) 和 [[#段落]]。\n\n| [[表格\\|欄]] |\n| --- |",
    );
    expect(text).toBe("見 開發筆記、a/b › 一 › 二、**這篇**、文字 和 段落。\n\n| 欄 |\n| --- |");
    expect(links).toEqual(["開發筆記", "a/b › 一 › 二", "**這篇**", "文字", "段落", "欄"]);
  });

  test("so are embeds of notes and of files that are no image", () => {
    const {
      body: text,
      embeds,
      obstacles,
    } = body("![[另一篇#段]]\n![[a/簡報.pdf]] ![說明](檔案.pdf)");
    expect(text).toBe("另一篇 › 段\na/簡報.pdf 說明");
    expect(embeds).toEqual(["另一篇 › 段", "a/簡報.pdf", "說明"]);
    expect(obstacles).toEqual([]);
  });

  test("addresses, images on the web and code stay", () => {
    const note =
      "[a](https://a.example) https://b.example [段](#section) ![圖](https://a.example/x.png)\n`[[a]]`\n\n```\n[[b]] ![[c.png]]\n```\n";
    expect(body(note)).toMatchObject({ body: note, links: [], embeds: [], obstacles: [] });
  });

  test("a line `---` after the title opens no properties to hide links in", () => {
    const { body: sent, links, obstacles } = body("# 標題\n---\n[[貓]] ![[a.png]]\n---\n完");
    expect(sent).toBe("---\n貓 ![[a.png]]\n---\n完");
    expect(links).toEqual(["貓"]);
    expect(obstacles).toEqual([{ _tag: "MissingImages", images: ["a.png"] }]);
  });

  test("what is in the title is told of, though it is not in the text", () => {
    const { links, obstacles } = body("# [[貓]] ![[a.png]] ![](https://a.example/b.png)\n內文");
    expect(links).toEqual(["貓"]);
    expect(obstacles).toEqual([
      { _tag: "TitleImages", images: ["a.png", "https://a.example/b.png"] },
    ]);
  });

  test("files named in ways Kushi does not turn into anything stop it, outside code", () => {
    const note = `<p><img alt="a"
  src='附件/a.png'></p> <IMG src=b.png> <img src="https://a.example/c.png"> \`<img src="d.png">\`
![圖][ref] 和 [文字][Other]，[沒用到] 註[^1]

[ref]: ./e.png "說明"
[other]: <f g.md>
[web]: https://a.example [web]
[unused]: h.md
[^1]: 註腳 [^1]

\`\`\`
<img src="i.png">
[ref]: j.png
\`\`\`
`;
    expect(body(note).obstacles).toEqual([
      { _tag: "Unconverted", files: ["附件/a.png", "b.png", "./e.png", "f g.md"] },
    ]);
  });

  test("an image at an address without a scheme stays", () => {
    const note = "![貓](//img.example/a.png)";
    expect(body(note)).toMatchObject({ body: note, obstacles: [] });
  });

  test.each([
    ["words over two lines", "![黑\n貓](a.png)", ["a.png"]],
    ["an address on the next line", "![貓](\n圖/a.png)", ["圖/a.png"]],
    ["one in a quote", '> ![貓](\n> <a b.png>\n> "說明")', ["a b.png"]],
    ["a definition over two lines", "![貓][圖]\n\n[圖]:\n  a.png '說明'", ["a.png"]],
    ["a `>` in what a tag says", '<img alt="a>b" src=a.png>', ["a.png"]],
    [
      "a tag's sizes",
      '<img src="https://a.example/x.png" srcset="a.png 1x,b.png 2x">',
      ["a.png", "b.png"],
    ],
    [
      "a picture",
      '<picture>\n<source srcset="a.webp, b.webp 2x">\n</picture>',
      ["a.webp", "b.webp"],
    ],
    ["a video", '<video poster="a.png" src="https://a.example/x.mp4"></video>', ["a.png"]],
    ["a link to an image", "<a href='a.png'>貓</a>", ["a.png"]],
    ["brackets in the words", "![a [b] c](a.png)", ["a.png"]],
    ["an escaped bracket in the words", "![a\\]b](a.png)", ["a.png"]],
    ["a query", "![x](a.png?raw=1)", ["a.png?raw=1"]],
    ["brackets in the name", "![[w[1].png]] ![[圖/w[2].png|貓]]", ["w[1].png", "圖/w[2].png"]],
  ])("an image Kushi does not turn into one stops it: %s", (_, note, files) => {
    const { obstacles, embeds, body: sent } = body(note);
    expect(obstacles).toEqual([{ _tag: "Unconverted", files }]);
    expect(embeds).toEqual([]);
    expect(sent).toBe(note);
  });

  test.each([
    "檔名是 a.png，寫成 !\\[貓\\](a.png) 或 `![貓](a.png?raw=1)`、`[a]`(b.png)。",
    "陣列 a[0](見下)\n(a.png) 和 [注意]: 這是 a.png 的說明，[注意] 看一下。",
    '<img alt="src=a.png" src="https://a.example/x.png" title="b.png"> 1 < 2, a.png > b',
    '![黑\n貓](https://a.example/x.png) ![a [b]](//a.example/x.png)\n<a href="/about">關於</a>',
    '```html\n<img srcset="a.png 2x">\n![a\n](b.png)\n[a]:\nb.png\n```\n[a] [a]',
    '<img srcset="data:image/png;base64,AA== 1x, https://a.example/x.png 2x">',
  ])("no other words do: %s", (note) => {
    expect(body(note).obstacles).toEqual([]);
  });

  test("a task's own ID is left out", () => {
    expect(body("- [ ] 買票 ^t-0123456789ab").body).toBe("- [ ] 買票");
  });

  test("keeps its line ends and drops a BOM", () => {
    expect(
      publish(
        "\uFEFF# 標題\r\n\r\n內文\r\n",
        withOnly(property("a", { from: "auto", value: "{title}" })),
      ).text,
    ).toBe("---\r\na: 標題\r\n---\r\n\r\n內文\r\n");
  });
});

describe("the images of the vault", () => {
  const { settings } = withOnly();
  const send = (text: string, images: Readonly<Record<string, number>>) =>
    publish(text, { settings, ...having(images) });
  const FOLDER = "src/content/posts/2026/2026-12-30_naruhodo/assets";
  const placed = (text: string, images: Readonly<Record<string, number>>) =>
    send(text, images).images.map((image) => [image.path, image.to.replace(`${FOLDER}/`, "")]);

  test("go beside the article, and the text points there", () => {
    const { body, images, obstacles } = send(
      '![[圖 1.png|300]] 和 ![說明|200x100](../圖/b.webp "標題")\n![](<寫作/圖/b.webp>) ![[圖 1.PNG]]',
      { "附件/圖 1.png": 10, "寫作/圖/b.webp": 20 },
    );
    expect(body).toBe(
      '![](./assets/圖%201.png) 和 ![說明](./assets/b.webp "標題")\n![](./assets/b.webp) ![](./assets/圖%201.png)',
    );
    expect(images).toEqual([
      {
        path: "附件/圖 1.png",
        to: `${FOLDER}/圖 1.png`,
        content: { hash: "hash of 附件/圖 1.png", size: 10 },
      },
      {
        path: "寫作/圖/b.webp",
        to: `${FOLDER}/b.webp`,
        content: { hash: "hash of 寫作/圖/b.webp", size: 20 },
      },
    ]);
    expect(obstacles).toEqual([]);
  });

  test("say what the note has them say, and nothing where it says nothing", () => {
    const { body } = send(
      "![[a.png]] ![[a.png|睡著的貓]] ![[a.png#x|貓|300]] ![[a.png|a`b<c]] ![[a.png|一|二]]\n\n| ![[a.png\\|貓\\|80]] | ![貓\\|80](a.png) |\n| --- | --- |",
      { "a.png": 1 },
    );
    expect(body).toBe(
      "![](./assets/a.png) ![睡著的貓](./assets/a.png) ![貓](./assets/a.png) ![a\\`b\\<c](./assets/a.png) ![一\\|二](./assets/a.png)\n\n| ![貓](./assets/a.png) | ![貓](./assets/a.png) |\n| --- | --- |",
    );
  });

  test("of one name but not one file get a number, whatever the case", () => {
    const images = { "a/貓.png": 1, "b/貓.PNG": 1, "c/貓-2.png": 1 };
    expect(placed("![[a/貓.png]] ![[b/貓.PNG]] ![[c/貓-2.png]] ![[a/貓.png]]", images)).toEqual([
      ["a/貓.png", "貓.png"],
      ["b/貓.PNG", "貓-2.PNG"],
      ["c/貓-2.png", "貓-2-2.png"],
    ]);
  });

  test("get a name every computer and site can have", () => {
    const long = `${"貓".repeat(100)}.png`;
    const nfd = "e\u0301.png";
    const text = `![[a%20b&c?.png]] ![](<a (1)#2.png>) ![[${long}]] ![[${nfd}]]`;
    const { body, images } = send(text.replace("#2", "%232"), {
      "a%20b&c?.png": 1,
      "a (1)#2.png": 1,
      [long]: 1,
      [nfd]: 1,
    });
    expect(images.map(({ to }) => to.replace(`${FOLDER}/`, ""))).toEqual([
      "a-20b-c-.png",
      "a (1)-2.png",
      `${"貓".repeat(66)}.png`,
      "\u00e9.png",
    ]);
    expect(body).toContain("![](./assets/a%20%281%29-2.png)");
  });

  test("in a link keep it, and one to a file of the vault stops it", () => {
    const images = { "a.png": 1 };
    expect(send("[![[a.png]]](https://a.example)", images).body).toBe(
      "[![](./assets/a.png)](https://a.example)",
    );
    expect(send("[![貓](a.png)](https://a.example)", images)).toMatchObject({
      body: "[![貓](./assets/a.png)](https://a.example)",
      obstacles: [],
    });
    expect(send("[![貓](a.png)](b.md)", images).obstacles).toEqual([
      { _tag: "Unconverted", files: ["b.md"] },
    ]);
  });

  test("that are not there stop it, and stay as written", () => {
    const note = "![[沒有.png]] ![a](./%E6%B2%92.png) ![[a.png]]";
    const { body, obstacles, images } = send(note, { "a.png": 1, "沒有.png.md": 1 });
    expect(body).toBe("![[沒有.png]] ![a](./%E6%B2%92.png) ![](./assets/a.png)");
    expect(obstacles).toEqual([{ _tag: "MissingImages", images: ["沒有.png", "./沒.png"] }]);
    expect(images).toHaveLength(1);
  });

  test("not read yet, or not looked for, stop it", () => {
    const { files } = having({ "a.png": 1 });
    const unread = [{ _tag: "UnreadImages", images: ["a.png"] }];
    expect(publish("![[a.png]]", { settings, files }).obstacles).toEqual(unread);
    expect(publish("![[a.png]]", { settings, files: undefined }).obstacles).toEqual(unread);
  });

  test("too large, too many, or too large together stop it", () => {
    const most = { "a.png": MAX_IMAGE_BYTES, "b.png": MAX_IMAGE_BYTES + 1 };
    expect(send("![[a.png]] ![[b.png]]", most).obstacles).toEqual([
      { _tag: "LargeImages", images: ["b.png"], limit: MAX_IMAGE_BYTES },
    ]);
    const many = (count: number, size: number) => {
      const names = Array.from({ length: count }, (_, index) => `${index}.png`);
      return send(
        names.map((name) => `![[${name}]]`).join("\n"),
        Object.fromEntries(names.map((name) => [name, size])),
      ).obstacles;
    };
    expect(many(MAX_IMAGES, 1)).toEqual([]);
    expect(many(MAX_IMAGES + 1, 1)).toEqual([
      { _tag: "TooManyImages", count: MAX_IMAGES + 1, limit: MAX_IMAGES },
    ]);
    expect(many(5, MAX_IMAGE_BYTES)).toEqual([]);
    expect(many(6, MAX_IMAGE_BYTES)).toEqual([
      { _tag: "ImagesTogether", size: 6 * MAX_IMAGE_BYTES, limit: MAX_IMAGES_BYTES },
    ]);
  });

  test("are told by the hash: another content is another article", () => {
    const { files } = having({ "a.png": 1 });
    const of = (hash: string) =>
      publish("![[a.png]]", { settings, files, content: () => ({ hash, size: 1 }) }).hash;
    expect(of("one")).toBe(of("one"));
    expect(of("one")).not.toBe(of("another"));
  });
});

test("cannot be sent without a right name, before it is set up, or twice", () => {
  expect(publish("內文", { name: "Naru" }).obstacles).toEqual([{ _tag: "BadName" }]);
  expect(publish("內文", { settings: { ...SETTINGS, repo: "" } }).obstacles).toEqual([
    { _tag: "NotSetUp" },
  ]);
  expect(publish("---\npublished_to: posts/a.md\n---\n內文").obstacles).toEqual([
    { _tag: "AlreadyPublished" },
  ]);
});

test.each([
  ["published_to: >-\n  posts/a.md", { _tag: "Unreadable", property: "published_to" }],
  ["published: {a: 1}", { _tag: "Unreadable", property: "published" }],
  ["published: false", { _tag: "OwnPublished" }],
  ["published: 2025-01-02 # Jekyll", { _tag: "OwnPublished" }],
])("a note with `%s` is not taken for one never published", (own, obstacle) => {
  expect(publish(`---\n${own}\n---\n內文`).obstacles).toEqual([obstacle]);
});
test("an address or nothing in `published` alone is Kushi's to write", () => {
  for (const own of ["published: https://blog.example/a", "published:"]) {
    expect(publish(`---\n${own}\n---\n內文`).obstacles).toEqual([]);
  }
});

test("the hash tells what is sent, and where, from anything else", () => {
  const { hash } = publish("內文");
  expect(publish("內文").hash).toBe(hash);
  const others = [
    publish("內文。"),
    publish("內文", { name: "other" }),
    publish("內文", { answers: new Map([["title", "別的"]]) }),
    publish("內文", { settings: { ...SETTINGS, repo: "octo/other" } }),
    publish("內文", { settings: { ...SETTINGS, branch: "next" } }),
  ];
  expect(others.map((each) => each.hash)).not.toContain(hash);
});

test("the note gets what was sent, where it is, and nothing else changed", () => {
  const note = "---\ntags: [a]   # 留著\ndate:   2025-01-02\n---\n# 標題\n[[連結]]\n";
  const written = withProperties(note, publish(note).changes);
  expect(written).toBe(
    `---
tags: [a]   # 留著
date:   2025-01-02
title: 標題
slug: 2025-01-02_naruhodo
draft: false
categories:
  - tech
published: https://blog.example/zh/posts/2026-12-30_naruhodo
published_to: src/content/posts/2026/2026-12-30_naruhodo/content.md
---
# 標題
[[連結]]
`.replace("slug: 2025-01-02", "slug: 2026-12-30"),
  );
  expect(publishedAt(written)).toEqual({
    url: "https://blog.example/zh/posts/2026-12-30_naruhodo",
    to: "src/content/posts/2026/2026-12-30_naruhodo/content.md",
  });
});

test("an address that is none is not told as one", () => {
  expect(publishedAt("---\npublished: javascript:alert(1)\npublished_to: a/b.md\n---\n")).toEqual({
    url: undefined,
    to: "a/b.md",
  });
  expect(publishedAt("內文 published_to: a/b.md")).toBeUndefined();
});

describe("updating an article (更新)", () => {
  const TO = "src/content/posts/2026/2026-12-30_naruhodo/content.md";
  const FOLDER = TO.replace("content.md", "assets");
  /** Published as `of` says: the note as it is then, and what was sent. */
  const published = (text: string, of: Partial<PublicationOf> = {}) => {
    const first = publish(text, of);
    return { sent: first, note: withProperties(text, first.changes) };
  };
  const update = (text: string, of: Partial<PublicationOf> = {}) =>
    publish(text, { day: "2027-05-05", name: "", article: {}, ...of });

  test("sends the same again while nothing changed, whatever day it is and wherever the note is", () => {
    const { sent, note } = published("# 日漫：看不懂\n\n第一段。\n");
    const again = update(note, { path: notePath("歸檔/別的名稱.md") });
    expect(again).toMatchObject({ text: sent.text, to: TO, url: sent.url, obstacles: [] });
    // Nor does the note have anything to get.
    expect(withProperties(note, again.changes)).toBe(note);
  });

  test("stays the same article when the settings go elsewhere", () => {
    const { sent, note } = published("# 貓\n");
    const settings = {
      ...SETTINGS,
      path: "blog/{name}/index.md",
      url: "https://new.example/{name}",
    };
    const again = update(note, { settings });
    expect(again).toMatchObject({ to: TO, url: sent.url, text: sent.text, obstacles: [] });
  });

  test.each<[string, ArticleProperty, Record<string, string>]>([
    [
      "left empty when it was published",
      property("summary", { from: "typed", value: "{title}", optional: true }),
      { summary: "" },
    ],
    [
      "that has the title under another name",
      property("headline", { from: "auto", value: "{title}" }),
      {},
    ],
    [
      "left as it was suggested",
      property("headline", { from: "typed", value: "About {title}" }),
      {},
    ],
  ])("sends the same again with a property %s", (_, given, answers) => {
    const settings = withOnly(given);
    const { sent, note } = published("# 貓\n\n字\n", {
      ...settings,
      answers: new Map(Object.entries(answers)),
    });
    expect(sent.obstacles).toEqual([]);
    expect(update(note, settings).text).toBe(sent.text);
  });

  test("fills in a property added since with the day and the name it was published with", () => {
    const { note } = published("# 貓\n");
    const since = withOnly(
      property("day", { from: "auto", value: "{date}" }),
      property("id", { from: "auto", value: "{year}/{name}" }),
    );
    const said = "---\nday: 2026-12-30\nid: 2026/naruhodo\n---\n";
    expect(update(note, since).text).toContain(said);
    // By the note's own properties and address, once the rules are others.
    const { settings } = since;
    const other = { ...settings, path: "blog/{name}/index.md", url: "https://new.example/{name}" };
    expect(update(note, { settings: other }).text).toContain(said);
  });

  test("takes what the server kept of when it was published, and else says what it does not know", () => {
    const note =
      "---\npublished: https://a.example/x\npublished_to: posts/Über/index.md\n---\n字\n";
    const settings = withOnly(property("id", { from: "auto", value: "{date}-{name}" }));
    const known = { files: undefined, day: "2026-01-02", name: "uber" };
    expect(update(note, { ...settings, article: known }).text).toContain("id: 2026-01-02-uber");
    expect(update(note, settings).obstacles).toEqual([{ _tag: "UnknownValue", property: "id" }]);
    const own = note.replace("---\n", "---\nid: 自己寫的\n");
    expect(update(own, settings).obstacles).toEqual([]);
  });

  test("keeps what the images are called, and gives no other image a name used before", () => {
    const at = (image: string) => `${FOLDER}/${image}`;
    const files = [
      { path: TO, blob: "a" },
      { path: at("cat.png"), blob: "b", hash: "hash of a/cat.png" },
      { path: at("cat-2.png"), blob: "c", hash: "hash of b/cat.png" },
    ];
    const vault = having({ "a/cat.png": 1, "b/cat.png": 1, "c/cat.png": 1 });
    const { note } = published("字\n");
    const names = (text: string) =>
      update(`${note}\n${text}\n`, { ...vault, article: { files } }).images.map(({ to }) =>
        to.slice(FOLDER.length + 1),
      );
    // Those before them came or went.
    expect(names("![](/b/cat.png)".replace("(/", "(../../"))).toEqual(["cat-2.png"]);
    expect(names("![](../../c/cat.png)\n![](../../b/cat.png)\n![](../../a/cat.png)")).toEqual([
      "cat-3.png",
      "cat-2.png",
      "cat.png",
    ]);
  });

  test("an image edited in place keeps its name, unless the note still shows the one it was", () => {
    const files = [
      { path: TO, blob: "a" },
      { path: `${FOLDER}/cat.png`, blob: "b", hash: "hash of cat.png before" },
    ];
    const vault = having({ "cat.png": 1, "old.png": 1 });
    const { note } = published("字\n");
    const names = (text: string, content = vault.content) =>
      update(`${note}\n${text}\n`, { ...vault, content, article: { files } }).images.map(({ to }) =>
        to.slice(FOLDER.length + 1),
      );
    expect(names("![[cat.png]]")).toEqual(["cat.png"]);
    // That one was only called otherwise, and comes after it.
    const renamed = (image: string) => ({
      hash: image === "old.png" ? "hash of cat.png before" : "new",
      size: 1,
    });
    expect(names("![[cat.png]] ![[old.png]]", renamed)).toEqual(["cat-2.png", "cat.png"]);
  });

  test.each([
    [".github/workflows/deploy.md", false],
    ["../other/content.md", false],
    ["src/config.ts", true],
    ["posts/walk.adoc", true],
    ["README.md", false],
    ["posts/walk.mdx", true],
  ])("a note that says it is at %s: %s", (to, may) => {
    const note = `---\npublished: https://a.example/x\npublished_to: ${to}\n---\n字\n`;
    expect(update(note).obstacles.filter(({ _tag }) => _tag === "BadPlace")).toEqual(
      may ? [] : [{ _tag: "BadPlace", place: to }],
    );
  });
});

describe("taking an article down (取消發布)", () => {
  /** What is left of `text` once it is. */
  const unpublish = (text: string, of: Partial<Parameters<typeof unpublishingOf>[0]> = {}) => {
    const article = { day: "2026-12-30", name: "naruhodo" };
    const known = { path, settings: SETTINGS, article, filled: undefined };
    return withProperties(text, unpublishingOf({ ...known, text, ...of }).changes);
  };
  const NOTE = "---\ntags: [漫畫]   # 我的\n---\n\n# 看不懂\n\n第一段。  \n";
  const PUBLISHED = withProperties(NOTE, publish(NOTE).changes);

  test("leaves what was asked for and what is the person's, and can be published again", () => {
    expect(unpublish(PUBLISHED)).toBe(
      NOTE.replace("我的\n", "我的\ntitle: 看不懂\ncategories:\n  - tech\n"),
    );
    const again = publish(unpublish(PUBLISHED), { day: "2027-01-02" });
    expect(again.obstacles).toEqual([]);
    expect(again.text).toContain("date: 2027-01-02\n");
  });

  test("a note that had no properties is as it was, where none was asked for", () => {
    const only = withOnly(property("date", { from: "auto", value: "{date}" }));
    const text = "# 看不懂\n\n第一段。";
    expect(unpublish(withProperties(text, publish(text, only).changes), only)).toBe(text);
  });

  test("a filled-in one that says something else by now is the person's", () => {
    const changed = PUBLISHED.replace("draft: false", "draft: true");
    expect(unpublish(changed)).toContain("draft: true\n");
    expect(unpublish(changed)).not.toContain("date:");
    const titled = withOnly(property("title", { from: "auto", value: "{title}" }));
    const text = "---\ntitle: 看不懂\npublished_to: posts/a/content.md\n---\n\n# 看不懂\n";
    expect(unpublish(text, titled)).toBe("# 看不懂\n");
    const mine = text.replace("title: 看不懂", "title: 我改的");
    expect(unpublish(mine, titled)).toBe("---\ntitle: 我改的\n---\n\n# 看不懂\n");
  });

  test("what Kushi is known to have filled in goes, whatever the heading and the settings are by now", () => {
    const titled = withOnly(property("title", { from: "auto", value: "{title}" }));
    const { changes } = publish(NOTE, titled);
    const filled = filledIn(changes);
    expect(filled).toEqual([{ name: "title", value: "看不懂" }]);
    const renamed = withProperties(NOTE, changes).replace("# 看不懂", "# 新的標題");
    expect(unpublish(renamed, { ...titled, filled })).toBe(NOTE.replace("# 看不懂", "# 新的標題"));
    expect(unpublish(renamed, { filled })).not.toContain("title:");
    // What the note had before is the person's, though it says the same.
    const own = "---\ntitle: 看不懂\n---\n# 看不懂\n";
    const there = publish(own, titled).changes;
    expect(unpublish(withProperties(own, there), { ...titled, filled: filledIn(there) })).toBe(own);
    // So is one changed since.
    const mine = renamed.replace("title: 看不懂", "title: 我改的");
    expect(unpublish(mine, { ...titled, filled })).toContain("title: 我改的\n");
  });

  test("one from before the server kept the day has it from its place", () => {
    expect(unpublish(PUBLISHED, { article: {} })).toBe(unpublish(PUBLISHED));
    const { settings } = withOnly(property("date", { from: "auto", value: "{date}" }));
    const text = "---\ndate: 2026-12-30\npublished_to: posts/a/content.md\n---\n";
    // Whether it is the day it was published, the note alone cannot say.
    expect(unpublish(text, { settings, article: {} })).toBe("");
    expect(unpublish(text, { settings, article: { day: "2026-12-29" } })).toContain("date:");
  });
});
