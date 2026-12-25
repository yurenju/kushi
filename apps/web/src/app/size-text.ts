import { inSizeUnit } from "@kushi/core/sync/index.ts";
import { t } from "../lib/i18n/index.ts";
import { syncStatusMessages } from "./shell/sync-status.messages.ts";

/** A size in bytes, to one decimal at most: `6 B`, `12 KB`, `1.5 MB`. */
export const sizeLabel = (bytes: number): string => {
  const { value, unit } = inSizeUnit(bytes);
  return `${t.number(value, { maximumFractionDigits: 1 })} ${unit}`;
};

/** Why a file too large did not sync: its `size` and the `limit` it is over. */
export const tooLargeLabel = (size: number, limit: number): string =>
  t(syncStatusMessages.tooLarge, { size: sizeLabel(size), limit: sizeLabel(limit) });
