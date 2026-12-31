import { type Card, cardName } from "@kushi/core/core/canvas/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { useTitleOf } from "../vault/note-titles.ts";
import { canvasMessages } from "./canvas.messages.ts";
import { useFindFile } from "./canvas-files.ts";

/** What a card (卡片) is called where it is named, a blank one too; `title`, what its note is called when not by its file name. */
export const cardLabel = (card: Card, title?: string): string =>
  cardName(card, title) ?? t(canvasMessages.blankCard);

/** What the note of `card` is called (筆記標題), kept current; undefined for any card called by its file name, or not of a note. */
export const useCardTitle = (card: Card): string | undefined =>
  useFileTitle(card.kind === "file" ? card.file : undefined);

/** The same for the note a canvas names `file`. */
export const useFileTitle = (file: string | undefined): string | undefined => {
  const find = useFindFile();
  const path = file === undefined ? undefined : find(file);
  return useTitleOf(path === "missing" || path === "unknown" ? undefined : path);
};
