import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LinkedFiles } from "@kushi/core/core/links/index.ts";
import { MAX_IMAGES } from "@kushi/core/core/publishing/index.ts";
import { childPath, nameOf } from "@kushi/core/core/vault/index.ts";
import type { Publication } from "@kushi/core/editor/core/index.ts";
import { type ReadOnlyNote, readOnlyNote } from "../../editor/view/index.ts";
import { useMainNoteTitles } from "../tasks/main-note-titles.ts";
import { asImageRead } from "../vault/image-source.ts";
import { useVault } from "../vault/vault-context.ts";
import type { ArticleImages } from "./article-images.ts";

/** Where the article is, for what its text names: its images are in `assets` beside it. */
const ARTICLE = childPath(undefined, "content.md");
const ASSETS = childPath(undefined, "assets");

/** The files the article's text finds: its images, which are read from where they are in the vault. */
const filesOf = (images: Publication["images"]): LinkedFiles => ({
  linkIndex: {
    byPath: new Map(
      images.map(({ path, to }) => [childPath(ASSETS, nameOf(to)).toLowerCase(), path]),
    ),
    byName: new Map(),
  },
});

/**
 * All that is sent of a note, as it reads: its properties by
 * name, and its text drawn as a note is, with nothing in it folded away.
 */
export const ArticlePreview = (props: {
  readonly of: Pick<Publication, "properties" | "title" | "body" | "images">;
  readonly images: ArticleImages;
}) => {
  const { read, need } = props.images;
  const { properties, title, body, images } = props.of;
  const vault = useVault();
  const { files, subscribe } = useMainNoteTitles();
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef<LinkedFiles>(undefined);
  const [note, setNote] = useState<ReadOnlyNote>();
  const isListed = files() !== undefined;
  // It cannot be sent then, whatever is in them: none is read.
  const areTooMany = images.length > MAX_IMAGES;
  useLayoutEffect(() => {
    shown.current = isListed ? filesOf(images) : undefined;
  }, [isListed, images]);
  useLayoutEffect(() => {
    if (root.current === null) return undefined;
    const drawn = readOnlyNote(root.current);
    if (!areTooMany) {
      drawn.showImages({
        notePath: ARTICLE,
        files: { current: () => shown.current, onChange: subscribe },
        read: (image) => asImageRead(vault, read(image)),
      });
    }
    setNote(drawn);
    return () => drawn.destroy();
  }, [vault, read, subscribe, areTooMany]);
  useLayoutEffect(() => note?.show(body, { unfolded: true }), [note, body]);
  // Drawn, most are read by now: this is for one that is sent and not seen.
  useEffect(() => {
    if (!areTooMany) need(images.map(({ path }) => path));
  }, [need, images, areTooMany]);
  return (
    <>
      {properties.length > 0 && (
        <dl className="article-properties">
          {properties.map(({ name, values }) => (
            <div key={name}>
              <dt>{name}</dt>
              {values.map((value, index) => (
                <dd key={index}>{value}</dd>
              ))}
            </div>
          ))}
        </dl>
      )}
      {title !== undefined && <h3 className="article-title">{title}</h3>}
      <div ref={root} className="article-text" />
    </>
  );
};
