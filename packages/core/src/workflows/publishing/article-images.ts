import type { NotePath, ReadBytesError, Vault } from "../../core/vault/index.ts";
import type { ImageContent } from "../../editor/core/index.ts";
import type { AsyncResult } from "../../lib/result/index.ts";

type Bytes = AsyncResult<Uint8Array<ArrayBuffer>, ReadBytesError>;

/** How many images are read at once: each is whole in memory, and many a request to the server. */
const AT_ONCE = 3;

/** Reads the images of an article to be published. */
export type ArticleImageReader = {
  /** The bytes of the one at `path`, read now; asked for twice at once, it is read once. */
  readonly read: (path: NotePath) => Bytes;
  /** Reads those of `paths` not read yet. */
  readonly need: (paths: readonly NotePath[]) => void;
};

/**
 * Reads images of `vault`, a few at a time, and tells what is in each, null
 * for one that could not be read. `sha256Hex` gives the hash of its bytes.
 */
export const createArticleImageReader = (
  vault: Pick<Vault, "readBytes">,
  sha256Hex: (content: Uint8Array<ArrayBuffer>) => Promise<string>,
  tell: (path: NotePath, content: ImageContent | null) => void,
): ArticleImageReader => {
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
