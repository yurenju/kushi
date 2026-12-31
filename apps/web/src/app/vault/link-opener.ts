import { resolveLink } from "@kushi/core/core/links/index.ts";
import {
  canOpen,
  nameOf,
  type NotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import type { LinkFiles } from "../../editor/view/index.ts";
import { type Notices, showClosableWarning } from "../notice/notices.ts";
import { pageMessages } from "../routes/routes.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** One notice for all the links of a note: the last one tried is the one it is about. */
const NOTICE_KEY = "link-not-opened";

/** Opens the internal links (內部連結) of one note. */
export type LinkOpener = {
  /**
   * Opens the note a link names, `target` being what it writes without a
   * heading, or the canvas (白板). When it cannot (no such note, another kind
   * of file, a vault not listed yet), says so and stays. `beside`, it opens
   * in a pane (窗格) of its own on the right.
   */
  readonly open: (target: string, beside: boolean) => void;
  /** The note closes: takes away what was said of its links. */
  readonly close: () => void;
};

export const createLinkOpener = (note: {
  readonly files: LinkFiles;
  /** Whether a file missing from `files` may be there all the same (`VaultListing.provisional`). */
  readonly provisional: () => boolean;
  /** Where the note writing the links is now; a move changes it. */
  readonly writer: () => NotePath;
  /** The note on screen, a link to which opens nothing: the one writing the links, unless they are in a note embedded in it. */
  readonly shown?: () => NotePath;
  readonly open: (path: NotePath, beside: boolean) => void;
  readonly notices: Notices;
}): LinkOpener => {
  const { files, writer, notices, shown = writer } = note;
  const say = (text: string) => showClosableWarning(notices, NOTICE_KEY, text);
  const close = () => notices.dismiss(NOTICE_KEY);

  const open = (target: string, beside: boolean) => {
    close();
    // A heading in this same note: it is open already.
    if (target === "") {
      if (writer() !== shown()) note.open(writer(), beside);
      return;
    }
    const listed = files.current();
    const path = listed === undefined ? undefined : resolveLink(listed, writer(), target);
    if (listed === undefined || (path === undefined && note.provisional())) {
      say(t(pageMessages.linkTooEarly));
    } else if (path === undefined)
      say(t(pageMessages.linkNotFound, { note: withoutNoteExtension(target) }));
    else if (!canOpen(path)) say(t(pageMessages.linkNotANote, { file: nameOf(path) }));
    else if (path !== shown()) note.open(path, beside);
  };

  return { open, close };
};
