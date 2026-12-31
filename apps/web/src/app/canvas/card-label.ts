import { useCallback } from "react";
import { type Card, cardName } from "@kushi/core/core/canvas/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { useTitleOf, useTitlesNow } from "../vault/note-titles.ts";
import { canvasMessages } from "./canvas.messages.ts";
import { type FoundFile, useFindFile } from "./canvas-files.ts";

const pathIn = (found: FoundFile) =>
  found === "missing" || found === "unknown" ? undefined : found;

/** What a card (卡片) is called where it is named, a blank one too; `title`, what its note is called when not by its file name. */
export const cardLabel = (card: Card, title?: string): string =>
  cardName(card, title) ?? t(canvasMessages.blankCard);

/** What the note of `card` is called (筆記標題), kept current; undefined for any card called by its file name, or not of a note. */
export const useCardTitle = (card: Card): string | undefined =>
  useFileTitle(card.kind === "file" ? card.file : undefined);

/** The same for the note a canvas names `file`. */
export const useFileTitle = (file: string | undefined): string | undefined => {
  const find = useFindFile();
  return useTitleOf(file === undefined ? undefined : pathIn(find(file)));
};

/** The same for any of them. */
export const useTitleOfFile = (): ((file: string) => string | undefined) => {
  const find = useFindFile();
  const titles = useTitlesNow();
  return useCallback(
    (file) => {
      const path = pathIn(find(file));
      return path === undefined ? undefined : titles.of(path);
    },
    [find, titles],
  );
};
