const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const character = (code: number, whole: string): string =>
  code > 0 && code <= 0x10_ff_ff && !(code >= 0xd8_00 && code <= 0xdf_ff)
    ? String.fromCodePoint(code)
    : whole;

const decoded = (text: string): string =>
  text.replaceAll(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (whole, decimal, hex, name) =>
    typeof decimal === "string"
      ? character(Number(decimal), whole)
      : typeof hex === "string"
        ? character(Number.parseInt(hex, 16), whole)
        : (NAMED[String(name).toLowerCase()] ?? whole),
  );

/** What Google Calendar's own editor writes, and what invitations from elsewhere often hold. */
const ELEMENT =
  /<\/?(?:a|abbr|b|blockquote|body|br|center|code|div|em|font|h[1-6]|head|hr|html|html-blob|i|img|li|meta|ol|p|pre|s|script|small|span|strike|strong|style|sub|sup|table|tbody|td|th|thead|title|tr|tt|u|ul|wbr)\b[^<>]*>/gi;

/**
 * The description of an event as plain text, its lines kept. Google gives it
 * as HTML when it was written in its own editor, and as it is otherwise. The
 * result may still look like HTML (`&lt;b&gt;` is the text `<b>`): it is to
 * be shown as text, never put into a page as HTML.
 */
export const plainText = (description: string): string => {
  const text =
    description.search(ELEMENT) === -1
      ? // Google escapes plain text at times; an escaped character is never meant as it is.
        decoded(description)
      : decoded(
          description
            .replaceAll(/<(script|style|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
            .replaceAll(/(?<=[^\s>])<(?:div|h[1-6]|p|pre|table)\b[^<>]*>/gi, "\n")
            .replaceAll(/\s*<li\b[^<>]*>\s*/gi, "\n- ")
            .replaceAll(
              /<br\b[^<>]*>|<hr\b[^<>]*>|<\/(?:div|h[1-6]|ol|p|pre|table|tr|ul)\s*>/gi,
              "\n",
            )
            .replaceAll(ELEMENT, ""),
        );
  return text
    .replaceAll(/\r\n?/g, "\n")
    .replaceAll(/[^\S\n]+$/gm, "")
    .replaceAll(/\n{3,}/g, "\n\n")
    .trim();
};
