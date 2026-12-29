import type { MouseEvent, ReactNode } from "react";
import type { PaneItem } from "@kushi/core/core/panes/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { useOpening } from "../panes/panes.tsx";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { type DailyNotePlace, dailyNotePlace, useDailyNotePlace } from "./daily-note-place.ts";
import { useVaultListing } from "./vault-listing.ts";

/** Where `day` opens: its daily note when that is known to be there, the day otherwise. */
const dayAt = (day: Day, place: DailyNotePlace): PaneItem =>
  place._tag === "There" ? { kind: "file", path: place.path } : { kind: "day", day };

/**
 * A link to `day`: on its daily note's own address when there is one, so
 * that it is the current item while the note is open and pressing it there
 * changes nothing.
 */
export const DayLink = (props: {
  readonly day: Day;
  readonly className: string;
  readonly title?: string;
  readonly "aria-label"?: string;
  /** `page` where the page is the day's, though not at its address; `date` for today among other days. */
  readonly "aria-current"?: "page" | "date";
  /** What of `DayNav` it is. */
  readonly "data-control"?: string;
  readonly onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  readonly children: ReactNode;
}) => {
  const { day, ...rest } = props;
  const place = useDailyNotePlace(day);
  return <PaneLink item={dayAt(day, place)} {...rest} />;
};

/** Opens a day as `DayLink` does, by where its note is as it runs. */
export const useOpenDay = (): ((day: Day) => void) => {
  const opening = useOpening();
  const listing = useVaultListing();
  const settings = useVaultSettings();
  return (day) => {
    const place = dailyNotePlace(
      day,
      settings.getSnapshot(),
      listing.files(),
      listing.folders(),
      listing.provisional(),
    );
    opening.open(dayAt(day, place));
  };
};
