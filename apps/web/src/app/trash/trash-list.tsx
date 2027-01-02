import { type RefObject, useId, useLayoutEffect, useRef, useState } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import type { TrashedFile } from "@kushi/core/sync/protocol.ts";
import { trashDaysOf, type TrashRow } from "@kushi/core/workflows/trash/trash-days.ts";
import type { TrashSession } from "@kushi/core/workflows/trash/trash-session.ts";
import { t } from "../../lib/i18n/index.ts";
import { dayHeading } from "../activity/activity-view.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { trashPageAt } from "../panes/trash-item.ts";
import { focusOnPage, useHeadingFocus } from "../shell/page-focus.ts";
import { shownName } from "../vault/moving.ts";
import { useTrashState } from "./trash-sessions.ts";
import { TrashTroubled } from "./trash-troubled.tsx";
import { rowText } from "./trash-text.ts";
import { trashMessages } from "./trash.messages.ts";
import { useRestore } from "./use-restore.ts";

/** Has the focus go on to the next row, or the heading, once the row it was in is restored and gone. */
const useFocusAfterRestore = (
  page: RefObject<HTMLElement | null>,
  files: readonly TrashedFile[],
): ((id: string) => void) => {
  const left = useRef<{ readonly id: string; readonly next: string | undefined }>(undefined);
  useLayoutEffect(() => {
    if (left.current === undefined || files.some(({ id }) => id === left.current?.id)) return;
    const { next } = left.current;
    left.current = undefined;
    const row = Array.from(
      page.current?.querySelectorAll<HTMLElement>("[data-trashed]") ?? [],
    ).find(({ dataset }) => dataset["trashed"] === next);
    focusOnPage(row?.querySelector<HTMLElement>("a") ?? page.current?.querySelector("h1"));
  }, [page, files]);
  return (id) => {
    const at = files.findIndex((file) => file.id === id);
    left.current = { id, next: (files[at + 1] ?? files[at - 1])?.id };
  };
};

const NO_FILES: readonly TrashedFile[] = [];

/**
 * The list of the trash (垃圾桶): the deleted files by the day they were
 * deleted, each opened to be looked at, restored (還原) at once, or selected
 * (選取) and restored with others.
 */
