import { Navigate, useRouteContext } from "@tanstack/react-router";
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { PaneItem } from "@kushi/core/core/panes/index.ts";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import {
  nameOf,
  type NotePath,
  parseNotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import type { HistoryVersion } from "@kushi/core/sync/protocol.ts";
import type { ServerHistory } from "@kushi/core/sync/server-history.ts";
import {
  type ChangeHistory,
  createChangeHistory,
  type HistoryTrouble,
} from "@kushi/core/workflows/change-history/change-history.ts";
import {
  chosenBy,
  comparedOf,
  versionMadeBy,
  type WritingSession,
} from "@kushi/core/workflows/change-history/writing-sessions.ts";
import { onReadAgain } from "@kushi/core/workflows/read-again.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { t } from "../../lib/i18n/index.ts";
import {
  hasHistory,
  historyAt,
  type HistorySearch,
  historySearchOf,
} from "../panes/history-item.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { scrollerOf } from "../panes/pane-scroll.ts";
import { useOpening, usePaneItem } from "../panes/panes.tsx";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { TrashTroubled } from "../trash/trash-troubled.tsx";
import { useComingBack } from "../vault/coming-back.ts";
import { useTitleOf } from "../vault/note-titles.ts";
import { useRemoteStatus } from "../vault/remote-status.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { DifferenceView } from "./difference-view.tsx";
import { authorOf, changeText, momentOf, momentOfVersion } from "./history-text.ts";
import { historyMessages } from "./history.messages.ts";
import { RestoreDialog } from "./restore-dialog.tsx";
import { SessionList } from "./session-list.tsx";
import { useComparison } from "./use-comparison.ts";
import { useRestoreVersion } from "./use-restore-version.ts";
import "../styles/history.css";

/**
 * Reads the versions as the page opens, and again when there may be more:
 * once the person comes back or the server is reached again, and as the
 * note is written in beside. What was typed here is saved first.
 */
const useFollowing = (history: ChangeHistory, path: NotePath): (() => Promise<void>) => {
  const vault = useVault();
  const comingBack = useComingBack();
  const listing = useVaultListing();
  const { autosaves } = useSaving();
  useEffect(() => {
    void autosaves.flush().then(history.refresh);
    const stopReading = onReadAgain(vault, comingBack, history.refresh);
    let written = listing.writtenSince().get(path);
    const stopWatching = listing.subscribeNoteListFiles(() => {
      const last = written;
      written = listing.writtenSince().get(path);
      if (written !== undefined && written !== last) void history.refresh();
    });
    return () => {
      stopReading();
      stopWatching();
    };
  }, [vault, comingBack, listing, autosaves, history, path]);
  return () => autosaves.flush().then(history.refresh);
};

/** In place of what could not be read: why, and 再試一次 where that may help. */
const Troubled = (props: {
  readonly trouble: HistoryTrouble;
  readonly failed?: typeof historyMessages.versionFailed;
  readonly onRetry: () => void | Promise<void>;
}) => {
  const { trouble, failed = historyMessages.failed } = props;
  if (trouble === "gone") {
    return (
      <p className="history-note" role="status">
        {t(historyMessages.gone)}
      </p>
    );
  }
  return (
    <TrashTroubled
      text={t(trouble === "failed" ? failed : historyMessages.offline)}
      onRetry={props.onRetry}
    />
  );
};

/** 修改紀錄 over the list, a page of its own in the phone layout. */
const ListHeading = (props: { readonly path: NotePath }) => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const title = useTitleOf(props.path);
  return (
    <header className="history-header">
      <h1 ref={heading}>{t(historyMessages.title)}</h1>
      <p>{title ?? withoutNoteExtension(nameOf(props.path))}</p>
    </header>
  );
};

