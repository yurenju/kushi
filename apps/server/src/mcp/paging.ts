// Long lists in pages. An MCP client cuts off an answer that is too long, and
// the agent cannot tell, so a list says itself that there is more of it.
import type { CallToolResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import { failure } from "./grant.ts";

/** At most this many items on a page. Fixed: an agent that asked for more would be cut off again. */
const PAGE_SIZE = 200;

/** What a cursor starts with, so that one we did not give is told from a position. */
const CURSOR_PREFIX = "after:";

export const CURSOR = z
  .string()
  .optional()
  .describe("The `nextCursor` of the page before, as it is. Leave out for the first page.");

/** How paging works, for the description of a tool that pages. */
export const PAGING =
  `Gives up to ${PAGE_SIZE} at a time, and \`total\`, how many there are on all pages. ` +
  "With `nextCursor` in the answer the list is not complete: call again with the same " +
  "arguments and it as `cursor` for the next page.";

/** One page of a list, as part of a tool's answer. */
export type Page<T> = {
  readonly items: readonly T[];
  readonly rest: { readonly total: number; readonly nextCursor?: string };
};

/**
 * The page of `items` after `cursor`. A cursor holds the key of the last item
 * given, not a count, so items that come and go between two pages neither hide
 * nor repeat the others. `isKey(key)` says whether a cursor's key could be one
 * of this list's; when not, the cursor is refused. `isAfter(key, last)` says
 * whether the item with `key` comes after the one with `last`; `items` must be
 * in that order.
 */
export const pageOf = <T>(
  items: readonly T[],
  cursor: string | undefined,
  order: {
    readonly keyOf: (item: T) => string;
    readonly isKey: (key: string) => boolean;
    readonly isAfter: (key: string, last: string) => boolean;
  },
): { readonly page: Page<T> } | { readonly refusal: CallToolResult } => {
  let remaining = items;
  if (cursor !== undefined) {
    const last = cursor.slice(CURSOR_PREFIX.length);
    if (!cursor.startsWith(CURSOR_PREFIX) || !order.isKey(last)) {
      return {
        refusal: failure(
          { error: "invalid_request" },
          `"${cursor}" is not a cursor this tool gave. Pass \`nextCursor\` as it was, or leave \`cursor\` out to start over.`,
        ),
      };
    }
    remaining = items.filter((item) => order.isAfter(order.keyOf(item), last));
  }
  const page = remaining.slice(0, PAGE_SIZE);
  const end = page.at(-1);
  return {
    page: {
      items: page,
      rest: {
        total: items.length,
        ...(end !== undefined && remaining.length > page.length
          ? { nextCursor: CURSOR_PREFIX + order.keyOf(end) }
          : {}),
      },
    },
  };
};
