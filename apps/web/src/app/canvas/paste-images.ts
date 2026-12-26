/**
 * Pasting images on an open canvas (白板): stored in the vault as an import
 * (匯入) of them would be, beside the canvas, and only then put on it.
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
import {
  folderOf,
  imageMimeTypeOf,
  isImagePath,
  type NotePath,
} from "@kushi/core/core/vault/index.ts";
import { SIZE_LIMITS } from "@kushi/core/sync/index.ts";
import { isOffline } from "../../adapters/remote-vault.ts";
import { type Notices, showClosableWarning, useNotices } from "../notice/notices.ts";
import { useImportRun } from "../vault/import-progress.ts";
import { type ImportDone, importInto, limitsFor, pendingFiles } from "../vault/importing.ts";
import { useRecorder } from "../vault/recording.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";

import { isForCanvas } from "./canvas-input.ts";
import type { CanvasSession } from "./canvas-session.ts";
import { newId } from "./new-id.ts";
import { pixelsOf } from "./picture.ts";
import { sizeLabel } from "../size-text.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { canvasMessages } from "./canvas.messages.ts";

/** What an image is called that came with no name for its kind. */
const EXTENSIONS: ReadonlyMap<string, string> = new Map(
  ["png", "jpg", "gif", "webp", "svg", "avif", "bmp"].map((extension) => [
    imageMimeTypeOf(`x.${extension}`) ?? "",
    extension,
  ]),
);

/** `file` under a name that says what kind of image it is; undefined when it is none Kushi shows. */
const imageOf = (file: File): File | undefined => {
  if (isImagePath(file.name)) return file;
  const extension = EXTENSIONS.get(file.type);
  if (extension === undefined) return undefined;
  const { type } = file;
  return new File([file], `${file.name === "" ? "image" : file.name}.${extension}`, { type });
};

/** `files`, each under a name of its own: two from the clipboard may both be `image.png`. */
const withOwnNames = (files: readonly File[]): readonly File[] => {
  const taken = new Set<string>();
  return files.map((file) => {
    const dot = file.name.lastIndexOf(".");
    let { name } = file;
    for (let count = 2; taken.has(name.toLowerCase()); count += 1) {
      name = `${file.name.slice(0, dot)} ${count}${file.name.slice(dot)}`;
    }
    taken.add(name.toLowerCase());
    return name === file.name ? file : new File([file], name, { type: file.type });
  });
};

/** Why those that were not stored were not; undefined when all are. */
const failureText = (done: ImportDone, offline: boolean): string | undefined => {
  const { plan, outcome, tooLarge } = done;
  const [first] = tooLarge;
  if (first !== undefined)
    return t(canvasMessages.pasteTooLarge, { limit: sizeLabel(first.limit) });
  if (plan.excluded.length > 0) return t(canvasMessages.pasteExcluded);
  if (outcome.failed.length === 0 && plan.unnamable.length === 0) return undefined;
  return t(offline ? canvasMessages.pasteOffline : canvasMessages.pasteFailed);
};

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
  readonly session: CanvasSession;
  readonly page: Element | null;
  /** The canvas point they are put at. */
  readonly placeAt: () => Point;
  /** The card `id` was added. */
  readonly onAdded: (id: string) => void;
}): void => {
  const { session, page } = options;
  const { store } = session;
  const vault = useVault();
  const listing = useVaultListing();
  const notices = useNotices();
  const importRun = useImportRun();
  const recorder = useRecorder();
  const { clock } = useSaving();
  const placeAt = useEffectEvent(options.placeAt);
  const onAdded = useEffectEvent(options.onAdded);
  /** What was pasted before is stored first: the names it takes are known then. */
  const before = useRef<Promise<void>>(Promise.resolve());

  const paste = useEffectEvent(async (images: readonly File[], at: Point) => {
    const files = withOwnNames(images);
    const [first] = files;
    const mine = { source: { name: first?.name ?? "", count: 1 }, total: files.length };
    let running: ReturnType<typeof importRun.current>;
    const done = await importInto(
      vault,
      await pendingFiles(vault, files),
      folderOf(session.path()),
      clock.now(),
      {
        recorder,
        ...limitsFor(vault),
        // Told as an import is, which has the browser ask before the page goes with it.
        onProgress: (count) => {
          if (importRun.current() !== running) return;
          running = { ...mine, done: count };
          importRun.set(running);
        },
      },
    );
    if (running !== undefined && importRun.current() === running) importRun.set(undefined);
    const stored = new Map(
      [...done.outcome.written, ...done.plan.skipped].map(({ from, to }) => [from, to]),
    );
    const failure = failureText(done, isOffline(vault));
    if (failure !== undefined) showClosableWarning(notices, "canvas-paste-failed", failure);
    if (stored.size === 0) return;
    await listing.list();
    const sizes = await Promise.all(files.map((file) => pixelsOf(file, file.type)));
    const there = await session.atRest();
    if (there === undefined || !canAdd(there.state())) {
      showNotPlaced(notices, [...stored.values()]);
      return;
    }
    const { nodes } = there.state().canvas;
    const cards = files.flatMap((file, index) => {
      const path = stored.get(file.name);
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
    const images = Array.from(event.clipboardData?.files ?? []).flatMap(
      (file) => imageOf(file) ?? [],
    );
    if (images.length === 0) return;
    if (store.state().allowed === "less") showNoRoom(notices);
    if (!canAdd(store.state())) return;
    event.preventDefault();
    const at = placeAt();
    before.current = before.current.then(() => paste(images, at));
  });

  useEffect(() => {
    if (page === null) return undefined;
    const listener = (event: ClipboardEvent) => onPaste(event);
    document.addEventListener("paste", listener);
    return () => document.removeEventListener("paste", listener);
  }, [page]);
};
