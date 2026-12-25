import { t } from "../lib/i18n/index.ts";
import { joiningMessages } from "./joining.messages.ts";

/** Whole sentences one after another; those that are undefined are left out. */
export const sentences = (...texts: readonly (string | undefined)[]): string =>
  texts
    .filter((text) => text !== undefined)
    .reduce(
      (before, next) => (before === "" ? next : t(joiningMessages.sentence, { before, next })),
      "",
    );

/** Names in a list without an "and", which `t.list` would put in: `a, b, c`. */
export const namesInRow = (names: readonly string[]): string =>
  names.reduce(
    (before, next) => (before === "" ? next : t(joiningMessages.name, { before, next })),
    "",
  );
