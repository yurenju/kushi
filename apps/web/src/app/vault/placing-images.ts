/**
 * Putting images in a note: pasted, dropped from the computer, or dragged
 * from the sidebar. Those from outside the vault are in the text and drawn
 * at once, and stored while the person goes on (image-store.ts).
 */
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { becomesWebp, webpNameOf } from "@kushi/core/core/images/index.ts";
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
import { createDropHint, mayBecomeWebp } from "./drop-hint.ts";
import { imagesAmong } from "./image-files.ts";
import {
  ImageExcluded,
  type ImageStore,
  type ImageToStore,
  type NotStored,
} from "./image-store.ts";
import { noteImagesMessages } from "./note-images.messages.ts";
import type { ToWebp } from "./to-webp.ts";

const NOTICE = "note-images";
/** Each batch that failed is told of on its own: another must not hide what a note lost. */
let told = 0;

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

/** An image that was in the note and could not be stored; `taken` out of it again, if it was there as it was put in. */
type Failed = { readonly name: string; readonly why: NotStored; readonly taken: boolean };

const reasonText = (why: NotStored): string | undefined =>
  match(why, {
    NotReached: () => t(noteImagesMessages.whyOffline),
    ImageTooLarge: ({ limit }) => t(noteImagesMessages.whyTooLarge, { limit: sizeLabel(limit) }),
    ImageExcluded: () => t(noteImagesMessages.whyExcluded),
    ImageNotWritten: () => undefined,
  });

