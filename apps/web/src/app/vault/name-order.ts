import type { CompareNames } from "@kushi/core/core/vault/index.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * The order the file tree (目錄樹) and other lists of files and folders are
 * in: the interface language's, numbers inside names by value. Get it once for a
 * whole sort.
 */
export const nameOrder = (): CompareNames => t.collator({ numeric: true }).compare;
