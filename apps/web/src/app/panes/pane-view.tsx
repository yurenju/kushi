import { type ReactNode, Suspense, useCallback, useRef } from "react";
import {
  isCanvas,
  isNote,
  nameOf as fileNameOf,
  type NotePath,
} from "@kushi/core/core/vault/index.ts";
import { type NodeId, type Pane, type PaneItem, shownIn } from "@kushi/core/core/panes/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { AddButton } from "../canvas/add-button.tsx";
import { FindCardButton } from "../canvas/find-card.tsx";
import { CloseIcon, MoreIcon } from "../icons.tsx";
import {
  type CommandActions,
  CommandActionsContext,
  OfferCommandsContext,
  runnable,
} from "../shell/commands.ts";
import { type Published, PublishedButton } from "../publishing/published.tsx";
import { ItemsMenuButton, MenuButton } from "../shell/menu-button.tsx";
import { withShortcut } from "../shell/with-shortcut.ts";
import { NoteMenu } from "../shell/note-menu.tsx";
import { useTopBarLetsGo } from "../shell/page-focus.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { OfferTextContext, type PageText, ReadingContext } from "../shell/reading.ts";
import { DayViews } from "../vault/day-views.tsx";
import { WordCount } from "../vault/word-count.tsx";
import { PaneContent } from "./pane-content.tsx";
import { usePaneNames } from "./pane-name.ts";
import { PaneScrollProvider, useScrollKeys, useScrollOf } from "./pane-scroll.ts";
import { panesMessages } from "./panes.messages.ts";
import { fileOf, PaneProvider } from "./panes.tsx";

/** 另外 n 格: the panes there is no room for, one of which it brings back. */
export const HiddenPanes = (props: {
  /** Hidden now, from the left. */
  readonly panes: readonly { readonly id: NodeId; readonly item: PaneItem }[];
  readonly onShow: (id: NodeId) => void;
}) => {
  const nameOf = usePaneNames();
  const label = t(panesMessages.hidden, { count: props.panes.length });
  return (
    <ItemsMenuButton
      className="top-bar-button hidden-panes"
      menuClassName="hidden-panes-menu"
      sheetLabel={label}
      groups={[
        props.panes.map(({ id, item }) => ({
          label: nameOf(item),
          run: () => props.onShow(id),
        })),
      ]}
    >
      {label}
    </ItemsMenuButton>
  );
};

/** ⋯ of a page that is no file: 向右分割; none where that is not there. */
const PageMenu = (props: { readonly actions: CommandActions }) =>
  props.actions.splitRight !== undefined && (
    <MenuButton
      commands={[["splitRight"]]}
      actions={props.actions}
      className="top-bar-button"
      label={t(panesMessages.pageMenu)}
      sheetLabel={t(panesMessages.pageMenu)}
    >
      <MoreIcon />
    </MenuButton>
  );

/** ⋯ of a canvas (白板): what a note's has, but for 列印…. */
const CanvasMenu = (props: { readonly canvas: NotePath; readonly actions: CommandActions }) => (
  <MenuButton
    commands={[["splitRight"], ["renameNote", "moveNote"], ["deleteNote"]]}
    actions={props.actions}
    className="top-bar-button"
    label={t(panesMessages.canvasMenu)}
    sheetLabel={t(panesMessages.canvasMenu)}
    sheetTitle={fileNameOf(props.canvas)}
  >
    <MoreIcon />
  </MenuButton>
);

/**
 * A pane (窗格, AppShell in docs/design-system.md): its top bar, and under it
 * the page of what it shows, which scrolls with it alone. What is in it asks
 * `usePaneItem` and `usePaneScroll`, so that there can be several.
 */
