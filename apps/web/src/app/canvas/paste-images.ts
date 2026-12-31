/**
 * Pasting images on an open canvas (白板): stored in `assets/` beside it as
 * those put in a note are (image-store.ts), but put on it only then.
 */
import { useEffect, useEffectEvent, useRef } from "react";
import {
  ASIDE,
  canAdd,
  imageCardSize,
  newFileCard,
  placedAside,
  type Point,
} from "@kushi/core/core/canvas/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { SIZE_LIMITS } from "@kushi/core/sync/index.ts";
import { type Notices, showClosableWarning, useNotices } from "../notice/notices.ts";
import { imagesAmong } from "../vault/image-files.ts";
import { type NotStored, useImageStore } from "../vault/image-store.ts";
import { useSaving } from "../vault/saving-context.ts";
import { isForCanvas } from "./canvas-input.ts";
import type { CanvasSession } from "@kushi/core/workflows/canvas/canvas-session.ts";
import type { CardWriting } from "./card-writing.ts";
import { newId } from "./new-id.ts";
import { pixelsOf } from "./picture.ts";
import { sizeLabel } from "../size-text.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { canvasMessages } from "./canvas.messages.ts";

/** Why an image was not stored, and not put on the canvas. */
const failureText = (why: NotStored): string =>
  match(why, {
    ImageTooLarge: ({ limit }) => t(canvasMessages.pasteTooLarge, { limit: sizeLabel(limit) }),
    ImageExcluded: () => t(canvasMessages.pasteExcluded),
    NotReached: () => t(canvasMessages.pasteOffline),
    ImageNotWritten: () => t(canvasMessages.pasteFailed),
  });

/** Over the size limit there is no room for one more card: nothing is stored that could not be put there. */
const showNoRoom = (notices: Notices) =>
  showClosableWarning(
    notices,
    "canvas-paste-failed",
    t(canvasMessages.pasteNoRoom, { limit: sizeLabel(SIZE_LIMITS.note) }),
  );

/** The images were stored, but there is no canvas to put them on any more: says where they are. */
const showNotPlaced = (notices: Notices, paths: readonly NotePath[]) => {
  const key = "canvas-paste-not-placed";
  notices.show({
    key,
    tone: "warn",
    text: t(canvasMessages.pasteNotPlaced),
    lines: paths,
    actions: [{ label: t(commonMessages.close), run: () => notices.dismiss(key) }],
  });
};

/**
 * Has images pasted on the canvas on `page`, or while nothing on the whole
 * page has the focus, put on it; what is typed in keeps its own pasting.
 * With its pane gone on or closed by the time they are stored, they are put
 * on it through another that still has it.
 */
export const usePasteImages = (options: {
  /** The images are stored beside its file. */
  readonly session: CanvasSession<CardWriting>;
  readonly page: Element | null;
  /** The canvas point they are put at. */
  readonly placeAt: () => Point;
  /** The card `id` was added. */
  readonly onAdded: (id: string) => void;
}): void => {
  const { session, page } = options;
  const { store } = session;
  const images = useImageStore();
  const notices = useNotices();
  const { clock } = useSaving();
  const placeAt = useEffectEvent(options.placeAt);
  const onAdded = useEffectEvent(options.onAdded);
  /** What was pasted before is put on it first. */
  const before = useRef<Promise<void>>(Promise.resolve());

  const paste = useEffectEvent(async (pasted: readonly File[], at: Point) => {
    const refused = pasted.map(({ size }) => images.refusal(size));
    const files = pasted.filter((_, index) => refused[index] === undefined);
    let why = refused.find((one) => one !== undefined);
    const stored = new Map<File, NotePath>();
    await images.add(
      files.map((file) => ({ file })),
      session.path,
      ({ file }, done) =>
        match(done, {
          Ok: ({ value }) => void stored.set(file, value),
          Err: ({ error }) => {
            why ??= error;
          },
        }),
    ).done;
    if (why !== undefined) showClosableWarning(notices, "canvas-paste-failed", failureText(why));
    if (stored.size === 0) return;
    const sizes = await Promise.all(files.map((file) => pixelsOf(file, file.type)));
    const there = await session.atRest();
    if (there === undefined || !canAdd(there.state())) {
      showNotPlaced(notices, [...stored.values()]);
      return;
    }
    const { nodes } = there.state().canvas;
    const cards = files.flatMap((file, index) => {
      const path = stored.get(file);
      if (path === undefined) return [];
      const size = sizes[index];
      const middle = { x: at.x + index * ASIDE, y: at.y + index * ASIDE };
      const card = newFileCard(newId(), path, middle, size && imageCardSize(size));
      return [{ ...card, rect: placedAside(card.rect, nodes) }];
    });
    const ids = cards.map(({ id }) => id);
    const edits = cards.map((node) => ({ type: "addNode", node }) as const);
    if (there !== store) {
      // The person is somewhere else by now: what is selected there stays.
      there.send({ type: "edit", edits });
      return;
    }
    store.send({ type: "edit", edits, select: ids });
    const last = ids.at(-1);
    if (last !== undefined) onAdded(last);
  });

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    if (event.defaultPrevented || !isForCanvas(event.target, page)) return;
    const { images: pasted } = imagesAmong(
      Array.from(event.clipboardData?.files ?? []),
      clock.now(),
    );
    if (pasted.length === 0) return;
    if (store.state().allowed === "less") showNoRoom(notices);
    if (!canAdd(store.state())) return;
    event.preventDefault();
    const at = placeAt();
    before.current = before.current.then(() => paste(pasted, at));
  });

  useEffect(() => {
    if (page === null) return undefined;
    const listener = (event: ClipboardEvent) => onPaste(event);
    document.addEventListener("paste", listener);
    return () => document.removeEventListener("paste", listener);
  }, [page]);
};
