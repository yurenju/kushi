import { Link, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { useToday } from "../tasks/use-today.ts";
import { dailyNotePlace, useDailyNotePlace } from "../vault/daily-note-place.ts";
import { useVaultListing } from "../vault/vault-listing.ts";

/**
 * A link to today: to its daily note when that is known to be there, so
 * that it is the current item while the note is open and pressing it there
 * changes nothing; to the day otherwise.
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
  return place._tag === "There" ? (
    <Link to="/n/$" params={{ _splat: place.path }} {...rest} />
  ) : (
    <Link to="/day/$day" params={{ day }} {...rest} />
  );
};

/** What the command 今天 does: opens the day it is as it runs, as `TodayLink` does. */
export const useOpenToday = (clock: Clock): (() => void) => {
  const navigate = useNavigate();
  const listing = useVaultListing();
  const settings = useVaultSettings();
  return () => {
    const day = localDay(clock.now());
    const place = dailyNotePlace(day, settings.getSnapshot(), listing.files(), listing.folders());
    void (place._tag === "There"
      ? navigate({ to: "/n/$", params: { _splat: place.path } })
      : navigate({ to: "/day/$day", params: { day } }));
  };
};
