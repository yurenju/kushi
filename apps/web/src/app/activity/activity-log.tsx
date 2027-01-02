import { focusOnce, useHeadingFocus } from "../shell/page-focus.ts";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import type {
  ActivityEntry,
  ActivityQuery,
  ReadActivity,
  RequestError,
} from "@kushi/core/sync/protocol.ts";
import { useRemoteStatus } from "../vault/remote-status.ts";
import { useVault } from "../vault/vault-context.ts";
import { nameOf, withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import { historyAt } from "../panes/history-item.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { agoLabel } from "../shell/sync-state.ts";
import { useNow } from "../shell/use-now.ts";
import { movingMessages } from "../vault/moving.messages.ts";
import { type MadeMove, useUndoMove } from "../vault/moving.ts";
import { useMoves, useMovesUnderWay } from "../vault/moves.ts";
import { useTitlesNow } from "../vault/note-titles.ts";
import { renamingOffInMenu, useWhyRenamingOff } from "../vault/remote-status.ts";
import { daysOf, type SentencePart } from "./activity-view.ts";
import { changedNotes, type ChangedNote } from "./changed-notes.ts";
import { undoableMoves } from "./undoable-moves.ts";
import "../styles/activity.css";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { activityMessages } from "./activity.messages.ts";

/** What the screen has of the log: reading it, the entries read so far, or why it could not. */
type Loaded =
  | { readonly _tag: "Loading" }
  | {
      readonly _tag: "Loaded";
      readonly entries: readonly ActivityEntry[];
      readonly next?: string;
      readonly more: "idle" | "loading" | "failed";
    }
  | { readonly _tag: "Failed"; readonly offline: boolean };

const failedOf = (error: RequestError): Loaded => ({
  _tag: "Failed",
  offline: error._tag === "ServerUnreachable",
});

/** What the log shows: every entry, or only the problems (只看問題). */
type Filter = "all" | "problems";

/**
 * The activity log (活動紀錄) of a vault on a Kushi server, in the main
 * area (ActivityLog in docs/design-system.md): a heading, the switch
 * between 全部 and 只看問題, then the entries grouped by day, newest
 * first, each a time, a sentence whose paths open their files, details,
 * and the device or integration key that made it. A rename or a move that
 * can be undone (`undoableMoves`) has 復原, and a change of a note still
 * there (`changedNotes`) 修改紀錄.
 */
export const ActivityLog = (props: {
  readonly vaultName: string;
  /** Reads a page of the log from the server. */
  readonly read: ReadActivity;
  /** When this device last matched the server; undefined before it has since Kushi opened. */
  readonly lastSynced: Date | undefined;
  /** The time now, which tells 今天 and 昨天 and whether a deleted file is still in the trash. */
  readonly clock: Clock;
}) => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  // Counts up each time 再試一次 reads the log again: the entries start anew.
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  // How many problems the log holds, as the last page read said; unknown until then.
  const [problems, setProblems] = useState<number | undefined>(undefined);
  const { read } = props;
  const readFiltered = useCallback(
    (query: ActivityQuery = {}) =>
      read(filter === "problems" ? { ...query, problems: true } : query),
    [read, filter],
  );
  return (
    <div className="activity-log">
      <header className="activity-header">
        <h1 ref={heading}>{t(activityMessages.title)}</h1>
        <p>{t(activityMessages.intro, { vault: props.vaultName })}</p>
        {props.lastSynced !== undefined && <LastSynced at={props.lastSynced} clock={props.clock} />}
      </header>
      <div
        className="joined-buttons activity-filter"
        role="group"
        aria-label={t(activityMessages.filter)}
      >
        <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
          {t(activityMessages.all)}
        </button>
        <button
          type="button"
          aria-pressed={filter === "problems"}
          onClick={() => setFilter("problems")}
        >
          {problems === undefined
            ? t(activityMessages.problemsOnly)
            : t(activityMessages.problemsCounted, { count: problems })}
        </button>
      </div>
      <Entries
        key={`${filter} ${attempt}`}
        vaultName={props.vaultName}
        read={readFiltered}
        now={props.clock.now}
        empty={t(filter === "problems" ? activityMessages.noProblems : activityMessages.empty)}
        onRead={setProblems}
        onRetry={() => setAttempt((count) => count + 1)}
      />
    </div>
  );
};

/** 上次同步, which tells whether what another device did has come here. */
const LastSynced = (props: { readonly at: Date; readonly clock: Clock }) => (
  <p>
    {t(activityMessages.lastSynced, {
      ago: agoLabel(props.at, useNow(props.clock, props.at.getTime())),
    })}
  </p>
);

