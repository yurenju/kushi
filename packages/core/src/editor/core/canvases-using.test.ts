import { describe, expect, test } from "vitest";
import { parseCanvas } from "../../core/canvas/index.ts";
import { vaultFilesOfPaths } from "../../core/links/index.ts";
import { notePath } from "../../core/vault/vault-contract.ts";
import { panic } from "../../lib/result/index.ts";
import { canvasesUsing } from "./index.ts";

const place = { x: 0, y: 0, width: 1, height: 1 };

/** Of `canvases`, each its nodes by its path, in a vault that has `files` too: those using any of `targets`. */
const using = (
  canvases: Readonly<Record<string, readonly object[]>>,
  files: readonly string[],
  ...targets: readonly string[]
): readonly string[] =>
  canvasesUsing(
    vaultFilesOfPaths([...files, ...Object.keys(canvases)].map(notePath)),
    Object.entries(canvases).map(([path, nodes]) => {
      const text = JSON.stringify({
        nodes: nodes.map((node, id) => ({ id: `${id}`, ...place, ...node })),
      });
      const parsed = parseCanvas(text);
      return {
        path: notePath(path),
        canvas: parsed._tag === "Ok" ? parsed.value : panic("not a canvas"),
      };
    }),
    new Set(targets.map(notePath)),
  );

const file = (path: string) => ({ type: "file", file: path });
const text = (written: string) => ({ type: "text", text: written });

describe("the canvases using files", () => {
  test.each([
    ["a file card", file("札記/茶.md")],
    ["a file card showing one heading", { ...file("札記/茶.md"), subpath: "#泡法" }],
    ["a file card spelled in another case", file("札記/茶.MD")],
    ["a group's image", { type: "group", background: "札記/茶.md" }],
    ["a [[ ]] in a text card", text("見 [[茶|那篇]]")],
    ["a ![[ ]] in a text card", text("第一行\n\n![[茶]]")],
    ["a Markdown link in a text card, from where the canvas is", text("[茶](../札記/茶.md)")],
  ])("by %s", (_, node) => {
    expect(using({ "圖/板.canvas": [node] }, ["札記/茶.md"], "札記/茶.md")).toEqual([
      "圖/板.canvas",
    ]);
  });

  test.each([
    ["a name alone on a file card, which is a path", file("茶.md")],
    ["another file of that name", file("別處/茶.md")],
    ["code in a text card", text("`[[茶]]`")],
    ["a group called that", { type: "group", label: "札記/茶.md" }],
    ["an address", { type: "link", url: "札記/茶.md" }],
  ])("not by %s", (_, node) => {
    const files = ["札記/茶.md", "別處/茶.md"];
    expect(using({ "圖/板.canvas": [node] }, files, "札記/茶.md")).toEqual([]);
  });

  test("each once, in the order given, but one that is deleted too", () => {
    const board = [file("札記/茶.md"), file("札記/茶.md")];
    const canvases = { "乙.canvas": board, "札記/丙.canvas": board, "甲.canvas": board };
    expect(using(canvases, ["札記/茶.md"], "札記/茶.md", "札記/丙.canvas")).toEqual([
      "乙.canvas",
      "甲.canvas",
    ]);
  });
});
