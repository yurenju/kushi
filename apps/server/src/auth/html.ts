// HTML the server writes itself.
import type { Join, Message, NodeValues, Translator } from "@kushi/core/lib/i18n/index.ts";

/** `text` safe inside HTML text and attribute values. */
export const escape = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** A piece of a message that is HTML already; plain text in one is escaped. */
export type Html = { readonly html: string };

const join: Join<Html> = (pieces) => ({
  html: pieces.map((piece) => (typeof piece === "string" ? escape(piece) : piece.html)).join(""),
});

/** `<name>…</name>` around part of a message. */
export const element =
  (name: string) =>
  ({ html }: Html): Html => ({ html: `<${name}>${html}</${name}>` });

/** What a message is to be given: nothing for one with no variables or elements. */
type Given<Variables extends string, Tags extends string> = [Variables | Tags] extends [never]
  ? []
  : [values: NodeValues<Variables, Tags, Html>];

/** Writes messages as HTML: what they are given is escaped, unless it is `Html`. */
export type HtmlWriter = <Variables extends string = never, Tags extends string = never>(
  message: Message<Variables, Tags>,
  ...values: Given<Variables, Tags>
) => string;

export const htmlWriter =
  (t: Translator): HtmlWriter =>
  (message, ...values) =>
    t.compose<Html, string, string>(join, message, values[0] ?? {}).html;
