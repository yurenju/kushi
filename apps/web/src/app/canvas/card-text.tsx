/** The text a card (卡片) shows: a note's, or its own, as a note is shown, only to be read. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { type ReadOnlyNote, readOnlyNote } from "../../editor/view/index.ts";
import { asImageRead } from "../vault/image-source.ts";
import { useVault } from "../vault/vault-context.ts";
import { useCanvasReads } from "./canvas-reads.ts";

/** The height of the lowest line a note may have, in canvas pixels. */
const LOWEST_LINE = 12;

export const CardText = (props: {
  readonly text: string;
  /** What paths in the text start from: the note, or the canvas for a card's own text. */
  readonly path: NotePath;
  /** The section of the note to show. */
  readonly section?: string | undefined;
  /** Leaves out the frontmatter of a note, which would fill the card before its text. */
  readonly bodyOnly?: boolean;
  /** How much of it can be seen, unless `all` can, by scrolling. */
  readonly height: number;
  readonly all: boolean;
  /** Whether to read the images it embeds. */
  readonly images: boolean;
  /** Where the text was scrolled to in the editor it takes the place of, if it just does: then it is all drawn at once. */
  readonly leftAt?: () => number | undefined;
  /** It is drawn, or no longer is. */
  readonly onDrawn: (drawn: boolean) => void;
}) => {
  const { text, path, section, bodyOnly = false, height, images, leftAt, onDrawn } = props;
  const vault = useVault();
  const reads = useCanvasReads();
  const root = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState<ReadOnlyNote>();
  // Once it was all drawn it stays so, scrolled to where it is.
  const [all, setAll] = useState(() => props.all || leftAt?.() !== undefined);
  if (props.all && !all) setAll(true);
  const lines = all ? undefined : Math.ceil(height / LOWEST_LINE);

  useLayoutEffect(() => {
    if (root.current === null) return undefined;
    const drawn = readOnlyNote(root.current);
    setNote(drawn);
    return () => {
      onDrawn(false);
      drawn.destroy();
    };
  }, [onDrawn]);

  useLayoutEffect(() => {
    if (note === undefined) return undefined;
    const left = leftAt?.();
    const draw = () => {
      const scroller = root.current?.parentElement;
      const at = left ?? scroller?.scrollTop ?? 0;
      note.show(text, { section, bodyOnly, lines });
      if (at > 0) scroller?.scrollTo({ top: at, behavior: "instant" });
      onDrawn(true);
    };
    if (left === undefined) return reads.drawing.add(draw);
    draw();
    return undefined;
  }, [reads, note, text, section, bodyOnly, lines, leftAt, onDrawn]);

  useEffect(() => {
    if (note === undefined || !images) return undefined;
    let live = true;
    note.showImages({
      notePath: path,
      files: reads.files,
      read: (image) =>
        asImageRead(
          vault,
          reads.images.read(image, reads.versionOf(image), () => live),
        ),
    });
    const forget = reads.onRetry(note.retryImages);
    return () => {
      live = false;
      forget();
    };
  }, [vault, reads, note, path, images]);

  return <div ref={root} />;
};