export const PaneView = (props: {
  readonly pane: Pane;
  /** Whether it is the pane in use (正在用的窗格). */
  readonly used: boolean;
  /** Whether what it shows is to wait for the pane in use, as Kushi starts. */
  readonly waits: boolean;
  /** Whether there is room for it. */
  readonly shown: boolean;
  /** Which pane it is from the left, and of how many. */
  readonly number: number;
  readonly total: number;
  /** ☰ is over the start of its top bar, once the sidebar is closed. */
  readonly first: boolean;
  /** Where the note it shows is published (發布), and whether the site has it as it is; undefined when it is not. */
  readonly published?: Published | undefined;
  /** What the commands do for what this pane shows. */
  readonly actions: CommandActions;
  /** Takes the commands the page in it offers of its own: 找卡片 on a canvas (白板). */
  readonly onOffer: (pane: NodeId, actions: CommandActions) => void;
  /** Takes the text of the page in it, for the shell to begin and end writing in it. */
  readonly onOfferText: (pane: NodeId, text: PageText | undefined) => void;
  /** Whether that is read now (閱讀), not written in. */
  readonly reading: boolean;
  /** What is around the text, and in its margin, is out of the way of reading it. */
  readonly away: boolean;
  /** Typing goes on, or that is so: the top bar fades out. */
  readonly immersed: boolean;
  /** Brings the top bar back, for the focus moving into it. */
  readonly onReveal: () => void;
  /** Where what it shows is, at the start of its top bar. */
  readonly where: ReactNode;
  /** What is of no pane, in the one top bar that has it: the sync status, the panes hidden. */
  readonly apart: ReactNode;
  /** The folder page (目錄頁), for a pane that shows a folder in the phone layout. */
  readonly folderPage: ReactNode;
  /** ✕; left out for the only pane. */
  readonly onClose?: (() => void) | undefined;
}) => {
  const { pane, used, shown, total, actions, onOffer, onOfferText } = props;
  const element = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement>(null);
  const topBar = useRef<HTMLElement>(null);
  const scroll = useScrollOf(element, page, topBar, shown);
  useScrollKeys(element, used);
  useTopBarLetsGo(topBar);
  const phone = usePhoneLayout();
  const item = shownIn(pane);
  const nameOf = usePaneNames();
  const name = nameOf(item);
  const file = fileOf(item);
  const findCard = runnable(actions, "findCard");
  const offer = useCallback(
    (offered: CommandActions) => onOffer(pane.id, offered),
    [onOffer, pane.id],
  );
  const offerText = useCallback(
    (text: PageText | undefined) => onOfferText(pane.id, text),
    [onOfferText, pane.id],
  );
  // A page has one main landmark and one banner, those of the pane in use; the others are in their region.
  const landmark = (role: "banner" | "main") => ({ role: used ? role : "presentation" });
  return (
    <PaneProvider value={pane}>
      <PaneScrollProvider value={scroll}>
        <div
          ref={element}
          className="pane"
          role="region"
          aria-label={
            total === 1 ? name : t(panesMessages.region, { number: props.number, total, name })
          }
          data-used={used}
          data-first={props.first}
          data-away={props.away || undefined}
        >
          <header
            ref={topBar}
            {...landmark("banner")}
            className="top-bar"
            data-immersed={props.immersed}
            data-scrolled={scroll.scrolled}
            onFocus={props.onReveal}
          >
            {props.where}
            {!phone && <DayViews />}
            <PaneProvider value={undefined}>{props.apart}</PaneProvider>
            {/* A phone has all of it at the bottom (`PhoneBar`). */}
            {!phone && (
              <>
                <AddButton actions={actions} />
                {findCard !== undefined && <FindCardButton onFind={findCard} />}
                {props.published !== undefined && (
                  <PublishedButton of={props.published} actions={actions} />
                )}
                {file !== undefined && isNote(file) && <NoteMenu note={file} actions={actions} />}
                {file !== undefined && isCanvas(file) && (
                  <CanvasMenu canvas={file} actions={actions} />
                )}
                {(item.kind === "day" ||
                  item.kind === "week" ||
                  item.kind === "month" ||
                  item.kind === "tasks" ||
                  item.kind === "settings" ||
                  item.kind === "activity") && <PageMenu actions={actions} />}
              </>
            )}
            {props.onClose !== undefined && (
              <button
                type="button"
                className="top-bar-button"
                data-apart=""
                aria-label={t(panesMessages.close)}
                title={withShortcut(t(panesMessages.close), "closePane")}
                onClick={props.onClose}
              >
                <CloseIcon />
              </button>
            )}
          </header>
          <main ref={page} {...landmark("main")} className="app-main">
            {phone && <DayViews />}
            <CommandActionsContext value={actions}>
              <OfferCommandsContext value={offer}>
                {/* Opened beside, a page may still be loading: only its own pane waits for it. */}
                <OfferTextContext value={offerText}>
                  <ReadingContext value={props.reading}>
                    <Suspense fallback={null}>
                      {!props.waits && <PaneContent folderPage={props.folderPage} />}
                    </Suspense>
                  </ReadingContext>
                </OfferTextContext>
              </OfferCommandsContext>
            </CommandActionsContext>
          </main>
          {!phone && used && (item.kind === "day" || (file !== undefined && isNote(file))) && (
            <WordCount immersed={props.immersed} />
          )}
        </div>
      </PaneScrollProvider>
    </PaneProvider>
  );
};
