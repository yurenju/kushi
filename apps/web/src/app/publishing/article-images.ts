import { useState } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { ImageContent } from "@kushi/core/editor/core/index.ts";
import {
  type ArticleImageReader,
  createArticleImageReader,
} from "@kushi/core/workflows/publishing/article-images.ts";
import { sha256Hex } from "../../adapters/sha256.ts";
import { useVault } from "../vault/vault-context.ts";

/** The images of an article to be published, as they were read to be shown. */
export type ArticleImages = ArticleImageReader & {
  /** What is in the image at `path`: what was shown of it, so that nothing else is sent. */
  readonly content: (path: NotePath) => ImageContent | undefined;
  /** Whether it could not be read. */
  readonly hasFailed: (path: NotePath) => boolean;
};

/** The images read for the publish screen (發布畫面), for as long as it is open. */
export const useArticleImages = (): ArticleImages => {
  const vault = useVault();
  const [contents, setContents] = useState<ReadonlyMap<NotePath, ImageContent | null>>(new Map());
  const [reader] = useState(() =>
    createArticleImageReader(vault, sha256Hex, (path, content) =>
      setContents((last) => new Map(last).set(path, content)),
    ),
  );
  return {
    ...reader,
    content: (path) => contents.get(path) ?? undefined,
    hasFailed: (path) => contents.get(path) === null,
  };
};
