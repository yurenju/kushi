/**
 * Putting images in a note: pasted, dropped from the computer, or dragged
 * from the sidebar. Those from outside the vault are in the text and drawn
 * at once, and stored while the person goes on (image-store.ts).
 */
import { linkTextOf } from "@kushi/core/core/links/index.ts";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import {
  isImagePath,
  nameOf,
  type NotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import type { ImageLinkFate, NoteContent } from "@kushi/core/editor/core/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import type { EditorView, LinkFiles, WindowPoint } from "../../editor/view/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { sentences } from "../joining.ts";
import type { Notices } from "../notice/notices.ts";
import { addFileTarget } from "../shell/file-drag.ts";
import { sizeLabel } from "../size-text.ts";
import { carryImage } from "./carried-image.ts";
import { carriesFiles, filesDropped } from "./dragged-files.ts";
import { imagesAmong } from "./image-files.ts";
import type { ImageStore, NotStored } from "./image-store.ts";
import { noteImagesMessages } from "./note-images.messages.ts";

const NOTICE = "note-images";

const embedOf = (link: string): string => `![[${link}]]`;

/** Why images were not put in, or taken out again: `count` of them. */
const refusedText = (why: NotStored, count: number): string | undefined =>
  match(why, {
    NotReached: () => t(noteImagesMessages.offline),
    ImageTooLarge: ({ limit }) =>
      t(noteImagesMessages.tooLarge, { count, limit: sizeLabel(limit) }),
    ImageExcluded: () => t(noteImagesMessages.excluded),
    ImageNotWritten: () => undefined,
  });

/** An image that was in the note and could not be stored. */
type Failed = { readonly name: string; readonly why: NotStored };

const failedText = (note: string, failed: readonly [Failed, ...Failed[]]): string => {
  const [{ why }] = failed;
  const count = failed.length;
  if (failed.every((one) => one.why._tag === "NotReached")) {
    return t(noteImagesMessages.notSavedOffline, { count, note });
  }
  const isOne = failed.every((one) => one.why._tag === why._tag);
  return (
    (isOne ? refusedText(why, count) : undefined) ?? t(noteImagesMessages.notSaved, { count, note })
  );
};

export type PlacingImages = {
  readonly paste: (files: readonly File[]) => void;
  /** The editor goes; what is being stored goes on. */
  readonly close: () => void;
};

/** Has images be put in the note that `view` shows in the pane (窗格) around `host`: anywhere on it they can be let go of. */
export const placeImages = (options: {
  readonly view: EditorView;
  readonly host: HTMLElement;
  readonly note: {
    readonly path: () => NotePath;
    readonly content: NoteContent;
    /** Has the note stay open, whichever pane leaves it. Returns a function that lets go. */
    readonly keepOpen: () => () => void;
  };
  readonly store: ImageStore;
  readonly files: Pick<LinkFiles, "current">;
  readonly clock: Clock;
  readonly notices: Notices;
  /** Has the pane be the one in use. */
  readonly use: () => void;
}): PlacingImages => {
  const { view, host, note, store, notices } = options;
  const page = host.closest<HTMLElement>(".pane") ?? host;

  const say = (text: string, lines: readonly string[] = []) =>
    notices.show({
      key: NOTICE,
      tone: "warn",
      text,
      lines,
      actions: [{ label: t(commonMessages.close), run: () => notices.dismiss(NOTICE) }],
    });

  /** Puts `images` in the text, and stores them. */
  const add = (images: readonly File[], point: WindowPoint | undefined) =>
    view.insertImages((onEmptyLine) => {
      const before = note.content.text();
      /** The link each has now, by where it was said to be. */
      const links = new Map<NotePath, string>();
      const failed: Failed[] = [];
      const { images: coming, done } = store.add(images, note.path(), (image, stored) => {
        const link = links.get(image.path);
        if (link === undefined) return;
        const settle = (fate: ImageLinkFate) =>
          note.content.settleImageLinks(new Map([[link, fate]]));
        match(stored, {
          Ok: ({ value }) => {
            if (value !== image.path) settle({ to: store.linkTextOf(value) });
          },
          Err: ({ error }) => {
            failed.push({ name: image.file.name, why: error });
            // One the note had before leads nowhere again, as it did.
            if (before.includes(embedOf(link))) return;
            // The blank line they were put on is there again once none is left.
            settle({ gone: true, keepsLine: onEmptyLine && failed.length === coming.length });
          },
        });
      });
      for (const { path } of coming) links.set(path, store.linkTextOf(path));
      // To be changed or taken out again as they are stored, wherever the person is by then.
      const letGo = note.keepOpen();
      void done.then(() => {
        letGo();
        const [first, ...rest] = failed;
        if (first === undefined) return;
        const name = nameOf(withoutNoteExtension(note.path()));
        say(
          failedText(name, [first, ...rest]),
          failed.map((one) => one.name),
        );
      });
      return coming.map(({ path }) => embedOf(links.get(path) ?? path));
    }, point);

  /** Puts in those of `files` that can be, and says what of them cannot. */
  const take = (files: readonly File[], pastedAt: Date | undefined, point?: WindowPoint) => {
    const { images, others } = imagesAmong(files, pastedAt);
    const refused = images.map((image) => store.refusal(note.path(), image.size));
    const [why] = refused.filter((one) => one !== undefined);
    const count = refused.filter((one) => one !== undefined).length;
    const accepted = images.filter((_, index) => refused[index] === undefined);
    if (count > 0 || others > 0) {
      say(
        sentences(
          why && refusedText(why, count),
          others > 0 ? t(noteImagesMessages.onlyImages) : undefined,
        ),
      );
    }
    if (accepted.length > 0) add(accepted, point);
  };

  /** Whether the note takes any: not one just deleted. */
  const isOpen = () => !host.inert;
  const showPlace = (point: WindowPoint | undefined): boolean =>
    view.showImagePlace(isOpen() ? point : undefined);

  const listening = new AbortController();
  const { signal } = listening;
  const pointOf = ({ clientX, clientY }: MouseEvent): WindowPoint => ({ x: clientX, y: clientY });
  const onDragOver = (event: DragEvent) => {
    if (event.defaultPrevented || !carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    const takes = showPlace(pointOf(event));
    if (event.dataTransfer !== null) event.dataTransfer.dropEffect = takes ? "copy" : "none";
  };
  page.addEventListener("dragenter", onDragOver, { signal });
  page.addEventListener("dragover", onDragOver, { signal });
  page.addEventListener(
    "dragleave",
    ({ relatedTarget }) => {
      // Called off with Esc, it goes to nothing.
      if (!(relatedTarget instanceof Node && page.contains(relatedTarget))) showPlace(undefined);
    },
    { signal },
  );
  page.addEventListener(
    "drop",
    (event) => {
      if (event.defaultPrevented || !carriesFiles(event.dataTransfer)) return;
      event.preventDefault();
      const point = pointOf(event);
      const takes = showPlace(point);
      showPlace(undefined);
      if (!takes) return;
      options.use();
      take(filesDropped(event.dataTransfer), undefined, point);
    },
    { signal },
  );

  /** Links to the image of the vault at `path`, where it is let go of. */
  const link = (path: string, point: WindowPoint) => {
    const files = options.files.current();
    const at = files?.targets.find((target) => target.path === path)?.path;
    // Gone since, there is nothing to link to.
    if (files === undefined || at === undefined || !showPlace(point)) return;
    options.use();
    view.insertImages(() => [embedOf(linkTextOf(files, at))], point);
  };
  const removeTarget = addFileTarget({
    element: page,
    aim: (path) =>
      isOpen() && isImagePath(path)
        ? (press) => carryImage(press, { path, page, showPlace, drop: link })
        : undefined,
  });

  return {
    paste: (files) => take(files, options.clock.now()),
    close: () => {
      listening.abort();
      removeTarget();
      showPlace(undefined);
    },
  };
};