export const TrashList = (props: {
  readonly session: TrashSession;
  /** Whether the server is reached: nothing can be restored while it is not. */
  readonly online: boolean;
  readonly vaultName: string;
  readonly clock: Clock;
}) => {
  const { session, online, clock } = props;
  const ids = useId();
  const page = useRef<HTMLDivElement>(null);
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const state = useTrashState();
  const files = state?.files ?? NO_FILES;
  const restoring = state?.restoring;
  const restore = useRestore(session);
  const leaveRow = useFocusAfterRestore(page, files);
  /** The IDs of those selected; undefined while none can be. */
  const [chosen, setChosen] = useState<ReadonlySet<string> | undefined>(undefined);
  /** How many are being restored together, until all are and are here: their rows are gone before that. */
  const [batch, setBatch] = useState<number | undefined>(undefined);
  const isBusy = batch !== undefined;
  const isSelecting = chosen !== undefined && (files.length > 0 || isBusy);
  // One restored or gone meanwhile is selected no more.
  const selected = files.filter(({ id }) => chosen?.has(id) === true);
  const now = clock.now();
  const today = localDay(now);
  const why = online ? undefined : `${ids}-why`;

  const toggle = (id: string) =>
    setChosen((last) => {
      const next = new Set(last);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const restoreSelected = async () => {
    setBatch(selected.length);
    const { restored } = await restore(selected);
    setBatch(undefined);
    const done = new Set(restored.map(({ file }) => file.id));
    if (done.size === 0) return;
    // Those left stay selected, to be tried again.
    setChosen((last) => {
      const left = [...(last ?? [])].filter((id) => !done.has(id));
      return left.length === 0 ? undefined : new Set(left);
    });
  };

  // The bar goes with the last of them restored, and the focus with it.
  const wasSelecting = useRef(false);
  useLayoutEffect(() => {
    if (wasSelecting.current && !isSelecting) focusOnPage(page.current?.querySelector("h1"));
    wasSelecting.current = isSelecting;
  }, [isSelecting]);

  return (
    <div ref={page} className="trash-page">
      <header className="trash-header">
        <div className="trash-heading">
          <h1 ref={heading}>{t(trashMessages.title)}</h1>
          {files.length > 0 && (
            <button
              type="button"
              className="button"
              aria-disabled={isBusy}
              onClick={() => {
                if (!isBusy) setChosen(isSelecting ? undefined : new Set());
              }}
            >
              {t(isSelecting ? trashMessages.stopSelecting : trashMessages.select)}
            </button>
          )}
        </div>
        <p>{t(trashMessages.intro, { vault: props.vaultName })}</p>
      </header>
      {state?.files === undefined &&
        (state?.trouble === undefined ? (
          <p className="trash-note">{t(trashMessages.loading)}</p>
        ) : (
          <TrashTroubled
            text={t(state.trouble === "offline" ? trashMessages.offline : trashMessages.failed)}
            onRetry={session.refresh}
          />
        ))}
      {state?.files?.length === 0 && <p className="trash-note">{t(trashMessages.empty)}</p>}
      {files.length > 0 && !online && (
        <p id={why} className="trash-note" role="status">
          {t(trashMessages.cannotRestoreOffline)}
        </p>
      )}
      {trashDaysOf(files, now).map(({ day, rows }) => (
        <section key={day} className="trash-day" aria-labelledby={`${ids}-${day}`}>
          <h2 id={`${ids}-${day}`}>{dayHeading(day, today)}</h2>
          <ul role="list">
            {rows.map((row) => (
              <li key={row.file.id} className="trash-row" data-trashed={row.file.id}>
                {isSelecting ? (
                  <label className="trash-row-main">
                    <input
                      type="checkbox"
                      aria-labelledby={`${ids}-${row.file.id}-name`}
                      aria-describedby={`${ids}-${row.file.id}-about`}
                      checked={chosen.has(row.file.id)}
                      disabled={isBusy}
                      onChange={() => toggle(row.file.id)}
                    />
                    <RowText row={row} id={`${ids}-${row.file.id}`} />
                  </label>
                ) : (
                  <>
                    <PaneLink
                      item={trashPageAt(row.file.id)}
                      className="trash-row-main"
                      aria-labelledby={`${ids}-${row.file.id}-name`}
                      aria-describedby={`${ids}-${row.file.id}-about`}
                    >
                      <RowText row={row} id={`${ids}-${row.file.id}`} />
                    </PaneLink>
                    <button
                      type="button"
                      className="button"
                      aria-label={t(trashMessages.restoreNamed, { name: shownName(row.file.path) })}
                      aria-describedby={why ?? `${ids}-${row.file.id}-about`}
                      aria-disabled={!online || restoring?.has(row.file.id) === true}
                      onClick={() => {
                        if (!online || restoring?.has(row.file.id) === true) return;
                        leaveRow(row.file.id);
                        void restore([row.file]);
                      }}
                    >
                      {t(trashMessages.restore)}
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {isSelecting && (
        <div className="trash-selection" role="group" aria-label={t(trashMessages.selection)}>
          <span role="status">
            {t(trashMessages.selected, { count: batch ?? selected.length })}
          </span>
          <button
            type="button"
            className="button"
            aria-disabled={isBusy}
            onClick={() => {
              if (!isBusy) setChosen(new Set(files.map(({ id }) => id)));
            }}
          >
            {t(trashMessages.selectAll)}
          </button>
          <button
            type="button"
            className="button button-primary"
            aria-describedby={why}
            aria-disabled={!online || isBusy || selected.length === 0}
            onClick={() => {
              if (online && !isBusy && selected.length > 0) void restoreSelected();
            }}
          >
            {t(isBusy ? trashMessages.restoring : trashMessages.restore)}
          </button>
        </div>
      )}
    </div>
  );
};

/** A deleted file in the list: its name, a note's first words, then where and when it was deleted. */
const RowText = (props: { readonly row: TrashRow; readonly id: string }) => {
  const { file, daysLeft } = props.row;
  return (
    <span className="trash-row-text">
      <span id={`${props.id}-name`} className="trash-row-name">
        {shownName(file.path)}
      </span>
      <span id={`${props.id}-about`} className="trash-row-about">
        {file.opening !== undefined && (
          <span className="trash-row-opening" data-blank={file.opening === "" ? true : undefined}>
            {file.opening === "" ? t(trashMessages.blank) : file.opening}
          </span>
        )}
        <span className="trash-row-where">{rowText(file, daysLeft)}</span>
      </span>
    </span>
  );
};
