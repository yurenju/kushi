import { useLayoutEffect, useRef } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { noteTitleOf } from "@kushi/core/editor/core/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mountEditor } from "../../editor/view/index.ts";
import { useNotices } from "../notice/notices.ts";
import { useOpening } from "../panes/panes.tsx";
import { typingAreaAt } from "../shell/typing-area.ts";
import { embeddedIn, useEmbeddedNotes } from "../vault/embedded-notes.tsx";
import { createLinkOpener } from "../vault/link-opener.ts";
import { shownName } from "../vault/moving.ts";
import { useNoteTitles } from "../vault/note-titles.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";

/** A deleted note as it was at `path`, drawn as any note is, but only to read: nothing in it can be changed. */
export const TrashedNote = (props: { readonly path: NotePath; readonly text: string }) => {
  const { path, text } = props;
  const host = useRef<HTMLDivElement>(null);
  const vault = useVault();
  const listing = useVaultListing();
  const noteTitles = useNoteTitles();
  const notices = useNotices();
  const opening = useOpening();
  const embeddedNotes = useEmbeddedNotes();
  const title = noteTitleOf(text) ?? shownName(path);

  useLayoutEffect(() => {
    const element = host.current ?? panic("a deleted note with nowhere to be");
    const files = {
      current: noteTitles.files,
      written: listing.writtenSince,
      onChange: noteTitles.subscribeFiles,
    };
    const open = (to: NotePath, beside: boolean) =>
      (beside ? opening.openBeside : opening.open)({ kind: "file", path: to });
    const common = { files, provisional: listing.provisional, writer: () => path, open, notices };
    const links = createLinkOpener(common);
    const images = { files, notePath: path, read: vault.readBytes };
    const view = mountEditor(element, text, {
      linkFiles: files,
      images,
      notes: embeddedIn({ ...common, notes: embeddedNotes, images }),
      onOpenLink: links.open,
      typingArea: typingAreaAt(element),
      foldsSections: true,
    });
    // Read (閱讀), a press on a link opens it; read-only, its boxes are not checked either.
    view.setReading(true);
    view.setReadOnly(true);
    view.element.ariaLabel = title;
    return () => {
      links.close();
      view.destroy();
    };
  }, [path, text, title, vault, listing, noteTitles, notices, opening, embeddedNotes]);

  return (
    <>
      <div className="note-name-column">
        <div className="note-name-head">
          <h1 className="note-name">{title}</h1>
        </div>
      </div>
      <div ref={host} className="note-text-host" />
    </>
  );
};
