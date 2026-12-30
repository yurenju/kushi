import { expect, it } from "vitest";
import { base64Body, base64BodyLength } from "./base64-body.ts";

/** `pieces`, each made only once it is asked for. */
const streamOf = (pieces: readonly Uint8Array[], made: (piece: Uint8Array) => void = () => {}) => {
  let next = 0;
  return new ReadableStream<Uint8Array>(
    {
      pull: (controller) => {
        const piece = pieces[next];
        next += 1;
        if (piece === undefined) controller.close();
        else {
          made(piece);
          controller.enqueue(piece);
        }
      },
    },
    { highWaterMark: 0 },
  );
};

it("says in base64 just the bytes it got, however they are cut", async () => {
  const bytes = Uint8Array.from({ length: 1001 }, (_, index) => (index * 7) % 256);
  for (const at of [[], [1], [1, 2, 3], [500], [0, 999, 1000]]) {
    const cuts = [0, ...at, bytes.length];
    const pieces = cuts.slice(1).map((end, index) => bytes.slice(cuts[index], end));
    const text = await new Response(base64Body(streamOf(pieces))).text();
    expect(text.length).toBe(base64BodyLength(bytes.length));
    expect(JSON.parse(text)).toEqual({ encoding: "base64", content: bytes.toBase64() });
  }
  expect(await new Response(base64Body(streamOf([]))).json()).toEqual({
    encoding: "base64",
    content: "",
  });
});

it("asks for no more of an image than has been taken, but for a few pieces", async () => {
  const PIECE = 64 * 1024;
  let [made, taken, mostAhead] = [0, 0, 0];
  const pieces = Array.from({ length: 300 }, () => new Uint8Array(PIECE));
  const body = base64Body(streamOf(pieces, (piece) => (made += piece.length)));
  for await (const piece of body) {
    mostAhead = Math.max(mostAhead, made - taken);
    taken += (piece.length * 3) / 4;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(made).toBe(300 * PIECE);
  expect(mostAhead).toBeLessThanOrEqual(4 * PIECE);
});
