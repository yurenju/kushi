import { describe, expect, test } from "vitest";
import { describeLine, embedsOf, noteEmbedAt, parseNoteText } from "./index.ts";

/**
 * The line as a compact string: embeds in angle brackets with a `!`, inline
 * marks in square brackets, styled text in braces, plain text as it is.
 */
const shape = (text: string): string =>
  describeLine(text)
    .spans.map((span) => {
      const raw = text.slice(span.from, span.to);
      if (span.embed !== undefined) return `<!${raw}>`;
      if (span.role === "mark" || span.role === "inline-mark") return `[${raw}]`;
      return span.styles.length === 0 ? raw : `{${span.styles.join("+")}:${raw}}`;
    })
    .join("");

/** What each embed of the line points to, as written. */
const targets = (text: string): string[] =>
  embedsOf(describeLine(text)).map((embed) => embed.target);

describe("embeds in a line's description", () => {
  test("![[a.png]] is an embed: one faint mark over its whole source", () => {
    const embed = {
      kind: "embed",
      syntax: "wiki",
      from: 0,
      to: 10,
      destination: { from: 3, to: 8 },
      target: "a.png",
    };
    expect(describeLine("![[a.png]]x")).toEqual({
      kind: "body",
      spans: [
        { from: 0, to: 10, role: "mark", styles: [], embed },
        { from: 10, to: 11, role: "text", styles: [] },
      ],
    });
  });

  test.each(["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "PNG", "Jpg"])(
    "an image with the extension .%s is an embed",
    (extension) => {
      expect(targets(`![[圖.${extension}]]`)).toEqual([`圖.${extension}`]);
    },
  );

  test("![[ ]] of a PDF or another file that is no note is plain text", () => {
    for (const text of [
      "![[x.pdf]]",
      "![[白板.canvas]]",
      "![[a/錄音.M4A#t=3]]",
      "![[.png]]",
      "![[]]",
      "![[#]]",
    ]) {
      expect(shape(text)).toBe(text);
    }
  });

  test("it is still found, as a file embed a move rewrites", () => {
    const fileTargets = (text: string) =>
      (describeLine(text).fileEmbeds ?? []).map((embed) => embed.target);
    expect(fileTargets("看 ![[白板.canvas|別名]] 和 ![[x.pdf]]")).toEqual(["白板.canvas", "x.pdf"]);
    expect(fileTargets("- ![[x.pdf]]")).toEqual(["x.pdf"]);
    expect(fileTargets("![[a.png]] ![[某筆記]]")).toEqual([]);
    expect(fileTargets("`![[x.pdf]]`")).toEqual([]);
    expect(describeLine("![[x.pdf]]").embedOnly).toBeUndefined();
    expect(describeLine("純文字")).not.toHaveProperty("fileEmbeds");
  });

  test("an embed without its ]] on the line is plain text (ADR 0005)", () => {
    for (const text of ["![[a.png", "![[a.png]", "![[a.pn", "![[a[b].png]]"]) {
      expect(shape(text)).toBe(text);
    }
  });

  test("the target leaves out what follows a | or a #", () => {
    expect(targets("![[附件/a.png|300]]")).toEqual(["附件/a.png"]);
    expect(targets("![[a.png#標題]]")).toEqual(["a.png"]);
  });

  test("an embed among text keeps the text around it as it is", () => {
    expect(shape("看這張 ![[a.png]] 很美")).toBe("看這張 <!![[a.png]]> 很美");
    expect(shape("**![[a.png]]**")).toBe("[**]<!![[a.png]]>[**]");
    expect(shape("`![[a.png]]`")).toBe("[`]{code:![[a.png]]}[`]");
  });

  test("several embeds on one line, in the order they are written", () => {
    expect(targets("![[b.png]] ![[a.png]]![[c.gif]]")).toEqual(["b.png", "a.png", "c.gif"]);
  });

  test("a table's | inside an embed is part of the embed", () => {
    expect(shape("| ![[a.png|300]] |")).toBe("[|] <!![[a.png|300]]> [|]");
  });
});

describe("a line of embeds only", () => {
  test.each(["![[a.png]]", "  ![[a.png]] ", "![[a.png]] ![[b.png]]", "\t![[a.png]]![[b.png]]"])(
    "%j holds embeds and whitespace only",
    (text) => {
      expect(describeLine(text).embedOnly).toBe(true);
    },
  );

  test.each([
    "看 ![[a.png]]",
    "![[a.png]]。",
    "- ![[a.png]]",
    "> ![[a.png]]",
    "# ![[a.png]]",
    "![[x.pdf]]",
    "文字",
  ])("%j holds something else too", (text) => {
    expect(describeLine(text).embedOnly).toBeUndefined();
  });
});

describe("an embed's size", () => {
  const sizes = (text: string) => embedsOf(describeLine(text)).map((embed) => embed.size);

  test("|300 sets the width, |300x200 the width and the height", () => {
    expect(sizes("![[a.png|300]] ![[b.png|300x200]] ![[c.png]]")).toEqual([
      { width: 300 },
      { width: 300, height: 200 },
      undefined,
    ]);
  });

  test.each([
    "![[a.png|abc]]",
    "![[a.png|300px]]",
    "![[a.png|x200]]",
    "![[a.png|300x]]",
    "![[a.png|300X200]]",
    "![[a.png| 300]]",
    "![[a.png|0]]",
    "![[a.png|300x0]]",
    "![[a.png|]]",
  ])("%s has no size, and stays an embed", (text) => {
    expect(sizes(text)).toEqual([undefined]);
  });

  test("a size after a heading counts too", () => {
    expect(sizes("![[a.png#標題|120]]")).toEqual([{ width: 120 }]);
  });

  test("![alt|300](…) and ![alt|300x200](…) set it the same way, the alt text before the |", () => {
    expect(
      sizes("![說明|300](a.png) ![|300x200](https://x.tw/b) ![說明](c.png) ![說明|abc](d.png)"),
    ).toEqual([{ width: 300 }, { width: 300, height: 200 }, undefined, undefined]);
    expect(sizes("![a|b|300](a.png)")).toEqual([{ width: 300 }]);
  });
});

/** What each embed of the line is written in, and where it points. */
const pointers = (text: string): string[] =>
  embedsOf(describeLine(text)).map((embed) => `${embed.syntax} ${embed.target}`);

describe("![alt](destination) embeds", () => {
  test("![說明](附件/a.png) is an embed: one faint mark over its whole source", () => {
    expect(shape("看 ![說明](附件/a.png) 這張")).toBe("看 <!![說明](附件/a.png)> 這張");
    expect(pointers("![說明](附件/a.png)")).toEqual(["markdown 附件/a.png"]);
  });

  test("its destination may be relative, %-encoded, or in < >, with a title", () => {
    expect(pointers("![](./a.png)![](../a.png)")).toEqual([
      "markdown ./a.png",
      "markdown ../a.png",
    ]);
    expect(pointers("![說明](我的%20照片.png)")).toEqual(["markdown 我的%20照片.png"]);
    expect(pointers("![說明](<我的 照片.png>)")).toEqual(["markdown 我的 照片.png"]);
    expect(pointers('![說明](a.png "標題")')).toEqual(["markdown a.png"]);
  });

  test("only a path naming an image is an embed; any other stays plain ! and a link", () => {
    expect(shape("![說明](筆記.md)")).toBe(`!${shape("[說明](筆記.md)")}`);
    expect(pointers("![說明](x.pdf)")).toEqual([]);
  });

  test("a destination with a scheme is a web image, whatever its extension", () => {
    expect(pointers("![](https://example.com/photo?id=1)")).toEqual([
      "web https://example.com/photo?id=1",
    ]);
    expect(pointers("![](http://example.com/a.png)")).toEqual(["web http://example.com/a.png"]);
    expect(pointers("![](javascript:alert(1))")).toEqual(["web javascript:alert(1)"]);
  });

  test("an unclosed ![alt](destination) is plain text (ADR 0005)", () => {
    for (const text of ["![說明](a.png", "![說明]", "![說明(a.png)", "![a.png"]) {
      expect(pointers(text)).toEqual([]);
    }
  });

  test("a link [text](url) right next to it is still a link", () => {
    const link = shape("[說明](https://x.tw)");
    expect(link).toBe("{link:[}{link:說明}{link:](https://x.tw)}");
    expect(shape("![](a.png)[說明](https://x.tw)")).toBe(`<!![](a.png)>${link}`);
    expect(shape("! [說明](https://x.tw)")).toBe(`! ${link}`);
  });

  test("a line of ![alt](destination) embeds only holds embeds only", () => {
    expect(describeLine("![](a.png) ![](https://x.tw/b)").embedOnly).toBe(true);
  });
});

describe("![[ ]] of a note", () => {
  const links = (text: string) => [
    ...new Set(describeLine(text).spans.flatMap((span) => (span.link ? [span.link] : []))),
  ];
  const read = (text: string) =>
    links(text).map((link) => [
      text.slice(link.from, link.to),
      text.slice(link.text.from, link.text.to),
    ]);

  test("is an internal link that starts at its !, and shows what [[ ]] would", () => {
    expect(links("![[某筆記]]")).toEqual([
      {
        kind: "internal",
        embed: true,
        from: 0,
        to: 8,
        text: { from: 3, to: 6 },
        destination: { from: 3, to: 6 },
        file: { from: 3, to: 6 },
        separators: [],
      },
    ]);
    expect(read("看 ![[a/某筆記#標題|別名]] 和 ![[#段落]]")).toEqual([
      ["![[a/某筆記#標題|別名]]", "別名"],
      ["![[#段落]]", "段落"],
    ]);
  });

  test("may have a dot in its name, or its extension written out", () => {
    for (const name of ["某筆記.md", "Node.js", "v1.2", "png", "1. 緣起"]) {
      expect(read(`![[${name}]]`)).toEqual([[`![[${name}]]`, name]]);
    }
  });

  test("is one wherever it is: in a list, a quote, a heading or a cell, but not in code", () => {
    for (const before of ["- ", "> ", "# ", "文字", "**", "| "]) {
      expect(read(`${before}![[某筆記]]`)).toEqual([["![[某筆記]]", "某筆記"]]);
    }
    expect(read("`![[某筆記]]`")).toEqual([]);
    expect(shape("\\![[某筆記]]")).toBe("\\![[某筆記]]");
  });

  test("is no embed of an image: nothing goes below its line for it", () => {
    expect(describeLine("![[某筆記]]").embedOnly).toBeUndefined();
    expect(targets("![[某筆記]]")).toEqual([]);
  });
});

describe("the note embedded on a line of its own", () => {
  const at = (text: string, line = 0) => noteEmbedAt(parseNoteText(text), line);

  test.each([
    ["![[某筆記]]", { target: "某筆記", subpath: "" }],
    [" ![[a/某筆記.md]]  ", { target: "a/某筆記.md", subpath: "" }],
    ["![[某筆記|別名]]", { target: "某筆記", subpath: "" }],
    ["![[某筆記#一#二]]", { target: "某筆記", subpath: "#一#二" }],
    ["![[某筆記#^a1|別名]]", { target: "某筆記", subpath: "#^a1" }],
    ["![[#段落]]", { target: "", subpath: "#段落" }],
  ])("%j is of %j", (text, embed) => {
    expect(at(text)).toMatchObject(embed);
  });

  test.each([
    "看 ![[某筆記]]",
    "![[某筆記]]。",
    "![[某筆記]] ![[另一篇]]",
    "![[某筆記]] ![[a.png]]",
    "- ![[某筆記]]",
    "  ![[某筆記]]",
    "> ![[某筆記]]",
    "> [!note]\n> ![[某筆記]]",
    "# ![[某筆記]]",
    "| ![[某筆記]] |\n| --- |",
    "[[某筆記]]",
    "![[a.png]]",
    "![[x.pdf]]",
    "**![[某筆記]]**",
    "",
  ])("%j has none", (text) => {
    expect(
      at(text, text.split("\n").length === 2 && text.startsWith("> [") ? 1 : 0),
    ).toBeUndefined();
  });

  test("a line of a code block or of the properties has none", () => {
    expect(at("---\n![[某筆記]]\n---\n", 1)).toBeUndefined();
    expect(at("```\n![[某筆記]]\n```", 1)).toBeUndefined();
  });
});
