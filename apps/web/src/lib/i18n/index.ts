import { createElement, Fragment, type ReactNode } from "react";
import {
  createTranslator,
  type Loaded,
  type Message,
  type NodeValues,
} from "@kushi/core/lib/i18n/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";

let loaded: Loaded | undefined;

/**
 * Has the interface be in `next`'s language (介面語言), for as long as the
 * page is open: it is set once, before anything is drawn, and a change of
 * language loads the page again (app/language/).
 */
export const setInterface = (next: Loaded): void => {
  loaded = next;
  document.documentElement.lang = next.language;
};

/**
 * Writes the interface's texts, numbers and dates in its language, from
 * anywhere in the app: `t(settingsMessages.title)`, `t.number(3)`. It cannot
 * run as a module loads, before the language is known: a constant keeps the
 * message itself, and `t` writes it where it is shown.
 */
export const t = createTranslator(
  () =>
    loaded ??
    panic(
      "t() ran before the interface's language was set, most likely as a module loaded. " +
        "Keep the message in the constant, and call t() where it is shown.",
    ),
);

/**
 * A message with elements in it, whole: a variable may be an element, and
 * `<link>…</link>` in the text is what `link` makes of what is in it.
 * `rich(messages.help, { link: (text) => <a href="/help">{text}</a> })`
 */
export const rich = <Variables extends string = never, Tags extends string = never>(
  message: Message<Variables, Tags>,
  values: NodeValues<Variables, Tags, ReactNode>,
): ReactNode =>
  t.compose<ReactNode, Variables, Tags>(
    // As children one by one, not a list, which would need keys.
    (pieces) => createElement(Fragment, null, ...pieces),
    message,
    values,
  );