/** The log's entries, read when shown, and a page more each time asked; read again each time something was moved in Kushi. */
const Entries = (props: {
  readonly vaultName: string;
  readonly read: ReadActivity;
  readonly now: () => Date;
  /** What it says when there is nothing to show. */
  readonly empty: string;
  /** Told how many problems the log holds, each time a page is read. */
  readonly onRead: (problems: number) => void;
  /** Reads the log again from its first page. */
  readonly onRetry: () => void;
}) => {
  const { read, onRead } = props;
  const [loaded, setLoaded] = useState<Loaded>({ _tag: "Loading" });
  /** `loaded` as last set, for a reading that began before it was. */
  const latest = useRef<Loaded>(loaded);
  const show = useCallback((next: Loaded) => {
    latest.current = next;
    setLoaded(next);
  }, []);
  /** The readings of what is shown already, one at a time: each goes on from what the one before it showed. */
  const readings = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = <T,>(readNext: () => Promise<T>): Promise<T> => {
    const reading = readings.current.then(readNext);
    readings.current = reading;
    return reading;
  };
  const ids = useId();
  const { isMainNote } = useTitlesNow();
  const undoable = undoableMoves(loaded._tag === "Loaded" ? loaded.entries : [], isMainNote);
  const changed = useMemo(
    () => changedNotes(loaded._tag === "Loaded" ? loaded.entries : []),
    [loaded],
  );
  const undoMove = useUndoMove();
  /** The ID of the entry being undone. */
  const [undoing, setUndoing] = useState<string | undefined>(undefined);
  /** One is being undone, from here or from a notice, or something else is being moved. */
  const isBusy = useMovesUnderWay().length > 0 || undoing !== undefined;

  useEffect(() => {
    let current = true;
    void read().then((page) => {
      if (!current) return;
      if (page._tag === "Ok") onRead(page.value.problems);
      show(
        page._tag === "Ok" ? { _tag: "Loaded", ...page.value, more: "idle" } : failedOf(page.error),
      );
    });
    return () => {
      current = false;
    };
  }, [read, onRead, show]);

  /** Reads the entries shown again, and those newer; undefined when they could not be read. */
  const readAgain = () =>
    inTurn(async (): Promise<readonly ActivityEntry[] | undefined> => {
      if (latest.current._tag !== "Loaded") return undefined;
      const oldest = latest.current.entries.at(-1);
      const entries: ActivityEntry[] = [];
      let before: string | undefined;
      for (;;) {
        const page = await read(before === undefined ? {} : { before });
        if (page._tag === "Err") return undefined;
        entries.push(...page.value.entries);
        before = page.value.next;
        const last = page.value.entries.at(-1);
        const isAllRead =
          oldest === undefined ||
          last === undefined ||
          last.at < oldest.at ||
          entries.some(({ id }) => id === oldest.id);
        if (before !== undefined && !isAllRead) continue;
        onRead(page.value.problems);
        const next = before === undefined ? {} : { next: before };
        show({ _tag: "Loaded", entries, ...next, more: "idle" });
        return entries;
      }
    });

  const moves = useMoves();
  const onMovesChanged = useEffectEvent(() => {
    if (moves.underWay().length === 0) void readAgain();
  });
  useEffect(() => moves.subscribe(() => onMovesChanged()), [moves]);

  const undo = async (id: string, made: MadeMove, button: HTMLElement) => {
    const entry = button.closest("li");
    setUndoing(id);
    // Read again just before: another may have its path since the log was read.
    await undoMove(made, async () => {
      const entries = await readAgain();
      return entries && undoableMoves(entries, isMainNote).has(id);
    });
    await readings.current;
    const hadFocus = document.activeElement === button;
    flushSync(() => setUndoing(undefined));
    // Undone, the button is gone: the focus stays at its entry.
    if (hadFocus && !button.isConnected && entry !== null) focusOnce(entry);
  };

  const readMore = () => {
    if (latest.current._tag === "Loaded") show({ ...latest.current, more: "loading" });
    return inTurn(async () => {
      const shown = latest.current;
      if (shown._tag !== "Loaded" || shown.next === undefined) return;
      const page = await read({ before: shown.next });
      if (page._tag === "Err") {
        show({ ...shown, more: "failed" });
        return;
      }
      onRead(page.value.problems);
      const { next } = page.value;
      show({
        _tag: "Loaded",
        entries: [...shown.entries, ...page.value.entries],
        ...(next === undefined ? {} : { next }),
        more: "idle",
      });
    });
  };

  return (
    <>
      {loaded._tag === "Loading" && <p className="activity-note">{t(activityMessages.loading)}</p>}
      {loaded._tag === "Failed" && (
        <div className="activity-failed" role="alert">
          <p className="activity-note">
            {t(loaded.offline ? activityMessages.offline : activityMessages.failed)}
          </p>
          <button type="button" className="button" onClick={props.onRetry}>
            {t(commonMessages.tryAgain)}
          </button>
        </div>
      )}
      {loaded._tag === "Loaded" && loaded.entries.length === 0 && (
        <p className="activity-note">{props.empty}</p>
      )}
      {loaded._tag === "Loaded" &&
        daysOf(loaded.entries, props.now(), props.vaultName).map((day) => (
          <section key={day.day} className="activity-day" aria-label={day.label}>
            <h2>{day.label}</h2>
            <ol>
              {day.entries.map((entry) => (
                <li key={entry.id} className="activity-entry">
                  <span className="activity-time">{entry.time}</span>
                  {entry.problem ? (
                    <ProblemMark />
                  ) : (
                    <span className="activity-dot" aria-hidden="true" />
                  )}
                  <div className="activity-line">
                    <p id={`${ids}-${entry.id}`} className="activity-what">
                      {entry.sentence.map((part, index) => (
                        <SentencePiece key={index} part={part} />
                      ))}
                    </p>
                    {entry.detail !== undefined && (
                      <p className="activity-detail">
                        {typeof entry.detail === "string"
                          ? entry.detail
                          : entry.detail.map((part, index) => (
                              <SentencePiece key={index} part={part} />
                            ))}
                      </p>
                    )}
                    {entry.list !== undefined && (
                      <ul className="activity-list" aria-label={entry.list.label}>
                        {entry.list.items.map((item, index) => (
                          <li key={index}>
                            {item.map((part, at) => (
                              <SentencePiece key={at} part={part} />
                            ))}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="activity-foot">
                      <p className="activity-actor">{entry.actor}</p>
                      {entry.made !== undefined &&
                        (undoable.has(entry.id) || undoing === entry.id) && (
                          <UndoButton
                            made={entry.made}
                            isUndoing={isBusy}
                            describedBy={`${ids}-${entry.id}`}
                            onUndo={(made, button) => void undo(entry.id, made, button)}
                          />
                        )}
                      <HistoryLink changed={changed.get(entry.id)} />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ))}
      {loaded._tag === "Loaded" && loaded.next !== undefined && (
        <div className="activity-more">
          {loaded.more === "failed" && (
            <p className="activity-note">{t(activityMessages.olderFailed)}</p>
          )}
          <button
            type="button"
            className="button"
            disabled={loaded.more === "loading"}
            onClick={() => {
              void readMore();
            }}
          >
            {t(activityMessages.showOlder)}
          </button>
        </div>
      )}
      {loaded._tag === "Loaded" && loaded.next === undefined && loaded.entries.length > 0 && (
        <p className="activity-note">{t(activityMessages.noOlder)}</p>
      )}
    </>
  );
};

/** 復原 on a rename or a move: off while it cannot be renamed, which it says why beside it, and while one is being undone. */
const UndoButton = (props: {
  readonly made: MadeMove;
  readonly isUndoing: boolean;
  /** The id of what says what it undoes. */
  readonly describedBy: string;
  readonly onUndo: (made: MadeMove, button: HTMLElement) => void;
}) => {
  const reasonId = useId();
  const whyOff = useWhyRenamingOff()(props.made.to);
  const reason = props.isUndoing ? undefined : renamingOffInMenu(whyOff);
  const isOff = props.isUndoing || reason !== undefined;
  return (
    <div className="activity-undo">
      {reason !== undefined && <span id={reasonId}>{reason}</span>}
      <button
        type="button"
        className="button"
        // Still focusable, so the reason is read out with it.
        aria-disabled={isOff ? true : undefined}
        aria-describedby={
          reason === undefined ? props.describedBy : `${props.describedBy} ${reasonId}`
        }
        onClick={({ currentTarget }) => {
          if (!isOff) props.onUndo(props.made, currentTarget);
        }}
      >
        {t(movingMessages.undo)}
      </button>
    </div>
  );
};

/** 修改紀錄 on a change of a note: what was changed then. None where the server does not tell what that needs. */
const HistoryLink = (props: { readonly changed: ChangedNote | undefined }) => {
  const supported = useRemoteStatus(useVault())?.hasChangeHistory === true;
  if (props.changed === undefined || !supported) return null;
  const { path, saved } = props.changed;
  return (
    <PaneLink
      item={historyAt(path, { by: saved.by, saved: saved.at })}
      className="button activity-history"
      aria-label={t(activityMessages.historyOf, { name: withoutNoteExtension(nameOf(path)) })}
    >
      {t(activityMessages.history)}
    </PaneLink>
  );
};

/** A problem's mark in place of the dot: a warn triangle with a mark, named 問題. */
const ProblemMark = () => (
  <span role="img" aria-label={t(activityMessages.problem)} className="activity-problem">
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 2.25 14.25 13.5H1.75z" />
      <path d="M8 6.5v3M8 11.6v.05" />
    </svg>
  </span>
);

/** 垃圾桶, a link to its page where the server has what that needs. */
const TrashPart = (props: { readonly text: string }) =>
  useRemoteStatus(useVault())?.hasTrashPage === true ? (
    <PaneLink item={{ kind: "trash" }} className="activity-path">
      {props.text}
    </PaneLink>
  ) : (
    props.text
  );

/** A piece of a sentence: its text, or a link: a path to its file, 任務 to the task page, 垃圾桶 to its own. */
const SentencePiece = (props: { readonly part: SentencePart }) =>
  match(props.part, {
    Text: ({ text }): ReactNode => text,
    File: ({ path }): ReactNode => (
      <PaneLink item={{ kind: "file", path }} className="activity-path">
        {path}
      </PaneLink>
    ),
    Tasks: (): ReactNode => (
      <PaneLink item={{ kind: "tasks" }} className="activity-path">
        {t(activityMessages.tasks)}
      </PaneLink>
    ),
    Trash: ({ text }): ReactNode => <TrashPart text={text} />,
  });
