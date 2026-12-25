import { afterEach, beforeEach, expect, test } from "vitest";
import {
  type AttachmentCache,
  clearAttachments,
  indexedDbAttachmentCache,
} from "./attachment-cache.ts";

let database = "";
let time = 0;
beforeEach(() => {
  database = `attachment-cache-test-${crypto.randomUUID()}`;
  time = 0;
});
afterEach(
  () =>
    new Promise((resolve) => {
      indexedDB.deleteDatabase(database).onsuccess = resolve;
    }),
);

/** A cache that keeps 10 bytes, each use of it later than the one before. */
const open = (keeps?: () => boolean): AttachmentCache =>
  indexedDbAttachmentCache(database, {
    limit: async () => 10,
    now: () => (time += 1),
    ...(keeps === undefined ? {} : { keeps }),
  });
const bytes = (length: number) => new Uint8Array(length).fill(7);
/** Which of `hashes` are kept. Looking uses each, in the order given. */
const kept = async (cache: AttachmentCache, ...hashes: string[]) => {
  const found: string[] = [];
  for (const hash of hashes) if ((await cache.read(hash)) !== undefined) found.push(hash);
  return found;
};

test("gives back what was kept, on a later visit too", async () => {
  await open().write("a", bytes(3));
  expect(await open().read("a")).toEqual(bytes(3));
  expect(await open().read("b")).toBeUndefined();
});

test("over the limit, those not used for longest go first", async () => {
  const cache = open();
  await cache.write("a", bytes(4));
  await cache.write("b", bytes(4));
  await cache.read("a");
  await cache.write("c", bytes(4));
  expect(await kept(cache, "a", "b", "c")).toEqual(["a", "c"]);
  // Seen again on the server's copy, which is a use as well.
  await cache.write("a", bytes(4));
  await cache.write("d", bytes(6));
  expect(await kept(cache, "a", "c", "d")).toEqual(["a", "d"]);
});

test("one larger than the limit is not kept, and takes the place of none", async () => {
  const cache = open();
  await cache.write("a", bytes(4));
  await cache.write("large", bytes(11));
  expect(await kept(cache, "a", "large")).toEqual(["a"]);
});

test("keeps nothing and gives nothing once told to", async () => {
  await open().write("a", bytes(3));
  const signedOut = open(() => false);
  await signedOut.write("b", bytes(3));
  expect(await signedOut.read("a")).toBeUndefined();
  expect(await open().read("b")).toBeUndefined();
});

test("cleared, nothing is left", async () => {
  await open().write("a", bytes(3));
  expect(await clearAttachments(database)).toBe(true);
  expect(await open().read("a")).toBeUndefined();
});