/** 還原成這一版, which asks first: the whole note as `version` was. Once done the note is open in its place. */
const useRestoring = (
  server: ServerHistory,
  history: ChangeHistory,
  path: NotePath,
  version: HistoryVersion,
  newest: HistoryVersion | undefined,
) => {
  const opening = useOpening();
  const { begin, restore } = useRestoreVersion(server, history, path);
  /** What is asked about, and what it would replace: what comes while it asks is not replaced. */
  const [asks, setAsks] = useState<
    { readonly version: HistoryVersion; readonly replaced: HistoryVersion } | undefined
  >(undefined);
  const [isBusy, setIsBusy] = useState(false);
  /** The version on the page; undefined once the page is gone. */
  const shown = useRef<string>(undefined);
  useEffect(() => {
    shown.current = version.id;
    return () => {
      shown.current = undefined;
    };
  }, [version.id]);
  const ask = async () => {
    if (newest === undefined) return;
    setIsBusy(true);
    const replaced = await begin(newest);
    if (shown.current === undefined) return;
    setIsBusy(false);
    // Another may be looked at by now.
    if (replaced !== undefined && shown.current === version.id) setAsks({ version, replaced });
  };
  const run = async () => {
    if (asks === undefined) return;
    setIsBusy(true);
    const isRestored = await restore(asks.version, asks.replaced);
    if (shown.current === undefined) return;
    setIsBusy(false);
    if (isRestored && shown.current === asks.version.id) opening.turnInto({ kind: "file", path });
  };
  return { isBusy, asked: asks?.version, ask, closed: () => setAsks(undefined), run };
};

/** What one writing session, or one version, changed. */
const Change = (props: {
  readonly path: NotePath;
  readonly server: ServerHistory;
  readonly history: ChangeHistory;
  readonly versions: readonly HistoryVersion[];
  readonly chosen: WritingSession;
  readonly against: "before" | "now";
  readonly onCompare: (against: "before" | "now") => void;
  readonly online: boolean;
}) => {
  const { path, server, history, versions, chosen, online } = props;
  const why = useId();
  const restoring = useRestoring(server, history, path, chosen.newest, versions[0]);
  const { clock } = useRouteContext({ from: "__root__" });
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const [attempt, setAttempt] = useState(0);
  const { asked } = restoring;
  const isNewest = chosen.newest.id === versions[0]?.id;
  // The newest is how the note is now.
  const against = isNewest ? "before" : props.against;
  const compared = comparedOf(versions, chosen, against);
  const comparison = useComparison(history, compared, `${attempt} ${online}`);
  const change = comparison?._tag === "Compared" ? changeText(comparison.difference) : undefined;
  const choice = (to: "before" | "now", text: string) => (
    <button type="button" aria-pressed={against === to} onClick={() => props.onCompare(to)}>
      {text}
    </button>
  );
  return (
    <article className="history-change">
      <header className="history-header">
        <div className="history-moment">
          <h1 ref={heading}>{momentOf(chosen, localDay(clock.now()))}</h1>
          {!isNewest && (
            <button
              type="button"
              className="button"
              aria-describedby={online ? undefined : why}
              aria-disabled={!online || restoring.isBusy}
              onClick={() => {
                if (online && !restoring.isBusy) void restoring.ask();
              }}
            >
              {t(restoring.isBusy ? historyMessages.restoring : historyMessages.restore)}
            </button>
          )}
        </div>
        <p role="status">
          {change === undefined
            ? authorOf(chosen)
            : t(against === "now" ? historyMessages.summarySince : historyMessages.summary, {
                who: authorOf(chosen),
                change,
              })}
        </p>
        {!isNewest && !online && <p id={why}>{t(historyMessages.cannotRestoreOffline)}</p>}
      </header>
      {asked !== undefined && (
        <RestoreDialog
          moment={momentOfVersion(asked, localDay(clock.now()))}
          onRestore={() => void restoring.run()}
          onClose={restoring.closed}
        />
      )}
      {!isNewest && (
        <div className="joined-buttons" role="group" aria-label={t(historyMessages.compare)}>
          {choice("before", t(historyMessages.withBefore))}
          {choice("now", t(historyMessages.withNow))}
        </div>
      )}
      {comparison === undefined ? (
        <p className="history-note history-loading">{t(historyMessages.loading)}</p>
      ) : comparison._tag === "Compared" ? (
        <DifferenceView
          key={`${compared.from?.hash} ${compared.to.hash} ${chosen.newest.id} ${against}`}
          difference={comparison.difference}
        />
      ) : (
        <Troubled
          trouble={comparison._tag === "NotRead" ? comparison.trouble : "failed"}
          failed={historyMessages.versionFailed}
          onRetry={() => setAttempt((last) => last + 1)}
        />
      )}
    </article>
  );
};

