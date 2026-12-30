import { useState } from "react";
import type { NotePath, ReadBytesError, Vault } from "@kushi/core/core/vault/index.ts";
import type { ImageContent } from "@kushi/core/editor/core/index.ts";
import type { AsyncResult } from "@kushi/core/lib/result/index.ts";
import { sha256Hex } from "../../adapters/sha256.ts";
import { useVault } from "../vault/vault-context.ts";

type Bytes = AsyncResult<Uint8Array<ArrayBuffer>, ReadBytesError>;

/** How many images are read at once: each is whole in memory, and many a request to the server. */
const AT_ONCE = 3;

/** The images of an article to be published, as they were read to be shown. */
export type ArticleImages = {
  /** What is in the image at `path`: what was shown of it, so that nothing else is sent. */
  readonly content: (path: NotePath) => ImageContent | undefined;
  /** Whether it could not be read. */
  readonly hasFailed: (path: NotePath) => boolean;
  /** Its bytes, read now; asked for twice at once, it is read once. */
  readonly read: (path: NotePath) => Bytes;
  /** Reads those of `paths` not read yet. */
  readonly need: (paths: readonly NotePath[]) => void;
};

const readerOf = (vault: Vault, tell: (path: NotePath, content: ImageContent | null) => void) => {
  const underWay = new Map<NotePath, Bytes>();
  const asked = new Set<NotePath>();
  let reading = 0;
  const waiting: (() => void)[] = [];
  const readNow = async (path: NotePath): Bytes => {
    if (reading === AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
    else reading += 1;
    const read = await vault.readBytes(path);
    const content =
      read._tag === "Ok"
        ? { hash: await sha256Hex(read.value), size: read.value.byteLength }
        : null;
    const next = waiting.shift();
    // Its place goes to the next.
    if (next === undefined) reading -= 1;
    else next();
    underWay.delete(path);
    tell(path, content);
    return read;
  };
  const read = (path: NotePath): Bytes => {
    asked.add(path);
    const bytes = underWay.get(path) ?? readNow(path);
    underWay.set(path, bytes);
    return bytes;
  };
  return {
    read,
    need: (paths: readonly NotePath[]) => {
      for (const path of paths) if (!asked.has(path)) void read(path);
    },
  };
};

/** The images read for the publish screen (發布畫面), for as long as it is open. */
export const useArticleImages = (): ArticleImages => {
  const vault = useVault();
  const [contents, setContents] = useState<ReadonlyMap<NotePath, ImageContent | null>>(new Map());
  const [reader] = useState(() =>
    readerOf(vault, (path, content) => setContents((last) => new Map(last).set(path, content))),
  );
  return {
    ...reader,
    content: (path) => contents.get(path) ?? undefined,
    hasFailed: (path) => contents.get(path) === null,
  };
};
