import { Link, linkOptions, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { type Day, localDay } from "@kushi/core/core/tasks/index.ts";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { useToday } from "../tasks/use-today.ts";
import {
  type DailyNotePlace,
  dailyNotePlace,
  useDailyNotePlace,
} from "../vault/daily-note-place.ts";
import { useVaultListing } from "../vault/vault-listing.ts";

/** Where today opens: its daily note when that is known to be there, the day otherwise. */
const todayAt = (day: Day, place: DailyNotePlace) =>
  place._tag === "There"
    ? linkOptions({ to: "/n/$", params: { _splat: place.path } })
    : linkOptions({ to: "/day/$day", params: { day } });

/**
 * A link to today: on its daily note's own address when there is one, so
 * that it is the current item while the note is open and pressing it there
 * changes nothing.
 */
export const TodayLink = (props: {
  readonly clock: Clock;
  readonly className: string;
  readonly "aria-label"?: string;
  readonly children: ReactNode;
}) => {
  const { clock, ...rest } = props;
  const day = useToday(clock);
  const place = useDailyNotePlace(day);
  return <Link {...todayAt(day, place)} {...rest} />;
};

/** What the command 今天 does: opens the day it is as it runs, as `TodayLink` does. */
export const useOpenToday = (clock: Clock): (() => void) => {
  const navigate = useNavigate();
  const listing = useVaultListing();
  const settings = useVaultSettings();
  return () => {
    const day = localDay(clock.now());
    const place = dailyNotePlace(
      day,
      settings.getSnapshot(),
      listing.files(),
      listing.folders(),
      listing.provisional(),
    );
    void navigate(todayAt(day, place));
  };
};
