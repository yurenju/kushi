import { useId } from "react";
import type { OtherTitle, PublishedAt } from "@kushi/core/editor/core/index.ts";
import { fromPromise } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { sentences } from "../joining.ts";
import { useNotices } from "../notice/notices.ts";
import { CopyIcon, OpenIcon, PublishIcon } from "../menu-icons.tsx";
import type { CommandActions } from "../shell/commands.ts";
import type { ActionItem } from "../shell/menu-button.tsx";
import { usePopover } from "../shell/use-popover.ts";
import { publishingMessages } from "./publishing.messages.ts";
import "../styles/publishing.css";

/** A note that is published: where, and how the site stands against it. */
export type Published = PublishedAt & {
  /** Whether it was changed since it was last sent (有修改還沒更新); undefined while that is not known. */
  readonly changed: boolean | undefined;
  /** The note's heading, where the title sent is another. */
  readonly otherTitle: OtherTitle | undefined;
  /** The day it was published, as it reads; undefined while that is not known. */
  readonly on: string | undefined;
};

/** The one notice about publishing. */
export const NOTICE = "publishing";

export const openArticle = (url: string): void =>
  void window.open(url, "_blank", "noopener,noreferrer");

/** Copies an article's address, and says that it did, or shows it to be copied by hand. */
export const useCopyAddress = (): ((url: string) => void) => {
  const notices = useNotices();
  return (url) =>
    void fromPromise(
      () => navigator.clipboard.writeText(url),
      () => undefined,
    ).then((copied) =>
      notices.show({
        key: NOTICE,
        tone: "info",
        text:
          copied._tag === "Ok"
            ? t(publishingMessages.copied)
            : t(publishingMessages.notCopied, { url }),
      }),
    );
};

/** Where the article is, in words: its address, or its file where the note says no address. */
const placeText = ({ url, to }: PublishedAt): string =>
  url ?? t(publishingMessages.noAddress, { place: to });

const titleOf = ({ changed }: Published): string =>
  t(publishingMessages[changed === true ? "hasChanges" : "published"]);

/** When it was published, and how it stands; undefined where nothing of it is known. */
const standing = ({ changed, on, otherTitle }: Published): string | undefined => {
  const said = sentences(
    on === undefined ? undefined : t(publishingMessages.publishedOn, { date: on }),
    changed === undefined
      ? undefined
      : t(publishingMessages[changed ? "changedSince" : "notChanged"]),
    otherTitle && t(publishingMessages.otherTitle, otherTitle),
  );
  return said === "" ? undefined : said;
};

/** 已發布 in the phone layout, on top of the note's menu: where the article is, and what can be done with it. */
export const publishedItems = (at: Published, copy: (url: string) => void) => ({
  title: titleOf(at),
  lines: [standing(at), placeText(at)].filter((line) => line !== undefined),
  items: (at.url === undefined
    ? []
    : [
        {
          label: t(publishingMessages.openArticle),
          icon: OpenIcon,
          run: () => openArticle(at.url ?? ""),
        },
        {
          label: t(publishingMessages.copyAddress),
          icon: CopyIcon,
          run: () => copy(at.url ?? ""),
        },
      ]) satisfies readonly ActionItem[],
});

/**
 * 已發布, or 有修改還沒更新, in the top bar of a note that is published: opens
 * how it stands, and its address, to open or to copy; to update it, once it was changed; and to take it down (取消發布), off with why
 * while it cannot be.
 */
export const PublishedButton = (props: {
  readonly of: Published;
  readonly actions: CommandActions;
}) => {
  const { of: at } = props;
  const { updateArticle: update, unpublishArticle: unpublish } = props.actions;
  const id = useId();
  const { open, setOpen, close, popoverRef } = usePopover();
  const copy = useCopyAddress();
  const label = titleOf(at);
  const said = standing(at);
  return (
    <>
      <button
        type="button"
        className="top-bar-button published-button"
        aria-expanded={open}
        commandfor={id}
        command="toggle-popover"
      >
        <PublishIcon />
        {label}
      </button>
      <div
        id={id}
        ref={popoverRef}
        className="sync-details published-details"
        popover="auto"
        role="dialog"
        aria-label={label}
        onToggle={(event) => setOpen(event.newState === "open")}
      >
        {open && (
          <>
            {said !== undefined && <p>{said}</p>}
            <p className="published-address">{placeText(at)}</p>
            <div className="published-actions">
              {at.changed === true && typeof update === "function" && (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => {
                    close();
                    update();
                  }}
                >
                  {t(publishingMessages.updateArticle)}
                </button>
              )}
              {at.url !== undefined && (
                <>
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      close();
                      openArticle(at.url ?? "");
                    }}
                  >
                    {t(publishingMessages.openArticle)}
                  </button>
                  <button type="button" className="button" onClick={() => copy(at.url ?? "")}>
                    {t(publishingMessages.copyAddress)}
                  </button>
                </>
              )}
            </div>
            {unpublish !== undefined && (
              <div className="published-unpublish">
                <button
                  type="button"
                  className="button"
                  disabled={typeof unpublish !== "function"}
                  aria-describedby={typeof unpublish === "function" ? undefined : `${id}-off`}
                  onClick={() => {
                    close();
                    if (typeof unpublish === "function") unpublish();
                  }}
                >
                  {t(publishingMessages.unpublish)}
                </button>
                {typeof unpublish !== "function" && <p id={`${id}-off`}>{unpublish.off}</p>}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
};