const failedText = (note: string, failed: readonly [Failed, ...Failed[]]): string => {
  const [{ why }] = failed;
  const isOneReason = failed.every((one) => one.why._tag === why._tag);
  const what = failed.every(({ taken }) => taken)
    ? noteImagesMessages.notSaved
    : noteImagesMessages.notSavedKept;
  return sentences(
    isOneReason ? reasonText(why) : undefined,
    t(what, { count: failed.length, note }),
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
    /** Whether it was deleted. */
    readonly isGone: () => boolean;
  };
  readonly store: ImageStore;
  readonly toWebp: ToWebp;
  readonly files: Pick<LinkFiles, "current">;
  readonly clock: Clock;
  readonly notices: Notices;
  /** Has the pane be the one in use. */
  readonly use: () => void;
}): PlacingImages => {
  const { view, host, note, store, toWebp, notices } = options;
  const page = host.closest<HTMLElement>(".pane") ?? host;

  const say = (text: string, lines: readonly string[] = [], key = NOTICE) =>
    notices.show({
      key,
      tone: "warn",
      text,
      lines,
      actions: [{ label: t(commonMessages.close), run: () => notices.dismiss(key) }],
    });

  /** `file` to be stored as a WebP (轉成 WebP), or as it is where that is no smaller; `onFailed`, too, as it cannot be made one. */
  const asWebp = (file: File, onFailed: () => void): ImageToStore => ({
    file,
    becomes: {
      name: webpNameOf(file.name),
      make: async () =>
        match(await toWebp.convert(file.name, file), {
          Ok: ({ value: { webp } }) =>
            webp.size < file.size
              ? new File([webp], webpNameOf(file.name), { type: webp.type })
              : file,
          Err: () => {
            onFailed();
            return file;
          },
        }),
    },
  });

  /** Puts `images` in the text, and stores them, those that can be as WebP if `converted`. */
  const add = (images: readonly File[], converted: boolean, point: WindowPoint | undefined) =>
    view.insertImages((onEmptyLine) => {
      const before = note.content.text();
      /** The link each has now, by where it was said to be. */
      const links = new Map<NotePath, string>();
      const failed: Failed[] = [];
      const unconverted = new Set<File>();
      const added = images.map((file) =>
        converted && becomesWebp(file.name) ? asWebp(file, () => unconverted.add(file)) : { file },
      );
      const { images: coming, done } = store.add(added, note.path, (image, stored) => {
        const link = links.get(image.path);
        if (link === undefined) return undefined;
        const settle = (fate: ImageLinkFate) => {
          note.content.settleImageLinks(new Map([[link, fate]]));
          return note.content.composed();
        };
        return match(stored, {
          Ok: async ({ value }) => {
            const now = store.linkTextOf(value);
            if (now !== link && value !== image.path) await settle({ to: now });
          },
          Err: async ({ error }) => {
            // There is no original either to tell of.
            unconverted.delete(image.file);
            // One the note had before leads nowhere again, as it did.
            const isOurs = !before.includes(embedOf(link));
            const taken = isOurs && !note.isGone() && note.content.text().includes(embedOf(link));
            failed.push({ name: image.file.name, why: error, taken });
            // The blank line they were put on is there again once none is left.
            const keepsLine = onEmptyLine && failed.length === coming.length;
            if (isOurs) await settle({ gone: true, keepsLine });
          },
        });
      });
      for (const { path } of coming) links.set(path, store.linkTextOf(path));
      // To be changed or taken out again as they are stored, wherever the person is by then.
      const letGo = note.keepOpen();
      void done.finally(letGo).then(() => {
        if (unconverted.size > 0) {
          say(
            t(noteImagesMessages.notConverted, { count: unconverted.size }),
            Array.from(unconverted, ({ name }) => name),
            `${NOTICE}-${(told += 1)}`,
          );
        }
        const [first, ...rest] = failed;
        if (first === undefined) return;
        const name = nameOf(withoutNoteExtension(note.path()));
        say(
          failedText(name, [first, ...rest]),
          failed.map((one) => one.name),
          `${NOTICE}-${(told += 1)}`,
        );
      });
      return coming.map(({ path }) => embedOf(links.get(path) ?? path));
    }, point);

  /** Puts in those of `files` that can be, and says what of them cannot. */
  const take = (
    files: readonly File[],
    how: { readonly pastedAt?: Date; readonly converted?: boolean; readonly point?: WindowPoint },
  ) => {
    const { images, others } = imagesAmong(files, how.pastedAt);
    const converted = how.converted === true && toWebp.isOffered();
    const isExcluded = images.length > 0 && store.isExcluded(note.path());
    const refused = images.map(
      ({ name, size }) =>
        // How large it is once converted is not known yet.
        store.refusal(converted && becomesWebp(name) ? undefined : size) ??
        (isExcluded ? new ImageExcluded() : undefined),
    );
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
    if (accepted.length > 0) add(accepted, converted, how.point);
  };

  /** Whether the note takes any: not one just deleted. */
  const isOpen = () => !host.inert;
  const showPlace = (point: WindowPoint | undefined): boolean =>
    view.showImagePlace(isOpen() ? point : undefined);

  const hint = createDropHint();
  const listening = new AbortController();
  const { signal } = listening;
  const pointOf = ({ clientX, clientY }: MouseEvent): WindowPoint => ({ x: clientX, y: clientY });
  const onDragOver = (event: DragEvent) => {
    if (event.defaultPrevented || !carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    const takes = showPlace(pointOf(event));
    if (event.dataTransfer !== null) event.dataTransfer.dropEffect = takes ? "copy" : "none";
    if (takes && toWebp.isOffered() && mayBecomeWebp(event.dataTransfer)) {
      hint.show(pointOf(event), event.shiftKey);
    } else hint.hide();
  };
  page.addEventListener("dragenter", onDragOver, { signal });
  // Read once an image may be on its way, not for every note looked at.
  const readRules = () => void store.readRules();
  page.addEventListener("dragenter", readRules, { signal });
  host.addEventListener("focusin", readRules, { signal });
  page.addEventListener("dragover", onDragOver, { signal });
  page.addEventListener(
    "dragleave",
    ({ relatedTarget }) => {
      // Called off with Esc, it goes to nothing.
      if (relatedTarget instanceof Node && page.contains(relatedTarget)) return;
      showPlace(undefined);
      hint.hide();
    },
    { signal },
  );
  page.addEventListener(
    "drop",
    (event) => {
      if (event.defaultPrevented || !carriesFiles(event.dataTransfer)) return;
      event.preventDefault();
      hint.hide();
      const point = pointOf(event);
      const takes = showPlace(point);
      showPlace(undefined);
      if (!takes) return;
      options.use();
      take(filesDropped(event.dataTransfer), { converted: event.shiftKey, point });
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
    view.insertImages(() => [embedOf(store.linkTextOf(at))], point);
  };
  const removeTarget = addFileTarget({
    element: page,
    aim: (path) =>
      isOpen() && isImagePath(path)
        ? (press) => carryImage(press, { path, page, showPlace, drop: link })
        : undefined,
  });

  return {
    paste: (files) => take(files, { pastedAt: options.clock.now() }),
    close: () => {
      listening.abort();
      removeTarget();
      hint.hide();
      showPlace(undefined);
    },
  };
};
