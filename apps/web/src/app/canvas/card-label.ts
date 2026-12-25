import { type Card, cardName } from "@kushi/core/core/canvas/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";

/** What a card (卡片) is called where it is named, a blank one too. */
export const cardLabel = (card: Card): string => cardName(card) ?? t(canvasMessages.blankCard);
