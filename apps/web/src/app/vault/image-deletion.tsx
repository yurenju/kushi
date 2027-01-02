/** 刪除圖片 in a note: finding the image, and what asks about it, for its menu on a computer and for the one enlarged on a phone. */
import { type ReactNode, useId, useState } from "react";
import { nameOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import {
  imageEmbedsOn,
  notesLinkingTo,
  serializeNoteText,
  withoutImage,
} from "@kushi/core/editor/core/index.ts";
import {
  fileOfImage,
  type ImageOnScreen,
  imageOnScreenAt,
  nameShownFor,
} from "../../editor/view/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { DialogWarning, useModalDialog } from "../shell/dialog.tsx";
import { CheckResult } from "./delete-dialog.tsx";
import type { DeleteQuestion } from "./delete-question.ts";
import { deletingMessages } from "./deleting.messages.ts";
import { useTrash } from "./deleting.ts";
import { useImageStore } from "./image-store.ts";
import { type Found, useLinkCheck } from "./link-check.ts";
import { useRemoteStatus } from "./remote-status.ts";
import { deletingImageMessages } from "./deleting-image.messages.ts";
import { type ImageInNote, useDeleteImage } from "./deleting-image.ts";
import { useSaving } from "./saving-context.ts";
import { useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";

/** An image of an open note, where it is on screen. */
export type ImageFound = {
  readonly image: ImageInNote;
  readonly shown: ImageOnScreen;
  /** It is still being stored: there is no file yet to do anything with. */
  readonly isComing: boolean;
};

/** Finds the image of the note at `path`, drawn in a host, that an element is on. */
export const useImageAt = (
  path: NotePath | undefined,
): ((host: HTMLElement, target: Element) => ImageFound | undefined) => {
  const listing = useVaultListing();
  const images = useImageStore();
  const { openNotes } = useSaving();
  return (host, target) => {
    const files = images.withComing(listing.files());
    const asked = path && openNotes.get(path)?.note();
    if (path === undefined || asked === undefined || files === undefined) return undefined;
    const shown = imageOnScreenAt(host, target);
    if (shown === undefined) return undefined;
    const { embed, place } = shown;
    // While a word is composed, the text may be behind what is drawn.
    if (imageEmbedsOn(asked, place.line)[place.index]?.target !== embed.target) return undefined;
    const file = fileOfImage(files, path, embed);
    const name = file === undefined ? nameShownFor(embed) : nameOf(file);
    return {
      image: { note: path, asked, place, name, file },
      shown,
      isComing: file !== undefined && images.coming().includes(file),
    };
  };
};

const questionOf = (file: NotePath): DeleteQuestion => ({
  targets: [file],
  folder: undefined,
  title: "",
  linkedFrom: (count) => t(deletingImageMessages.usedByNotes, { count }),
  usedOnCanvases: (count) => t(deletingImageMessages.usedOnCanvases, { count }),
  usedByTasks: (_, count) => t(deletingImageMessages.usedByTasks, { count }),
  published: () => "",
  notUsed: t(deletingMessages.fileNotUsed),
});

/** Whether `found` names something that uses the file, or something that may. */
const mayBeUsed = ({ tasks, notes, canvases }: Found): boolean =>
  tasks === undefined ||
  tasks.length + notes.linking.length + notes.unread + canvases.using.length + canvases.unread > 0;

/**
 * 刪除「〈檔名〉」？, or, where the file is to stay,
 * 從這篇筆記拿掉「〈檔名〉」？: what asks before an image with a file is taken
 * out of a note (Dialog in docs/design-system.md). Like `DeleteDialog`, it
 * checks what else uses the file as it opens, and waits for that.
 */
const DeleteImageDialog = (props: {
  readonly image: ImageInNote;
  readonly file: NotePath;
  readonly onConfirm: (withFile: boolean) => void;
  readonly onCancel: () => void;
}) => {
  const { image, file, onConfirm, onCancel } = props;
  const { dialog, end } = useModalDialog();
  const ids = useId();
  const trash = useTrash();
  const listing = useVaultListing();
  const isOffline = useRemoteStatus(useVault())?.online === false;
  const [question] = useState(() => questionOf(file));
  const check = useLinkCheck(question);
  const checking = check._tag === "Checking";
  const [isUsedHere] = useState(() => {
    const files = listing.files();
    const text = serializeNoteText(withoutImage(image.asked, image.place));
    const here = { path: image.note, text };
    return files !== undefined && notesLinkingTo(files, [here], new Set([file])).length > 0;
  });
  // Of this note what is on screen counts, without the image; it is said apart.
  const found: Found | undefined = checking
    ? undefined
    : {
        ...check,
        notes: { ...check.notes, linking: check.notes.linking.filter((at) => at !== image.note) },
        published: { ...check.published, notes: [], unread: 0 },
      };
  const stays = found !== undefined && (isUsedHere || isOffline || mayBeUsed(found));
  const { name } = image;
  return (
    <dialog
      ref={dialog}
      className="dialog delete-dialog"
      aria-labelledby={`${ids}-title`}
      aria-describedby={checking ? `${ids}-text ${ids}-links` : `${ids}-text`}
      closedby="any"
      onClose={() => end(onCancel)}
    >
      <h1 id={`${ids}-title`} className="dialog-title">
        {t(stays ? deletingImageMessages.titleFileStays : deletingImageMessages.title, { name })}
      </h1>
      <p id={`${ids}-text`} className="dialog-text">
        {stays ? t(deletingImageMessages.fileStays) : trash.explanationOfImage}
      </p>
      <div role="status" className="delete-dialog-links" id={`${ids}-links`}>
        {found === undefined ? (
          <p className="delete-dialog-checking">{t(deletingMessages.checking)}</p>
        ) : (
          <>
            {isUsedHere && (
              <DialogWarning>
                <p>{t(deletingImageMessages.usedHere)}</p>
              </DialogWarning>
            )}
            {isOffline && (
              <p className="delete-dialog-unread">{t(deletingImageMessages.offline)}</p>
            )}
            <CheckResult question={question} found={found} isElse={isUsedHere || isOffline} />
          </>
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={() => end(onCancel)}>
          {t(commonMessages.cancel)}
        </button>
        <button
          type="button"
          className="button button-danger"
          disabled={checking}
          onClick={() => end(() => onConfirm(!stays))}
        >
          {t(stays ? deletingImageMessages.remove : deletingImageMessages.delete)}
        </button>
      </div>
    </dialog>
  );
};

/**
 * Deletes an image from a note: `ask` shows `dialog`, or, with no file to
 * lose, takes it out at once. `onEnd` is told once that is answered, and
 * whether the image goes.
 */
export const useImageDeletion = (
  onEnd: (isRemoved: boolean) => void,
): { readonly ask: (image: ImageInNote) => void; readonly dialog: ReactNode } => {
  const remove = useDeleteImage();
  const [asking, setAsking] = useState<ImageInNote | undefined>();
  const confirmed = (image: ImageInNote, withFile: boolean) => {
    setAsking(undefined);
    onEnd(true);
    void remove(image, withFile);
  };
  return {
    ask: (image) => (image.file === undefined ? confirmed(image, false) : setAsking(image)),
    dialog: asking?.file !== undefined && (
      <DeleteImageDialog
        image={asking}
        file={asking.file}
        onConfirm={(withFile) => confirmed(asking, withFile)}
        onCancel={() => {
          setAsking(undefined);
          onEnd(false);
        }}
      />
    ),
  };
};
