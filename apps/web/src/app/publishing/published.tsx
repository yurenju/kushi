import { useId } from "react";
import type { PublishedAt } from "@kushi/core/editor/core/index.ts";
import { fromPromise } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { useNotices } from "../notice/notices.ts";
import { CopyIcon, OpenIcon, PublishIcon } from "../menu-icons.tsx";
import type { ActionItem } from "../shell/menu-button.tsx";
import { usePopover } from "../shell/use-popover.ts";
import { publishingMessages } from "./publishing.messages.ts";
import "../styles/publishing.css";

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

/** 已發布 in the phone layout, on top of the note's menu: where the article is, and what can be done with it. */
export const publishedItems = (at: PublishedAt, copy: (url: string) => void) => ({
  title: t(publishingMessages.published),
  text: placeText(at),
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

/** 已發布 in the top bar of a note that is published: opens its address, to open or to copy. */
export const PublishedButton = (props: { readonly at: PublishedAt }) => {
  const { at } = props;
  const id = useId();
  const { open, setOpen, close, popoverRef } = usePopover();
  const copy = useCopyAddress();
  const label = t(publishingMessages.published);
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
            <p className="published-address">{placeText(at)}</p>
            {at.url !== undefined && (
              <div className="published-actions">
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
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
};
