// How the change history (修改紀錄) puts the versions of a note (歷史版本)
// together: by writing session (一次寫作). The server keeps what it keeps;
// this is only how it is shown.
import { type Day, localDay } from "../../core/tasks/index.ts";
import { HISTORY_STEP_MS } from "../../sync/history.ts";
import type { HistoryVersion } from "../../sync/protocol.ts";

/** Saves of one device this far apart are two sessions. */
const SESSION_GAP_MS = 30 * 60 * 1000;

/** Versions one device or key saved with no long break between, newest first; at least one. */
export type WritingSession = {
  readonly versions: readonly HistoryVersion[];
  readonly newest: HistoryVersion;
  readonly oldest: HistoryVersion;
};

/** `versions` of a note, newest first, as the sessions they were written in, newest first. */
export const writingSessionsOf = (
  versions: readonly HistoryVersion[],
): readonly WritingSession[] => {
  const sessions: { versions: HistoryVersion[]; newest: HistoryVersion; oldest: HistoryVersion }[] =
    [];
  for (const version of versions) {
    const last = sessions.at(-1);
    if (
      last !== undefined &&
      last.oldest.actor?.id === version.actor?.id &&
      last.oldest.savedAt - version.savedAt < SESSION_GAP_MS
    ) {
      last.versions.push(version);
      last.oldest = version;
    } else sessions.push({ versions: [version], newest: version, oldest: version });
  }
  return sessions;
};

/** The sessions that ended on one day, where this device is. */
export type SessionDay = { readonly day: Day; readonly sessions: readonly WritingSession[] };

/** `versions`, newest first, as sessions, day by day. */
export const sessionDaysOf = (versions: readonly HistoryVersion[]): readonly SessionDay[] => {
  const days: { readonly day: Day; readonly sessions: WritingSession[] }[] = [];
  for (const session of writingSessionsOf(versions)) {
    const day = localDay(new Date(session.newest.savedAt));
    const last = days.at(-1);
    if (last?.day === day) last.sessions.push(session);
    else days.push({ day, sessions: [session] });
  }
  return days;
};

/** What the person chose to look at: the session a version is in, or that version `alone`. */
export type Choice = { readonly id: string; readonly alone: boolean };

/**
 * What `choice` stands for among `versions`: a session, or one version as if
 * it were one; the newest session without a choice. Undefined when the
 * version is not there.
 */
export const chosenBy = (
  versions: readonly HistoryVersion[],
  choice: Choice | undefined,
): WritingSession | undefined => {
  const sessions = writingSessionsOf(versions);
  if (choice === undefined) return sessions[0];
  const version = versions.find(({ id }) => id === choice.id);
  if (version === undefined) return undefined;
  return choice.alone
    ? { versions: [version], newest: version, oldest: version }
    : sessions.find((session) => session.versions.includes(version));
};

/** Two versions to compare; without `from`, everything in `to` is new. */
export type Compared = { readonly from: HistoryVersion | undefined; readonly to: HistoryVersion };

/** What `chosen`, out of `versions`, is compared with: the version before it, or from it the note as it is now. */
export const comparedOf = (
  versions: readonly HistoryVersion[],
  chosen: WritingSession,
  against: "before" | "now",
): Compared => {
  const { newest, oldest } = chosen;
  return against === "now"
    ? { from: newest, to: versions[0] ?? newest }
    : { from: versions[versions.findIndex(({ id }) => id === oldest.id) + 1], to: newest };
};

/** An entry of the activity log (活動紀錄), as its version is found by: whose, and when it was saved. */
export type Saved = { readonly by: string; readonly at: number };

/**
 * The version among `versions` that holds the save `saved`: the first of the
 * same device or key saved no earlier, as later saves are written over it
 * for ten minutes. Undefined when there is none that can.
 */
export const versionMadeBy = (
  versions: readonly HistoryVersion[],
  { by, at }: Saved,
): HistoryVersion | undefined =>
  versions.findLast(
    ({ actor, savedAt }) => actor?.id === by && savedAt >= at && savedAt - at < HISTORY_STEP_MS,
  );
