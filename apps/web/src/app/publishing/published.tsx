import { useId, useState } from "react";
import type { PublishedAt } from "@kushi/core/editor/core/index.ts";
import { fromPromise } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { CopyIcon, OpenIcon, PublishIcon } from "../menu-icons.tsx";
import type { ActionItem } from "../shell/menu-button.tsx";
import { usePopover } from "../shell/use-popover.ts";
import { publishingMessages } from "./publishing.messages.ts";
import "../styles/publishing.css";

export const openArticle = (url: string): void =>
  void window.open(url, "_blank", "noopener,noreferrer");

/** Copies `url`; whether the browser let Kushi. Shown beside, it can be copied by hand too. */
export const copyAddress = async (url: string): Promise<boolean> =>
  (
    await fromPromise(
      () => navigator.clipboard.writeText(url),
      () => undefined,
    )
  )._tag === "Ok";

/** Where the article is, in words: its address, or its file where the note says no address. */
const placeText = ({ url, to }: PublishedAt): string =>
  url ?? t(publishingMessages.noAddress, { place: to });

/** 已發布 in the phone layout, on top of the note's menu: where the article is, and what can be done with it. */
export const publishedItems = (at: PublishedAt) => ({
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
          run: () => void copyAddress(at.url ?? ""),
        },
      ]) satisfies readonly ActionItem[],
});

/** 已發布 in the top bar of a note that is published: opens its address, to open or to copy. */
export const PublishedButton = (props: { readonly at: PublishedAt }) => {
  const { at } = props;
  const id = useId();
  const { open, setOpen, close, popoverRef } = usePopover();
  const [copied, setCopied] = useState(false);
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
        onToggle={(event) => {
          setOpen(event.newState === "open");
          setCopied(false);
        }}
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
                <button
                  type="button"
                  className="button"
                  onClick={() => void copyAddress(at.url ?? "").then(setCopied)}
                >
                  {t(copied ? publishingMessages.copied : publishingMessages.copyAddress)}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
};
