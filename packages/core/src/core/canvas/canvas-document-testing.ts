/** Canvases (白板) written in every way a file may be, and edits of them, for the property tests. */
import * as fc from "fast-check";
import type { CanvasNode, Edge, EdgeEnd } from "./canvas-file.ts";
import type { CanvasDocument, CanvasEdit } from "./index.ts";

/** What JSON may have between its parts. */
const space = fc.oneof(
  { weight: 3, arbitrary: fc.constant("") },
  fc.constantFrom(" ", "\n", "\r\n", "\t", "\n\t\t", "\r\n  ", " \n\n "),
);

/** `value` as JSON, white space anywhere, some of its letters written as `\uXXXX`. */
const spaced = (value: unknown): fc.Arbitrary<string> => {
  if (typeof value === "string") {
    return fc.boolean().map((escaped) => {
      const plain = JSON.stringify(value);
      if (!escaped) return plain;
      return plain.replaceAll("想", String.raw`\u60f3`).replaceAll("/", String.raw`\/`);
    });
  }
  if (typeof value === "number") {
    return fc.constantFrom(
      JSON.stringify(value),
      ...(Number.isInteger(value) && value !== 0 ? [`${value}.0`, `${value}e0`] : []),
    );
  }
  if (Array.isArray(value)) {
    return fc
      .tuple(space, ...value.map((each: unknown) => fc.tuple(spaced(each), space, space)))
      .map(
        ([open, ...items]) =>
          `[${open}${items.map(([raw, after, before], at) => raw + after + (at < items.length - 1 ? `,${before}` : "")).join("")}]`,
      );
  }
  if (typeof value !== "object" || value === null) return fc.constant(JSON.stringify(value));
  const members = Object.entries(value);
  return fc
    .tuple(
      space,
      ...members.map(([key, each]) =>
        fc.tuple(spaced(key), space, space, spaced(each), space, space),
      ),
    )
    .map(
      ([open, ...written]) =>
        `{${open}${written
          .map(
            ([key, a, b, raw, after, before], at) =>
              `${key}${a}:${b}${raw}${after}${at < written.length - 1 ? `,${before}` : ""}`,
          )
          .join("")}}`,
    );
};

const text = fc.constantFrom("", "想法", 'a "b" \\', "{[,]}", "一\n二", "file", "🏨");
const file = fc.constantFrom("想法.md", "附件/a.png", "日記/想.md", "沒有.md");
const color = fc.constantFrom("1", "6", "#ABCDEF", "#abc");
const coordinate = fc.oneof(fc.integer({ min: -500, max: 500 }), fc.constantFrom(0.5, -12.25));
const size = fc.integer({ min: 0, max: 900 });
const extra = fc.constantFrom(
  {},
  { "x-new": [1, { a: null }] },
  { styleAttributes: {}, zIndex: 3 },
);
const place = { x: coordinate, y: coordinate, width: size, height: size };

/** The ids a file may use, few enough that some come twice. */
const ID = ["a", "b", "c", "d", "e", "想"];
const id = fc.constantFrom(...ID);

const optionally = (fields: Readonly<Record<string, fc.Arbitrary<unknown>>>) =>
  fc.record({ ...fields }, { requiredKeys: [] });

/** One object of the fields of `parts`. */
const joined = (...parts: readonly object[]): object =>
  Object.fromEntries(parts.flatMap((part) => Object.entries(part)));

/** A node as the file has it, one Kushi cannot read now and then. */
const rawNode = fc
  .tuple(
    fc.record({ id }),
    fc.oneof(
      fc.record({ type: fc.constant("text"), text, ...place }),
      fc.record({ type: fc.constant("file"), file, ...place }),
      fc.record({ type: fc.constant("link"), url: fc.constant("https://example.com"), ...place }),
      fc.record({ type: fc.constant("group"), ...place }),
      fc.record({ type: fc.constant("group"), label: text, background: file, ...place }),
      fc.record({ type: fc.constant("drawing"), ink: text, ...place }),
      fc.record({ type: fc.constant("file"), file }),
    ),
    optionally({ color }),
    extra,
  )
  .map((parts) => joined(...parts));

const side = fc.constantFrom("top", "right", "bottom", "left" as const);

const rawEdge = fc
  .tuple(
    fc.record({ id, fromNode: id, toNode: fc.oneof(id, fc.constant("不在")) }),
    optionally({
      fromSide: side,
      toSide: side,
      toEnd: fc.constantFrom("none", "arrow"),
      fromEnd: fc.constantFrom("none", "arrow"),
      color,
      label: text,
    }),
    extra,
  )
  .map((parts) => joined(...parts));

