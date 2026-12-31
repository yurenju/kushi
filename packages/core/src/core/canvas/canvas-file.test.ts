import { describe, expect, test } from "vitest";
import { type Canvas, cardName, openableUrl, parseCanvas } from "./index.ts";

const read = (value: unknown): Canvas | string => {
  const parsed = parseCanvas(typeof value === "string" ? value : JSON.stringify(value));
  return parsed._tag === "Ok" ? parsed.value : parsed.error._tag;
};
const at = { x: 0, y: 0, width: 100, height: 50 };

describe("parseCanvas", () => {
  test("reads every field of the four kinds of nodes, in the file's order", () => {
    expect(
      read({
        nodes: [
          {
            id: "g",
            type: "group",
            x: -10.5,
            y: -20,
            width: 500,
            height: 300,
            color: "4",
            label: "一區",
            background: "附件/底圖.png",
            backgroundStyle: "ratio",
          },
          { id: "t", type: "text", ...at, text: "一段**文字**" },
          {
            id: "f",
            type: "file",
            ...at,
            file: "筆記/甲.md",
            subpath: "#第一節",
            color: "#Aa3311",
          },
          { id: "l", type: "link", ...at, url: "https://example.com/" },
        ],
      }),
    ).toEqual({
      nodes: [
        {
          kind: "group",
          id: "g",
          rect: { x: -10.5, y: -20, width: 500, height: 300 },
          color: "4",
          label: "一區",
          background: { file: "附件/底圖.png", style: "ratio" },
        },
        { kind: "text", id: "t", rect: at, color: undefined, text: "一段**文字**" },
        {
          kind: "file",
          id: "f",
          rect: at,
          color: "#aa3311",
          file: "筆記/甲.md",
          subpath: "#第一節",
        },
        { kind: "link", id: "l", rect: at, color: undefined, url: "https://example.com/" },
      ],
      edges: [],
    });
  });

  test("reads an edge, with an arrow at its end only unless it says otherwise", () => {
    const nodes = ["a", "b"].map((id) => ({ id, type: "text", ...at, text: id }));
    expect(
      read({
        nodes,
        edges: [
          { id: "1", fromNode: "a", toNode: "b" },
          {
            id: "2",
            fromNode: "a",
            fromSide: "left",
            fromEnd: "arrow",
            toNode: "b",
            toSide: "top",
            toEnd: "none",
            color: "6",
            label: "接著",
          },
        ],
      }),
    ).toMatchObject({
      edges: [
        {
          id: "1",
          from: { node: "a", side: undefined, arrow: false },
          to: { node: "b", side: undefined, arrow: true },
          color: undefined,
          label: "",
        },
        {
          id: "2",
          from: { node: "a", side: "left", arrow: true },
          to: { node: "b", side: "top", arrow: false },
          color: "6",
          label: "接著",
        },
      ],
    });
  });

  test.each(["", "  \r\n", "\uFEFF", "{}", '{\r\n"nodes":[],\r\n"edges":[]\r\n}'])(
    "a file with nothing in it is an empty canvas: %j",
    (text) => {
      expect(read(text)).toEqual({ nodes: [], edges: [] });
    },
  );

  test.each(["{", "[]", "null", "3", '{"nodes":{}}', '{"nodes":[],"edges":"x"}'])(
    "says a file that is not a canvas cannot be read: %j",
    (text) => {
      expect(read(text)).toBe("NotACanvas");
    },
  );

  test("leaves out what it does not know, and keeps the rest", () => {
    const parsed = read({
      version: 9,
      nodes: [
        { id: "new", type: "video", ...at },
        { id: "no-place", type: "text", text: "x" },
        { id: "wrong-size", type: "text", ...at, width: -4, text: "x" },
        { type: "text", ...at, text: "no id" },
        { id: "no-file", type: "file", ...at },
        "not a node",
        null,
        { id: "kept", type: "text", ...at, text: "留著", color: "red", future: { a: 1 } },
        { id: "kept", type: "text", ...at, text: "second of the same id" },
        { id: "g", type: "group", ...at, background: "a.png", backgroundStyle: "spin" },
      ],
      edges: [
        { id: "to nowhere", fromNode: "kept", toNode: "new" },
        { id: "e", fromNode: "kept", toNode: "g", fromSide: "middle", toEnd: "star" },
        7,
      ],
    });
    expect(parsed).toEqual({
      nodes: [
        { kind: "text", id: "kept", rect: at, color: undefined, text: "留著" },
        {
          kind: "group",
          id: "g",
          rect: at,
          color: undefined,
          label: "",
          background: { file: "a.png", style: "cover" },
        },
      ],
      edges: [
        {
          id: "e",
          from: { node: "kept", side: undefined, arrow: false },
          to: { node: "g", side: undefined, arrow: true },
          color: undefined,
          label: "",
        },
      ],
    });
  });

  test("keeps a card without its text or its colour", () => {
    expect(read({ nodes: [{ id: "a", type: "text", ...at, color: "url(x)" }] })).toMatchObject({
      nodes: [{ text: "", color: undefined }],
    });
  });
});

describe("openableUrl", () => {
  test.each([
    ["https://example.com/a?b=1", "https://example.com/a?b=1"],
    ["HTTP://example.com", "HTTP://example.com"],
    ["javascript:alert(1)", undefined],
    [" java\nscript:alert(1)", undefined],
    ["data:text/html,<script>", undefined],
    ["file:///etc/passwd", undefined],
    ["obsidian://open", undefined],
    ["/n/甲.md", undefined],
    ["https:", undefined],
    ["https:// ", undefined],
    ["", undefined],
  ])("%j opens %j", (url, opened) => {
    expect(openableUrl(url)).toBe(opened);
  });
});

test("a card is named by its first line, its file or its address", () => {
  const card = { id: "a", rect: at, color: undefined };
  expect(cardName({ ...card, kind: "text", text: "\n## 今年的**題目**\n內文" })).toBe(
    "今年的**題目**",
  );
  expect(cardName({ ...card, kind: "text", text: " \n" })).toBeUndefined();
  const file = { ...card, kind: "file" } as const;
  expect(cardName({ ...file, file: "筆記/甲.md", subpath: undefined })).toBe("甲");
  expect(cardName({ ...file, file: "筆記/甲.md", subpath: "#一#二" })).toBe("甲 › 一 › 二");
  expect(cardName({ ...file, file: "筆記/甲.md", subpath: "#一" }, "投稿")).toBe("投稿 › 一");
  expect(cardName({ ...file, file: "圖/貓.png", subpath: undefined })).toBe("貓.png");
  expect(cardName({ ...card, kind: "link", url: "https://example.com" })).toBe(
    "https://example.com",
  );
});

test("a node too far away or too large to draw is left out, for the rest to show", () => {
  const node = (id: string, more: object) => ({ id, type: "text", ...at, text: id, ...more });
  const canvas = read({
    nodes: [
      node("fine", {}),
      node("right", { x: 1e308 }),
      node("up", { y: -2_000_000 }),
      node("wide", { width: 1e300 }),
      node("far but fine", { x: -900_000 }),
    ],
    edges: [{ id: "to one left out", fromNode: "fine", toNode: "right" }],
  });
  expect(canvas).toMatchObject({ nodes: [{ id: "fine" }, { id: "far but fine" }], edges: [] });
});
