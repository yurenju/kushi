/** The notes that the notes open, and the descriptions (說明) of tasks, embed (嵌入). */
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import type { ImageSource, LinkFiles, NoteSource } from "../../editor/view/index.ts";
import type { Notices } from "../notice/notices.ts";
import { createLinkOpener } from "./link-opener.ts";
import { createNoteTexts } from "./note-texts.ts";
import { useNoteTitles } from "./note-titles.ts";
import { useSaving } from "./saving-context.ts";
import { useCapabilities, useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";

/** The texts of the notes embedded anywhere: one embedded in two places is read once. */
export type EmbeddedNotes = Pick<NoteSource, "of" | "subscribe" | "want" | "titleOf" | "onTitles">;

const EmbeddedNotesContext = createContext<EmbeddedNotes | undefined>(undefined);

export const useEmbeddedNotes = (): EmbeddedNotes =>
  useContext(EmbeddedNotesContext) ?? panic("useEmbeddedNotes outside an open vault");

export const EmbeddedNotesProvider = (props: { readonly children: ReactNode }) => {
  const vault = useVault();
  const capabilities = useCapabilities();
  const listing = useVaultListing();
  const { openNotes } = useSaving();
  const noteTitles = useNoteTitles();
  const [embedded] = useState(() => {
    /** How many embeds near what is seen want each note. */
    const wanted = new Map<NotePath, number>();
    const texts = createNoteTexts({
      vault,
      capabilities,
      listing,
      openNotes,
      wanted: () => wanted.keys(),
      followsTyping: true,
      noteRead: noteTitles.noteRead,
    });
    const notes: EmbeddedNotes = {
      of: texts.of,
      subscribe: texts.subscribe,
      titleOf: (path) => noteTitles.now().of(path),
      onTitles: noteTitles.subscribe,
      want: (path) => {
        wanted.set(path, (wanted.get(path) ?? 0) + 1);
        texts.readWanted();
        return () => {
          const left = (wanted.get(path) ?? 0) - 1;
          if (left > 0) wanted.set(path, left);
          else wanted.delete(path);
        };
      },
    };
    return { start: texts.start, notes };
  });
  useEffect(() => embedded.start(), [embedded]);
  return <EmbeddedNotesContext value={embedded.notes}>{props.children}</EmbeddedNotesContext>;
};

/** What the editor on the text at `writer` embeds: found, and drawn with images, as its own links and images are. */
export const embeddedIn = (options: {
  readonly notes: EmbeddedNotes;
  readonly files: LinkFiles;
  readonly images: ImageSource;
  readonly provisional: () => boolean;
  readonly writer: () => NotePath;
  readonly open: (path: NotePath, beside: boolean) => void;
  readonly notices: Notices;
}): NoteSource => {
  const { notes, files, images, writer, open } = options;
  return {
    ...notes,
    files,
    provisional: options.provisional,
    // A move changes it.
    get notePath() {
      return writer();
    },
    imagesOf: (path) => ({ ...images, notePath: path }),
    open,
    openLink: (from, target, beside) =>
      createLinkOpener({ ...options, writer: () => from, shown: writer }).open(target, beside),
  };
};