/** Resolves once the page could show what it has, and take a click or a key. */
const pageTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The change history of the note at `path`: the list beside what is looked at, or in the phone layout one or the other. */
const NoteHistory = (props: {
  readonly path: NotePath;
  readonly search: HistorySearch;
  readonly server: ServerHistory;
}) => {
  const { path, search } = props;
  const [history] = useState(() => createChangeHistory(props.server, path, pageTurn));
  const retry = useFollowing(history, path);
  const { versions, trouble } = useSyncExternalStore(history.subscribe, history.state);
  const { clock } = useRouteContext({ from: "__root__" });
  const online = useRemoteStatus(useVault())?.online !== false;
  const phone = usePhoneLayout();
  const opening = useOpening();
  const page = useRef<HTMLDivElement>(null);
  const { alone = false, against, by, saved } = search;
  const isSaved = search.version === undefined && by !== undefined && saved !== undefined;
  const version =
    isSaved && versions !== undefined
      ? versionMadeBy(versions, { by, at: saved })?.id
      : search.version;
  /** What was saved is in none of the versions: which it was is not guessed. */
  const isLost = isSaved && versions !== undefined && version === undefined;
  const onList = phone && version === undefined && (isLost || !isSaved);

  let content: ReactNode;
  if (versions === undefined) {
    content = (
      <div className="history-change">
        {onList && <ListHeading path={path} />}
        {trouble === undefined ? (
          <p className="history-note history-loading">{t(historyMessages.loading)}</p>
        ) : (
          <Troubled trouble={trouble} onRetry={retry} />
        )}
      </div>
    );
  } else {
    const chosen = isLost
      ? undefined
      : chosenBy(versions, version === undefined ? undefined : { id: version, alone });
    /** Looks at something else: on a page of its own in the phone layout, or else in place of the last. */
    const show = (next: HistorySearch, apart: boolean) => {
      const item = historyAt(path, next);
      if (apart) {
        opening.open(item);
        return;
      }
      opening.turnInto(item);
      // From its start: how far the last was scrolled says nothing of this one.
      const pane = page.current?.closest<HTMLElement>(".pane");
      if (pane) (scrollerOf(pane) ?? window).scrollTo({ top: 0, behavior: "instant" });
    };
    const list = (
      <SessionList
        history={history}
        versions={versions}
        chosen={phone ? undefined : chosen}
        online={online}
        today={localDay(clock.now())}
        onChoose={({ newest }, isAlone) =>
          show({ version: newest.id, ...(isAlone ? { alone: true } : {}) }, phone)
        }
      />
    );
    content = (
      <>
        {onList && <ListHeading path={path} />}
        {onList && isLost && (
          <p className="history-note history-lost" role="status">
            {t(historyMessages.notSaved)}
          </p>
        )}
        {(onList || !phone) && list}
        {!onList &&
          (chosen === undefined ? (
            <div className="history-change">
              <p className="history-note" role="status">
                {t(isLost ? historyMessages.notSaved : historyMessages.versionGone)}
              </p>
              {phone && (
                <p>
                  <PaneLink item={historyAt(path)} className="activity-path">
                    {t(historyMessages.allChanges)}
                  </PaneLink>
                </p>
              )}
            </div>
          ) : (
            <Change
              path={path}
              server={props.server}
              history={history}
              versions={versions}
              chosen={chosen}
              against={against ?? "before"}
              online={online}
              onCompare={(to) =>
                opening.turnInto(
                  historyAt(path, {
                    version: chosen.newest.id,
                    ...(alone ? { alone } : {}),
                    ...(to === "now" ? { against: to } : {}),
                  }),
                )
              }
            />
          ))}
      </>
    );
  }
  return (
    <div ref={page} className="history-page" data-list={onList || undefined}>
      {content}
    </div>
  );
};

const noteIn = (item: PaneItem): NotePath | undefined => {
  const path = item.kind === "history" ? parseNotePath(item.path) : undefined;
  return path?._tag === "Ok" && hasHistory(path.value) ? path.value : undefined;
};

/**
 * The change history (修改紀錄) of a note, in a pane: what each time of
 * writing changed in it. A vault on this computer alone has none, nor does a
 * server from before versions said who made them: the address goes back to `/`.
 */
export const HistoryPage = () => {
  const vault = useVault();
  const item = usePaneItem();
  const server = remoteOf(vault)?.history;
  const supported = useRemoteStatus(vault)?.hasChangeHistory;
  const path = noteIn(item);
  if (server === undefined || supported === false) return <Navigate to="/" replace />;
  if (path === undefined) {
    return (
      <div className="history-page">
        <div className="history-change">
          <p className="history-note">{t(historyMessages.gone)}</p>
        </div>
      </div>
    );
  }
  return (
    <NoteHistory
      key={path}
      path={path}
      search={historySearchOf(item.params ?? {})}
      server={server}
    />
  );
};
