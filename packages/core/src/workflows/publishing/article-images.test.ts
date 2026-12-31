import { expect, test } from "vitest";
import { createMemoryVault } from "../../core/vault/memory-vault.ts";
import { COFFEE_CUP_PNG } from "../../core/vault/sample-images.ts";
import { notePath } from "../../core/vault/vault-contract.ts";
import type { NotePath } from "../../core/vault/index.ts";
import type { ImageContent } from "../../editor/core/index.ts";
import { sha256Hex } from "../../lib/sha256/index.ts";
import { done } from "../turns-testing.ts";
import { createArticleImageReader } from "./article-images.ts";

/** Reads images of a vault that has `names`; each waits to be let go. */
const reading = (names: readonly string[]) => {
  const vault = createMemoryVault({
    name: "筆記庫",
    files: Object.fromEntries(names.map((name) => [name, COFFEE_CUP_PNG])),
  });
  const asked: NotePath[] = [];
  const held: (() => void)[] = [];
  const told = new Map<NotePath, ImageContent | null>();
  const reader = createArticleImageReader(
    {
      readBytes: async (path) => {
        asked.push(path);
        await new Promise<void>((resolve) => held.push(resolve));
        return vault.readBytes(path);
      },
    },
    async (content) => sha256Hex(content),
    (path, content) => told.set(path, content),
  );
  const letOneGo = async () => {
    held.shift()?.();
    await done();
  };
  return { reader, asked, told, letOneGo };
};

test("images are read three at a time, each once", async () => {
  const paths = Array.from({ length: 8 }, (_, index) => notePath(`${index}.png`));
  const { reader, asked, told, letOneGo } = reading(paths);
  reader.need(paths);
  reader.need(paths);
  await done();
  expect(asked).toEqual(paths.slice(0, 3));
  await letOneGo();
  expect(asked).toEqual(paths.slice(0, 4));
  for (const _ of paths) await letOneGo();
  reader.need(paths);
  await done();
  expect(asked).toEqual(paths);
  const content = { hash: sha256Hex(COFFEE_CUP_PNG), size: COFFEE_CUP_PNG.byteLength };
  expect([...told]).toEqual(paths.map((path) => [path, content]));
});

test("one that cannot be read is told of so, and its place goes to the next", async () => {
  const paths = ["1.png", "2.png", "3.png", "4.png"].map((name) => notePath(name));
  const { reader, asked, told, letOneGo } = reading(paths.slice(1));
  reader.need(paths);
  await done();
  await letOneGo();
  expect([...told]).toEqual([[notePath("1.png"), null]]);
  expect(asked).toEqual(paths);
});
