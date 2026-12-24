import { Link, linkOptions, useNavigate } from "@tanstack/react-router";
import type { MouseEvent, ReactNode } from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { type DailyNotePlace, dailyNotePlace, useDailyNotePlace } from "./daily-note-place.ts";
import { useVaultListing } from "./vault-listing.ts";

/** Where `day` opens: its daily note when that is known to be there, the day otherwise. */
const dayAt = (day: Day, place: DailyNotePlace) =>
  place._tag === "There"
    ? linkOptions({ to: "/n/$", params: { _splat: place.path } })
    : linkOptions({ to: "/day/$day", params: { day } });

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
  /** What of `DayNav` it is. */
  readonly "data-control"?: string;
  readonly onClick?: (event: MouseEvent) => void;
  readonly children: ReactNode;
}) => {
  const { day, ...rest } = props;
  const place = useDailyNotePlace(day);
  return <Link {...dayAt(day, place)} {...rest} />;
};

/** Opens a day as `DayLink` does, by where its note is as it runs. */
export const useOpenDay = (): ((day: Day) => void) => {
  const navigate = useNavigate();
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
    void navigate(dayAt(day, place));
  };
};
