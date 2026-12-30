import { useLayoutEffect, useRef, useState } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { Publication } from "@kushi/core/editor/core/index.ts";
import { type ReadOnlyNote, readOnlyNote } from "../../editor/view/index.ts";
import { useMainNoteTitles } from "../tasks/main-note-titles.ts";
import { asImageRead } from "../vault/image-source.ts";
import { useVault } from "../vault/vault-context.ts";

/**
 * All that is sent of the note at `path`, as it reads: its properties by
 * name, and its text drawn as a note is, with nothing in it folded away.
 */
export const ArticlePreview = (props: {
  readonly path: NotePath;
  readonly of: Pick<Publication, "properties" | "title" | "body">;
}) => {
  const { path } = props;
  const { properties, title, body } = props.of;
  const vault = useVault();
  const { files, subscribe } = useMainNoteTitles();
  const root = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState<ReadOnlyNote>();
  useLayoutEffect(() => {
    if (root.current === null) return undefined;
    const drawn = readOnlyNote(root.current);
    drawn.showImages({
      notePath: path,
      files: { current: files, onChange: subscribe },
      read: (image) => asImageRead(vault, vault.readBytes(image)),
    });
    setNote(drawn);
    return () => drawn.destroy();
  }, [vault, path, files, subscribe]);
  useLayoutEffect(() => note?.show(body, { unfolded: true }), [note, body]);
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
