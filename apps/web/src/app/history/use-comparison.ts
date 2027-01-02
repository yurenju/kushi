import { useEffect, useEffectEvent, useState } from "react";
import type { HistoryVersion } from "@kushi/core/sync/protocol.ts";
import type {
  ChangeHistory,
  Comparison,
} from "@kushi/core/workflows/change-history/change-history.ts";
import type { Compared } from "@kushi/core/workflows/change-history/writing-sessions.ts";

const keyOf = (version: HistoryVersion | undefined): string =>
  version === undefined ? "" : `${version.id} ${version.hash}`;

/** What changed between two versions; undefined until that is known, and while there is nothing to compare. */
export const useComparison = (
  history: ChangeHistory,
  compared: Compared | undefined,
  /** Another one has it asked for again, where it could not be read. */
  attempt?: unknown,
): Comparison | undefined => {
  const [known, setKnown] = useState<{ readonly of: string; readonly is: Comparison }>();
  const of = compared && `${keyOf(compared.from)} ${keyOf(compared.to)}`;
  /** Of the two named `of`; undefined when there are none. */
  const ask = useEffectEvent(() => compared && history.compare(compared));
  useEffect(() => {
    if (of === undefined) return undefined;
    let closed = false;
    void ask()?.then((is) => {
      if (!closed) setKnown({ of, is });
    });
    return () => {
      closed = true;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `history` and `attempt` are when to ask again
  }, [history, of, attempt]);
  return known?.of === of ? known?.is : undefined;
};
