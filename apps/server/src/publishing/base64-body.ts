// An image on its way to GitHub, which takes a file's bytes as base64 in JSON.
// It goes through the Worker in pieces, never whole: a Worker has 128 MB for
// all it does at once, and an image takes a third more as base64.

const [BEFORE, AFTER] = ['{"encoding":"base64","content":"', '"}'].map((text) =>
  new TextEncoder().encode(text),
);

/** How many bytes the body for `size` bytes of an image is. */
export const base64BodyLength = (size: number): number =>
  (BEFORE?.length ?? 0) + Math.ceil(size / 3) * 4 + (AFTER?.length ?? 0);

/** The body for a blob with `content` in it: each piece is asked for once the one before is taken. */
export const base64Body = (content: R2ObjectBody["body"]): ReadableStream<Uint8Array> => {
  const encoder = new TextEncoder();
  /** What is left of the pieces so far: base64 is of three bytes at a time. */
  let rest = new Uint8Array();
  return content.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      start: (controller) => controller.enqueue(BEFORE),
      transform: (piece, controller) => {
        const bytes = new Uint8Array(rest.length + piece.length);
        bytes.set(rest);
        bytes.set(piece, rest.length);
        const whole = bytes.length - (bytes.length % 3);
        rest = bytes.slice(whole);
        if (whole > 0) controller.enqueue(encoder.encode(bytes.subarray(0, whole).toBase64()));
      },
      flush: (controller) => {
        if (rest.length > 0) controller.enqueue(encoder.encode(rest.toBase64()));
        controller.enqueue(AFTER);
      },
    }),
  );
};
