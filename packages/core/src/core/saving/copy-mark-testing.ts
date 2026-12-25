import type { CopyMark } from "./copy-mark.ts";

/** What a conflict copy's name has after the note's in Chinese, for the tests of what makes one. */
export const copyMark: CopyMark = (when) => `（Kushi 衝突 ${when}）`;
