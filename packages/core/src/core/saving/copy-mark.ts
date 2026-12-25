// What a copy's name has after the name of the note. It imports nothing: the
// check of the translations reads it in Node, which cannot run every file of
// this package as it is written.

/**
 * What a copy's name has after the note's name, in the language of whoever
 * makes it: `when` (`12-10 09.05`, with a number after it for a copy more
 * that minute) with a word and brackets around it.
 */
export type CopyMark = (when: string) => string;

/**
 * What a conflict copy has after the note's name. Known by its form, not by
 * the word after `Kushi`, as another device may name copies in another
 * language: `（Kushi 衝突 12-10 09.05）`, ` (Kushi conflict 12-10 09.05 2)`.
 */
export const COPY_MARK = /^ ?[（(]Kushi [^()（）]+ \d\d-\d\d \d\d\.\d\d(?: \d+)?[)）]$/u;