/** Things that are no node nor edge, which a file may still hold. */
const nothing = fc.constantFrom(null, 3, "?", {});

/** The text of a `.canvas` file, with what it holds. */
export const canvasFiles: fc.Arbitrary<string> = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom("", " \n", "\uFEFF", "{}", "{ }", "{\r\n}\r\n") },
  {
    weight: 12,
    arbitrary: fc
      .record({
        nodes: fc.option(
          fc.array(fc.oneof({ weight: 12, arbitrary: rawNode }, nothing), { maxLength: 6 }),
        ),
        edges: fc.option(
          fc.array(fc.oneof({ weight: 12, arbitrary: rawEdge }, nothing), { maxLength: 6 }),
        ),
        others: fc.constantFrom({}, { metadata: { version: "1.0", nodes: ["]"] } }),
        edgesFirst: fc.boolean(),
        bom: fc.boolean(),
        end: space,
        written: fc.nat({ max: 3 }),
      })
      .chain(({ nodes, edges, others, edgesFirst, bom, end, written }) => {
        const lists = [nodes === null ? {} : { nodes }, edges === null ? {} : { edges }];
        const root = joined(...(edgesFirst ? lists.toReversed() : lists), others);
        const styles = [
          fc.constant(JSON.stringify(root)),
          fc.constant(JSON.stringify(root, null, 2)),
          fc.constant(JSON.stringify(root, null, "\t").replaceAll("\n", "\r\n")),
        ];
        return (styles[written] ?? spaced(root)).map((raw) => (bom ? "\uFEFF" : "") + raw + end);
      }),
  },
);

const end = (node: fc.Arbitrary<string>): fc.Arbitrary<EdgeEnd> =>
  fc.record({ node, side: fc.option(side, { nil: undefined }), arrow: fc.boolean() });

const newNode = (newId: string): fc.Arbitrary<CanvasNode> => {
  const base = {
    id: fc.constant(newId),
    rect: fc.record(place),
    color: fc.option(
      color.map((each) => each.toLowerCase()),
      { nil: undefined },
    ),
  };
  return fc.oneof(
    fc.record({ ...base, kind: fc.constant("text" as const), text }),
    fc.record({
      ...base,
      kind: fc.constant("file" as const),
      file,
      subpath: fc.constantFrom(undefined, "#節"),
    }),
    fc.record({
      ...base,
      kind: fc.constant("group" as const),
      label: text,
      background: fc.option(
        fc.record({ file, style: fc.constantFrom("cover" as const, "repeat" as const) }),
        { nil: undefined },
      ),
    }),
  );
};

const oneOf = <T>(all: readonly T[]) => fc.constantFrom(...all);

/** An edit that fits `document`; `newId` is an id no file here has. */
export const editOf = ({ canvas }: CanvasDocument, newId: string): fc.Arbitrary<CanvasEdit> => {
  const ids = canvas.nodes.map((node) => node.id);
  const none = fc.constant(null);
  const edits: fc.Arbitrary<CanvasEdit>[] = [
    newNode(newId).map((node) => ({ type: "addNode", node })),
  ];
  if (ids.length > 0) {
    edits.push(
      oneOf(ids).map((each) => ({ type: "removeNode", id: each })),
      fc
        .tuple(oneOf(ids), fc.record({ rect: fc.record(place) }))
        .map(([each, to]) => ({ type: "changeNode", id: each, to })),
      fc
        .tuple(
          oneOf(canvas.nodes),
          fc.oneof(color, none),
          text,
          file,
          fc.oneof(
            none,
            fc.record({ file, style: fc.constantFrom("cover" as const, "ratio" as const) }),
          ),
        )
        .map(([node, hue, words, path, background]): CanvasEdit => {
          const own = {
            text: { text: words },
            file: { file: path },
            link: {},
            group: { label: words, background },
          }[node.kind];
          return { type: "changeNode", id: node.id, to: { color: hue, ...own } };
        }),
      fc
        .record({
          id: fc.constant(newId),
          from: end(oneOf(ids)),
          to: end(oneOf(ids)),
          color: fc.constant(undefined),
          label: text,
        })
        .map((edge: Edge) => ({ type: "addEdge", edge })),
    );
  }
  if (canvas.edges.length > 0) {
    const some = oneOf(canvas.edges.map((edge) => edge.id));
    edits.push(
      some.map((each) => ({ type: "removeEdge", id: each })),
      fc
        .tuple(some, end(oneOf(ids)), end(oneOf(ids)), fc.oneof(color, none), text)
        .map(([each, from, to, hue, label]) => ({
          type: "changeEdge",
          id: each,
          to: { from, to, color: hue, label },
        })),
    );
  }
  return fc.oneof(...edits);
};
